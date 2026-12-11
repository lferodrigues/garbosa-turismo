// Mais ações da Área do cliente:
//  - trocar a poltrona dos viajantes da compra (até a véspera da saída, sem mudar o valor pago);
//  - abrir a passagem (com a compra quitada) e reenviar o e-mail com o PDF;
//  - foto de perfil da conta.
import { db } from "./firebase.js";
import { ErroUsuario } from "./http.js";
import { pedidoDaConta, acoesDoPedido, travar } from "./pedido-cliente.js";
import { veiculosComOcupacao, trocarPoltronas, notificar, R } from "./venda.js";
import { passagensDoPedido } from "./passagem.js";
import { enviarPassagemQuitada } from "./email.js";

const excursaoDe = async (own, exId) => (await (await db()).ref(`excursoes/${own}/${exId}`).get()).val() || {};
const primeiro = (n) => String(n || "").split(" ")[0];

/** Onde cada viajante da compra está sentado agora (o mapa da agência é quem manda: ela pode ter mudado alguém de lugar) */
async function assentosAtuais(own, exId, vids) {
  const mapa = (await (await db()).ref(`poltronas/${own}/${exId}`).get()).val() || {};
  const onde = {};
  for (const [vk, lugares] of Object.entries(mapa)) {
    for (const [n, id] of Object.entries(lugares || {})) if (id && vids.includes(id)) onde[id] = { vk, n: Number(n) };
  }
  return onde;
}

/** CEP de cada viajante (dependente sem endereço usa o do titular), para a regra do ônibus de cada cidade */
function cepsDoPedido(ped) {
  const dados = Array.isArray(ped.dados) ? ped.dados : Object.values(ped.dados || {});
  const doTitular = dados[0]?.endereco?.cep || "";
  return Object.fromEntries(dados.filter((x) => x?.vid).map((x) => [x.vid, x.endereco?.cep || doTitular]));
}

async function contexto(uid, pedidoId) {
  const info = await pedidoDaConta(uid, pedidoId);
  const { own, exId, ped } = info;
  const ex = await excursaoDe(own, exId);
  if (!acoesDoPedido(ped, ex).poltronas) {
    throw new ErroUsuario(["cancelado", "expirado"].includes(ped.status) ? "Esta compra está encerrada." : "A troca de poltronas fica disponível até a véspera da saída.", 409);
  }
  const d = await db();
  const vids = Object.keys(ped.viajantes || {});
  const ativos = [];
  for (const vid of vids) if ((await d.ref(`viajantes/${own}/${exId}/${vid}/nome`).get()).exists()) ativos.push(vid);
  let veiculos = (await veiculosComOcupacao(own, exId, ex)).map((v, i) => ({ ...v, numero: i + 1 }));
  if (ped.veiculoLink && veiculos.some((v) => v.id === ped.veiculoLink)) veiculos = veiculos.filter((v) => v.id === ped.veiculoLink);
  return { info, ex, ativos, veiculos, onde: await assentosAtuais(own, exId, ativos), ceps: cepsDoPedido(ped) };
}

/** GET ?pedido=ID&mapa=1 — mapa para trocar as poltronas: as da compra aparecem como "suas", as dos outros como reservadas */
export async function mapaDoPedido(uid, pedidoId) {
  const { info, ex, ativos, veiculos, onde, ceps } = await contexto(uid, pedidoId);
  const { ped } = info;
  const meus = new Set(Object.values(onde).map((a) => `${a.vk}/${a.n}`));
  const todos = R.veiculosDe(ex).map(([id, v]) => ({ ...v, id }));
  return {
    pedido: pedidoId, destino: ped.excursao?.destino || ex.destino || "Excursão", codigo: pedidoId.slice(-6).toUpperCase(),
    veiculos: veiculos.map((v) => ({ id: v.id, tipo: v.tipo, nome: v.nome, cap: v.cap, numero: v.numero, embarque: v.embarque,
      ocupadas: v.ocupadas.filter((n) => !meus.has(`${v.id}/${n}`)) })),
    pessoas: ativos.filter((vid) => !ped.viajantes[vid].colo).map((vid) => {
      const pv = ped.viajantes[vid];
      return { vid, nome: pv.nome, assento: onde[vid] || null, extraCent: pv.extraCent || 0,
        veiculos: veiculos.filter((v) => R.veiculoLiberado(todos, todos.find((t) => t.id === v.id), ceps[vid])).map((v) => v.id) };
    }),
    colo: ativos.filter((vid) => ped.viajantes[vid].colo).map((vid) => ped.viajantes[vid].nome)
  };
}

/**
 * POST { acao: "poltronas", pedido, poltronas: { vid: { vk, n } } } — troca as poltronas numa transação só
 * (dá para trocar duas pessoas da mesma compra de lugar entre si). O valor da compra não muda:
 * poltrona leito (+ R$ 20) só troca por outra leito, e poltrona comum por outra comum.
 */
export async function trocarPoltronasCliente(uid, pedidoId, escolhas) {
  if (!escolhas || typeof escolhas !== "object" || Array.isArray(escolhas)) throw new ErroUsuario("Escolha as poltronas novas.");
  const { info, ex, ativos, veiculos, onde, ceps } = await contexto(uid, pedidoId);
  const { own, exId, ped } = info;
  const base = `pedidos/${own}/${exId}/${pedidoId}`;
  const todos = R.veiculosDe(ex).map(([id, v]) => ({ ...v, id }));
  const itens = [], usados = new Set();
  for (const [vid, a] of Object.entries(escolhas).slice(0, R.MAX_PESSOAS)) {
    const pv = ped.viajantes?.[vid];
    if (!pv || !ativos.includes(vid)) throw new ErroUsuario("Viajante não encontrado nesta compra.", 404);
    if (pv.colo) throw new ErroUsuario(`${primeiro(pv.nome)} vai no colo e não ocupa poltrona.`);
    const vk = String(a?.vk || ""), n = parseInt(a?.n, 10);
    const v = veiculos.find((x) => x.id === vk);
    if (!v || !(n >= 1 && n <= v.cap)) throw new ErroUsuario(`Escolha uma poltrona válida para ${primeiro(pv.nome)}.`);
    if (!R.veiculoLiberado(todos, todos.find((t) => t.id === vk), ceps[vid])) {
      throw new ErroUsuario(`${primeiro(pv.nome)} não pode viajar no Veículo ${v.numero} (o embarque dele é só para outra cidade/CEP).`);
    }
    if (R.extraAssentoCent(ex, { vk, n }) !== (pv.extraCent || 0)) {
      throw new ErroUsuario(pv.extraCent ? `${primeiro(pv.nome)} comprou poltrona leito: escolha outra poltrona leito.` : `A poltrona ${n} é leito e tem outro valor. Para trocar para o leito, fale com a agência.`);
    }
    const k = `${vk}/${n}`;
    if (usados.has(k)) throw new ErroUsuario("Duas pessoas ficaram na mesma poltrona.");
    usados.add(k);
    const atual = onde[vid];
    if (!atual || atual.vk !== vk || atual.n !== n) itens.push({ vid, vk, n, de: atual });
  }
  if (!itens.length) throw new ErroUsuario("Nenhuma poltrona foi trocada.");

  await travar(`${base}/editando`);
  try {
    await trocarPoltronas(own, exId, itens.map(({ vid, vk, n }) => ({ vid, vk, n })));
    const d = await db();
    const dados = Array.isArray(ped.dados) ? ped.dados : Object.values(ped.dados || {});
    const nomeV = (vk) => (veiculos.length > 1 ? `V${veiculos.find((x) => x.id === vk)?.numero || "?"} · ` : "");
    const texto = itens.map((i) => `${primeiro(ped.viajantes[i.vid].nome)}: ${i.de ? `${nomeV(i.de.vk)}${i.de.n}` : "sem poltrona"} → ${nomeV(i.vk)}${i.n}`).join(" · ").slice(0, 300);
    const upd = {};
    for (const i of itens) {
      upd[`${base}/viajantes/${i.vid}/assento`] = `${i.vk}/${i.n}`;
      const idx = dados.findIndex((x) => x?.vid === i.vid);
      if (idx >= 0) upd[`${base}/dados/${idx}/assento`] = { vk: i.vk, n: i.n };
    }
    upd[`${base}/edicoes/${d.ref(`${base}/edicoes`).push().key}`] = { em: Date.now(), por: "cliente", tipo: "poltronas", texto };
    await d.ref().update(upd);
    await notificar(own, ex, exId, { tipo: "venda", titulo: "Cliente trocou de poltrona",
      texto: `${ped.titular?.nome} (pedido #${pedidoId.slice(-6).toUpperCase()}): ${texto}.`, link: `#/poltronas/${exId}` });
    return { ok: true, trocas: itens.map(({ vid, vk, n }) => ({ vid, vk, n })), texto };
  } finally {
    await (await db()).ref(`${base}/editando`).set(null).catch(() => {});
  }
}

/* ---------- passagem ---------- */
function exigirQuitada(ped) {
  if (["cancelado", "expirado"].includes(ped.status)) throw new ErroUsuario("Esta compra está encerrada.", 409);
  if (ped.status !== "pago") throw new ErroUsuario("A passagem fica disponível quando a compra estiver quitada.", 409);
}

/** POST { acao: "passagem", pedido } — link da página da passagem (titular abre todas as da compra) */
export async function passagemDoCliente(uid, pedidoId) {
  const info = await pedidoDaConta(uid, pedidoId);
  exigirQuitada(info.ped);
  const dados = await passagensDoPedido(info);
  if (!dados.passagens.length || !dados.url) throw new ErroUsuario("A passagem ainda não foi liberada. Atualize a página em alguns instantes.", 409);
  return { ok: true, url: dados.url, qtd: dados.passagens.length, nomes: dados.passagens.map((t) => t.nome) };
}

/** POST { acao: "emailPassagem", pedido } — reenvia o e-mail com o PDF (no máximo um por minuto) */
export async function reenviarPassagem(uid, pedidoId) {
  const info = await pedidoDaConta(uid, pedidoId);
  exigirQuitada(info.ped);
  const ultimo = info.ped.emailPassagem?.em || 0;
  if (Date.now() - ultimo < 60 * 1000) throw new ErroUsuario("Acabamos de enviar o e-mail. Confira a caixa de entrada (e o spam) e tente de novo daqui a um minuto.", 429);
  const r = await enviarPassagemQuitada(info, { forcar: true });
  if (!r.enviado) throw new ErroUsuario(r.motivo || "Não foi possível enviar o e-mail agora.", 409);
  return { ok: true, para: r.para };
}

/* ---------- foto de perfil ---------- */
const FOTO = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const FOTO_MAX = 300 * 1024;   // caracteres do texto base64 (a tela manda ~30 KB)

/** GET ?foto=1 */
export async function lerFoto(uid) {
  return { foto: (await (await db()).ref(`clientesFotos/${uid}/dados`).get()).val() || null };
}

/** POST { acao: "foto", foto: "data:image/jpeg;base64,..." | null } */
export async function salvarFoto(uid, foto) {
  const d = await db();
  if (foto === null || foto === "") { await d.ref(`clientesFotos/${uid}`).set(null); return { ok: true, foto: null }; }
  foto = String(foto || "");
  if (!FOTO.test(foto)) throw new ErroUsuario("Envie uma imagem JPG ou PNG.");
  if (foto.length > FOTO_MAX) throw new ErroUsuario("A foto ficou grande demais. Escolha outra imagem.");
  await d.ref(`clientesFotos/${uid}`).set({ dados: foto, em: Date.now() });
  return { ok: true, foto };
}
