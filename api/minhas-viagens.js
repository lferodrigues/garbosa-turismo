// GET /api/minhas-viagens            → histórico de compras do viajante logado
// GET /api/minhas-viagens?pedido=ID  → detalhes de uma compra com as parcelas (pagas e em aberto) consultadas no Asaas,
//                                      os opcionais de cada viajante e o que o cliente pode fazer (acoes)
// POST /api/minhas-viagens { acao: "excluir", pedido }                    → exclui a compra (só sem pagamento)
// POST /api/minhas-viagens { acao: "segundaVia", pedido, parcela }        → Pix copia e cola, QR Code, boleto e linha digitável
// POST /api/minhas-viagens { acao: "opcionais", pedido, viajantes: { vid: [ids] } } → acrescenta/tira opcionais
// (as ações ficam aqui porque o plano da Vercel já está no limite de 12 funções)
// Autenticação: Authorization: Bearer <token da conta do viajante>
import { db } from "./_lib/firebase.js";
import { enviar, lerCorpo, soMetodo, tratarErro, ErroUsuario } from "./_lib/http.js";
import { excluirPedido, segundaVia, editarOpcionais, acoesDoPedido, opcionaisAtuais } from "./_lib/pedido-cliente.js";
import { parcelasDoPedido } from "./_lib/parcelas.js";
import { clienteDoToken } from "./_lib/cliente.js";
import { R, cancelarSeApagadoNoAsaas } from "./_lib/venda.js";

function resumo(pedidoId, p) {
  const ex = p.excursao || {};
  return {
    pedido: pedidoId, codigo: pedidoId.slice(-6).toUpperCase(), criadoEm: p.criadoEm, status: p.status,
    destino: ex.destino || "Excursão", dataSaida: ex.dataSaida || "", horaSaida: ex.horaSaida || "", dataRetorno: ex.dataRetorno || "",
    horaRetorno: ex.horaRetorno || "", localSaida: ex.localSaida || "", saidas: R.saidasDe(ex), agencia: ex.agencia || "",
    formaTxt: p.formaTxt || "", parcelas: p.parcelas || 1, totalCent: p.totalCent || 0, recebidoCent: p.recebidoCent || 0,
    cupom: p.cupom || null, descontoCent: p.descontoCent || 0,
    viajantes: Object.entries(p.viajantes || {}).map(([vid, v]) => ({ vid, nome: v.nome, colo: !!v.colo, poltrona: v.assento ? Number(String(v.assento).split("/")[1]) : null, valorCent: v.valorCent || 0 }))
  };
}

async function acao(req, res) {
  const { uid } = await clienteDoToken(req, { exigirPerfil: false });
  const b = lerCorpo(req);
  const pedido = String(b.pedido || "");
  if (b.acao === "excluir") return enviar(res, 200, await excluirPedido(uid, pedido));
  if (b.acao === "segundaVia") return enviar(res, 200, await segundaVia(uid, pedido, String(b.parcela || "")));
  if (b.acao === "opcionais") return enviar(res, 200, await editarOpcionais(uid, pedido, b.viajantes));
  throw new ErroUsuario("Ação desconhecida.");
}

export default async function handler(req, res) {
  if (!soMetodo(req, res, "GET", "POST")) return;
  try {
    if (req.method === "POST") return await acao(req, res);
    const { uid } = await clienteDoToken(req, { exigirPerfil: false });
    const d = await db();
    const idx = (await d.ref(`clientesPedidos/${uid}`).get()).val() || {};
    const pedidoId = String(req.query.pedido || "");

    if (!pedidoId) {
      const lista = [];
      for (const [pid, ref] of Object.entries(idx)) {
        if (ref?.oculto) continue;   // o cliente excluiu da lista
        const p = (await d.ref(`pedidos/${ref.own}/${ref.exId}/${pid}`).get()).val();
        if (!p) continue;
        // cobrança apagada no Asaas e pedido ainda "aguardando": acerta antes de mostrar (não aparece fatura fantasma)
        await cancelarSeApagadoNoAsaas({ pedidoId: pid, own: ref.own, exId: ref.exId, ped: p });
        lista.push(resumo(pid, p));
      }
      lista.sort((a, b) => (b.dataSaida || "").localeCompare(a.dataSaida || "") || (b.criadoEm || 0) - (a.criadoEm || 0));
      return enviar(res, 200, { hoje: R.hojeBR(), viagens: lista });
    }

    const ref = idx[pedidoId];
    if (!ref || ref.oculto) throw new ErroUsuario("Compra não encontrada na sua conta.", 404);
    const p = (await d.ref(`pedidos/${ref.own}/${ref.exId}/${pedidoId}`).get()).val();
    if (!p) throw new ErroUsuario("Compra não encontrada.", 404);
    await cancelarSeApagadoNoAsaas({ pedidoId, own: ref.own, exId: ref.exId, ped: p });
    const { parcelas, fonte } = await parcelasDoPedido(p);
    const pagoCent = parcelas.filter((x) => x.situacao === "paga").reduce((s, x) => s + x.valorCent, 0);
    const abertoCent = parcelas.filter((x) => x.situacao === "aberta" || x.situacao === "vencida").reduce((s, x) => s + x.valorCent, 0);
    const r = resumo(pedidoId, p);
    r.grupo = ["expirado", "cancelado"].includes(p.status) ? null
      : R.linkGrupoWhatsapp((await d.ref(`excursoes/${ref.own}/${ref.exId}/grupoWhatsapp`).get()).val()) || null;
    // o Asaas é a fonte mais atual: se ele já mostra parcela paga, a situação acompanha
    if (fonte === "asaas" && ["aguardando", "parcial", "pago"].includes(r.status)) {
      r.status = pagoCent > 0 && abertoCent === 0 ? "pago" : pagoCent > 0 ? "parcial" : r.status;
      r.recebidoCent = Math.max(r.recebidoCent, pagoCent);
    }
    // opcionais de cada viajante (como estão guardados) e os da excursão, para a tela de alterar
    const ex = (await d.ref(`excursoes/${ref.own}/${ref.exId}`).get()).val() || {};
    for (const v of r.viajantes) {
      const registro = (await d.ref(`viajantes/${ref.own}/${ref.exId}/${v.vid}`).get()).val();
      v.ativo = !!registro;
      v.opcionais = Object.entries(opcionaisAtuais(p, v.vid, registro, ex)).map(([id, o]) => ({ id, titulo: o.titulo || "", valorCent: Math.max(0, R.centavos(o.valor)) }));
    }
    const acoes = acoesDoPedido({ ...p, status: r.status, recebidoCent: r.recebidoCent }, ex);
    enviar(res, 200, { hoje: R.hojeBR(), ...r, motivo: p.motivo || "", parcelasLista: parcelas, pagoCent, abertoCent, fonte,
      acoes, opcionaisExcursao: acoes.editar ? R.opcionaisDe(ex) : [] });
  } catch (e) { tratarErro(res, e); }
}
