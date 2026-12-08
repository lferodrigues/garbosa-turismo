// Parcelas de um pedido: consulta na hora no Asaas, com o que o sistema já sabe como plano B.
import { asaas } from "./asaas.js";
import * as R from "../../sistema/js/venda-regras.js";

export const PAGA = new Set(["RECEIVED", "CONFIRMED", "RECEIVED_IN_CASH"]);
export const SITUACAO = {
  PENDING: "aberta", AWAITING_RISK_ANALYSIS: "aberta", OVERDUE: "vencida",
  RECEIVED: "paga", CONFIRMED: "paga", RECEIVED_IN_CASH: "paga",
  REFUNDED: "estornada", REFUND_REQUESTED: "estornada", REFUND_IN_PROGRESS: "estornada", CHARGEBACK_REQUESTED: "estornada"
};
export const FORMA = { PIX: "Pix", CREDIT_CARD: "Cartão de crédito", BOLETO: "Boleto", UNDEFINED: "A escolher" };

const parcelaDe = (x, numero, extra = false) => ({
  id: x.id || "", numero, valorCent: R.centavos(x.value), vencimento: x.dueDate || "",
  situacao: SITUACAO[x.status] || "aberta", forma: FORMA[x.billingType] || x.billingType || "",
  pagaEm: PAGA.has(x.status) ? String(x.paymentDate || x.clientPaymentDate || x.confirmedDate || "").slice(0, 10) : "",
  link: x.invoiceUrl || "", boleto: x.billingType === "BOLETO" ? x.bankSlipUrl || "" : "", ...(extra ? { extra: true } : {})
});

/** Cobranças extras do pedido (opcionais acrescentados depois de já ter pagamento), na ordem em que foram criadas */
export const extrasDe = (p) => Object.entries(p?.asaas?.extras || {}).sort((a, b) => (a[1].criadoEm || 0) - (b[1].criadoEm || 0));
export const extrasCent = (p) => extrasDe(p).reduce((s, [, x]) => s + (x.valorCent || 0), 0);

export async function parcelasAsaas(p) {
  const a = p.asaas || {};
  let lista = [];
  if (a.installment) lista = (await asaas("GET", `/installments/${a.installment}/payments?limit=100`))?.data || [];
  else if (a.payment) lista = [await asaas("GET", `/payments/${a.payment}`)];
  const base = lista.filter((x) => x && !x.deleted).map((x) => parcelaDe(x, x.installmentNumber || 1)).sort((a2, b) => a2.numero - b.numero);
  const extras = [];
  for (const [id] of extrasDe(p)) {
    const x = await asaas("GET", `/payments/${id}`).catch((e) => { if (e.status === 404) return null; throw e; });
    if (x && !x.deleted) extras.push(parcelaDe(x, base.length + extras.length + 1, true));
  }
  return [...base, ...extras];
}

/** Se o Asaas não responder, mostra o que o sistema já sabe (pagamentos recebidos pelo webhook) */
export function parcelasDoSistema(p, hoje = R.hojeBR()) {
  const n = p.parcelas || 1;
  const valores = R.dividir(Math.max(0, (p.totalCent || 0) - extrasCent(p)), n);
  const todos = Object.entries(p.pagamentos || {}).filter(([, x]) => !x.aposEncerrar);
  const pagos = todos.filter(([id, x]) => !x.extra && !p.asaas?.extras?.[id]).map(([, x]) => x).sort((a, b) => (a.numero || 1) - (b.numero || 1));
  const encerrado = ["expirado", "cancelado"].includes(p.status);
  const situacaoDe = (pg, vencimento) => (pg ? "paga" : encerrado ? "cancelada" : vencimento && vencimento < hoje ? "vencida" : "aberta");
  const base = valores.map((v, i) => {
    const pg = pagos.find((x) => (x.numero || 1) === i + 1);
    const vencimento = p.forma === "BOLETO" && p.vencimento ? R.somarMeses(p.vencimento, i) : p.vencimento || "";
    return { numero: i + 1, valorCent: v, vencimento, situacao: situacaoDe(pg, vencimento), forma: FORMA[p.forma] || "",
      pagaEm: pg?.data || "", link: i === 0 && !pg ? p.asaas?.invoiceUrl || "" : "", boleto: "" };
  });
  const extras = extrasDe(p).map(([id, x], i) => {
    const pg = p.pagamentos?.[id] && !p.pagamentos[id].aposEncerrar ? p.pagamentos[id] : null;
    return { id, numero: n + i + 1, valorCent: x.valorCent || 0, vencimento: x.vencimento || "", situacao: situacaoDe(pg, x.vencimento), forma: "A escolher",
      pagaEm: pg?.data || "", link: pg ? "" : x.invoiceUrl || "", boleto: "", extra: true };
  });
  return [...base, ...extras];
}

/** Parcelas do pedido + de onde vieram ("asaas" ou "sistema") */
export async function parcelasDoPedido(p) {
  if (["expirado", "cancelado"].includes(p.status) || !(p.asaas?.payment || p.asaas?.installment)) return { parcelas: parcelasDoSistema(p), fonte: "sistema" };
  try {
    const parcelas = await parcelasAsaas(p);
    if (!parcelas.length) throw new Error("sem parcelas");
    return { parcelas, fonte: "asaas" };
  } catch (e) {
    console.warn("parcelas Asaas", e.message);
    return { parcelas: parcelasDoSistema(p), fonte: "sistema", erro: true };
  }
}

/** Próxima cobrança em aberto do pedido, com o boleto e a linha digitável (quando for boleto), para mandar ao cliente */
export async function proximaCobranca(p) {
  const { parcelas } = await parcelasDoPedido(p);
  const x = situacaoDoPedido(p, parcelas).proxima;
  if (!x) return null;
  const linha = x.boleto && x.id
    ? await asaas("GET", `/payments/${x.id}/identificationField`).then((r) => r?.identificationField || "").catch(() => "")
    : "";
  return { numero: x.numero, total: parcelas.length, valorCent: x.valorCent, vencimento: x.vencimento, vencida: x.situacao === "vencida",
    boleto: x.boleto, linha, link: x.link };
}

/** Totais e situação geral de um pedido a partir das parcelas */
export function situacaoDoPedido(p, parcelas) {
  const soma = (f) => parcelas.filter(f).reduce((s, x) => s + x.valorCent, 0);
  const pagoCent = soma((x) => x.situacao === "paga");
  const vencidoCent = soma((x) => x.situacao === "vencida");
  const abertoCent = soma((x) => x.situacao === "aberta" || x.situacao === "vencida");
  const estornadoCent = soma((x) => x.situacao === "estornada");
  let situacao;
  if (["expirado", "cancelado"].includes(p.status)) situacao = "cancelado";
  else if (estornadoCent && !pagoCent && !abertoCent) situacao = "estornado";
  else if (abertoCent === 0 && pagoCent > 0) situacao = "pago";
  else if (vencidoCent > 0) situacao = "vencido";
  else if (pagoCent > 0) situacao = "parcial";
  else situacao = "aguardando";
  const proxima = parcelas.filter((x) => x.situacao === "aberta" || x.situacao === "vencida").sort((a, b) => a.numero - b.numero)[0] || null;
  return { situacao, pagoCent, abertoCent, vencidoCent, estornadoCent, proxima };
}
