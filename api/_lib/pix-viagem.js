// Pix do Financeiro Asaas: QR Code + copia e cola de uma cobrança da venda online,
// com o vencimento sempre R.DIAS_PIX_VIAGEM (6) dias antes da saída da excursão.
//  - o vencimento da cobrança no Asaas passa para (saída − 6 dias); se essa data já passou, vence hoje;
//  - boleto continua boleto (o boleto do Asaas também tem QR Code Pix); cartão à vista vira Pix;
//  - parcela de cartão parcelado, cobrança paga/estornada, compra encerrada ou viagem que já saiu: recusa.
import { db } from "./firebase.js";
import { ErroUsuario } from "./http.js";
import { asaas } from "./asaas.js";
import { PAGA, FORMA } from "./parcelas.js";
import { ATIVOS } from "./pedido-cliente.js";
import { R } from "./venda.js";

const ABERTA = new Set(["PENDING", "OVERDUE"]);
const ID = /^[\w-]{1,64}$/;

/**
 * info = { pedidoId, own, exId, ped } (lerPedido), ex = excursão atual, paymentId = cobrança do Asaas, quem = e-mail de quem gerou.
 * Devolve os dados para a tela: valor, vencimento (novo e anterior), QR Code (imagem base64) e o código copia e cola.
 */
export async function pixDaViagem(info, ex, paymentId, quem = "", hoje = R.hojeBR()) {
  const { pedidoId, own, exId, ped } = info;
  if (!ATIVOS.has(ped.status)) throw new ErroUsuario("Esta compra está encerrada (cancelada ou expirada).", 409);
  if (!ID.test(paymentId || "")) throw new ErroUsuario("Cobrança inválida.", 400);

  let pay = await asaas("GET", `/payments/${paymentId}`).catch((e) => { if (e.status === 404) return null; throw e; });
  if (!pay || pay.deleted || pay.externalReference !== pedidoId) throw new ErroUsuario("Cobrança não encontrada nesta compra.", 404);
  if (PAGA.has(pay.status)) throw new ErroUsuario("Esta cobrança já está paga.", 409);
  if (!ABERTA.has(pay.status)) throw new ErroUsuario("Esta cobrança não está em aberto no Asaas (estornada ou em análise).", 409);

  const saida = ex?.dataSaida || ped.excursao?.dataSaida || "";
  const venc = R.vencimentoPixViagem(saida, hoje);
  if (!venc) throw new ErroUsuario(saida ? "A excursão já saiu: não dá para gerar Pix para ela." : "A excursão está sem data de saída.", 409);

  const cartao = pay.billingType === "CREDIT_CARD";
  if (cartao && pay.installment) {
    throw new ErroUsuario("Esta é uma parcela de cartão parcelado: o Pix não pode ser gerado só para ela. Use o link de pagamento ou cancele e refaça a compra.", 409);
  }
  const billingType = cartao ? "PIX" : pay.billingType;
  const antes = pay.dueDate || "";
  if (antes !== venc.vencimento || billingType !== pay.billingType) {
    const novo = await asaas("PUT", `/payments/${pay.id}`, { billingType, value: pay.value, dueDate: venc.vencimento });
    pay = novo?.id ? novo : await asaas("GET", `/payments/${pay.id}`);
  }

  const qr = await asaas("GET", `/payments/${pay.id}/pixQrCode`).catch((e) => { console.warn("pixQrCode Asaas", e.message); return null; });
  if (!qr?.payload) {
    throw new ErroUsuario(`O Asaas não gerou o QR Code do Pix. Confira se a conta do Asaas tem uma chave Pix cadastrada.${antes !== (pay.dueDate || antes) ? ` O vencimento já foi alterado para ${R.fData(pay.dueDate)}.` : ""}`, 502);
  }

  /* ---- registra no pedido ---- */
  const vencimento = pay.dueDate || venc.vencimento;
  const d = await db();
  const base = `pedidos/${own}/${exId}/${pedidoId}`;
  const upd = { [`${base}/asaas/pix/${pay.id}`]: { vencimento, antes: antes || null, em: Date.now(), por: String(quem || "").slice(0, 120) || null } };
  if (ped.asaas?.payment === pay.id && !ped.asaas?.installment) upd[`${base}/vencimento`] = vencimento;
  if (ped.asaas?.extras?.[pay.id]) upd[`${base}/asaas/extras/${pay.id}/vencimento`] = vencimento;
  if (cartao && ped.asaas?.payment === pay.id) {
    // a compra inteira era no cartão à vista: passa a ser Pix no sistema também
    upd[`${base}/forma`] = "PIX";
    upd[`${base}/formaTxt`] = R.rotuloForma("PIX", 1);
    for (const vid of Object.keys(ped.viajantes || {})) {
      if ((await d.ref(`viajantes/${own}/${exId}/${vid}/nome`).get()).exists()) upd[`viajantes/${own}/${exId}/${vid}/formaPagamento`] = R.rotuloForma("PIX", 1);
    }
  }
  await d.ref().update(upd);

  return {
    ok: true, id: pay.id, numero: pay.installmentNumber || 1, total: ped.parcelas || 1, extra: !!ped.asaas?.extras?.[pay.id],
    valorCent: R.centavos(pay.value), vencimento, vencimentoAntes: antes, mudouVencimento: !!antes && antes !== vencimento,
    alvo: venc.alvo, ajustado: venc.ajustado, dias: R.DIAS_PIX_VIAGEM, saida, destino: ex?.destino || ped.excursao?.destino || "",
    convertido: cartao, forma: FORMA[pay.billingType] || pay.billingType || "", link: pay.invoiceUrl || "",
    titular: { nome: ped.titular?.nome || "", whatsapp: ped.titular?.whatsapp || "" },
    pix: { payload: qr.payload, imagem: qr.encodedImage || "", validade: qr.expirationDate || "" }
  };
}
