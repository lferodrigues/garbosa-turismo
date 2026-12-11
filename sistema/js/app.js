import { auth, db, ADMIN_EMAIL, authSecundario } from "./firebase.js?v=8";
import { baixarXLSX, baixarPDF, baixarPDFPoltronas, carregarXLSX, nomeArquivo } from "./exportar.js?v=12";
import { baixarDOCXPoltronas } from "./docx.js?v=1";
import { apiCertidao, htmlFoto, ligarFoto } from "./certidao-foto.js?v=2";
import * as R from "./venda-regras.js?v=31";
import { criarConferencia } from "./embarque.js?v=3";
import { htmlOnibus } from "./mapa-onibus.js?v=3";
import { montarVitrine, AVISO_VEICULOS, CATEGORIAS_VEICULO, ITENS_VEICULO } from "./vitrine.js?v=11";
import { mostrarMoldura, tirarMoldura } from "./moldura.js?v=1";
import { criarRobo } from "./robo.js?v=1";
import {
  onAuthStateChanged, signOut, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  sendPasswordResetEmail, updateProfile,
  GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  ref, get, set, push, update, remove, onValue, query, orderByChild, equalTo, limitToLast, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

/* =========================================================
   CATÁLOGOS
   div = poltronas de rateio: valor por poltrona = (transporte + ingressos) / div
========================================================= */
const VEICULOS = {
  van15:    { nome: "Van 15 lugares",          cap: 15, div: 10, icone: "fa-van-shuttle" },
  van20:    { nome: "Van 20 lugares",          cap: 20, div: 15, icone: "fa-van-shuttle" },
  micro32:  { nome: "Micro-ônibus 32 lugares", cap: 32, div: 20, icone: "fa-bus-simple" },
  micro36:  { nome: "Micro-ônibus 36 lugares", cap: 36, div: 28, icone: "fa-bus-simple" },
  onibus42: { nome: "Ônibus 42 lugares",       cap: 42, div: 29, icone: "fa-bus" },
  onibus46: { nome: "Ônibus 46 lugares",       cap: 46, div: 32, icone: "fa-bus" },
  onibus50: { nome: "Ônibus 50 lugares",       cap: 50, div: 35, icone: "fa-bus" },
  dd60:     { nome: "Ônibus Double Decker 60 lugares", cap: 60, div: 40, icone: "fa-bus" },
  onibus64: { nome: "Ônibus 64 lugares",       cap: 64, div: 40, icone: "fa-bus", legado: true } // só para excursões antigas
};
const DOCS = { RG: "RG", CNH: "CNH", CERTIDAO: "Certidão de Nascimento" };
const TIPOS = { agencia: "Agência de turismo", transportadora: "Transporte / Fretamento", admin: "Administrador" };
const TIPO_CURTO = { agencia: "Agência", transportadora: "Transporte", admin: "Admin" };
const MESES = ["Janeiro","Fevereiro","Março","Abril","Maio","Junho","Julho","Agosto","Setembro","Outubro","Novembro","Dezembro"];
const ACOES = { login: "Login", sessao: "Sessão retomada", logout: "Logout", cadastro: "Cadastro", admin: "Ação administrativa" };
const FORMAS = ["Pix", "Dinheiro", "Cartão de crédito", "Cartão de débito", "Boleto", "Transferência"];
const normInsta = (v) => String(v || "").trim().toLowerCase().replace(/^@+/, "").replace(/\s+/g, "");
const instaValido = (h) => /^[a-z0-9._]{1,30}$/.test(h);

/* Rotas da SPA e quem pode acessar cada uma */
const ROTAS = {
  inicio:     { nome: "Início",               icone: "fa-house",         cor: "c1", tipos: ["agencia", "transportadora", "admin"] },
  calendario: { nome: "Calendário",           icone: "fa-calendar-days", cor: "c1", tipos: ["agencia", "transportadora", "admin"] },
  excursoes:  { nome: "Excursões",            icone: "fa-route",         cor: "c2", tipos: ["agencia", "admin"], compart: true },
  viajantes:  { nome: "Viajantes",            icone: "fa-users",         cor: "c3", tipos: ["agencia", "admin"], compart: true },
  poltronas:  { nome: "Poltronas",            icone: "fa-couch",         cor: "c4", tipos: ["agencia", "admin"], compart: true },
  embarque:   { nome: "Embarque",             icone: "fa-qrcode",        cor: "c4", tipos: ["agencia", "admin"], compart: true },
  financeiro: { nome: "Financeiro",           icone: "fa-sack-dollar",   cor: "c3", tipos: ["agencia", "admin"], compart: true },
  asaas:      { nome: "Financeiro Asaas",     icone: "fa-building-columns", cor: "c3", tipos: ["agencia", "admin"] },
  galeria:    { nome: "Galeria",              icone: "fa-images",        cor: "c2", tipos: ["agencia", "admin"], compart: true },
  vitrine:    { nome: "Vitrine",              icone: "fa-store",         cor: "c2", tipos: ["agencia", "admin"], compart: true }, // abre pela lista de Excursões
  viagens:    { nome: "Viagens / Orçamentos", icone: "fa-bus",           cor: "c2", tipos: ["transportadora", "admin"] },
  usuarios:   { nome: "Usuários",             icone: "fa-user-gear",     cor: "c5", tipos: ["admin"] },
  logs:       { nome: "Logs de acesso",       icone: "fa-clipboard-list", cor: "c5", tipos: ["admin"] },
  cupons:     { nome: "Cupons",               icone: "fa-tags",          cor: "c5", tipos: ["admin"] },
  site:       { nome: "Administrar site",     icone: "fa-globe",         cor: "c2", tipos: ["admin"] }
};

/* =========================================================
   HELPERS
========================================================= */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
const brl = (n) => Number(n || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const num = (v) => { const n = parseFloat(String(v ?? "").replace(",", ".")); return isNaN(n) ? 0 : n; };
const fData = (iso) => (iso ? iso.split("-").reverse().join("/") : "—");
const fDataHora = (ts) => (ts ? new Date(ts).toLocaleString("pt-BR") : "—");
const isoDe = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const hoje = () => isoDe(new Date());
const veic = (tipo) => VEICULOS[tipo] || { nome: tipo || "—", cap: 0, div: 1, icone: "fa-bus" };
const ordenar = (obj, campo) => Object.entries(obj || {}).sort((a, b) => String(a[1][campo] ?? "").localeCompare(String(b[1][campo] ?? "")));
const soDig = (v) => String(v || "").replace(/\D/g, "");

function mascaraTel(v) {
  const d = soDig(v).slice(0, 11);
  if (d.length <= 2) return d;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}
function mascaraDoc(v) {
  const d = soDig(v).slice(0, 14);
  if (d.length <= 11) return d.replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})(\d{1,2})$/, "$1-$2");
  return d.replace(/^(\d{2})(\d)/, "$1.$2").replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3").replace(/\.(\d{3})(\d)/, ".$1/$2").replace(/(\d{4})(\d)/, "$1-$2");
}
function docValido(v) {
  const d = soDig(v);
  if (/^(\d)\1+$/.test(d)) return false;
  if (d.length === 11) {
    const dv = (n) => { let s = 0; for (let i = 0; i < n; i++) s += +d[i] * (n + 1 - i); const r = (s * 10) % 11; return r === 10 ? 0 : r; };
    return dv(9) === +d[9] && dv(10) === +d[10];
  }
  if (d.length === 14) {
    const dv = (n) => { const p = n === 12 ? [5,4,3,2,9,8,7,6,5,4,3,2] : [6,5,4,3,2,9,8,7,6,5,4,3,2]; let s = 0; for (let i = 0; i < n; i++) s += +d[i] * p[i]; const r = s % 11; return r < 2 ? 0 : 11 - r; };
    return dv(12) === +d[12] && dv(13) === +d[13];
  }
  return false;
}
function ligarMascaras(root = document) {
  $$("[data-mask=tel]", root).forEach((el) => el.addEventListener("input", () => { el.value = mascaraTel(el.value); }));
  $$("[data-mask=doc]", root).forEach((el) => el.addEventListener("input", () => { el.value = mascaraDoc(el.value); }));
}

function toast(texto, tipo = "ok") {
  const t = document.createElement("div");
  t.className = "toast " + tipo;
  t.innerHTML = `<i class="fa-solid ${tipo === "erro" ? "fa-circle-exclamation" : "fa-circle-check"}"></i> ${esc(texto)}`;
  $("#toasts").appendChild(t);
  setTimeout(() => t.classList.add("sai"), 3200);
  setTimeout(() => t.remove(), 3700);
}
function falha(e) {
  console.error(e);
  const m = e?.code === "PERMISSION_DENIED" || /permission/i.test(e?.message || "") ? "Sem permissão no banco. Verifique as regras do Firebase." : (ERROS_AUTH[e?.code] || e?.message || "Erro ao salvar");
  toast(m, "erro");
}

/* ---------- Modal ---------- */
function abrirModal(titulo, corpo, botoes = [], largo = false) {
  $("#modalTitle").textContent = titulo;
  $("#modalBody").innerHTML = corpo;
  const foot = $("#modalFoot");
  foot.innerHTML = "";
  botoes.forEach((b) => {
    const el = document.createElement("button");
    el.className = "btn " + (b.classe || "btn-light");
    el.innerHTML = b.html;
    el.addEventListener("click", b.acao);
    foot.appendChild(el);
  });
  $(".modal").classList.toggle("modal-lg", largo);
  $("#modalBackdrop").classList.remove("hidden");
  ligarMascaras($("#modalBody"));
  const primeiro = $("#modalBody input:not([readonly]), #modalBody select");
  if (primeiro) setTimeout(() => primeiro.focus(), 50);
}
function fecharModal() { $("#modalBackdrop").classList.add("hidden"); }
$("#modalClose").addEventListener("click", fecharModal);
$("#modalBackdrop").addEventListener("click", (e) => { if (e.target.id === "modalBackdrop") fecharModal(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") fecharModal(); });

function confirmar(texto, acao, rotulo = "Excluir") {
  abrirModal("Confirmar", `<div>${texto}</div>`, [
    { html: "Cancelar", acao: fecharModal },
    { html: `<i class="fa-solid fa-trash"></i> ${rotulo}`, classe: "btn-danger", acao: async () => {
      const extras = lerForm($("#modalBody"));
      fecharModal();
      try { await acao(extras); } catch (e) { falha(e); }
    } }
  ]);
}
/* ---------- WhatsApp do viajante: clicar no nome abre o popup para escrever e enviar ---------- */
const nomeZap = (pid, nome) => `<button type="button" class="nome-zap" data-zap="${esc(pid)}" title="Mandar mensagem no WhatsApp">${esc(nome)}</button>`;
const telZap = (t) => { const d = soDig(t); return (d.length === 12 || d.length === 13) && d.startsWith("55") ? d.slice(2) : d; };
function abrirZap(exId, pid) {
  const p = S.viajantes[exId]?.[pid];
  if (!p) return;
  const ex = S.excursoes[exId];
  const faltaDoc = !String(p.docNumero || "").trim(), faltaIdade = p.idade == null || p.idade === "";
  const incompleto = faltaDoc || faltaIdade || !p.telefone;
  abrirModal(`WhatsApp · ${p.nome}`, `<div class="form-grid" style="grid-template-columns:1fr">
    <label>WhatsApp<input name="zapTel" data-mask="tel" inputmode="tel" value="${esc(p.telefone || "")}" placeholder="(32) 99999-9999"></label>
    ${p.telefone ? "" : `<small class="muted" style="margin-top:-6px">Sem telefone no cadastro: o número digitado aqui fica salvo no viajante.</small>`}
    ${faltaDoc || faltaIdade ? `<fieldset class="zap-completar"><legend><i class="fa-solid fa-user-pen"></i> Completar cadastro <small>(opcional, preencha só o que tiver)</small></legend>
      ${faltaDoc ? `<label>Tipo de documento<select name="zapDocTipo">${Object.entries(DOCS).map(([k, n]) => `<option value="${k}" ${k === (p.docTipo || "RG") ? "selected" : ""}>${n}</option>`).join("")}</select></label>
      <label>Número do documento<input name="zapDocNumero" maxlength="30" autocomplete="off"></label>` : ""}
      ${faltaIdade ? `<label>Idade<input type="number" min="0" max="120" name="zapIdade"></label>` : ""}
    </fieldset>` : ""}
    <label>Mensagem<textarea name="zapMsg" rows="6" placeholder="Escreva a mensagem...">Olá, ${esc(p.nome.split(" ")[0])}! ${ex ? `Sobre a excursão ${esc(ex.destino || "")} (${fData(ex.dataSaida)}): ` : ""}</textarea></label></div>`, [
    { html: "Cancelar", acao: fecharModal },
    ...(incompleto ? [{ html: `<i class="fa-solid fa-floppy-disk"></i> Salvar dados`, acao: async () => {
      const n = await salvarZap(exId, pid);
      if (n === null) return;
      toast(n ? "Dados do viajante salvos" : "Nada novo para salvar", n ? "ok" : "erro");
      if (n) fecharModal();
    } }] : []),
    { html: `<i class="fa-brands fa-whatsapp"></i> Enviar no WhatsApp`, classe: "btn-wpp", acao: async () => {
      const tel = telZap($("#modalBody [name=zapTel]").value), msg = $("#modalBody [name=zapMsg]").value.trim();
      if (tel.length < 10) return toast("Informe um WhatsApp com DDD.", "erro");
      if (!msg) return toast("Escreva a mensagem.", "erro");
      window.open(`https://wa.me/55${tel}?text=${encodeURIComponent(msg)}`, "_blank", "noopener"); // abre antes de salvar, senão o celular bloqueia
      if (await salvarZap(exId, pid) === null) return;
      fecharModal();
    } }
  ]);
  const t = $("#modalBody [name=zapMsg]");
  setTimeout(() => { t.focus(); t.setSelectionRange(t.value.length, t.value.length); }, 60);
}
/** Grava no viajante só o que foi preenchido no popup (nada é obrigatório). Devolve quantos campos mudaram, ou null se deu erro. */
async function salvarZap(exId, pid) {
  const p = S.viajantes[exId]?.[pid];
  const val = (n) => $(`#modalBody [name=${n}]`)?.value.trim() ?? "";
  const upd = {};
  const tel = val("zapTel");
  if (tel && telZap(tel) !== telZap(p.telefone)) upd.telefone = tel.slice(0, 30);
  if (val("zapDocNumero")) { upd.docNumero = val("zapDocNumero").slice(0, 30); upd.docTipo = val("zapDocTipo") || p.docTipo || "RG"; }
  const idade = val("zapIdade");
  if (idade !== "") {
    const i = parseInt(idade, 10);
    if (!(i >= 0 && i <= 120)) { toast("Idade inválida.", "erro"); return null; }
    upd.idade = i;
  }
  if (!Object.keys(upd).length) return 0;
  try { await update(ref(db, `viajantes/${dono(exId)}/${exId}/${pid}`), upd); return Object.keys(upd).length; }
  catch (e) { falha(e); return null; }
}
// captura: o clique no nome não seleciona a linha/viajante por baixo (ex.: lista da tela de Poltronas)
document.addEventListener("click", (e) => {
  const b = e.target.closest?.(".nome-zap");
  if (!b) return;
  e.preventDefault(); e.stopPropagation();
  abrirZap(S.exSel, b.dataset.zap);
}, true);

function lerForm(form) {
  const d = {};
  $$("[name]", form).forEach((el) => {
    if (el.type === "radio") { if (el.checked) d[el.name] = el.value; }
    else d[el.name] = el.type === "checkbox" ? el.checked : el.value.trim();
  });
  return d;
}
const linha = (rotulo, valor) => `<div class="dl-row"><span>${rotulo}</span><strong>${valor}</strong></div>`;

/* =========================================================
   ESTADO
========================================================= */
let U = null;   // usuário Firebase
let P = null;   // perfil
let unsubs = [];
let eventoAuth = null;     // "login" | "cadastro" — o que causou a entrada
let cadastrando = false;
function esconderLoading() {
  $("#loading").classList.add("hidden");
}
const S = {
  view: "calendario", param: null,
  viagens: {}, excursoes: {}, viajantes: {}, poltronas: {}, agencias: {}, usuarios: {}, logs: null, site: {}, depFechados: {},
  mes: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  exSel: null, veicSel: null, passSel: null, busca: "",
  filtroLogs: { de: "", ate: "", uid: "", acao: "" }, buscaUsuarios: "",
  prop: { ex: {}, via: {}, pol: {} }, comp: {}, notifs: {}, notifInicio: Date.now(),
  finFiltro: "", finBusca: "", abas: [],
  exportar: null
};
const ehAdmin = () => P?.tipo === "admin";
const ehAgencia = () => P?.tipo === "agencia";
const ehTransp = () => P?.tipo === "transportadora";
const podeAgencia = () => ehAgencia() || ehAdmin();
const podeTransp = () => ehTransp() || ehAdmin();
let conferencia = null; // tela de Embarque, criada na primeira vez que abre
const dono = (exId) => S.excursoes[exId]?._owner || U.uid;
const temCompart = () => Object.keys(S.comp).length > 0;
const acessoEx = () => podeAgencia() || temCompart();
function pode(view) { const r = ROTAS[view]; return !!r && (r.tipos.includes(P.tipo) || (!!r.compart && temCompart())); }
const souDono = (exId) => ehAdmin() || dono(exId) === U.uid;
const membrosEx = (exId) => [dono(exId), ...Object.keys(S.excursoes[exId]?.colaboradores || {})];
const nomeAgencia = (uid) => S.agencias[uid]?.nome || S.usuarios[uid]?.empresa || (uid === U?.uid ? P?.empresa : "") || "—";

/* =========================================================
   ROTEADOR (hash) — #/view/parametro
========================================================= */
function lerHash() {
  const [, view = "", param = ""] = (location.hash || "").split("/");
  return { view, param: decodeURIComponent(param) || null };
}
function navegar(view, param) {
  const h = `#/${view}${param ? "/" + encodeURIComponent(param) : ""}`;
  if (location.hash === h) rotear(); else location.hash = h;
}
window.addEventListener("hashchange", rotear);

function rotear() {
  const { view, param } = lerHash();
  if (!U || !P) {                       // fora da sessão
    if (U && !P) return;                // carregando perfil
    if (pendente) return mostrarAuth("completar");
    mostrarAuth(view === "cadastro" ? "cadastro" : "login");
    return;
  }
  const rota = ROTAS[view];
  if (!rota || !pode(view)) {
    const ult = abaAtivaSalva();
    const alvo = ult ? ult.view : "inicio";
    history.replaceState(null, "", `#/${alvo}${ult?.param ? "/" + encodeURIComponent(ult.param) : ""}`);
    S.view = alvo; S.param = ult?.param || null;
    abrirAba(S.view, S.param);
  }
  else {
    S.view = view; S.param = param;
    abrirAba(view, param);
    salvarAbas();
    if (["viajantes", "poltronas", "embarque", "financeiro", "vitrine"].includes(view) && param && param !== S.exSel) { S.exSel = param; S.veicSel = null; S.passSel = null; }
  }
  if (S.view === "logs" && S.logs === null) carregarLogs();
  render();
  window.scrollTo({ top: 0 });
}

/* =========================================================
   TELA DE ACESSO
========================================================= */
const ERROS_AUTH = {
  "auth/invalid-credential": "E-mail ou senha incorretos.",
  "auth/wrong-password": "E-mail ou senha incorretos.",
  "auth/user-not-found": "E-mail ou senha incorretos.",
  "auth/invalid-email": "E-mail inválido.",
  "auth/email-already-in-use": "Este e-mail já possui uma conta.",
  "auth/weak-password": "A senha precisa ter pelo menos 6 caracteres.",
  "auth/too-many-requests": "Muitas tentativas. Aguarde alguns minutos.",
  "auth/operation-not-allowed": "Login por e-mail/senha não está ativado no Firebase.",
  "auth/network-request-failed": "Sem conexão com a internet.",
  "auth/unauthorized-domain": "Este domínio não está autorizado no Firebase (Authentication → Settings → Authorized domains).",
  "auth/account-exists-with-different-credential": "Este e-mail já tem conta com outro método de login. Entre com e-mail e senha.",
  "auth/popup-blocked": "O navegador bloqueou a janela do Google. Permita pop-ups e tente de novo.",
  "auth/user-disabled": "Esta conta foi desativada."
};
const traduz = (e) => ERROS_AUTH[e.code] || ("Erro: " + (e.message || e));
function msg(texto, tipo = "erro") { const m = $("#loginMsg"); m.textContent = texto; m.className = "login-msg " + tipo; }

/* "Não sou um robô" (Cloudflare Turnstile): um widget em Entrar e outro em Criar conta, criados quando a tela aparece */
const robos = {};
function roboDa(aba) {
  const id = aba === "cadastro" ? "roboCadastrar" : "roboEntrar";
  if (!robos[id]) robos[id] = criarRobo($("#" + id), { tema: "dark" });
  return robos[id];
}
/** confere antes de falar com o Firebase; false (com a mensagem na tela) quando não passou */
async function naoRobo(aba) {
  msg("Conferindo “Não sou um robô”...", "info");
  try { await roboDa(aba).conferir(); return true; } catch (e) { msg(e.message); return false; }
}

function mostrarAuth(aba) {
  esconderLoading();
  $("#app").classList.add("hidden");
  $("#authScreen").classList.remove("hidden");
  mostrarMoldura();
  const telas = { login: "#formEntrar", cadastro: "#formCadastrar", completar: "#formCompletar" };
  Object.entries(telas).forEach(([k, sel]) => $(sel).classList.toggle("hidden", k !== aba));
  document.title = ({ cadastro: "Criar conta", completar: "Completar cadastro" }[aba] || "Entrar") + " | Garbosa System";
  if (aba === "login" || aba === "cadastro") roboDa(aba);
}
ligarMascaras($("#formCadastrar"));
ligarMascaras($("#formCompletar"));
$$("[data-olho]").forEach((b) => b.addEventListener("click", () => {
  const inp = $("#" + b.dataset.olho), mostrar = inp.type === "password";
  inp.type = mostrar ? "text" : "password";
  b.innerHTML = `<i class="fa-regular ${mostrar ? "fa-eye-slash" : "fa-eye"}"></i>`;
  b.setAttribute("aria-label", mostrar ? "Ocultar senha" : "Mostrar senha");
}));

/* ---------- Login com Google ---------- */
const provedorGoogle = new GoogleAuthProvider();
provedorGoogle.setCustomParameters({ prompt: "select_account" });
$$("[data-google]").forEach((bt) => bt.addEventListener("click", async () => {
  if (!(await naoRobo(bt.closest("#formCadastrar") ? "cadastro" : "login"))) return;
  msg("Abrindo o Google...", "info");
  eventoAuth = "login";
  try {
    await signInWithPopup(auth, provedorGoogle);
  } catch (err) {
    if (["auth/popup-blocked", "auth/operation-not-supported-in-this-environment", "auth/cancelled-popup-request"].includes(err.code)) {
      try { await signInWithRedirect(auth, provedorGoogle); } catch (e2) { eventoAuth = null; msg(traduz(e2)); }
      return;
    }
    eventoAuth = null;
    msg(err.code === "auth/popup-closed-by-user" ? "" : traduz(err), err.code === "auth/popup-closed-by-user" ? "" : "erro");
  }
}));
getRedirectResult(auth).then((r) => { if (r) eventoAuth = "login"; }).catch((err) => msg(traduz(err)));

/* ---------- Primeiro acesso: completar cadastro ---------- */
let pendente = null;
function mostrarCompletar(user) {
  pendente = user;
  U = null;
  $("#compFoto").src = user.photoURL || "../Assets/img/logo.ico";
  $("#compNomeG").textContent = user.displayName || "Sua conta";
  $("#compEmail").textContent = user.email || "";
  if (!$("#compNome").value) $("#compNome").value = user.displayName || "";
  history.replaceState(null, "", "#/completar");
  mostrarAuth("completar");
  msg("", "");
}
$("#btnSairCompletar").addEventListener("click", () => { pendente = null; sair(); });
$("#formCompletar").addEventListener("submit", async (e) => {
  e.preventDefault();
  const user = pendente || auth.currentUser;
  if (!user) return mostrarAuth("login");
  const nome = $("#compNome").value.trim(), empresa = $("#compEmpresa").value.trim();
  const documento = mascaraDoc($("#compDoc").value), whatsapp = mascaraTel($("#compWhats").value);
  const instagram = normInsta($("#compInsta").value);
  const email = (user.email || "").toLowerCase();
  let tipo = $("input[name=compTipo]:checked").value;
  if (nome.split(/\s+/).length < 2) return msg("Informe o nome completo.");
  if (!empresa) return msg("Informe o nome da agência / empresa.");
  if (!docValido(documento)) return msg("CPF ou CNPJ inválido.");
  if (soDig(whatsapp).length < 10) return msg("WhatsApp inválido.");
  if (!instaValido(instagram)) return msg("Informe um @ do Instagram válido (letras, números, ponto e _).");
  if (email === ADMIN_EMAIL) tipo = "admin";
  const botao = $("#formCompletar .auth-btn");
  botao.disabled = true;
  msg("Salvando...", "info");
  try {
    const ig = await get(ref(db, `instagram/${instagram}`));
    if (ig.exists() && ig.val().uid !== user.uid) { botao.disabled = false; return msg(`O @${instagram} já está cadastrado no sistema.`); }
    await gravarPerfil(user.uid, { nome, empresa, documento, whatsapp, email: user.email, tipo, instagram });
    if (!user.displayName) await updateProfile(user, { displayName: nome }).catch(() => {});
    pendente = null;
    eventoAuth = "cadastro";
    $("#formCompletar").reset();
    msg("", "");
    await iniciarSessao(user);
  } catch (err) { msg(traduz(err)); }
  botao.disabled = false;
});
$$(".auth-link[href]").forEach((t) => t.addEventListener("click", () => msg("", "")));

$("#formEntrar").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!(await naoRobo("login"))) return;
  msg("Entrando...", "info");
  eventoAuth = "login";
  try {
    await signInWithEmailAndPassword(auth, $("#loginEmail").value.trim(), $("#loginSenha").value);
  } catch (err) { eventoAuth = null; msg(traduz(err)); }
});

$("#formCadastrar").addEventListener("submit", async (e) => {
  e.preventDefault();
  const nome = $("#cadNome").value.trim();
  const empresa = $("#cadEmpresa").value.trim();
  const documento = mascaraDoc($("#cadDoc").value);
  const whatsapp = mascaraTel($("#cadWhats").value);
  const email = $("#cadEmail").value.trim().toLowerCase();
  const instagram = normInsta($("#cadInsta").value);
  const senha = $("#cadSenha").value;
  let tipo = $("input[name=cadTipo]:checked").value;
  if (nome.split(/\s+/).length < 2) return msg("Informe o nome completo.");
  if (!empresa) return msg("Informe o nome da agência / empresa.");
  if (!docValido(documento)) return msg("CPF ou CNPJ inválido.");
  if (soDig(whatsapp).length < 10) return msg("WhatsApp inválido.");
  if (!instaValido(instagram)) return msg("Informe um @ do Instagram válido (letras, números, ponto e _).");
  if (!/^\S+@\S+\.\S+$/.test(email)) return msg("E-mail inválido.");
  if (senha.length < 6) return msg("A senha precisa ter pelo menos 6 caracteres.");
  const admin = email === ADMIN_EMAIL;
  if (admin) tipo = "admin";
  if (!(await naoRobo("cadastro"))) return;
  msg("Criando conta...", "info");
  try { if ((await get(ref(db, `instagram/${instagram}`))).exists()) return msg(`O @${instagram} já está cadastrado no sistema.`); } catch (e) { console.warn(e); }
  cadastrando = true;
  try {
    const cred = await createUserWithEmailAndPassword(auth, email, senha);
    await updateProfile(cred.user, { displayName: nome });
    await gravarPerfil(cred.user.uid, { nome, empresa, documento, whatsapp, email, tipo, instagram });
    cadastrando = false;
    eventoAuth = "cadastro";
    await iniciarSessao(cred.user);
  } catch (err) {
    cadastrando = false;
    msg(traduz(err));
  }
});

async function gravarPerfil(uid, d) {
  const perfil = { nome: d.nome, empresa: d.empresa, documento: d.documento, whatsapp: d.whatsapp, email: d.email, tipo: d.tipo, ativo: true, criadoEm: Date.now(), instagram: d.instagram || "" };
  const dados = { [`usuarios/${uid}`]: perfil };
  if (d.instagram) dados[`instagram/${d.instagram}`] = { uid, nome: d.nome, empresa: d.empresa };
  if (d.tipo === "agencia") dados[`agencias/${uid}`] = { nome: d.empresa };
  await update(ref(db), dados);
}

$("#btnEsqueci").addEventListener("click", async () => {
  const email = $("#loginEmail").value.trim();
  if (!email) return msg("Digite seu e-mail no campo acima e clique novamente.");
  if (!(await naoRobo("login"))) return;
  try { await sendPasswordResetEmail(auth, email); msg("Enviamos um link de redefinição para " + email, "ok"); }
  catch (err) { msg(traduz(err)); }
});

/* =========================================================
   SESSÃO
========================================================= */
onAuthStateChanged(auth, (user) => {
  if (cadastrando) return;
  if (!user) {
    pararAssinaturas();
    U = null; P = null;
    const { view } = lerHash();
    if (view !== "login" && view !== "cadastro") history.replaceState(null, "", "#/login");
    mostrarAuth(lerHash().view === "cadastro" ? "cadastro" : "login");
    return;
  }
  iniciarSessao(user);
});

async function iniciarSessao(user) {
  U = user; P = null;
  // a animação do ônibus só aparece depois de clicar em Entrar/Criar conta, nunca ao abrir o endereço
  if (eventoAuth) $("#loading").classList.remove("hidden");
  try {
    let snap = await get(ref(db, `usuarios/${user.uid}`));
    // conta de administrador criada direto no console do Firebase: cria o perfil
    if (!snap.exists() && (user.email || "").toLowerCase() === ADMIN_EMAIL) {
      await gravarPerfil(user.uid, { nome: user.displayName || "Administrador", empresa: "Garbosa Turismo", documento: "", whatsapp: "", email: ADMIN_EMAIL, tipo: "admin" });
      snap = await get(ref(db, `usuarios/${user.uid}`));
    }
    if (!snap.exists()) {
      const bloq = await get(ref(db, `bloqueados/${user.uid}`)).catch(() => null);
      if (bloq?.exists()) { bloquear("Seu acesso foi removido pelo administrador. Fale com a Garbosa Turismo."); return; }
      const viajante = await get(ref(db, `clientes/${user.uid}`)).catch(() => null);
      if (viajante?.exists()) { bloquear("Esta é uma conta de viajante. Para ver suas viagens e parcelas, acesse a página Minhas viagens (sistema/minha-conta.html)."); return; }
      mostrarCompletar(user);
      return;
    }
    const perfil = snap.val();
    if (perfil.ativo === false) { bloquear("Seu usuário está desativado. Fale com o administrador."); return; }
    P = perfil;
  } catch (e) {
    console.error(e);
    U = null;
    mostrarAuth("login");
    msg("Não foi possível ler o banco de dados. Confira se as regras do Realtime Database foram publicadas.");
    return;
  }
  registrarLog(eventoAuth || "sessao");
  eventoAuth = null;
  $("#userNome").textContent = P.nome.split(" ").slice(0, 2).join(" ");
  const partes = P.nome.trim().split(/\s+/);
  const ini = ((partes[0] || "")[0] || "") + (partes.length > 1 ? partes[partes.length - 1][0] : "");
  $("#avatarIni").textContent = ini.toUpperCase();
  $("#avatarIni2").textContent = ini.toUpperCase();
  $("#avNome").textContent = P.nome;
  $("#userEmpresa").textContent = P.empresa;
  $("#userTipo").textContent = TIPO_CURTO[P.tipo];
  montarAbas();
  assinar();
  $("#authScreen").classList.add("hidden");
  tirarMoldura();
  esconderLoading();
  $("#app").classList.remove("hidden");
  const { view } = lerHash();
  carregarAbas();
  if (!ROTAS[view]) { const a = abaAtivaSalva(); history.replaceState(null, "", a ? `#/${a.view}${a.param ? "/" + encodeURIComponent(a.param) : ""}` : "#/inicio"); }
  rotear();
}

async function bloquear(texto) {
  await signOut(auth);
  history.replaceState(null, "", "#/login");
  mostrarAuth("login");
  msg(texto);
}

async function sair() {
  if (P) await registrarLog("logout");
  await signOut(auth);
  history.replaceState(null, "", "#/login");
  S.logs = null; S.exSel = null;
}
$("#btnSair").addEventListener("click", sair);

function registrarLog(acao, detalhe = "") {
  if (!U) return Promise.resolve();
  return set(push(ref(db, "logs")), {
    uid: U.uid, nome: P?.nome || U.displayName || "", email: U.email || "", tipo: P?.tipo || "",
    acao, detalhe, navegador: navigator.userAgent.slice(0, 160), em: serverTimestamp()
  }).catch((e) => console.warn("log", e));
}

let compUnsubs = {};
function pararAssinaturas() {
  conferencia?.parar();
  unsubs.forEach((u) => u());
  unsubs = [];
  Object.values(compUnsubs).forEach((l) => l.forEach((u) => u()));
  compUnsubs = {};
  Object.assign(S, { viagens: {}, excursoes: {}, viajantes: {}, poltronas: {}, agencias: {}, usuarios: {}, logs: null,
    prop: { ex: {}, via: {}, pol: {} }, comp: {}, notifs: {} });
}

/* junta excursões próprias + compartilhadas comigo */
function reconstruir() {
  if (ehAdmin()) return;
  S.excursoes = {}; S.viajantes = {}; S.poltronas = {};
  Object.entries(S.prop.ex).forEach(([id, e]) => { S.excursoes[id] = { ...e, _owner: U.uid }; });
  Object.assign(S.viajantes, S.prop.via);
  Object.assign(S.poltronas, S.prop.pol);
  Object.entries(S.comp).forEach(([id, c]) => {
    if (!c.ex) return;
    S.excursoes[id] = { ...c.ex, _owner: c.owner, _compart: true };
    S.viajantes[id] = c.via || {};
    S.poltronas[id] = c.pol || {};
  });
}

function sincronizarCompart(mapa) {
  const antes = temCompart();
  Object.keys(compUnsubs).forEach((id) => { if (!mapa[id]) { compUnsubs[id].forEach((u) => u()); delete compUnsubs[id]; delete S.comp[id]; } });
  Object.entries(mapa).forEach(([id, owner]) => {
    if (compUnsubs[id]) return;
    S.comp[id] = { owner, ex: null, via: {}, pol: {} };
    const ouvirC = (path, campo) => onValue(ref(db, path), (snap) => {
      if (!S.comp[id]) return;
      S.comp[id][campo] = snap.val() || (campo === "ex" ? null : {});
      reconstruir(); render();
    }, () => {});
    compUnsubs[id] = [ouvirC(`excursoes/${owner}/${id}`, "ex"), ouvirC(`viajantes/${owner}/${id}`, "via"), ouvirC(`poltronas/${owner}/${id}`, "pol")];
  });
  reconstruir();
  if (antes !== temCompart()) { montarAbas(); const { view } = lerHash(); if (view && view !== S.view && pode(view)) rotear(); }
}

function assinar() {
  pararAssinaturas();
  const ouvir = (q, fn) => unsubs.push(onValue(q, (s) => { fn(s.val() || {}); render(); }, falha));
  if (ehAdmin()) {
    ouvir(ref(db, "viagens"), (v) => { S.viagens = v; });
    ouvir(ref(db, "usuarios"), (v) => { S.usuarios = v; });
    ouvir(ref(db, "excursoes"), (v) => {
      S.excursoes = {};
      Object.entries(v).forEach(([own, exs]) => Object.entries(exs || {}).forEach(([id, e]) => { S.excursoes[id] = { ...e, _owner: own }; }));
    });
    ouvir(ref(db, "viajantes"), (v) => { S.viajantes = {}; Object.values(v).forEach((porEx) => Object.assign(S.viajantes, porEx)); });
    ouvir(ref(db, "poltronas"), (v) => { S.poltronas = {}; Object.values(v).forEach((porEx) => Object.assign(S.poltronas, porEx)); });
    ouvir(ref(db, "site/excursoes"), (v) => { S.site = v; });
  } else {
    const campo = ehAgencia() ? "agenciaUid" : "transportadoraUid";
    ouvir(query(ref(db, "viagens"), orderByChild(campo), equalTo(U.uid)), (v) => { S.viagens = v; });
    if (ehAgencia()) {
      ouvir(ref(db, `excursoes/${U.uid}`), (v) => { S.prop.ex = v; reconstruir(); });
      ouvir(ref(db, `viajantes/${U.uid}`), (v) => { S.prop.via = v; reconstruir(); });
      ouvir(ref(db, `poltronas/${U.uid}`), (v) => { S.prop.pol = v; reconstruir(); });
    }
    unsubs.push(onValue(ref(db, `compartilhadas/${U.uid}`), (snap) => { sincronizarCompart(snap.val() || {}); render(); }, () => {}));
  }
  ouvir(ref(db, "agencias"), (v) => { S.agencias = v; });
  unsubs.push(onValue(query(ref(db, `notificacoes/${U.uid}`), orderByChild("em"), limitToLast(60)), (snap) => receberNotificacoes(snap.val() || {}), () => {}));
}

/* =========================================================
   ABAS / RENDER
========================================================= */
/* ---------- menu lateral (estilo painel de controle) ---------- */
const GRUPOS_MENU = [
  { id: "operacional", nome: "Operacional", icone: "fa-briefcase", itens: ["calendario", "excursoes", "galeria", "viajantes", "poltronas", "embarque", "financeiro", "asaas"] },
  { id: "transporte", nome: "Transporte", icone: "fa-bus", itens: ["viagens"] },
  { id: "admin", nome: "Administração", icone: "fa-shield-halved", itens: ["cupons", "site", "usuarios", "logs"] }
];
let gruposAbertos = {};
try { gruposAbertos = JSON.parse(localStorage.getItem("garbosa.gruposMenu") || "{}") || {}; } catch { gruposAbertos = {}; }
const salvarGrupos = () => { try { localStorage.setItem("garbosa.gruposMenu", JSON.stringify(gruposAbertos)); } catch { /* ignora */ } };
const itemMenu = (id) => { const r = ROTAS[id]; return `<a class="menu-item" href="#/${id}" data-view="${id}" data-busca="${esc(semAcento(r.nome))}"><i class="fa-solid ${r.icone}"></i><span>${r.nome}</span></a>`; };

function montarAbas() {
  $("#menuLateral").innerHTML = itemMenu("inicio") + GRUPOS_MENU.map((g) => {
    const itens = g.itens.filter((id) => pode(id));
    if (!itens.length) return "";
    const aberto = gruposAbertos[g.id] !== false;
    return `<div class="menu-grupo ${aberto ? "aberto" : ""}" data-grupo="${g.id}">
      <button type="button" class="menu-grupo-btn" aria-expanded="${aberto}"><i class="fa-solid ${g.icone}"></i><span>${g.nome}</span><i class="fa-solid fa-chevron-down seta"></i></button>
      <div class="menu-sub">${itens.map(itemMenu).join("")}</div>
    </div>`;
  }).join("") + `<p class="menu-nada hidden">Nenhuma opção encontrada.</p>`;
  $$("#menuLateral .menu-grupo-btn").forEach((b) => b.addEventListener("click", () => {
    const g = b.closest(".menu-grupo"), abrir = !g.classList.contains("aberto");
    g.classList.toggle("aberto", abrir); b.setAttribute("aria-expanded", String(abrir));
    gruposAbertos[g.dataset.grupo] = abrir; salvarGrupos();
  }));
  $$("#menuLateral .menu-item").forEach((a) => a.addEventListener("click", (e) => {
    const aba = S.abas.find((x) => x.view === a.dataset.view);
    if (aba?.param) { e.preventDefault(); navegar(aba.view, aba.param); }
    if (mobile()) fecharMenuMobile();
  }));
  S.abas = S.abas.filter((a) => pode(a.view));
  filtrarMenu($("#buscaMenu").value);
  renderAbas();
}
function todosGrupos(abrir) {
  $$("#menuLateral .menu-grupo").forEach((g) => { g.classList.toggle("aberto", abrir); $(".menu-grupo-btn", g).setAttribute("aria-expanded", String(abrir)); gruposAbertos[g.dataset.grupo] = abrir; });
  salvarGrupos();
}
function filtrarMenu(texto) {
  const t = semAcento(texto || "");
  let achou = 0;
  $$("#menuLateral .menu-item").forEach((a) => { const ok = !t || a.dataset.busca.includes(t); a.classList.toggle("hidden", !ok); if (ok) achou++; });
  $$("#menuLateral .menu-grupo").forEach((g) => {
    const visiveis = $$(".menu-item:not(.hidden)", g).length;
    g.classList.toggle("hidden", !!t && !visiveis);
    if (t) g.classList.toggle("aberto", visiveis > 0);
    else g.classList.toggle("aberto", gruposAbertos[g.dataset.grupo] !== false);
  });
  $("#menuLateral .menu-nada")?.classList.toggle("hidden", achou > 0);
}
$("#buscaMenu").addEventListener("input", (e) => filtrarMenu(e.target.value));
$("#buscaMenu").addEventListener("keydown", (e) => {
  if (e.key === "Enter") { const a = $("#menuLateral .menu-item:not(.hidden)"); if (a) { a.click(); location.hash = a.getAttribute("href"); e.target.value = ""; filtrarMenu(""); } }
  if (e.key === "Escape") { e.target.value = ""; filtrarMenu(""); }
});
$("#btnExpandir").addEventListener("click", () => todosGrupos(true));
$("#btnRecolherGrupos").addEventListener("click", () => todosGrupos(false));

/* ---------- abas de trabalho (cada tela aberta vira uma aba) ---------- */
const chaveAbas = () => `garbosa.abas.${U?.uid || ""}`;
function carregarAbas() {
  try { S.abas = (JSON.parse(localStorage.getItem(chaveAbas()) || "[]") || []).filter((a) => a && ROTAS[a.view] && a.view !== "inicio"); } catch { S.abas = []; }
}
function salvarAbas() {
  try {
    localStorage.setItem(chaveAbas(), JSON.stringify(S.abas));
    if (S.view && S.view !== "inicio") localStorage.setItem(chaveAbas() + ".ativa", S.view);
  } catch { /* armazenamento indisponível */ }
}
function abaAtivaSalva() {
  let v = null;
  try { v = localStorage.getItem(chaveAbas() + ".ativa"); } catch { /* ignora */ }
  return S.abas.find((a) => a.view === v && pode(a.view)) || S.abas.find((a) => pode(a.view));
}
function abrirAba(view, param) {
  if (!ROTAS[view] || view === "inicio") return;
  const a = S.abas.find((x) => x.view === view);
  if (a) { if (param) a.param = param; }
  else S.abas.push({ view, param: param || null });
  salvarAbas();
}
const hrefAba = (a) => `#/${a.view}${a.param ? "/" + encodeURIComponent(a.param) : ""}`;
function tituloAba(a) {
  const ex = a.param && S.excursoes[a.param];
  return ex ? `${ROTAS[a.view].nome} — ${ex.destino} (${fData(ex.dataSaida)})` : ROTAS[a.view].nome;
}
function fecharAba(view) {
  const idx = S.abas.findIndex((a) => a.view === view);
  if (idx < 0) return;
  S.abas.splice(idx, 1);
  salvarAbas();
  if (view === S.view) {
    const prox = S.abas[idx] || S.abas[idx - 1];
    if (prox) location.hash = hrefAba(prox); else navegar("inicio");
  } else renderAbas();
}
function fecharVarias(manter) {
  S.abas = manter ? S.abas.filter((a) => a.view === manter) : [];
  salvarAbas();
  fecharListaAbas();
  if (!S.abas.length) navegar("inicio"); else renderAbas();
}
function renderAbas() {
  const cont = $("#abasTrabalho");
  if (!cont) return;
  const abas = S.abas.filter((a) => pode(a.view));
  $(".abas-bar").classList.toggle("hidden", !abas.length);
  cont.innerHTML = abas.length ? abas.map((a) => {
    const r = ROTAS[a.view], ativa = a.view === S.view;
    return `<div class="aba ${ativa ? "ativa" : ""}" data-view="${a.view}" role="tab" aria-selected="${ativa}">
      <a class="aba-link" href="${hrefAba(a)}" title="${esc(tituloAba(a))}"><i class="fa-solid fa-table-cells-large"></i><span>${esc(r.nome)}</span></a>
      <button class="aba-x" data-fechar="${a.view}" title="Fechar aba" aria-label="Fechar aba ${esc(r.nome)}">×</button>
    </div>`;
  }).join("") : `<span class="abas-vazio">Nenhuma aba aberta — escolha uma opção no menu</span>`;
  $$(".aba-x", cont).forEach((b) => b.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); fecharAba(b.dataset.fechar); }));
  $$(".aba", cont).forEach((el) => el.addEventListener("auxclick", (e) => { if (e.button === 1) { e.preventDefault(); fecharAba(el.dataset.view); } }));
  $(".aba.ativa", cont)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  $("#abasLista").innerHTML = (abas.length ? abas.map((a) => `<a class="lista-aba ${a.view === S.view ? "ativa" : ""}" href="${hrefAba(a)}"><i class="fa-solid ${ROTAS[a.view].icone}"></i><span>${esc(tituloAba(a))}</span></a>`).join("")
    : `<p class="vazio" style="padding:10px 14px">Nenhuma aba aberta.</p>`) +
    `<div class="lista-acoes"><button id="btnFecharOutras" ${abas.length < 2 || S.view === "inicio" ? "disabled" : ""}><i class="fa-solid fa-clone"></i> Fechar outras abas</button>
      <button id="btnFecharTodas" ${abas.length ? "" : "disabled"}><i class="fa-solid fa-xmark"></i> Fechar todas</button></div>`;
  $$("#abasLista .lista-aba").forEach((a) => a.addEventListener("click", fecharListaAbas));
  $("#btnFecharOutras").onclick = () => fecharVarias(S.view);
  $("#btnFecharTodas").onclick = () => fecharVarias(null);
  $$("#menuLateral .menu-item").forEach((m) => m.classList.toggle("ativo", m.dataset.view === S.view));
  const ativo = $(`#menuLateral .menu-item[data-view="${S.view}"]`);
  const grupo = ativo?.closest(".menu-grupo");
  if (grupo && !grupo.classList.contains("aberto") && !$("#buscaMenu").value) { grupo.classList.add("aberto"); gruposAbertos[grupo.dataset.grupo] = true; salvarGrupos(); }
  $("#topoTitulo").textContent = ROTAS[S.view]?.nome || "";
}
function fecharListaAbas() { $("#abasLista").classList.add("hidden"); $("#btnAbasMenu").setAttribute("aria-expanded", "false"); }
$("#btnAbasMenu").addEventListener("click", (e) => {
  e.stopPropagation();
  const abrir = $("#abasLista").classList.contains("hidden");
  $("#abasLista").classList.toggle("hidden", !abrir);
  $("#btnAbasMenu").setAttribute("aria-expanded", String(abrir));
});
$("#abasLista").addEventListener("click", (e) => e.stopPropagation());
document.addEventListener("click", fecharListaAbas);

/* ---------- mostrar / ocultar o menu ---------- */
const mobile = () => window.matchMedia("(max-width: 900px)").matches;
function fecharMenuMobile() { $("#app").classList.remove("menu-aberto"); $("#sideFundo").classList.add("hidden"); }
function alternarOculto(ocultar) {
  $("#app").classList.toggle("menu-oculto", ocultar);
  try { localStorage.setItem("garbosa.menuOculto", ocultar ? "1" : "0"); } catch { /* ignora */ }
}
try { if (localStorage.getItem("garbosa.menuOculto") === "1") $("#app").classList.add("menu-oculto"); } catch { /* ignora */ }
$("#btnMenu").addEventListener("click", () => {
  if (mobile()) { const abrir = !$("#app").classList.contains("menu-aberto"); $("#app").classList.toggle("menu-aberto", abrir); $("#sideFundo").classList.toggle("hidden", !abrir); }
  else alternarOculto(!$("#app").classList.contains("menu-oculto"));
});
$("#btnFecharMenu").addEventListener("click", () => { if (mobile()) fecharMenuMobile(); else alternarOculto(true); });
$("#sideFundo").addEventListener("click", fecharMenuMobile);

/* ---------- menu do avatar ---------- */
function fecharAvatar() { $("#avatarMenu").classList.add("hidden"); $("#btnAvatar").setAttribute("aria-expanded", "false"); }
$("#btnAvatar").addEventListener("click", (e) => {
  e.stopPropagation();
  const abrir = $("#avatarMenu").classList.contains("hidden");
  $("#avatarMenu").classList.toggle("hidden", !abrir);
  $("#btnAvatar").setAttribute("aria-expanded", String(abrir));
});
$("#avatarMenu").addEventListener("click", (e) => e.stopPropagation());
document.addEventListener("click", fecharAvatar);

/* ---------- preferências de privacidade ---------- */
$("#btnPrivacidade").addEventListener("click", () => {
  abrirModal("Preferências de privacidade", `
    <p style="margin-bottom:10px">O Garbosa System guarda apenas o necessário para funcionar:</p>
    <ul style="margin:0 0 12px 18px;line-height:1.7;color:#444">
      <li><strong>No seu navegador:</strong> abas abertas, menu recolhido e grupos expandidos.</li>
      <li><strong>No banco de dados:</strong> seu cadastro, excursões, viajantes, pagamentos e o registro de acessos (data, hora e navegador).</li>
      <li>Dados de viajantes são usados só para organizar a viagem, conforme a LGPD.</li>
    </ul>
    <label class="check"><input type="checkbox" id="prefLimpar"> Limpar as preferências salvas neste navegador</label>`, [
    { html: "Fechar", acao: fecharModal },
    { html: `<i class="fa-solid fa-check"></i> Aplicar`, classe: "btn-primary", acao: () => {
      if ($("#prefLimpar").checked) {
        try { Object.keys(localStorage).filter((k) => k.startsWith("garbosa.")).forEach((k) => localStorage.removeItem(k)); } catch { /* ignora */ }
        S.abas = []; gruposAbertos = {}; $("#app").classList.remove("menu-oculto");
        montarAbas(); navegar("inicio");
        toast("Preferências deste navegador apagadas");
      }
      fecharModal();
    } }
  ]);
});

/* ---------- tela inicial (marca no centro) ---------- */
function viewInicio() {
  $("#workspace").innerHTML = `
  <section class="home">
    <div class="marca-home">
      <img class="marca-icone" src="img/logo-garbosa.svg" alt="Logo Garbosa Turismo">
      <div class="marca-texto">
        <h1>GARBOSA TURISMO</h1>
        <p>Sistema de gestão de excursões</p>
      </div>
    </div>
    <p class="home-dica">Use o <strong>Painel de Controle</strong> ao lado para abrir uma tela.</p>
    ${ehAdmin() ? `<a class="btn btn-primary" href="#/site" style="margin-top:14px"><i class="fa-solid fa-globe"></i> Administrar site</a>` : ""}
  </section>`;
}

function irPara(view, exId) { navegar(view, exId); }

function render() {
  if (S.view !== "embarque") conferencia?.parar();
  if (!P || $("#app").classList.contains("hidden")) return;
  renderAbas();
  document.title = `${ROTAS[S.view]?.nome || "Início"} | Garbosa System`;
  S.exportar = null;
  $("#workspace").classList.toggle("em-inicio", S.view === "inicio");
  const views = { site: viewSite, inicio: viewInicio, calendario: viewCalendario, excursoes: viewExcursoes, viajantes: viewViajantes, poltronas: viewPoltronas, embarque: viewEmbarque, financeiro: viewFinanceiro, asaas: viewAsaas, vitrine: viewVitrine, galeria: viewGaleria, cupons: viewCupons, viagens: viewViagens, usuarios: viewUsuarios, logs: viewLogs };
  (views[S.view] || viewCalendario)();
  const bx = $("#btnXlsx"), bp = $("#btnPdf");
  if (bx) bx.onclick = () => exportar("xlsx", bx);
  if (bp) bp.onclick = () => exportar("pdf", bp);
}
function toolbar(titulo, icone, botoes = "", exp = true) {
  const e = exp ? `<span class="tool-sep"></span>${tbBtn("btnXlsx", "fa-file-excel", "XLSX", "tool-xlsx")}${tbBtn("btnPdf", "fa-file-pdf", "PDF", "tool-pdf")}` : "";
  return `<div class="panel-head"><h2><i class="fa-solid ${icone}"></i> ${titulo}</h2><div class="toolbar">${botoes}${e}</div></div>`;
}
const tbBtn = (id, icone, rotulo, cls = "") => `<button class="tool ${cls}" id="${id}"><i class="fa-solid ${icone}"></i><span>${rotulo}</span></button>`;

async function exportar(formato, botao) {
  const ex = S.exportar;
  if (!ex) return toast("Não há dados nesta página para exportar.", "erro");
  botao.disabled = true;
  const original = botao.innerHTML;
  botao.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i><span>Gerando</span>`;
  try {
    if (formato === "xlsx") await baixarXLSX(ex.titulo, ex.sheets);
    else if (ex.pdf) await ex.pdf();
    else await baixarPDF(ex.titulo, ex.sub, ex.sheets);
  } catch (e) { falha(e); }
  botao.disabled = false;
  botao.innerHTML = original;
}

/* =========================================================
   CÁLCULOS DE EXCURSÃO
========================================================= */
const veiculosDe = (ex) => Object.entries(ex?.veiculos || {}).sort((a, b) => (a[1].ordem || 0) - (b[1].ordem || 0));
/** Conta do veículo (transporte, ingressos e produtos × lotação ÷ rateio) — mesma regra da venda online */
const custosV = (v, ex) => R.custosVeiculo(ex, v);
const precoPoltrona = (v, ex) => custosV(v, ex).porPoltrona;
const precoInfantil = (v, ex) => custosV(v, ex).porPoltronaInfantil;
const arred = (n) => Math.round(n * 100) / 100;
const capacidadeEx = (ex) => veiculosDe(ex).reduce((s, [, v]) => s + veic(v.tipo).cap, 0);
const viajantesEx = (exId) => R.agruparViajantes(ordenar(S.viajantes[exId], "nome"));
const ocupantes = (exId) => viajantesEx(exId).filter(([, p]) => !p.colo);
function poltronaDe(exId, pid) {
  for (const [vk, seats] of Object.entries(S.poltronas[exId] || {})) {
    for (const [n, id] of Object.entries(seats || {})) if (id === pid) return { vk, n };
  }
  return null;
}
function rotuloPoltrona(exId, pid) {
  const p = poltronaDe(exId, pid);
  if (!p) return "—";
  const lista = veiculosDe(S.excursoes[exId]);
  const idx = lista.findIndex(([k]) => k === p.vk);
  return lista.length > 1 ? `V${idx + 1} · ${p.n}` : p.n;
}
const tituloEx = (e) => `${e.destino} — ${fData(e.dataSaida)}`;

/* =========================================================
   CALENDÁRIO
========================================================= */
function eventos() {
  const ev = [];
  Object.entries(S.viagens).forEach(([id, v]) => ev.push({
    tipo: "viagem", id, ini: v.dataSaida, fim: v.dataRetorno || v.dataSaida, hora: v.horaSaida,
    titulo: `${veic(v.tipoVeiculo).nome.replace(" lugares", "")} · ${v.destino || "Viagem"}`
  }));
  if (acessoEx()) Object.entries(S.excursoes).forEach(([id, e]) => ev.push({
    tipo: "excursao", id, ini: e.dataSaida, fim: e.dataRetorno || e.dataSaida, titulo: e.destino, hora: e.horaSaida
  }));
  return ev.filter((e) => e.ini).sort((a, b) => (a.ini + (a.hora || "")).localeCompare(b.ini + (b.hora || "")));
}

function viewCalendario() {
  const ws = $("#workspace");
  const ano = S.mes.getFullYear(), mes = S.mes.getMonth();
  const inicio = new Date(ano, mes, 1 - new Date(ano, mes, 1).getDay());
  const evs = eventos();
  let cells = "";
  for (let i = 0; i < 42; i++) {
    const d = new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate() + i);
    const iso = isoDe(d);
    const doDia = evs.filter((e) => iso >= e.ini && iso <= e.fim);
    const chips = doDia.slice(0, 3).map((e) =>
      `<button class="ev ev-${e.tipo}" data-tipo="${e.tipo}" data-id="${e.id}" title="${esc(e.titulo)}">${e.hora && iso === e.ini ? `<b>${esc(e.hora)}</b> ` : ""}${esc(e.titulo)}</button>`).join("");
    const mais = doDia.length > 3 ? `<button class="ev-mais" data-dia="${iso}">+${doDia.length - 3} mais</button>` : "";
    cells += `<div class="day ${d.getMonth() !== mes ? "fora" : ""} ${iso === hoje() ? "hoje" : ""}"><span class="dnum">${d.getDate()}</span>${chips}${mais}</div>`;
  }
  const proximas = evs.filter((e) => e.fim >= hoje()).slice(0, 8);
  const novo = [];
  if (podeAgencia()) novo.push(tbBtn("calNovaEx", "fa-plus", "Nova excursão", "tool-accent"));
  if (podeTransp()) novo.push(tbBtn("calNovaVg", "fa-plus", "Nova viagem", "tool-accent"));
  ws.innerHTML = `
  <section class="panel">
    ${toolbar("Calendário de viagens", "fa-calendar-days",
      tbBtn("calPrev", "fa-chevron-left", "Anterior") + tbBtn("calHoje", "fa-calendar-day", "Hoje") + tbBtn("calNext", "fa-chevron-right", "Próximo") + novo.join(""))}
    <div class="cal-layout">
      <div class="cal">
        <div class="cal-title">${MESES[mes]} de ${ano}</div>
        <div class="cal-grid cal-head">${["Dom","Seg","Ter","Qua","Qui","Sex","Sáb"].map((d) => `<div>${d}</div>`).join("")}</div>
        <div class="cal-grid">${cells}</div>
        <div class="legenda">
          <span><i class="dot dot-viagem"></i> Veículo agendado</span>
          ${acessoEx() ? `<span><i class="dot dot-excursao"></i> Excursão da agência</span>` : ""}
        </div>
      </div>
      <aside class="side-list">
        <h4><i class="fa-solid fa-clock"></i> Próximas</h4>
        ${proximas.length ? proximas.map((e) => `
          <button class="prox ev-${e.tipo}-b" data-tipo="${e.tipo}" data-id="${e.id}">
            <span class="prox-data">${fData(e.ini).slice(0, 5)}</span>
            <span><strong>${esc(e.titulo)}</strong><small>${e.tipo === "viagem" ? "Veículo agendado" : "Excursão"}${e.hora ? " · " + esc(e.hora) : ""}</small></span>
          </button>`).join("") : `<p class="vazio">Nenhuma viagem futura.</p>`}
      </aside>
    </div>
  </section>`;
  $("#calPrev").onclick = () => { S.mes = new Date(ano, mes - 1, 1); render(); };
  $("#calNext").onclick = () => { S.mes = new Date(ano, mes + 1, 1); render(); };
  $("#calHoje").onclick = () => { const h = new Date(); S.mes = new Date(h.getFullYear(), h.getMonth(), 1); render(); };
  if ($("#calNovaEx")) $("#calNovaEx").onclick = () => formExcursao();
  if ($("#calNovaVg")) $("#calNovaVg").onclick = () => formViagem();
  $$("[data-tipo]", ws).forEach((b) => b.addEventListener("click", () => detalhes(b.dataset.tipo, b.dataset.id)));
  $$(".ev-mais", ws).forEach((b) => b.addEventListener("click", () => {
    const iso = b.dataset.dia;
    const lista = eventos().filter((e) => iso >= e.ini && iso <= e.fim);
    abrirModal(`Viagens em ${fData(iso)}`, lista.map((e) =>
      `<button class="prox ev-${e.tipo}-b" data-t="${e.tipo}" data-i="${e.id}"><span><strong>${esc(e.titulo)}</strong><small>${e.tipo === "viagem" ? "Veículo agendado" : "Excursão"}</small></span></button>`).join(""));
    $$("#modalBody [data-t]").forEach((x) => x.addEventListener("click", () => detalhes(x.dataset.t, x.dataset.i)));
  }));

  // exportação: tudo que toca o mês exibido
  const iniMes = isoDe(new Date(ano, mes, 1)), fimMes = isoDe(new Date(ano, mes + 1, 0));
  const doMes = evs.filter((e) => e.ini <= fimMes && e.fim >= iniMes);
  S.exportar = {
    titulo: `Calendário ${MESES[mes]} ${ano}`, sub: `${P.empresa} · ${doMes.length} viagem(ns) no mês`,
    sheets: [{ nome: "Calendário", colunas: ["Tipo", "Saída", "Hora", "Retorno", "Hora", "Destino", "Veículo", "Motorista", "Transportadora", "Agência"],
      linhas: doMes.map((e) => {
        if (e.tipo === "viagem") { const v = S.viagens[e.id]; return ["Veículo agendado", fData(v.dataSaida), v.horaSaida || "", fData(v.dataRetorno), v.horaRetorno || "", v.destino || "", veic(v.tipoVeiculo).nome + (v.veiculo ? ` (${v.veiculo})` : ""), v.motorista || "", v.transportadoraNome || "", v.agenciaNome || ""]; }
        const x = S.excursoes[e.id];
        return ["Excursão", fData(x.dataSaida), x.horaSaida || "", fData(x.dataRetorno), x.horaRetorno || "", x.destino, veiculosDe(x).map(([, v]) => veic(v.tipo).nome).join(" + "), "", "", nomeAgencia(x._owner)];
      }) }]
  };
}

function detalhes(tipo, id) {
  if (tipo === "viagem") {
    const v = S.viagens[id];
    if (!v) return;
    let corpo = `<div class="det-head"><i class="fa-solid ${veic(v.tipoVeiculo).icone}"></i><div><strong>${esc(veic(v.tipoVeiculo).nome)}</strong><small>${esc(v.destino || "")}</small></div></div>
      <div class="dl">
        ${linha("Veículo", esc(veic(v.tipoVeiculo).nome) + (v.veiculo ? ` · ${esc(v.veiculo)}` : ""))}
        ${linha("Destino", esc(v.destino || "—"))}
        ${linha("Saída", `${fData(v.dataSaida)} às ${esc(v.horaSaida || "—")}`)}
        ${linha("Retorno", `${fData(v.dataRetorno)} às ${esc(v.horaRetorno || "—")}`)}
        ${linha("Motorista", esc(v.motorista || "—"))}
        ${linha("Empresa de transporte", esc(v.transportadoraNome || "—"))}
        ${linha("Agência solicitante", esc(v.agenciaNome || "—"))}
        ${linha("Valor da viagem", brl(v.valorFinal))}
      </div>`;
    if (podeTransp()) corpo += `<div class="calc-box mini">
        ${linha("Chofer", brl(v.valorChofer))}${linha("Diesel", brl(v.valorDiesel))}${linha("Gastos adicionais", brl(v.gastosAdicionais))}
        ${linha("Custo total", brl(v.custoTotal))}${linha(`Margem (${num(v.margem)}%)`, brl(v.valorLucro))}</div>`;
    const botoes = [{ html: "Fechar", acao: fecharModal }];
    if (podeTransp()) botoes.push({ html: `<i class="fa-solid fa-pen"></i> Editar`, classe: podeAgencia() ? "btn-light" : "btn-primary", acao: () => formViagem(id) });
    if (podeAgencia()) botoes.push({ html: `<i class="fa-solid fa-plus"></i> Criar excursão com este veículo`, classe: "btn-primary", acao: () => formExcursao(null, id) });
    abrirModal("Detalhes do veículo agendado", corpo, botoes);
  } else {
    const e = S.excursoes[id];
    if (!e) return;
    const cap = capacidadeEx(e), occ = ocupantes(id).length, total = viajantesEx(id).length;
    abrirModal("Detalhes da excursão", `
      <div class="det-head"><i class="fa-solid fa-route"></i><div><strong>${esc(e.destino)}</strong><small>${fData(e.dataSaida)}${e.dataRetorno && e.dataRetorno !== e.dataSaida ? " a " + fData(e.dataRetorno) : ""}</small></div></div>
      <div class="dl">
        ${ehAdmin() ? linha("Agência", esc(nomeAgencia(e._owner))) : ""}
        ${linha("Saída", `${fData(e.dataSaida)} às ${esc(e.horaSaida || "—")}`)}
        ${linha("Retorno", `${fData(e.dataRetorno)} às ${esc(e.horaRetorno || "—")}`)}
        ${linha("Local de saída", esc(e.localSaida || "—"))}
        ${linhasSaidas(e)}
        ${linha("Viajantes", `${total} cadastrados (${occ} ocupam poltrona) / ${cap} lugares`)}
      </div>
      <h4 class="sub">Veículos</h4>
      ${veiculosDe(e).map(([, v], i) => `<div class="veic-card"><i class="fa-solid ${veic(v.tipo).icone}"></i>
        <div><strong>Veículo ${i + 1}: ${esc(veic(v.tipo).nome)}</strong><small>Transporte ${brl(v.valorTransporte)} · Ingressos e produtos ${brl(custosV(v, e).somaItens)}</small></div>
        <span class="preco">${brl(precoPoltrona(v, e))}<small>/poltrona${custosV(v, e).manual ? " · valor à mão" : ""}</small></span></div>`).join("")}`,
      [{ html: "Fechar", acao: fecharModal },
       { html: `<i class="fa-solid fa-users"></i> Viajantes`, acao: () => { fecharModal(); irPara("viajantes", id); } },
       { html: `<i class="fa-solid fa-couch"></i> Poltronas`, classe: "btn-primary", acao: () => { fecharModal(); irPara("poltronas", id); } }]);
  }
}

/* =========================================================
   EXCURSÕES
========================================================= */
const opcoesVeiculo = (sel) => Object.entries(VEICULOS).filter(([k, v]) => !v.legado || k === sel).map(([k, v]) => `<option value="${k}" ${k === sel ? "selected" : ""}>${v.nome}</option>`).join("");

function viewExcursoes() {
  const lista = ordenar(S.excursoes, "dataSaida").reverse();
  $("#workspace").innerHTML = `
  <section class="panel">
    ${toolbar(ehAdmin() ? "Excursões de todas as agências" : "Excursões", "fa-route", podeAgencia() ? tbBtn("btnNovaEx", "fa-plus", "Cadastrar excursão", "tool-accent") : "")}
    <div class="regra"><i class="fa-solid fa-calculator"></i> Valor por poltrona = (transporte + ingressos e produtos × lotação) ÷ poltronas de rateio:
      ${Object.values(VEICULOS).filter((v) => !v.legado).map((v) => `<span>${v.nome.replace(" lugares", "")}: ÷${v.div}</span>`).join("")}</div>
    ${lista.length ? `<div class="table-wrap"><table class="grid">
      <thead><tr>${ehAdmin() ? "<th>Agência</th>" : ""}<th>Destino</th><th>Saída</th><th>Retorno</th><th>Veículos</th><th>Ocupação</th><th>Valor/poltrona</th><th></th></tr></thead>
      <tbody>${lista.map(([id, e]) => {
        const vs = veiculosDe(e), cap = capacidadeEx(e), occ = ocupantes(id).length;
        return `<tr>
          ${ehAdmin() ? `<td>${esc(nomeAgencia(e._owner))}</td>` : ""}
          <td><strong>${esc(e.destino)}</strong>${e._compart ? ` <span class="pill pill-comp" title="Compartilhada por ${esc(nomeAgencia(e._owner))}">compartilhada</span>` : ""}${Object.keys(e.colaboradores || {}).length ? ` <span class="pill" title="Colaboradores"><i class="fa-solid fa-user-group"></i> ${Object.keys(e.colaboradores).length}</span>` : ""}</td>
          <td>${fData(e.dataSaida)} ${esc(e.horaSaida || "")}</td>
          <td>${fData(e.dataRetorno)} ${esc(e.horaRetorno || "")}</td>
          <td>${vs.map(([, v]) => esc(veic(v.tipo).nome)).join("<br>")}</td>
          <td><span class="pill ${occ > cap ? "pill-red" : occ === cap ? "pill-yellow" : ""}">${occ}/${cap}</span></td>
          <td>${vs.map(([, v]) => `<strong class="money">${brl(precoPoltrona(v, e))}</strong>`).join("<br>")}</td>
          <td class="acoes">
            <button class="ic" title="Viajantes" data-a="via" data-id="${id}"><i class="fa-solid fa-users"></i></button>
            <button class="ic" title="Poltronas" data-a="pol" data-id="${id}"><i class="fa-solid fa-couch"></i></button>
            <button class="ic" title="Financeiro" data-a="fin" data-id="${id}"><i class="fa-solid fa-sack-dollar"></i></button>
            <button class="ic" title="Personalizar vitrine" data-a="vitrine" data-id="${id}"><i class="fa-solid fa-store"></i></button>
            <button class="ic" title="Relatórios: custos e quem pagou (Asaas)" data-a="rel" data-id="${id}"><i class="fa-solid fa-file-invoice-dollar"></i></button>
            <button class="ic" title="Venda online (Asaas): link, cupons e pedidos" data-a="venda" data-id="${id}"><i class="fa-solid fa-cart-shopping"></i></button>
            <button class="ic" title="Link de inscrição" data-a="link" data-id="${id}"><i class="fa-solid fa-link"></i></button>
            <button class="ic" title="Editar" data-a="edit" data-id="${id}"><i class="fa-solid fa-pen"></i></button>
            ${souDono(id) ? `<button class="ic danger" title="Excluir" data-a="del" data-id="${id}"><i class="fa-solid fa-trash"></i></button>` : ""}
          </td></tr>`;
      }).join("")}</tbody></table></div>`
    : `<div class="empty"><i class="fa-solid fa-route"></i><p>Nenhuma excursão cadastrada ainda.</p></div>`}
  </section>`;
  if ($("#btnNovaEx")) $("#btnNovaEx").onclick = () => formExcursao();
  $$("[data-a]").forEach((b) => b.addEventListener("click", () => {
    const id = b.dataset.id, own = dono(id);
    if (b.dataset.a === "via") irPara("viajantes", id);
    if (b.dataset.a === "pol") irPara("poltronas", id);
    if (b.dataset.a === "edit") formExcursao(id);
    if (b.dataset.a === "fin") irPara("financeiro", id);
    if (b.dataset.a === "vitrine") irPara("vitrine", id);
    if (b.dataset.a === "rel") menuRelatorios(id);
    if (b.dataset.a === "link") mostrarLink(id, own);
    if (b.dataset.a === "venda") painelVenda(id, own);
    if (b.dataset.a === "del") confirmar(`Excluir a excursão <strong>${esc(S.excursoes[id].destino)}</strong> com todos os viajantes, pagamentos, certidões e o mapa de poltronas? O link de inscrição também deixa de funcionar.${viajantesEx(id).some(([, x]) => x.origem === "venda") ? "<br><br>As <strong>compras online</strong> desta excursão também são canceladas no Asaas (parcelas ainda não pagas)." : ""}`, async () => {
      const pedidos = [...new Set(viajantesEx(id).filter(([, x]) => x.origem === "venda" && x.pedido).map(([, x]) => x.pedido))];
      for (const ped of pedidos) {
        try { await encerrarCompraOnline(ped); } catch (e) { return falha(e); } // não apaga a excursão se o Asaas recusar
      }
      // as certidões saem antes: se falhar, a excursão fica e dá para tentar de novo, sem deixar foto esquecida
      try { await apiCertidao({ acao: "excluir-excursao", e: id, own }, await auth.currentUser.getIdToken()); } catch (e) { return falha(e); }
      const upd = { [`excursoes/${own}/${id}`]: null, [`viajantes/${own}/${id}`]: null, [`poltronas/${own}/${id}`]: null, [`inscricoes/${id}`]: null };
      Object.keys(S.excursoes[id].colaboradores || {}).forEach((uid) => { upd[`compartilhadas/${uid}/${id}`] = null; });
      if ((await get(ref(db, `site/excursoes/${id}`)).catch(() => null))?.exists()) upd[`site/excursoes/${id}`] = null;
      await update(ref(db), upd);
      if (S.exSel === id) S.exSel = null;
      toast("Excursão excluída");
    });
  }));
  const linhas = [];
  lista.forEach(([id, e]) => veiculosDe(e).forEach(([, v], i) => linhas.push([
    ...(ehAdmin() ? [nomeAgencia(e._owner)] : []), e.destino, `${fData(e.dataSaida)} ${e.horaSaida || ""}`, `${fData(e.dataRetorno)} ${e.horaRetorno || ""}`,
    `${i + 1}. ${veic(v.tipo).nome}`, brl(v.valorTransporte), brl(custosV(v, e).somaItens), `÷${veic(v.tipo).div}`, brl(precoPoltrona(v, e)), `${ocupantes(id).length}/${capacidadeEx(e)}`])));
  S.exportar = { titulo: "Excursões", sub: `${P.empresa} · ${lista.length} excursão(ões)`,
    sheets: [{ nome: "Excursões", colunas: [...(ehAdmin() ? ["Agência"] : []), "Destino", "Saída", "Retorno", "Veículo", "Transporte", "Ingressos e produtos", "Rateio", "Valor/poltrona", "Ocupação"], linhas }] };
}

function opcoesViagens(sel, agUid) {
  const vs = ordenar(S.viagens, "dataSaida").filter(([, v]) => !agUid || !ehAdmin() || v.agenciaUid === agUid || v.agenciaUid == null);
  return `<option value="">— Não vincular —</option>` + vs.map(([id, v]) =>
    `<option value="${id}" ${id === sel ? "selected" : ""}>${fData(v.dataSaida)} · ${esc(veic(v.tipoVeiculo).nome)} · ${esc(v.destino || "")} · ${esc(v.transportadoraNome || "")} (${brl(v.valorFinal)})</option>`).join("");
}
function opcoesAgenciaDona(sel) {
  const ags = ordenar(S.agencias, "nome");
  return `<option value="${U.uid}" ${sel === U.uid ? "selected" : ""}>${esc(P.empresa)} (administrador)</option>` +
    ags.map(([uid, a]) => `<option value="${uid}" ${uid === sel ? "selected" : ""}>${esc(a.nome)}</option>`).join("");
}

function formExcursao(id = null, viagemId = null) {
  const e = id ? S.excursoes[id] : {};
  const [vk, v0] = id ? (veiculosDe(e)[0] || [null, {}]) : [null, {}];
  const vinc = viagemId || v0.viagemId || "";
  const vgPre = viagemId ? S.viagens[viagemId] : null;
  const ownerPadrao = id ? e._owner : (vgPre?.agenciaUid && S.agencias[vgPre.agenciaUid] ? vgPre.agenciaUid : U.uid);
  const gerenciaColab = !id || souDono(id);
  const colabs = { ...(e.colaboradores || {}) };
  FOLDER_FORM = e.folder?.caminho ? { ...e.folder } : null;
  // ingressos por pessoa (excursões antigas guardavam o valor total no veículo: converte para unitário)
  const capV0 = v0.tipo ? veic(v0.tipo).cap : 0;
  const ingLegado = !e.ingresso && num(v0.valorIngressos) > 0 && capV0 ? arred(num(v0.valorIngressos) / capV0) : 0;
  const ingAtual = e.ingresso ? { ...e.ingresso } : ingLegado ? { valor: ingLegado } : {};
  const prods = R.itensDe({ produtos: e.produtos }).map((x) => ({ id: x.id, nome: x.nome, valor: e.produtos[x.id].valor ?? "", valorInfantil: e.produtos[x.id].valorInfantil ?? "" }));
  const opcs = Object.entries(e.opcionais || {}).sort((a, b) => (a[1].ordem ?? 0) - (b[1].ordem ?? 0))
    .map(([oid, o]) => ({ id: oid, titulo: o.titulo || "", descricao: o.descricao || "", valor: o.valor ?? "" }));
  abrirModal(id ? "Editar excursão" : "Cadastrar excursão", `
    <form id="fEx" class="form-grid">
      ${ehAdmin() ? `<label class="span2">Agência responsável<select name="owner" id="exOwner" ${id ? "disabled" : ""}>${opcoesAgenciaDona(ownerPadrao)}</select></label>` : ""}
      <label class="span2">Destino / nome da excursão<input name="destino" required value="${esc(e.destino)}" placeholder="Ex.: Aldeia das Águas"></label>
      <label>Data de saída<input type="date" name="dataSaida" required value="${esc(e.dataSaida)}"></label>
      <label>Horário de saída<input type="time" name="horaSaida" value="${esc(e.horaSaida)}"></label>
      <label>Data de retorno<input type="date" name="dataRetorno" value="${esc(e.dataRetorno)}"></label>
      <label>Horário de retorno<input type="time" name="horaRetorno" value="${esc(e.horaRetorno)}"></label>
      <label class="span2">Local de saída<input name="localSaida" required value="${esc(e.localSaida)}" placeholder="Ex.: Rodoviária de São João Nepomuceno"></label>
      <div class="span2">
        <div id="exSaidas">${R.saidasDe(e).map(linhaSaida).join("")}</div>
        <button type="button" class="btn btn-light btn-sm" id="btnAddSaida"><i class="fa-solid fa-plus"></i> Adicionar outra saída</button>
      </div>
      <div class="span2 grupo-zap">
        <button type="button" class="btn btn-light btn-sm ${e.grupoWhatsapp ? "hidden" : ""}" id="btnGrupoZap"><i class="fa-brands fa-whatsapp"></i> Adicionar link do grupo do WhatsApp</button>
        <label class="${e.grupoWhatsapp ? "" : "hidden"}" id="grupoZapBox"><span><i class="fa-brands fa-whatsapp"></i> Link do grupo do WhatsApp</span>
          <span class="grupo-zap-linha"><input name="grupoWhatsapp" id="exGrupo" value="${esc(e.grupoWhatsapp || "")}" placeholder="https://chat.whatsapp.com/..." autocomplete="off" inputmode="url">
          <button type="button" class="ic danger" id="btnGrupoRm" title="Remover link"><i class="fa-solid fa-trash"></i></button></span>
          <small class="muted">Depois da compra o cliente vai direto para o grupo: ao baixar o boleto, ou logo depois de pagar o Pix ou o cartão.</small></label>
      </div>
      <div class="section-label span2"><i class="fa-solid fa-bus"></i> ${id ? "Veículo principal" : "Veículo"}</div>
      <label class="span2">Vincular a um veículo agendado pela transportadora (opcional)<select name="viagemId" id="exViagem">${opcoesViagens(vinc, ownerPadrao)}</select></label>
      <label>Tipo de veículo<select name="tipo" id="exTipo" required>${opcoesVeiculo(v0.tipo || "onibus46")}</select></label>
      <label>Valor cobrado pela empresa de transporte (R$)<input type="number" step="0.01" min="0" name="valorTransporte" id="exTransp" required value="${esc(v0.valorTransporte)}"></label>
      <div class="section-label span2"><i class="fa-solid fa-ticket"></i> Ingressos e produtos (valor por pessoa)</div>
      <small class="muted span2">Cada valor unitário é multiplicado pela lotação do veículo e entra no rateio, junto com o transporte. Deixe "até 5 anos" em branco quando a criança pagar o mesmo valor.</small>
      ${ingLegado ? `<div class="alerta span2" style="margin:0"><i class="fa-solid fa-circle-info"></i> Esta excursão tinha o valor total dos ingressos (${brl(v0.valorIngressos)}). Convertemos para ${brl(ingLegado)} por pessoa — confira antes de salvar.</div>` : ""}
      <div class="prod-grid span2">
        <div class="prod-head"><span>Item</span><span>Valor unitário (R$)</span><span>Até 5 anos (R$)</span><span></span></div>
        <div class="prod-row"><strong class="prod-nome"><i class="fa-solid fa-ticket"></i> Ingressos</strong>
          <input type="number" step="0.01" min="0" name="ingValor" id="exIngr" value="${esc(ingAtual.valor ?? "")}" placeholder="Valor unitário" aria-label="Ingresso: valor unitário">
          <input type="number" step="0.01" min="0" name="ingInfantil" value="${esc(ingAtual.valorInfantil ?? "")}" placeholder="Até 5 anos: igual" aria-label="Ingresso: valor até 5 anos"><span></span></div>
        <div id="exProdutos"></div>
      </div>
      <div class="span2 botoes-itens">
        <button type="button" class="btn btn-light btn-sm" id="btnAddProd"><i class="fa-solid fa-plus"></i> Adicionar produto</button>
        <button type="button" class="btn btn-light btn-sm" id="btnAddOpc"><i class="fa-solid fa-square-plus"></i> Adicionar opcional</button>
      </div>
      <div class="span2 opc-secao" id="exOpcSecao">
        <div class="opc-titulo"><i class="fa-solid fa-square-plus"></i> Opcionais <small class="muted">— o viajante escolhe se quer (passeio extra, almoço, camisa…); o valor soma no valor de quem escolher e não entra no rateio</small></div>
        <div id="exOpcionais"></div>
      </div>
      <label>Valor para criança de colo (R$)<input type="number" step="0.01" min="0" name="valorColo" value="${esc(e.valorColo ?? 0)}"></label>
      <small class="muted" style="align-self:end">Criança de colo não ocupa poltrona e paga só este valor.</small>
      <div class="calc-box span2" id="exCalc"></div>
      <label class="check span2"><input type="checkbox" name="valorManual" id="exManual" ${R.valorFinalManual(e) ? "checked" : ""}> Definir o valor final à mão (em vez do valor gerado pelo sistema)</label>
      <div class="span2 form-grid manual-box ${R.valorFinalManual(e) ? "" : "hidden"}" id="exManualBox">
        <label>Valor final por pessoa (R$)<input type="number" step="0.01" min="0.01" name="valorFinal" id="exValorFinal" value="${esc(e.valorFinal ?? "")}" placeholder="Ex.: 299,90"></label>
        <label>Criança até 5 anos com poltrona (R$)<input type="number" step="0.01" min="0" name="valorFinalInfantil" value="${esc(e.valorFinalInfantil ?? "")}" placeholder="Em branco: mesmo valor"></label>
        <small class="muted span2">É este valor que vale na compra online, na reserva, no link de inscrição e no cadastro de viajantes. O leito, os opcionais e o valor de colo continuam sendo somados/cobrados à parte. Desmarque para voltar ao valor do sistema.</small>
      </div>
      <div class="section-label span2"><i class="fa-solid fa-cart-shopping"></i> Venda online (Asaas)</div>
      <label class="check span2"><input type="checkbox" name="vendaAtiva" id="exVendaAtiva" ${e.venda?.ativa || !id ? "checked" : ""}> Vender pela internet com cartão em até 6x, Pix e boleto parcelado</label>
      <label>Início do parcelamento (1º vencimento do boleto)<input type="date" name="primeiraParcela" id="exPrimeira" value="${esc(e.venda?.primeiraParcela || "")}"></label>
      <label>Parcelar em até<select name="maxParcelas">${[1, 2, 3, 4, 5, 6].map((n) => `<option value="${n}" ${n === (parseInt(e.venda?.maxParcelas, 10) || 6) ? "selected" : ""}>${n === 1 ? "1x (à vista)" : n + "x"}</option>`).join("")}</select></label>
      <div class="section-label span2"><i class="fa-regular fa-image"></i> Folder da excursão</div>
      <div class="span2 folder-box" id="exFolderBox"></div>
      <label class="check span2"><input type="checkbox" name="publicarSite" id="exPublicar" ${e.publicarSite ? "checked" : ""}> Mostrar no catálogo do site (excursoes.html) com o folder e o link de compra</label>
      <small class="muted span2">Cartão: até o número escolhido, cobrado na compra. Boleto: uma parcela por mês a partir da data acima, sempre vencendo antes da saída. Pix: sempre à vista. Cupons e o link de venda ficam em <i class="fa-solid fa-cart-shopping"></i> Venda online.</small>
      <div class="section-label span2"><i class="fa-solid fa-user-group"></i> Colaboradores</div>
      <div class="span2">
        ${gerenciaColab ? `<div class="colab-add">
          <span class="input-prefix"><b>@</b><input id="colabInsta" placeholder="instagram do colaborador" autocapitalize="none" autocomplete="off"></span>
          <button type="button" class="btn btn-light btn-sm" id="btnAddColab"><i class="fa-solid fa-user-plus"></i> Adicionar</button>
        </div>
        <small class="muted">Colaboradores enxergam e editam esta excursão: viajantes, poltronas e financeiro.</small>` : `<small class="muted">Somente a agência responsável altera os colaboradores.</small>`}
        <div class="chips" id="colabChips"></div>
      </div>
    </form>`, [
    { html: "Cancelar", acao: fecharModal },
    { html: `<i class="fa-solid fa-floppy-disk"></i> Salvar`, classe: "btn-primary", acao: () => salvarExcursao(id, vk, colabs, e.colaboradores || {}) }
  ], true);
  const f = $("#fEx");
  const lerProdutos = () => {
    $$("#exProdutos .prod-row").forEach((row) => {
      const p = prods.find((x) => x.id === row.dataset.id);
      if (p) { p.nome = $("[data-f=nome]", row).value.trim(); p.valor = $("[data-f=valor]", row).value; p.valorInfantil = $("[data-f=inf]", row).value; }
    });
  };
  const exTemp = () => {
    const d = lerForm(f);
    lerProdutos();
    return {
      d, ex: { valorColo: num(d.valorColo),
        valorFinal: d.valorManual && d.valorFinal !== "" && num(d.valorFinal) > 0 ? num(d.valorFinal) : null,
        valorFinalInfantil: d.valorManual && d.valorFinal !== "" && d.valorFinalInfantil !== "" ? num(d.valorFinalInfantil) : null,
        ingresso: { valor: d.ingValor === "" ? null : num(d.ingValor), valorInfantil: d.ingInfantil === "" ? null : num(d.ingInfantil) },
        produtos: Object.fromEntries(prods.map((p, i) => [p.id, { nome: p.nome || "Produto", valor: num(p.valor), valorInfantil: p.valorInfantil === "" ? null : num(p.valorInfantil), ordem: i }])) }
    };
  };
  const calc = () => {
    const { d, ex } = exTemp();
    const c = R.custosVeiculo(ex, { tipo: d.tipo, valorTransporte: num(d.valorTransporte) });
    const linhasItens = c.itens.filter((i) => i.valor || i.valorInfantil).map((i) =>
      linha(`${esc(i.nome)} <small class="muted">${brl(i.valor)} × ${c.cap}</small>`, brl(i.total))).join("");
    $("#exCalc").innerHTML = `${linha("Transporte", brl(c.transporte))}${linhasItens}
      ${linha("<strong>Custo total do veículo</strong>", brl(c.custoTotal))}${linha(`Rateio (${esc(c.nome)})`, `÷ ${c.div}`)}
      ${c.manual ? linha("Valor gerado pelo sistema", `<s class="muted">${brl(c.calculado)}</s>`) : ""}
      <div class="calc-total"><span>${c.manual ? "Valor final (definido à mão)" : "Valor por poltrona"}</span><strong>${brl(c.porPoltrona)}</strong></div>
      ${c.porPoltronaInfantil !== c.porPoltrona ? linha("Criança até 5 anos (com poltrona)", brl(c.porPoltronaInfantil)) : ""}
      ${linha("Criança de colo", brl(ex.valorColo))}`;
  };
  const renderProdutos = () => {
    $("#exProdutos").innerHTML = prods.map((p) => `<div class="prod-row" data-id="${esc(p.id)}">
      <input data-f="nome" value="${esc(p.nome)}" placeholder="Nome do produto (ex.: almoço)" maxlength="60" aria-label="Nome do produto">
      <input data-f="valor" type="number" step="0.01" min="0" value="${esc(p.valor)}" placeholder="Valor unitário" aria-label="Valor unitário">
      <input data-f="inf" type="number" step="0.01" min="0" value="${esc(p.valorInfantil)}" placeholder="Até 5 anos: igual" aria-label="Valor até 5 anos">
      <button type="button" class="ic danger" data-rmp="${esc(p.id)}" title="Remover produto"><i class="fa-solid fa-trash"></i></button></div>`).join("");
    $$("[data-rmp]", $("#exProdutos")).forEach((b) => b.addEventListener("click", () => {
      lerProdutos();
      prods.splice(prods.findIndex((x) => x.id === b.dataset.rmp), 1);
      renderProdutos(); calc();
    }));
  };
  $("#btnAddProd").addEventListener("click", () => {
    lerProdutos();
    prods.push({ id: "p" + Date.now().toString(36), nome: "", valor: "", valorInfantil: "" });
    renderProdutos(); calc();
    $("#exProdutos .prod-row:last-child [data-f=nome]").focus();
  });
  const lerOpcionais = () => {
    $$("#exOpcionais .opc-row").forEach((row) => {
      const o = opcs.find((x) => x.id === row.dataset.id);
      if (o) { o.titulo = $("[data-f=titulo]", row).value.trim(); o.descricao = $("[data-f=descricao]", row).value.trim(); o.valor = $("[data-f=valor]", row).value; }
    });
  };
  const renderOpcionais = () => {
    $("#exOpcSecao").classList.toggle("hidden", !opcs.length);
    $("#exOpcionais").innerHTML = opcs.length ? opcs.map((o, i) => `<div class="opc-row" data-id="${esc(o.id)}">
      <span class="opc-num">${i + 1}</span>
      <input data-f="titulo" value="${esc(o.titulo)}" placeholder="Título (ex.: Passeio de barco)" maxlength="80" aria-label="Título do opcional">
      <span class="input-prefix opc-valor"><b>R$</b><input data-f="valor" type="number" step="0.01" min="0" value="${esc(o.valor)}" placeholder="0,00" aria-label="Valor do opcional"></span>
      <button type="button" class="ic danger" data-rmo="${esc(o.id)}" title="Remover opcional"><i class="fa-solid fa-trash"></i></button>
      <textarea data-f="descricao" rows="2" maxlength="400" placeholder="Descrição: o que inclui, horário, observações…" aria-label="Descrição do opcional">${esc(o.descricao)}</textarea>
    </div>`).join("") : `<small class="muted">Nenhum opcional cadastrado.</small>`;
    $$("[data-rmo]", $("#exOpcionais")).forEach((b) => b.addEventListener("click", () => {
      lerOpcionais();
      opcs.splice(opcs.findIndex((x) => x.id === b.dataset.rmo), 1);
      renderOpcionais();
    }));
  };
  $("#btnAddOpc").addEventListener("click", () => {
    lerOpcionais();
    opcs.push({ id: "o" + Date.now().toString(36), titulo: "", descricao: "", valor: "" });
    renderOpcionais();
    $("#exOpcionais .opc-row:last-child [data-f=titulo]").focus();
  });
  FORM_EX_TEMP = () => {
    const t = exTemp();
    lerOpcionais();
    const opcionais = Object.fromEntries(opcs.filter((o) => o.titulo).map((o, i) => [o.id, { titulo: o.titulo.slice(0, 80), descricao: o.descricao.slice(0, 400) || null, valor: num(o.valor), ordem: i }]));
    return { ...t.ex, opcionais, opcionaisVazios: opcs.some((o) => !o.titulo && (o.descricao || o.valor !== "")) };
  };
  const chips = () => {
    $("#colabChips").innerHTML = Object.entries(colabs).map(([uid, c]) => `<span class="chip"><strong>@${esc(c.instagram)}</strong><small>${esc(c.nome)} · ${esc(c.empresa || "")}</small>
      ${gerenciaColab ? `<button type="button" data-rm="${uid}" title="Remover">×</button>` : ""}</span>`).join("") || `<small class="muted">Nenhum colaborador.</small>`;
    $$("[data-rm]", $("#colabChips")).forEach((b) => b.addEventListener("click", () => { delete colabs[b.dataset.rm]; chips(); }));
  };
  const addColab = async () => {
    const h = normInsta($("#colabInsta").value);
    if (!instaValido(h)) return toast("Digite um @ do Instagram válido.", "erro");
    try {
      const snap = await get(ref(db, `instagram/${h}`));
      if (!snap.exists()) return toast(`Nenhum usuário do sistema com @${h}.`, "erro");
      const c = snap.val();
      const own = id ? dono(id) : (ehAdmin() ? ($("#exOwner")?.value || U.uid) : U.uid);
      if (c.uid === own || c.uid === U.uid) return toast("Este usuário já é o responsável pela excursão.", "erro");
      colabs[c.uid] = { nome: c.nome || "", empresa: c.empresa || "", instagram: h };
      $("#colabInsta").value = "";
      chips();
    } catch (err) { falha(err); }
  };
  const aplicarViagem = () => {
    const vg = S.viagens[$("#exViagem").value];
    if (!vg) return;
    $("#exTipo").value = vg.tipoVeiculo;
    $("#exTransp").value = vg.valorFinal;
    ["dataSaida", "horaSaida", "dataRetorno", "horaRetorno", "destino"].forEach((c) => { const el = f.elements[c]; if (el && !el.value && vg[c]) el.value = vg[c]; });
    calc();
  };
  f.addEventListener("input", calc);
  $("#exManual").addEventListener("change", () => {
    $("#exManualBox").classList.toggle("hidden", !$("#exManual").checked);
    if ($("#exManual").checked) { if (!$("#exValorFinal").value) $("#exValorFinal").value = arred(R.custosVeiculo(exTemp().ex, { tipo: f.elements.tipo.value, valorTransporte: num(f.elements.valorTransporte.value) }).calculado); $("#exValorFinal").focus(); }
    calc();
  });
  $("#exViagem").addEventListener("change", aplicarViagem);
  if ($("#exOwner") && !id) $("#exOwner").addEventListener("change", () => { $("#exViagem").innerHTML = opcoesViagens("", $("#exOwner").value); });
  if ($("#btnAddColab")) {
    $("#btnAddColab").addEventListener("click", addColab);
    $("#colabInsta").addEventListener("keydown", (ev) => { if (ev.key === "Enter") { ev.preventDefault(); addColab(); } });
  }
  if (viagemId) aplicarViagem();
  renderProdutos(); renderOpcionais(); calc(); chips();
  $("#btnAddSaida").addEventListener("click", () => {
    const box = $("#exSaidas");
    if (box.children.length >= R.MAX_SAIDAS) return toast(`No máximo ${R.MAX_SAIDAS} saídas extras.`, "erro");
    box.insertAdjacentHTML("beforeend", linhaSaida());
    box.lastElementChild.querySelector("[data-s=local]").focus();
  });
  $("#exSaidas").addEventListener("click", (ev) => ev.target.closest("[data-rm-saida]")?.closest(".saida-row").remove());
  $("#btnGrupoZap").addEventListener("click", () => { $("#btnGrupoZap").classList.add("hidden"); $("#grupoZapBox").classList.remove("hidden"); $("#exGrupo").focus(); });
  $("#btnGrupoRm").addEventListener("click", () => { $("#exGrupo").value = ""; $("#grupoZapBox").classList.add("hidden"); $("#btnGrupoZap").classList.remove("hidden"); });
  caixaFolder($("#exFolderBox"), () => FOLDER_FORM, (f) => { FOLDER_FORM = f; if (f && !$("#exPublicar").checked) $("#exPublicar").checked = true; }, () => f.elements.destino.value);
  f.addEventListener("submit", (ev) => { ev.preventDefault(); salvarExcursao(id, vk, colabs, e.colaboradores || {}); });
}

async function salvarExcursao(id, vk, colabs = {}, colabsAntes = {}) {
  const f = $("#fEx");
  if (!f.reportValidity()) return;
  const d = lerForm(f);
  if (d.dataRetorno && d.dataRetorno < d.dataSaida) return toast("O retorno não pode ser antes da saída.", "erro");
  if (d.vendaAtiva && !d.primeiraParcela) return toast("Escolha a data de início do parcelamento da venda online.", "erro");
  if (d.vendaAtiva && d.primeiraParcela >= d.dataSaida) return toast("O início do parcelamento precisa ser antes da data de saída.", "erro");
  if (d.publicarSite && !FOLDER_FORM) return toast("Adicione o folder para mostrar a excursão no catálogo do site.", "erro");
  const saidas = $$("#exSaidas .saida-row").map((row) => ({ local: row.querySelector("[data-s=local]").value.trim(), hora: row.querySelector("[data-s=hora]").value }));
  if (saidas.some((s) => s.hora && !s.local)) return toast("Informe o local de cada saída (ou remova a linha).", "erro");
  const precos = FORM_EX_TEMP ? FORM_EX_TEMP() : {};
  if ($$("#exProdutos [data-f=nome]").some((el) => !el.value.trim())) return toast("Dê um nome para cada produto (ou remova a linha vazia).", "erro");
  if (precos.opcionaisVazios) return toast("Dê um título para cada opcional (ou remova a linha).", "erro");
  if (d.valorManual && !(num(d.valorFinal) > 0)) return toast("Digite o valor final por pessoa (ou desmarque \"Definir o valor final à mão\").", "erro");
  const grupoWhatsapp = R.linkGrupoWhatsapp(d.grupoWhatsapp);
  if (d.grupoWhatsapp && !grupoWhatsapp) return toast("Link do grupo inválido. Use o link de convite do grupo (https://chat.whatsapp.com/...).", "erro");
  const capNovo = veic(d.tipo).cap;
  const veiculo = { tipo: d.tipo, valorTransporte: num(d.valorTransporte), valorIngressos: arred(num(precos.ingresso?.valor) * capNovo), viagemId: d.viagemId || null };
  const ing = precos.ingresso && (precos.ingresso.valor !== null || precos.ingresso.valorInfantil !== null) ? precos.ingresso : null;
  const info = { grupoWhatsapp: grupoWhatsapp || null, ingresso: ing, produtos: Object.keys(precos.produtos || {}).length ? precos.produtos : null,
    opcionais: Object.keys(precos.opcionais || {}).length ? precos.opcionais : null,
    valorFinal: precos.valorFinal ?? null, valorFinalInfantil: precos.valorFinalInfantil ?? null, destino: d.destino, dataSaida: d.dataSaida, horaSaida: d.horaSaida, dataRetorno: d.dataRetorno || d.dataSaida, horaRetorno: d.horaRetorno, localSaida: d.localSaida, saidas: R.saidasDe({ saidas }).length ? R.saidasDe({ saidas }) : null, valorColo: num(d.valorColo),
    folder: FOLDER_FORM || null, publicarSite: !!d.publicarSite, venda: { ativa: !!d.vendaAtiva, primeiraParcela: d.primeiraParcela || null, maxParcelas: Math.min(6, Math.max(1, parseInt(d.maxParcelas, 10) || 1)) } };
  const podeColab = !id || souDono(id);
  try {
    let exId, own;
    if (id) {
      exId = id; own = dono(id);
      const k = vk || "v" + Date.now();
      const upd = { ...info, atualizadoEm: Date.now(), [`veiculos/${k}`]: { ...veiculo, ordem: S.excursoes[id].veiculos?.[k]?.ordem ?? 0 } };
      await update(ref(db, `excursoes/${own}/${id}`), upd);
      if (podeColab) await set(ref(db, `excursoes/${own}/${id}/colaboradores`), Object.keys(colabs).length ? colabs : null);
      toast("Excursão atualizada");
    } else {
      own = ehAdmin() ? (d.owner || U.uid) : U.uid;
      const novo = push(ref(db, `excursoes/${own}`));
      exId = novo.key;
      await set(novo, { ...info, criadoEm: Date.now(), linkAtivo: true, colaboradores: Object.keys(colabs).length ? colabs : null, veiculos: { ["v" + Date.now()]: { ...veiculo, ordem: 0 } } });
      S.exSel = exId;
      if (ehAdmin()) registrarLog("admin", `Criou excursão ${info.destino} para ${nomeAgencia(own)}`);
    }
    // índice de compartilhamento + avisos
    if (podeColab) {
      const upd = {};
      Object.keys(colabs).forEach((uid) => { if (!colabsAntes[uid]) upd[`compartilhadas/${uid}/${exId}`] = own; });
      Object.keys(colabsAntes).forEach((uid) => { if (!colabs[uid]) upd[`compartilhadas/${uid}/${exId}`] = null; });
      if (Object.keys(upd).length) await update(ref(db), upd);
      const novos = Object.keys(colabs).filter((uid) => !colabsAntes[uid]);
      notificar(novos, { tipo: "colaboracao", titulo: "Você foi adicionado como colaborador", texto: `${P.empresa} compartilhou a excursão ${info.destino} (${fData(info.dataSaida)}) com você.`, link: `#/viajantes/${exId}`, exId });
    }
    const pub = await publicarInscricao(exId, own);
    await sincronizarSite(exId, own, { descricao: S.excursoes[exId]?.descricao, ...info, colaboradores: colabs }).catch((err) => { console.warn("site", err); toast("Excursão salva, mas não foi possível atualizar o catálogo do site.", "erro"); });
    fecharModal();
    if (!id) { if (info.venda.ativa) painelVenda(exId, own, true, { ...info, _owner: own, veiculos: { v0: { ...veiculo, ordem: 0 } } }); else mostrarLink(exId, own, true, pub); }
  } catch (e) { falha(e); }
}

/* ---------- link público de inscrição ---------- */
const urlPoltrona = (exId, vk = "") => `${location.origin}${location.pathname.replace(/[^/]*$/, "")}poltrona.html?e=${encodeURIComponent(exId)}${vk ? `&v=${encodeURIComponent(vk)}` : ""}`;
const urlReserva = (exId) => `${location.origin}${location.pathname.replace(/[^/]*$/, "")}reservar.html?e=${encodeURIComponent(exId)}`;
const urlInscricao = (exId) => `${location.origin}${location.pathname.replace(/[^/]*$/, "")}inscricao.html?e=${encodeURIComponent(exId)}`;

async function publicarInscricao(exId, own = dono(exId)) {
  const snap = await get(ref(db, `excursoes/${own}/${exId}`));
  if (!snap.exists()) return;
  const e = snap.val();
  const v0 = veiculosDe(e)[0]?.[1];
  if (!v0) return;
  const notificar_ = { [own]: true };
  Object.keys(e.colaboradores || {}).forEach((uid) => { notificar_[uid] = true; });
  const pub = {
    owner: own, agencia: nomeAgencia(own), destino: e.destino, dataSaida: e.dataSaida, horaSaida: e.horaSaida || "",
    dataRetorno: e.dataRetorno || e.dataSaida, horaRetorno: e.horaRetorno || "", localSaida: e.localSaida || "", saidas: R.saidasDe(e),
    valor: arred(precoPoltrona(v0, e)), valorInfantil: arred(precoInfantil(v0, e)), valorColo: num(e.valorColo), ativa: e.linkAtivo !== false,
    notificar: notificar_, atualizadoEm: Date.now()
  };
  await set(ref(db, `inscricoes/${exId}`), pub);
  return pub;
}

/* Outras saídas da excursão: uma linha por saída no formulário, nos detalhes e nas mensagens */
const linhaSaida = (s = {}) => `<div class="saida-row" style="display:grid;grid-template-columns:1fr 130px auto;gap:8px;align-items:end;margin-bottom:8px">
    <label>Outra saída<input data-s="local" maxlength="120" value="${esc(s.local || "")}" placeholder="Ex.: Praça de Descoberto"></label>
    <label>Horário<input type="time" data-s="hora" value="${esc(s.hora || "")}"></label>
    <button type="button" class="ic danger" data-rm-saida title="Remover saída"><i class="fa-solid fa-trash"></i></button></div>`;
const linhasSaidas = (e) => R.saidasDe(e).map((s) => linha("Outra saída", esc(R.textoSaida(s)))).join("");
const saidasZap = (e) => R.saidasDe(e).map((s) => `\n📍 Outra saída: ${R.textoSaida(s)}`).join("");

function mostrarLink(exId, own = dono(exId), recemCriada = false, pub = null) {
  const doEstado = S.excursoes[exId];
  const e = doEstado || pub || {};
  const url = urlInscricao(exId);
  const v0 = veiculosDe(doEstado)[0]?.[1];
  const valor = v0 ? precoPoltrona(v0, doEstado) : num(pub?.valor);
  const ativo = doEstado ? doEstado.linkAtivo !== false : pub?.ativa !== false;
  const texto = `Inscrição para a excursão *${e.destino || ""}*\n📅 Saída: ${fData(e.dataSaida)}${e.horaSaida ? " às " + e.horaSaida : ""}\n📍 Local: ${e.localSaida || "a combinar"}${saidasZap(e)}\n💰 Valor: ${brl(valor)}\n\nFaça seu cadastro: ${url}`;
  abrirModal(recemCriada ? "Excursão cadastrada! Links para os viajantes" : "Links de inscrição e reserva", `
    ${recemCriada ? `<p class="muted" style="margin-bottom:10px">O link abaixo foi gerado automaticamente. Envie para os viajantes se cadastrarem sozinhos.</p>` : ""}
    <div class="dl">
      ${linha("Excursão", esc(e.destino || ""))}
      ${linha("Saída", `${fData(e.dataSaida)}${e.horaSaida ? " às " + esc(e.horaSaida) : ""}`)}
      ${linha("Local de saída", esc(e.localSaida || "—"))}
      ${linhasSaidas(e)}
      ${linha("Valor final por pessoa", `<span class="money">${brl(valor)}</span>`)}
      ${num(e.valorColo) ? linha("Criança de colo", brl(e.valorColo)) : ""}
      ${linha("Situação", ativo ? `<span class="pill pill-green">Recebendo inscrições</span>` : `<span class="pill pill-red">Inscrições encerradas</span>`)}
    </div>
    <div class="link-box"><input id="linkUrl" readonly value="${esc(url)}"><button class="btn btn-primary btn-sm" id="btnCopiar"><i class="fa-solid fa-copy"></i> Copiar</button></div>
    <div class="link-acoes">
      <a class="btn btn-wpp btn-sm" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(texto)}"><i class="fa-brands fa-whatsapp"></i> Enviar no WhatsApp</a>
      <a class="btn btn-light btn-sm" target="_blank" rel="noopener" href="${esc(url)}"><i class="fa-solid fa-arrow-up-right-from-square"></i> Abrir formulário</a>
    </div>
    <h4 class="sub"><i class="fa-solid fa-couch"></i> Reserva com escolha de poltrona (sem pagamento)</h4>
    <p class="muted" style="font-size:.85rem;margin-bottom:6px">O cliente preenche os dados, escolhe a poltrona no mapa e a reserva já entra em Viajantes e Poltronas. O pagamento fica "a combinar".</p>
    <div class="link-box"><input id="reservaUrl" readonly value="${esc(urlReserva(exId))}"><button class="btn btn-primary btn-sm" id="btnCopiarReserva"><i class="fa-solid fa-copy"></i> Copiar</button></div>
    <div class="link-acoes">
      <a class="btn btn-wpp btn-sm" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(`Reserve sua poltrona na excursão *${e.destino || ""}*\n📅 Saída: ${fData(e.dataSaida)}${e.horaSaida ? " às " + e.horaSaida : ""}\n📍 Local: ${e.localSaida || "a combinar"}${saidasZap(e)}\n💰 Valor: ${brl(valor)}\n\nEscolha seu lugar no ônibus: ${urlReserva(exId)}`)}"><i class="fa-brands fa-whatsapp"></i> Enviar no WhatsApp</a>
      <a class="btn btn-light btn-sm" target="_blank" rel="noopener" href="${esc(urlReserva(exId))}"><i class="fa-solid fa-arrow-up-right-from-square"></i> Abrir reserva</a>
    </div>
    <h4 class="sub"><i class="fa-solid fa-chair"></i> Escolha rápida de poltrona (só nome e RG)</h4>
    <p class="muted" style="font-size:.85rem;margin-bottom:6px">Sem pagamento e sem login: a pessoa informa nome completo e RG (ou marca certidão de nascimento, enviada pelo WhatsApp (32) 9 9977-5281) e escolhe a poltrona. Fica salvo em Viajantes e Poltronas.</p>
    <div class="link-box"><input id="linkPolt" readonly value="${esc(urlPoltrona(exId))}"><button class="btn btn-primary btn-sm" id="btnCopiarPolt"><i class="fa-solid fa-copy"></i> Copiar</button></div>
    <div class="link-acoes">
      <a class="btn btn-wpp btn-sm" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(`Escolha sua poltrona para a excursão *${e.destino || ""}* (${fData(e.dataSaida)}):\n${urlPoltrona(exId)}`)}"><i class="fa-brands fa-whatsapp"></i> Enviar no WhatsApp</a>
      <a class="btn btn-light btn-sm" target="_blank" rel="noopener" href="${esc(urlPoltrona(exId))}"><i class="fa-solid fa-arrow-up-right-from-square"></i> Abrir página</a>
    </div>`, [
    { html: ativo ? `<i class="fa-solid fa-lock"></i> Encerrar inscrições` : `<i class="fa-solid fa-lock-open"></i> Reabrir inscrições`, acao: async () => {
      try { await update(ref(db, `excursoes/${own}/${exId}`), { linkAtivo: !ativo }); await publicarInscricao(exId, own); toast(ativo ? "Inscrições encerradas" : "Inscrições reabertas"); fecharModal(); } catch (err) { falha(err); }
    } },
    { html: "Fechar", classe: "btn-primary", acao: fecharModal }
  ]);
  $("#btnCopiarPolt").onclick = async () => {
    try { await navigator.clipboard.writeText(urlPoltrona(exId)); } catch { $("#linkPolt").select(); document.execCommand("copy"); }
    toast("Link da escolha de poltrona copiado");
  };
  $("#btnCopiarReserva").onclick = async () => {
    try { await navigator.clipboard.writeText(urlReserva(exId)); } catch { $("#reservaUrl").select(); document.execCommand("copy"); }
    toast("Link de reserva copiado");
  };
  $("#btnCopiar").onclick = async () => {
    try { await navigator.clipboard.writeText(url); } catch { $("#linkUrl").select(); document.execCommand("copy"); }
    toast("Link copiado");
  };
}

/* =========================================================
   VENDA ONLINE (Asaas): link de venda, cupons e pedidos
========================================================= */
const STATUS_PEDIDO = {
  aguardando: { nome: "Aguardando pagamento", cls: "pendente" }, parcial: { nome: "Pagando (parcial)", cls: "parcial" },
  pago: { nome: "Pago", cls: "pago" }, expirado: { nome: "Expirado", cls: "isento" }, cancelado: { nome: "Cancelado", cls: "isento" }
};
const urlVenda = (exId, vk = "") => `${location.origin}${location.pathname.replace(/[^/]*$/, "")}comprar.html?e=${encodeURIComponent(exId)}${vk ? `&v=${encodeURIComponent(vk)}` : ""}`;
const normCupom = (v) => String(v || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 30);
const brlC = (c) => brl((c || 0) / 100);

async function painelVenda(exId, own = dono(exId), recemCriada = false, exDados = null) {
  const e = S.excursoes[exId] || exDados;
  if (!e) return;
  const v = e.venda || {}, ativa = v.ativa === true, url = urlVenda(exId);
  const v0 = veiculosDe(e)[0]?.[1];
  const valor = v0 ? arred(precoPoltrona(v0, e)) : 0;
  const max = parseInt(v.maxParcelas, 10) || 1;
  let usos = {}, pedidos = {};
  try {
    [usos, pedidos] = await Promise.all([
      get(ref(db, `vendasUso/${exId}`)).then((x) => x.val() || {}).catch(() => ({})),
      get(ref(db, `pedidos/${own}/${exId}`)).then((x) => x.val() || {})
    ]);
  } catch (err) { console.warn("pedidos", err); }
  const cupons = Object.entries(e.cupons || {}).sort((a, b) => a[0].localeCompare(b[0]));
  const lista = Object.entries(pedidos).sort((a, b) => (b[1].criadoEm || 0) - (a[1].criadoEm || 0));
  const vendidos = lista.filter(([, p]) => ["aguardando", "parcial", "pago"].includes(p.status));
  const recebido = vendidos.reduce((t, [, p]) => t + (p.recebidoCent || 0), 0);
  const formas = `💳 Cartão${max > 1 ? ` em até ${max}x` : ""} · Pix à vista · Boleto${max > 1 ? ` em até ${max}x` : ""}`;
  const texto = `🚌 *${e.destino}*\n📅 Saída: ${fData(e.dataSaida)}${e.horaSaida ? " às " + e.horaSaida : ""}\n📍 ${e.localSaida || "Local a combinar"}${saidasZap(e)}\n💰 ${brl(valor)} por pessoa\n${formas}\n\nEscolha sua poltrona e garanta seu lugar: ${url}`;

  abrirModal(recemCriada ? "Excursão cadastrada! Link de venda" : `Venda online — ${e.destino}`, `
    ${recemCriada ? `<p class="muted" style="margin-bottom:10px">O link de venda foi gerado. Quem abrir preenche os dados, escolhe a poltrona e paga pelo Asaas.</p>` : ""}
    <div class="dl">
      ${linha("Situação", ativa ? `<span class="pill pill-green">Vendendo</span>` : `<span class="pill pill-red">Vendas encerradas</span>`)}
      ${linha("Valor por pessoa", `<span class="money">${brl(valor)}</span>${num(e.valorColo) ? ` · colo ${brl(e.valorColo)}` : ""}`)}
      ${linha("Parcelamento", `Cartão e boleto em até <strong>${max}x</strong>${v.primeiraParcela ? ` · 1º boleto em ${fData(v.primeiraParcela)}` : ""}`)}
      ${linha("Vendido online", `${vendidos.length} pedido(s) · ${vendidos.reduce((t, [, p]) => t + Object.keys(p.viajantes || {}).length, 0)} viajante(s) · recebido ${brlC(recebido)}`)}
    </div>
    <div class="link-box"><input id="vendaUrl" readonly value="${esc(url)}"><button class="btn btn-primary btn-sm" id="btnCopiarVenda"><i class="fa-solid fa-copy"></i> Copiar</button></div>
    <div class="link-acoes">
      <a class="btn btn-wpp btn-sm" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(texto)}"><i class="fa-brands fa-whatsapp"></i> Divulgar no WhatsApp</a>
      <a class="btn btn-light btn-sm" target="_blank" rel="noopener" href="${esc(url)}"><i class="fa-solid fa-arrow-up-right-from-square"></i> Abrir página de venda</a>
    </div>

    <h4 class="sub"><i class="fa-regular fa-image"></i> Folder e catálogo do site</h4>
    <div class="folder-box" id="pvFolder"></div>
    <label class="check" style="margin-top:8px"><input type="checkbox" id="pvPublicar" ${e.publicarSite ? "checked" : ""}> Mostrar também no catálogo do site (excursoes.html), com o folder e o botão de compra</label>

    <h4 class="sub"><i class="fa-solid fa-tags"></i> Promoções e cupons</h4>
    ${cupons.length ? `<div class="table-wrap"><table class="grid mini"><thead><tr><th>Cupom</th><th>Valor c/ cupom</th><th>Pessoas por compra</th><th>Usado</th><th>Validade</th><th></th></tr></thead><tbody>
      ${cupons.map(([cod, c]) => `<tr class="${c.ativo === false ? "inativo" : ""}">
        <td><strong>${esc(cod)}</strong>${c.ativo === false ? ` <span class="pill pill-red">pausado</span>` : ""}</td>
        <td class="money">${brl(c.valor)}</td>
        <td>até ${esc(c.porCompra)} <small class="muted">(da ${num(c.porCompra) + 1}ª em diante, valor cheio)</small></td>
        <td>${num(usos[cod])}${num(c.limite) ? ` / ${esc(c.limite)}` : ""}</td>
        <td>${c.validade ? fData(c.validade) : "—"}</td>
        <td class="acoes"><button class="ic" data-cup-ed="${esc(cod)}" title="Editar"><i class="fa-solid fa-pen"></i></button>
          <button class="ic danger" data-cup-del="${esc(cod)}" title="Excluir"><i class="fa-solid fa-trash"></i></button></td></tr>`).join("")}
      </tbody></table></div>` : `<p class="vazio">Nenhum cupom. Crie um para dar um valor promocional por pessoa.</p>`}
    <button class="btn btn-light btn-sm" id="btnNovoCupom" style="margin-top:8px"><i class="fa-solid fa-plus"></i> Novo cupom</button>

    <h4 class="sub"><i class="fa-solid fa-receipt"></i> Pedidos online</h4>
    ${lista.length ? `<div class="pedidos">${lista.map(([pid, p]) => {
      const st = STATUS_PEDIDO[p.status] || { nome: p.status, cls: "" };
      const tel = soDig(p.titular?.whatsapp);
      const cobrar = `Olá, ${(p.titular?.nome || "").split(" ")[0]}! Segue o link para concluir o pagamento da excursão ${e.destino}: ${p.asaas?.invoiceUrl || ""}`;
      return `<div class="pedido">
        <div class="pedido-top"><strong>#${esc(pid.slice(-6).toUpperCase())} · ${esc(p.titular?.nome || "")}</strong><span class="pill st-${st.cls}">${esc(st.nome)}</span></div>
        <small class="muted">${fDataHora(p.criadoEm)} · ${Object.keys(p.viajantes || {}).length} viajante(s) · ${esc(p.formaTxt || "")}${p.cupom ? ` · cupom ${esc(p.cupom)}` : ""}</small>
        <div class="pedido-top"><span>Total <strong class="money">${brlC(p.totalCent)}</strong> · recebido ${brlC(p.recebidoCent)}</span>
          <span class="acoes">
            ${p.asaas?.invoiceUrl ? `<a class="ic" style="display:inline-grid;place-items:center" target="_blank" rel="noopener" href="${esc(p.asaas.invoiceUrl)}" title="Abrir cobrança no Asaas"><i class="fa-solid fa-file-invoice-dollar"></i></a>` : ""}
            ${tel.length >= 10 && p.asaas?.invoiceUrl && ["aguardando", "parcial"].includes(p.status) ? `<a class="ic" style="display:inline-grid;place-items:center;color:#1d9a55" target="_blank" rel="noopener" href="https://wa.me/55${tel}?text=${encodeURIComponent(cobrar)}" title="Enviar link de pagamento no WhatsApp"><i class="fa-brands fa-whatsapp"></i></a>` : ""}
            ${p.status === "aguardando" ? `<button class="ic danger" data-ped-cancel="${esc(pid)}" title="Cancelar pedido e liberar poltronas"><i class="fa-solid fa-ban"></i></button>` : ""}
          </span></div>
        ${p.motivo ? `<small class="muted">${esc(p.motivo)}</small>` : ""}
        ${p.asaas?.customer ? `<div class="pedido-top"><small class="${p.asaas.whatsapp?.ok === false ? "txt-erro" : "muted"}"><i class="fa-brands fa-whatsapp"></i> ${p.asaas.whatsapp?.ok === false ? `WhatsApp no Asaas falhou: ${esc(p.asaas.whatsapp.erro || "")}` : p.asaas.whatsapp?.ok ? "WhatsApp ligado no Asaas" : "WhatsApp no Asaas não verificado"}</small>
          <button type="button" class="btn btn-light btn-sm" data-ped-wpp="${esc(pid)}"><i class="fa-solid fa-stethoscope"></i> Verificar WhatsApp</button></div>` : ""}
      </div>`;
    }).join("")}</div>` : `<p class="vazio">Nenhuma compra pelo link ainda.</p>`}`, [
    { html: ativa ? `<i class="fa-solid fa-lock"></i> Encerrar vendas` : `<i class="fa-solid fa-lock-open"></i> Abrir vendas`, acao: async () => {
      if (!ativa && (!v.primeiraParcela || !v.maxParcelas)) { toast("Defina o início e o número de parcelas da venda online.", "erro"); return formExcursao(exId); }
      try {
        await update(ref(db, `excursoes/${own}/${exId}/venda`), { ativa: !ativa }); await publicarInscricao(exId, own);
        await sincronizarSite(exId, own, { ...e, venda: { ...v, ativa: !ativa } }).catch(() => {});
        toast(ativa ? "Vendas encerradas" : "Vendas abertas"); painelVenda(exId, own);
      } catch (err) { falha(err); }
    } },
    { html: `<i class="fa-solid fa-pen"></i> Parcelamento`, acao: () => formExcursao(exId) },
    { html: "Fechar", classe: "btn-primary", acao: fecharModal }
  ], true);
  $("#btnCopiarVenda").onclick = async () => {
    try { await navigator.clipboard.writeText(url); } catch { $("#vendaUrl").select(); document.execCommand("copy"); }
    toast("Link de venda copiado");
  };
  $("#btnNovoCupom").onclick = () => formCupom(exId, own);
  caixaFolder($("#pvFolder"), () => e.folder, async (f) => {
    try {
      await update(ref(db, `excursoes/${own}/${exId}`), { folder: f || null, ...(f ? {} : { publicarSite: false }) });
      e.folder = f; if (!f) { e.publicarSite = false; $("#pvPublicar").checked = false; }
      await sincronizarSite(exId, own, e);
      if (!f) toast("Folder removido");
    } catch (err) { falha(err); }
  }, () => e.destino);
  $("#pvPublicar").onchange = async (ev) => {
    const marcar = ev.target.checked;
    if (marcar && !e.folder?.caminho) { ev.target.checked = false; return toast("Adicione o folder primeiro.", "erro"); }
    try {
      await update(ref(db, `excursoes/${own}/${exId}`), { publicarSite: marcar });
      e.publicarSite = marcar;
      await sincronizarSite(exId, own, e);
      toast(marcar ? "Excursão publicada no catálogo do site" : "Excursão retirada do catálogo do site");
    } catch (err) { ev.target.checked = !marcar; falha(err); }
  };
  $$("[data-cup-ed]").forEach((b) => b.addEventListener("click", () => formCupom(exId, own, b.dataset.cupEd)));
  $$("[data-cup-del]").forEach((b) => b.addEventListener("click", () => confirmar(`Excluir o cupom <strong>${esc(b.dataset.cupDel)}</strong>? Quem já comprou com ele não é afetado.`, async () => {
    await remove(ref(db, `excursoes/${own}/${exId}/cupons/${b.dataset.cupDel}`)); toast("Cupom excluído"); painelVenda(exId, own);
  })));
  $$("[data-ped-wpp]").forEach((b) => b.addEventListener("click", () => diagnosticoWhatsapp(exId, own, b.dataset.pedWpp)));
  $$("[data-ped-cancel]").forEach((b) => b.addEventListener("click", () => confirmar(
    "Cancelar este pedido? A cobrança no Asaas é cancelada, as poltronas são liberadas e os viajantes saem da lista.", async () => {
      const r = await fetch("/api/pedido-cancelar", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await auth.currentUser.getIdToken()}` }, body: JSON.stringify({ pedido: b.dataset.pedCancel }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) return toast(d.erro || "Não foi possível cancelar.", "erro");
      toast("Pedido cancelado e poltronas liberadas");
      painelVenda(exId, own);
    }, "Cancelar pedido")));
}

const EVENTOS_ASAAS = {
  PAYMENT_CREATED: "Cobrança criada (envia o boleto / Pix)", PAYMENT_UPDATED: "Cobrança alterada", PAYMENT_DUEDATE_WARNING: "Lembrete de vencimento",
  SEND_LINHA_DIGITAVEL: "Linha digitável no dia do vencimento", PAYMENT_OVERDUE: "Cobrança vencida", PAYMENT_RECEIVED: "Pagamento recebido (recibo)",
  PAYMENT_PARTIALLY_RECEIVED: "Pagamento parcial"
};
/** Liga de novo o WhatsApp do cliente no Asaas e mostra como ficou */
async function diagnosticoWhatsapp(exId, own, pedidoId) {
  const voltar = { html: `<i class="fa-solid fa-arrow-left"></i> Voltar aos pedidos`, acao: () => painelVenda(exId, own) };
  abrirModal("WhatsApp do cliente no Asaas", `<div class="empty"><i class="fa-solid fa-spinner fa-spin"></i><p>Consultando o Asaas…</p></div>`, [voltar], true);
  let r;
  try {
    const resp = await fetch("/api/asaas-whatsapp", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await auth.currentUser.getIdToken()}` }, body: JSON.stringify({ pedido: pedidoId }) });
    r = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(r.erro || `Erro ${resp.status}`);
  } catch (err) {
    $("#modalBody").innerHTML = `<div class="alerta"><i class="fa-solid fa-triangle-exclamation"></i> ${esc(err.message)}</div>`;
    return;
  }
  const cel = soDig(r.celular);
  const criada = r.eventos.find((x) => x.evento === "PAYMENT_CREATED");
  const problemas = [
    !cel ? "O cliente está sem <strong>celular</strong> no Asaas — o WhatsApp só vai para o campo celular." : cel.length < 10 ? "O celular do cliente no Asaas parece incompleto (falta o DDD)." : "",
    r.notificacoesDesligadas ? "As notificações deste cliente estão <strong>desativadas</strong> no Asaas (cadastro do cliente → Notificações)." : "",
    !criada ? "O Asaas não tem o aviso de <strong>cobrança criada</strong> para este cliente." : !criada.ativa ? "O aviso de <strong>cobrança criada</strong> está desligado para este cliente no Asaas." : ""
  ].filter(Boolean);
  $("#modalBody").innerHTML = `
    <div class="dl">
      ${linha("Cliente", esc(r.nome))}
      ${linha("Celular no Asaas", cel ? esc(r.celular) : `<span class="txt-erro">não cadastrado</span>`)}
      ${linha("E-mail", esc(r.email || "—"))}
    </div>
    ${problemas.length ? `<div class="alerta"><i class="fa-solid fa-triangle-exclamation"></i> ${problemas.join("<br>")}</div>`
      : `<div class="regra"><i class="fa-solid fa-circle-check"></i> Pelo sistema está tudo certo: o WhatsApp está ligado nos avisos deste cliente${r.ligadas ? ` (${r.ligadas} aviso(s) foram ligados agora)` : ""}.
        Se mesmo assim a mensagem não chega, o envio por WhatsApp precisa ser <strong>habilitado na conta do Asaas</strong> (Configurações da conta → Notificações) — sem isso o Asaas não envia, mesmo com a opção marcada.</div>`}
    <div class="rel-scroll"><table class="rel-tabela">
      <thead><tr><th>Aviso do Asaas</th><th>Ativo</th><th>WhatsApp</th><th>E-mail</th><th>SMS</th></tr></thead>
      <tbody>${r.eventos.map((x) => `<tr><td>${esc(EVENTOS_ASAAS[x.evento] || x.evento)}${x.dias !== null ? ` <small class="muted">(${x.dias} dia(s))</small>` : ""}</td>
        <td>${x.ativa ? "✅" : "—"}</td><td>${x.whatsapp ? "✅" : "❌"}</td><td>${x.email ? "✅" : "—"}</td><td>${x.sms ? "✅" : "—"}</td></tr>`).join("")}</tbody>
    </table></div>
    <small class="muted">Avisos já enviados não são reenviados. Para mandar de novo esta cobrança, use o botão do WhatsApp no pedido (envia o link de pagamento) ou "Reenviar notificação" na cobrança dentro do Asaas.</small>`;
}

function formCupom(exId, own, codigo = null, voltar = () => painelVenda(exId, own)) {
  const e = S.excursoes[exId] || {};
  const c = codigo ? e.cupons?.[codigo] || {} : { porCompra: 5, ativo: true };
  const v0 = veiculosDe(e)[0]?.[1];
  const cheio = v0 ? arred(precoPoltrona(v0, e)) : 0;
  const salvar = async (depois) => {
    const f = $("#fCupom");
    if (!f.reportValidity()) return;
    const d = lerForm(f), cod = normCupom(d.codigo);
    if (cod.length < 3) return toast("O código precisa de pelo menos 3 letras ou números.", "erro");
    if (!codigo && e.cupons?.[cod]) return toast(`Já existe o cupom ${cod} nesta excursão.`, "erro");
    if (num(d.valor) <= 0) return toast("Informe o valor por pessoa com o cupom.", "erro");
    if (cheio && num(d.valor) >= cheio) return toast(`O valor com cupom precisa ser menor que o valor cheio (${brl(cheio)}).`, "erro");
    try {
      await set(ref(db, `excursoes/${own}/${exId}/cupons/${cod}`), {
        valor: Math.round(num(d.valor) * 100) / 100, porCompra: Math.max(1, parseInt(d.porCompra, 10) || 1), limite: Math.max(0, parseInt(d.limite, 10) || 0),
        validade: d.validade || null, ativo: !!d.ativo, criadoEm: c.criadoEm || Date.now()
      });
      toast(codigo ? "Cupom atualizado" : `Cupom ${cod} criado`);
      depois();
    } catch (err) { falha(err); }
  };
  abrirModal(codigo ? `Editar cupom ${codigo}` : "Novo cupom de promoção", `
    <form id="fCupom" class="form-grid">
      <label>Código do cupom<input name="codigo" required maxlength="30" value="${esc(codigo || "")}" ${codigo ? "readonly" : ""} placeholder="Ex.: AMIGOS10" style="text-transform:uppercase"></label>
      <label>Valor por pessoa com o cupom (R$)<input type="number" step="0.01" min="0.01" name="valor" required value="${esc(c.valor ?? "")}"></label>
      <label>Vale para quantas pessoas por compra<input type="number" min="1" max="20" step="1" name="porCompra" required value="${esc(c.porCompra ?? 5)}"></label>
      <label>Limite total de pessoas (0 = sem limite)<input type="number" min="0" step="1" name="limite" value="${esc(c.limite ?? 0)}"></label>
      <label>Válido até (opcional)<input type="date" name="validade" value="${esc(c.validade || "")}"></label>
      <label class="check" style="align-self:end"><input type="checkbox" name="ativo" ${c.ativo !== false ? "checked" : ""}> Cupom ativo</label>
      <div class="calc-box span2" id="cupCalc"></div>
    </form>`, [
    { html: "Voltar", acao: voltar },
    { html: `<i class="fa-solid fa-plus"></i> Salvar e adicionar outro`, acao: () => salvar(() => formCupom(exId, own, null, voltar)) },
    { html: `<i class="fa-solid fa-floppy-disk"></i> Salvar cupom`, classe: "btn-primary", acao: () => salvar(voltar) }
  ]);
  const f = $("#fCupom");
  const calc = () => {
    const d = lerForm(f), n = Math.max(1, parseInt(d.porCompra, 10) || 1);
    $("#cupCalc").innerHTML = `${linha("Valor cheio por pessoa", brl(cheio))}${linha("Com o cupom", brl(num(d.valor)))}
      <small class="muted">Na mesma compra, as ${n} primeiras pessoas pagam ${brl(num(d.valor))}; da ${n + 1}ª em diante, ${brl(cheio)}.${num(d.limite) ? ` O cupom acaba depois de ${num(d.limite)} pessoas no total.` : ""}</small>`;
  };
  f.addEventListener("input", calc); calc();
  f.addEventListener("submit", (ev) => ev.preventDefault());
}

/* =========================================================
   FOLDER (imagem enviada ao GitHub) E CATÁLOGO DO SITE
========================================================= */
let FOLDER_FORM = null;
let FORM_EX_TEMP = null;   // lê ingressos/produtos do formulário de excursão aberto
const srcImg = (o) => (o?.caminho || o?.imagem ? `../${o.caminho || o.imagem}` : "");
const rawImg = (o) => o?.raw || o?.imagemRaw || "";
const imgTag = (o, cls = "") => `<img class="${cls}" src="${esc(srcImg(o))}" alt="" loading="lazy" onerror="if(this.dataset.r!=='1'&&'${esc(rawImg(o))}'){this.dataset.r='1';this.src='${esc(rawImg(o))}'}">`;

/** Reduz a foto no navegador (até 1600 px, JPEG) antes de enviar */
function comprimirImagem(arquivo, max = 1600, qualidade = 0.85) {
  return new Promise((ok, erro) => {
    const img = new Image(), url = URL.createObjectURL(arquivo);
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      ok(c.toDataURL("image/jpeg", qualidade).split(",")[1]);
    };
    img.onerror = () => { URL.revokeObjectURL(url); erro(new Error("Não foi possível ler a imagem.")); };
    img.src = url;
  });
}
async function enviarImagem(arquivo, nome) {
  if (!/^image\//.test(arquivo.type)) throw new Error("Escolha um arquivo de imagem (JPG, PNG ou WEBP).");
  const base64 = await comprimirImagem(arquivo);
  const r = await fetch("/api/site-imagem", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await auth.currentUser.getIdToken()}` },
    body: JSON.stringify({ nome, tipo: "image/jpeg", base64 }) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.erro || "Não foi possível enviar a imagem.");
  return { caminho: d.caminho, raw: d.raw };
}

/** Caixa com prévia do folder + botões Adicionar/Trocar/Remover. aoMudar(folder|null) */
/** Muda a ordem das fotos segurando e arrastando, no mouse e no celular (no toque, segurar evita confundir com rolar a página) */
function arrastarFotos(box, fotos, aoSoltar) {
  const SEGURAR_MS = 300, TOLERANCIA_PX = 10;
  let item = null, ativo = false, inicio = null, relogio = null;
  const mover = (e) => {
    if (!ativo) {
      if (Math.hypot(e.clientX - inicio.x, e.clientY - inicio.y) > TOLERANCIA_PX) terminar();
      return;
    }
    const sob = document.elementFromPoint(e.clientX, e.clientY)?.closest(".veic-foto");
    if (!sob || sob === item || sob.parentElement !== box) return;
    const r = sob.getBoundingClientRect();
    box.insertBefore(item, e.clientX > r.left + r.width / 2 ? sob.nextSibling : sob);
  };
  const terminar = () => {
    clearTimeout(relogio);
    window.removeEventListener("pointermove", mover);
    window.removeEventListener("pointerup", soltar);
    window.removeEventListener("pointercancel", terminar);
    item?.classList.remove("arrastando");
    item = null; ativo = false;
  };
  const soltar = () => {
    const ordem = [...box.children].map((el) => +el.dataset.i);
    const mudou = ativo && ordem.some((v, i) => v !== i);
    if (mudou) fotos.splice(0, fotos.length, ...ordem.map((i) => fotos[i]));
    terminar();
    if (mudou) aoSoltar();
  };
  box.addEventListener("pointerdown", (e) => {
    const alvo = e.target.closest(".veic-foto");
    if (!alvo || e.target.closest("button") || e.button > 0 || fotos.length < 2) return;
    item = alvo; inicio = { x: e.clientX, y: e.clientY };
    window.addEventListener("pointermove", mover);
    window.addEventListener("pointerup", soltar);
    window.addEventListener("pointercancel", terminar);
    const ligar = () => { ativo = true; item?.classList.add("arrastando"); if (e.pointerType !== "mouse") navigator.vibrate?.(30); };
    if (e.pointerType === "mouse") ligar(); else relogio = setTimeout(ligar, SEGURAR_MS);
  });
  box.addEventListener("touchmove", (e) => { if (ativo) e.preventDefault(); }, { passive: false }); // não rola a página durante o arrasto
  box.addEventListener("contextmenu", (e) => e.preventDefault()); // o toque longo não abre o menu da imagem
}

/** Lista de fotos da vitrine: salvas no GitHub do site, como o folder */
function caixaFotos(el, fotos, titulo, dica, nomeBase, aoMudar, comDados = false) {
  const desenhar = () => {
    el.innerHTML = `<strong style="display:block;font-size:.85rem;margin-bottom:6px">${esc(titulo)}</strong>
      <div class="veic-fotos">${fotos.map((f, i) => `<div class="veic-foto" data-i="${i}">${imgTag(f)}<button type="button" class="ic danger" data-rm-foto="${i}" title="Remover foto"><i class="fa-solid fa-trash"></i></button></div>`).join("")}</div>
      <label class="btn btn-light btn-sm"><i class="fa-solid fa-upload"></i> Adicionar fotos<input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden></label>
      <button type="button" class="btn btn-light btn-sm" data-da-galeria><i class="fa-solid fa-images"></i> Escolher da galeria</button>
      <small class="muted" style="display:block;margin-top:6px">${esc(dica)}${fotos.length > 1 ? " Segure uma foto e arraste para mudar a ordem." : ""}</small>`;
    arrastarFotos($(".veic-fotos", el), fotos, () => { desenhar(); aoMudar(); });
    $$("[data-rm-foto]", el).forEach((b) => b.addEventListener("click", () => { fotos.splice(+b.dataset.rmFoto, 1); desenhar(); aoMudar(); }));
    $("[data-da-galeria]", el).onclick = () => escolherDaGaleria(fotos, () => { desenhar(); aoMudar(); }, comDados);
    const inp = $("input[type=file]", el);
    inp.onchange = async (ev) => {
      const arqs = [...ev.target.files];
      if (!arqs.length) return;
      inp.closest("label").classList.add("enviando");
      let ok = 0;
      for (const arq of arqs) {
        try { fotos.push(await enviarImagem(arq, nomeBase)); ok++; }
        catch (err) { toast(err.message, "erro"); }
      }
      desenhar();
      if (ok) { aoMudar(); toast("Fotos enviadas. Clique em Salvar para gravar."); }
    };
  };
  desenhar();
}

function caixaFolder(el, atual, aoMudar, nomeBase = () => "folder") {
  const desenhar = () => {
    const f = atual();
    el.innerHTML = `${f?.caminho ? imgTag(f, "folder-prev") : `<div class="folder-vazio"><i class="fa-regular fa-image"></i><span>Sem folder</span></div>`}
      <div class="folder-acoes">
        <label class="btn btn-light btn-sm"><i class="fa-solid fa-upload"></i> ${f?.caminho ? "Trocar folder" : "Adicionar folder"}<input type="file" accept="image/jpeg,image/png,image/webp" hidden></label>
        ${f?.caminho ? `<button type="button" class="btn btn-light btn-sm" data-rm-folder><i class="fa-solid fa-trash"></i> Remover</button>` : ""}
        <small class="muted">A imagem é salva no GitHub do site e aparece no ar em cerca de 1 minuto.</small>
      </div>`;
    $("input[type=file]", el).onchange = async (ev) => {
      const arq = ev.target.files[0];
      if (!arq) return;
      el.classList.add("enviando");
      $(".folder-acoes small", el).textContent = "Enviando para o GitHub…";
      try { const novo = await enviarImagem(arq, nomeBase() || "folder"); await aoMudar(novo); atualSet(novo); toast("Folder enviado"); }
      catch (err) { toast(err.message, "erro"); }
      el.classList.remove("enviando");
      desenhar();
    };
    const rm = $("[data-rm-folder]", el);
    if (rm) rm.onclick = async () => { await aoMudar(null); atualSet(null); desenhar(); };
  };
  let local; const atualSet = (v) => { local = v; };
  const atual0 = atual; atual = () => (local !== undefined ? local : atual0());
  desenhar();
}

/** Mantém o cartão da excursão no catálogo do site (site/excursoes/{exId}) de acordo com a excursão */
async function sincronizarSite(exId, own, e) {
  const caminho = `site/excursoes/${exId}`;
  const atual = (await get(ref(db, caminho)).catch(() => null))?.val() || null;
  if (!e.publicarSite || !e.folder?.caminho) {
    if (atual && atual.origem === "sistema") await remove(ref(db, caminho));
    return;
  }
  const vende = e.venda?.ativa === true;
  await set(ref(db, caminho), {
    titulo: String(e.destino || "Excursão").slice(0, 120), descricao: String(e.descricao || "").slice(0, 600),
    imagem: e.folder.caminho, imagemRaw: e.folder.raw || "",
    link: `sistema/${vende ? "comprar" : "inscricao"}.html?e=${encodeURIComponent(exId)}`, botao: vende ? "Comprar" : "Inscrever-se",
    data: fData(e.dataSaida), local: String(e.localSaida || "").slice(0, 80), categoria: atual?.categoria || "Excursão",
    owner: own, exId, origem: "sistema", ativo: atual?.ativo !== false, destaque: !!atual?.destaque, banner: !!atual?.banner, status: atual?.status || null,
    ordem: atual?.ordem ?? Date.now(), criadoEm: atual?.criadoEm || Date.now(), atualizadoEm: Date.now()
  });
}

/* ---------- Administrar site (só o administrador) ---------- */
const SITE_INICIAL = [
  { titulo: "Aldeia das Águas", categoria: "Parque aquático", local: "Barra do Piraí · RJ", imagem: "Assets/img/excursoes/aldeia-das-aguas.jpg", link: "aldeia-das-aguas.html", descricao: "Aventura no maior parque aquático do estado do Rio de Janeiro, com o maior toboágua do mundo." },
  { titulo: "Praia da Barra", categoria: "Praia", local: "Rio de Janeiro · RJ", imagem: "Assets/img/excursoes/barra.jpeg", link: "barra.html", descricao: "Um dia de sol, mar e muita diversão na Barra da Tijuca." },
  { titulo: "Praia de Ipanema", categoria: "Praia", local: "Rio de Janeiro · RJ", imagem: "Assets/img/excursoes/ipanema.png", link: "Ipanema.html", descricao: "Bate e volta para uma das praias mais famosas do Brasil." },
  { titulo: "Guanabara + Zoo BH", categoria: "Parque + Zoológico", local: "Belo Horizonte · MG", imagem: "Assets/img/excursoes/bh.png", link: "bh.html", descricao: "Parque Guanabara e Zoológico de BH em uma aventura para toda a família." },
  { titulo: "Hopi Hari + Wet'n Wild", categoria: "Parques", local: "Vinhedo · SP", imagem: "Assets/img/excursoes/hopi.jpeg", link: "hopihari.html", descricao: "Hotel, transporte e ingressos para os parques." },
  { titulo: "Show do Frei Gilson", categoria: "Evento", local: "Juiz de Fora · MG", imagem: "Assets/img/excursoes/frei.png", link: "evento-frei-gilson.html", descricao: "Uma noite repleta do Espírito Santo." },
  { titulo: "PHN 2026", categoria: "Religioso", local: "Aparecida + Canção Nova · SP", imagem: "Assets/img/excursoes/phn.webp", link: "phn.html", descricao: "Aparecida e Canção Nova no PHN 2026." }
];
/** Selo do cartão no site: promoção, últimas vagas ou esgotado */
const STATUS_SITE = { promocao: { nome: "Promoção", cls: "pill-red" }, ultimas: { nome: "Últimas vagas", cls: "pill-yellow" }, esgotado: { nome: "Esgotado", cls: "" } };
const listaSite = () => Object.entries(S.site || {}).sort((a, b) => (a[1].ordem || 0) - (b[1].ordem || 0));

function viewSite() {
  const lista = listaSite();
  $("#workspace").innerHTML = `
  <section class="panel">
    ${toolbar("Administrar site", "fa-globe", tbBtn("btnSiteNova", "fa-plus", "Adicionar excursão", "tool-accent") + tbBtn("btnSiteVer", "fa-arrow-up-right-from-square", "Ver site"), false)}
    <div class="regra"><i class="fa-solid fa-circle-info"></i> Estas excursões aparecem no <strong>catálogo (excursoes.html)</strong>. As marcadas com ⭐ aparecem em <strong>Destinos em destaque</strong> na página inicial (sem nenhuma marcada, aparecem as primeiras da lista) e as marcadas com <i class="fa-solid fa-images"></i> entram no <strong>banner</strong> do topo, depois do slide de boas-vindas (sem nenhuma marcada, o banner fica com os slides fixos). Os selos Últimas vagas/Esgotado aparecem sozinhos. As fotos são salvas no GitHub do site.</div>
    ${lista.length ? `<div class="site-grid">${lista.map(([id, x], i) => `
      <article class="site-card ${x.ativo === false ? "inativo" : ""}">
        <div class="site-img">${imgTag(x)}${x.destaque ? `<span class="site-estrela" title="Destaque na página inicial">⭐</span>` : ""}${x.banner ? `<span class="site-estrela site-banner" title="No banner da página inicial"><i class="fa-solid fa-images"></i></span>` : ""}</div>
        <div class="site-txt">
          <strong>${esc(x.titulo)}</strong>
          <small>${esc([x.categoria, x.local, x.data].filter(Boolean).join(" · "))}</small>
          <small class="muted">${x.origem === "sistema" ? `<i class="fa-solid fa-gear"></i> Vem de uma excursão do sistema${x.owner && x.owner !== U.uid ? ` (${esc(nomeAgencia(x.owner))})` : ""}` : `<i class="fa-solid fa-link"></i> ${esc(x.link)}`}</small>
          <span>${x.ativo === false ? `<span class="pill pill-red">oculta</span>` : `<span class="pill pill-green">no site</span>`}${STATUS_SITE[x.status] ? ` <span class="pill ${STATUS_SITE[x.status].cls}">${STATUS_SITE[x.status].nome}</span>` : ""}</span>
        </div>
        <div class="site-acoes">
          <button class="ic" data-s="up" data-id="${id}" title="Subir" ${i === 0 ? "disabled" : ""}><i class="fa-solid fa-arrow-up"></i></button>
          <button class="ic" data-s="down" data-id="${id}" title="Descer" ${i === lista.length - 1 ? "disabled" : ""}><i class="fa-solid fa-arrow-down"></i></button>
          <button class="ic ${x.destaque ? "ic-on" : ""}" data-s="destaque" data-id="${id}" title="${x.destaque ? "Tirar dos destaques" : "Colocar nos destaques (⭐)"}"><i class="fa-${x.destaque ? "solid" : "regular"} fa-star"></i></button>
          <button class="ic ${x.banner ? "ic-on" : ""}" data-s="banner" data-id="${id}" title="${x.banner ? "Tirar do banner" : "Mostrar no banner da página inicial"}"><i class="fa-solid fa-images"></i></button>
          <button class="ic" data-s="edit" data-id="${id}" title="Editar"><i class="fa-solid fa-pen"></i></button>
          <button class="ic" data-s="vis" data-id="${id}" title="${x.ativo === false ? "Mostrar no site" : "Ocultar do site"}"><i class="fa-solid ${x.ativo === false ? "fa-eye" : "fa-eye-slash"}"></i></button>
          <button class="ic danger" data-s="del" data-id="${id}" title="Remover do site"><i class="fa-solid fa-trash"></i></button>
        </div>
      </article>`).join("")}</div>`
    : `<div class="empty"><i class="fa-solid fa-globe"></i><p>O catálogo do site ainda está com a lista fixa antiga.<br>Importe as excursões atuais para poder editar, ou adicione uma nova.</p>
        <button class="btn btn-primary" id="btnSiteImportar"><i class="fa-solid fa-file-import"></i> Importar as excursões que já estão no site</button></div>`}
  </section>`;
  $("#btnSiteNova").onclick = () => formSite();
  $("#btnSiteVer").onclick = () => window.open("../excursoes.html", "_blank", "noopener");
  if ($("#btnSiteImportar")) $("#btnSiteImportar").onclick = async () => {
    const upd = {};
    SITE_INICIAL.forEach((x, i) => { const k = push(ref(db, "site/excursoes")).key; upd[`site/excursoes/${k}`] = { ...x, botao: "Saiba mais", ativo: true, destaque: true, ordem: i + 1, origem: "site", owner: U.uid, criadoEm: Date.now() }; });
    try { await update(ref(db), upd); toast("Excursões importadas"); } catch (e) { falha(e); }
  };
  $$("[data-s]", $("#workspace")).forEach((b) => b.addEventListener("click", async () => {
    const id = b.dataset.id, x = S.site[id], idx = lista.findIndex(([k]) => k === id);
    try {
      if (b.dataset.s === "edit") return formSite(id);
      if (b.dataset.s === "vis") return update(ref(db, `site/excursoes/${id}`), { ativo: x.ativo === false, atualizadoEm: Date.now() });
      if (b.dataset.s === "destaque" || b.dataset.s === "banner") {
        const campo = b.dataset.s;
        await update(ref(db, `site/excursoes/${id}`), { [campo]: !x[campo], atualizadoEm: Date.now() });
        return toast(campo === "banner" ? (x.banner ? "Saiu do banner" : "Vai aparecer no banner") : (x.destaque ? "Saiu dos destaques" : "Agora está nos destaques ⭐"));
      }
      if (b.dataset.s === "del") return confirmar(`Remover <strong>${esc(x.titulo)}</strong> do site? A foto continua guardada no GitHub.${x.origem === "sistema" ? "<br><small>A excursão do sistema continua existindo; só sai do catálogo.</small>" : ""}`, async () => {
        const upd = { [`site/excursoes/${id}`]: null };
        if (x.origem === "sistema" && x.owner && x.exId && S.excursoes[x.exId]) upd[`excursoes/${x.owner}/${x.exId}/publicarSite`] = false;
        await update(ref(db), upd); toast("Removida do site");
      }, "Remover");
      const viz = lista[idx + (b.dataset.s === "up" ? -1 : 1)];
      if (!viz) return;
      const ordens = lista.map(([, y], i) => y.ordem ?? i);
      const a1 = ordens[idx], a2 = ordens[lista.indexOf(viz)];
      await update(ref(db), { [`site/excursoes/${id}/ordem`]: a2 === a1 ? a1 + (b.dataset.s === "up" ? -1 : 1) : a2, [`site/excursoes/${viz[0]}/ordem`]: a1 });
    } catch (e) { falha(e); }
  }));
}

function formSite(id = null) {
  const x = id ? { ...S.site[id] } : { ativo: true, destaque: false, botao: "Saiba mais", categoria: "Excursão" };
  let foto = x.imagem ? { caminho: x.imagem, raw: x.imagemRaw || "" } : null;
  const vendas = ordenar(S.excursoes, "dataSaida").filter(([, e]) => e.venda?.ativa || e.linkAtivo !== false);
  const linkSistema = (x.link || "").match(/^sistema\/(comprar|inscricao)\.html\?e=([\w-]+)/);
  abrirModal(id ? "Editar excursão do site" : "Adicionar excursão ao site", `
    <form id="fSite" class="form-grid">
      <label class="span2">Título<input name="titulo" required maxlength="120" value="${esc(x.titulo)}" placeholder="Ex.: Aldeia das Águas"></label>
      <label>Categoria (etiqueta)<input name="categoria" maxlength="40" value="${esc(x.categoria)}" placeholder="Praia, Parque, Evento…"></label>
      <label>Local<input name="local" maxlength="80" value="${esc(x.local)}" placeholder="Rio de Janeiro · RJ"></label>
      <label>Data (texto livre)<input name="data" maxlength="40" value="${esc(x.data)}" placeholder="26/07/2027"></label>
      <label>Texto do botão<input name="botao" maxlength="40" value="${esc(x.botao || "Saiba mais")}"></label>
      <label class="span2">Status (selo no cartão do site)<select name="status">
        <option value="">— Sem selo —</option>
        ${Object.entries(STATUS_SITE).map(([k, s]) => `<option value="${k}" ${x.status === k ? "selected" : ""}>${s.nome}</option>`).join("")}
      </select><small class="muted">Esgotado: o cartão fica em preto e branco e o botão vira "Esgotado", sem link.
        Excursões do sistema (ou com o botão levando a uma excursão do sistema) ganham sozinhas "Últimas vagas" (faltando 40% ou menos das poltronas marcadas no mapa) e "Esgotado" (todas ocupadas) — o selo daqui vale enquanto isso não acontece.</small></label>
      <label class="span2">Descrição<textarea name="descricao" rows="3" maxlength="600">${esc(x.descricao)}</textarea></label>
      <div class="section-label span2"><i class="fa-solid fa-link"></i> Para onde o botão leva</div>
      <label class="span2">Excursão do sistema (abre a página de compra ou de inscrição)<select name="exLink" id="sExLink">
        <option value="">— Usar um endereço próprio —</option>
        ${vendas.map(([eid, e]) => `<option value="${eid}" ${linkSistema?.[2] === eid ? "selected" : ""}>${fData(e.dataSaida)} — ${esc(e.destino)}${e.venda?.ativa ? " (venda online)" : " (inscrição)"}</option>`).join("")}
      </select></label>
      <label class="span2" id="sLinkWrap">Endereço<input name="link" maxlength="400" value="${esc(linkSistema ? "" : x.link)}" placeholder="Ex.: barra.html ou https://…"></label>
      <div class="section-label span2"><i class="fa-regular fa-image"></i> Foto / folder</div>
      <div class="span2 folder-box" id="sFoto"></div>
      <label class="check"><input type="checkbox" name="ativo" ${x.ativo !== false ? "checked" : ""}> Mostrar no site</label>
      <label class="check"><input type="checkbox" name="destaque" ${x.destaque ? "checked" : ""}> ⭐ Destaque na página inicial</label>
      <label class="check span2"><input type="checkbox" name="banner" ${x.banner ? "checked" : ""}> <i class="fa-solid fa-images"></i> Mostrar no banner do topo da página inicial</label>
    </form>`, [
    { html: "Cancelar", acao: fecharModal },
    { html: `<i class="fa-solid fa-floppy-disk"></i> Salvar`, classe: "btn-primary", acao: async () => {
      const f = $("#fSite");
      if (!f.reportValidity()) return;
      const d = lerForm(f);
      if (!foto?.caminho) return toast("Adicione a foto ou o folder.", "erro");
      const ex = d.exLink ? S.excursoes[d.exLink] : null;
      const link = ex ? `sistema/${ex.venda?.ativa ? "comprar" : "inscricao"}.html?e=${encodeURIComponent(d.exLink)}` : d.link.trim();
      if (!link) return toast("Escolha uma excursão do sistema ou informe o endereço do botão.", "erro");
      const dados = { titulo: d.titulo, categoria: d.categoria, local: d.local, data: d.data, botao: d.botao || "Saiba mais", descricao: d.descricao,
        imagem: foto.caminho, imagemRaw: foto.raw || "", link, ativo: !!d.ativo, destaque: !!d.destaque, banner: !!d.banner, atualizadoEm: Date.now(), status: STATUS_SITE[d.status] ? d.status : null,
        origem: x.origem || "site", owner: x.owner || U.uid, ordem: x.ordem ?? Date.now(), criadoEm: x.criadoEm || Date.now(),
        // vínculo com a excursão do sistema (selo automático de vagas); endereço próprio = sem vínculo
        ...(ex ? { exId: d.exLink } : x.origem === "sistema" && x.exId ? { exId: x.exId } : {}) };
      try {
        await set(id ? ref(db, `site/excursoes/${id}`) : push(ref(db, "site/excursoes")), dados);
        toast(id ? "Excursão do site atualizada" : "Excursão adicionada ao site"); fecharModal();
      } catch (e) { falha(e); }
    } }
  ], true);
  const alternar = () => $("#sLinkWrap").classList.toggle("hidden", !!$("#sExLink").value);
  $("#sExLink").onchange = () => {
    alternar();
    const e = S.excursoes[$("#sExLink").value];
    if (e) {
      const t = $("#fSite").elements;
      if (!t.titulo.value) t.titulo.value = e.destino || "";
      if (!t.data.value) t.data.value = fData(e.dataSaida);
      if (!t.local.value) t.local.value = e.localSaida || "";
      if (!t.descricao.value) t.descricao.value = e.descricao || "";
      if (!foto && e.folder?.caminho) { foto = { ...e.folder }; caixaFolder($("#sFoto"), () => foto, (v) => { foto = v; }, () => $("#fSite").elements.titulo.value); }
      if (e.venda?.ativa && (!t.botao.value || t.botao.value === "Saiba mais")) t.botao.value = "Comprar";
    }
  };
  alternar();
  caixaFolder($("#sFoto"), () => foto, (v) => { foto = v; }, () => $("#fSite").elements.titulo.value);
}

function formVeiculoExtra(exId) {
  const ex = S.excursoes[exId], own = dono(exId);
  const faltam = ocupantes(exId).length - capacidadeEx(ex);
  const porPessoa = !!ex.ingresso || !!Object.keys(ex.produtos || {}).length;   // ingressos/produtos por pessoa × lotação
  abrirModal("Inserir mais um veículo", `
    ${faltam > 0 ? `<div class="alerta" style="margin:0 0 14px"><i class="fa-solid fa-triangle-exclamation"></i> Faltam <strong>${faltam}</strong> lugares para acomodar todos os viajantes.</div>` : ""}
    <form id="fVx" class="form-grid">
      <label class="span2">Vincular a um veículo agendado (opcional)<select name="viagemId" id="vxViagem">${opcoesViagens("", own)}</select></label>
      <label>Tipo de veículo<select name="tipo" id="vxTipo">${opcoesVeiculo(faltam > 0 && faltam <= 15 ? "van15" : "onibus46")}</select></label>
      <label>Valor do transporte (R$)<input type="number" step="0.01" min="0" name="valorTransporte" id="vxTransp" required></label>
      ${porPessoa ? "" : `<label class="span2">Ingressos — valor total (R$)<input type="number" step="0.01" min="0" name="valorIngressos" value="0"></label>`}
      <div class="calc-box span2" id="vxCalc"></div>
    </form>`, [
    { html: "Cancelar", acao: fecharModal },
    { html: `<i class="fa-solid fa-plus"></i> Inserir veículo`, classe: "btn-primary", acao: async () => {
      const f = $("#fVx");
      if (!f.reportValidity()) return;
      const d = lerForm(f), k = "v" + Date.now();
      try {
        await set(ref(db, `excursoes/${own}/${exId}/veiculos/${k}`), { tipo: d.tipo, valorTransporte: num(d.valorTransporte), valorIngressos: porPessoa ? arred(num(ex.ingresso?.valor) * veic(d.tipo).cap) : num(d.valorIngressos), viagemId: d.viagemId || null, ordem: veiculosDe(ex).length });
        S.veicSel = k;
        publicarInscricao(exId, own).catch(() => {});
        fecharModal();
        toast("Veículo inserido");
      } catch (e) { falha(e); }
    } }
  ]);
  const f = $("#fVx");
  const calc = () => {
    const d = lerForm(f), c = custosV({ tipo: d.tipo, valorTransporte: num(d.valorTransporte), valorIngressos: num(d.valorIngressos) }, ex);
    $("#vxCalc").innerHTML = `${porPessoa ? c.itens.filter((i) => i.valor).map((i) => linha(`${esc(i.nome)} <small class="muted">${brl(i.valor)} × ${c.cap}</small>`, brl(i.total))).join("") : ""}
      <div class="calc-total"><span>Valor por poltrona (÷${c.div})</span><strong>${brl(c.porPoltrona)}</strong></div>`;
  };
  f.addEventListener("input", calc);
  $("#vxViagem").addEventListener("change", () => { const vg = S.viagens[$("#vxViagem").value]; if (vg) { $("#vxTipo").value = vg.tipoVeiculo; $("#vxTransp").value = vg.valorFinal; calc(); } });
  calc();
}

/** Embarque próprio de um veículo: só quem mora na cidade (CEP) escolhe poltrona nele, com local e horário de saída próprios */
function formEmbarque(exId, vk) {
  const ex = S.excursoes[exId], own = dono(exId), v = ex.veiculos?.[vk];
  if (!v) return;
  const e = v.embarque || {};
  const i = veiculosDe(ex).findIndex(([k]) => k === vk);
  abrirModal(`Embarque do veículo ${i + 1}`, `
    <form id="fEmb" class="form-grid">
      <p class="span2 muted" style="margin:0">Use para um ônibus que sai de outra cidade e é <strong>só para quem mora lá</strong>
        (ex.: Descoberto, CEP 36690-000, saída da praça às 03:30). No link de compra, reserva e escolha de poltrona
        quem informar um CEP da lista só escolhe poltrona neste ônibus; os outros CEPs não veem este ônibus.</p>
      <label class="check span2"><input type="checkbox" name="ativo" id="embAtivo" ${R.embarqueDe(v) ? "checked" : ""}> Este veículo é só para quem mora em outra cidade</label>
      <label>Cidade<input name="cidade" value="${esc(e.cidade || "")}" placeholder="Ex.: Descoberto" maxlength="60"></label>
      <label>CEP(s) da cidade<input name="ceps" value="${esc(Array.isArray(e.ceps) ? e.ceps.join(", ") : e.ceps || "")}" placeholder="Ex.: 36690-000" maxlength="120"></label>
      <label>Local de saída<input name="local" value="${esc(e.local || "")}" placeholder="Ex.: Praça de Descoberto" maxlength="120"></label>
      <label>Horário de saída<input type="time" name="hora" value="${esc(e.hora || "")}"></label>
      <small class="muted span2">Vários CEPs: separe por vírgula. Com 5 dígitos (ex.: 36690) vale toda a faixa que começa assim.</small>
    </form>`, [
    { html: "Cancelar", acao: fecharModal },
    { html: `<i class="fa-solid fa-floppy-disk"></i> Salvar`, classe: "btn-primary", acao: async () => {
      const d = lerForm($("#fEmb"));
      let embarque = null;
      if (d.ativo) {
        embarque = { cidade: d.cidade.slice(0, 60), ceps: d.ceps.slice(0, 120), local: d.local.slice(0, 120), hora: d.hora || "" };
        if (!R.embarqueDe({ embarque })) return toast("Informe pelo menos um CEP válido (8 dígitos, ou 5 para a faixa da cidade).", "erro");
        if (!embarque.cidade) return toast("Informe o nome da cidade.", "erro");
      }
      try {
        await set(ref(db, `excursoes/${own}/${exId}/veiculos/${vk}/embarque`), embarque);
        fecharModal();
        toast(embarque ? `Veículo ${i + 1}: ${R.textoEmbarque(R.embarqueDe({ embarque }))}` : "Veículo aberto para todos");
      } catch (err) { falha(err); }
    } }
  ]);
}

/* ---------- seletor de excursão ---------- */
function seletorExcursao() {
  const lista = ordenar(S.excursoes, "dataSaida").reverse();
  if (!lista.length) return null;
  if (!S.exSel || !S.excursoes[S.exSel]) S.exSel = lista[0][0];
  return `<label class="ex-picker"><i class="fa-solid fa-route"></i>
    <select id="exPicker">${lista.map(([id, e]) => `<option value="${id}" ${id === S.exSel ? "selected" : ""}>${fData(e.dataSaida)} — ${esc(e.destino)}${ehAdmin() ? ` (${esc(nomeAgencia(e._owner))})` : ""}</option>`).join("")}</select></label>`;
}
function ligarSeletor() {
  const p = $("#exPicker");
  if (p) p.onchange = () => { S.exSel = p.value; S.veicSel = null; S.passSel = null; navegar(S.view, p.value); };
}
function semExcursao(titulo, icone) {
  $("#workspace").innerHTML = `<section class="panel">${toolbar(titulo, icone, podeAgencia() ? tbBtn("btnNovaEx", "fa-plus", "Cadastrar excursão", "tool-accent") : "", false)}
    <div class="empty"><i class="fa-solid ${icone}"></i><p>Cadastre uma excursão primeiro.</p></div></section>`;
  if ($("#btnNovaEx")) $("#btnNovaEx").onclick = () => formExcursao();
}
function linhasPassageiros(exId) {
  return viajantesEx(exId).map(([pid, p], i) => [i + 1, p.nome, DOCS[p.docTipo] || p.docTipo || "", p.docNumero || "", p.telefone || "", p.idade ?? "", p.colo ? "Sim" : "Não", p.colo ? "—" : rotuloPoltrona(exId, pid), brl(p.valor), brl(pagoDe(p)), statusPag(p).nome,
    Object.values(p.opcionais || {}).map((o) => `${o.titulo} (${brl(o.valor)})`).join(", ")]);
}
const COLS_PASS = ["#", "Nome completo", "Documento", "Número", "Telefone", "Idade", "Colo", "Poltrona", "Valor", "Pago", "Situação", "Opcionais"];
// lista para o mapa de poltronas: sem valores em dinheiro (Valor, Pago e Situação de pagamento)
const COLS_POLT = COLS_PASS.slice(0, 8);
const linhasPoltronas = (exId) => linhasPassageiros(exId).map((l) => l.slice(0, 8));

/* =========================================================
   VIAJANTES
========================================================= */
/** Selo que o site mostra para a excursão (pelas poltronas marcadas no mapa) */
function seloVagasEx(exId) {
  const ex = S.excursoes[exId], mapa = S.poltronas[exId] || {};
  if (!ex) return "";
  const ocup = veiculosDe(ex).reduce((s, [vk, v]) => s + Object.entries(mapa[vk] || {}).filter(([n, pid]) => pid && Number(n) <= veic(v.tipo).cap).length, 0); // só poltronas marcadas no mapa
  const selo = R.seloVagas(capacidadeEx(ex), ocup);
  return selo ? `<span class="pill pill-${selo}" title="Selo automático no site: ${ocup} poltronas marcadas no mapa">${selo === "esgotado" ? "Esgotado" : "Últimas vagas"}</span>` : "";
}

function viewViajantes() {
  const sel = seletorExcursao();
  if (!sel) return semExcursao("Viajantes", "fa-users");
  const exId = S.exSel, ex = S.excursoes[exId], own = dono(exId);
  const lista = viajantesEx(exId), occ = ocupantes(exId).length, cap = capacidadeEx(ex);
  const pct = cap ? Math.min(100, Math.round((occ / cap) * 100)) : 0;
  const depsDe = R.dependentesPorTitular(lista), liberadas = R.passagensLiberadas(lista);
  const oculto = new Set(Object.entries(depsDe).filter(([tid]) => S.depFechados[tid]).flatMap(([, ids]) => ids));
  const botaoDeps = (pid) => {
    const qtd = depsDe[pid]?.length, aberto = !S.depFechados[pid];
    return qtd ? ` <button type="button" class="dep-toggle" data-a="dep" data-id="${pid}" aria-expanded="${aberto}" title="${aberto ? "Recolher" : "Expandir"} dependentes"><i class="fa-solid fa-chevron-${aberto ? "down" : "right"}"></i> ${qtd} ${qtd > 1 ? "dependentes" : "dependente"}</button>` : "";
  };
  $("#workspace").innerHTML = `
  <section class="panel">
    ${toolbar("Cadastro de viajantes", "fa-users",
      tbBtn("btnNovoPass", "fa-user-plus", "Cadastrar viajante", "tool-accent") + tbBtn("btnImportar", "fa-file-arrow-up", "Importar planilha") +
      tbBtn("btnVendaOn", "fa-cart-shopping", "Venda online") + tbBtn("btnLinkInsc", "fa-link", "Link de inscrição") + tbBtn("btnVeicExtra", "fa-bus", "Inserir veículo") + tbBtn("btnIrPolt", "fa-couch", "Poltronas"))}
    <div class="subbar">${sel}
      <div class="lotacao"><div class="lot-txt"><strong>${occ}</strong> de <strong>${cap}</strong> poltronas · ${lista.length - occ} de colo ${seloVagasEx(exId)}</div>
      <div class="bar"><span style="width:${pct}%" class="${occ > cap ? "red" : occ === cap ? "yellow" : ""}"></span></div></div>
    </div>
    ${occ > cap ? `<div class="alerta"><i class="fa-solid fa-triangle-exclamation"></i> A quantidade de viajantes (${occ}) passou a capacidade dos veículos (${cap}).
      <button class="btn btn-primary btn-sm" id="btnVeicExtra2"><i class="fa-solid fa-plus"></i> Inserir mais um veículo</button></div>`
      : occ === cap && cap > 0 ? `<div class="alerta amarelo"><i class="fa-solid fa-circle-info"></i> Veículos lotados. Novos viajantes vão precisar de mais um veículo.
      <button class="btn btn-primary btn-sm" id="btnVeicExtra2"><i class="fa-solid fa-plus"></i> Inserir mais um veículo</button></div>` : ""}
    ${lista.length ? `<div class="table-wrap"><table class="grid">
      <thead><tr><th>#</th><th>Nome completo</th><th>Documento</th><th>Telefone</th><th>Idade</th><th>Pagamento</th><th>Poltrona</th><th></th></tr></thead>
      <tbody>${lista.map(([pid, p], i) => `<tr${p.responsavel ? ` class="dep${oculto.has(pid) ? " hidden" : ""}"` : ""}>
        <td>${i + 1}</td>
        <td><strong>${nomeZap(pid, p.nome)}</strong>${botaoDeps(pid)}${p.colo ? ` <span class="pill pill-yellow">colo</span>` : ""}${p.guia ? ` <span class="pill pill-guia" title="Guia — isento de pagamento"><i class="fa-solid fa-flag"></i> guia</span>` : ""}${p.origem === "link" ? ` <span class="pill pill-link" title="Cadastrado pelo link">link</span>` : ""}${p.origem === "planilha" ? ` <span class="pill" title="Importado de planilha">planilha</span>` : ""}${p.origem === "poltrona" ? ` <span class="pill pill-link" title="Escolheu a poltrona pelo link rápido (nome e RG)"><i class="fa-solid fa-chair"></i> poltrona</span>` : ""}${p.origem === "reserva" ? ` <span class="pill pill-link" title="Reservou a poltrona pelo link (pagamento a combinar)"><i class="fa-solid fa-couch"></i> reserva</span>` : ""}${p.origem === "venda" ? ` <span class="pill pill-online st-${STATUS_PEDIDO[p.statusVenda]?.cls || "pendente"}" title="Compra online (Asaas) — ${esc(STATUS_PEDIDO[p.statusVenda]?.nome || "")}"><i class="fa-solid fa-cart-shopping"></i> online</span>` : ""}${Object.values(p.opcionais || {}).map((o) => ` <span class="pill pill-opc" title="Opcional: ${esc(o.titulo)} (${brl(o.valor)})"><i class="fa-solid fa-square-plus"></i> ${esc(o.titulo)}</span>`).join("")}${p.obs ? `<br><small class="muted">${esc(p.obs)}</small>` : ""}</td>
        <td><small class="muted">${esc(DOCS[p.docTipo] || p.docTipo)}</small><br>${esc(p.docNumero)}</td>
        <td>${esc(p.telefone)}</td>
        <td>${esc(p.idade ?? "—")}</td>
        <td>${pillStatus(p)}</td>
        <td>${p.colo ? "—" : `<span class="pill">${esc(rotuloPoltrona(exId, pid))}</span>`}</td>
        <td class="acoes">
          ${botaoPassagem(pid, liberadas)}
          <button class="ic" title="Editar" data-a="edit" data-id="${pid}"><i class="fa-solid fa-pen"></i></button>
          <button class="ic danger" title="Excluir" data-a="del" data-id="${pid}"><i class="fa-solid fa-trash"></i></button>
        </td></tr>`).join("")}</tbody></table></div>`
      : `<div class="empty"><i class="fa-solid fa-users"></i><p>Nenhum viajante cadastrado nesta excursão.</p></div>`}
  </section>`;
  ligarSeletor();
  $("#btnNovoPass").onclick = () => formViajante(exId);
  $("#btnVeicExtra").onclick = () => formVeiculoExtra(exId);
  if ($("#btnVeicExtra2")) $("#btnVeicExtra2").onclick = () => formVeiculoExtra(exId);
  $("#btnIrPolt").onclick = () => irPara("poltronas", exId);
  $("#btnImportar").onclick = () => importarPlanilha(exId);
  $("#btnLinkInsc").onclick = () => mostrarLink(exId, own);
  $("#btnVendaOn").onclick = () => painelVenda(exId, own);
  $$("[data-a]").forEach((b) => b.addEventListener("click", () => {
    const pid = b.dataset.id, p = S.viajantes[exId][pid];
    if (b.dataset.a === "edit") formViajante(exId, pid);
    if (b.dataset.a === "del") excluirViajante(exId, pid);
    if (b.dataset.a === "dep") { S.depFechados[pid] = !S.depFechados[pid]; viewViajantes(); }
    if (b.dataset.a === "passagem") enviarPassagem(exId, pid);
  }));
  S.exportar = { titulo: `Viajantes ${ex.destino} ${fData(ex.dataSaida)}`, sub: `${tituloEx(ex)} · ${lista.length} viajante(s) · ${occ}/${cap} poltronas`,
    sheets: [{ nome: "Viajantes", colunas: COLS_PASS, linhas: linhasPassageiros(exId) }] };
}

/* =========================================================
   EMBARQUE (leitura do QR Code da passagem)
========================================================= */
function viewEmbarque() {
  const sel = seletorExcursao();
  if (!sel) return semExcursao("Embarque", "fa-qrcode");
  conferencia ||= criarConferencia({ S, $, esc, fData, DOCS, toolbar, tbBtn, toast, falha, abrirModal, fecharModal, statusPag, rotuloPoltrona,
    usuario: () => ({ nome: P.nome || P.empresa || U.email, uid: U.uid }),
    gravarLeitura: (exId, vid, dados) => set(push(ref(db, `viajantes/${dono(exId)}/${exId}/${vid}/leituras`)), dados),
    salvarConferencia: (exId, dados) => set(ref(db, `excursoes/${dono(exId)}/${exId}/conferencia`), dados) });
  conferencia.tela(sel);
  ligarSeletor();
}

/* Certidões guardadas no banco, fora do alcance do navegador (só passam pelo servidor, com o login) */
async function certidaoGet(exId, extra = "") {
  const r = await fetch(`/api/site-imagem?certidao=1&e=${encodeURIComponent(exId)}&own=${encodeURIComponent(dono(exId))}${extra}`,
    { headers: { Authorization: `Bearer ${await auth.currentUser.getIdToken()}` } });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).erro || "Não foi possível abrir as certidões.");
  return r;
}
const certidoesDe = async (exId) => (await certidaoGet(exId)).json();
const certidaoBlob = async (exId, id) => (await certidaoGet(exId, `&id=${encodeURIComponent(id)}`)).blob();
/** Abre a imagem para o PDF: dados em base64 e o tamanho real */
async function fotoParaPdf(blob) {
  const bmp = await createImageBitmap(blob);
  const dados = await new Promise((ok, erro) => { const l = new FileReader(); l.onload = () => ok(l.result); l.onerror = erro; l.readAsDataURL(blob); });
  const t = { dados, w: bmp.width, h: bmp.height };
  bmp.close();
  return t;
}
/** Certidões da excursão para o PDF. Quem ficou sem foto aparece na lista "faltam", nunca é pulado em silêncio. */
async function certidoesParaPdf(exId) {
  const { certidoes } = await certidoesDe(exId).catch((e) => { console.warn("certidões", e); return { certidoes: null }; });
  if (!certidoes) { toast("O PDF saiu sem as certidões: não foi possível buscá-las agora.", "erro"); return { fotos: [], faltam: ["Não foi possível buscar as certidões ao gerar este PDF. Gere de novo."] }; }
  const porViajante = new Map(certidoes.map((c) => [c.vid, c]));
  const viaj = viajantesEx(exId), fotos = [], faltam = [];
  for (let i = 0; i < viaj.length; i += 4) {
    await Promise.all(viaj.slice(i, i + 4).map(async ([pid, p], j) => {
      const c = porViajante.get(pid), pos = i + j;
      if (!c) { if (p.docTipo === "CERTIDAO") faltam.push(`${p.nome}: foto não enviada`); return; }
      const legenda = `${p.nome}${p.colo ? " (colo)" : ` (poltrona ${rotuloPoltrona(exId, pid)})`}`;
      try { fotos.push({ pos, legenda, ...(await fotoParaPdf(await certidaoBlob(exId, c.id))) }); }
      catch { faltam.push(`${p.nome}: não foi possível abrir a foto`); }
    }));
  }
  return { fotos: fotos.sort((a, b) => a.pos - b.pos), faltam };
}

/** Encerra a compra online no servidor (cancela/apaga no Asaas, libera poltronas, tira os viajantes dela) */
async function encerrarCompraOnline(pedidoId) {
  const r = await fetch("/api/pedido-cancelar", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await auth.currentUser.getIdToken()}` },
    body: JSON.stringify({ pedido: pedidoId, excluir: true }) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok && r.status !== 404) throw new Error(d.erro || "Não foi possível cancelar a compra no Asaas.");
  return d;
}
/** Excluir viajante (Viajantes e Financeiro). Se veio de compra online, a compra inteira é encerrada também no Asaas. */
function excluirViajante(exId, pid) {
  const own = dono(exId), p = S.viajantes[exId]?.[pid];
  if (!p) return;
  if (p.origem === "venda" && p.pedido) {
    const juntos = viajantesEx(exId).filter(([, x]) => x.pedido === p.pedido).map(([, x]) => x.nome);
    return confirmar(`<strong>${esc(p.nome)}</strong> veio de uma <strong>compra online</strong>${juntos.length > 1 ? ` com ${juntos.length} viajantes (${juntos.map(esc).join(", ")})` : ""}.
      <br><br>Excluir vai <strong>cancelar a cobrança no Asaas</strong> (as parcelas ainda não pagas), liberar as poltronas e tirar ${juntos.length > 1 ? "todos eles" : "o viajante"} da lista. O cliente deixa de ver a fatura em aberto.
      <br><small class="muted">Se algo já foi pago, o estorno continua sendo feito pelo Asaas.</small>`, async () => {
      try {
        const d = await encerrarCompraOnline(p.pedido);
        toast(d.pagoCent ? `Compra encerrada. Já tinham sido pagos ${brl(R.reais(d.pagoCent))} — estorne pelo Asaas se for devolver.` : "Compra cancelada no sistema e no Asaas", d.pagoCent ? "erro" : "ok");
      } catch (e) { falha(e); }
    }, "Excluir e cancelar no Asaas");
  }
  confirmar(`Excluir o viajante <strong>${esc(p.nome)}</strong>?`, async () => {
    const upd = { [`viajantes/${own}/${exId}/${pid}`]: null };
    const pos = poltronaDe(exId, pid);
    if (pos) upd[`poltronas/${own}/${exId}/${pos.vk}/${pos.n}`] = null;
    await update(ref(db), upd);
    if (p.docTipo === "CERTIDAO") auth.currentUser.getIdToken().then((t) => apiCertidao({ acao: "remover", e: exId, own, vid: pid }, t)).catch((e) => console.warn("certidão", e));
    toast("Viajante excluído");
  });
}

function formViajante(exId, pid = null) {
  const own = dono(exId);
  const p = pid ? S.viajantes[exId][pid] : {};
  const ex = S.excursoes[exId] || {};
  const opcsEx = R.opcionaisDe(ex);
  const somaOpc = (ids) => R.reais(R.opcionaisCent(ex, ids));
  const opcMarcados = () => $$("#pOpcs [data-opc-id]:checked").map((c) => c.dataset.opcId);
  let certNova = "", certEnviando = false;
  const salvar = async (continuar) => {
    const f = $("#fPass");
    if (!f.reportValidity()) return;
    const d = lerForm(f);
    const dados = { nome: d.nome, docTipo: d.docTipo, docNumero: d.docNumero, telefone: d.telefone, idade: d.idade === "" ? null : (parseInt(d.idade, 10) || 0), colo: !!d.colo,
      valor: num(d.valor), formaPagamento: d.formaPagamento || null, obs: d.obs || null };
    // guia: não paga (valor zero) e ocupa poltrona; no máximo MAX_GUIAS_VEICULO por veículo
    const guia = !!d.guia && p.origem !== "venda";
    if (p.origem !== "venda") dados.guia = guia || null;
    if (guia) {
      Object.assign(dados, { valor: 0, colo: false, formaPagamento: null });
      const pos = pid && poltronaDe(exId, pid);
      if (pos && R.guiasNoVeiculo(S.poltronas[exId]?.[pos.vk], S.viajantes[exId], pid) >= R.MAX_GUIAS_VEICULO) {
        return toast(`Este veículo já tem ${R.MAX_GUIAS_VEICULO} guias. Mude ${esc(d.nome.split(" ")[0])} de veículo antes de marcar como guia.`, "erro");
      }
    }
    if ((opcsEx.length || p.opcionais) && !(p.origem === "venda" && p.pedido)) {   // compra online: só pelo Financeiro (ajusta o Asaas)
      // opcionais escolhidos (guarda título e valor); os que a agência já tirou da excursão continuam como estavam
      const atuais = Object.fromEntries(Object.entries(p.opcionais || {}).filter(([oid]) => !opcsEx.some((o) => o.id === oid)));
      const todos = { ...atuais, ...(R.opcionaisRegistro(ex, opcMarcados()) || {}) };
      dados.opcionais = Object.keys(todos).length ? todos : null;
    }
    try {
      if (certEnviando) return toast("Aguarde terminar o envio da foto.", "erro");
      let vid = pid;
      if (pid) await update(ref(db, `viajantes/${own}/${exId}/${pid}`), dados);
      else { const novo = push(ref(db, `viajantes/${own}/${exId}`)); vid = novo.key; await set(novo, { ...dados, criadoEm: Date.now() }); }
      if (certNova && dados.docTipo === "CERTIDAO") {
        await apiCertidao({ acao: "anexar", e: exId, own, vid, base64: certNova }, await auth.currentUser.getIdToken())
          .catch((e) => toast(`Viajante salvo, mas a foto da certidão não foi enviada: ${e.message}`, "erro"));
        certNova = "";
      }
      if (dados.colo && pid) { const pos = poltronaDe(exId, pid); if (pos) await remove(ref(db, `poltronas/${own}/${exId}/${pos.vk}/${pos.n}`)); }
      toast(pid ? "Viajante atualizado" : "Viajante cadastrado");
      if (continuar) { f.reset(); f.elements.nome.focus(); } else fecharModal();
    } catch (e) { falha(e); }
  };
  const botoes = [{ html: "Cancelar", acao: fecharModal }];
  if (!pid) botoes.push({ html: `<i class="fa-solid fa-repeat"></i> Salvar e cadastrar outro`, acao: () => salvar(true) });
  botoes.push({ html: `<i class="fa-solid fa-floppy-disk"></i> Salvar`, classe: "btn-primary", acao: () => salvar(false) });
  abrirModal(pid ? "Editar viajante" : "Cadastrar viajante", `
    <form id="fPass" class="form-grid">
      <label class="span2">Nome completo<input name="nome" required value="${esc(p.nome)}" autocomplete="off"></label>
      <label>Tipo de documento<select name="docTipo" id="pDoc">${Object.entries(DOCS).map(([k, n]) => `<option value="${k}" ${k === p.docTipo ? "selected" : ""}>${n}</option>`).join("")}</select></label>
      <label>Número do documento<input name="docNumero" required value="${esc(p.docNumero)}"></label>
      <div class="span2 hidden" id="pCert">${htmlFoto()}<button type="button" class="link-btn hidden" id="pCertVer">Ver a certidão salva</button></div>
      <label>Telefone<input name="telefone" data-mask="tel" inputmode="tel" required value="${esc(p.telefone)}" placeholder="(32) 99999-9999"></label>
      <label>Idade<input type="number" min="0" max="120" name="idade" id="pIdade" value="${esc(p.idade)}"></label>
      <label class="check span2"><input type="checkbox" name="colo" id="pColo" ${p.colo ? "checked" : ""}> Criança de colo (não ocupa poltrona)</label>
      <label class="check span2" title="${p.origem === "venda" ? "Compra online não pode virar guia" : ""}"><input type="checkbox" name="guia" id="pGuia" ${p.guia ? "checked" : ""} ${p.origem === "venda" ? "disabled" : ""}> <span><i class="fa-solid fa-flag"></i> Guia — isento de pagamento <small class="muted">(até ${R.MAX_GUIAS_VEICULO} por veículo)</small></span></label>
      ${opcsEx.length ? `<div class="span2 opc-escolha" id="pOpcs"><span><i class="fa-solid fa-square-plus"></i> Opcionais</span>
        ${p.origem === "venda" && p.pedido ? `<small class="muted">Compra online: para acrescentar ou tirar opcionais use o botão <i class="fa-solid fa-square-plus"></i> no <strong>Financeiro</strong> (ele ajusta a cobrança no Asaas).</small>` : ""}
        ${opcsEx.map((o) => `<label class="check"><input type="checkbox" data-opc-id="${esc(o.id)}" ${p.opcionais?.[o.id] ? "checked" : ""} ${p.origem === "venda" && p.pedido ? "disabled" : ""}> ${esc(o.titulo)} <small class="muted">+ ${brl(R.reais(o.valorCent))}</small></label>`).join("")}</div>` : ""}
      <label>Valor a pagar (R$)<input type="number" step="0.01" min="0" name="valor" id="pValor" value="${esc(p.valor ?? valorPadrao(exId, !!p.colo, p.idade))}"></label>
      <label>Forma de pagamento<select name="formaPagamento"><option value="">—</option>${FORMAS.concat(p.formaPagamento && !FORMAS.includes(p.formaPagamento) ? [p.formaPagamento] : []).map((x) => `<option ${x === p.formaPagamento ? "selected" : ""}>${esc(x)}</option>`).join("")}</select></label>
      <label class="span2">Observação<input name="obs" value="${esc(p.obs)}" placeholder="Ex.: guia, poltrona preferida..."></label>
    </form>`, botoes);
  let valorMexido = !!pid;
  $("#pValor").addEventListener("input", () => { valorMexido = true; });
  const ehGuia = () => !!$("#pGuia")?.checked;
  const recalc = () => { if (ehGuia()) { $("#pValor").value = 0; return; } if (!valorMexido) $("#pValor").value = arred(valorPadrao(exId, $("#pColo").checked, $("#pIdade").value) + somaOpc(opcMarcados())); };
  const verGuia = () => {
    const g = ehGuia();
    $("#pValor").readOnly = g;
    $("#pValor").title = g ? "Guia é isento de pagamento" : "";
    if (g) { $("#pColo").checked = false; $("#pValor").value = 0; }
  };
  $("#pGuia").addEventListener("change", () => { if (!ehGuia()) valorMexido = false; verGuia(); recalc(); });
  verGuia();
  // marcar/desmarcar um opcional soma/tira o valor dele do "Valor a pagar"
  $$("#pOpcs [data-opc-id]").forEach((c) => c.addEventListener("change", () => {
    const o = opcsEx.find((x) => x.id === c.dataset.opcId);
    if (ehGuia()) return;   // guia não paga nem os opcionais
    $("#pValor").value = arred(num($("#pValor").value) + (c.checked ? 1 : -1) * R.reais(o.valorCent));
  }));
  $("#pColo").addEventListener("change", () => { if ($("#pColo").checked && ehGuia()) { $("#pGuia").checked = false; verGuia(); } recalc(); });
  $("#pIdade").addEventListener("input", recalc);
  const sug = () => { if (!pid && $("#pIdade").value !== "" && num($("#pIdade").value) <= 5 && $("#pDoc").value === "CERTIDAO") { $("#pColo").checked = true; if (!valorMexido) $("#pValor").value = arred(valorPadrao(exId, true) + somaOpc(opcMarcados())); } };
  $("#pIdade").addEventListener("change", sug);
  $("#pDoc").addEventListener("change", sug);
  const verCert = () => $("#pCert").classList.toggle("hidden", $("#pDoc").value !== "CERTIDAO");
  $("#pDoc").addEventListener("change", verCert); verCert();
  ligarFoto($("#pCert .cert-foto"), async (dados) => {
    certEnviando = true;
    try {
      if (!pid) { certNova = dados; return "Foto pronta. Ela será enviada quando você salvar."; }
      await apiCertidao({ acao: "anexar", e: exId, own, vid: pid, base64: dados }, await auth.currentUser.getIdToken());
    } finally { certEnviando = false; }
  });
  if (pid) certidoesDe(exId).then(async ({ certidoes }) => {
    const c = certidoes.find((x) => x.vid === pid), bt = $("#pCertVer");
    if (!c || !bt) return;
    bt.classList.remove("hidden");
    bt.addEventListener("click", async () => {
      const aba = window.open("", "_blank"); // abre antes da espera, senão o celular bloqueia a nova aba
      try { const u = URL.createObjectURL(await certidaoBlob(exId, c.id)); aba.location = u; setTimeout(() => URL.revokeObjectURL(u), 60000); } catch (e) { aba?.close(); falha(e); }
    });
  }).catch(() => {});
  $("#fPass").addEventListener("submit", (e) => { e.preventDefault(); salvar(!pid); });
}

/* =========================================================
   POLTRONAS
========================================================= */
function nomesPorPoltrona(exId, vk) {
  const nomes = {};
  Object.entries((S.poltronas[exId] || {})[vk] || {}).forEach(([n, pid]) => { const p = S.viajantes[exId]?.[pid]; if (p) nomes[n] = p.nome; });
  return nomes;
}

function viewPoltronas() {
  const sel = seletorExcursao();
  if (!sel) return semExcursao("Poltronas", "fa-couch");
  const exId = S.exSel, ex = S.excursoes[exId], own = dono(exId);
  const vs = veiculosDe(ex);
  if (!S.veicSel || !ex.veiculos?.[S.veicSel]) S.veicSel = vs[0]?.[0];
  const vk = S.veicSel, v = ex.veiculos[vk], vv = veic(v.tipo);
  // com mais de um veículo, o link do cliente é só do veículo da aba escolhida
  const nomeVeicLink = vs.length > 1 ? `Veículo ${vs.findIndex(([k]) => k === vk) + 1}` : "";
  const linkPolt = urlPoltrona(exId, vs.length > 1 ? vk : ""), linkPag = urlVenda(exId, vs.length > 1 ? vk : "");
  const mapa = (S.poltronas[exId] || {})[vk] || {};
  const pessoas = ocupantes(exId);
  const nomes = Object.fromEntries(pessoas.map(([id, p]) => [id, p.nome]));
  const totalSent = pessoas.filter(([id]) => poltronaDe(exId, id)).length;
  const filtrados = pessoas.filter(([, p]) => p.nome.toLowerCase().includes(S.busca.toLowerCase()));

  const seat = (n) => {
    const pid = mapa[n], nome = pid ? (nomes[pid] || "?") : "";
    return `<div class="seat ${pid ? "ocupada" : ""} ${pid && pid === S.passSel ? "sel" : ""}" data-seat="${n}" ${pid ? `draggable="true" data-pid="${pid}"` : ""} title="${esc(nome || "Poltrona " + n + " livre")}">
      <span class="sn">${n}</span>${pid ? `<span class="snome">${esc(nome.split(" ")[0])}</span><button class="seat-x" data-x="${n}" title="Liberar">×</button>` : ""}</div>`;
  };
  const bus = htmlOnibus(R.plantaVeiculo(v.tipo, vv.cap), seat, vv.cap);
  const numerada = Array.from({ length: vv.cap }, (_, i) => i + 1).map((n) => `<li><span>${n}</span>${mapa[n] && nomes[mapa[n]] ? nomeZap(mapa[n], nomes[mapa[n]]) : ""}</li>`).join("");

  $("#workspace").innerHTML = `
  <section class="panel">
    ${toolbar("Montagem de poltronas", "fa-couch",
      tbBtn("btnAuto", "fa-wand-magic-sparkles", "Distribuir") + tbBtn("btnLimpar", "fa-eraser", "Limpar veículo") + tbBtn("btnEmbarque", "fa-location-dot", "Embarque do veículo") +
      tbBtn("btnVeicExtra", "fa-plus", "Inserir veículo", "tool-accent") + tbBtn("btnPrint", "fa-print", "Imprimir") + tbBtn("btnDocx", "fa-file-word", "DOCX", "tool-docx"))}
    <div class="subbar">${sel}
      <div class="lotacao"><div class="lot-txt"><strong>${totalSent}</strong> de <strong>${pessoas.length}</strong> viajantes posicionados · capacidade total ${capacidadeEx(ex)}</div></div>
    </div>
    <div class="link-polt no-print">
      <i class="fa-solid fa-chair"></i>
      <span>${nomeVeicLink ? `Link do ${nomeVeicLink} para` : "Link para"} o cliente escolher a poltrona (nome e RG, sem pagamento):
        <a href="${esc(linkPolt)}" target="_blank" rel="noopener">${esc(linkPolt.replace(/^https?:\/\//, ""))}</a></span>
      <button type="button" class="btn btn-light btn-sm" id="btnCopiarPoltLink"><i class="fa-solid fa-copy"></i> Copiar</button>
      <a class="btn btn-wpp btn-sm" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(`Escolha sua poltrona ${nomeVeicLink ? `no ${nomeVeicLink} ` : ""}para a excursão *${ex.destino || ""}* (${fData(ex.dataSaida)}):\n${linkPolt}`)}"><i class="fa-brands fa-whatsapp"></i> WhatsApp</a>
      ${ex.linkAtivo === false ? `<span class="pill pill-red" title="Reabra as inscrições em Link de inscrição">inscrições encerradas</span>` : ""}
    </div>
    ${ex.venda?.ativa ? `<div class="link-polt no-print">
      <i class="fa-solid fa-credit-card"></i>
      <span>${nomeVeicLink ? `Link de pagamento do ${nomeVeicLink}` : "Link de pagamento"} (cartão, Pix ou boleto):
        <a href="${esc(linkPag)}" target="_blank" rel="noopener">${esc(linkPag.replace(/^https?:\/\//, ""))}</a></span>
      <button type="button" class="btn btn-light btn-sm" id="btnCopiarPagLink"><i class="fa-solid fa-copy"></i> Copiar</button>
      <a class="btn btn-wpp btn-sm" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(`Garanta sua vaga ${nomeVeicLink ? `no ${nomeVeicLink} ` : ""}da excursão *${ex.destino || ""}* (${fData(ex.dataSaida)}):\n${linkPag}`)}"><i class="fa-brands fa-whatsapp"></i> WhatsApp</a>
    </div>` : ""}
    ${pessoas.length > capacidadeEx(ex) ? `<div class="alerta"><i class="fa-solid fa-triangle-exclamation"></i> Há ${pessoas.length - capacidadeEx(ex)} viajante(s) sem lugar. Insira mais um veículo.
      <button class="btn btn-primary btn-sm" id="btnVeicExtra2"><i class="fa-solid fa-plus"></i> Inserir mais um veículo</button></div>` : ""}
    <div class="veic-tabs">${vs.map(([k, x], i) => {
      const ocup = Object.keys((S.poltronas[exId] || {})[k] || {}).length;
      const emb = R.embarqueDe(x);
      return `<button class="vtab ${k === vk ? "active" : ""}" data-vk="${k}" ${emb ? `title="${esc(R.textoEmbarque(emb))} · só CEP ${esc(emb.ceps.join(", "))}"` : ""}><i class="fa-solid ${veic(x.tipo).icone}"></i> Veículo ${i + 1} · ${esc(veic(x.tipo).nome)}${emb ? ` <em class="vtab-emb"><i class="fa-solid fa-location-dot"></i> ${esc(emb.cidade || "embarque")}${emb.hora ? ` · ${esc(emb.hora)}` : ""}</em>` : ""} <span class="pill">${ocup}/${veic(x.tipo).cap}</span></button>`;
    }).join("")}
      ${vs.length > 1 ? `<button class="vtab vtab-del" id="btnDelVeic" title="Remover este veículo"><i class="fa-solid fa-trash"></i></button>` : ""}</div>
    <div class="polt-layout">
      <aside class="pass-list no-print">
        <h4><i class="fa-solid fa-users"></i> Viajantes <small>arraste ou toque e escolha a poltrona</small></h4>
        <input type="search" id="busca" placeholder="Buscar nome..." value="${esc(S.busca)}">
        <div class="pass-scroll">
          ${filtrados.length ? filtrados.map(([id, p]) => {
            const pos = poltronaDe(exId, id);
            return `<div class="pass ${pos ? "posto" : ""} ${S.passSel === id ? "sel" : ""}" draggable="true" data-pid="${id}">
              <i class="fa-solid fa-user"></i><span>${nomeZap(id, p.nome)}</span>${pos ? `<em>${esc(rotuloPoltrona(exId, id))}</em>` : ""}</div>`;
          }).join("") : `<p class="vazio">${pessoas.length ? "Nenhum resultado." : "Cadastre viajantes primeiro."}</p>`}
        </div>
      </aside>
      <div class="print-area">
        <div class="print-title">MAPA DAS POLTRONAS<br><span>${esc(vv.nome.toUpperCase())}</span></div>
        <div class="print-sub">${esc(ex.destino)} · ${fData(ex.dataSaida)} ${esc(ex.horaSaida || "")}${vs.length > 1 ? ` · Veículo ${vs.findIndex(([k]) => k === vk) + 1}` : ""}</div>
        <div class="map-wrap">${bus}<ol class="numerada">${numerada}</ol></div>
      </div>
    </div>
  </section>`;

  ligarSeletor();
  const base = `poltronas/${own}/${exId}`;
  // poltrona leito (Double Decker 60, piso inferior): + R$ 20 no valor de quem senta nela.
  // Compras online ficam como estão (o valor já foi cobrado no Asaas).
  const ajusteLeito = (upd, pid, de, para) => {
    const p = S.viajantes[exId]?.[pid];
    if (!p || p.origem === "venda" || p.colo || p.guia) return;   // guia continua isento
    const tipo = (a) => ex.veiculos?.[a?.vk]?.tipo;
    const dif = R.extraPoltronaCent(tipo(para), para?.n) - R.extraPoltronaCent(tipo(de), de?.n);
    if (dif) upd[`viajantes/${own}/${exId}/${pid}/valor`] = R.reais(R.centavos(p.valor) + dif);
  };
  const salvarPos = async (pid, n) => {
    const upd = {};
    const ant = poltronaDe(exId, pid);
    if (S.viajantes[exId]?.[pid]?.guia && ant?.vk !== vk && R.guiasNoVeiculo(mapa, S.viajantes[exId], pid) >= R.MAX_GUIAS_VEICULO) {
      S.passSel = null; render();
      return toast(`Este veículo já tem ${R.MAX_GUIAS_VEICULO} guias (limite por veículo).`, "erro");
    }
    if (ant) upd[`${base}/${ant.vk}/${ant.n}`] = null;
    upd[`${base}/${vk}/${n}`] = pid;
    ajusteLeito(upd, pid, ant, { vk, n });
    S.passSel = null;
    try { await update(ref(db), upd); } catch (e) { falha(e); }
  };
  $("#busca").addEventListener("input", (e) => {
    S.busca = e.target.value; const pos = e.target.selectionStart; render();
    const b = $("#busca"); b.focus(); b.setSelectionRange(pos, pos);
  });
  $$(".vtab[data-vk]").forEach((b) => b.addEventListener("click", () => { S.veicSel = b.dataset.vk; render(); }));
  $$(".pass").forEach((el) => {
    el.addEventListener("click", () => { S.passSel = S.passSel === el.dataset.pid ? null : el.dataset.pid; render(); });
    el.addEventListener("dragstart", (e) => { e.dataTransfer.setData("text/plain", el.dataset.pid); });
  });
  $$(".seat").forEach((el) => {
    el.addEventListener("click", (e) => {
      if (e.target.closest(".seat-x")) return;
      const n = el.dataset.seat, ocup = mapa[n];
      if (S.passSel) { if (ocup !== S.passSel) salvarPos(S.passSel, n); else { S.passSel = null; render(); } }
      else if (ocup) { S.passSel = ocup; render(); }
    });
    if (el.dataset.pid) el.addEventListener("dragstart", (e) => e.dataTransfer.setData("text/plain", el.dataset.pid));
    el.addEventListener("dragover", (e) => { e.preventDefault(); el.classList.add("over"); });
    el.addEventListener("dragleave", () => el.classList.remove("over"));
    el.addEventListener("drop", (e) => { e.preventDefault(); el.classList.remove("over"); const pid = e.dataTransfer.getData("text/plain"); if (pid) salvarPos(pid, el.dataset.seat); });
  });
  $$(".seat-x").forEach((b) => b.addEventListener("click", async () => {
    const n = b.dataset.x, upd = { [`${base}/${vk}/${n}`]: null };
    ajusteLeito(upd, mapa[n], { vk, n }, null);
    try { await update(ref(db), upd); } catch (e) { falha(e); }
  }));
  $("#btnAuto").onclick = async () => {
    const livres = pessoas.filter(([id]) => !poltronaDe(exId, id)).map(([id]) => id);
    if (!livres.length) return toast("Todos os viajantes já estão posicionados.");
    const upd = {};
    // ônibus com embarque próprio (ex.: Descoberto) só recebe quem tem CEP da cidade dele; quem é de lá vai primeiro para ele
    const cepViaj = (pid) => { const p = S.viajantes[exId]?.[pid]; return p?.cep || p?.endereco?.cep || ""; };
    const ordemVs = [...vs].sort(([, a], [, b]) => Number(!!R.embarqueDe(b)) - Number(!!R.embarqueDe(a)));
    const guias = {};   // guias por veículo (no máximo R.MAX_GUIAS_VEICULO)
    const ehGuiaV = (pid) => S.viajantes[exId]?.[pid]?.guia === true;
    const colocar = (k, x, pode) => {
      const m = (S.poltronas[exId] || {})[k] || {};
      if (guias[k] === undefined) guias[k] = R.guiasNoVeiculo(m, S.viajantes[exId]);
      for (let n = 1; n <= veic(x.tipo).cap; n++) {
        if (m[n] || upd[`${base}/${k}/${n}`]) continue;
        const idx = livres.findIndex((pid) => pode(pid) && (!ehGuiaV(pid) || guias[k] < R.MAX_GUIAS_VEICULO));
        if (idx < 0) break;
        const pid = livres.splice(idx, 1)[0];
        if (ehGuiaV(pid)) guias[k]++;
        upd[`${base}/${k}/${n}`] = pid; ajusteLeito(upd, pid, null, { vk: k, n });
      }
    };
    // primeiro quem tem veículo certo pelo CEP (Descoberto vai para o veículo 2); depois os demais
    const lista = vs.map(([id, x]) => ({ ...x, id }));
    ordemVs.forEach(([k, x]) => colocar(k, x, (pid) => R.veiculoDoCep(lista, cepViaj(pid))?.id === k));
    ordemVs.forEach(([k, x]) => colocar(k, x, (pid) => R.veiculoLiberado(lista, { ...x, id: k }, cepViaj(pid))));
    try { await update(ref(db), upd); toast(livres.length ? `${livres.length} viajante(s) ficaram sem lugar` : "Viajantes distribuídos", livres.length ? "erro" : "ok"); } catch (e) { falha(e); }
  };
  $("#btnLimpar").onclick = () => confirmar("Liberar todas as poltronas deste veículo?", async () => {
    const upd = { [`${base}/${vk}`]: null };
    Object.entries(mapa).forEach(([n, pid]) => { if (pid) ajusteLeito(upd, pid, { vk, n }, null); });
    await update(ref(db), upd); toast("Veículo liberado");
  }, "Limpar");
  $("#btnVeicExtra").onclick = () => formVeiculoExtra(exId);
  if ($("#btnVeicExtra2")) $("#btnVeicExtra2").onclick = () => formVeiculoExtra(exId);
  $("#btnEmbarque").onclick = () => formEmbarque(exId, vk);
  $("#btnPrint").onclick = () => window.print();
  $("#btnCopiarPoltLink").onclick = async () => {
    try { await navigator.clipboard.writeText(linkPolt); } catch { /* sem área de transferência */ }
    toast(nomeVeicLink ? `Link do ${nomeVeicLink} copiado` : "Link da escolha de poltrona copiado");
  };
  if ($("#btnCopiarPagLink")) $("#btnCopiarPagLink").onclick = async () => {
    try { await navigator.clipboard.writeText(linkPag); } catch { /* sem área de transferência */ }
    toast(nomeVeicLink ? `Link de pagamento do ${nomeVeicLink} copiado` : "Link de pagamento copiado");
  };
  if ($("#btnDelVeic")) $("#btnDelVeic").onclick = () => confirmar(`Remover o veículo <strong>${esc(vv.nome)}</strong> desta excursão? As poltronas dele serão liberadas.`, async () => {
    await update(ref(db), { [`excursoes/${own}/${exId}/veiculos/${vk}`]: null, [`${base}/${vk}`]: null });
    S.veicSel = null; toast("Veículo removido");
  }, "Remover");

  // exportação: uma aba/página por veículo + lista completa
  const titulo = `Poltronas ${ex.destino} ${fData(ex.dataSaida)}`;
  const sub = `${tituloEx(ex)}${ex.horaSaida ? " às " + ex.horaSaida : ""}${ex.localSaida ? " · Saída: " + ex.localSaida : ""}${R.saidasDe(ex).map((s) => " · Outra saída: " + R.textoSaida(s)).join("")}`;
  const porVeiculo = vs.map(([k, x], i) => {
    const nm = nomesPorPoltrona(exId, k), cap = veic(x.tipo).cap;
    return { k, i, x, nm, cap };
  });
  S.exportar = {
    titulo, sub,
    sheets: [
      ...porVeiculo.map(({ i, x, nm, cap, k }) => ({ nome: `Veículo ${i + 1} ${veic(x.tipo).nome.replace(" lugares", "")}`, colunas: ["Poltrona", "Nome", "Documento", "Telefone", "Idade"],
        linhas: Array.from({ length: cap }, (_, j) => { const n = j + 1, pid = ((S.poltronas[exId] || {})[k] || {})[n], p = pid ? S.viajantes[exId]?.[pid] : null;
          return [n, p?.nome || "", p ? `${DOCS[p.docTipo] || p.docTipo} ${p.docNumero}` : "", p?.telefone || "", p?.idade ?? ""]; }) })),
      { nome: "Todos os viajantes", colunas: COLS_POLT, linhas: linhasPoltronas(exId) }
    ],
    pdf: async () => baixarPDFPoltronas(titulo, sub,
      porVeiculo.map(({ i, x, nm, cap }) => ({ titulo: `${vs.length > 1 ? `Veículo ${i + 1} · ` : ""}${veic(x.tipo).nome}${R.embarqueDe(x) ? ` · ${R.textoEmbarque(R.embarqueDe(x))}` : ""}`, cap, planta: R.plantaVeiculo(x.tipo, cap), nomes: nm })),
      { colunas: COLS_POLT, linhas: linhasPoltronas(exId) }, await certidoesParaPdf(exId))
  };
  // Word só com poltrona e nome do ocupante (uma página por veículo)
  $("#btnDocx").onclick = () => {
    try {
      baixarDOCXPoltronas(titulo, ex.horaSaida ? `Saída às ${ex.horaSaida}` : "",
        porVeiculo.map(({ i, x, nm, cap }) => ({ titulo: vs.length > 1 ? `Veículo ${i + 1} · ${veic(x.tipo).nome}` : veic(x.tipo).nome, cap, nomes: nm })),
        nomeArquivo(titulo));
    } catch (e) { falha(e); }
  };
}

/* =========================================================
   VIAGENS (transporte / fretamento)
========================================================= */
function viewViagens() {
  const lista = ordenar(S.viagens, "dataSaida").reverse();
  $("#workspace").innerHTML = `
  <section class="panel">
    ${toolbar(ehAdmin() ? "Viagens de todas as transportadoras" : "Viagens / orçamentos", "fa-bus", tbBtn("btnNovaVg", "fa-plus", "Cadastrar viagem", "tool-accent"))}
    ${lista.length ? `<div class="table-wrap"><table class="grid">
      <thead><tr><th>Saída</th><th>Retorno</th><th>Destino</th>${ehAdmin() ? "<th>Transportadora</th>" : ""}<th>Agência</th><th>Veículo</th><th>Motorista</th><th>Valor final</th><th></th></tr></thead>
      <tbody>${lista.map(([id, v]) => `<tr>
        <td>${fData(v.dataSaida)} ${esc(v.horaSaida || "")}</td>
        <td>${fData(v.dataRetorno)} ${esc(v.horaRetorno || "")}</td>
        <td><strong>${esc(v.destino)}</strong></td>
        ${ehAdmin() ? `<td>${esc(v.transportadoraNome || "—")}</td>` : ""}
        <td>${esc(v.agenciaNome || "—")}</td>
        <td>${esc(veic(v.tipoVeiculo).nome)}${v.veiculo ? `<br><small class="muted">${esc(v.veiculo)}</small>` : ""}</td>
        <td>${esc(v.motorista)}</td>
        <td><strong class="money">${brl(v.valorFinal)}</strong></td>
        <td class="acoes">
          <button class="ic" title="Ver" data-a="ver" data-id="${id}"><i class="fa-solid fa-eye"></i></button>
          <button class="ic" title="Editar" data-a="edit" data-id="${id}"><i class="fa-solid fa-pen"></i></button>
          <button class="ic danger" title="Excluir" data-a="del" data-id="${id}"><i class="fa-solid fa-trash"></i></button>
        </td></tr>`).join("")}</tbody></table></div>`
    : `<div class="empty"><i class="fa-solid fa-bus"></i><p>Nenhuma viagem cadastrada ainda.</p></div>`}
  </section>`;
  $("#btnNovaVg").onclick = () => formViagem();
  $$("[data-a]").forEach((b) => b.addEventListener("click", () => {
    const id = b.dataset.id;
    if (b.dataset.a === "ver") detalhes("viagem", id);
    if (b.dataset.a === "edit") formViagem(id);
    if (b.dataset.a === "del") confirmar(`Excluir a viagem para <strong>${esc(S.viagens[id].destino)}</strong>? Ela sairá do calendário da agência.`, async () => { await remove(ref(db, `viagens/${id}`)); toast("Viagem excluída"); });
  }));
  S.exportar = { titulo: "Viagens e orçamentos", sub: `${P.empresa} · ${lista.length} viagem(ns)`,
    sheets: [{ nome: "Viagens", colunas: ["Saída", "Retorno", "Destino", "Transportadora", "Agência", "Veículo", "Placa", "Motorista", "Chofer", "Diesel", "Gastos", "Custo", "Margem %", "Lucro", "Valor final"],
      linhas: lista.map(([, v]) => [`${fData(v.dataSaida)} ${v.horaSaida || ""}`, `${fData(v.dataRetorno)} ${v.horaRetorno || ""}`, v.destino, v.transportadoraNome || "", v.agenciaNome || "", veic(v.tipoVeiculo).nome, v.veiculo || "", v.motorista,
        brl(v.valorChofer), brl(v.valorDiesel), brl(v.gastosAdicionais), brl(v.custoTotal), num(v.margem), brl(v.valorLucro), brl(v.valorFinal)]) }] };
}

function transportadoras() {
  return ordenar(Object.fromEntries(Object.entries(S.usuarios).filter(([, u]) => u.tipo === "transportadora")), "empresa");
}

function formViagem(id = null, valores = null) {
  const v = id ? S.viagens[id] : {};
  const ags = ordenar(S.agencias, "nome");
  const agSel = v.agenciaUid || (id && v.agenciaNome ? "__outra" : "");
  const trSel = v.transportadoraUid || U.uid;
  abrirModal(id ? "Editar viagem" : "Cadastrar viagem", `
    <form id="fVg" class="form-grid">
      ${ehAdmin() ? `<label class="span2">Empresa de transporte<select name="transportadoraUid" required>
        <option value="${U.uid}" ${trSel === U.uid ? "selected" : ""}>${esc(P.empresa)} (administrador)</option>
        ${transportadoras().map(([uid, t]) => `<option value="${uid}" ${uid === trSel ? "selected" : ""}>${esc(t.empresa)}</option>`).join("")}</select></label>` : ""}
      <label>Agência solicitante<select name="agenciaUid" id="vgAg" required>
        <option value="">Selecione...</option>
        ${ags.map(([uid, a]) => `<option value="${uid}" ${uid === agSel ? "selected" : ""}>${esc(a.nome)}</option>`).join("")}
        <option value="__outra" ${agSel === "__outra" ? "selected" : ""}>Outra (sem conta no sistema)</option>
      </select></label>
      <label id="vgAgNomeWrap" class="${agSel === "__outra" ? "" : "hidden"}">Nome da agência<input name="agenciaNomeLivre" value="${esc(agSel === "__outra" ? v.agenciaNome : "")}"></label>
      <label class="span2">Destino<input name="destino" required value="${esc(v.destino)}"></label>
      <label>Tamanho do veículo<select name="tipoVeiculo" required>${opcoesVeiculo(v.tipoVeiculo || "onibus46")}</select></label>
      <label>Identificação do veículo (placa / prefixo)<input name="veiculo" value="${esc(v.veiculo)}" placeholder="Ex.: ABC-1D23"></label>
      <label class="span2">Motorista<input name="motorista" required value="${esc(v.motorista)}"></label>
      <label>Data de saída<input type="date" name="dataSaida" required value="${esc(v.dataSaida)}"></label>
      <label>Horário de saída<input type="time" name="horaSaida" required value="${esc(v.horaSaida)}"></label>
      <label>Data de retorno<input type="date" name="dataRetorno" required value="${esc(v.dataRetorno)}"></label>
      <label>Horário de retorno<input type="time" name="horaRetorno" required value="${esc(v.horaRetorno)}"></label>
      <div class="section-label span2"><i class="fa-solid fa-calculator"></i> Custos</div>
      <label>Valor do chofer (R$)<input type="number" step="0.01" min="0" name="valorChofer" required value="${esc(v.valorChofer)}"></label>
      <label>Valor do diesel (R$)<input type="number" step="0.01" min="0" name="valorDiesel" required value="${esc(v.valorDiesel)}"></label>
      <label>Gastos adicionais (R$)<input type="number" step="0.01" min="0" name="gastosAdicionais" value="${esc(v.gastosAdicionais ?? 0)}" placeholder="pedágio, estacionamento..."></label>
      <label>Margem de lucro (%)<input type="number" step="0.1" min="0" name="margem" required value="${esc(v.margem)}"></label>
    </form>`, [
    { html: "Cancelar", acao: fecharModal },
    { html: `<i class="fa-solid fa-calculator"></i> Calcular valor final`, classe: "btn-primary", acao: () => calcularViagem(id) }
  ], true);
  const f = $("#fVg");
  if (valores) Object.entries(valores).forEach(([k, val]) => { if (f.elements[k]) f.elements[k].value = val; });
  const togg = () => $("#vgAgNomeWrap").classList.toggle("hidden", $("#vgAg").value !== "__outra");
  $("#vgAg").addEventListener("change", togg);
  togg();
  f.addEventListener("submit", (e) => { e.preventDefault(); calcularViagem(id); });
}

function calcularViagem(id) {
  const f = $("#fVg");
  if (!f.reportValidity()) return;
  const d = lerForm(f);
  if (d.agenciaUid === "__outra" && !d.agenciaNomeLivre) return toast("Informe o nome da agência.", "erro");
  if (d.dataRetorno < d.dataSaida) return toast("O retorno não pode ser antes da saída.", "erro");
  const chofer = num(d.valorChofer), diesel = num(d.valorDiesel), gastos = num(d.gastosAdicionais), margem = num(d.margem);
  const custo = chofer + diesel + gastos;
  const lucro = custo * (margem / 100);
  const final = Math.round((custo + lucro) * 100) / 100;
  const outra = d.agenciaUid === "__outra";
  const trUid = ehAdmin() ? (d.transportadoraUid || U.uid) : U.uid;
  const trNome = trUid === U.uid ? P.empresa : (S.usuarios[trUid]?.empresa || "");
  const dados = {
    transportadoraUid: trUid, transportadoraNome: trNome,
    agenciaUid: outra ? null : d.agenciaUid,
    agenciaNome: outra ? d.agenciaNomeLivre : (S.agencias[d.agenciaUid]?.nome || ""),
    destino: d.destino, tipoVeiculo: d.tipoVeiculo, capacidade: veic(d.tipoVeiculo).cap, veiculo: d.veiculo, motorista: d.motorista,
    dataSaida: d.dataSaida, horaSaida: d.horaSaida, dataRetorno: d.dataRetorno, horaRetorno: d.horaRetorno,
    valorChofer: chofer, valorDiesel: diesel, gastosAdicionais: gastos, margem,
    custoTotal: custo, valorLucro: Math.round(lucro * 100) / 100, valorFinal: final
  };
  abrirModal("Confirmar valor da viagem", `
    <div class="det-head"><i class="fa-solid ${veic(d.tipoVeiculo).icone}"></i><div><strong>${esc(dados.destino)}</strong><small>${esc(veic(d.tipoVeiculo).nome)} · ${fData(d.dataSaida)} a ${fData(d.dataRetorno)}</small></div></div>
    <div class="calc-box">
      ${linha("Chofer", brl(chofer))}${linha("Diesel", brl(diesel))}${linha("Gastos adicionais", brl(gastos))}
      ${linha("Custo total", brl(custo))}${linha(`Margem de lucro (${margem}%)`, brl(lucro))}
      <div class="calc-total big"><span>Valor final</span><strong>${brl(final)}</strong></div>
    </div>
    <p class="muted" style="margin-top:10px">Ao confirmar, o veículo aparece no calendário${dados.agenciaUid ? ` da transportadora e da agência <strong>${esc(dados.agenciaNome)}</strong>` : ""}.</p>`, [
    { html: `<i class="fa-solid fa-arrow-left"></i> Voltar e editar`, acao: () => formViagem(id, d) },
    { html: `<i class="fa-solid fa-check"></i> OK, salvar`, classe: "btn-primary", acao: async () => {
      try {
        if (id) await set(ref(db, `viagens/${id}`), { ...dados, criadoEm: S.viagens[id]?.criadoEm || Date.now(), atualizadoEm: Date.now() });
        else await set(push(ref(db, "viagens")), { ...dados, criadoEm: Date.now() });
        if (dados.agenciaUid) notificar([dados.agenciaUid], { tipo: "viagem", titulo: id ? "Viagem atualizada" : "Novo veículo agendado",
          texto: `${trNome}: ${veic(dados.tipoVeiculo).nome} para ${dados.destino} em ${fData(dados.dataSaida)} às ${dados.horaSaida}. Valor ${brl(dados.valorFinal)}.`, link: "#/calendario" });
        if (ehAdmin()) registrarLog("admin", `${id ? "Editou" : "Criou"} viagem ${dados.destino} (${trNome})`);
        fecharModal();
        toast("Viagem salva e agendada no calendário");
        const [a, m] = d.dataSaida.split("-");
        S.mes = new Date(+a, +m - 1, 1);
        irPara("calendario");
      } catch (e) { falha(e); }
    } }
  ]);
}

/* =========================================================
   ADMIN · USUÁRIOS
========================================================= */
function viewUsuarios() {
  const termo = S.buscaUsuarios.toLowerCase();
  const todos = ordenar(S.usuarios, "nome");
  const lista = todos.filter(([, u]) => !termo || [u.nome, u.empresa, u.email, u.documento, u.whatsapp, u.instagram].join(" ").toLowerCase().includes(termo));
  const cont = (t) => todos.filter(([, u]) => u.tipo === t).length;
  $("#workspace").innerHTML = `
  <section class="panel">
    ${toolbar("Controle de usuários", "fa-user-gear", tbBtn("btnNovoUser", "fa-user-plus", "Adicionar usuário", "tool-accent") + tbBtn("btnIrLogs", "fa-clipboard-list", "Logs"))}
    <div class="subbar">
      <input type="search" id="buscaUser" class="search" placeholder="Buscar por nome, empresa, e-mail, CPF/CNPJ..." value="${esc(S.buscaUsuarios)}">
      <div class="stats-mini">
        <span><strong>${cont("agencia")}</strong> agências</span>
        <span><strong>${cont("transportadora")}</strong> transportadoras</span>
        <span><strong>${todos.filter(([, u]) => u.ativo === false).length}</strong> desativados</span>
      </div>
    </div>
    ${lista.length ? `<div class="table-wrap"><table class="grid">
      <thead><tr><th>Nome</th><th>Agência / empresa</th><th>Instagram</th><th>CPF/CNPJ</th><th>WhatsApp</th><th>E-mail</th><th>Tipo</th><th>Status</th><th>Cadastro</th><th></th></tr></thead>
      <tbody>${lista.map(([uid, u]) => {
        const souEu = uid === U.uid;
        const wpp = soDig(u.whatsapp);
        return `<tr class="${u.ativo === false ? "inativo" : ""}">
        <td><strong>${esc(u.nome)}</strong>${souEu ? ` <span class="pill">você</span>` : ""}</td>
        <td>${esc(u.empresa)}</td>
        <td>${u.instagram ? `<a class="wpp" style="color:#c13584" href="https://instagram.com/${esc(u.instagram)}" target="_blank" rel="noopener"><i class="fa-brands fa-instagram"></i> @${esc(u.instagram)}</a>` : "—"}</td>
        <td>${esc(u.documento || "—")}</td>
        <td>${wpp ? `<a class="wpp" href="https://wa.me/55${wpp}" target="_blank" rel="noopener"><i class="fa-brands fa-whatsapp"></i> ${esc(u.whatsapp)}</a>` : "—"}</td>
        <td>${esc(u.email)}</td>
        <td><span class="pill tipo-${u.tipo}">${esc(TIPO_CURTO[u.tipo] || u.tipo)}</span></td>
        <td>${u.ativo === false ? `<span class="pill pill-red">Desativado</span>` : `<span class="pill pill-green">Ativo</span>`}</td>
        <td>${u.criadoEm ? new Date(u.criadoEm).toLocaleDateString("pt-BR") : "—"}</td>
        <td class="acoes">
          <button class="ic" title="Editar" data-a="edit" data-id="${uid}"><i class="fa-solid fa-pen"></i></button>
          <button class="ic" title="Enviar redefinição de senha" data-a="senha" data-id="${uid}"><i class="fa-solid fa-key"></i></button>
          ${souEu ? "" : `<button class="ic" title="${u.ativo === false ? "Reativar" : "Desativar"}" data-a="ativo" data-id="${uid}"><i class="fa-solid ${u.ativo === false ? "fa-toggle-off" : "fa-toggle-on"}"></i></button>
          <button class="ic danger" title="Remover" data-a="del" data-id="${uid}"><i class="fa-solid fa-trash"></i></button>`}
        </td></tr>`;
      }).join("")}</tbody></table></div>`
    : `<div class="empty"><i class="fa-solid fa-users"></i><p>Nenhum usuário encontrado.</p></div>`}
  </section>`;
  $("#btnNovoUser").onclick = () => formUsuario();
  $("#btnIrLogs").onclick = () => irPara("logs");
  $("#buscaUser").addEventListener("input", (e) => {
    S.buscaUsuarios = e.target.value; const pos = e.target.selectionStart; render();
    const b = $("#buscaUser"); b.focus(); b.setSelectionRange(pos, pos);
  });
  $$("[data-a]").forEach((b) => b.addEventListener("click", () => {
    const uid = b.dataset.id, u = S.usuarios[uid];
    if (b.dataset.a === "edit") formUsuario(uid);
    if (b.dataset.a === "senha") sendPasswordResetEmail(auth, u.email).then(() => { toast("Link de redefinição enviado para " + u.email); registrarLog("admin", `Enviou redefinição de senha para ${u.email}`); }).catch(falha);
    if (b.dataset.a === "ativo") {
      const ativo = u.ativo === false;
      update(ref(db, `usuarios/${uid}`), { ativo }).then(() => { toast(ativo ? "Usuário reativado" : "Usuário desativado"); registrarLog("admin", `${ativo ? "Reativou" : "Desativou"} ${u.email}`); }).catch(falha);
    }
    if (b.dataset.a === "del") confirmar(`Remover o usuário <strong>${esc(u.nome)}</strong> (${esc(u.email)})? Ele perde o acesso ao sistema imediatamente.
      ${u.tipo === "agencia" ? `<label class="check" style="margin-top:12px"><input type="checkbox" name="apagarDados"> Apagar também as excursões, viajantes e poltronas desta agência</label>` : ""}
      ${u.tipo === "transportadora" ? `<label class="check" style="margin-top:12px"><input type="checkbox" name="apagarDados"> Apagar também as viagens desta transportadora</label>` : ""}`, async (extra) => {
      const upd = { [`usuarios/${uid}`]: null, [`agencias/${uid}`]: null, [`bloqueados/${uid}`]: { email: u.email || "", em: Date.now(), por: U.uid } };
      if (u.instagram) upd[`instagram/${u.instagram}`] = null;
      if (extra.apagarDados && u.tipo === "agencia") Object.assign(upd, { [`excursoes/${uid}`]: null, [`viajantes/${uid}`]: null, [`poltronas/${uid}`]: null });
      if (extra.apagarDados && u.tipo === "transportadora") Object.entries(S.viagens).forEach(([id, v]) => { if (v.transportadoraUid === uid) upd[`viagens/${id}`] = null; });
      await update(ref(db), upd);
      registrarLog("admin", `Removeu usuário ${u.email}${extra.apagarDados ? " e seus dados" : ""}`);
      toast("Usuário removido");
    }, "Remover");
  }));
  S.exportar = { titulo: "Usuários do sistema", sub: `${lista.length} usuário(s)`,
    sheets: [{ nome: "Usuários", colunas: ["Nome completo", "Agência / empresa", "Instagram", "CPF/CNPJ", "WhatsApp", "E-mail", "Tipo", "Status", "Cadastro"],
      linhas: lista.map(([, u]) => [u.nome, u.empresa, u.instagram ? "@" + u.instagram : "", u.documento || "", u.whatsapp || "", u.email, TIPOS[u.tipo] || u.tipo, u.ativo === false ? "Desativado" : "Ativo", u.criadoEm ? new Date(u.criadoEm).toLocaleDateString("pt-BR") : ""]) }] };
}

function formUsuario(uid = null) {
  const u = uid ? S.usuarios[uid] : { tipo: "agencia", ativo: true };
  const admin = u.tipo === "admin";
  abrirModal(uid ? "Editar usuário" : "Adicionar usuário", `
    <form id="fUser" class="form-grid">
      <label class="span2">Nome completo<input name="nome" required value="${esc(u.nome)}"></label>
      <label class="span2">Agência / empresa<input name="empresa" required value="${esc(u.empresa)}"></label>
      <label>CPF ou CNPJ<input name="documento" data-mask="doc" inputmode="numeric" ${admin ? "" : "required"} value="${esc(u.documento)}"></label>
      <label>WhatsApp<input name="whatsapp" data-mask="tel" inputmode="tel" ${admin ? "" : "required"} value="${esc(u.whatsapp)}"></label>
      <label class="span2">Instagram<span class="input-prefix"><b>@</b><input name="instagram" ${admin ? "" : "required"} autocapitalize="none" value="${esc(u.instagram)}"></span></label>
      <label class="${uid ? "span2" : ""}">E-mail<input type="email" name="email" required value="${esc(u.email)}" ${uid ? "readonly title='O e-mail de login não pode ser alterado por aqui'" : ""}></label>
      ${uid ? "" : `<label>Senha inicial<input type="text" name="senha" required minlength="6" placeholder="mínimo 6 caracteres" autocomplete="off"></label>`}
      ${admin ? "" : `<fieldset class="tipo-conta span2"><legend>Tipo de conta</legend>
        <label class="tipo-op"><input type="radio" name="tipo" value="agencia" ${u.tipo === "agencia" ? "checked" : ""}><span><i class="fa-solid fa-route"></i> Agência de turismo</span></label>
        <label class="tipo-op"><input type="radio" name="tipo" value="transportadora" ${u.tipo === "transportadora" ? "checked" : ""}><span><i class="fa-solid fa-bus"></i> Transporte / Fretamento</span></label>
      </fieldset>`}
      ${admin || uid === U.uid ? "" : `<label class="check span2"><input type="checkbox" name="ativo" ${u.ativo !== false ? "checked" : ""}> Usuário ativo (pode acessar o sistema)</label>`}
    </form>`, [
    { html: "Cancelar", acao: fecharModal },
    { html: `<i class="fa-solid fa-floppy-disk"></i> Salvar`, classe: "btn-primary", acao: () => salvarUsuario(uid) }
  ], true);
  $("#fUser").addEventListener("submit", (e) => { e.preventDefault(); salvarUsuario(uid); });
}

async function salvarUsuario(uid) {
  const f = $("#fUser");
  if (!f.reportValidity()) return;
  const d = lerForm(f);
  const atual = uid ? S.usuarios[uid] : null;
  const tipo = atual?.tipo === "admin" ? "admin" : (d.tipo || "agencia");
  if (tipo !== "admin" && !docValido(d.documento)) return toast("CPF ou CNPJ inválido.", "erro");
  if (tipo !== "admin" && soDig(d.whatsapp).length < 10) return toast("WhatsApp inválido.", "erro");
  d.documento = d.documento ? mascaraDoc(d.documento) : "";
  d.instagram = normInsta(d.instagram);
  if ((tipo !== "admin" || d.instagram) && !instaValido(d.instagram)) return toast("@ do Instagram inválido.", "erro");
  if (d.instagram && d.instagram !== atual?.instagram) {
    try { const ig = await get(ref(db, `instagram/${d.instagram}`)); if (ig.exists() && ig.val().uid !== uid) return toast(`O @${d.instagram} já pertence a outro usuário.`, "erro"); } catch (e) { return falha(e); }
  }
  d.whatsapp = d.whatsapp ? mascaraTel(d.whatsapp) : "";
  try {
    if (uid) {
      const upd = {
        [`usuarios/${uid}/nome`]: d.nome, [`usuarios/${uid}/empresa`]: d.empresa, [`usuarios/${uid}/documento`]: d.documento,
        [`usuarios/${uid}/whatsapp`]: d.whatsapp, [`usuarios/${uid}/tipo`]: tipo, [`usuarios/${uid}/instagram`]: d.instagram,
        [`agencias/${uid}`]: tipo === "agencia" ? { nome: d.empresa } : null
      };
      if ("ativo" in d) upd[`usuarios/${uid}/ativo`] = d.ativo;
      if (atual.instagram && atual.instagram !== d.instagram) upd[`instagram/${atual.instagram}`] = null;
      if (d.instagram) upd[`instagram/${d.instagram}`] = { uid, nome: d.nome, empresa: d.empresa };
      await update(ref(db), upd);
      registrarLog("admin", `Editou usuário ${atual.email}`);
      toast("Usuário atualizado");
    } else {
      const email = d.email.toLowerCase();
      if (email === ADMIN_EMAIL) return toast("Este e-mail é reservado ao administrador.", "erro");
      const authSec = authSecundario();
      const cred = await createUserWithEmailAndPassword(authSec, email, d.senha);
      await updateProfile(cred.user, { displayName: d.nome }).catch(() => {});
      await signOut(authSec);
      const perfil = { nome: d.nome, empresa: d.empresa, documento: d.documento, whatsapp: d.whatsapp, email, tipo, ativo: d.ativo !== false, criadoEm: Date.now(), criadoPor: U.uid, instagram: d.instagram };
      await update(ref(db), { [`usuarios/${cred.user.uid}`]: perfil, [`instagram/${d.instagram}`]: { uid: cred.user.uid, nome: d.nome, empresa: d.empresa },
        ...(tipo === "agencia" ? { [`agencias/${cred.user.uid}`]: { nome: d.empresa } } : {}) });
      registrarLog("admin", `Criou usuário ${email} (${TIPOS[tipo]})`);
      toast("Usuário criado");
    }
    fecharModal();
  } catch (e) { falha(e); }
}

/* =========================================================
   ADMIN · LOGS DE ACESSO
========================================================= */
async function carregarLogs() {
  try {
    const snap = await get(query(ref(db, "logs"), orderByChild("em"), limitToLast(5000)));
    S.logs = Object.entries(snap.val() || {}).map(([id, l]) => ({ id, ...l })).sort((a, b) => (b.em || 0) - (a.em || 0));
  } catch (e) { S.logs = []; falha(e); }
  render();
}

function viewLogs() {
  const F = S.filtroLogs;
  const todos = S.logs || [];
  const usuariosLog = [...new Map(todos.map((l) => [l.uid, l.nome || l.email])).entries()].sort((a, b) => String(a[1]).localeCompare(String(b[1])));
  const lista = todos.filter((l) => {
    const dia = l.em ? isoDe(new Date(l.em)) : "";
    return (!F.de || dia >= F.de) && (!F.ate || dia <= F.ate) && (!F.uid || l.uid === F.uid) && (!F.acao || l.acao === F.acao);
  });
  $("#workspace").innerHTML = `
  <section class="panel">
    ${toolbar("Relatório de logs de acesso", "fa-clipboard-list", tbBtn("btnRecarregar", "fa-rotate", "Atualizar") + tbBtn("btnIrUsers", "fa-user-gear", "Usuários"))}
    <form class="filtros" id="fLogs">
      <label>De<input type="date" name="de" value="${esc(F.de)}"></label>
      <label>Até<input type="date" name="ate" value="${esc(F.ate)}"></label>
      <label>Usuário<select name="uid"><option value="">Todos</option>${usuariosLog.map(([uid, n]) => `<option value="${esc(uid)}" ${uid === F.uid ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></label>
      <label>Ação<select name="acao"><option value="">Todas</option>${Object.entries(ACOES).map(([k, n]) => `<option value="${k}" ${k === F.acao ? "selected" : ""}>${n}</option>`).join("")}</select></label>
      <button type="button" class="btn btn-light btn-sm" id="btnLimparFiltros"><i class="fa-solid fa-filter-circle-xmark"></i> Limpar</button>
      <span class="muted filtro-total">${S.logs === null ? "Carregando..." : `${lista.length} de ${todos.length} registro(s)`}</span>
    </form>
    ${lista.length ? `<div class="table-wrap"><table class="grid">
      <thead><tr><th>Data / hora</th><th>Usuário</th><th>E-mail</th><th>Tipo</th><th>Ação</th><th>Detalhe</th><th>Navegador</th></tr></thead>
      <tbody>${lista.slice(0, 500).map((l) => `<tr>
        <td>${fDataHora(l.em)}</td><td><strong>${esc(l.nome)}</strong></td><td>${esc(l.email)}</td>
        <td><span class="pill tipo-${esc(l.tipo)}">${esc(TIPO_CURTO[l.tipo] || l.tipo)}</span></td>
        <td><span class="pill acao-${esc(l.acao)}">${esc(ACOES[l.acao] || l.acao)}</span></td>
        <td>${esc(l.detalhe || "")}</td><td><small class="muted">${esc(navegadorCurto(l.navegador))}</small></td></tr>`).join("")}</tbody></table>
      ${lista.length > 500 ? `<p class="muted" style="padding:10px 0">Mostrando os 500 mais recentes na tela. A exportação inclui todos os ${lista.length}.</p>` : ""}</div>`
    : `<div class="empty"><i class="fa-solid fa-clipboard-list"></i><p>${S.logs === null ? "Carregando logs..." : "Nenhum registro no período."}</p></div>`}
  </section>`;
  $("#fLogs").addEventListener("change", () => { S.filtroLogs = { ...S.filtroLogs, ...lerForm($("#fLogs")) }; render(); });
  $("#btnLimparFiltros").onclick = () => { S.filtroLogs = { de: "", ate: "", uid: "", acao: "" }; render(); };
  $("#btnRecarregar").onclick = () => { S.logs = null; render(); carregarLogs(); };
  $("#btnIrUsers").onclick = () => irPara("usuarios");
  const periodo = F.de || F.ate ? `${F.de ? fData(F.de) : "início"} a ${F.ate ? fData(F.ate) : "hoje"}` : "todo o período";
  S.exportar = { titulo: "Logs de acesso", sub: `${periodo} · ${lista.length} registro(s)`,
    sheets: [{ nome: "Logs", colunas: ["Data/hora", "Usuário", "E-mail", "Tipo", "Ação", "Detalhe", "Navegador"],
      linhas: lista.map((l) => [fDataHora(l.em), l.nome || "", l.email || "", TIPO_CURTO[l.tipo] || l.tipo || "", ACOES[l.acao] || l.acao, l.detalhe || "", navegadorCurto(l.navegador)]) }] };
}

function navegadorCurto(ua = "") {
  const so = /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  const nav = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "";
  return [nav, so].filter(Boolean).join(" · ") || ua.slice(0, 40);
}

/* =========================================================
   RELATÓRIOS DA EXCURSÃO
   - Custos: transporte, ingressos e produtos de cada veículo × receita dos viajantes
   - Pagamentos: quem pagou e quem não pagou (compras online consultadas no Asaas)
========================================================= */
function menuRelatorios(exId) {
  const e = S.excursoes[exId];
  if (!e) return;
  abrirModal(`Relatórios · ${e.destino}`, `
    <div class="rel-menu">
      <button class="prox" data-rel="custos"><span><strong><i class="fa-solid fa-file-invoice-dollar"></i> Custos e valores</strong><small>Ônibus, ingressos e outros produtos de cada veículo, valor por poltrona e o resultado da excursão.</small></span></button>
      <button class="prox" data-rel="pag"><span><strong><i class="fa-solid fa-money-check-dollar"></i> Quem pagou e quem não pagou</strong><small>Compras online consultadas na hora no Asaas + pagamentos registrados no Financeiro.</small></span></button>
    </div>`, [{ html: "Fechar", acao: fecharModal }]);
  $$("[data-rel]", $("#modalBody")).forEach((b) => b.addEventListener("click", () => (b.dataset.rel === "custos" ? relatorioCustos(exId) : relatorioPagamentos(exId))));
}

/** Monta os números do relatório de custos (em reais) */
function dadosCustos(exId) {
  const e = S.excursoes[exId];
  const veics = veiculosDe(e).map(([vk, v], i) => ({ vk, i, ...custosV(v, e) }));
  const custoTotal = veics.reduce((s, v) => s + v.custoTotal, 0);
  const transporte = veics.reduce((s, v) => s + v.transporte, 0);
  // itens somados de todos os veículos, na ordem em que aparecem
  const itens = [];
  veics.forEach((v) => v.itens.forEach((it) => {
    const k = it.legado ? "ingresso-legado" : it.id;
    let x = itens.find((y) => y.k === k);
    if (!x) itens.push(x = { k, nome: it.nome, valor: it.valor, valorInfantil: it.valorInfantil, qtd: 0, total: 0 });
    x.qtd += it.qtd; x.total += it.total;
  }));
  const vs = viajantesEx(exId).map(([, p]) => p);
  const previsto = vs.reduce((s, p) => s + num(p.valor), 0);
  const recebido = vs.reduce((s, p) => s + pagoDe(p), 0);
  const colo = vs.filter((p) => p.colo).length;
  const infantil = vs.filter((p) => !p.colo && R.ehInfantil(p.idade)).length;
  return { e, veics, itens, transporte, custoTotal, previsto, recebido, qtd: vs.length, colo, infantil,
    adultos: vs.length - colo - infantil, cap: capacidadeEx(e) };
}

function relatorioCustos(exId) {
  const r = dadosCustos(exId), e = r.e;
  const tabelaVeic = (v) => `
    <h4 class="sub">Veículo ${v.i + 1}: ${esc(v.nome)}</h4>
    <div class="rel-scroll"><table class="rel-tabela">
      <thead><tr><th>Item</th><th class="n">Unitário</th><th class="n">Até 5 anos</th><th class="n">Qtd</th><th class="n">Total</th></tr></thead>
      <tbody>
        <tr><td><i class="fa-solid fa-bus"></i> Transporte (ônibus)</td><td class="n">—</td><td class="n">—</td><td class="n">1</td><td class="n">${brl(v.transporte)}</td></tr>
        ${v.itens.map((it) => `<tr><td>${esc(it.nome)}</td><td class="n">${brl(it.valor)}</td><td class="n">${brl(it.valorInfantil)}</td><td class="n">${it.qtd}</td><td class="n">${brl(it.total)}</td></tr>`).join("")}
        <tr class="tot"><td colspan="4">Custo total do veículo</td><td class="n">${brl(v.custoTotal)}</td></tr>
        <tr><td colspan="4">Rateio (poltronas que pagam)</td><td class="n">÷ ${v.div}</td></tr>
        <tr class="tot"><td colspan="4">Valor por poltrona</td><td class="n">${brl(v.porPoltrona)}</td></tr>
        ${v.porPoltronaInfantil !== v.porPoltrona ? `<tr><td colspan="4">Criança até 5 anos (com poltrona)</td><td class="n">${brl(v.porPoltronaInfantil)}</td></tr>` : ""}
      </tbody></table></div>`;
  const resultado = r.previsto - r.custoTotal;
  abrirModal(`Custos e valores · ${e.destino}`, `
    <div class="rel-cards">
      <div class="rel-card"><small>Custo total</small><strong>${brl(r.custoTotal)}</strong></div>
      <div class="rel-card"><small>Receita prevista (${r.qtd} viajantes)</small><strong>${brl(r.previsto)}</strong></div>
      <div class="rel-card ok"><small>Já recebido</small><strong>${brl(r.recebido)}</strong></div>
      <div class="rel-card ${resultado >= 0 ? "ok" : "ruim"}"><small>Resultado previsto</small><strong>${brl(resultado)}</strong></div>
    </div>
    <div class="rel-scroll"><table class="rel-tabela">
      <thead><tr><th>Resumo de custos</th><th class="n">Unitário</th><th class="n">Até 5 anos</th><th class="n">Qtd</th><th class="n">Total</th></tr></thead>
      <tbody>
        <tr><td><i class="fa-solid fa-bus"></i> Ônibus / transporte</td><td class="n">—</td><td class="n">—</td><td class="n">${r.veics.length}</td><td class="n">${brl(r.transporte)}</td></tr>
        ${r.itens.map((it) => `<tr><td>${esc(it.nome)}</td><td class="n">${brl(it.valor)}</td><td class="n">${brl(it.valorInfantil)}</td><td class="n">${it.qtd}</td><td class="n">${brl(it.total)}</td></tr>`).join("")}
        <tr class="tot"><td colspan="4">Total</td><td class="n">${brl(r.custoTotal)}</td></tr>
      </tbody></table></div>
    <div class="dl" style="margin-top:8px">
      ${linha("Viajantes", `${r.adultos} com valor cheio · ${r.infantil} até 5 anos · ${r.colo} de colo · ${r.cap} lugares`)}
      ${linha("Criança de colo", brl(e.valorColo))}
    </div>
    ${r.veics.map(tabelaVeic).join("")}`, [
    { html: "Fechar", acao: fecharModal },
    { html: `<i class="fa-solid fa-file-excel"></i> XLSX`, acao: (ev) => exportarRelatorio("xlsx", ev.currentTarget, folhasCustos(exId)) },
    { html: `<i class="fa-solid fa-file-pdf"></i> PDF`, classe: "btn-primary", acao: (ev) => exportarRelatorio("pdf", ev.currentTarget, folhasCustos(exId)) }
  ], true);
}

function folhasCustos(exId) {
  const r = dadosCustos(exId), e = r.e;
  const linhasItens = [["Ônibus / transporte", "", "", r.veics.length, brl(r.transporte)],
    ...r.itens.map((it) => [it.nome, brl(it.valor), brl(it.valorInfantil), it.qtd, brl(it.total)]), ["TOTAL", "", "", "", brl(r.custoTotal)]];
  const linhasVeic = [];
  r.veics.forEach((v) => {
    const nome = `${v.i + 1}. ${v.nome}`;
    linhasVeic.push([nome, "Transporte (ônibus)", "", "", 1, brl(v.transporte)]);
    v.itens.forEach((it) => linhasVeic.push([nome, it.nome, brl(it.valor), brl(it.valorInfantil), it.qtd, brl(it.total)]));
    linhasVeic.push([nome, "Custo total", "", "", "", brl(v.custoTotal)]);
    linhasVeic.push([nome, `Valor por poltrona (÷${v.div})`, "", "", "", brl(v.porPoltrona)]);
    if (v.porPoltronaInfantil !== v.porPoltrona) linhasVeic.push([nome, "Criança até 5 anos (com poltrona)", "", "", "", brl(v.porPoltronaInfantil)]);
  });
  return {
    titulo: `Custos ${e.destino} ${fData(e.dataSaida)}`, sub: `${nomeAgencia(e._owner)} · custos, valores e resultado`,
    sheets: [
      { nome: "Resumo", colunas: ["Item", "Valor unitário", "Até 5 anos", "Quantidade", "Total"], linhas: linhasItens },
      { nome: "Por veículo", colunas: ["Veículo", "Item", "Valor unitário", "Até 5 anos", "Quantidade", "Total"], linhas: linhasVeic },
      { nome: "Resultado", colunas: ["Descrição", "Valor"], linhas: [
        ["Custo total", brl(r.custoTotal)], [`Receita prevista (${r.qtd} viajantes)`, brl(r.previsto)], ["Já recebido", brl(r.recebido)],
        ["A receber", brl(Math.max(0, r.previsto - r.recebido))], ["Resultado previsto (receita − custo)", brl(r.previsto - r.custoTotal)],
        ["Viajantes com valor cheio", String(r.adultos)], ["Crianças até 5 anos com poltrona", String(r.infantil)], ["Crianças de colo", String(r.colo)],
        ["Valor para criança de colo", brl(e.valorColo)]] }
    ]
  };
}

async function exportarRelatorio(formato, botao, rel) {
  if (!rel) return;
  botao.disabled = true;
  const original = botao.innerHTML;
  botao.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Gerando`;
  try {
    if (formato === "xlsx") await baixarXLSX(rel.titulo, rel.sheets);
    else await baixarPDF(rel.titulo, rel.sub, rel.sheets);
  } catch (e) { falha(e); }
  botao.disabled = false;
  botao.innerHTML = original;
}

const SIT_PAG = {
  pago: ["Pago", "pill-green"], parcial: ["Parcial", "pill-yellow"], aguardando: ["Não pagou", "pill-red"], vencido: ["Vencido", "pill-red"],
  cancelado: ["Cancelado", ""], estornado: ["Estornado", ""], isento: ["Sem valor", ""]
};
const pillSit = (s) => `<span class="pill ${SIT_PAG[s]?.[1] || ""}">${SIT_PAG[s]?.[0] || esc(s)}</span>`;

async function relatorioPagamentos(exId, filtro = "") {
  const e = S.excursoes[exId];
  if (!e) return;
  abrirModal(`Quem pagou · ${e.destino}`, `<div class="empty"><i class="fa-solid fa-spinner fa-spin"></i><p>Consultando o Asaas…</p></div>`, [{ html: "Fechar", acao: fecharModal }], true);
  let r;
  try {
    const resp = await fetch(`/api/relatorio-pagamentos?e=${encodeURIComponent(exId)}&own=${encodeURIComponent(dono(exId))}`,
      { headers: { Authorization: `Bearer ${await auth.currentUser.getIdToken()}` } });
    r = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(r.erro || `Erro ${resp.status} ao consultar os pagamentos.`);
  } catch (err) {
    $("#modalBody").innerHTML = `<div class="alerta"><i class="fa-solid fa-triangle-exclamation"></i> ${esc(err.message)}</div>`;
    return;
  }
  REL_PAG = { exId, r };
  desenharPagamentos(filtro);
}
let REL_PAG = null;

/* Cobrar no WhatsApp: quem comprou online recebe também o boleto (ou o link) da próxima parcela em aberto.
   O wa.me só leva texto, então o boleto vai como link + linha digitável. */
const urlCobrar = (tel, inicio, extra = "") => `https://wa.me/55${tel}?text=${encodeURIComponent([inicio, extra, "Qualquer dúvida estou à disposição."].filter(Boolean).join("\n\n"))}`;
const botaoPassagem = (pid, liberadas) => (liberadas.has(pid) ? `<button class="ic" style="color:#1d9a55" title="Enviar passagem pelo WhatsApp" data-a="passagem" data-id="${pid}"><i class="fa-solid fa-ticket"></i></button>` : "");
/** O wa.me só leva texto: vai um link da passagem, e o viajante baixa o PDF por lá */
async function enviarPassagem(exId, pid) {
  const aba = window.open("about:blank", "_blank"); // tem de abrir no clique, senão o navegador bloqueia
  try {
    const p = S.viajantes[exId][pid], ex = S.excursoes[exId];
    const r = await fetch("/api/pedido-grupo?passagem=1", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await auth.currentUser.getIdToken()}` },
      body: JSON.stringify({ e: exId, own: dono(exId), v: pid }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.erro || "Não foi possível gerar a passagem.");
    const texto = [`Olá, ${p.nome.split(" ")[0]}! ${j.qtd > 1 ? `As ${j.qtd} passagens` : "Sua passagem"} da excursão ${ex.destino} (${fData(ex.dataSaida)}) ${j.qtd > 1 ? "estão prontas" : "está pronta"}.`,
      `${j.qtd > 1 ? "Veja e baixe todas aqui" : "Veja e baixe aqui"}:\n${j.url}`].join("\n\n");
    const tel = soDig(p.telefone).replace(/^55(?=\d{10,11}$)/, "");
    const url = `https://wa.me/${tel.length >= 10 ? `55${tel}` : ""}?text=${encodeURIComponent(texto)}`;
    if (aba) { aba.opener = null; aba.location.href = url; } else location.href = url;
  } catch (e) { aba?.close(); toast(e.message, "erro"); }
}
const linkCobrar = (tel, inicio, pedido = "") => `<a class="ic" style="display:inline-grid;place-items:center;color:#1d9a55" title="Cobrar no WhatsApp" target="_blank" rel="noopener"
  href="${esc(urlCobrar(tel, inicio))}"${pedido ? ` data-cobrar="${esc(pedido)}" data-tel="${esc(tel)}" data-msg="${esc(inicio)}"` : ""}><i class="fa-brands fa-whatsapp"></i></a>`;
function textoCobranca(c) {
  if (!c) return "";
  const parcela = c.total > 1 ? ` da parcela ${c.numero} de ${c.total}` : "";
  const dados = `(${brlC(c.valorCent)}${c.vencimento ? `, ${c.vencida ? "venceu em" : "vence em"} ${fData(c.vencimento)}` : ""})`;
  if (c.boleto) return [`📄 Boleto${parcela} ${dados}:\n${c.boleto}`, c.linha ? `Linha digitável:\n${c.linha}` : ""].filter(Boolean).join("\n\n");
  return c.link ? `💳 Link de pagamento${parcela} ${dados}:\n${c.link}` : "";
}
document.addEventListener("click", async (ev) => {
  const a = ev.target.closest("[data-cobrar]");
  if (!a) return;
  ev.preventDefault();
  const aba = window.open("", "_blank"); // abre antes da consulta: depois dela o navegador bloquearia a janela
  let extra = "";
  try {
    const resp = await fetch("/api/asaas-whatsapp", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await auth.currentUser.getIdToken()}` }, body: JSON.stringify({ pedido: a.dataset.cobrar, acao: "cobranca" }) });
    const r = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(r.erro || `Erro ${resp.status}`);
    extra = textoCobranca(r.cobranca);
    if (!extra) toast("Não há boleto em aberto para este pedido: a mensagem vai sem ele.", "erro");
  } catch (err) { toast(`Não foi possível buscar o boleto (${err.message}). A mensagem vai sem ele.`, "erro"); }
  const url = urlCobrar(a.dataset.tel, a.dataset.msg, extra);
  if (aba) aba.location.href = url; else window.open(url, "_blank");
});

function desenharPagamentos(filtro = "") {
  const { exId, r } = REL_PAG, e = S.excursoes[exId] || r.excursao;
  const passa = (s) => !filtro || s === filtro;
  const online = r.online.filter((o) => passa(o.situacao));
  const outros = r.outros.filter((o) => passa(o.situacao));
  const conta = (s) => r.online.filter((o) => o.situacao === s).length + r.outros.filter((o) => o.situacao === s).length;
  const t = r.totais;
  const zap = (tel, nome, valorC, pedido) => {
    const d = soDig(tel);
    return d.length >= 10 && valorC > 0 ? linkCobrar(d, `Olá, ${String(nome).split(" ")[0]}! Passando para lembrar do valor em aberto de ${brlC(valorC)} da excursão ${e.destino} (${fData(e.dataSaida)}).`, pedido) : "";
  };
  $("#modalBody").innerHTML = `
    ${r.falhasAsaas ? `<div class="alerta" style="margin:0 0 10px"><i class="fa-solid fa-triangle-exclamation"></i> O Asaas não respondeu para ${r.falhasAsaas} compra(s); para elas aparece o que o sistema recebeu pelo webhook.</div>` : ""}
    <div class="rel-cards">
      <div class="rel-card ok"><small>Recebido no Asaas</small><strong>${brlC(t.online.pagoCent)}</strong></div>
      <div class="rel-card"><small>Em aberto no Asaas</small><strong>${brlC(t.online.abertoCent)}</strong></div>
      <div class="rel-card ruim"><small>Vencido no Asaas</small><strong>${brlC(t.online.vencidoCent)}</strong></div>
      <div class="rel-card"><small>Fora do Asaas: recebido / a receber</small><strong>${brlC(t.outros.pagoCent)}</strong><small>a receber ${brlC(t.outros.abertoCent)}</small></div>
    </div>
    <div class="rel-filtros">${[["", "Todos"], ["pago", `Pagos (${conta("pago")})`], ["parcial", `Parciais (${conta("parcial")})`], ["aguardando", `Não pagaram nada (${conta("aguardando")})`], ["vencido", `Vencidos (${conta("vencido")})`], ["cancelado", `Cancelados (${conta("cancelado")})`]]
      .map(([k, n]) => `<button type="button" data-filtro="${k}" class="${k === filtro ? "on" : ""}">${n}</button>`).join("")}</div>
    <h4 class="sub"><i class="fa-solid fa-cart-shopping"></i> Compras online (Asaas) · ${online.length}</h4>
    ${online.length ? `<div class="rel-scroll"><table class="rel-tabela">
      <thead><tr><th>Comprador / viajantes</th><th>Forma</th><th class="n">Total</th><th class="n">Pago</th><th class="n">Em aberto</th><th>Situação</th><th>Próx. venc.</th><th></th></tr></thead>
      <tbody>${online.map((o) => `<tr>
        <td><strong>${esc(o.titular.nome)}</strong> <small class="muted">#${esc(o.codigo)}</small><br><small class="muted">${o.viajantes.map((v) => esc(v.nome)).join(", ")}</small></td>
        <td>${esc(o.formaTxt)}${o.fonte === "sistema" ? `<br><small class="muted" title="Dados do sistema (Asaas sem resposta ou pedido encerrado)">sistema</small>` : ""}</td>
        <td class="n">${brlC(o.totalCent)}</td><td class="n">${brlC(o.pagoCent)}</td><td class="n">${brlC(o.abertoCent)}</td>
        <td>${pillSit(o.situacao)}<br><small class="muted">${o.parcelas.filter((x) => x.situacao === "paga").length}/${o.parcelas.length} parcela(s)</small></td>
        <td>${o.proxima ? fData(o.proxima.vencimento) : "—"}</td>
        <td>${o.situacao === "cancelado" ? "" : zap(o.titular.whatsapp, o.titular.nome, o.abertoCent, o.pedido)}</td></tr>`).join("")}</tbody></table></div>`
    : `<p class="muted">Nenhuma compra online${filtro ? " nesta situação" : ""}.</p>`}
    <h4 class="sub"><i class="fa-solid fa-users"></i> Outros viajantes (Financeiro do sistema) · ${outros.length}</h4>
    ${outros.length ? `<div class="rel-scroll"><table class="rel-tabela">
      <thead><tr><th>Viajante</th><th>Forma</th><th class="n">Valor</th><th class="n">Pago</th><th class="n">Em aberto</th><th>Situação</th><th></th></tr></thead>
      <tbody>${outros.map((o) => `<tr>
        <td><strong>${esc(o.nome)}</strong>${o.colo ? ` <span class="pill pill-yellow">colo</span>` : ""}</td>
        <td>${esc(o.formaPagamento || "—")}</td><td class="n">${brlC(o.valorCent)}</td><td class="n">${brlC(o.pagoCent)}</td><td class="n">${brlC(o.abertoCent)}</td>
        <td>${pillSit(o.situacao)}</td><td>${zap(o.telefone, o.nome, o.abertoCent)}</td></tr>`).join("")}</tbody></table></div>`
    : `<p class="muted">Nenhum viajante${filtro ? " nesta situação" : ""}.</p>`}
    <small class="muted">Consultado em ${fDataHora(r.geradoEm)}.</small>`;
  $$("[data-filtro]", $("#modalBody")).forEach((b) => b.addEventListener("click", () => desenharPagamentos(b.dataset.filtro)));
  const foot = $("#modalFoot");
  foot.innerHTML = "";
  [{ html: "Fechar", acao: fecharModal },
   { html: `<i class="fa-solid fa-rotate"></i> Atualizar`, acao: () => relatorioPagamentos(exId, filtro) },
   { html: `<i class="fa-solid fa-file-excel"></i> XLSX`, acao: (ev) => exportarRelatorio("xlsx", ev.currentTarget, folhasPagamentos(filtro)) },
   { html: `<i class="fa-solid fa-file-pdf"></i> PDF`, classe: "btn-primary", acao: (ev) => exportarRelatorio("pdf", ev.currentTarget, folhasPagamentos(filtro)) }
  ].forEach((b) => { const el = document.createElement("button"); el.className = "btn " + (b.classe || "btn-light"); el.innerHTML = b.html; el.addEventListener("click", b.acao); foot.appendChild(el); });
}

function folhasPagamentos(filtro = "") {
  const { exId, r } = REL_PAG, e = S.excursoes[exId] || r.excursao;
  const passa = (s) => !filtro || s === filtro;
  const sit = (s) => SIT_PAG[s]?.[0] || s;
  const linhas = [];
  r.online.filter((o) => passa(o.situacao)).forEach((o) => o.viajantes.forEach((v, i) => linhas.push([
    v.nome, i === 0 ? "Titular" : `Dependente de ${o.titular.nome.split(" ")[0]}`, "Asaas (online)", `#${o.codigo}`, o.formaTxt,
    brlC(v.valorCent), i === 0 ? brlC(o.totalCent) : "", i === 0 ? brlC(o.pagoCent) : "", i === 0 ? brlC(o.abertoCent) : "",
    sit(o.situacao), o.proxima ? fData(o.proxima.vencimento) : "", i === 0 ? o.titular.whatsapp : ""])));
  r.outros.filter((o) => passa(o.situacao)).forEach((o) => linhas.push([
    o.nome, "", "Sistema", "", o.formaPagamento || "", brlC(o.valorCent), brlC(o.valorCent), brlC(o.pagoCent), brlC(o.abertoCent), sit(o.situacao), "", o.telefone]));
  const parcelas = [];
  r.online.filter((o) => passa(o.situacao)).forEach((o) => o.parcelas.forEach((x) => parcelas.push([
    o.titular.nome, `#${o.codigo}`, `${x.numero}/${o.parcelas.length}`, x.forma, brlC(x.valorCent), fData(x.vencimento),
    { paga: "Paga", aberta: "Em aberto", vencida: "Vencida", estornada: "Estornada", cancelada: "Cancelada" }[x.situacao] || x.situacao, x.pagaEm ? fData(x.pagaEm) : ""])));
  const t = r.totais;
  return {
    titulo: `Pagamentos ${e.destino} ${fData(e.dataSaida)}`, sub: `Asaas consultado em ${fDataHora(r.geradoEm)}${filtro ? ` · filtro: ${sit(filtro)}` : ""}`,
    sheets: [
      { nome: "Quem pagou", colunas: ["Viajante", "Compra", "Origem", "Pedido", "Forma", "Valor do viajante", "Total da compra", "Pago", "Em aberto", "Situação", "Próx. vencimento", "WhatsApp"], linhas },
      { nome: "Parcelas Asaas", colunas: ["Comprador", "Pedido", "Parcela", "Forma", "Valor", "Vencimento", "Situação", "Paga em"], linhas: parcelas },
      { nome: "Totais", colunas: ["Descrição", "Valor"], linhas: [
        ["Asaas — compras ativas", String(t.online.pedidos)], ["Asaas — total vendido", brlC(t.online.totalCent)], ["Asaas — recebido", brlC(t.online.pagoCent)],
        ["Asaas — em aberto", brlC(t.online.abertoCent)], ["Asaas — vencido", brlC(t.online.vencidoCent)],
        ["Sistema — viajantes", String(t.outros.viajantes)], ["Sistema — previsto", brlC(t.outros.totalCent)], ["Sistema — recebido", brlC(t.outros.pagoCent)], ["Sistema — a receber", brlC(t.outros.abertoCent)]] }
    ]
  };
}

/* =========================================================
   VALORES / PAGAMENTOS
========================================================= */
/** Valor de um viajante: colo, criança de até 5 anos com poltrona ou valor cheio */
function valorPadrao(exId, colo, idade = null) {
  const ex = S.excursoes[exId];
  if (!ex) return 0;
  return R.reais(R.precoDeCent(ex, { colo, idade }));
}
const pagoDe = (p) => Object.values(p?.pagamentos || {}).reduce((s, x) => s + num(x.valor), 0);
function statusPag(p) {
  const valor = num(p.valor), pago = pagoDe(p);
  if (p.guia && valor <= 0) return { id: "isento", nome: "Guia" };
  if (valor <= 0) return pago > 0 ? { id: "pago", nome: "Pago" } : { id: "isento", nome: "Sem valor" };
  if (pago >= valor - 0.009) return { id: "pago", nome: "Pago" };
  if (pago > 0) return { id: "parcial", nome: "Parcial" };
  return { id: "pendente", nome: "Pendente" };
}
const pillStatus = (p) => { const st = statusPag(p); return `<span class="pill st-${st.id}">${st.nome}</span>`; };

/* =========================================================
   NOTIFICAÇÕES (sininho)
========================================================= */
const ICONE_NOTIF = { inscricao: "fa-user-plus", viagem: "fa-bus", colaboracao: "fa-user-group", pagamento: "fa-sack-dollar", venda: "fa-cart-shopping" };

function notificar(uids, n) {
  const destinos = [...new Set(uids)].filter((u) => u && u !== U?.uid);
  if (!destinos.length) return Promise.resolve();
  const upd = {};
  destinos.forEach((d) => {
    const k = push(ref(db, `notificacoes/${d}`)).key;
    upd[`notificacoes/${d}/${k}`] = { tipo: n.tipo, titulo: n.titulo.slice(0, 120), texto: (n.texto || "").slice(0, 300), link: n.link || "", exId: n.exId || "",
      de: U.uid, deNome: P?.nome || "", lida: false, em: serverTimestamp() };
  });
  return update(ref(db), upd).catch((e) => console.warn("notificação", e));
}

function receberNotificacoes(v) {
  const antes = S.notifs;
  S.notifs = v;
  const novas = Object.entries(v).filter(([id, n]) => !antes[id] && !n.lida && (n.em || 0) > S.notifInicio);
  if (novas.length) {
    const [, n] = novas[novas.length - 1];
    toast(n.titulo);
    const b = $("#btnSino");
    b.classList.remove("toca"); void b.offsetWidth; b.classList.add("toca");
  }
  renderSino();
}

function tempoAtras(ts) {
  if (!ts) return "";
  const m = Math.round((Date.now() - ts) / 60000);
  if (m < 1) return "agora";
  if (m < 60) return `há ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.round(h / 24);
  return d < 30 ? `há ${d} dia${d > 1 ? "s" : ""}` : new Date(ts).toLocaleDateString("pt-BR");
}

function renderSino() {
  const lista = Object.entries(S.notifs).sort((a, b) => (b[1].em || 0) - (a[1].em || 0));
  const naoLidas = lista.filter(([, n]) => !n.lida).length;
  const badge = $("#sinoBadge");
  badge.textContent = naoLidas > 9 ? "9+" : naoLidas;
  badge.classList.toggle("zero", !naoLidas);
  $("#btnSino").title = naoLidas ? `${naoLidas} notificação(ões) nova(s)` : "Notificações";
  $("#sinoLista").innerHTML = lista.length ? lista.map(([id, n]) => `
    <button class="notif t-${esc(n.tipo)} ${n.lida ? "" : "nova"}" data-n="${id}">
      <span class="n-ic"><i class="fa-solid ${ICONE_NOTIF[n.tipo] || "fa-bell"}"></i></span>
      <span style="flex:1"><strong>${esc(n.titulo)}</strong><small>${esc(n.texto)}</small><em>${tempoAtras(n.em)}</em></span>
      ${n.lida ? "" : `<span class="ponto"></span>`}
    </button>`).join("") : `<p class="vazio" style="padding:18px;text-align:center">Nenhuma notificação por aqui.</p>`;
  $$("#sinoLista [data-n]").forEach((b) => b.addEventListener("click", () => {
    const n = S.notifs[b.dataset.n];
    if (!n.lida) update(ref(db, `notificacoes/${U.uid}/${b.dataset.n}`), { lida: true }).catch(() => {});
    fecharSino();
    if (n.link) location.hash = n.link;
  }));
}
function fecharSino() { $("#sinoPainel").classList.add("hidden"); $("#btnSino").setAttribute("aria-expanded", "false"); }
$("#btnSino").addEventListener("click", (e) => {
  e.stopPropagation();
  const abrir = $("#sinoPainel").classList.contains("hidden");
  $("#sinoPainel").classList.toggle("hidden", !abrir);
  $("#btnSino").setAttribute("aria-expanded", String(abrir));
});
$("#sinoPainel").addEventListener("click", (e) => e.stopPropagation());
document.addEventListener("click", fecharSino);
$("#btnLerTodas").addEventListener("click", () => {
  const upd = {};
  Object.entries(S.notifs).forEach(([id, n]) => { if (!n.lida) upd[`${id}/lida`] = true; });
  if (Object.keys(upd).length) update(ref(db, `notificacoes/${U.uid}`), upd).catch(falha);
});

/* =========================================================
   FINANCEIRO
========================================================= */
/* Financeiro Asaas: só as cobranças do Asaas, consultadas na hora (agência vê as dela; admin vê a conta toda e o saldo) */
const SIT_ASAAS = { paga: ["Recebida", "pill-green"], aberta: ["Em aberto", "pill-yellow"], vencida: ["Vencida", "pill-red"], estornada: ["Estornada", ""] };
const ASAAS_MAX_LINHAS = 500;
const ASAAS = { dados: null, erro: "", carregando: false, situacao: "", ex: "", mes: "", busca: "" };
async function carregarAsaas() {
  ASAAS.carregando = true; ASAAS.erro = "";
  try {
    const resp = await fetch("/api/relatorio-pagamentos?asaas=1", { headers: { Authorization: `Bearer ${await auth.currentUser.getIdToken()}` } });
    const r = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(r.erro || `Erro ${resp.status} ao consultar o Asaas.`);
    ASAAS.dados = r;
  } catch (err) { ASAAS.erro = err.message; }
  ASAAS.carregando = false;
  if (S.view === "asaas") render();
}
function viewAsaas() {
  if (!ASAAS.dados && !ASAAS.erro && !ASAAS.carregando) carregarAsaas();
  const cab = toolbar("Financeiro Asaas", "fa-building-columns", tbBtn("btnAsaasAtualizar", "fa-rotate", "Atualizar"));
  const atualizar = () => { const b = $("#btnAsaasAtualizar"); if (b) b.onclick = () => { ASAAS.dados = null; ASAAS.erro = ""; render(); }; };
  const r = ASAAS.dados;
  if (!r) {
    $("#workspace").innerHTML = `<section class="panel">${cab}${ASAAS.erro
      ? `<div class="alerta" style="margin:14px 18px"><i class="fa-solid fa-triangle-exclamation"></i> ${esc(ASAAS.erro)}</div>`
      : `<div class="empty"><i class="fa-solid fa-spinner fa-spin"></i><p>Consultando o Asaas…</p></div>`}</section>`;
    return atualizar();
  }
  const termo = semAcento(ASAAS.busca.toLowerCase());
  const dataDe = (c) => c.pagaEm || c.vencimento;
  const noPeriodo = r.cobrancas.filter((c) => (!ASAAS.ex || (c.exId || "-") === ASAAS.ex) && (!ASAAS.mes || dataDe(c).startsWith(ASAAS.mes)) && (!termo || semAcento(c.nome.toLowerCase()).includes(termo)));
  const soma = (s, k = "valorCent") => noPeriodo.filter((c) => c.situacao === s).reduce((t, c) => t + c[k], 0);
  const conta = (s) => noPeriodo.filter((c) => c.situacao === s).length;
  const lista = noPeriodo.filter((c) => !ASAAS.situacao || c.situacao === ASAAS.situacao).sort((a, b) => dataDe(b).localeCompare(dataDe(a)));
  const excursoes = [...new Map(r.cobrancas.map((c) => [c.exId || "-", c.destino || "Fora do sistema"])).entries()].sort((a, b) => a[1].localeCompare(b[1], "pt-BR"));
  const sitTxt = (c) => SIT_ASAAS[c.situacao]?.[0] || c.situacao;
  S.exportar = { titulo: "Financeiro Asaas", sub: `Consultado em ${fDataHora(r.geradoEm)}`, sheets: [{ nome: "Cobranças", colunas: ["Cliente", "Excursão", "Parcela", "Forma", "Situação", "Vencimento", "Pago em", "Valor", "Líquido"],
    linhas: lista.map((c) => [c.nome, c.destino || "Fora do sistema", c.parcela, c.forma, sitTxt(c), fData(c.vencimento), c.pagaEm ? fData(c.pagaEm) : "", brlC(c.valorCent), brlC(c.liquidoCent)]) }] };

  $("#workspace").innerHTML = `
  <section class="panel">
    ${cab}
    <div class="subbar">
      <input type="search" id="asaasBusca" class="search" placeholder="Buscar cliente..." value="${esc(ASAAS.busca)}">
      <select id="asaasEx" class="search" aria-label="Excursão"><option value="">Todas as excursões</option>${excursoes.map(([k, n]) => `<option value="${esc(k)}" ${k === ASAAS.ex ? "selected" : ""}>${esc(n)}</option>`).join("")}</select>
      <input type="month" id="asaasMes" class="search" style="flex:0 0 170px" aria-label="Mês do vencimento ou do pagamento" value="${esc(ASAAS.mes)}">
    </div>
    ${r.truncado ? `<div class="alerta" style="margin:10px 18px 0"><i class="fa-solid fa-triangle-exclamation"></i> O Asaas tem mais cobranças do que esta página consegue trazer de uma vez. Os totais podem estar incompletos.</div>` : ""}
    <div class="cards-fin">
      ${r.admin ? `<div class="card-fin"><small>Saldo na conta Asaas</small><strong>${r.saldoCent === null ? "—" : brlC(r.saldoCent)}</strong></div>` : ""}
      <div class="card-fin verde"><small>Recebido · líquido ${brlC(soma("paga", "liquidoCent"))}</small><strong>${brlC(soma("paga"))}</strong></div>
      <div class="card-fin"><small>Em aberto</small><strong>${brlC(soma("aberta"))}</strong></div>
      <div class="card-fin vermelho"><small>Vencido</small><strong>${brlC(soma("vencida"))}</strong></div>
    </div>
    <div class="rel-filtros" style="margin:14px 18px 0">${[["", `Todas (${noPeriodo.length})`], ["paga", `Recebidas (${conta("paga")})`], ["aberta", `Em aberto (${conta("aberta")})`], ["vencida", `Vencidas (${conta("vencida")})`], ["estornada", `Estornadas (${conta("estornada")})`]]
      .map(([k, n]) => `<button type="button" data-asaas-sit="${k}" class="${k === ASAAS.situacao ? "on" : ""}">${n}</button>`).join("")}</div>
    ${lista.length ? `<div class="table-wrap" style="margin-top:12px"><table class="grid">
      <thead><tr><th>Cliente</th><th>Excursão</th><th>Forma</th><th>Situação</th><th>Vencimento</th><th>Pago em</th><th>Valor</th><th>Líquido</th><th></th></tr></thead>
      <tbody>${lista.slice(0, ASAAS_MAX_LINHAS).map((c) => `<tr>
        <td><strong>${esc(c.nome)}</strong>${c.codigo ? `<br><small class="muted">#${esc(c.codigo)}</small>` : ""}</td>
        <td>${esc(c.destino || "Fora do sistema")}</td>
        <td>${esc(c.forma)}${c.parcela > 1 ? `<br><small class="muted">parcela ${c.parcela}</small>` : ""}</td>
        <td><span class="pill ${SIT_ASAAS[c.situacao]?.[1] || ""}">${esc(sitTxt(c))}</span></td>
        <td>${fData(c.vencimento)}</td><td>${c.pagaEm ? fData(c.pagaEm) : "—"}</td>
        <td class="money">${brlC(c.valorCent)}</td><td>${brlC(c.liquidoCent)}</td>
        <td class="acoes">${podePixAsaas(c) ? `<button type="button" class="ic" style="color:#1d9a55" data-asaas-pix="${esc(c.id)}" title="Gerar QR Code do Pix (vence ${R.DIAS_PIX_VIAGEM} dias antes da saída)"><i class="fa-solid fa-qrcode"></i></button>` : ""}${/^https:\/\//.test(c.link) ? `<a class="ic" style="display:inline-grid;place-items:center" target="_blank" rel="noopener" href="${esc(c.link)}" title="Abrir cobrança no Asaas"><i class="fa-solid fa-file-invoice-dollar"></i></a>` : ""}</td>
      </tr>`).join("")}</tbody></table></div>
      ${lista.length > ASAAS_MAX_LINHAS ? `<p class="muted" style="padding:8px 18px 0">Mostrando ${ASAAS_MAX_LINHAS} de ${lista.length} cobranças. Use os filtros para achar as outras; XLSX e PDF trazem todas.</p>` : ""}`
    : `<div class="empty"><i class="fa-solid fa-building-columns"></i><p>Nenhuma cobrança nesta situação.</p></div>`}
    <p class="muted" style="padding:10px 18px 14px"><small>Consultado em ${fDataHora(r.geradoEm)}.</small></p>
  </section>`;
  atualizar();
  $$("[data-asaas-sit]").forEach((b) => b.addEventListener("click", () => { ASAAS.situacao = b.dataset.asaasSit; render(); }));
  $$("[data-asaas-pix]").forEach((b) => b.addEventListener("click", () => gerarPixAsaas(r.cobrancas.find((c) => c.id === b.dataset.asaasPix))));
  $("#asaasEx").onchange = (e) => { ASAAS.ex = e.target.value; render(); };
  $("#asaasMes").onchange = (e) => { ASAAS.mes = e.target.value; render(); };
  $("#asaasBusca").addEventListener("input", (e) => {
    ASAAS.busca = e.target.value; const pos = e.target.selectionStart; render();
    const b = $("#asaasBusca"); b.focus(); b.setSelectionRange(pos, pos);
  });
}

/* Pix do Financeiro Asaas: QR Code + copia e cola, com o vencimento sempre R.DIAS_PIX_VIAGEM dias antes da saída */
const podePixAsaas = (c) => !!c.pedido && ["aberta", "vencida"].includes(c.situacao) && !(c.forma === "Cartão de crédito" && c.parcelado)
  && (!c.saida || c.saida >= R.hojeBR());
let pixAsaasAtual = null;
async function gerarPixAsaas(c) {
  if (!c) return;
  const marca = pixAsaasAtual = {};
  abrirModal(`Pix · ${c.nome}`, `<div class="empty"><i class="fa-solid fa-spinner fa-spin"></i><p>Gerando o Pix no Asaas…</p></div>`, [{ html: "Fechar", acao: fecharModal }], true);
  const aberto = () => pixAsaasAtual === marca && !$("#modalBackdrop").classList.contains("hidden");
  let r;
  try {
    const resp = await fetch("/api/asaas-whatsapp", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await auth.currentUser.getIdToken()}` },
      body: JSON.stringify({ pedido: c.pedido, acao: "pix", pagamento: c.id }) });
    r = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(r.erro || `Erro ${resp.status} ao gerar o Pix.`);
  } catch (err) {
    if (aberto()) $("#modalBody").innerHTML = `<div class="alerta" style="margin:0"><i class="fa-solid fa-triangle-exclamation"></i> ${esc(err.message)}</div>`;
    return;
  }
  // a linha da tabela passa a mostrar o vencimento novo (e "em aberto", se estava vencida)
  Object.assign(c, { vencimento: r.vencimento, situacao: "aberta", forma: r.forma || c.forma });
  if (S.view === "asaas") render();
  if (!aberto()) return;

  const parcela = r.extra ? "opcionais acrescentados" : r.total > 1 ? `parcela ${r.numero}/${r.total}` : "à vista";
  const avisos = [
    r.ajustado ? `Faltam menos de ${r.dias} dias para a saída (${fData(r.saida)}): o Pix vence <strong>hoje</strong>.`
      : `Vencimento: <strong>${r.dias} dias antes da saída</strong> (${fData(r.saida)}).`,
    r.mudouVencimento ? `O vencimento no Asaas mudou de ${fData(r.vencimentoAntes)} para <strong>${fData(r.vencimento)}</strong>.` : "",
    r.convertido ? "A cobrança era no cartão de crédito e passou para <strong>Pix</strong>." : "",
    r.forma === "Boleto" ? "O boleto continua valendo: o cliente paga pelo Pix ou pelo boleto." : ""
  ].filter(Boolean);
  const tel = telZap(r.titular?.whatsapp || "");
  const msg = [`Olá, ${(r.titular?.nome || c.nome).split(" ")[0]}! Segue o Pix da excursão ${r.destino || c.destino} (${brlC(r.valorCent)}, vence em ${fData(r.vencimento)}).`,
    "Abra o app do seu banco, escolha Pix → Copia e cola e cole o código abaixo:", r.pix.payload].join("\n\n");
  const campo = (valor, rotulo) => `<div class="mc-copiar"><input type="text" readonly value="${esc(valor)}" aria-label="${esc(rotulo)}">
    <button type="button" class="btn btn-primary btn-sm" data-copiar><i class="fa-regular fa-copy"></i> Copiar</button></div>`;
  $("#modalBody").innerHTML = `<div class="mc-via">
    <div class="mc-via-topo"><strong>${esc(r.destino || c.destino)} · ${esc(parcela)} · ${brlC(r.valorCent)}</strong><small><b>Vence em ${fData(r.vencimento)}</b></small></div>
    <div class="cp-dica">${avisos.join("<br>")}</div>
    <div class="mc-via-pix">
      ${r.pix.imagem ? `<img src="data:image/png;base64,${esc(r.pix.imagem)}" alt="QR Code do Pix">` : ""}
      <div><h4><i class="fa-brands fa-pix"></i> Pix copia e cola</h4>
        <p class="cp-dica">O cliente aponta a câmera do app do banco para o QR Code ou cola o código em Pix → Copia e cola.</p>
        ${campo(r.pix.payload, "Código Pix copia e cola")}</div>
    </div>
    <div class="mc-via-links">
      ${tel.length >= 10 ? `<a class="btn btn-light btn-sm" style="color:#1d9a55" target="_blank" rel="noopener" href="https://wa.me/55${esc(tel)}?text=${encodeURIComponent(msg)}"><i class="fa-brands fa-whatsapp"></i> Enviar no WhatsApp</a>` : ""}
      ${/^https:\/\//.test(r.link) ? `<a class="btn btn-light btn-sm" target="_blank" rel="noopener" href="${esc(r.link)}"><i class="fa-solid fa-arrow-up-right-from-square"></i> Página de pagamento</a>` : ""}
    </div>
  </div>`;
  $$("#modalBody [data-copiar]").forEach((b) => b.addEventListener("click", async () => {
    const inp = b.previousElementSibling;
    try { await navigator.clipboard.writeText(inp.value); } catch { inp.select(); document.execCommand("copy"); }
    b.innerHTML = `<i class="fa-solid fa-check"></i> Copiado`;
    setTimeout(() => { b.innerHTML = `<i class="fa-regular fa-copy"></i> Copiar`; }, 2000);
  }));
}

/* Galeria: um álbum por excursão, montado com as fotos que ela já usa (folder, local, veículos e adicionais) */
function albunsGaleria() {
  return ordenar(S.excursoes, "dataSaida").reverse().map(([id, e]) => {
    const vistos = new Set(), fotos = [];
    const juntar = (lista, tipo) => Object.values(lista || {}).forEach((f) => {
      if (!f?.caminho || vistos.has(f.caminho)) return;
      vistos.add(f.caminho);
      fotos.push({ caminho: f.caminho, raw: f.raw || "", tipo, dados: f.dados || null });
    });
    juntar(e.fotosLocal, "Local");
    juntar(e.fotosVeiculos, "Veículo");
    R.opcionaisDe(e).forEach((o) => juntar(e.fotosOpcionais?.[o.id], o.titulo));
    juntar(e.folder ? [e.folder] : [], "Folder");
    return { id, e, fotos };
  }).filter((a) => a.fotos.length);
}
const qtdFotos = (n) => `${n} foto${n > 1 ? "s" : ""}`;
function verFoto(titulo, fotos, i) {
  const f = fotos[i], ir = (d) => verFoto(titulo, fotos, (i + d + fotos.length) % fotos.length);
  abrirModal(titulo, `${imgTag(f, "gal-grande")}<p class="muted" style="margin:8px 0 0">${esc(f.tipo)} · ${i + 1} de ${fotos.length}</p>`, [
    ...(fotos.length > 1 ? [{ html: `<i class="fa-solid fa-chevron-left"></i> Voltar`, acao: () => ir(-1) }, { html: `Avançar <i class="fa-solid fa-chevron-right"></i>`, acao: () => ir(1) }] : []),
    { html: "Fechar", classe: "btn-primary", acao: fecharModal }
  ], true);
}
function viewGaleria() {
  const albuns = albunsGaleria(), album = S.param && albuns.find((a) => a.id === S.param);
  if (album) {
    const nome = esc(album.e.destino);
    $("#workspace").innerHTML = `<section class="panel">
      ${toolbar(nome, "fa-images", tbBtn("btnGalVoltar", "fa-arrow-left", "Álbuns") + tbBtn("btnGalVitrine", "fa-store", "Vitrine"), false)}
      <p class="muted" style="padding:12px 18px 0">${fData(album.e.dataSaida)} · ${qtdFotos(album.fotos.length)}</p>
      <div class="gal-grade" style="padding:12px 18px 18px">${album.fotos.map((f, i) => `<button type="button" class="gal-foto" data-i="${i}" title="Ampliar">${imgTag(f)}<em>${esc(f.tipo)}</em></button>`).join("")}</div>
    </section>`;
    $("#btnGalVoltar").onclick = () => navegar("galeria");
    $("#btnGalVitrine").onclick = () => irPara("vitrine", album.id);
    $$(".gal-foto").forEach((b) => b.addEventListener("click", () => verFoto(album.e.destino, album.fotos, +b.dataset.i)));
    return;
  }
  const termo = semAcento(S.galBusca || "");
  const lista = albuns.filter((a) => !termo || semAcento(a.e.destino).includes(termo));
  $("#workspace").innerHTML = `<section class="panel">
    ${toolbar("Galeria", "fa-images", "", false)}
    ${albuns.length ? `<div class="subbar"><input type="search" id="galBusca" class="search" placeholder="Buscar álbum..." value="${esc(S.galBusca || "")}"></div>` : ""}
    ${lista.length ? `<div class="gal-albuns">${lista.map((a) => `<a class="gal-album" href="#/galeria/${encodeURIComponent(a.id)}">${imgTag(a.fotos[0])}<strong>${esc(a.e.destino)}</strong><small>${fData(a.e.dataSaida)} · ${qtdFotos(a.fotos.length)}</small></a>`).join("")}</div>`
      : `<div class="empty"><i class="fa-solid fa-images"></i><p>${albuns.length ? "Nenhum álbum com esse nome." : "As fotos enviadas na vitrine das excursões aparecem aqui."}</p></div>`}
  </section>`;
  const b = $("#galBusca");
  if (b) b.addEventListener("input", () => { S.galBusca = b.value; const pos = b.selectionStart; render(); const n = $("#galBusca"); n.focus(); n.setSelectionRange(pos, pos); });
}
/** Escolhe fotos dos álbuns para reaproveitar: ficam no mesmo arquivo, sem enviar de novo */
function escolherDaGaleria(fotos, aoEscolher, comDados = false) {
  const albuns = albunsGaleria();
  if (!albuns.length) return toast("A galeria ainda não tem fotos.", "erro");
  const ja = new Set(fotos.map((f) => f.caminho)), marcadas = new Map();
  abrirModal("Escolher da galeria", `
    <select id="galAlbum" class="search" style="width:100%;margin-bottom:6px" aria-label="Álbum"><option value="">Todos os álbuns</option>${albuns.map((a) => `<option value="${esc(a.id)}">${esc(a.e.destino)}</option>`).join("")}</select>
    <p class="muted" id="galConta" style="margin:0 0 6px"></p>
    <div id="galFotos"></div>`, [
    { html: "Cancelar", acao: fecharModal },
    { html: `<i class="fa-solid fa-plus"></i> Adicionar`, classe: "btn-primary", acao: () => {
      if (!marcadas.size) return toast("Toque nas fotos que quer usar.", "erro");
      marcadas.forEach((f) => fotos.push({ caminho: f.caminho, raw: f.raw, ...(comDados && f.dados ? { dados: novosDados(f.dados) } : {}) }));
      fecharModal(); aoEscolher();
    } }
  ], true);
  const contar = () => { $("#galConta").textContent = `${marcadas.size} escolhida(s)`; };
  const desenhar = () => {
    const sel = $("#galAlbum").value;
    $("#galFotos").innerHTML = albuns.filter((a) => !sel || a.id === sel).map((a) => `<h4 class="sub">${esc(a.e.destino)}</h4>
      <div class="gal-grade">${a.fotos.map((f, i) => `<button type="button" class="gal-foto ${marcadas.has(f.caminho) ? "sel" : ""}" data-a="${esc(a.id)}" data-i="${i}" ${ja.has(f.caminho) ? 'disabled title="Já está na lista"' : ""}>${imgTag(f)}<em>${esc(f.tipo)}</em></button>`).join("")}</div>`).join("");
    $$("#galFotos .gal-foto").forEach((b) => b.addEventListener("click", () => {
      const f = albuns.find((a) => a.id === b.dataset.a).fotos[+b.dataset.i];
      if (marcadas.has(f.caminho)) marcadas.delete(f.caminho);
      else marcadas.set(f.caminho, f);
      $$(`#galFotos .gal-foto`).forEach((x) => { const y = albuns.find((a) => a.id === x.dataset.a).fotos[+x.dataset.i]; x.classList.toggle("sel", marcadas.has(y.caminho)); });
      contar();
    }));
  };
  $("#galAlbum").onchange = desenhar;
  desenhar(); contar();
}

/* Cupons (só administrador): todos os cupons de todas as excursões e criação em várias de uma vez.
   Grava no mesmo lugar do painel de venda, então a compra funciona igual. */
const CUP = { usos: {}, em: 0, busca: "", ex: "" };
const cheioDe = (e) => { const v0 = veiculosDe(e)[0]?.[1]; return v0 ? arred(precoPoltrona(v0, e)) : 0; };
async function carregarUsosCupons() {
  CUP.em = Date.now();
  const comCupom = Object.keys(S.excursoes).filter((id) => S.excursoes[id].cupons);
  const lidos = await Promise.all(comCupom.map((id) => get(ref(db, `vendasUso/${id}`)).then((x) => [id, x.val() || {}]).catch(() => [id, {}])));
  CUP.usos = Object.fromEntries(lidos);
  if (S.view === "cupons") render();
}
function viewCupons() {
  if (Date.now() - CUP.em > 60000) carregarUsosCupons();
  const hoje = R.hojeBR(), termo = semAcento(CUP.busca);
  const todos = ordenar(S.excursoes, "dataSaida").reverse().flatMap(([id, e]) => Object.entries(e.cupons || {}).map(([cod, c]) => ({ id, e, cod, c, usos: num(CUP.usos[id]?.[cod]) })));
  const lista = todos.filter((x) => (!CUP.ex || x.id === CUP.ex) && (!termo || semAcento(`${x.cod} ${x.e.destino}`).includes(termo)));
  const sit = (x) => (x.c.ativo === false ? ["Pausado", "pill-yellow"] : x.c.validade && x.c.validade < hoje ? ["Expirado", ""] : num(x.c.limite) && x.usos >= num(x.c.limite) ? ["Esgotado", "pill-red"] : ["Ativo", "pill-green"]);
  const excursoes = [...new Map(todos.map((x) => [x.id, x.e.destino])).entries()];
  S.exportar = { titulo: "Cupons", sub: `${lista.length} cupom(ns)`, sheets: [{ nome: "Cupons", colunas: ["Cupom", "Excursão", "Saída", "Agência", "Valor com cupom", "Pessoas por compra", "Usado", "Limite", "Validade", "Situação"],
    linhas: lista.map((x) => [x.cod, x.e.destino, fData(x.e.dataSaida), nomeAgencia(x.e._owner), brl(x.c.valor), x.c.porCompra, x.usos, num(x.c.limite) || "Sem limite", x.c.validade ? fData(x.c.validade) : "", sit(x)[0]]) }] };
  $("#workspace").innerHTML = `<section class="panel">
    ${toolbar("Cupons de desconto", "fa-tags", tbBtn("btnNovoCup", "fa-plus", "Novo cupom", "tool-accent"))}
    <div class="subbar">
      <input type="search" id="cupBusca" class="search" placeholder="Buscar cupom ou excursão..." value="${esc(CUP.busca)}">
      <select id="cupEx" class="search" aria-label="Excursão"><option value="">Todas as excursões</option>${excursoes.map(([id, n]) => `<option value="${esc(id)}" ${id === CUP.ex ? "selected" : ""}>${esc(n)}</option>`).join("")}</select>
    </div>
    ${lista.length ? `<div class="table-wrap"><table class="grid"><thead><tr><th>Cupom</th><th>Excursão</th><th>Valor c/ cupom</th><th>Por compra</th><th>Usado</th><th>Validade</th><th>Situação</th><th></th></tr></thead><tbody>
      ${lista.map((x) => { const [txt, cls] = sit(x); return `<tr>
        <td><strong>${esc(x.cod)}</strong></td>
        <td>${esc(x.e.destino)}<br><small class="muted">${fData(x.e.dataSaida)} · ${esc(nomeAgencia(x.e._owner))}</small>${x.e.venda?.ativa ? "" : ` <span class="pill pill-yellow" title="O cupom só vale na compra online">sem venda online</span>`}</td>
        <td class="money">${brl(x.c.valor)}<br><small class="muted">cheio ${brl(cheioDe(x.e))}</small></td>
        <td>${esc(x.c.porCompra)}</td><td>${x.usos}${num(x.c.limite) ? ` / ${esc(x.c.limite)}` : ""}</td>
        <td>${x.c.validade ? fData(x.c.validade) : "—"}</td>
        <td><span class="pill ${cls}">${txt}</span></td>
        <td class="acoes"><button class="ic" data-cup="ed" data-ex="${esc(x.id)}" data-cod="${esc(x.cod)}" title="Editar"><i class="fa-solid fa-pen"></i></button>
          <button class="ic danger" data-cup="del" data-ex="${esc(x.id)}" data-cod="${esc(x.cod)}" title="Excluir"><i class="fa-solid fa-trash"></i></button></td></tr>`; }).join("")}
    </tbody></table></div>` : `<div class="empty"><i class="fa-solid fa-tags"></i><p>${todos.length ? "Nenhum cupom com esse filtro." : "Nenhum cupom ainda. Crie o primeiro em Novo cupom."}</p></div>`}
  </section>`;
  $("#btnNovoCup").onclick = () => formCupomVarias();
  $("#cupEx").onchange = (e) => { CUP.ex = e.target.value; render(); };
  $("#cupBusca").addEventListener("input", (e) => { CUP.busca = e.target.value; const pos = e.target.selectionStart; render(); const b = $("#cupBusca"); b.focus(); b.setSelectionRange(pos, pos); });
  $$("[data-cup]").forEach((b) => b.addEventListener("click", () => {
    const { ex: id, cod } = b.dataset, own = dono(id);
    if (b.dataset.cup === "ed") return formCupom(id, own, cod, () => { fecharModal(); render(); });
    confirmar(`Excluir o cupom <strong>${esc(cod)}</strong> de ${esc(S.excursoes[id].destino)}? Quem já comprou com ele não é afetado.`, async () => {
      await remove(ref(db, `excursoes/${own}/${id}/cupons/${cod}`)); toast("Cupom excluído");
    }, "Excluir");
  }));
}
/** Novo cupom em uma ou várias excursões: o valor com desconto é calculado para cada uma */
function formCupomVarias() {
  const hoje = R.hojeBR();
  const lista = ordenar(S.excursoes, "dataSaida").filter(([, e]) => (e.dataSaida || "") >= hoje);
  if (!lista.length) return toast("Não há excursões futuras para receber o cupom.", "erro");
  abrirModal("Novo cupom", `
    <form id="fCupV" class="form-grid">
      <label>Código do cupom<input name="codigo" required maxlength="30" placeholder="Ex.: AMIGOS10" style="text-transform:uppercase"></label>
      <label>Tipo de desconto<select name="tipo"><option value="reais">Desconto em R$</option><option value="pct">Desconto em %</option><option value="final">Valor final por pessoa (R$)</option></select></label>
      <label>Valor<input type="number" step="0.01" min="0.01" name="valor" required></label>
      <label>Vale para quantas pessoas por compra<input type="number" min="1" max="20" step="1" name="porCompra" required value="5"></label>
      <label>Limite de pessoas por excursão (0 = sem limite)<input type="number" min="0" step="1" name="limite" value="0"></label>
      <label>Válido até (opcional)<input type="date" name="validade"></label>
      <label class="check span2"><input type="checkbox" name="ativo" checked> Cupom ativo</label>
      <div class="span2">
        <label class="check"><input type="checkbox" id="cupTodas"> Todas as excursões da lista</label>
        <div class="cup-lista" id="cupLista">${lista.map(([id, e]) => `<label class="cup-ex"><input type="checkbox" data-ex="${esc(id)}"><span><strong>${esc(e.destino)}</strong><small data-prev="${esc(id)}"></small></span></label>`).join("")}</div>
      </div>
    </form>`, [
    { html: "Cancelar", acao: fecharModal },
    { html: `<i class="fa-solid fa-floppy-disk"></i> Criar cupom`, classe: "btn-primary", acao: async () => {
      const f = $("#fCupV");
      if (!f.reportValidity()) return;
      const d = lerForm(f), cod = normCupom(d.codigo);
      if (cod.length < 3) return toast("O código precisa de pelo menos 3 letras ou números.", "erro");
      const marcadas = $$("#cupLista [data-ex]:checked").map((c) => c.dataset.ex);
      if (!marcadas.length) return toast("Escolha pelo menos uma excursão.", "erro");
      const upd = {}, pulou = [];
      marcadas.forEach((id) => {
        const e = S.excursoes[id], valor = R.valorComCupom(cheioDe(e), d.tipo, d.valor);
        if (e.cupons?.[cod] || !valor) return pulou.push(e.destino);
        upd[`excursoes/${dono(id)}/${id}/cupons/${cod}`] = { valor, porCompra: Math.max(1, parseInt(d.porCompra, 10) || 1), limite: Math.max(0, parseInt(d.limite, 10) || 0), validade: d.validade || null, ativo: !!d.ativo, criadoEm: Date.now() };
      });
      const n = Object.keys(upd).length;
      if (!n) return toast("Nenhuma excursão marcada pode receber este cupom.", "erro");
      try {
        await update(ref(db), upd);
        fecharModal();
        toast(`Cupom ${cod} criado em ${n} excursão(ões)${pulou.length ? `. Fora: ${pulou.join(", ")}` : ""}`);
      } catch (err) { falha(err); }
    } }
  ], true);
  const f = $("#fCupV");
  const previa = () => {
    const d = lerForm(f), cod = normCupom(d.codigo);
    lista.forEach(([id, e]) => {
      const cheio = cheioDe(e), valor = R.valorComCupom(cheio, d.tipo, d.valor), el = $(`[data-prev="${id}"]`);
      el.textContent = `${fData(e.dataSaida)} · cheio ${brl(cheio)}${e.cupons?.[cod] ? " · já tem este cupom" : !num(d.valor) ? "" : valor ? ` · com cupom ${brl(valor)}` : " · desconto não se aplica"}${e.venda?.ativa ? "" : " · sem venda online"}`;
    });
  };
  f.addEventListener("input", previa);
  f.addEventListener("submit", (ev) => ev.preventDefault());
  $("#cupTodas").onchange = (ev) => $$("#cupLista [data-ex]").forEach((c) => { c.checked = ev.target.checked; });
  previa();
}

/* Vitrine: página para personalizar a vitrine de uma excursão, com prévia ao lado. Abre pela lista de Excursões. */
const VIT = { exId: null, sujo: false };
const novosDados = (d) => ({ empresa: d?.empresa || "", assentos: d?.assentos || "", categoria: d?.categoria || "", descricao: d?.descricao || "", itens: Object.values(d?.itens || {}) });
function carregarVit(exId, ex) {
  const fotos = (l) => Object.values(l || {}).filter((x) => x?.caminho).map((x) => ({ ...x }));
  const comum = ex.vitrine?.veiculo; // dados antigos, de quando valiam para todas as fotos
  Object.assign(VIT, { exId, sujo: false, comum: comum || null, fotoSel: null, titulo: ex.vitrine?.titulo || "", descricao: ex.descricao || "", aviso: ex.vitrine?.aviso || "",
    ocultarPreco: ex.vitrine?.ocultarPreco === true, local: fotos(ex.fotosLocal), veiculos: fotos(ex.fotosVeiculos).map((f) => ({ ...f, dados: novosDados(f.dados || comum) })),
    opcionais: Object.fromEntries(R.opcionaisDe(ex).map((o) => [o.id, fotos(ex.fotosOpcionais?.[o.id])])) });
}
function viewVitrine() {
  const sel = seletorExcursao();
  if (!sel) return semExcursao("Vitrine", "fa-store");
  const exId = S.exSel, ex = S.excursoes[exId], own = dono(exId);
  if ($("#fVit")?.dataset.ex === exId) return; // os dados mudaram no banco: não apaga o que está sendo digitado
  if (VIT.exId !== exId || !VIT.sujo) carregarVit(exId, ex);
  $("#workspace").innerHTML = `
  <section class="panel">
    ${toolbar("Vitrine da excursão", "fa-store", tbBtn("btnVitExc", "fa-arrow-left", "Excursões") + tbBtn("btnVitAbrir", "fa-arrow-up-right-from-square", "Abrir vitrine") + tbBtn("btnVitSalvar", "fa-floppy-disk", "Salvar", "tool-accent"), false)}
    <div class="subbar">${sel}</div>
    <div class="vit-grade">
      <form id="fVit" data-ex="${esc(exId)}" class="form-grid">
        <label class="span2">Título na vitrine (opcional)<input data-v="titulo" maxlength="120" value="${esc(VIT.titulo)}" placeholder="${esc(ex.destino)}"></label>
        <label class="span2">Descrição da excursão (opcional)<textarea data-v="descricao" rows="6" maxlength="1500" placeholder="O que está incluso, roteiro, observações…">${esc(VIT.descricao)}</textarea><small class="muted">Aparece também na página de reserva e no catálogo do site.</small></label>
        <div class="span2" id="vitFotosLocal"></div>
        <div class="span2" id="vitFotosVeic"></div>
        <div class="span2" id="vitDadosVeic"></div>
        <label class="span2">Aviso abaixo das fotos dos veículos<input data-v="aviso" maxlength="200" value="${esc(VIT.aviso)}" placeholder="${esc(AVISO_VEICULOS)}"></label>
        <div class="span2" id="vitAdicionais">${R.opcionaisDe(ex).length
          ? `<strong style="display:block;margin-bottom:8px">Adicionais</strong>${R.opcionaisDe(ex).map((o) => `<div data-adicional="${esc(o.id)}" style="margin-bottom:12px"></div>`).join("")}`
          : `<small class="muted">Esta excursão não tem adicionais. Para cadastrar, use Editar na lista de Excursões.</small>`}</div>
        <label class="check span2"><input type="checkbox" id="vitPreco" ${VIT.ocultarPreco ? "checked" : ""}> Não mostrar os preços na vitrine</label>
      </form>
      <aside class="vit-moldura" aria-label="Prévia da vitrine"><strong class="vit-rotulo">Prévia</strong><div class="vt vit-previa" id="vitPrevia"></div></aside>
    </div>
  </section>`;
  ligarSeletor();
  const previa = () => montarVitrine($("#vitPrevia"), {
    destino: ex.destino, agencia: nomeAgencia(own), dataSaida: ex.dataSaida, horaSaida: ex.horaSaida, dataRetorno: ex.dataRetorno, horaRetorno: ex.horaRetorno,
    localSaida: ex.localSaida, saidas: R.saidasDe(ex), valorCent: R.precoPessoaCent(ex), folder: ex.folder, descricao: VIT.descricao.trim(), fotosLocal: VIT.local, fotosVeiculos: VIT.veiculos,
    opcionais: R.opcionaisDe(ex), fotosOpcionais: VIT.opcionais,
    vitrine: { titulo: VIT.titulo.trim(), aviso: VIT.aviso.trim(), ocultarPreco: VIT.ocultarPreco, veiculo: VIT.veiculos.length ? null : VIT.comum }
  }, () => {}, ex.venda?.ativa ? "Comprar" : "Escolher poltrona", VIT.veiculos.indexOf(VIT.fotoSel));
  const mudou = () => { VIT.sujo = true; previa(); };
  caixaFotos($("#vitFotosLocal"), VIT.local, "Fotos do local", "Aparecem no alto da página. Sem fotos, aparece o folder.", `local-${ex.destino}`, mudou);
  /* Dados do veículo: valem para a foto escolhida; cada foto guarda os seus */
  const formDados = () => {
    const box = $("#vitDadosVeic"), lista = VIT.veiculos;
    if (!lista.length) { box.innerHTML = `<small class="muted">Adicione uma foto para preencher os dados do veículo.</small>`; return; }
    if (!lista.includes(VIT.fotoSel)) VIT.fotoSel = lista[0];
    const f = VIT.fotoSel, d = f.dados ||= novosDados();
    $$("#vitFotosVeic .veic-foto").forEach((el) => el.classList.toggle("sel", lista[+el.dataset.i] === f));
    box.innerHTML = `<div class="form-grid">
      <strong class="span2">Dados do veículo da foto ${lista.indexOf(f) + 1}</strong>
      <label>Empresa de transporte<input data-vv="empresa" maxlength="80" value="${esc(d.empresa)}"></label>
      <label>Quantidade de assentos<input data-vv="assentos" type="number" min="1" max="99" value="${esc(d.assentos)}" placeholder="${veiculosDe(ex)[0] ? veic(veiculosDe(ex)[0][1].tipo).cap : ""}"></label>
      <label class="span2">Categoria<select data-vv="categoria"><option value="">Não informar</option>${CATEGORIAS_VEICULO.map((c) => `<option ${c === d.categoria ? "selected" : ""}>${esc(c)}</option>`).join("")}</select></label>
      <div class="span2 vit-itens">${ITENS_VEICULO.map(([k, nome]) => `<label class="check"><input type="checkbox" data-item="${k}" ${d.itens.includes(k) ? "checked" : ""}> ${nome}</label>`).join("")}</div>
      <label class="span2">Descrição do veículo (opcional)<textarea data-vv="descricao" rows="3" maxlength="500" placeholder="Aparece ao lado da foto">${esc(d.descricao)}</textarea></label>
      ${lista.length > 1 ? `<div class="span2"><button type="button" class="btn btn-light btn-sm" id="vitCopiar"><i class="fa-solid fa-copy"></i> Usar estes dados nas outras fotos</button></div>` : ""}
    </div>`;
    $$("[data-vv]", box).forEach((el) => el.addEventListener("input", () => { d[el.dataset.vv] = el.value; mudou(); }));
    $$("[data-item]", box).forEach((el) => el.addEventListener("change", () => { d.itens = $$("[data-item]:checked", box).map((c) => c.dataset.item); mudou(); }));
    const copiar = $("#vitCopiar");
    if (copiar) copiar.onclick = () => { lista.forEach((x) => { if (x !== f) x.dados = novosDados(d); }); mudou(); toast("Dados copiados para as outras fotos"); };
  };
  caixaFotos($("#vitFotosVeic"), VIT.veiculos, "Fotos dos veículos", "Toque em uma foto para preencher os dados do veículo dela.", `veiculos-${ex.destino}`, () => { mudou(); formDados(); previa(); }, true);
  $("#vitFotosVeic").addEventListener("click", (e) => {
    const el = e.target.closest(".veic-foto");
    if (!el || e.target.closest("button")) return;
    VIT.fotoSel = VIT.veiculos[+el.dataset.i];
    formDados(); previa();
  });
  formDados();
  R.opcionaisDe(ex).forEach((o) => caixaFotos($(`[data-adicional="${o.id}"]`), VIT.opcionais[o.id], `Fotos de ${o.titulo}`, "Sem fotos, aparece só o texto do adicional.", `adicional-${o.titulo}`, mudou));
  $$("[data-v]", $("#fVit")).forEach((el) => el.addEventListener("input", () => { VIT[el.dataset.v] = el.value; mudou(); }));
  $("#vitPreco").onchange = (e) => { VIT.ocultarPreco = e.target.checked; mudou(); };
  $("#fVit").addEventListener("submit", (e) => e.preventDefault());
  $("#btnVitExc").onclick = () => navegar("excursoes");
  $("#btnVitAbrir").onclick = () => window.open(urlPoltrona(exId), "_blank", "noopener");
  $("#btnVitSalvar").onclick = async () => {
    const titulo = VIT.titulo.trim(), aviso = VIT.aviso.trim(), descricao = VIT.descricao.trim();
    const limpar = (d = novosDados()) => {
      const assentos = Math.max(0, parseInt(d.assentos, 10) || 0);
      return d.empresa.trim() || assentos || d.categoria || d.descricao.trim() || d.itens.length
        ? { empresa: d.empresa.trim() || null, assentos: assentos || null, categoria: d.categoria || null, descricao: d.descricao.trim() || null, itens: d.itens.length ? d.itens : null } : null;
    };
    const veiculo = VIT.veiculos.length ? null : VIT.comum; // com fotos, os dados ficam em cada foto
    const vitrine = titulo || aviso || VIT.ocultarPreco || veiculo ? { titulo: titulo || null, aviso: aviso || null, ocultarPreco: VIT.ocultarPreco, veiculo } : null;
    const fotosOpcionais = Object.fromEntries(Object.entries(VIT.opcionais).filter(([, l]) => l.length));
    try {
      await update(ref(db, `excursoes/${own}/${exId}`), { descricao: descricao || null, vitrine, atualizadoEm: Date.now(),
        fotosLocal: VIT.local.length ? VIT.local : null, fotosVeiculos: VIT.veiculos.length ? VIT.veiculos.map((f) => ({ caminho: f.caminho, raw: f.raw || "", dados: limpar(f.dados) })) : null, fotosOpcionais: Object.keys(fotosOpcionais).length ? fotosOpcionais : null });
      VIT.sujo = false;
      toast("Vitrine salva");
      await sincronizarSite(exId, own, { ...S.excursoes[exId], descricao }).catch((err) => console.warn("site", err));
    } catch (err) { falha(err); }
  };
  previa();
}

function viewFinanceiro() {
  const sel = seletorExcursao();
  if (!sel) return semExcursao("Financeiro", "fa-sack-dollar");
  const exId = S.exSel, ex = S.excursoes[exId];
  const todos = viajantesEx(exId);
  const previsto = todos.reduce((s, [, p]) => s + num(p.valor), 0);
  const recebido = todos.reduce((s, [, p]) => s + pagoDe(p), 0);
  const aReceber = todos.reduce((s, [, p]) => s + Math.max(0, num(p.valor) - pagoDe(p)), 0);
  const quitados = todos.filter(([, p]) => statusPag(p).id === "pago").length;
  const pct = previsto ? Math.min(100, Math.round((recebido / previsto) * 100)) : 0;
  const termo = S.finBusca.toLowerCase();
  const lista = todos.filter(([, p]) => (!S.finFiltro || statusPag(p).id === S.finFiltro) && (!termo || p.nome.toLowerCase().includes(termo)));
  const liberadas = R.passagensLiberadas(todos);

  $("#workspace").innerHTML = `
  <section class="panel">
    ${toolbar("Financeiro da excursão", "fa-sack-dollar", tbBtn("btnIrVia", "fa-users", "Viajantes") + tbBtn("btnRelCustos", "fa-file-invoice-dollar", "Custos") + tbBtn("btnRelPag", "fa-money-check-dollar", "Quem pagou (Asaas)") + tbBtn("btnVendaFin", "fa-cart-shopping", "Venda online") + tbBtn("btnLinkFin", "fa-link", "Link de inscrição"))}
    <div class="subbar">${sel}
      <input type="search" id="finBusca" class="search" placeholder="Buscar viajante..." value="${esc(S.finBusca)}">
      <select id="finFiltro" class="search" style="flex:0 0 170px">
        <option value="">Todas as situações</option>
        ${[["pendente", "Pendente"], ["parcial", "Parcial"], ["pago", "Pago"], ["isento", "Sem valor"]].map(([k, n]) => `<option value="${k}" ${S.finFiltro === k ? "selected" : ""}>${n}</option>`).join("")}
      </select>
    </div>
    <div class="cards-fin">
      <div class="card-fin"><small>Valor previsto</small><strong>${brl(previsto)}</strong></div>
      <div class="card-fin verde"><small>Recebido</small><strong>${brl(recebido)}</strong><div class="bar"><span style="width:${pct}%"></span></div></div>
      <div class="card-fin vermelho"><small>A receber</small><strong>${brl(aReceber)}</strong></div>
      <div class="card-fin"><small>Viajantes quitados</small><strong>${quitados}/${todos.length}</strong></div>
    </div>
    ${lista.length ? `<div class="table-wrap" style="margin-top:12px"><table class="grid">
      <thead><tr><th>#</th><th>Viajante</th><th>Forma</th><th>Valor</th><th>Pago</th><th>Saldo</th><th>Situação</th><th></th></tr></thead>
      <tbody>${lista.map(([pid, p], i) => {
        const pago = pagoDe(p), saldo = Math.max(0, num(p.valor) - pago), tel = soDig(p.telefone);
        return `<tr${p.responsavel ? ` class="dep"` : ""}>
          <td>${i + 1}</td>
          <td><strong>${nomeZap(pid, p.nome)}</strong>${p.colo ? ` <span class="pill pill-yellow">colo</span>` : ""}${p.guia ? ` <span class="pill pill-guia" title="Guia — isento de pagamento"><i class="fa-solid fa-flag"></i> guia</span>` : ""}<br><small class="muted">${esc(p.telefone || "")}</small></td>
          <td>${esc(p.formaPagamento || "—")}</td>
          <td>${brl(p.valor)}</td>
          <td class="money">${brl(pago)}</td>
          <td><strong>${brl(saldo)}</strong></td>
          <td>${pillStatus(p)}</td>
          <td class="acoes">
            ${botaoPassagem(pid, liberadas)}
            <button class="ic" title="Registrar pagamento" data-a="pag" data-id="${pid}"><i class="fa-solid fa-plus"></i></button>
            ${saldo > 0 ? `<button class="ic" title="Marcar como pago (quitar)" data-a="quitar" data-id="${pid}"><i class="fa-solid fa-check-double"></i></button>` : ""}
            <button class="ic" title="Histórico e valor" data-a="hist" data-id="${pid}"><i class="fa-solid fa-clock-rotate-left"></i></button>
            <button class="ic ic-txt" title="Acrescentar ou tirar opcionais${p.origem === "venda" ? " (ajusta a cobrança no Asaas)" : ""}" data-a="opc" data-id="${pid}"><i class="fa-solid fa-square-plus"></i><span>Opcionais</span></button>
            ${p.origem === "venda" ? "" : `<button class="ic ic-txt ${p.guia ? "ativo" : ""}" title="${p.guia ? "Tirar de guia (volta a pagar)" : "Marcar como guia (isento de pagamento)"}" data-a="guia" data-id="${pid}"><i class="fa-solid fa-flag"></i><span>${p.guia ? "Guia ✓" : "Guia"}</span></button>`}
            <button class="ic danger" title="Excluir viajante${p.origem === "venda" ? " (cancela no Asaas)" : ""}" data-a="delv" data-id="${pid}"><i class="fa-solid fa-trash"></i></button>
            ${saldo > 0 && tel.length >= 10 ? linkCobrar(tel, `Olá, ${p.nome.split(" ")[0]}! Passando para lembrar do saldo de ${brl(saldo)} da excursão ${ex.destino} (${fData(ex.dataSaida)}).`, p.pedido) : ""}
          </td></tr>`;
      }).join("")}</tbody></table></div>`
    : `<div class="empty"><i class="fa-solid fa-sack-dollar"></i><p>${todos.length ? "Nenhum viajante nesta situação." : "Cadastre viajantes para acompanhar os pagamentos."}</p></div>`}
  </section>`;
  ligarSeletor();
  $("#btnIrVia").onclick = () => irPara("viajantes", exId);
  $("#btnLinkFin").onclick = () => mostrarLink(exId);
  $("#btnVendaFin").onclick = () => painelVenda(exId);
  $("#btnRelCustos").onclick = () => relatorioCustos(exId);
  $("#btnRelPag").onclick = () => relatorioPagamentos(exId);
  $("#finFiltro").onchange = (e) => { S.finFiltro = e.target.value; render(); };
  $("#finBusca").addEventListener("input", (e) => {
    S.finBusca = e.target.value; const pos = e.target.selectionStart; render();
    const b = $("#finBusca"); b.focus(); b.setSelectionRange(pos, pos);
  });
  $$("[data-a]", $("#workspace")).forEach((b) => b.addEventListener("click", () => {
    const pid = b.dataset.id;
    if (b.dataset.a === "pag") formPagamento(exId, pid);
    if (b.dataset.a === "hist") historicoPagamentos(exId, pid);
    if (b.dataset.a === "opc") formOpcionaisFin(exId, pid);
    if (b.dataset.a === "guia") alternarGuia(exId, pid);
    if (b.dataset.a === "delv") excluirViajante(exId, pid);
    if (b.dataset.a === "passagem") enviarPassagem(exId, pid);
    if (b.dataset.a === "quitar") {
      const p = S.viajantes[exId][pid], saldo = Math.max(0, num(p.valor) - pagoDe(p));
      confirmar(`Registrar pagamento de <strong>${brl(saldo)}</strong> e marcar <strong>${esc(p.nome)}</strong> como pago?`,
        () => registrarPagamento(exId, pid, { valor: saldo, data: hoje(), forma: p.formaPagamento || "Pix", obs: "Quitação" }), "Marcar como pago");
    }
  }));
  const pagLinhas = [];
  todos.forEach(([, p]) => Object.values(p.pagamentos || {}).sort((a, b) => String(a.data).localeCompare(String(b.data)))
    .forEach((x) => pagLinhas.push([p.nome, fData(x.data), brl(x.valor), x.forma || "", x.obs || "", x.por || ""])));
  S.exportar = { titulo: `Financeiro ${ex.destino} ${fData(ex.dataSaida)}`,
    sub: `${tituloEx(ex)} · previsto ${brl(previsto)} · recebido ${brl(recebido)} · a receber ${brl(aReceber)}`,
    sheets: [
      { nome: "Financeiro", colunas: ["#", "Viajante", "Telefone", "Forma", "Valor", "Pago", "Saldo", "Situação"],
        linhas: lista.map(([, p], i) => [i + 1, p.nome, p.telefone || "", p.formaPagamento || "", brl(p.valor), brl(pagoDe(p)), brl(Math.max(0, num(p.valor) - pagoDe(p))), statusPag(p).nome])
          .concat([["", "TOTAL", "", "", brl(previsto), brl(recebido), brl(aReceber), `${quitados}/${todos.length} quitados`]]) },
      { nome: "Pagamentos", colunas: ["Viajante", "Data", "Valor", "Forma", "Observação", "Registrado por"], linhas: pagLinhas }
    ] };
}

/* ---------- Financeiro: acrescentar/tirar opcionais de um viajante ----------
   Compra online: o servidor ajusta o Asaas (refaz a cobrança, cria cobrança extra ou desconta das parcelas em aberto).
   Viajante cadastrado no sistema: muda os opcionais e o valor a pagar pela diferença. */
async function formOpcionaisFin(exId, pid) {
  const own = dono(exId), ex = S.excursoes[exId], p = S.viajantes[exId]?.[pid];
  if (!p) return;
  const opcsEx = R.opcionaisDe(ex);
  const tem = p.opcionais || {};
  const preco = (o) => Math.max(0, R.centavos(o?.valor));
  const lista = [...opcsEx.map((o) => ({ id: o.id, titulo: o.titulo, valorCent: tem[o.id] ? preco(tem[o.id]) : o.valorCent, tem: !!tem[o.id] })),
    ...Object.entries(tem).filter(([id]) => !opcsEx.some((o) => o.id === id)).map(([id, o]) => ({ id, titulo: o.titulo || "Opcional", valorCent: preco(o), tem: true, saiu: true }))];
  if (!lista.length) {
    return abrirModal(`Opcionais — ${p.nome}`, `<div class="empty"><i class="fa-solid fa-square-plus"></i>
      <p>A excursão <strong>${esc(ex.destino)}</strong> ainda não tem opcionais cadastrados.</p>
      <p class="muted">Cadastre em <strong>Excursões → editar a excursão → Opcionais</strong> (ex.: almoço, passeio, camisa). Depois volte aqui para acrescentar ou tirar de cada viajante.</p></div>`,
      [{ html: "Fechar", acao: fecharModal }, { html: `<i class="fa-solid fa-pen"></i> Editar excursão`, classe: "btn-primary", acao: () => { fecharModal(); formExcursao(exId); } }]);
  }
  const online = p.origem === "venda" && p.pedido;
  let ped = null;
  if (online) {
    try { ped = (await get(ref(db, `pedidos/${own}/${exId}/${p.pedido}`))).val(); } catch (e) { return falha(e); }
    if (!ped) return toast("Compra online não encontrada.", "erro");
    if (!["aguardando", "parcial", "pago"].includes(ped.status)) return toast("Esta compra online está encerrada (cancelada ou expirada).", "erro");
  }
  const pagou = ped && ((ped.recebidoCent || 0) > 0 || ped.status !== "aguardando");
  const aviso = !online ? (p.guia ? `${esc(p.nome.split(" ")[0])} é guia: os opcionais ficam registrados, mas o valor continua zero.` : `O valor a pagar de ${esc(p.nome.split(" ")[0])} muda pela diferença.`)
    : !pagou ? `<strong>Compra online #${esc(p.pedido.slice(-6).toUpperCase())}</strong> sem pagamento: a cobrança é <strong>refeita no Asaas</strong> com o novo total (${esc(ped.formaTxt || "")}). O cliente recebe a cobrança nova e a anterior deixa de valer.`
    : `<strong>Compra online #${esc(p.pedido.slice(-6).toUpperCase())}</strong> com pagamento (recebido ${brlC(ped.recebidoCent)} de ${brlC(ped.totalCent)}).
       <br>• Acrescentar: o cliente recebe uma <strong>cobrança extra</strong> da diferença (Pix, boleto ou cartão).
       <br>• Tirar: a diferença é <strong>descontada das parcelas em aberto</strong> no Asaas; se não houver parcela em aberto suficiente, o que sobrar fica <strong>a devolver</strong> (estorno pelo Asaas).`;
  const atualCent = online ? (ped.viajantes?.[pid]?.valorCent ?? R.centavos(p.valor)) : R.centavos(p.valor);
  abrirModal(`Opcionais — ${p.nome}`, `
    <div class="alerta amarelo fin-opc-aviso"><i class="fa-solid fa-circle-info"></i><span>${aviso}</span></div>
    <div class="opc-escolha" id="finOpcs"><span><i class="fa-solid fa-square-plus"></i> Opcionais</span>
      ${lista.map((o) => `<label class="check"><input type="checkbox" data-opc="${esc(o.id)}" data-cent="${o.valorCent}" data-tinha="${o.tem ? 1 : 0}" ${o.tem ? "checked" : ""}>
        ${esc(o.titulo)} <small class="muted">${o.valorCent ? `+ ${brlC(o.valorCent)}` : "sem custo"}${o.saiu ? " · não está mais na excursão" : ""}</small></label>`).join("") || `<small class="muted">Esta excursão não tem opcionais cadastrados.</small>`}
    </div>
    <div class="dl" style="margin-top:12px">${linha("Valor atual do viajante", brlC(atualCent))}${linha("Diferença", `<span id="finOpcDif">${brlC(0)}</span>`)}${p.guia ? "" : linha("Novo valor", `<strong class="money" id="finOpcNovo">${brlC(atualCent)}</strong>`)}</div>`, [
    { html: "Cancelar", acao: fecharModal },
    { html: `<i class="fa-solid fa-floppy-disk"></i> Salvar opcionais`, classe: "btn-primary", acao: async (ev) => {
      const caixas = $$("#finOpcs [data-opc]");
      if (!caixas.some((c) => c.checked !== (c.dataset.tinha === "1"))) return toast("Nenhum opcional foi alterado.", "erro");
      const ids = caixas.filter((c) => c.checked).map((c) => c.dataset.opc);
      const b = ev.currentTarget; b.disabled = true; b.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Salvando…`;
      try {
        if (online) {
          const r = await fetch("/api/pedido-cancelar", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await auth.currentUser.getIdToken()}` },
            body: JSON.stringify({ pedido: p.pedido, acao: "opcionais", viajantes: { [pid]: ids } }) });
          const d = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(d.erro || "Não foi possível alterar os opcionais.");
          fecharModal();
          const msg = d.refeita ? `Opcionais salvos. Cobrança refeita no Asaas: ${brlC(d.totalCent)}.`
            : d.cobranca?.somada ? `Opcionais salvos. ${brlC(d.cobranca.valorCent)} somados numa parcela em aberto.`
            : d.cobranca ? `Opcionais salvos. Cobrança extra de ${brlC(d.cobranca.valorCent)} criada para o cliente.`
            : d.aDevolverCent ? `Opcionais salvos. Faltou parcela em aberto: devolva ${brlC(d.aDevolverCent)} ao cliente pelo Asaas (estorno).`
            : d.ajustes?.length ? "Opcionais salvos. A diferença foi descontada das parcelas em aberto." : "Opcionais salvos.";
          toast(msg, d.aDevolverCent ? "erro" : "ok");
        } else {
          const reg = {};
          lista.filter((o) => ids.includes(o.id)).forEach((o) => { reg[o.id] = tem[o.id] || { titulo: o.titulo.slice(0, 80), valor: R.reais(o.valorCent) }; });
          await update(ref(db, `viajantes/${own}/${exId}/${pid}`), { opcionais: Object.keys(reg).length ? reg : null, valor: p.guia ? 0 : R.reais(Math.max(0, atualCent + diferenca())) });
          fecharModal();
          toast("Opcionais e valor atualizados");
        }
      } catch (e) { b.disabled = false; b.innerHTML = `<i class="fa-solid fa-floppy-disk"></i> Salvar opcionais`; falha(e); }
    } }
  ]);
  const diferenca = () => $$("#finOpcs [data-opc]").reduce((s, c) => s + (c.checked === (c.dataset.tinha === "1") ? 0 : (c.checked ? 1 : -1) * Number(c.dataset.cent)), 0);
  $("#finOpcs").addEventListener("change", () => {
    const dif = diferenca();
    $("#finOpcDif").textContent = `${dif < 0 ? "− " : dif > 0 ? "+ " : ""}${brlC(Math.abs(dif))}`;
    if ($("#finOpcNovo")) $("#finOpcNovo").textContent = brlC(Math.max(0, atualCent + dif));
  });
}

/* ---------- Financeiro: marcar/desmarcar guia (isento de pagamento, até R.MAX_GUIAS_VEICULO por veículo) ---------- */
function alternarGuia(exId, pid) {
  const own = dono(exId), ex = S.excursoes[exId], p = S.viajantes[exId]?.[pid];
  if (!p) return;
  if (p.origem === "venda") return toast("Compra online não pode virar guia.", "erro");
  const nome = esc(p.nome.split(" ")[0]);
  if (!p.guia) {
    const pos = poltronaDe(exId, pid);
    if (pos && R.guiasNoVeiculo(S.poltronas[exId]?.[pos.vk], S.viajantes[exId], pid) >= R.MAX_GUIAS_VEICULO) {
      return toast(`Este veículo já tem ${R.MAX_GUIAS_VEICULO} guias. Mude ${p.nome.split(" ")[0]} de veículo antes de marcar como guia.`, "erro");
    }
    const pago = pagoDe(p);
    return abrirModal("Marcar como guia", `<p><strong>${esc(p.nome)}</strong> passa a ser <strong>guia</strong>: o valor a pagar vira <strong>R$ 0,00</strong> (isento).</p>
      ${p.colo ? `<p class="muted">Deixa de ser criança de colo (guia ocupa poltrona).</p>` : ""}
      ${pago ? `<p class="txt-erro">Já foram registrados ${brl(pago)} de pagamento. Se for devolver, registre a devolução à parte.</p>` : ""}
      <p class="muted">Limite: ${R.MAX_GUIAS_VEICULO} guias por veículo.</p>`, [
      { html: "Cancelar", acao: fecharModal },
      { html: `<i class="fa-solid fa-flag"></i> Marcar ${nome} como guia`, classe: "btn-primary", acao: async () => {
        try { await update(ref(db, `viajantes/${own}/${exId}/${pid}`), { guia: true, valor: 0, formaPagamento: null, colo: false }); fecharModal(); toast(`${p.nome.split(" ")[0]} agora é guia (isento)`); }
        catch (e) { falha(e); }
      } }
    ]);
  }
  const pos = poltronaDe(exId, pid);
  const leito = pos ? R.extraPoltronaCent(ex.veiculos?.[pos.vk]?.tipo, pos.n) : 0;
  const novo = arred(valorPadrao(exId, false, p.idade) + R.reais(R.opcionaisGuardadosCent(p) + leito));
  abrirModal("Tirar de guia", `<p><strong>${esc(p.nome)}</strong> deixa de ser guia e volta a pagar.</p>
    <form id="fTiraGuia" class="form-grid"><label class="span2">Valor a pagar (R$)<input type="number" step="0.01" min="0" name="valor" value="${novo}"></label></form>
    <p class="muted">Sugestão: valor da excursão${R.opcionaisGuardadosCent(p) ? " + opcionais" : ""}${leito ? " + leito" : ""}.</p>`, [
    { html: "Cancelar", acao: fecharModal },
    { html: `<i class="fa-solid fa-check"></i> Tirar de guia`, classe: "btn-primary", acao: async () => {
      try { await update(ref(db, `viajantes/${own}/${exId}/${pid}`), { guia: null, valor: num(lerForm($("#fTiraGuia")).valor) }); fecharModal(); toast(`${p.nome.split(" ")[0]} não é mais guia`); }
      catch (e) { falha(e); }
    } }
  ]);
}

async function registrarPagamento(exId, pid, x) {
  const own = dono(exId), p = S.viajantes[exId][pid], ex = S.excursoes[exId];
  await set(push(ref(db, `viajantes/${own}/${exId}/${pid}/pagamentos`)), {
    valor: Math.round(num(x.valor) * 100) / 100, data: x.data, forma: x.forma || "", obs: x.obs || "", por: P.nome, porUid: U.uid, em: Date.now()
  });
  toast(`Pagamento de ${brl(x.valor)} registrado`);
  notificar(membrosEx(exId), { tipo: "pagamento", titulo: "Pagamento registrado", texto: `${P.nome} registrou ${brl(x.valor)} de ${p.nome} (${ex.destino}).`, link: `#/financeiro/${exId}`, exId });
}

function formPagamento(exId, pid) {
  const p = S.viajantes[exId][pid];
  const saldo = Math.max(0, num(p.valor) - pagoDe(p));
  abrirModal(`Registrar pagamento — ${p.nome}`, `
    <div class="dl" style="margin-bottom:12px">${linha("Valor a pagar", brl(p.valor))}${linha("Já pago", brl(pagoDe(p)))}${linha("Saldo", `<strong class="money">${brl(saldo)}</strong>`)}</div>
    <form id="fPag" class="form-grid">
      <label>Valor recebido (R$)<input type="number" step="0.01" min="0.01" name="valor" required value="${saldo ? saldo.toFixed(2) : ""}"></label>
      <label>Data<input type="date" name="data" required value="${hoje()}"></label>
      <label>Forma<select name="forma">${FORMAS.map((f) => `<option ${f === (p.formaPagamento || "Pix") ? "selected" : ""}>${f}</option>`).join("")}</select></label>
      <label>Observação<input name="obs" placeholder="Ex.: 2ª parcela"></label>
    </form>`, [
    { html: "Cancelar", acao: fecharModal },
    { html: `<i class="fa-solid fa-check"></i> Registrar`, classe: "btn-primary", acao: async () => {
      const f = $("#fPag");
      if (!f.reportValidity()) return;
      try { await registrarPagamento(exId, pid, lerForm(f)); fecharModal(); } catch (e) { falha(e); }
    } }
  ]);
}

function historicoPagamentos(exId, pid) {
  const own = dono(exId), p = S.viajantes[exId][pid];
  const pags = Object.entries(p.pagamentos || {}).sort((a, b) => String(a[1].data).localeCompare(String(b[1].data)));
  abrirModal(`Pagamentos — ${p.nome}`, `
    <form id="fValor" class="form-grid">
      <label>Valor a pagar (R$)<input type="number" step="0.01" min="0" name="valor" value="${esc(num(p.valor))}"></label>
      <label>Forma combinada<select name="formaPagamento"><option value="">—</option>${FORMAS.concat(p.formaPagamento && !FORMAS.includes(p.formaPagamento) ? [p.formaPagamento] : []).map((f) => `<option ${f === p.formaPagamento ? "selected" : ""}>${esc(f)}</option>`).join("")}</select></label>
    </form>
    <h4 class="sub">Histórico (${brl(pagoDe(p))} pagos)</h4>
    <div class="hist">${pags.length ? pags.map(([k, x]) => `<div class="hist-item"><div><strong>${brl(x.valor)}</strong> · ${fData(x.data)} · ${esc(x.forma || "")}<small>${esc(x.obs || "")}${x.por ? " · por " + esc(x.por) : ""}</small></div>
      <button class="ic danger" data-del="${k}" title="Excluir pagamento"><i class="fa-solid fa-trash"></i></button></div>`).join("") : `<p class="vazio">Nenhum pagamento registrado.</p>`}</div>`, [
    { html: "Fechar", acao: fecharModal },
    { html: `<i class="fa-solid fa-plus"></i> Novo pagamento`, acao: () => formPagamento(exId, pid) },
    { html: `<i class="fa-solid fa-floppy-disk"></i> Salvar valor`, classe: "btn-primary", acao: async () => {
      const d = lerForm($("#fValor"));
      try { await update(ref(db, `viajantes/${own}/${exId}/${pid}`), { valor: num(d.valor), formaPagamento: d.formaPagamento || null }); toast("Valor atualizado"); fecharModal(); } catch (e) { falha(e); }
    } }
  ]);
  $$("[data-del]", $("#modalBody")).forEach((b) => b.addEventListener("click", async () => {
    try { await remove(ref(db, `viajantes/${own}/${exId}/${pid}/pagamentos/${b.dataset.del}`)); toast("Pagamento excluído"); historicoPagamentos(exId, pid); } catch (e) { falha(e); }
  }));
}

/* =========================================================
   IMPORTAÇÃO DE PLANILHA DE VIAJANTES
   Formato do Google Forms: Numeração | Carimbo de data/hora | Nome completo | RG | Whatsapp |
   Faixa etaria | Forma de pagamento | OBS | Pagamento  (colunas reconhecidas pelo nome)
========================================================= */
const semAcento = (t) => String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

function mapearColunas(cab) {
  const h = cab.map(semAcento);
  const achar = (teste, exceto = []) => h.findIndex((c, i) => c && teste(c) && !exceto.includes(i));
  const m = {};
  m.forma = achar((c) => c.includes("forma") && c.includes("pag"));
  m.nome = achar((c) => c.includes("nome"));
  m.doc = achar((c) => /^(rg|cpf|cnh|documento|identidade|doc)\b/.test(c) || c === "rg");
  m.tel = achar((c) => /whats|telefone|celular|fone|contato/.test(c));
  m.faixa = achar((c) => /faixa|idade|categoria|tipo de ingresso/.test(c));
  m.obs = achar((c) => /^obs|observ|poltrona/.test(c));
  m.pag = achar((c) => /^pagamento|situac|status|pago/.test(c), [m.forma]);
  m.data = achar((c) => /carimbo|data\/hora|timestamp|^data/.test(c));
  return m;
}

function analisarPlanilha(XLSX, wb, exId) {
  let melhor = null;
  wb.SheetNames.forEach((n) => {
    const linhas = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: null });
    const iCab = linhas.findIndex((l) => (l || []).some((c) => semAcento(c).includes("nome")));
    if (iCab >= 0 && (!melhor || linhas.length > melhor.linhas.length)) melhor = { linhas, iCab };
  });
  if (!melhor) throw new Error("Não encontrei a coluna de nome na planilha.");
  const cab = melhor.linhas[melhor.iCab];
  const m = mapearColunas(cab);
  const cel = (l, k) => (m[k] >= 0 ? l[m[k]] : null);
  const ex = S.excursoes[exId];
  const capV1 = veic(veiculosDe(ex)[0]?.[1]?.tipo).cap;
  const existentes = new Set(viajantesEx(exId).map(([, p]) => semAcento(p.nome)));
  const vistos = new Set();
  const out = [];
  melhor.linhas.slice(melhor.iCab + 1).forEach((l) => {
    const nome = String(cel(l, "nome") ?? "").replace(/\s+/g, " ").trim();
    if (!nome || !/[a-zA-ZÀ-ÿ]/.test(nome) || nome.startsWith("=")) return;
    const faixa = String(cel(l, "faixa") ?? "").trim();
    const precos = [...faixa.matchAll(/R\$\s*([\d.]+(?:,\d{1,2})?)/gi)].map((x) => parseFloat(x[1].replace(/\./g, "").replace(",", ".")));
    const colo = /colo|menor(es)? de [0-6]\b|0 a [0-6] anos/i.test(faixa);
    let docBruto = cel(l, "doc");
    let docNumero = docBruto == null || /^[0\s.\-]*$/.test(String(docBruto)) || String(docBruto).startsWith("=") ? "" : String(docBruto).trim();
    let telBruto = String(cel(l, "tel") ?? "").trim();
    if (/^[0\s]*$/.test(telBruto) || telBruto.startsWith("=")) telBruto = "";
    const td = soDig(telBruto);
    const telefone = td.length === 10 || td.length === 11 ? mascaraTel(td) : (td.length === 12 || td.length === 13) && td.startsWith("55") ? mascaraTel(td.slice(2)) : telBruto;
    const obsBruta = String(cel(l, "obs") ?? "").trim();
    const mp = obsBruta.match(/poltrona\s*(?:n[ºo°.]*\s*)?(\d{1,2})/i);
    const poltrona = mp ? parseInt(mp[1], 10) : null;
    let obs = obsBruta.replace(/poltrona\s*(?:n[ºo°.]*\s*)?\d{1,2}/i, "").replace(/\s+/g, " ").trim();
    const pagTxt = String(cel(l, "pag") ?? "").trim();
    const quitado = /pago integral|quitad|pago total|^pago$|integral|^ok\.?$/i.test(pagTxt);
    if (pagTxt && !quitado) obs = [obs, `Pagamento: ${pagTxt}`].filter(Boolean).join(" · ");
    const idadeCol = m.faixa >= 0 && /^idade$/.test(semAcento(cab[m.faixa])) && !isNaN(parseInt(faixa, 10)) ? parseInt(faixa, 10) : null;
    const dt = cel(l, "data");
    const criadoEm = dt instanceof Date && !isNaN(dt) ? dt.getTime() : typeof dt === "number" && dt > 30000 ? Math.round((dt - 25569) * 86400000) : Date.now();
    const chave = semAcento(nome);
    const dup = existentes.has(chave) || vistos.has(chave);
    vistos.add(chave);
    out.push({
      nome, docTipo: !docNumero && colo ? "CERTIDAO" : /cnh/i.test(cab[m.doc] || "") ? "CNH" : "RG", docNumero, telefone, colo,
      valor: precos.length ? precos[precos.length - 1] : valorPadrao(exId, colo, idadeCol), faixa, _rotulo: precos.length ? semAcento(faixa.replace(/R\$\s*[\d.,]+/gi, "")) : "", formaPagamento: String(cel(l, "forma") ?? "").trim(),
      obs, poltrona: !colo && poltrona && poltrona <= capV1 ? poltrona : null, quitado, idade: idadeCol, criadoEm, dup
    });
  });
  const moda = {};
  out.forEach((o) => { if (o._rotulo) { const c = (moda[o._rotulo] = moda[o._rotulo] || {}); c[o.valor] = (c[o.valor] || 0) + 1; } });
  out.forEach((o) => {
    const c = moda[o._rotulo];
    if (!c) return;
    const comum = +Object.entries(c).sort((a, b) => b[1] - a[1])[0][0];
    if (o.valor !== comum && Math.abs(o.valor - comum) < 1) { o.valorOriginal = o.valor; o.valor = comum; }
    delete o._rotulo;
  });
  return { linhas: out, mapa: m, cab };
}

function importarPlanilha(exId) {
  const inp = document.createElement("input");
  inp.type = "file";
  inp.accept = ".xlsx,.xls,.csv,.ods";
  inp.onchange = async () => {
    const arq = inp.files[0];
    if (!arq) return;
    toast("Lendo planilha...");
    try {
      const XLSX = await carregarXLSX();
      const wb = XLSX.read(await arq.arrayBuffer(), { type: "array", cellDates: true });
      previaImportacao(exId, analisarPlanilha(XLSX, wb, exId), arq.name);
    } catch (e) { falha(e); }
  };
  inp.click();
}

function previaImportacao(exId, { linhas, mapa, cab }, nomeArq) {
  const novos = linhas.filter((l) => !l.dup);
  const comPolt = novos.filter((l) => l.poltrona).length;
  const quit = novos.filter((l) => l.quitado).length;
  const reconhecidas = Object.entries({ nome: "Nome", doc: "Documento", tel: "WhatsApp", faixa: "Faixa etária", forma: "Forma de pagamento", obs: "OBS", pag: "Pagamento" })
    .map(([k, n]) => `<span class="pill ${mapa[k] >= 0 ? "pill-green" : "pill-red"}">${n}${mapa[k] >= 0 ? ": " + esc(String(cab[mapa[k]]).trim()) : " (não encontrada)"}</span>`).join(" ");
  abrirModal(`Importar viajantes — ${nomeArq}`, `
    <div class="stats-mini" style="margin-bottom:10px">
      <span><strong>${novos.length}</strong> novos</span><span><strong>${linhas.length - novos.length}</strong> repetidos (ignorados)</span>
      <span><strong>${comPolt}</strong> com poltrona</span><span><strong>${quit}</strong> pagos integral</span>
    </div>
    <div style="display:flex;flex-wrap:wrap;gap:6px">${reconhecidas}</div>
    <div class="import-prev"><table class="grid">
      <thead><tr><th>Nome</th><th>Documento</th><th>WhatsApp</th><th>Valor</th><th>Forma</th><th>Poltrona</th><th>Obs / pagamento</th></tr></thead>
      <tbody>${linhas.map((l) => `<tr class="${l.dup ? "dup" : ""}"><td>${esc(l.nome)}${l.colo ? ` <span class="pill pill-yellow">colo</span>` : ""}</td><td>${esc(l.docNumero || "—")}</td><td>${esc(l.telefone || "—")}</td>
        <td>${brl(l.valor)}${l.valorOriginal ? `<br><small class="muted" title="Valor na planilha">era ${brl(l.valorOriginal)}</small>` : ""}</td><td>${esc(l.formaPagamento || "—")}</td><td>${l.poltrona || "—"}</td><td>${l.quitado ? `<span class="pill st-pago">Pago integral</span> ` : ""}${esc(l.obs)}</td></tr>`).join("")}</tbody>
    </table></div>
    <label class="check" style="margin-top:12px"><input type="checkbox" id="impPolt" checked> Posicionar nas poltronas indicadas na coluna OBS (veículo 1)</label>
    <label class="check" style="margin-top:8px"><input type="checkbox" id="impPag" checked> Registrar pagamento total para quem está como "Pago integral"</label>`, [
    { html: "Cancelar", acao: fecharModal },
    { html: `<i class="fa-solid fa-file-import"></i> Importar ${novos.length} viajante(s)`, classe: "btn-primary", acao: async () => {
      if (!novos.length) return toast("Nenhum viajante novo para importar.", "erro");
      const optPolt = $("#impPolt").checked, optPag = $("#impPag").checked;
      const own = dono(exId), ex = S.excursoes[exId];
      const vk0 = veiculosDe(ex)[0]?.[0];
      const ocupadas = new Set(Object.keys((S.poltronas[exId] || {})[vk0] || {}).map(Number));
      const upd = {};
      let posicionados = 0;
      novos.forEach((l) => {
        const k = push(ref(db, `viajantes/${own}/${exId}`)).key;
        const dado = { nome: l.nome, docTipo: l.docTipo, docNumero: l.docNumero, telefone: l.telefone, colo: l.colo, valor: l.valor,
          formaPagamento: l.formaPagamento || null, obs: l.obs || null, faixa: l.faixa || null, idade: l.idade, origem: "planilha", criadoEm: l.criadoEm };
        if (optPag && l.quitado && l.valor > 0) dado.pagamentos = { importado: { valor: l.valor, data: hoje(), forma: l.formaPagamento || "", obs: "Importado: pago integral", por: P.nome, porUid: U.uid, em: Date.now() } };
        upd[`viajantes/${own}/${exId}/${k}`] = dado;
        if (optPolt && l.poltrona && vk0 && !ocupadas.has(l.poltrona)) { upd[`poltronas/${own}/${exId}/${vk0}/${l.poltrona}`] = k; ocupadas.add(l.poltrona); posicionados++; }
      });
      try {
        await update(ref(db), upd);
        fecharModal();
        toast(`${novos.length} viajante(s) importado(s)${posicionados ? `, ${posicionados} já na poltrona` : ""}`);
      } catch (e) { falha(e); }
    } }
  ], true);
}
