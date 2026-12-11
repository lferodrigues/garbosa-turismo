// Área do viajante: histórico de viagens, parcelas pagas e em aberto (com 2ª via), excluir pedido, alterar opcionais, meus dados
import * as R from "./venda-regras.js?v=21";
import { mostrarMoldura } from "./moldura.js?v=1";
import { htmlOnibus, avisoEmbarque, etiquetaEmbarque } from "./mapa-onibus.js?v=4";
import { convidarQuandoPuder } from "./instalar.js?v=1";
import { aoMudarSessao, telaAcesso, formPerfil, lerPerfil, salvarPerfil, sair, api, esc } from "./conta-viajante.js?v=17";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const C = () => $("#mcConteudo");
const hoje = R.hojeBR();
let PERFIL = null, CONTA = null, FOTO = null, aba = "viagens";

const inicio = Date.now();
const pronto = () => setTimeout(() => { $("#loading").classList.add("hidden"); $("#conta").classList.remove("hidden"); }, Math.max(0, 900 - (Date.now() - inicio)));

const STATUS = {
  aguardando: { nome: "Aguardando pagamento", cls: "pendente", ic: "fa-hourglass-half" },
  parcial: { nome: "Pagando", cls: "parcial", ic: "fa-circle-half-stroke" },
  pago: { nome: "Pago", cls: "pago", ic: "fa-circle-check" },
  expirado: { nome: "Expirada", cls: "isento", ic: "fa-clock" },
  cancelado: { nome: "Cancelada", cls: "isento", ic: "fa-ban" }
};
const SIT = {
  paga: { nome: "Paga", cls: "pago" }, aberta: { nome: "Em aberto", cls: "parcial" }, vencida: { nome: "Vencida", cls: "pendente" },
  estornada: { nome: "Estornada", cls: "isento" }, cancelada: { nome: "Cancelada", cls: "isento" }
};
const pill = (m, k) => { const s = m[k] || { nome: k, cls: "" }; return `<span class="pill st-${s.cls}">${esc(s.nome)}</span>`; };
const quando = (v) => `${R.fData(v.dataSaida)}${v.horaSaida ? " às " + esc(v.horaSaida) : ""}`;

mostrarMoldura();
aoMudarSessao(async (u) => {
  CONTA = u;
  if (!u) {
    PERFIL = null; topo();
    telaAcesso(C(), { titulo: "Área do cliente", texto: "Entre para ver o financeiro das suas viagens (parcelas pagas e em aberto). Primeira vez? Crie a conta e faça o pré-cadastro." });
    C().insertAdjacentHTML("beforeend", `<p class="mc-rodape"><a href="../index.html"><i class="fa-solid fa-house"></i> Voltar à tela inicial</a> · <a href="../excursoes.html">Catálogo de viagens</a></p>`);
    return pronto();
  }
  try { PERFIL = await lerPerfil(); } catch { PERFIL = null; }
  FOTO = null;
  topo();
  api("/api/minhas-viagens?foto=1").then((r) => { FOTO = r.foto || null; topo(); }).catch(() => {});
  if (!PERFIL?.cpf) {
    formPerfil(C(), PERFIL, { hoje, titulo: "Pré-cadastro do viajante", texto: "Falta pouco! Preencha seus dados uma única vez. Eles serão usados nas suas compras de excursões.",
      botao: "Salvar meu cadastro", aoSalvar: (p) => { PERFIL = p; topo(); abrir("viagens"); } });
    return pronto();
  }
  abrir(aba);
  pronto();
  convidarQuandoPuder({ nome: String(PERFIL.nome || "").split(" ")[0] });   // convite para instalar o app no celular
});

function topo() {
  const u = $("#mcUser");
  u.classList.toggle("hidden", !CONTA);
  $("#mcAbas").classList.toggle("hidden", !CONTA || !PERFIL?.cpf);
  if (CONTA) {
    u.innerHTML = `<span class="mc-quem">${avatar("mc-avatar")} ${esc((PERFIL?.nome || CONTA.email || "").split(" ")[0])}</span><button type="button" class="btn btn-ghost-light btn-sm" id="btnSair"><i class="fa-solid fa-right-from-bracket"></i> Sair</button>`;
    $("#btnSair").onclick = () => sair();
  }
}
/** Foto de perfil (a enviada pela pessoa; senão a do Google; senão o ícone) */
const fotoDaConta = () => FOTO || CONTA?.photoURL || "";
const avatar = (cls) => (fotoDaConta() ? `<img class="${cls}" src="${esc(fotoDaConta())}" alt="" referrerpolicy="no-referrer">` : `<i class="fa-solid fa-circle-user ${cls}-ic"></i>`);

$$("#mcAbas [data-aba]").forEach((b) => b.addEventListener("click", () => abrir(b.dataset.aba)));
function abrir(qual) {
  aba = qual;
  $$("#mcAbas [data-aba]").forEach((b) => b.classList.toggle("ativo", b.dataset.aba === qual));
  if (qual === "dados") return meusDados();
  return historico();
}

/* ---------- histórico ---------- */
async function historico(aviso = "") {
  C().innerHTML = `<p class="mc-carregando"><i class="fa-solid fa-spinner fa-spin"></i> Buscando suas viagens…</p>`;
  let r;
  try { r = await api("/api/minhas-viagens"); }
  catch (e) { C().innerHTML = `<div class="empty"><i class="fa-solid fa-triangle-exclamation"></i><p>${esc(e.message)}</p><button class="btn btn-light btn-sm" id="tentar">Tentar de novo</button></div>`; $("#tentar").onclick = () => historico(); return; }
  if (aba !== "viagens") return;
  if (!r.viagens.length) {
    C().innerHTML = `${aviso ? `<div class="mc-aviso"><i class="fa-solid fa-circle-check"></i> ${aviso}</div>` : ""}<div class="empty"><i class="fa-solid fa-suitcase-rolling"></i><p>Você ainda não tem viagens compradas pela internet.</p>
      <a class="btn btn-primary btn-sm" href="../excursoes.html"><i class="fa-solid fa-map-location-dot"></i> Ver o catálogo de viagens</a></div>`;
    return;
  }
  const proximas = r.viagens.filter((v) => v.dataSaida >= r.hoje && !["expirado", "cancelado"].includes(v.status)).sort((a, b) => a.dataSaida.localeCompare(b.dataSaida));
  const outras = r.viagens.filter((v) => !proximas.includes(v));
  const card = (v) => {
    const st = STATUS[v.status] || { ic: "fa-ticket" };
    const pct = v.totalCent ? Math.min(100, Math.round((v.recebidoCent / v.totalCent) * 100)) : 0;
    return `<button type="button" class="mc-viagem ${v.dataSaida < r.hoje ? "passou" : ""}" data-pedido="${esc(v.pedido)}">
      <span class="mc-data"><strong>${esc(R.fData(v.dataSaida).slice(0, 5))}</strong><small>${esc(v.dataSaida.slice(0, 4))}</small></span>
      <span class="mc-info"><strong>${esc(v.destino)}</strong>
        <small><i class="fa-solid fa-users"></i> ${v.viajantes.length} viajante(s) · ${esc(v.formaTxt)} · pedido #${esc(v.codigo)}</small>
        ${["aguardando", "parcial", "pago"].includes(v.status) ? `<span class="bar"><span style="width:${pct}%"></span></span><small>${R.brl(v.recebidoCent)} pagos de ${R.brl(v.totalCent)}</small>` : ""}
      </span>
      <span class="mc-st">${pill(STATUS, v.status)}<i class="fa-solid fa-chevron-right"></i></span>
    </button>`;
  };
  C().innerHTML = `${aviso ? `<div class="mc-aviso"><i class="fa-solid fa-circle-check"></i> ${aviso}</div>` : ""}${proximas.length ? `<h3 class="cp-sub"><i class="fa-solid fa-plane-departure"></i> Próximas viagens</h3><div class="mc-lista">${proximas.map(card).join("")}</div>` : ""}
    ${outras.length ? `<h3 class="cp-sub"><i class="fa-solid fa-clock-rotate-left"></i> Histórico</h3><div class="mc-lista">${outras.map(card).join("")}</div>` : ""}`;
  $$("[data-pedido]", C()).forEach((b) => b.addEventListener("click", () => detalhe(b.dataset.pedido)));
}

/* ---------- uma viagem: viajantes, parcelas e o que dá para fazer com a compra ---------- */
async function detalhe(pedido, aviso = "") {
  C().innerHTML = `<p class="mc-carregando"><i class="fa-solid fa-spinner fa-spin"></i> Consultando as parcelas no Asaas…</p>`;
  let v;
  try { v = await api(`/api/minhas-viagens?pedido=${encodeURIComponent(pedido)}`); }
  catch (e) { C().innerHTML = `<div class="empty"><p>${esc(e.message)}</p><button class="btn btn-light btn-sm" id="voltar">Voltar</button></div>`; $("#voltar").onclick = () => historico(); return; }
  const abertas = v.parcelasLista.filter((p) => p.situacao === "aberta" || p.situacao === "vencida");
  const prox = abertas[0];
  const acoes = v.acoes || {};
  const ativo = ["aguardando", "parcial", "pago"].includes(v.status);
  C().innerHTML = `
    <button type="button" class="link-btn mc-voltar" id="voltar"><i class="fa-solid fa-arrow-left"></i> Financeiro</button>
    ${aviso ? `<div class="mc-aviso"><i class="fa-solid fa-circle-check"></i> ${aviso}</div>` : ""}
    <div class="mc-cab">
      <div><h2>${esc(v.destino)}</h2><small class="muted">Pedido #${esc(v.codigo)} · comprado em ${new Date(v.criadoEm).toLocaleDateString("pt-BR")}${v.agencia ? ` · ${esc(v.agencia)}` : ""}</small></div>
      ${pill(STATUS, v.status)}
    </div>
    <div class="insc-info mc-info-grid">
      <div><i class="fa-solid fa-calendar-day"></i><small>Saída</small><strong>${quando(v)}</strong></div>
      <div><i class="fa-solid fa-rotate-left"></i><small>Retorno</small><strong>${R.fData(v.dataRetorno)}${v.horaRetorno ? " às " + esc(v.horaRetorno) : ""}</strong></div>
      <div class="span2"><i class="fa-solid fa-location-dot"></i><small>Local de saída</small><strong>${esc(v.localSaida || "A combinar")}</strong></div>
      ${(v.saidas || []).map((s) => `<div class="span2"><i class="fa-solid fa-location-dot"></i><small>Outra saída</small><strong>${esc(R.textoSaida(s))}</strong></div>`).join("")}
    </div>
    ${v.motivo ? `<div class="alerta"><i class="fa-solid fa-circle-info"></i> ${esc(v.motivo)}</div>` : ""}

    <div class="cards-fin mc-totais">
      <div class="card-fin"><small>Total</small><strong>${R.brl(v.totalCent)}</strong></div>
      <div class="card-fin verde"><small>Pago</small><strong>${R.brl(v.pagoCent)}</strong></div>
      <div class="card-fin vermelho"><small>Em aberto</small><strong>${R.brl(v.abertoCent)}</strong></div>
    </div>
    ${v.grupo ? `<a class="btn btn-block btn-zap" target="_blank" rel="noopener" href="${esc(v.grupo)}"><i class="fa-brands fa-whatsapp"></i> Entrar no grupo da excursão</a>` : ""}
    ${prox?.link ? `<a class="btn btn-primary btn-block" target="_blank" rel="noopener" href="${esc(prox.link)}"><i class="fa-solid fa-lock"></i> Pagar ${prox.extra ? "os opcionais" : prox.numero > 1 || v.parcelas > 1 ? `a parcela ${prox.numero}` : "agora"} · ${R.brl(prox.valorCent)}</a>` : ""}

    <h3 class="cp-sub"><i class="fa-solid fa-list-ol"></i> Parcelas · ${esc(v.formaTxt)}</h3>
    <div class="mc-parcelas">${v.parcelasLista.map((p) => {
      const aberta = p.situacao === "aberta" || p.situacao === "vencida";
      return `
      <div class="mc-parc ${p.situacao}">
        <span class="mc-num">${p.numero}/${v.parcelasLista.length}</span>
        <span class="mc-pinfo"><strong>${R.brl(p.valorCent)}${p.extra ? ` <em class="cp-tag polt">opcionais acrescentados</em>` : ""}</strong>
          <small>${p.situacao === "paga" ? `Paga${p.pagaEm ? " em " + R.fData(p.pagaEm) : ""}` : `Vence em ${R.fData(p.vencimento)}`}${p.forma ? " · " + esc(p.forma) : ""}</small></span>
        <span class="mc-pacoes">${pill(SIT, p.situacao)}
          ${aberta && p.link ? `<a class="btn btn-primary btn-sm" target="_blank" rel="noopener" href="${esc(p.link)}">Pagar</a>` : ""}
          ${aberta && p.id && ativo && v.fonte === "asaas" ? `<button type="button" class="btn btn-light btn-sm" data-via="${esc(p.id)}" title="Pix copia e cola, QR Code e boleto"><i class="fa-solid fa-qrcode"></i> 2ª via</button>` : ""}
          ${p.situacao === "paga" && p.link ? `<a class="btn btn-light btn-sm" target="_blank" rel="noopener" href="${esc(p.link)}" title="Comprovante"><i class="fa-solid fa-receipt"></i></a>` : ""}
        </span>
      </div>
      ${aberta && p.id ? `<div class="mc-via hidden" data-via-box="${esc(p.id)}"></div>` : ""}`;
    }).join("") || `<p class="vazio">Sem parcelas.</p>`}</div>
    ${v.fonte === "sistema" && ativo ? `<p class="cp-nota">Não foi possível consultar o Asaas agora; mostrando os pagamentos já registrados.</p>` : ""}

    ${ativo ? `<h3 class="cp-sub"><i class="fa-solid fa-ticket"></i> Passagem</h3>
    ${acoes.passagem ? `<div class="mc-passagem">
      <p><i class="fa-solid fa-circle-check"></i> Compra quitada! ${v.viajantes.length > 1 ? "As passagens estão liberadas" : "Sua passagem está liberada"}: apresente no embarque, no celular ou impressa.</p>
      <div class="mc-gerenciar">
        <button type="button" class="btn btn-primary" id="btnPassagem"><i class="fa-solid fa-ticket"></i> Ver ${v.viajantes.length > 1 ? "as passagens" : "minha passagem"} (PDF)</button>
        <button type="button" class="btn btn-light" id="btnEmailPassagem"><i class="fa-solid fa-envelope"></i> Reenviar por e-mail</button>
      </div>
      <p class="cp-nota" id="emailPassagemSt">${v.emailPassagem ? `Enviada por e-mail para ${esc(v.emailPassagem.para)} em ${new Date(v.emailPassagem.em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}.` : "O e-mail com o PDF é enviado automaticamente quando a compra é quitada."}</p>
    </div>` : `<p class="cp-nota mc-passagem-espera"><i class="fa-solid fa-lock"></i> A passagem fica disponível aqui (e chega no seu e-mail com o PDF) quando a compra estiver quitada${v.abertoCent ? ` — faltam ${R.brl(v.abertoCent)}` : ""}.</p>`}` : ""}

    <h3 class="cp-sub"><i class="fa-solid fa-users"></i> Viajantes</h3>
    <div class="cp-resumo">${v.viajantes.map((x, i) => `<div class="cp-linha"><span>${i + 1}. ${esc(x.nome)}
      ${x.colo ? `<em class="cp-tag colo">colo</em>` : x.poltrona ? `<em class="cp-tag polt">${x.veiculo ? `veículo ${x.veiculo} · ` : ""}poltrona ${x.poltrona}</em>` : ""}
      ${(x.opcionais || []).length ? `<small class="mc-opcs-v"><i class="fa-solid fa-square-plus"></i> ${x.opcionais.map((o) => esc(o.titulo)).join(", ")}</small>` : ""}</span><strong>${R.brl(x.valorCent)}</strong></div>`).join("")}
      ${v.descontoCent ? `<div class="cp-linha desconto"><span><i class="fa-solid fa-tag"></i> Cupom ${esc(v.cupom || "")}</span><strong>− ${R.brl(v.descontoCent)}</strong></div>` : ""}</div>

    ${acoes.editar || acoes.excluir || acoes.poltronas || ativo ? `<h3 class="cp-sub"><i class="fa-solid fa-sliders"></i> Gerenciar compra</h3>
    <div class="mc-gerenciar">
      ${acoes.poltronas ? `<button type="button" class="btn btn-light" id="btnPoltronas"><i class="fa-solid fa-couch"></i> Trocar poltrona</button>` : ""}
      ${acoes.editar ? `<button type="button" class="btn btn-light" id="btnOpcionais"><i class="fa-solid fa-square-plus"></i> ${acoes.soAcrescentar ? "Acrescentar opcionais" : "Acrescentar ou tirar opcionais"}</button>` : ""}
      ${acoes.excluir === "cancelar" ? `<button type="button" class="btn btn-light mc-perigo" id="btnExcluir"><i class="fa-solid fa-trash"></i> Excluir pedido</button>` : ""}
      ${acoes.excluir === "ocultar" ? `<button type="button" class="btn btn-light" id="btnExcluir"><i class="fa-solid fa-eye-slash"></i> Tirar do histórico</button>` : ""}
    </div>
    <div id="mcConfirma"></div>
    ${ativo && !acoes.excluir ? `<p class="cp-nota">Esta compra já tem pagamento, por isso não pode ser excluída por aqui. Para cancelar, <a href="../fale-conosco.html">fale com a agência</a>.</p>` : ""}` : ""}`;
  $("#voltar").onclick = () => historico();
  $$("[data-via]", C()).forEach((b) => b.addEventListener("click", () => mostrarSegundaVia(v, b)));
  if ($("#btnOpcionais")) $("#btnOpcionais").onclick = () => telaOpcionais(v);
  if ($("#btnPoltronas")) $("#btnPoltronas").onclick = () => telaPoltronas(v);
  if ($("#btnPassagem")) $("#btnPassagem").onclick = (ev) => abrirPassagem(v, ev.currentTarget);
  if ($("#btnEmailPassagem")) $("#btnEmailPassagem").onclick = (ev) => reenviarEmail(v, ev.currentTarget);
  if ($("#btnExcluir")) $("#btnExcluir").onclick = () => confirmarExclusao(v);
  window.scrollTo({ top: 0, behavior: "smooth" });
}

/* ---------- 2ª via: Pix copia e cola + QR Code, boleto e linha digitável ---------- */
const campoCopiar = (valor, rotulo) => `<div class="mc-copiar"><input type="text" readonly value="${esc(valor)}" aria-label="${esc(rotulo)}">
  <button type="button" class="btn btn-primary btn-sm" data-copiar><i class="fa-regular fa-copy"></i> Copiar</button></div>`;

async function mostrarSegundaVia(v, botao) {
  const box = $(`[data-via-box="${CSS.escape(botao.dataset.via)}"]`, C());
  if (!box.classList.contains("hidden") && box.dataset.carregado) { box.classList.add("hidden"); return; }
  box.classList.remove("hidden");
  box.innerHTML = `<p class="muted"><i class="fa-solid fa-spinner fa-spin"></i> Gerando a 2ª via…</p>`;
  botao.disabled = true;
  try {
    const r = await api("/api/minhas-viagens", { acao: "segundaVia", pedido: v.pedido, parcela: botao.dataset.via });
    box.dataset.carregado = "1";
    box.innerHTML = `
      <div class="mc-via-topo"><strong>2ª via · ${r.extra ? "opcionais acrescentados" : `parcela ${r.numero}/${r.total}`} · ${R.brl(r.valorCent)}</strong>
        <small>${r.novoVencimento ? `<b>Novo vencimento: ${R.fData(r.vencimento)}</b>` : `Vence em ${R.fData(r.vencimento)}`}</small></div>
      ${r.pix ? `<div class="mc-via-pix">
        ${r.pix.imagem ? `<img src="data:image/png;base64,${esc(r.pix.imagem)}" alt="QR Code do Pix">` : ""}
        <div><h4><i class="fa-brands fa-pix"></i> Pix copia e cola</h4>
          <p class="cp-dica">Abra o app do seu banco, escolha Pix → Copia e cola e cole o código. Ou aponte a câmera para o QR Code.</p>
          ${campoCopiar(r.pix.payload, "Código Pix copia e cola")}</div>
      </div>` : ""}
      ${r.linha ? `<div><h4><i class="fa-solid fa-barcode"></i> Linha digitável do boleto</h4>${campoCopiar(r.linha, "Linha digitável do boleto")}</div>` : ""}
      <div class="mc-via-links">
        ${r.boleto ? `<a class="btn btn-light btn-sm" target="_blank" rel="noopener" href="${esc(r.boleto)}"><i class="fa-solid fa-file-pdf"></i> Boleto em PDF</a>` : ""}
        ${r.link ? `<a class="btn btn-light btn-sm" target="_blank" rel="noopener" href="${esc(r.link)}"><i class="fa-solid fa-arrow-up-right-from-square"></i> ${r.pix || r.linha ? "Outras formas de pagar" : "Abrir página de pagamento"}</a>` : ""}
      </div>
      ${!r.pix && !r.linha ? `<p class="cp-dica">Esta parcela é no cartão de crédito: use a página de pagamento.</p>` : ""}`;
    $$("[data-copiar]", box).forEach((b) => b.addEventListener("click", async () => {
      const inp = b.previousElementSibling;
      try { await navigator.clipboard.writeText(inp.value); } catch { inp.select(); document.execCommand("copy"); }
      b.innerHTML = `<i class="fa-solid fa-check"></i> Copiado`;
      setTimeout(() => { b.innerHTML = `<i class="fa-regular fa-copy"></i> Copiar`; }, 2000);
    }));
    if (r.novoVencimento) {   // a parcela vencida ganhou vencimento novo: volta a ficar "em aberto"
      const linha = botao.closest(".mc-parc");
      const sm = linha?.querySelector(".mc-pinfo small");
      if (sm) sm.textContent = sm.textContent.replace(/Vence em [\d/]+/, `Vence em ${R.fData(r.vencimento)}`);
      linha?.classList.replace("vencida", "aberta");
      const st = linha?.querySelector(".pill");
      if (st) st.outerHTML = pill(SIT, "aberta");
    }
  } catch (e) {
    box.innerHTML = `<p class="login-msg erro">${esc(e.message)}</p>`;
  } finally { botao.disabled = false; }
}

/* ---------- passagem ---------- */
async function abrirPassagem(v, b) {
  // abre a aba antes de chamar o servidor (senão o navegador bloqueia a janela nova)
  const janela = window.open("", "_blank");
  const antes = b.innerHTML;
  b.disabled = true; b.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Abrindo…`;
  try {
    const r = await api("/api/minhas-viagens", { acao: "passagem", pedido: v.pedido });
    if (janela) janela.location.href = r.url; else location.href = r.url;
  } catch (e) {
    janela?.close();
    $("#emailPassagemSt").textContent = e.message;
    $("#emailPassagemSt").classList.add("alerta-txt");
  }
  b.disabled = false; b.innerHTML = antes;
}
async function reenviarEmail(v, b) {
  const st = $("#emailPassagemSt"), antes = b.innerHTML;
  b.disabled = true; b.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Enviando…`;
  st.classList.remove("alerta-txt");
  try {
    const r = await api("/api/minhas-viagens", { acao: "emailPassagem", pedido: v.pedido });
    st.textContent = `Pronto! Enviamos o PDF para ${r.para}. Se não aparecer em alguns minutos, confira a caixa de spam.`;
  } catch (e) { st.textContent = e.message; st.classList.add("alerta-txt"); }
  b.disabled = false; b.innerHTML = antes;
}

/* ---------- trocar poltrona ---------- */
async function telaPoltronas(v) {
  C().innerHTML = `<p class="mc-carregando"><i class="fa-solid fa-spinner fa-spin"></i> Carregando o mapa do ônibus…</p>`;
  let M;
  try { M = await api(`/api/minhas-viagens?pedido=${encodeURIComponent(v.pedido)}&mapa=1`); }
  catch (e) {
    C().innerHTML = `<div class="empty"><i class="fa-solid fa-couch"></i><p>${esc(e.message)}</p><button class="btn btn-light btn-sm" id="voltar">Voltar para a compra</button></div>`;
    $("#voltar").onclick = () => detalhe(v.pedido);
    return;
  }
  const S = { escolhas: Object.fromEntries(M.pessoas.map((p) => [p.vid, p.assento ? { ...p.assento } : null])), ativo: M.pessoas[0]?.vid, veic: null };
  const pessoa = (vid) => M.pessoas.find((p) => p.vid === vid);
  const veic = (id) => M.veiculos.find((x) => x.id === id);
  const primeiro = (n) => String(n || "").split(" ")[0];
  const rotulo = (a) => (a ? `${M.veiculos.length > 1 ? `V${veic(a.vk)?.numero || "?"} · ` : ""}${a.n}` : "sem poltrona");
  const mudou = () => M.pessoas.filter((p) => { const a = S.escolhas[p.vid], b = p.assento; return a && (!b || a.vk !== b.vk || a.n !== b.n); });
  const extra = (vk, n) => R.extraPoltronaCent(veic(vk)?.tipo, n);
  const donoDe = (vk, n) => M.pessoas.find((p) => S.escolhas[p.vid]?.vk === vk && S.escolhas[p.vid]?.n === n);
  const pode = (p, vk, n) => p.veiculos.includes(vk) && extra(vk, n) === p.extraCent;

  C().innerHTML = `
    <button type="button" class="link-btn mc-voltar" id="voltar"><i class="fa-solid fa-arrow-left"></i> Voltar para a compra</button>
    <div class="mc-cab"><div><h2>Trocar poltrona</h2><small class="muted">${esc(M.destino)} · pedido #${esc(M.codigo)}</small></div></div>
    <p class="cp-dica">Toque no nome de quem vai trocar e depois numa poltrona <b class="verde">verde</b>. Tocar na poltrona de outra pessoa da sua compra troca as duas de lugar. O valor da compra não muda.</p>
    ${M.colo.length ? `<p class="cp-nota"><i class="fa-solid fa-baby"></i> No colo: ${esc(M.colo.join(", "))}</p>` : ""}
    <div class="cp-quem" id="pQuem"></div>
    <div class="cp-veics" id="pVeics"></div>
    <div class="cp-legenda"><span><i class="lg livre"></i> Disponível</span><span><i class="lg reservada"></i> Ocupada</span><span><i class="lg minha"></i> Sua compra</span></div>
    <div class="cp-mapa" id="pMapa"></div>
    <div class="cp-resumo" id="pResumo"></div>
    <button type="button" class="btn btn-primary btn-block" id="pSalvar" disabled><i class="fa-solid fa-check"></i> Salvar poltronas</button>
    <p class="login-msg" data-msg></p>`;
  $("#voltar").onclick = () => detalhe(v.pedido);
  const msg = (t, tipo = "erro") => { const m = $("[data-msg]", C()); m.textContent = t; m.className = "login-msg " + tipo; };

  function desenhar() {
    const p = pessoa(S.ativo);
    const meus = p ? M.veiculos.filter((x) => p.veiculos.includes(x.id)) : M.veiculos;
    if (!meus.some((x) => x.id === S.veic)) S.veic = S.escolhas[S.ativo]?.vk && meus.some((x) => x.id === S.escolhas[S.ativo].vk) ? S.escolhas[S.ativo].vk : meus[0]?.id;
    $("#pQuem").innerHTML = M.pessoas.map((x, i) => `<button type="button" class="cp-q ${x.vid === S.ativo ? "ativo" : ""} ok" data-vid="${esc(x.vid)}">
      <span class="ord">${i + 1}</span>${esc(primeiro(x.nome))}<em>${rotulo(S.escolhas[x.vid])}</em></button>`).join("");
    $$("#pQuem [data-vid]").forEach((b) => b.addEventListener("click", () => { S.ativo = b.dataset.vid; desenhar(); }));
    $("#pVeics").innerHTML = meus.length > 1 ? meus.map((x) => `<button type="button" class="vtab ${x.id === S.veic ? "active" : ""}" data-vk="${esc(x.id)}">Veículo ${x.numero} · ${esc(x.nome)}${etiquetaEmbarque(x)}</button>`).join("") : "";
    $$("#pVeics [data-vk]").forEach((b) => b.addEventListener("click", () => { S.veic = b.dataset.vk; desenhar(); }));
    const ve = veic(S.veic);
    if (!ve) { $("#pMapa").innerHTML = `<p class="vazio">Nenhum veículo disponível para ${esc(primeiro(p?.nome))}.</p>`; return; }
    const ocup = new Set(ve.ocupadas);
    const seat = (n) => {
      const dono = donoDe(ve.id, n);
      if (dono) return `<button type="button" class="seat minha ${dono.vid === S.ativo ? "ativa" : ""}" data-n="${n}" aria-label="Poltrona ${n}: ${esc(dono.nome)}"><span class="sn">${n}</span><span class="snome">${esc(primeiro(dono.nome))}</span></button>`;
      if (ocup.has(n) || (p && !pode(p, ve.id, n))) return `<span class="seat reservada" aria-label="Poltrona ${n} indisponível"${!ocup.has(n) ? ` title="Poltrona com outro valor (leito)"` : ""}><span class="sn">${n}</span></span>`;
      return `<button type="button" class="seat livre" data-n="${n}" aria-label="Poltrona ${n} disponível"><span class="sn">${n}</span></button>`;
    };
    $("#pMapa").innerHTML = avisoEmbarque(ve) + htmlOnibus(R.plantaVeiculo(ve.tipo, ve.cap), seat, ve.cap);
    $$("#pMapa .seat[data-n]").forEach((el) => el.addEventListener("click", () => escolher(ve.id, +el.dataset.n)));
    const lista = mudou();
    $("#pResumo").innerHTML = lista.length ? lista.map((x) => `<div class="cp-linha"><span>${esc(x.nome)}</span><strong>${rotulo(x.assento)} → ${rotulo(S.escolhas[x.vid])}</strong></div>`).join("")
      : `<div class="cp-linha"><span class="muted">Nenhuma troca ainda.</span></div>`;
    $("#pSalvar").disabled = !lista.length;
  }
  function escolher(vk, n) {
    const p = pessoa(S.ativo);
    if (!p) return;
    const dono = donoDe(vk, n);
    if (dono?.vid === p.vid) return;
    if (dono) {   // troca de lugar com outra pessoa da compra
      const meu = S.escolhas[p.vid];
      if (!meu || !pode(dono, meu.vk, meu.n) || !pode(p, vk, n)) return msg(`${primeiro(p.nome)} e ${primeiro(dono.nome)} não podem trocar de lugar (veículo ou valor diferente).`);
      S.escolhas[dono.vid] = { ...meu };
    }
    S.escolhas[p.vid] = { vk, n };
    msg("", "");
    desenhar();
  }
  $("#pSalvar").onclick = async (ev) => {
    const b = ev.currentTarget;
    const poltronas = Object.fromEntries(mudou().map((x) => [x.vid, S.escolhas[x.vid]]));
    b.disabled = true; b.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Salvando…`;
    try {
      await api("/api/minhas-viagens", { acao: "poltronas", pedido: v.pedido, poltronas });
      detalhe(v.pedido, "Poltronas trocadas! A passagem já mostra o lugar novo.");
    } catch (e) {
      msg(e.message);
      b.innerHTML = `<i class="fa-solid fa-check"></i> Salvar poltronas`;
      if (e.dados?.poltronasOcupadas) {   // alguém pegou o lugar: recarrega o mapa
        try {
          const novo = await api(`/api/minhas-viagens?pedido=${encodeURIComponent(v.pedido)}&mapa=1`);
          M.veiculos = novo.veiculos;
          e.dados.poltronasOcupadas.forEach((o) => M.pessoas.forEach((x) => { const a = S.escolhas[x.vid]; if (a && a.vk === o.vk && a.n === o.n) S.escolhas[x.vid] = x.assento ? { ...x.assento } : null; }));
        } catch { /* mantém */ }
      }
      desenhar();
    }
  };
  desenhar();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

/* ---------- excluir pedido ---------- */
function confirmarExclusao(v) {
  const cancelar = v.acoes.excluir === "cancelar";
  $("#mcConfirma").innerHTML = `<div class="mc-confirma">
    <p><strong>${cancelar ? "Excluir este pedido?" : "Tirar esta compra do histórico?"}</strong></p>
    <p class="cp-dica">${cancelar ? `A cobrança de ${R.brl(v.totalCent)} será cancelada, ${v.viajantes.some((x) => x.poltrona) ? "as poltronas serão liberadas para outras pessoas " : ""}e o pedido sai da sua lista. Não dá para desfazer: se mudar de ideia, será preciso comprar de novo.` : "Ela só deixa de aparecer na sua lista."}</p>
    <div class="mc-gerenciar"><button type="button" class="btn btn-danger" id="simExcluir"><i class="fa-solid fa-trash"></i> ${cancelar ? "Sim, excluir pedido" : "Sim, tirar"}</button>
      <button type="button" class="btn btn-light" id="naoExcluir">Voltar</button></div>
    <p class="login-msg" data-msg></p></div>`;
  $("#naoExcluir").onclick = () => { $("#mcConfirma").innerHTML = ""; };
  $("#simExcluir").onclick = async (ev) => {
    const b = ev.currentTarget; b.disabled = true; b.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Excluindo…`;
    try {
      await api("/api/minhas-viagens", { acao: "excluir", pedido: v.pedido });
      historico(cancelar ? `Pedido #${esc(v.codigo)} excluído. A cobrança foi cancelada.` : "Compra tirada do histórico.");
    } catch (e) {
      const m = $("#mcConfirma [data-msg]"); m.textContent = e.message; m.className = "login-msg erro";
      b.disabled = false; b.innerHTML = `<i class="fa-solid fa-trash"></i> Tentar de novo`;
    }
  };
  $("#mcConfirma").scrollIntoView({ behavior: "smooth", block: "center" });
}

/* ---------- acrescentar / tirar opcionais ---------- */
function telaOpcionais(v) {
  const so = v.acoes.soAcrescentar;
  const daExcursao = v.opcionaisExcursao || [];
  const pessoas = v.viajantes.filter((x) => x.ativo !== false);
  // cada pessoa: os da excursão + os que ela já tem e saíram da excursão (mantêm o preço da compra)
  const listaDe = (x) => {
    const tem = Object.fromEntries((x.opcionais || []).map((o) => [o.id, o]));
    return [...daExcursao.map((o) => ({ ...o, valorCent: tem[o.id] ? tem[o.id].valorCent : o.valorCent, tem: !!tem[o.id] })),
      ...(x.opcionais || []).filter((o) => !daExcursao.some((e) => e.id === o.id)).map((o) => ({ ...o, tem: true }))];
  };
  C().innerHTML = `
    <button type="button" class="link-btn mc-voltar" id="voltar"><i class="fa-solid fa-arrow-left"></i> Voltar para a compra</button>
    <div class="mc-cab"><div><h2>${so ? "Acrescentar opcionais" : "Acrescentar ou tirar opcionais"}</h2><small class="muted">${esc(v.destino)} · pedido #${esc(v.codigo)}</small></div></div>
    ${so ? `<div class="alerta amarelo mc-alerta"><i class="fa-solid fa-circle-info"></i><span>Esta compra já tem pagamento: você pode acrescentar opcionais e a diferença vira uma nova cobrança (Pix, boleto ou cartão). Para tirar algum, <a href="../fale-conosco.html">fale com a agência</a>.</span></div>`
      : `<p class="cp-dica">A cobrança será refeita com o novo total, na mesma forma de pagamento (${esc(v.formaTxt)}). O link de pagamento anterior deixa de valer.</p>`}
    <form id="formOpc">
      ${pessoas.map((x) => `<fieldset class="mc-ed-pessoa" data-vid="${esc(x.vid)}"><legend>${esc(x.nome)}${x.colo ? ` <em class="cp-tag colo">colo</em>` : ""}</legend>
        <div class="cp-opcs">${listaDe(x).map((o) => `<label class="cp-opc-item ${so && o.tem ? "travado" : ""}">
          <input type="checkbox" data-opcional="${esc(o.id)}" data-cent="${o.valorCent}" data-tinha="${o.tem ? 1 : 0}" ${o.tem ? "checked" : ""} ${so && o.tem ? "disabled" : ""}>
          <span><strong>${esc(o.titulo)}</strong>${o.descricao ? `<small>${esc(o.descricao)}</small>` : ""}${so && o.tem ? `<small>já incluído</small>` : ""}</span>
          <em>${o.valorCent ? `+ ${R.brl(o.valorCent)}` : "sem custo"}</em></label>`).join("")}</div>
      </fieldset>`).join("")}
      <div class="cp-resumo">
        <div class="cp-linha"><span>Total atual</span><strong>${R.brl(v.totalCent)}</strong></div>
        <div class="cp-linha"><span>Diferença</span><strong id="opcDif">${R.brl(0)}</strong></div>
        <div class="cp-total"><span>Novo total</span><strong id="opcTotal">${R.brl(v.totalCent)}</strong></div>
      </div>
      <button type="submit" class="btn btn-primary btn-block" id="opcSalvar" disabled><i class="fa-solid fa-check"></i> Salvar alterações</button>
      <p class="login-msg" data-msg></p>
    </form>`;
  $("#voltar").onclick = () => detalhe(v.pedido);
  const form = $("#formOpc");
  const diferenca = () => $$("[data-opcional]", form).reduce((s, c) => s + (c.checked === (c.dataset.tinha === "1") ? 0 : (c.checked ? 1 : -1) * Number(c.dataset.cent)), 0);
  const mudou = () => $$("[data-opcional]", form).some((c) => c.checked !== (c.dataset.tinha === "1"));
  form.addEventListener("change", () => {
    const dif = diferenca();
    $("#opcDif").textContent = `${dif < 0 ? "− " : dif > 0 ? "+ " : ""}${R.brl(Math.abs(dif))}`;
    $("#opcTotal").textContent = R.brl(v.totalCent + dif);
    $("#opcSalvar").disabled = !mudou();
  });
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const msg = $("[data-msg]", form), b = $("#opcSalvar");
    const viajantes = {};
    $$("[data-vid]", form).forEach((f) => {
      const cx = $$("[data-opcional]", f);
      if (cx.some((c) => c.checked !== (c.dataset.tinha === "1"))) viajantes[f.dataset.vid] = cx.filter((c) => c.checked).map((c) => c.dataset.opcional);
    });
    b.disabled = true; b.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> ${so ? "Gerando a cobrança…" : "Refazendo a cobrança…"}`;
    msg.textContent = ""; msg.className = "login-msg";
    try {
      const r = await api("/api/minhas-viagens", { acao: "opcionais", pedido: v.pedido, viajantes });
      const aviso = r.refeita ? `Opcionais alterados! A cobrança foi refeita: novo total ${R.brl(r.totalCent)}${r.cobranca?.parcelas > 1 ? ` em ${r.cobranca.parcelas}x` : ""}.`
        : r.cobranca ? `Opcionais acrescentados! Foi criada uma cobrança de ${R.brl(r.cobranca.valorCent)}${r.cobranca.url ? ` · <a href="${esc(r.cobranca.url)}" target="_blank" rel="noopener">pagar agora</a>` : ""}.`
        : "Opcionais alterados!";
      detalhe(v.pedido, aviso);
    } catch (e) {
      msg.textContent = e.message; msg.className = "login-msg erro";
      b.disabled = false; b.innerHTML = `<i class="fa-solid fa-check"></i> Salvar alterações`;
    }
  });
}

/* ---------- meus dados + dependentes salvos ---------- */
/** Reduz a foto para um quadrado de 320 px em JPEG (corta o centro) */
async function fotoQuadrada(arquivo) {
  const url = URL.createObjectURL(arquivo);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => { throw new Error("Não foi possível abrir esta imagem. Escolha uma foto JPG ou PNG."); });
    const lado = Math.min(img.naturalWidth, img.naturalHeight), L = 320;
    const c = document.createElement("canvas");
    c.width = c.height = L;
    const g = c.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, L, L);
    g.drawImage(img, (img.naturalWidth - lado) / 2, (img.naturalHeight - lado) / 2, lado, lado, 0, 0, L, L);
    return c.toDataURL("image/jpeg", 0.85);
  } finally { URL.revokeObjectURL(url); }
}
function blocoFoto() {
  const el = $("#mdFoto");
  el.innerHTML = `<div class="mc-foto">
    ${avatar("mc-foto-img")}
    <div><strong>Foto de perfil</strong>
      <div class="mc-gerenciar">
        <button type="button" class="btn btn-light btn-sm" data-foto-trocar><i class="fa-solid fa-camera"></i> ${FOTO ? "Trocar foto" : "Adicionar foto"}</button>
        ${FOTO ? `<button type="button" class="btn btn-light btn-sm mc-perigo" data-foto-tirar><i class="fa-solid fa-trash"></i> Remover</button>` : ""}
      </div>
      <input type="file" accept="image/*" class="hidden" data-foto-arq>
      <small class="login-msg" data-foto-msg></small></div>
  </div>`;
  const m = (t, tipo = "erro") => { const x = $("[data-foto-msg]", el); x.textContent = t; x.className = "login-msg " + tipo; };
  const arq = $("[data-foto-arq]", el);
  $("[data-foto-trocar]", el).onclick = () => arq.click();
  arq.onchange = async () => {
    const f = arq.files[0]; arq.value = "";
    if (!f) return;
    m("Enviando a foto…", "info");
    try {
      const r = await api("/api/minhas-viagens", { acao: "foto", foto: await fotoQuadrada(f) });
      FOTO = r.foto; topo(); blocoFoto();
    } catch (e) { m(e.message); }
  };
  const tirar = $("[data-foto-tirar]", el);
  if (tirar) tirar.onclick = async () => {
    m("Removendo…", "info");
    try { await api("/api/minhas-viagens", { acao: "foto", foto: null }); FOTO = null; topo(); blocoFoto(); }
    catch (e) { m(e.message); }
  };
}

function meusDados() {
  C().innerHTML = `<div id="mdFoto"></div><div id="mdPerfil"></div><h3 class="cp-sub"><i class="fa-solid fa-user-group"></i> Dependentes salvos</h3><div id="mdDeps"></div>`;
  blocoFoto();
  formPerfil($("#mdPerfil"), PERFIL, { hoje, botao: "Salvar alterações", texto: "O CPF da conta não pode ser alterado.",
    aoSalvar: (p) => { PERFIL = p; topo(); const m = $("#mdPerfil [data-msg]"); m.textContent = "Dados salvos!"; m.className = "login-msg ok"; } });
  const deps = Object.entries(PERFIL.dependentes || {});
  $("#mdDeps").innerHTML = deps.length ? `<div class="cp-resumo">${deps.map(([k, d]) => `<div class="cp-linha"><span>${esc(d.nome)}
      <small class="muted">${d.nascimento ? R.fData(d.nascimento) : ""}${d.cpf ? " · CPF " + esc(R.mascaraCpf(d.cpf)) : ""}</small></span>
      <button type="button" class="ic danger" data-rm="${esc(k)}" title="Remover"><i class="fa-solid fa-trash"></i></button></div>`).join("")}</div>`
    : `<p class="vazio">Os dependentes das suas compras ficam salvos aqui para a próxima vez.</p>`;
  $$("[data-rm]", $("#mdDeps")).forEach((b) => b.addEventListener("click", async () => {
    const deps2 = { ...PERFIL.dependentes };
    delete deps2[b.dataset.rm];
    try { await salvarPerfil({ dependentes: Object.keys(deps2).length ? deps2 : null }); PERFIL.dependentes = deps2; meusDados(); }
    catch { b.closest(".cp-linha").insertAdjacentHTML("beforeend", `<small class="login-msg erro">Não foi possível remover agora.</small>`); }
  }));
}
