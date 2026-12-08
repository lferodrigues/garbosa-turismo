// POST /api/pedido-cancelar { pedido }            — a agência (ou colaborador/admin) cancela uma compra online sem pagamento.
// POST /api/pedido-cancelar { pedido, excluir: true } — a agência excluiu a compra/um viajante dela no sistema:
//      encerra o pedido em qualquer situação (apaga no Asaas o que não foi pago, libera poltronas, tira os viajantes).
// POST /api/pedido-cancelar { pedido, acao: "opcionais", viajantes: { vid: [ids] } } — a agência acrescenta/tira opcionais
//      (Financeiro): sem pagamento refaz a cobrança; com pagamento, acréscimo vira cobrança extra e retirada é descontada
//      das parcelas em aberto (o que não couber fica a devolver pelo Asaas). Regras em _lib/pedido-cliente.js.
// Autenticação: cabeçalho Authorization: Bearer <token do Firebase do usuário logado no sistema>.
import { auth, db, ADMIN_EMAIL } from "./_lib/firebase.js";
import { enviar, lerCorpo, soMetodo, tratarErro, ErroUsuario } from "./_lib/http.js";
import { lerPedido, desfazerPedido, encerrarPedido, notificar, R } from "./_lib/venda.js";
import { editarOpcionaisAgencia } from "./_lib/pedido-cliente.js";

export default async function handler(req, res) {
  if (!soMetodo(req, res, "POST")) return;
  try {
    const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    if (!token) throw new ErroUsuario("Faça login no sistema.", 401);
    const u = await (await auth()).verifyIdToken(token).catch(() => null);
    if (!u) throw new ErroUsuario("Sessão expirada. Entre de novo no sistema.", 401);
    const info = await lerPedido(String(lerCorpo(req).pedido || ""));
    if (!info) throw new ErroUsuario("Pedido não encontrado.", 404);
    const ex = (await (await db()).ref(`excursoes/${info.own}/${info.exId}`).get()).val() || {};
    const pode = u.uid === info.own || !!ex.colaboradores?.[u.uid] || (u.email || "").toLowerCase() === ADMIN_EMAIL;
    if (!pode) throw new ErroUsuario("Sem permissão para esta excursão.", 403);
    const quem = u.name || u.email || "agência";
    if (lerCorpo(req).acao === "opcionais") return enviar(res, 200, await editarOpcionaisAgencia(info, ex, lerCorpo(req).viajantes, quem));
    if (lerCorpo(req).excluir === true) {
      const { pagoCent } = await encerrarPedido(info, `Excluído no sistema por ${quem}`);
      await notificar(info.own, ex, info.exId, { tipo: "venda", titulo: "Compra online excluída",
        texto: `A compra de ${info.ped.titular?.nome} foi encerrada no sistema e no Asaas.${pagoCent ? ` Já tinham sido pagos ${R.brl(pagoCent)}: faça o estorno pelo Asaas se for devolver.` : ""}`, link: `#/financeiro/${info.exId}` });
      return enviar(res, 200, { ok: true, pagoCent });
    }
    if (info.ped.status !== "aguardando") throw new ErroUsuario("Só dá para cancelar compras sem nenhum pagamento. Para as demais, faça o estorno pelo Asaas.", 409);
    await desfazerPedido(info, "cancelado", `Cancelado por ${quem}`);
    await notificar(info.own, ex, info.exId, { tipo: "venda", titulo: "Compra online cancelada",
      texto: `O pedido de ${info.ped.titular?.nome} foi cancelado e as poltronas foram liberadas.`, link: `#/poltronas/${info.exId}` });
    enviar(res, 200, { ok: true });
  } catch (e) { tratarErro(res, e, { interno: true }); }
}
