// Ações do viajante sobre uma compra, na Área do cliente (Minhas viagens):
//  - excluir o pedido (só sem pagamento; cancelado/expirado só sai da lista);
//  - 2ª via de uma parcela em aberto (Pix copia e cola + QR Code, boleto e linha digitável; vencida ganha vencimento novo);
//  - acrescentar ou tirar opcionais. Sem pagamento, a cobrança é refeita no Asaas com o total novo.
//    Com pagamento, o cliente só acrescenta: a diferença vira uma cobrança extra (Pix, boleto ou cartão).
// A agência (Financeiro do sistema) também altera opcionais: com pagamento ela pode tirar, e a diferença é descontada
// das parcelas em aberto no Asaas; o que não couber fica "a devolver" (estorno pelo Asaas).
import { db } from "./firebase.js";
import { ErroUsuario } from "./http.js";
import { asaas, criarCobranca } from "./asaas.js";
import { PAGA, parcelasAsaas } from "./parcelas.js";
import { desfazerPedido, cobrancasDoPedido, notificar, R } from "./venda.js";

export const ATIVOS = new Set(["aguardando", "parcial", "pago"]);
const TRAVA_MS = 60 * 1000;

/** Pedido da conta do viajante (só o dono vê): { pedidoId, own, exId, ped, ref } */
export async function pedidoDaConta(uid, pedidoId) {
  if (!/^[\w-]{6,40}$/.test(pedidoId || "")) throw new ErroUsuario("Compra não encontrada.", 404);
  const d = await db();
  const ref = (await d.ref(`clientesPedidos/${uid}/${pedidoId}`).get()).val();
  if (!ref || ref.oculto) throw new ErroUsuario("Compra não encontrada na sua conta.", 404);
  const ped = (await d.ref(`pedidos/${ref.own}/${ref.exId}/${pedidoId}`).get()).val();
  if (!ped) throw new ErroUsuario("Compra não encontrada.", 404);
  return { pedidoId, own: ref.own, exId: ref.exId, ped, ref };
}

const excursaoDe = async (own, exId) => (await (await db()).ref(`excursoes/${own}/${exId}`).get()).val() || {};

/** O que o viajante pode fazer com a compra (a tela usa para mostrar os botões) */
export function acoesDoPedido(ped, ex, hoje = R.hojeBR()) {
  const pagou = (ped.recebidoCent || 0) > 0 || ped.status !== "aguardando";
  const excluir = ["cancelado", "expirado"].includes(ped.status) ? "ocultar" : ped.status === "aguardando" && !pagou ? "cancelar" : null;
  const saida = ped.excursao?.dataSaida || ex?.dataSaida || "";
  let editar = true, motivoEditar = "";
  if (!ATIVOS.has(ped.status)) { editar = false; motivoEditar = "Compra encerrada."; }
  else if (!saida || saida <= hoje) { editar = false; motivoEditar = "A excursão já saiu (ou sai hoje)."; }
  else if (!R.opcionaisDe(ex).length) { editar = false; motivoEditar = "Esta excursão não tem opcionais."; }
  // trocar de poltrona: até a véspera da saída, com alguém da compra que ocupa poltrona
  const sentam = Object.values(ped.viajantes || {}).some((v) => !v.colo);
  const poltronas = ATIVOS.has(ped.status) && !!saida && saida > hoje && sentam;
  return { excluir, editar, soAcrescentar: editar && pagou, motivoEditar, poltronas, passagem: ped.status === "pago" };
}

/** Opcionais de um viajante como estão guardados: { id: { titulo, valor } } (o cadastro da agência vale mais) */
export function opcionaisAtuais(ped, vid, registro, ex) {
  if (registro?.opcionais) return registro.opcionais;
  if (ped.viajantes?.[vid]?.opcionais) return ped.viajantes[vid].opcionais;
  const ids = (Array.isArray(ped.dados) ? ped.dados : Object.values(ped.dados || {})).find((x) => x?.vid === vid)?.opcionais || [];
  return R.opcionaisRegistro(ex, ids) || {};
}

/* ---------- excluir ---------- */
export async function excluirPedido(uid, pedidoId) {
  const info = await pedidoDaConta(uid, pedidoId);
  const { own, exId, ped } = info;
  const d = await db();
  const ex = await excursaoDe(own, exId);
  const { excluir } = acoesDoPedido(ped, ex);
  if (!excluir) {
    throw new ErroUsuario("Esta compra já tem pagamento e não pode ser excluída por aqui. Fale com a agência para cancelar e combinar a devolução.", 409);
  }
  if (excluir === "cancelar") {
    // confere no Asaas: um pagamento pode ter entrado agora (o aviso do Asaas chega alguns segundos depois)
    const { lista } = await cobrancasDoPedido(ped);
    if (lista.some((x) => PAGA.has(x.status))) {
      throw new ErroUsuario("Um pagamento desta compra acabou de ser confirmado, então ela não pode mais ser excluída. Atualize a página.", 409);
    }
    await desfazerPedido(info, "cancelado", "Excluído pelo cliente na Área do cliente");
    await notificar(own, ex, exId, { tipo: "venda", titulo: "Compra online excluída pelo cliente",
      texto: `${ped.titular?.nome} excluiu a compra #${pedidoId.slice(-6).toUpperCase()} (${R.brl(ped.totalCent || 0)}). A cobrança foi cancelada no Asaas e as poltronas foram liberadas.`,
      link: `#/poltronas/${exId}` });
  }
  await d.ref(`clientesPedidos/${uid}/${pedidoId}/oculto`).set(Date.now());   // sai da lista do cliente (o pedido continua no sistema)
  return { ok: true, cancelado: excluir === "cancelar" };
}

/* ---------- 2ª via ---------- */
export async function segundaVia(uid, pedidoId, paymentId) {
  const { ped } = await pedidoDaConta(uid, pedidoId);
  if (!ATIVOS.has(ped.status)) throw new ErroUsuario("Esta compra está encerrada.", 409);
  const parcelas = await parcelasAsaas(ped);
  const parc = parcelas.find((x) => x.id && x.id === String(paymentId || ""));
  if (!parc) throw new ErroUsuario("Parcela não encontrada nesta compra.", 404);
  if (parc.situacao === "paga") throw new ErroUsuario("Esta parcela já está paga.", 409);
  if (parc.situacao === "estornada") throw new ErroUsuario("Esta parcela foi estornada. Fale com a agência.", 409);

  const hoje = R.hojeBR();
  let pay = await asaas("GET", `/payments/${parc.id}`);
  let novoVencimento = false;
  if (pay.status === "OVERDUE" || (pay.dueDate && pay.dueDate < hoje)) {
    // Pix e cartão que vencem sem pagamento liberam as poltronas (a reserva acabou): não dá para renovar
    if (!parc.extra && ped.status === "aguardando" && ["PIX", "CREDIT_CARD"].includes(ped.forma)) {
      throw new ErroUsuario("O prazo para pagar esta compra acabou e as poltronas estão sendo liberadas. Faça uma nova compra.", 409);
    }
    const venc = R.somarDias(hoje, 1);
    pay = await asaas("PUT", `/payments/${parc.id}`, { billingType: pay.billingType, value: pay.value, dueDate: venc });
    if (!pay?.id) pay = await asaas("GET", `/payments/${parc.id}`);
    novoVencimento = true;
  }
  const tipo = pay.billingType;
  const linha = tipo === "BOLETO"
    ? await asaas("GET", `/payments/${pay.id}/identificationField`).then((r) => r?.identificationField || "").catch(() => "")
    : "";
  const pix = ["PIX", "BOLETO", "UNDEFINED"].includes(tipo)
    ? await asaas("GET", `/payments/${pay.id}/pixQrCode`).then((r) => (r?.payload ? { payload: r.payload, imagem: r.encodedImage || "", validade: r.expirationDate || "" } : null)).catch(() => null)
    : null;
  return {
    ok: true, id: pay.id, numero: parc.numero, total: parcelas.length, extra: !!parc.extra, valorCent: R.centavos(pay.value), vencimento: pay.dueDate || parc.vencimento,
    novoVencimento, forma: tipo, link: pay.invoiceUrl || parc.link || "", boleto: tipo === "BOLETO" ? pay.bankSlipUrl || "" : "", linha, pix
  };
}

/* ---------- opcionais ---------- */
const semOpcionaisNaObs = (obs) => String(obs || "").replace(/\s·\sopcionais \+ R\$[\s ]?[\d.,]+/g, "");
const obsComOpcionais = (obs, cent) => `${semOpcionaisNaObs(obs)}${cent ? ` · opcionais + ${R.brl(cent)}` : ""}`.slice(0, 300);

export async function travar(caminho) {
  const r = await (await db()).ref(caminho).transaction((t) => (t && Date.now() - t < TRAVA_MS ? undefined : Date.now()));
  if (!r.committed) throw new ErroUsuario("Esta compra já está sendo alterada. Aguarde alguns segundos e atualize a página.", 409);
}

/**
 * Viajante acrescenta/tira opcionais na Área do cliente.
 * escolhas = { vid: [ids dos opcionais] } — viajante que não vier continua como está.
 * Devolve { ok, totalCent, deltaCent, refeita, cobranca: { url, valorCent } | null }
 */
export async function editarOpcionais(uid, pedidoId, escolhas) {
  const info = await pedidoDaConta(uid, pedidoId);
  const ex = await excursaoDe(info.own, info.exId);
  const acoes = acoesDoPedido(info.ped, ex);
  if (!acoes.editar) throw new ErroUsuario(`Não dá para alterar os opcionais desta compra. ${acoes.motivoEditar}`.trim(), 409);
  return alterarOpcionais(info, ex, escolhas, { agencia: false, quem: "cliente" });
}

/** A agência (dono, colaborador ou admin) altera os opcionais de uma compra online, pelo Financeiro do sistema */
export async function editarOpcionaisAgencia(info, ex, escolhas, quem) {
  if (!ATIVOS.has(info.ped.status)) throw new ErroUsuario("Esta compra está encerrada (cancelada ou expirada).", 409);
  return alterarOpcionais(info, ex, escolhas, { agencia: true, quem });
}

const ABERTA = new Set(["PENDING", "OVERDUE", "AWAITING_RISK_ANALYSIS"]);
/**
 * Tira reduzirCent das cobranças ainda não pagas: primeiro as extras, depois as parcelas da última para a primeira.
 * Cada uma diminui (sem ficar abaixo do mínimo) ou é apagada. O que não couber volta como "sobra" (a devolver).
 * Devolve { feitos: [{ id, de, para | apagada, extra }], sobraCent, desfazer }
 */
async function descontarDasAbertas(ped, reduzirCent) {
  const { lista } = await cobrancasDoPedido(ped);
  const extras = ped.asaas?.extras || {};
  const abertas = lista.filter((x) => ABERTA.has(x.status))
    .sort((a, b) => Number(!!extras[b.id]) - Number(!!extras[a.id]) || (b.installmentNumber || 1) - (a.installmentNumber || 1));
  const min = R.MIN_PARCELA * 100;
  // a cobrança principal sem parcelamento nunca é apagada inteira (o pedido ficaria sem cobrança)
  const unica = (x) => !extras[x.id] && !ped.asaas?.installment;
  const feitos = [];
  let falta = reduzirCent;
  try {
    for (const x of abertas) {
      if (falta <= 0) break;
      const v = R.centavos(x.value);
      if (falta >= v && !unica(x)) {
        await asaas("DELETE", `/payments/${x.id}`);
        feitos.push({ id: x.id, de: v, apagada: true, extra: !!extras[x.id], x });
        falta -= v;
      } else if (v - falta >= min) {
        await asaas("PUT", `/payments/${x.id}`, { billingType: x.billingType, value: R.reais(v - falta), dueDate: x.dueDate });
        feitos.push({ id: x.id, de: v, para: v - falta, extra: !!extras[x.id], x });
        falta = 0;
      } else if (v > min) {
        // não dá para tirar tudo desta sem ficar abaixo do mínimo: tira o que dá e segue para a próxima
        await asaas("PUT", `/payments/${x.id}`, { billingType: x.billingType, value: R.reais(min), dueDate: x.dueDate });
        feitos.push({ id: x.id, de: v, para: min, extra: !!extras[x.id], x });
        falta -= v - min;
      }
    }
  } catch (e) { await desfazerAjustes(feitos); throw e; }
  return { feitos, sobraCent: Math.max(0, falta), desfazer: () => desfazerAjustes(feitos) };
}
async function desfazerAjustes(feitos) {
  for (const f of [...feitos].reverse()) {
    try {
      if (f.apagada) await asaas("POST", `/payments/${f.id}/restore`);
      else await asaas("PUT", `/payments/${f.id}`, { billingType: f.x.billingType, value: R.reais(f.de), dueDate: f.x.dueDate });
    } catch (e) { console.warn("desfazer ajuste Asaas", f.id, e.message); }
  }
}

async function alterarOpcionais(info, ex, escolhas, { agencia, quem }) {
  const { pedidoId, own, exId, ped } = info;
  const d = await db();
  const base = `pedidos/${own}/${exId}/${pedidoId}`;
  if (!escolhas || typeof escolhas !== "object") throw new ErroUsuario("Escolha os opcionais de cada viajante.");
  if (!ped.asaas?.customer) throw new ErroUsuario("Esta compra não tem cobrança no Asaas. Fale com a agência.", 409);
  const pagou = (ped.recebidoCent || 0) > 0 || ped.status !== "aguardando";

  await travar(`${base}/editando`);
  try {
    const disponiveis = Object.fromEntries(R.opcionaisDe(ex).map((o) => [o.id, o]));
    const dados = Array.isArray(ped.dados) ? ped.dados : Object.values(ped.dados || {});
    const mudancas = [];
    let deltaCent = 0;
    for (const [vid, pv] of Object.entries(ped.viajantes || {})) {
      if (!(vid in escolhas)) continue;
      const registro = (await d.ref(`viajantes/${own}/${exId}/${vid}`).get()).val();
      if (!registro) continue;   // a agência tirou este viajante: não mexe
      const atual = opcionaisAtuais(ped, vid, registro, ex);
      const pedidos = [...new Set((Array.isArray(escolhas[vid]) ? escolhas[vid] : []).slice(0, 30).map(String))];
      const novo = {};
      for (const id of pedidos) {
        if (atual[id]) novo[id] = atual[id];                     // já tinha: mantém o preço da compra
        else if (disponiveis[id]) novo[id] = { titulo: disponiveis[id].titulo.slice(0, 80), valor: R.reais(disponiveis[id].valorCent) };
      }
      const add = Object.keys(novo).filter((id) => !atual[id]), rem = Object.keys(atual).filter((id) => !novo[id]);
      if (!add.length && !rem.length) continue;
      const preco = (o) => Math.max(0, R.centavos(o?.valor));
      const delta = add.reduce((s, id) => s + preco(novo[id]), 0) - rem.reduce((s, id) => s + preco(atual[id]), 0);
      mudancas.push({ vid, pv, registro, novo, add: add.map((id) => novo[id].titulo), rem: rem.map((id) => atual[id].titulo), delta, idx: dados.findIndex((x) => x?.vid === vid) });
      deltaCent += delta;
    }
    if (!mudancas.length) throw new ErroUsuario("Nenhum opcional foi alterado.");
    if (!agencia && pagou && mudancas.some((m) => m.rem.length)) {
      throw new ErroUsuario("Esta compra já tem pagamento: por aqui só dá para acrescentar opcionais. Para tirar algum, fale com a agência.", 409);
    }

    const totalCent = (ped.totalCent || 0) + deltaCent;
    const min = R.MIN_PARCELA * 100;
    const hoje = R.hojeBR();
    const nomes = Object.values(ped.viajantes || {}).map((v) => String(v.nome || "").split(" ")[0]).join(", ");
    const upd = { [`${base}/totalCent`]: totalCent };
    let refeita = false, cobranca = null, desfazerAsaas = null, apagarAnterior = null, ajustes = null, aDevolverCent = 0;

    // sem pagamento: a cobrança é refeita com o total novo (se ainda der para cobrar na mesma forma)
    let refazer = null;
    if (!pagou && deltaCent !== 0) {
      const { lista } = await cobrancasDoPedido(ped);
      if (lista.some((x) => PAGA.has(x.status))) throw new ErroUsuario("Um pagamento desta compra acabou de ser confirmado. Atualize a página e tente de novo.", 409);
      if (totalCent < min) throw new ErroUsuario("O valor da compra ficaria menor que o mínimo aceito para pagamento online (R$ 5,00).");
      const opcoes = R.opcoesPagamento(ex.venda, ex.dataSaida, totalCent, hoje);
      if (opcoes[ped.forma]) refazer = opcoes;
      else if (!agencia) throw new ErroUsuario(`Não dá mais para refazer a cobrança em ${R.FORMAS[ped.forma] || "esta forma"} (a excursão está perto). Fale com a agência.`, 409);
    }

    if (refazer) {
      const forma = ped.forma;
      const parcelas = Math.min(Math.max(1, ped.parcelas || 1), refazer[forma]);
      const vencimento = R.vencimentoCompra(forma, refazer, ex.dataSaida || ped.excursao?.dataSaida, hoje);
      const pg = await criarCobranca({
        customer: ped.asaas.customer, billingType: forma, dueDate: vencimento, externalReference: pedidoId,
        description: `${ex.destino || ped.excursao?.destino || "Excursão"} — saída ${R.fData(ex.dataSaida)}${ped.excursao?.agencia ? ` · ${ped.excursao.agencia}` : ""} · ${Object.keys(ped.viajantes || {}).length} viajante(s): ${nomes}${ped.cupom ? ` · cupom ${ped.cupom}` : ""} · alterada`.slice(0, 480),
        ...(parcelas > 1 ? { installmentCount: parcelas, totalValue: R.reais(totalCent) } : { value: R.reais(totalCent) })
      }, pedidoId);
      desfazerAsaas = () => asaas("DELETE", pg.installment ? `/installments/${pg.installment}` : `/payments/${pg.id}`);
      const anterior = ped.asaas;
      apagarAnterior = async () => {
        try { await asaas("DELETE", anterior.installment ? `/installments/${anterior.installment}` : `/payments/${anterior.payment}`); }
        catch (e) { if (e.status !== 404) throw e; }   // já não existia: tudo bem
      };
      const formaTxt = R.rotuloForma(forma, parcelas);
      Object.assign(upd, {
        [`${base}/asaas/payment`]: pg.id, [`${base}/asaas/installment`]: pg.installment || null,
        [`${base}/asaas/invoiceUrl`]: pg.invoiceUrl, [`${base}/asaas/bankSlipUrl`]: pg.bankSlipUrl || null,
        [`${base}/parcelas`]: parcelas, [`${base}/formaTxt`]: formaTxt, [`${base}/vencimento`]: vencimento
      });
      for (const m of mudancas) upd[`viajantes/${own}/${exId}/${m.vid}/formaPagamento`] = formaTxt;
      refeita = true;
      cobranca = { url: pg.invoiceUrl, valorCent: totalCent, parcelas };
    } else if (deltaCent >= min) {
      /* ---- já pagou algo (ou não dá para refazer): a diferença vira uma cobrança extra ---- */
      const limite = ex.dataSaida ? R.somarDias(ex.dataSaida, -1) : R.somarDias(hoje, 3);
      const cand = [R.somarDias(hoje, 3), limite].sort()[0];   // até 3 dias, sem passar da véspera da saída
      const vencimento = cand < hoje ? hoje : cand;
      const titulos = mudancas.flatMap((m) => m.add);
      const pg = await criarCobranca({
        customer: ped.asaas.customer, billingType: "UNDEFINED", dueDate: vencimento, externalReference: pedidoId, value: R.reais(deltaCent),
        description: `${ex.destino || ped.excursao?.destino || "Excursão"} — opcionais acrescentados: ${titulos.join(", ")} · pedido #${pedidoId.slice(-6).toUpperCase()}`.slice(0, 480)
      }, pedidoId);
      desfazerAsaas = () => asaas("DELETE", `/payments/${pg.id}`);
      upd[`${base}/asaas/extras/${pg.id}`] = { valorCent: deltaCent, vencimento, invoiceUrl: pg.invoiceUrl || "", titulos: titulos.join(", ").slice(0, 200), criadoEm: Date.now() };
      cobranca = { url: pg.invoiceUrl, valorCent: deltaCent, parcelas: 1 };
    } else if (deltaCent > 0) {
      /* ---- acréscimo abaixo do mínimo de uma cobrança: soma numa parcela em aberto ---- */
      const { lista } = await cobrancasDoPedido(ped);
      const x = lista.filter((c) => ABERTA.has(c.status)).sort((a, b) => (b.installmentNumber || 1) - (a.installmentNumber || 1))[0];
      if (!x) throw new ErroUsuario("A diferença fica abaixo do mínimo para cobrança online (R$ 5,00) e não há parcela em aberto para somar. Fale com a agência para incluir.");
      const de = R.centavos(x.value);
      await asaas("PUT", `/payments/${x.id}`, { billingType: x.billingType, value: R.reais(de + deltaCent), dueDate: x.dueDate });
      desfazerAsaas = () => asaas("PUT", `/payments/${x.id}`, { billingType: x.billingType, value: R.reais(de), dueDate: x.dueDate });
      if (ped.asaas?.extras?.[x.id]) upd[`${base}/asaas/extras/${x.id}/valorCent`] = de + deltaCent;
      cobranca = { url: x.invoiceUrl || "", valorCent: deltaCent, parcelas: 1, somada: true };
    } else if (deltaCent < 0) {
      /* ---- só a agência chega aqui: desconta das parcelas em aberto; o que não couber fica a devolver ---- */
      ajustes = await descontarDasAbertas(ped, -deltaCent);
      desfazerAsaas = ajustes.desfazer;
      for (const f of ajustes.feitos.filter((x) => x.extra)) {
        upd[`${base}/asaas/extras/${f.id}`] = f.apagada ? null : { ...ped.asaas.extras[f.id], valorCent: f.para };
      }
      aDevolverCent = ajustes.sobraCent;
      if (aDevolverCent) upd[`${base}/aDevolverCent`] = (ped.aDevolverCent || 0) + aDevolverCent;
    }

    // situação: com algo pago, "pago" quando o recebido cobre o total novo; senão "pagando"
    if (pagou && ped.status !== "aguardando") {
      const status = (ped.recebidoCent || 0) >= totalCent ? "pago" : "parcial";
      if (status !== ped.status) {
        upd[`${base}/status`] = status;
        for (const vid of Object.keys(ped.viajantes || {})) {
          if ((await d.ref(`viajantes/${own}/${exId}/${vid}/nome`).get()).exists()) upd[`viajantes/${own}/${exId}/${vid}/statusVenda`] = status;
        }
      }
    }

    for (const m of mudancas) {
      const valorCent = Math.max(0, (m.pv.valorCent || 0) + m.delta);
      const opcCent = Math.max(0, (m.pv.opcionaisCent || 0) + m.delta);
      const reg = Object.keys(m.novo).length ? m.novo : null;
      Object.assign(upd, {
        [`${base}/viajantes/${m.vid}/valorCent`]: valorCent, [`${base}/viajantes/${m.vid}/opcionaisCent`]: opcCent, [`${base}/viajantes/${m.vid}/opcionais`]: reg,
        [`viajantes/${own}/${exId}/${m.vid}/opcionais`]: reg, [`viajantes/${own}/${exId}/${m.vid}/valor`]: R.reais(valorCent),
        [`viajantes/${own}/${exId}/${m.vid}/obs`]: obsComOpcionais(m.registro.obs, opcCent)
      });
      if (m.idx >= 0) upd[`${base}/dados/${m.idx}/opcionais`] = Object.keys(m.novo);
    }
    const texto = mudancas.map((m) => `${String(m.pv.nome || "").split(" ")[0]}: ${[...m.add.map((t) => `+ ${t}`), ...m.rem.map((t) => `− ${t}`)].join(", ")}`).join(" · ").slice(0, 300);
    const k = d.ref(`${base}/edicoes`).push().key;
    upd[`${base}/edicoes/${k}`] = { em: Date.now(), por: agencia ? "agencia" : "cliente", quem: String(quem || "").slice(0, 80), deltaCent, totalCent, refeita, ...(aDevolverCent ? { aDevolverCent } : {}), texto };

    try { await d.ref().update(upd); }
    catch (e) { if (desfazerAsaas) await desfazerAsaas().catch(() => {}); throw e; }
    if (apagarAnterior) {
      try { await apagarAnterior(); }
      catch (e) {
        // não conseguiu cancelar a cobrança antiga: volta tudo para não cobrar duas vezes
        await desfazerAsaas().catch(() => {});
        const volta = {
          [`${base}/asaas`]: ped.asaas, [`${base}/totalCent`]: ped.totalCent, [`${base}/parcelas`]: ped.parcelas || 1,
          [`${base}/formaTxt`]: ped.formaTxt || "", [`${base}/vencimento`]: ped.vencimento || null, [`${base}/edicoes/${k}`]: null
        };
        for (const m of mudancas) {
          Object.assign(volta, {
            [`${base}/viajantes/${m.vid}`]: m.pv, [`viajantes/${own}/${exId}/${m.vid}/opcionais`]: m.registro.opcionais || null,
            [`viajantes/${own}/${exId}/${m.vid}/valor`]: m.registro.valor ?? null, [`viajantes/${own}/${exId}/${m.vid}/obs`]: m.registro.obs ?? null,
            [`viajantes/${own}/${exId}/${m.vid}/formaPagamento`]: m.registro.formaPagamento ?? null
          });
          if (m.idx >= 0) volta[`${base}/dados/${m.idx}/opcionais`] = dados[m.idx]?.opcionais || null;
        }
        await d.ref().update(volta);
        throw new ErroUsuario("O Asaas não deixou trocar a cobrança agora. Nada foi alterado; tente de novo em alguns minutos.", 502);
      }
    }

    const resumoAsaas = refeita ? " (cobrança refeita no Asaas)"
      : cobranca?.somada ? ` (somado ${R.brl(cobranca.valorCent)} numa parcela em aberto)`
      : cobranca ? ` (cobrança extra de ${R.brl(cobranca.valorCent)})`
      : ajustes?.feitos.length ? " (descontado das parcelas em aberto)" : "";
    await notificar(own, ex, exId, { tipo: "venda", titulo: agencia ? "Opcionais alterados no sistema" : "Cliente alterou os opcionais",
      texto: `${agencia ? `${quem} · ` : ""}${ped.titular?.nome} (pedido #${pedidoId.slice(-6).toUpperCase()}): ${texto}. Total ${R.brl(ped.totalCent || 0)} → ${R.brl(totalCent)}${resumoAsaas}.${aDevolverCent ? ` Devolver ${R.brl(aDevolverCent)} pelo Asaas (estorno).` : ""}`.slice(0, 300) });
    return { ok: true, totalCent, deltaCent, refeita, cobranca, aDevolverCent,
      ajustes: (ajustes?.feitos || []).map((f) => ({ id: f.id, deCent: f.de, paraCent: f.apagada ? 0 : f.para, apagada: !!f.apagada })) };
  } finally {
    await d.ref(`${base}/editando`).set(null).catch(() => {});
  }
}
