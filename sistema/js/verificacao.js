// Garbosa Verificação (PWA): conferência de embarque no celular, só para o administrador.
// Entra com e-mail e senha → escolhe a excursão → escolhe o ponto (embarque, paradas e volta) e o veículo →
// dá baixa lendo o QR Code da passagem ou digitando o CPF/RG. Também cadastra as paradas e mostra o mapa do veículo.
// As leituras são as mesmas da tela "Conferência de embarque" do Garbosa System (viajantes/.../leituras).
import { auth, db, ADMIN_EMAIL } from "./firebase.js?v=8";
import { signInWithEmailAndPassword, onAuthStateChanged, signOut, sendPasswordResetEmail } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { ref, get, onValue, push, set, update } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import * as R from "./venda-regras.js?v=32";
import { iniciarLeitor } from "./leitor-qr.js?v=1";
import { htmlOnibus } from "./mapa-onibus.js?v=4";
import { criarRobo } from "./robo.js?v=1";
import { ligarOlhos } from "./olho-senha.js?v=1";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const APP = () => $("#vfApp");
const hora = (em) => new Date(em).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const primeiro = (n) => String(n || "").split(" ")[0];
const lembrar = (k, v) => { try { v === undefined ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* sem armazenamento */ } };
const lido = (k) => { try { return localStorage.getItem(k) || ""; } catch { return ""; } };
const REPETE_MS = 4000;
const DOCS = { RG: "RG", CNH: "CNH", CERTIDAO: "Certidão de nascimento" };

const S = {
  user: null, perfil: null, lista: null, agencias: {}, antigas: false,
  sel: null, ex: null, vias: {}, mapa: {}, desligar: [],
  ponto: "", vk: "", aba: "verificar", filtro: "faltam", busca: "",
  resumo: null, parar: null, som: null, ultimo: "", ultimoEm: 0, incompleto: "", trava: null
};

/* =========================================================
   avisos (toast, som e vibração)
========================================================= */
function toast(t, tipo = "") {
  const el = $("#vfToast");
  el.textContent = t; el.className = `vf-toast ${tipo}`;
  clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.add("hidden"), 3200);
}
function avisar(tipo) {
  try {
    if (S.som) {
      ({ ok: [[880, 0]], alerta: [[520, 0], [520, 0.2]], erro: [[200, 0], [200, 0.2]], todos: [[660, 0], [880, 0.17], [1100, 0.34]] }[tipo] || []).forEach(([f, ini]) => {
        const o = S.som.createOscillator(), g = S.som.createGain();
        o.frequency.value = f; g.gain.value = 0.2; o.connect(g); g.connect(S.som.destination);
        o.start(S.som.currentTime + ini); o.stop(S.som.currentTime + ini + 0.14);
      });
    }
  } catch { /* sem som */ }
  navigator.vibrate?.({ ok: 80, alerta: [80, 60, 80], erro: [220, 80, 220], todos: [120, 60, 120, 60, 240] }[tipo]);
}
const ligarSom = () => { try { S.som ||= new (window.AudioContext || window.webkitAudioContext)(); S.som.resume?.(); } catch { /* sem som */ } };

/* =========================================================
   acesso: só o administrador
========================================================= */
onAuthStateChanged(auth, async (u) => {
  pararCamera();
  if (!u) { S.user = null; return telaLogin(); }
  if ((u.email || "").toLowerCase() !== ADMIN_EMAIL) {
    await signOut(auth);
    return telaLogin("Esta conta não tem acesso à Verificação. Entre com o e-mail do administrador.");
  }
  S.user = u;
  try { S.perfil = (await get(ref(db, `usuarios/${u.uid}`))).val() || {}; } catch { S.perfil = {}; }
  const guardada = lido("vf-excursao");
  if (guardada && !S.sel) {
    const [own, id] = guardada.split("/");
    if (own && id) return abrirExcursao(own, id, true);
  }
  telaExcursoes();
});

function telaLogin(aviso = "") {
  desligarExcursao();
  APP().innerHTML = `<main class="vf-login">
    <div class="vf-marca"><img src="/Assets/img/app/verificacao-192.png" alt=""><div><strong>Garbosa</strong><span>Verificação</span></div></div>
    <form class="vf-card" id="fLogin" novalidate>
      <h1>Entrar</h1>
      <p class="vf-sub">Conferência de embarque · acesso do administrador</p>
      <label>E-mail<input type="email" id="lEmail" autocomplete="email" inputmode="email" required></label>
      <label>Senha<input type="password" id="lSenha" autocomplete="current-password" required minlength="6"></label>
      <div id="lRobo"></div>
      <button type="submit" class="btn btn-primary btn-block vf-grande">Entrar</button>
      <button type="button" class="link-btn" id="lEsqueci">Esqueci minha senha</button>
      <p class="login-msg ${aviso ? "erro" : ""}" id="lMsg" role="alert">${esc(aviso)}</p>
    </form>
    <p class="vf-rodape"><a href="/">garbosaturismo.com.br</a></p>
  </main>`;
  ligarOlhos($("#fLogin"));
  const robo = criarRobo($("#lRobo"));
  const msg = (t, tipo = "erro") => { $("#lMsg").textContent = t; $("#lMsg").className = `login-msg ${tipo}`; };
  const naoRobo = async () => { msg("Conferindo “Não sou um robô”…", "info"); try { await robo.conferir(); return true; } catch (e) { msg(e.message); return false; } };
  $("#fLogin").addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = $("#lEmail").value.trim().toLowerCase(), senha = $("#lSenha").value;
    if (!R.emailValido(email) || senha.length < 6) return msg("Informe o e-mail e a senha.");
    if (email !== ADMIN_EMAIL) return msg("A Verificação é só para o administrador.");
    const b = $("#fLogin [type=submit]"); b.disabled = true;
    if (!(await naoRobo())) { b.disabled = false; return; }
    msg("Entrando…", "info");
    try { await signInWithEmailAndPassword(auth, email, senha); }
    catch (err) { msg(["auth/invalid-credential", "auth/wrong-password", "auth/user-not-found"].includes(err.code) ? "E-mail ou senha incorretos." : err.code === "auth/too-many-requests" ? "Muitas tentativas. Aguarde alguns minutos." : "Não foi possível entrar. Verifique a internet."); }
    b.disabled = false;
  });
  $("#lEsqueci").onclick = async () => {
    const email = $("#lEmail").value.trim();
    if (!R.emailValido(email)) return msg("Digite o e-mail acima e toque de novo em “Esqueci minha senha”.");
    if (!(await naoRobo())) return;
    try { await sendPasswordResetEmail(auth, email); msg(`Enviamos o link para criar uma nova senha em ${email}.`, "ok"); }
    catch { msg("Não foi possível enviar agora."); }
  };
}

/* =========================================================
   excursões
========================================================= */
async function carregarLista() {
  const [ex, us] = await Promise.all([get(ref(db, "excursoes")), get(ref(db, "usuarios")).catch(() => null)]);
  S.agencias = Object.fromEntries(Object.entries(us?.val() || {}).map(([uid, u]) => [uid, u?.empresa || u?.nome || ""]));
  S.lista = Object.entries(ex.val() || {}).flatMap(([own, exs]) => Object.entries(exs || {}).filter(([, e]) => e?.dataSaida).map(([id, e]) => ({ own, id, e })));
}

async function telaExcursoes() {
  desligarExcursao();
  S.sel = null;
  APP().innerHTML = `${topo("Escolha a excursão", "", false)}<main class="vf-conteudo"><p class="vf-carregando-txt"><i class="fa-solid fa-spinner fa-spin"></i> Carregando excursões…</p></main>`;
  ligarTopo();
  try { await carregarLista(); }
  catch (e) { console.error(e); $(".vf-conteudo").innerHTML = `<div class="vf-vazio"><p>Não foi possível carregar as excursões. Verifique a internet.</p><button class="btn btn-light" id="tentar">Tentar de novo</button></div>`; $("#tentar").onclick = telaExcursoes; return; }
  desenharExcursoes();
}
function desenharExcursoes() {
  const hoje = R.hojeBR(), limite = R.somarDias(hoje, -2);
  const proximas = S.lista.filter((x) => (x.e.dataRetorno || x.e.dataSaida) >= limite).sort((a, b) => a.e.dataSaida.localeCompare(b.e.dataSaida));
  const antigas = S.lista.filter((x) => !proximas.includes(x)).sort((a, b) => b.e.dataSaida.localeCompare(a.e.dataSaida));
  const card = (x) => {
    const pontos = R.pontosDe(x.e).length, veics = R.veiculosDe(x.e).length;
    const hojeSai = x.e.dataSaida === hoje;
    return `<button type="button" class="vf-ex ${hojeSai ? "hoje" : ""}" data-own="${esc(x.own)}" data-id="${esc(x.id)}">
      <span class="vf-ex-data"><strong>${esc(R.fData(x.e.dataSaida).slice(0, 5))}</strong><small>${hojeSai ? "HOJE" : esc(x.e.dataSaida.slice(0, 4))}</small></span>
      <span class="vf-ex-info"><strong>${esc(x.e.destino || "Excursão")}</strong>
        <small>${esc(S.agencias[x.own] || "")}${x.e.horaSaida ? ` · saída ${esc(x.e.horaSaida)}` : ""}</small>
        <small><i class="fa-solid fa-bus"></i> ${veics} veículo${veics === 1 ? "" : "s"} · <i class="fa-solid fa-location-dot"></i> ${pontos ? `${pontos} ponto${pontos === 1 ? "" : "s"}` : "sem paradas"}</small></span>
      <i class="fa-solid fa-chevron-right"></i></button>`;
  };
  $(".vf-conteudo").innerHTML = `
    <label class="vf-busca"><i class="fa-solid fa-magnifying-glass"></i><input type="search" id="buscaEx" placeholder="Buscar excursão" value="${esc(S.busca)}"></label>
    <h2 class="vf-titulo">Próximas e em andamento</h2>
    <div class="vf-lista" id="lProx">${proximas.map(card).join("") || `<p class="vf-vazio">Nenhuma excursão marcada.</p>`}</div>
    <button type="button" class="btn btn-light btn-block" id="btnAntigas">${S.antigas ? "Esconder" : "Ver"} excursões que já aconteceram (${antigas.length})</button>
    ${S.antigas ? `<div class="vf-lista">${antigas.map(card).join("")}</div>` : ""}`;
  $$("[data-own]").forEach((b) => b.addEventListener("click", () => abrirExcursao(b.dataset.own, b.dataset.id)));
  $("#btnAntigas").onclick = () => { S.antigas = !S.antigas; desenharExcursoes(); };
  $("#buscaEx").addEventListener("input", (e) => {
    const t = e.target.value.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
    $$(".vf-ex").forEach((b) => { b.hidden = t && !b.textContent.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").includes(t); });
  });
}

/* =========================================================
   excursão aberta (dados ao vivo: outras equipes conferindo aparecem na hora)
========================================================= */
function desligarExcursao() {
  pararCamera();
  S.desligar.forEach((f) => f()); S.desligar = [];
}
function abrirExcursao(own, id, automatico = false) {
  desligarExcursao();
  Object.assign(S, { sel: { own, id }, ex: null, vias: {}, mapa: {}, resumo: null, incompleto: "", ultimo: "" });
  lembrar("vf-excursao", `${own}/${id}`);
  const salvo = lido(`vf-ponto-${id}`).split("|");
  S.ponto = salvo[0] || ""; S.vk = salvo[1] || "";
  APP().innerHTML = `<p class="vf-carregando-txt"><i class="fa-solid fa-spinner fa-spin"></i> Abrindo a excursão…</p>`;
  let prontos = 0;
  const chegou = () => { if (++prontos >= 3) desenhar(); };
  const ouvir = (caminho, chave) => {
    let primeira = true;
    S.desligar.push(onValue(ref(db, caminho), (snap) => {
      S[chave] = snap.val() || (chave === "ex" ? null : {});
      if (primeira) { primeira = false; return chegou(); }
      if (prontos >= 3) desenhar(true);
    }, (e) => { console.error(e); toast("Sem permissão para ler esta excursão.", "erro"); }));
  };
  ouvir(`excursoes/${own}/${id}`, "ex");
  ouvir(`viajantes/${own}/${id}`, "vias");
  ouvir(`poltronas/${own}/${id}`, "mapa");
  setTimeout(() => { if (prontos < 3 && automatico) { lembrar("vf-excursao"); telaExcursoes(); } }, 12000);
}

const lista = () => Object.entries(S.vias || {}).filter(([, p]) => p?.nome);
const porId = () => Object.fromEntries(lista());
const pontoAtual = () => R.pontosDe(S.ex).find((p) => p.id === S.ponto) || null;
const veiculos = () => R.veiculosDe(S.ex);
const conf = () => R.conferenciaDoPonto(lista(), S.mapa, S.ex, S.ponto, S.vk);
function nomeVeic(vk, curto = false) {
  const vs = veiculos(), i = vs.findIndex(([k]) => k === vk), pre = R.prefixoDe(S.ex, vk);
  const nome = vs.length > 1 ? `Veículo ${i + 1}` : "Veículo";
  return curto ? `${nome}${pre ? ` · ${pre}` : ""}` : `${nome} · ${R.VEICULOS[vs[i]?.[1]?.tipo]?.nome || ""}${pre ? ` · prefixo ${pre}` : ""}`;
}
function poltronaDe(vid) {
  for (const [vk, lugares] of Object.entries(S.mapa || {})) for (const [n, id] of Object.entries(lugares || {})) if (id === vid) return { vk, n: Number(n) };
  return null;
}
function rotuloPoltrona(vid) {
  const p = porId()[vid];
  if (p?.colo) return "Colo";
  const a = poltronaDe(vid);
  if (!a) return "Sem poltrona";
  return veiculos().length > 1 ? `V${veiculos().findIndex(([k]) => k === a.vk) + 1} · ${a.n}` : `Poltrona ${a.n}`;
}
function statusPag(p) {
  const valor = R.centavos(p.valor), pago = R.pagoCentDe(p);
  if (p.guia && valor <= 0) return { id: "isento", nome: "Guia", ok: true };
  if (valor <= 0) return { id: "isento", nome: "Sem valor", ok: true };
  if (pago >= valor) return { id: "pago", nome: "Pago", ok: true };
  if (pago > 0) return { id: "parcial", nome: `Parcial · falta ${R.brl(valor - pago)}`, ok: true };
  return { id: "pendente", nome: "Sem pagamento", ok: false };
}

/* =========================================================
   baixa (leitura) e desfazer
========================================================= */
async function darBaixa(vid, modo) {
  const p = porId()[vid], ponto = pontoAtual();
  if (!p || !ponto) return;
  const antes = R.leituraNoPonto(p, ponto.id);
  if (antes) {
    S.resumo = { vid, tipo: "alerta", titulo: `${primeiro(p.nome)} já teve baixa às ${hora(antes.em)}`, nota: "Nada foi registrado de novo." };
    avisar("alerta"); return desenhar(true);
  }
  const certo = conf().vkDe(vid);
  const errado = veiculos().length > 1 && certo && certo !== S.vk;
  const dados = { ponto: ponto.id, pontoNome: ponto.nome, trecho: ponto.trecho, tipo: ponto.tipo, em: Date.now(), prefixo: R.prefixoDe(S.ex, S.vk), vk: S.vk,
    por: S.perfil?.nome || S.user?.email || "Administrador", porUid: S.user?.uid || "", modo, origem: "verificacao" };
  // grava sem esperar a resposta: sem sinal, o Firebase guarda e envia quando a conexão voltar (com o app aberto)
  set(push(ref(db, `viajantes/${S.sel.own}/${S.sel.id}/${vid}/leituras`)), dados).catch((e) => { console.error(e); toast("A baixa não foi gravada. Tente de novo.", "erro"); });
  S.vias[vid] = { ...p, leituras: { ...(p.leituras || {}), [`local${Date.now()}`]: dados } };
  const feito = ponto.tipo === "embarque" ? (ponto.trecho === "volta" ? "Embarcou na volta" : "Embarcou") : "Voltou ao ônibus";
  S.resumo = { vid, tipo: errado ? "alerta" : "ok", titulo: `${feito} · ${hora(dados.em)}`, nota: errado ? `Atenção: a poltrona é no ${nomeVeic(certo, true)}.` : "" };
  avisar(S.resumo.tipo);
  desenhar(true);
}
async function desfazer(vid) {
  const p = porId()[vid], ponto = pontoAtual();
  if (!p || !ponto) return;
  const chaves = Object.entries(p.leituras || {}).filter(([, l]) => l?.ponto === ponto.id).map(([k]) => k);
  if (!chaves.length) return;
  if (!confirm(`Desfazer a baixa de ${p.nome} em “${ponto.nome}”?`)) return;
  try {
    await update(ref(db, `viajantes/${S.sel.own}/${S.sel.id}/${vid}/leituras`), Object.fromEntries(chaves.filter((k) => !k.startsWith("local")).map((k) => [k, null])));
    toast("Baixa desfeita");
    S.resumo = { vid, tipo: "alerta", titulo: "Baixa desfeita", nota: `${primeiro(p.nome)} voltou para a lista de quem falta.` };
  } catch (e) { console.error(e); toast("Não foi possível desfazer agora.", "erro"); }
}

/* ---------- QR Code ---------- */
function lerQr(texto) {
  const agora = Date.now();
  if (texto === S.ultimo && agora - S.ultimoEm < REPETE_MS) { S.ultimoEm = agora; return; }
  S.ultimo = texto; S.ultimoEm = agora;
  const token = R.tokenDoQr(texto), vias = lista();
  const vid = token ? vias.find(([, p]) => p.passagemToken === token)?.[0] : null;
  const erro = (titulo, id = null, nota = "Baixa não registrada.") => { S.resumo = { vid: id, tipo: "erro", titulo, nota, semPagamento: !!id }; avisar("erro"); desenhar(true); };
  if (!token) return erro("Este QR Code não é uma passagem");
  if (!vid) return erro("Passagem de outra excursão ou cancelada");
  if (!R.passagensLiberadas(vias).has(vid)) return erro("Passagem sem pagamento", vid, "Confira com a agência. Se estiver tudo certo, dê a baixa abaixo.");
  darBaixa(vid, "qr");
}
async function alternarCamera() {
  if (S.parar) { pararCamera(); return desenhar(true); }
  ligarSom();
  const b = $("#btnCamera"); if (b) b.disabled = true;
  $(".vf-cam")?.classList.remove("hidden");
  try {
    S.parar = await iniciarLeitor($("#vfVideo"), lerQr);
    try { S.trava = await navigator.wakeLock?.request("screen"); } catch { /* sem trava de tela */ }
  } catch (e) { toast(e.message, "erro"); S.parar = null; }
  desenhar(true);
}
function pararCamera() {
  S.parar?.(); S.parar = null;
  S.trava?.release?.().catch?.(() => {}); S.trava = null;
}
document.addEventListener("visibilitychange", () => { if (document.hidden && S.parar) { pararCamera(); desenhar(true); } });

/* ---------- CPF / RG ---------- */
function buscarDoc(termo) {
  ligarSom();
  const ids = R.buscarDocumento(lista(), termo);
  if (!ids.length) { S.resumo = { tipo: "erro", titulo: "Nenhum passageiro com esse CPF/RG", nota: "Confira os números ou procure pelo nome na aba Lista." }; avisar("erro"); return desenhar(true); }
  if (ids.length > 1) { S.resumo = { tipo: "alerta", titulo: `${ids.length} passageiros com esse documento`, escolher: ids }; return desenhar(true); }
  const p = porId()[ids[0]], st = statusPag(p);
  S.resumo = { vid: ids[0], tipo: st.ok ? "info" : "erro", titulo: st.ok ? "Passageiro encontrado" : "Passageiro sem pagamento", nota: st.ok ? "" : "Confira com a agência antes de dar a baixa.", confirmar: true };
  desenhar(true);
}

/* =========================================================
   desenho das telas
========================================================= */
function topo(titulo, sub = "", voltar = true) {
  return `<header class="vf-topo">
    ${voltar ? `<button type="button" class="vf-ic" id="tVoltar" aria-label="Trocar de excursão"><i class="fa-solid fa-arrow-left"></i></button>` : `<img src="/Assets/img/app/verificacao-192.png" alt="" class="vf-logo">`}
    <div class="vf-topo-txt"><strong>${esc(titulo)}</strong>${sub ? `<small>${esc(sub)}</small>` : `<small>${esc(S.perfil?.nome || S.user?.email || "")}</small>`}</div>
    <button type="button" class="vf-ic" id="tSair" aria-label="Sair"><i class="fa-solid fa-right-from-bracket"></i></button>
  </header>`;
}
function ligarTopo() {
  $("#tVoltar")?.addEventListener("click", () => { lembrar("vf-excursao"); telaExcursoes(); });
  $("#tSair")?.addEventListener("click", async () => { if (confirm("Sair da Verificação?")) { lembrar("vf-excursao"); desligarExcursao(); await signOut(auth); } });
}

/** atualizacao = chegou dado novo: redesenha sem derrubar a câmera nem o que está sendo digitado */
function desenhar(atualizacao = false) {
  if (!S.sel) return;
  if (!S.ex) { APP().innerHTML = `${topo("Excursão não encontrada")}<main class="vf-conteudo"><p class="vf-vazio">Ela pode ter sido excluída.</p></main>`; return ligarTopo(); }
  const pontos = R.pontosDe(S.ex), vs = veiculos();
  if (!pontos.some((p) => p.id === S.ponto)) S.ponto = pontos[0]?.id || "";
  if (!vs.some(([k]) => k === S.vk)) S.vk = vs[0]?.[0] || "";
  lembrar(`vf-ponto-${S.sel.id}`, `${S.ponto}|${S.vk}`);
  const sub = `${R.fData(S.ex.dataSaida)}${S.agencias[S.sel.own] ? ` · ${S.agencias[S.sel.own]}` : ""}`;

  if (!atualizacao || !$("#vfCorpo")) {
    APP().innerHTML = `${topo(S.ex.destino || "Excursão", sub)}
      <div class="vf-seletor" id="vfSeletor"></div>
      <main class="vf-conteudo" id="vfCorpo"></main>
      <nav class="vf-abas" aria-label="Telas">
        ${[["verificar", "fa-qrcode", "Verificar"], ["lista", "fa-list-check", "Lista"], ["mapa", "fa-bus", "Mapa"], ["paradas", "fa-location-dot", "Paradas"]]
          .map(([k, ic, t]) => `<button type="button" data-aba="${k}" class="${S.aba === k ? "ativo" : ""}"><i class="fa-solid ${ic}"></i><span>${t}</span></button>`).join("")}
      </nav>`;
    ligarTopo();
    $$(".vf-abas [data-aba]").forEach((b) => b.addEventListener("click", () => {
      if (S.aba === b.dataset.aba) return;
      if (b.dataset.aba !== "verificar") pararCamera();
      S.aba = b.dataset.aba;
      $$(".vf-abas [data-aba]").forEach((x) => x.classList.toggle("ativo", x === b));
      desenharCorpo(false);
      window.scrollTo({ top: 0 });
    }));
  }
  desenharSeletor();
  desenharCorpo(atualizacao);
}

function desenharSeletor() {
  const pontos = R.pontosDe(S.ex), vs = veiculos();
  const el = $("#vfSeletor");
  if (S.aba === "paradas") { el.innerHTML = ""; return; }
  const q = conf(), feitos = q.presentes.length, total = q.esperados.length, p = pontoAtual();
  const chave = `${S.ponto}|${S.vk}`;
  if (q.completo && S.incompleto === chave) { S.incompleto = ""; avisar("todos"); toast(`Todos a bordo! ${feitos} de ${total}`, "ok"); }
  if (!q.completo) S.incompleto = chave;
  el.innerHTML = pontos.length ? `
    <div class="vf-sel-linha">
      <label class="vf-sel"><small>Ponto</small><select id="sPonto">${pontos.map((x) => `<option value="${esc(x.id)}" ${x.id === S.ponto ? "selected" : ""}>${esc(R.rotuloPonto(x))}</option>`).join("")}</select></label>
      ${vs.length > 1 ? `<label class="vf-sel vf-sel-veic"><small>Veículo</small><select id="sVeic">${vs.map(([k], i) => `<option value="${esc(k)}" ${k === S.vk ? "selected" : ""}>V${i + 1}${R.prefixoDe(S.ex, k) ? ` · ${esc(R.prefixoDe(S.ex, k))}` : ""}</option>`).join("")}</select></label>` : ""}
    </div>
    <div class="vf-contagem ${q.completo ? "completo" : ""}">
      <span><strong>${feitos}</strong>/${total} ${p?.tipo === "parada" ? "de volta ao ônibus" : "embarcados"}${q.completo ? " · <b>todos a bordo!</b>" : ""}</span>
      <span class="bar"><span style="width:${total ? Math.round((feitos / total) * 100) : 0}%"></span></span>
    </div>` : `<div class="vf-alerta"><i class="fa-solid fa-circle-info"></i> Cadastre o embarque e as paradas na aba <b>Paradas</b> para começar.</div>`;
  $("#sPonto")?.addEventListener("change", (e) => { S.ponto = e.target.value; S.resumo = null; S.incompleto = ""; desenhar(true); });
  $("#sVeic")?.addEventListener("change", (e) => { S.vk = e.target.value; S.resumo = null; S.incompleto = ""; desenhar(true); });
}

function desenharCorpo(atualizacao) {
  if (S.aba === "lista") return telaLista(atualizacao);
  if (S.aba === "mapa") return telaMapa();
  if (S.aba === "paradas") { if (!atualizacao || !$("#fParadas")) telaParadas(); return; }
  return telaVerificar(atualizacao);
}

/* ---------- Verificar ---------- */
function telaVerificar(atualizacao) {
  const corpo = $("#vfCorpo");
  const temPonto = !!pontoAtual();
  if (!atualizacao || !$("#vfResumo")) {
    corpo.innerHTML = `
      <button type="button" class="btn btn-primary btn-block vf-grande" id="btnCamera" ${temPonto ? "" : "disabled"}></button>
      <div class="vf-cam hidden"><video id="vfVideo" playsinline muted></video><span class="vf-mira"></span></div>
      <form class="vf-doc" id="fDoc">
        <label for="iDoc">Ou digite o CPF ou RG</label>
        <div><input id="iDoc" inputmode="numeric" autocomplete="off" placeholder="000.000.000-00" ${temPonto ? "" : "disabled"}>
        <button type="submit" class="btn btn-primary" ${temPonto ? "" : "disabled"}><i class="fa-solid fa-magnifying-glass"></i> Buscar</button></div>
      </form>
      <div id="vfResumo" class="vf-resumo" aria-live="polite"></div>`;
    $("#btnCamera").onclick = alternarCamera;
    $("#iDoc").addEventListener("input", (e) => { const d = R.soDig(e.target.value); if (d.length === 11) e.target.value = R.mascaraCpf(d); });
    $("#fDoc").addEventListener("submit", (e) => { e.preventDefault(); buscarDoc($("#iDoc").value); $("#iDoc").blur(); });
  }
  const b = $("#btnCamera");
  b.disabled = !temPonto && !S.parar;
  b.innerHTML = S.parar ? `<i class="fa-solid fa-stop"></i> Parar a câmera` : `<i class="fa-solid fa-camera"></i> Ler QR Code da passagem`;
  $(".vf-cam").classList.toggle("hidden", !S.parar);
  $("#vfResumo").innerHTML = resumoHtml();
  ligarAcoes($("#vfResumo"));
}

function resumoHtml() {
  const r = S.resumo;
  if (!r) return `<p class="vf-dica"><i class="fa-solid fa-circle-info"></i> Aponte a câmera para o QR Code da passagem (no celular ou impressa) ou digite o CPF/RG.</p>`;
  const cab = `<div class="vf-st ${r.tipo}"><strong>${esc(r.titulo)}</strong>${r.nota ? `<small>${esc(r.nota)}</small>` : ""}</div>`;
  if (r.escolher) return cab + r.escolher.map((id) => cartaoMini(id)).join("");
  const p = r.vid ? porId()[r.vid] : null;
  if (!p) return cab;
  const st = statusPag(p), ponto = pontoAtual(), feita = ponto && R.leituraNoPonto(p, ponto.id);
  const familia = R.familiaDe(lista(), r.vid).filter(([id]) => id !== r.vid);
  const faltamFamilia = familia.filter(([, f]) => !R.leituraNoPonto(f, S.ponto));
  const lin = (a, b) => `<div><small>${a}</small><strong>${esc(b ?? "—")}</strong></div>`;
  return `${cab}
    <div class="vf-pessoa">
      <h3>${esc(p.nome)}</h3>
      <div class="vf-dados">
        ${lin(p.colo ? "Vai no colo" : "Poltrona", rotuloPoltrona(r.vid))}
        ${lin("Documento", p.docTipo === "CERTIDAO" ? DOCS.CERTIDAO : `${DOCS[p.docTipo] || p.docTipo || ""} ${p.docNumero || p.rg || "—"}`)}
        ${lin("CPF", p.cpf || "—")}
        ${lin("Idade", p.idade ?? "—")}
        ${lin("Pagamento", st.nome)}
        ${lin("Telefone", p.telefone || "—")}
      </div>
      ${Object.values(p.opcionais || {}).length ? `<p class="vf-opc"><i class="fa-solid fa-square-plus"></i> ${esc(Object.values(p.opcionais).map((o) => o.titulo).join(", "))}</p>` : ""}
      ${feita ? `<div class="vf-feita"><i class="fa-solid fa-circle-check"></i> Baixa em “${esc(ponto.nome)}” às ${hora(feita.em)}${feita.por ? ` · ${esc(primeiro(feita.por))}` : ""}
          <button type="button" class="btn btn-light btn-sm" data-desfazer="${esc(r.vid)}"><i class="fa-solid fa-rotate-left"></i> Desfazer</button></div>`
        : ponto ? `<button type="button" class="btn ${st.ok ? "btn-primary" : "btn-danger"} btn-block vf-grande" data-baixa="${esc(r.vid)}"><i class="fa-solid fa-check"></i> ${st.ok ? "Dar baixa" : "Dar baixa mesmo assim"}</button>` : ""}
      ${familia.length ? `<h4>Viaja com</h4>${familia.map(([id]) => cartaoMini(id)).join("")}
        ${faltamFamilia.length > 1 && ponto ? `<button type="button" class="btn btn-light btn-block" data-baixa-todos="${esc(faltamFamilia.map(([id]) => id).join(","))}"><i class="fa-solid fa-users"></i> Dar baixa nos ${faltamFamilia.length} que faltam</button>` : ""}` : ""}
    </div>`;
}
/** linha de um passageiro com a situação no ponto e o botão de baixa */
function cartaoMini(id) {
  const p = porId()[id];
  if (!p) return "";
  const l = R.leituraNoPonto(p, S.ponto), st = statusPag(p);
  return `<div class="vf-linha ${l ? "feita" : ""}">
    <button type="button" class="vf-linha-nome" data-ver="${esc(id)}"><strong>${esc(p.nome)}</strong>
      <small>${esc(rotuloPoltrona(id))}${l ? ` · baixa ${hora(l.em)}` : ""}${st.ok ? "" : ` · <b class="vf-vermelho">sem pagamento</b>`}</small></button>
    ${l ? `<button type="button" class="vf-ic-sm ok" data-desfazer="${esc(id)}" aria-label="Desfazer a baixa de ${esc(p.nome)}"><i class="fa-solid fa-circle-check"></i></button>`
      : S.ponto ? `<button type="button" class="btn btn-primary btn-sm" data-baixa="${esc(id)}">Baixa</button>` : ""}
  </div>`;
}
function ligarAcoes(el) {
  $$("[data-baixa]", el).forEach((b) => b.addEventListener("click", () => { ligarSom(); darBaixa(b.dataset.baixa, "manual"); }));
  $$("[data-baixa-todos]", el).forEach((b) => b.addEventListener("click", () => {
    ligarSom();
    const ids = b.dataset.baixaTodos.split(","), volta = S.resumo?.vid;
    ids.forEach((id) => darBaixa(id, "manual"));
    if (volta) S.resumo = { ...S.resumo, vid: volta };
    desenhar(true);
  }));
  $$("[data-desfazer]", el).forEach((b) => b.addEventListener("click", () => desfazer(b.dataset.desfazer)));
  $$("[data-ver]", el).forEach((b) => b.addEventListener("click", () => verPessoa(b.dataset.ver)));
}
function verPessoa(vid) {
  const p = porId()[vid];
  if (!p) return;
  const st = statusPag(p);
  S.resumo = { vid, tipo: "info", titulo: "Passageiro", nota: st.ok ? "" : "Sem pagamento: confira com a agência." };
  S.aba = "verificar";
  $$(".vf-abas [data-aba]").forEach((x) => x.classList.toggle("ativo", x.dataset.aba === "verificar"));
  desenharCorpo(false);
  window.scrollTo({ top: 0, behavior: "smooth" });
}

/* ---------- Lista ---------- */
function telaLista(atualizacao) {
  const corpo = $("#vfCorpo"), q = conf();
  const termo = S.buscaNome || "";
  if (!atualizacao || !$("#lLista")) {
    corpo.innerHTML = `
      <div class="vf-seg" role="tablist">
        <button type="button" data-filtro="faltam">Faltam</button><button type="button" data-filtro="bordo">A bordo</button><button type="button" data-filtro="todos">Todos</button>
      </div>
      <label class="vf-busca"><i class="fa-solid fa-magnifying-glass"></i><input type="search" id="bNome" placeholder="Buscar pelo nome" value="${esc(termo)}"></label>
      <div id="lLista"></div>`;
    $$("[data-filtro]", corpo).forEach((b) => b.addEventListener("click", () => { S.filtro = b.dataset.filtro; telaLista(true); }));
    $("#bNome").addEventListener("input", (e) => { S.buscaNome = e.target.value; telaLista(true); });
  }
  const norm = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const ids = S.filtro === "faltam" ? q.faltam : S.filtro === "bordo" ? q.presentes : q.esperados;
  const mostrar = ids.filter((id) => !termo || norm(porId()[id]?.nome).includes(norm(termo)))
    .sort((a, b) => String(porId()[a].nome).localeCompare(porId()[b].nome, "pt-BR"));
  $$("[data-filtro]", corpo).forEach((b) => {
    const n = { faltam: q.faltam.length, bordo: q.presentes.length, todos: q.esperados.length }[b.dataset.filtro];
    b.classList.toggle("ativo", b.dataset.filtro === S.filtro);
    b.textContent = `${{ faltam: "Faltam", bordo: "A bordo", todos: "Todos" }[b.dataset.filtro]} (${n})`;
  });
  $("#lLista").innerHTML = (S.ponto ? mostrar.map(cartaoMini).join("") || `<p class="vf-vazio">${S.filtro === "faltam" && q.esperados.length ? "Ninguém faltando. 🎉" : "Ninguém aqui."}</p>` : `<p class="vf-vazio">Cadastre os pontos na aba Paradas.</p>`)
    + (q.semVeiculo.length ? `<div class="vf-alerta"><i class="fa-solid fa-circle-info"></i> Sem poltrona no mapa (fora da contagem): ${esc(q.semVeiculo.map((id) => porId()[id].nome).join(", "))}.</div>` : "");
  ligarAcoes($("#lLista"));
}

/* ---------- Mapa ---------- */
function telaMapa() {
  const corpo = $("#vfCorpo"), vs = veiculos(), vk = S.vk, v = S.ex.veiculos?.[vk];
  if (!v) { corpo.innerHTML = `<p class="vf-vazio">Excursão sem veículo cadastrado.</p>`; return; }
  const cat = R.VEICULOS[v.tipo] || { nome: v.tipo, cap: 0 }, lugares = S.mapa[vk] || {}, vias = porId();
  const colos = lista().filter(([id, p]) => p.colo && conf().vkDe(id) === vk);
  let ocupadas = 0, abordo = 0;
  const seat = (n) => {
    const id = lugares[n], p = id && vias[id];
    if (!p) return `<span class="seat vf-vazia"><span class="sn">${n}</span></span>`;
    ocupadas++;
    const l = S.ponto && R.leituraNoPonto(p, S.ponto);
    if (l) abordo++;
    return `<button type="button" class="seat ${l ? "vf-bordo" : "vf-falta"}" data-ver="${esc(id)}" aria-label="Poltrona ${n}: ${esc(p.nome)}${l ? ", a bordo" : ", falta"}"><span class="sn">${n}</span><span class="snome">${esc(primeiro(p.nome))}</span></button>`;
  };
  const html = htmlOnibus(R.plantaVeiculo(v.tipo, cat.cap), seat, cat.cap);
  corpo.innerHTML = `
    <div class="vf-mapa-cab"><strong>${esc(nomeVeic(vk))}</strong>
      <small>${ocupadas} de ${cat.cap} poltronas ocupadas${S.ponto ? ` · ${abordo} a bordo em “${esc(pontoAtual()?.nome || "")}”` : ""}${colos.length ? ` · ${colos.length} no colo` : ""}</small></div>
    ${vs.length > 1 ? `<p class="vf-dica">Troque o veículo no seletor lá em cima.</p>` : ""}
    <div class="cp-legenda vf-legenda"><span><i class="lg vf-bordo"></i> A bordo</span><span><i class="lg vf-falta"></i> Falta</span><span><i class="lg vf-vazia"></i> Vazia</span></div>
    <div class="cp-mapa vf-mapa">${html}</div>
    ${colos.length ? `<h4 class="vf-titulo">No colo</h4>${colos.map(([id]) => cartaoMini(id)).join("")}` : ""}`;
  ligarAcoes(corpo);
}

/* ---------- Paradas (pontos e prefixos) ---------- */
function telaParadas() {
  const corpo = $("#vfCorpo"), pontos = R.pontosDe(S.ex), vs = veiculos();
  const emb = (t) => pontos.find((p) => p.trecho === t && p.tipo === "embarque");
  const paradas = (t) => pontos.filter((p) => p.trecho === t && p.tipo === "parada");
  const lidas = (id) => lista().filter(([, p]) => R.leituraNoPonto(p, id)).length;
  const linha = (p = {}) => `<div class="vf-parada" data-id="${esc(p.id || "")}">
    <span class="vf-ordem"><button type="button" data-sobe aria-label="Subir"><i class="fa-solid fa-chevron-up"></i></button><button type="button" data-desce aria-label="Descer"><i class="fa-solid fa-chevron-down"></i></button></span>
    <input placeholder="Ex.: Posto Graal (café)" maxlength="80" value="${esc(p.nome || "")}">
    <button type="button" class="vf-ic-sm perigo" data-tirar aria-label="Remover parada" ${p.id && lidas(p.id) ? `data-lidas="${lidas(p.id)}"` : ""}><i class="fa-solid fa-trash"></i></button></div>`;
  const bloco = (t, titulo, padrao) => `<fieldset class="vf-trecho" data-trecho="${t}"><legend><i class="fa-solid ${t === "ida" ? "fa-plane-departure" : "fa-plane-arrival"}"></i> ${titulo}</legend>
    <label>Embarque (entrada no veículo)<input data-emb maxlength="80" value="${esc(emb(t)?.nome || padrao || "")}" placeholder="Local do embarque"></label>
    <small class="vf-dica">Paradas, na ordem da viagem:</small>
    <div class="vf-paradas">${paradas(t).map(linha).join("")}</div>
    <button type="button" class="btn btn-light btn-sm" data-add><i class="fa-solid fa-plus"></i> Adicionar parada</button></fieldset>`;
  corpo.innerHTML = `<form id="fParadas" class="vf-form">
    <p class="vf-dica">Cadastre onde o grupo embarca e as paradas da ida e da volta. Em cada uma você dá baixa em quem voltou ao ônibus.</p>
    ${bloco("ida", "Ida", S.ex.localSaida)}
    ${bloco("volta", "Volta", S.ex.destino ? `Saída de ${S.ex.destino}` : "")}
    <fieldset class="vf-trecho"><legend><i class="fa-solid fa-bus"></i> Prefixo dos veículos</legend>
      ${vs.map(([k], i) => `<label>${vs.length > 1 ? `Veículo ${i + 1} · ${esc(R.VEICULOS[S.ex.veiculos[k].tipo]?.nome || "")}` : "Prefixo do veículo"}<input data-prefixo="${esc(k)}" maxlength="20" value="${esc(R.prefixoDe(S.ex, k))}" placeholder="Número do ônibus"></label>`).join("") || `<p class="vf-dica">Sem veículos.</p>`}
    </fieldset>
    <button type="submit" class="btn btn-primary btn-block vf-grande"><i class="fa-solid fa-floppy-disk"></i> Salvar paradas</button>
    <p class="login-msg" id="pMsg"></p>
  </form>`;
  const f = $("#fParadas");
  f.addEventListener("click", (e) => {
    const add = e.target.closest("[data-add]"), tirar = e.target.closest("[data-tirar]"), sobe = e.target.closest("[data-sobe]"), desce = e.target.closest("[data-desce]");
    if (add) { const box = add.previousElementSibling; box.insertAdjacentHTML("beforeend", linha()); box.lastElementChild.querySelector("input").focus(); }
    if (tirar) {
      const n = Number(tirar.dataset.lidas || 0);
      if (n && !confirm(`Esta parada já tem ${n} baixa(s). Remover mesmo assim? As baixas ficam no histórico do passageiro.`)) return;
      tirar.closest(".vf-parada").remove();
    }
    const l = (sobe || desce)?.closest(".vf-parada");
    if (sobe && l.previousElementSibling) l.parentNode.insertBefore(l, l.previousElementSibling);
    if (desce && l.nextElementSibling) l.parentNode.insertBefore(l.nextElementSibling, l);
  });
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const novos = {}, prefixos = {}, msg = $("#pMsg");
    let faltou = false, n = 0;
    $$(".vf-trecho[data-trecho]", f).forEach((b) => {
      const trecho = b.dataset.trecho, nome = b.querySelector("[data-emb]").value.trim();
      if (!nome) faltou = true;
      novos[`${trecho}_embarque`] = { trecho, tipo: "embarque", nome: nome.slice(0, 80), ordem: 0 };
      $$(".vf-parada", b).forEach((l, i) => {
        const v = l.querySelector("input").value.trim();
        if (v) novos[l.dataset.id || `parada${Date.now()}${n++}`] = { trecho, tipo: "parada", nome: v.slice(0, 80), ordem: i + 1 };
      });
    });
    if (faltou) { msg.textContent = "Informe o embarque da ida e o da volta."; msg.className = "login-msg erro"; return; }
    $$("[data-prefixo]", f).forEach((i) => { if (i.value.trim()) prefixos[i.dataset.prefixo] = i.value.trim().slice(0, 20); });
    const b = $("[type=submit]", f); b.disabled = true;
    try {
      await set(ref(db, `excursoes/${S.sel.own}/${S.sel.id}/conferencia`), { pontos: novos, prefixos });
      toast("Paradas salvas", "ok");
      S.aba = "verificar";
      desenhar(false);
    } catch (err) { console.error(err); msg.textContent = "Não foi possível salvar. Verifique a internet."; msg.className = "login-msg erro"; b.disabled = false; }
  });
}
