// Regras de servidor da venda online: excursão, cupons, poltronas, pedidos e pagamentos.
import { db, TIMESTAMP } from "./firebase.js";
import { ErroUsuario } from "./http.js";
import { asaas, cancelarCobranca } from "./asaas.js";
import * as R from "../../sistema/js/venda-regras.js";

/* ---------- excursão ---------- */
export async function carregarExcursao(exId) {
  if (!/^[\w-]{6,40}$/.test(exId || "")) throw new ErroUsuario("Link inválido. Confira o endereço enviado pela agência.", 404);
  const d = await db();
  const pub = (await d.ref(`inscricoes/${exId}`).get()).val();
  if (!pub?.owner) throw new ErroUsuario("Excursão não encontrada.", 404);
  const ex = (await d.ref(`excursoes/${pub.owner}/${exId}`).get()).val();
  if (!ex) throw new ErroUsuario("Excursão não encontrada.", 404);
  // oculta no Administrar site: não aparece em lugar nenhum (compra, reserva, poltrona, inscrição)
  if (ocultaNoSite((await d.ref("site/excursoes").get()).val(), exId)) throw new ErroUsuario("Esta excursão não está disponível no momento.", 404, { oculta: true });
  return { exId, own: pub.owner, ex, agencia: pub.agencia || "" };
}

/** Excursão com o link aberto: é o que libera as páginas públicas sem login (poltrona, inscrição, certidão) */
export async function excursaoAberta(exId) {
  const c = await carregarExcursao(exId);
  const pub = (await (await db()).ref(`inscricoes/${exId}`).get()).val() || {};
  if (pub.ativa !== true || c.ex.linkAtivo === false) throw new ErroUsuario("A escolha de poltronas desta excursão está encerrada. Fale com a agência.", 409);
  if (!c.ex.dataSaida || c.ex.dataSaida < R.hojeBR()) throw new ErroUsuario("Esta excursão já partiu.", 409);
  return c;
}

/**
 * A excursão está oculta no site? Sim quando existe item no catálogo ligado a ela e todos esses itens estão ocultos
 * (ativo === false). Excursão que nunca foi para o catálogo não conta como oculta (o link enviado pela agência funciona).
 */
export function ocultaNoSite(site, exId) {
  const ligados = Object.values(site || {}).filter((x) => x && exIdDoSite(x) === exId);
  return ligados.length > 0 && ligados.every((x) => x.ativo === false);
}

export function situacaoVenda(ex, hoje = R.hojeBR()) {
  if (ex.venda?.ativa !== true) return { ativa: false, motivo: "As vendas online desta excursão estão encerradas." };
  if (!ex.dataSaida || ex.dataSaida < hoje) return { ativa: false, motivo: "Esta excursão já partiu." };
  if (!R.precoPessoaCent(ex)) return { ativa: false, motivo: "Esta excursão ainda não tem valor definido." };
  return { ativa: true };
}

/** Fotos da vitrine (local ou veículos) sem entradas quebradas */
export const fotosDe = (lista) => Object.values(lista || {}).filter((f) => f?.caminho).map((f) => ({ caminho: f.caminho, raw: f.raw || "" }));

/** Fotos de cada adicional que ainda existe: { idDoOpcional: [fotos] } */
export const fotosOpcionaisDe = (ex) => Object.fromEntries(R.opcionaisDe(ex).map((o) => [o.id, fotosDe(ex.fotosOpcionais?.[o.id])]));

const txt = (t, max) => String(t || "").trim().slice(0, max);
const dadosVeiculoDe = (d) => ({ empresa: txt(d?.empresa, 80), assentos: Math.max(0, parseInt(d?.assentos, 10) || 0), categoria: txt(d?.categoria, 40), descricao: txt(d?.descricao, 500),
  itens: Object.values(d?.itens || {}).map((x) => txt(x, 20)).filter(Boolean) });

/** Fotos dos veículos, cada uma com os dados do seu veículo */
export const fotosVeiculosDe = (ex) => Object.values(ex?.fotosVeiculos || {}).filter((f) => f?.caminho)
  .map((f) => ({ caminho: f.caminho, raw: f.raw || "", dados: dadosVeiculoDe(f.dados) }));

/** Personalização da vitrine (página Vitrine do painel); veiculo: dados antigos, comuns a todas as fotos */
export const vitrineDe = (ex) => {
  const v = ex?.vitrine || {};
  return { titulo: txt(v.titulo, 120), aviso: txt(v.aviso, 200), ocultarPreco: v.ocultarPreco === true, veiculo: dadosVeiculoDe(v.veiculo) };
};

/** Lista de veículos com as poltronas já ocupadas (só números — nunca nomes) */
export async function veiculosComOcupacao(own, exId, ex) {
  const pol = (await (await db()).ref(`poltronas/${own}/${exId}`).get()).val() || {};
  return R.veiculosDe(ex).map(([id, v]) => {
    const cat = R.VEICULOS[v.tipo] || { nome: v.tipo, cap: 0 };
    const ocupadas = Object.entries(pol[id] || {}).filter(([n, pid]) => !!pid && Number(n) <= cat.cap).map(([n]) => Number(n)).sort((a, b) => a - b);
    const emb = R.embarqueDe(v);
    return { id, tipo: v.tipo, nome: cat.nome, cap: cat.cap, ocupadas, embarque: emb ? { ...emb, texto: R.textoEmbarque(emb) } : null };
  });
}

/**
 * Vagas da excursão para o selo automático. Ocupada = poltrona marcada no mapa OU viajante cadastrado que
 * ocupa poltrona (não colo) — vale o maior dos dois, para contar também quem ainda não foi posicionado no mapa.
 */
export async function vagasDaExcursao(own, exId, ex) {
  // ocupadas = poltronas marcadas no mapa (todos os veículos); viajantes sem poltrona marcada não contam
  const mapa = (await (await db()).ref(`poltronas/${own}/${exId}`).get()).val() || {};
  let cap = 0, ocupadas = 0;
  for (const [vk, v] of R.veiculosDe(ex)) {
    const c = R.VEICULOS[v.tipo]?.cap || 0;
    cap += c;
    ocupadas += Object.entries(mapa[vk] || {}).filter(([n, pid]) => pid && Number(n) <= c).length;
  }
  return { selo: R.seloVagas(cap, ocupadas), livres: Math.max(0, cap - ocupadas), cap };
}

/** Id da excursão do sistema por trás de um item do catálogo: o campo exId ou o link sistema/comprar|inscricao|reservar|poltrona.html?e=ID */
export function exIdDoSite(x) {
  if (x?.exId && /^[\w-]{1,128}$/.test(x.exId)) return x.exId;
  const m = String(x?.link || "").match(/sistema\/(?:comprar|inscricao|reservar|poltrona)\.html\?e=([\w-]{1,128})/);
  return m ? m[1] : "";
}

/**
 * Confere o CEP: quem tem veículo certo só vai nele, e veículo com embarque próprio só recebe CEP da cidade.
 * vLink: link de um veículo só. A agência escolheu o veículo, então só vale o embarque próprio dele.
 */
export function conferirEmbarque(ex, pessoas, cepDe, vLink = "") {
  const todos = R.veiculosDe(ex).map(([id, v]) => ({ ...v, id }));
  const lista = vLink ? todos.filter((v) => v.id === vLink) : todos;
  pessoas.forEach((p, i) => {
    const v = p.assento && lista.find((x) => x.id === p.assento.vk);
    if (!v || R.veiculoLiberado(lista, v, cepDe(p))) return;
    const quem = String(p.nome || "").split(" ")[0] || `a pessoa ${i + 1}`;
    const certo = R.veiculoDoCep(lista, cepDe(p));
    if (certo) throw new ErroUsuario(`Quem é do CEP ${R.mascaraCep(cepDe(p))} viaja no Veículo ${lista.indexOf(certo) + 1}. Escolha nele a poltrona de ${quem}.`, 400, { etapa: "poltronas", pessoa: i });
    const e = R.embarqueDe(v);
    throw new ErroUsuario(`O ônibus da poltrona de ${quem} é só para quem mora em ${e.cidade || "outra cidade"} (CEP ${e.ceps.map((c) => (c.length === 8 ? c.replace(/(\d{5})(\d{3})/, "$1-$2") : c)).join(", ")}). Escolha uma poltrona no outro ônibus.`, 400, { etapa: "poltronas", pessoa: i });
  });
}

/** Link de um veículo só: a poltrona precisa ser nesse veículo */
export function conferirVeiculoDoLink(pessoas, vLink) {
  if (!vLink) return;
  pessoas.forEach((p, i) => {
    if (p.assento && p.assento.vk !== vLink) throw new ErroUsuario(`Este link é de outro veículo. Escolha de novo a poltrona de ${String(p.nome || "").split(" ")[0] || `a pessoa ${i + 1}`}.`, 400, { etapa: "poltronas", pessoa: i });
  });
}

/* ---------- cupom ---------- */
export async function lerCupom(exId, ex, codigo) {
  const cod = R.normCupom(codigo);
  if (!cod) return null;
  const cupom = ex.cupons?.[cod];
  if (!cupom) return { codigo: cod, ok: false, motivo: "Cupom não encontrado para esta excursão." };
  const usos = (await (await db()).ref(`vendasUso/${exId}/${cod}`).get()).val() || 0;
  return { codigo: cod, limite: parseInt(cupom.limite, 10) || 0, ...R.avaliarCupom(cupom, usos) };
}

/** Soma (ou subtrai) usos do cupom de forma atômica, respeitando o limite total */
export async function usarCupom(exId, codigo, qtd, limite) {
  if (!codigo || !qtd) return;
  const r = await (await db()).ref(`vendasUso/${exId}/${codigo}`).transaction((u) => {
    const atual = Number(u) || 0;
    if (qtd > 0 && limite > 0 && atual + qtd > limite) return; // aborta
    return Math.max(0, atual + qtd);
  });
  if (!r.committed) throw new ErroUsuario("As vagas deste cupom acabaram de se esgotar. Atualize a página e tente de novo.", 409);
}

/* ---------- poltronas ---------- */
/** Reserva as poltronas numa transação: ou todas, ou nenhuma */
export async function reservarPoltronas(own, exId, assentos) {
  if (!assentos.length) return;
  let ocupadas = [];
  const r = await (await db()).ref(`poltronas/${own}/${exId}`).transaction((atual) => {
    const mapa = atual || {};
    ocupadas = assentos.filter((a) => mapa[a.vk]?.[a.n]);
    if (ocupadas.length) return; // aborta
    for (const a of assentos) {
      if (!mapa[a.vk] || typeof mapa[a.vk] !== "object") mapa[a.vk] = {};
      mapa[a.vk][a.n] = a.vid;
    }
    return mapa;
  });
  if (!r.committed) {
    throw new ErroUsuario(`A(s) poltrona(s) ${ocupadas.map((a) => a.n).join(", ")} acabou(aram) de ser reservada(s) por outra pessoa. Escolha outra(s).`, 409,
      { poltronasOcupadas: ocupadas.map((a) => ({ vk: a.vk, n: a.n })) });
  }
}

/**
 * Troca/reserva poltronas numa transação só: cada item { vid, vk, n } tira o viajante de onde
 * ele estava (se estava) e coloca na poltrona nova; { vid, sair: true } só libera.
 * Se alguma poltrona nova estiver com outra pessoa, nada muda.
 */
export async function trocarPoltronas(own, exId, itens) {
  if (!itens.length) return;
  const vids = new Set(itens.map((a) => a.vid));
  let ocupadas = [];
  const r = await (await db()).ref(`poltronas/${own}/${exId}`).transaction((atual) => {
    const mapa = atual || {};
    for (const vk of Object.keys(mapa)) {
      const m = mapa[vk];
      if (!m || typeof m !== "object") continue;
      for (const n of Object.keys(m)) if (vids.has(m[n])) m[n] = null;
    }
    const novos = itens.filter((a) => !a.sair);
    ocupadas = novos.filter((a) => mapa[a.vk]?.[a.n]);
    if (ocupadas.length) return; // aborta
    for (const a of novos) {
      if (!mapa[a.vk] || typeof mapa[a.vk] !== "object") mapa[a.vk] = {};
      mapa[a.vk][a.n] = a.vid;
    }
    return mapa;
  });
  if (!r.committed) {
    throw new ErroUsuario(`A(s) poltrona(s) ${ocupadas.map((a) => a.n).join(", ")} acabou(aram) de ser reservada(s) por outra pessoa. Escolha outra(s).`, 409,
      { poltronasOcupadas: ocupadas.map((a) => ({ vk: a.vk, n: a.n })) });
  }
}

/** Libera só as poltronas que ainda pertencem a estes viajantes */
export async function liberarPoltronas(own, exId, vids) {
  const set = new Set(vids);
  if (!set.size) return;
  await (await db()).ref(`poltronas/${own}/${exId}`).transaction((atual) => {
    if (!atual) return atual;
    for (const vk of Object.keys(atual)) {
      const m = atual[vk];
      if (!m || typeof m !== "object") continue;
      for (const n of Object.keys(m)) if (set.has(m[n])) m[n] = null;
    }
    return atual;
  });
}

/* ---------- notificações (sininho do sistema) ---------- */
export async function notificar(own, ex, exId, n) {
  const d = await db(), ts = await TIMESTAMP();
  const uids = [own, ...Object.keys(ex?.colaboradores || {})];
  const upd = {};
  for (const uid of new Set(uids)) {
    const k = d.ref(`notificacoes/${uid}`).push().key;
    upd[`notificacoes/${uid}/${k}`] = {
      tipo: n.tipo || "venda", titulo: String(n.titulo).slice(0, 120), texto: String(n.texto || "").slice(0, 300),
      link: n.link || `#/financeiro/${exId}`, exId, de: "asaas", deNome: "Venda online", lida: false, em: ts
    };
  }
  await d.ref().update(upd).catch((e) => console.warn("notificação", e.message));
}

/* ---------- pedidos ---------- */
export async function lerPedido(pedidoId) {
  if (!/^[\w-]{6,40}$/.test(pedidoId || "")) return null;
  const d = await db();
  const idx = (await d.ref(`pedidosIdx/${pedidoId}`).get()).val();
  if (!idx) return null;
  const ped = (await d.ref(`pedidos/${idx.own}/${idx.exId}/${pedidoId}`).get()).val();
  return ped ? { pedidoId, own: idx.own, exId: idx.exId, ped } : null;
}

/**
 * Desfaz um pedido sem pagamento: cancela no Asaas, libera poltronas, remove os viajantes
 * e devolve as vagas do cupom. Os dados ficam guardados no próprio pedido.
 */
export async function desfazerPedido({ pedidoId, own, exId, ped }, status, motivo) {
  const d = await db();
  const vids = Object.keys(ped.viajantes || {});
  await cancelarCobranca(ped.asaas);
  await liberarPoltronas(own, exId, vids);
  const upd = {
    [`pedidos/${own}/${exId}/${pedidoId}/status`]: status,
    [`pedidos/${own}/${exId}/${pedidoId}/motivo`]: motivo,
    [`pedidos/${own}/${exId}/${pedidoId}/encerradoEm`]: Date.now()
  };
  vids.forEach((vid) => { upd[`viajantes/${own}/${exId}/${vid}`] = null; });
  if (ped.titular?.cpf) {
    const atual = (await d.ref(`vendasCpf/${exId}/${ped.titular.cpf}`).get()).val();
    if (atual === pedidoId) upd[`vendasCpf/${exId}/${ped.titular.cpf}`] = null;
  }
  await d.ref().update(upd);
  if (ped.cupom && ped.cupomPessoas) await usarCupom(exId, ped.cupom, -ped.cupomPessoas, 0).catch(() => {});
}

/** Cobranças do pedido no Asaas: { existe: false } se foram todas apagadas; senão a lista (sem as apagadas) */
export async function cobrancasDoPedido(ped) {
  const a = ped.asaas || {};
  if (!a.installment && !a.payment) return { existe: false, lista: [] };
  try {
    let lista;
    if (a.installment) {
      const r = await asaas("GET", `/installments/${a.installment}/payments?limit=100`);
      if (!Array.isArray(r?.data)) throw new Error("resposta do Asaas sem a lista de parcelas");
      lista = r.data;
    } else {
      const r = await asaas("GET", `/payments/${a.payment}`);
      if (!r?.id) throw new Error("resposta do Asaas sem a cobrança");
      lista = [r];
    }
    // só conta como "apagada" o que o Asaas diz claramente que foi apagado (ou não existe mais)
    const vivas = lista.filter((x) => x && x.deleted !== true);
    // cobranças extras (opcionais acrescentados depois): entram na lista, mas não decidem se o pedido "existe"
    const extras = [];
    for (const id of Object.keys(a.extras || {})) {
      const x = await asaas("GET", `/payments/${id}`).catch((e) => { if (e.status === 404) return null; throw e; });
      if (x?.id && x.deleted !== true) extras.push(x);
    }
    return { existe: vivas.length > 0, lista: [...vivas, ...extras] };
  } catch (e) {
    if (e.status === 404) return { existe: false, lista: [] };
    throw e; // Asaas fora do ar: não decide nada
  }
}

/**
 * Pedido aguardando pagamento cuja cobrança não existe mais no Asaas (apagada lá): cancela no sistema.
 * Devolve true se cancelou. Se o Asaas não responder, não mexe em nada.
 */
export async function cancelarSeApagadoNoAsaas(info, motivo = "Cobrança apagada no Asaas") {
  if (info?.ped?.status !== "aguardando") return false;
  try {
    if ((await cobrancasDoPedido(info.ped)).existe) return false;
  } catch { return false; }
  await desfazerPedido(info, "cancelado", motivo);
  info.ped.status = "cancelado"; info.ped.motivo = motivo;
  return true;
}

const PAGA = new Set(["RECEIVED", "CONFIRMED", "RECEIVED_IN_CASH"]);
/**
 * A agência excluiu a compra (ou um viajante dela) no sistema: encerra o pedido inteiro.
 * Sem pagamento → cancela a cobrança no Asaas, libera poltronas e tira os viajantes.
 * Com pagamento → apaga no Asaas só as parcelas ainda não pagas e encerra; o que já foi pago precisa de estorno no Asaas.
 * Devolve { pagoCent } (quanto já tinha sido pago).
 */
export async function encerrarPedido(info, motivo) {
  const { pedidoId, own, exId, ped } = info;
  const d = await db();
  if (ped.status === "aguardando") { await desfazerPedido(info, "cancelado", motivo); return { pagoCent: 0 }; }
  const vids = Object.keys(ped.viajantes || {});
  if (!["cancelado", "expirado"].includes(ped.status)) {
    try {
      const { lista } = await cobrancasDoPedido(ped);
      for (const pg of lista.filter((x) => !PAGA.has(x.status))) {
        try { await asaas("DELETE", `/payments/${pg.id}`); } catch (e) { console.warn("apagar parcela", pg.id, e.message); }
      }
    } catch (e) { console.warn("parcelas do pedido", e.message); }
  }
  await liberarPoltronas(own, exId, vids);
  const upd = { [`pedidos/${own}/${exId}/${pedidoId}/encerradoEm`]: Date.now() };
  if (!["cancelado", "expirado"].includes(ped.status)) {
    upd[`pedidos/${own}/${exId}/${pedidoId}/status`] = "cancelado";
    upd[`pedidos/${own}/${exId}/${pedidoId}/motivo`] = motivo;
  }
  vids.forEach((vid) => { upd[`viajantes/${own}/${exId}/${vid}`] = null; });
  if (ped.titular?.cpf) {
    const atual = (await d.ref(`vendasCpf/${exId}/${ped.titular.cpf}`).get()).val();
    if (atual === pedidoId) upd[`vendasCpf/${exId}/${ped.titular.cpf}`] = null;
  }
  await d.ref().update(upd);
  return { pagoCent: Math.max(0, ped.recebidoCent || 0) };
}

/** Reparte um valor (centavos) entre os viajantes do pedido, proporcional ao valor de cada um */
export function repartir(valorCent, viajantes) {
  const itens = Object.entries(viajantes || {}).filter(([, v]) => v.valorCent > 0);
  const total = itens.reduce((s, [, v]) => s + v.valorCent, 0);
  if (!total) return {};
  const partes = {};
  let usado = 0;
  itens.forEach(([vid, v], i) => {
    const parte = i === itens.length - 1 ? valorCent - usado : Math.floor((valorCent * v.valorCent) / total);
    partes[vid] = parte; usado += parte;
  });
  return partes;
}

export { R };
