// Convite para instalar o app (PWA) no celular, mostrado depois que a pessoa entra na conta.
// Android/Chrome: botão "Instalar" (pedido guardado por Assets/js/pwa.js). iPhone: passo a passo do Safari (Compartilhar → Tela de Início).
// Fechou o convite: só volta a aparecer depois de DIAS_SILENCIO dias. Já instalado ou aberto pelo app: não aparece.
const CHAVE = "garbosa-instalar-fechado";
const DIAS_SILENCIO = 15;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const ler = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const gravar = (k, v) => { try { localStorage.setItem(k, v); } catch { /* sem armazenamento */ } };
const noApp = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const ehIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const ehCelular = () => /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent) || ehIOS();
const ehSafari = () => /safari/i.test(navigator.userAgent) && !/crios|fxios|edgios|opios/i.test(navigator.userAgent);

const CSS = `
.gi-fundo{position:fixed;inset:0;z-index:9999;background:rgba(14,8,60,.55);display:flex;align-items:flex-end;justify-content:center;padding:12px;animation:gi-in .25s ease}
@media(min-width:620px){.gi-fundo{align-items:center}}
.gi-card{width:100%;max-width:420px;background:#fff;border-radius:22px;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,.35);font-family:Poppins,Arial,sans-serif;color:#1b1b33;animation:gi-up .3s ease}
.gi-topo{background:linear-gradient(160deg,#2A1F88,#14046a);color:#fff;padding:22px 22px 18px;display:flex;gap:14px;align-items:center;position:relative}
.gi-topo img{width:64px;height:64px;border-radius:16px;box-shadow:0 6px 18px rgba(0,0,0,.3);flex:none}
.gi-topo strong{display:block;font-size:1.15rem;line-height:1.2}
.gi-topo small{opacity:.85;font-size:.82rem}
.gi-x{position:absolute;top:10px;right:10px;width:34px;height:34px;border-radius:50%;border:0;background:rgba(255,255,255,.15);color:#fff;font-size:1.2rem;cursor:pointer}
.gi-corpo{padding:18px 22px 22px}
.gi-corpo ul{list-style:none;margin:0 0 16px;padding:0;display:grid;gap:9px;font-size:.9rem}
.gi-corpo li{display:flex;gap:10px;align-items:flex-start}
.gi-corpo li b{flex:none;width:24px;height:24px;border-radius:50%;background:#FFD54A;color:#14046a;display:grid;place-items:center;font-size:.75rem}
.gi-passos{background:#f4f3fb;border-radius:14px;padding:12px 14px;font-size:.88rem;margin-bottom:14px;display:grid;gap:8px}
.gi-passos span{display:block;line-height:1.95}
.gi-ic{display:inline-grid;place-items:center;width:26px;height:26px;border-radius:7px;background:#fff;border:1px solid #dcdcef;vertical-align:middle;margin:0 2px}
.gi-ic svg{width:16px;height:16px}
.gi-btn{display:block;width:100%;padding:14px;border:0;border-radius:14px;background:#2A1F88;color:#fff;font:600 1rem Poppins,Arial,sans-serif;cursor:pointer}
.gi-depois{display:block;width:100%;margin-top:8px;padding:10px;border:0;background:none;color:#6b7080;font:500 .88rem Poppins,Arial,sans-serif;cursor:pointer}
@keyframes gi-in{from{opacity:0}}@keyframes gi-up{from{transform:translateY(40px);opacity:0}}`;

const ICONE_COMPARTILHAR = `<svg viewBox="0 0 24 24" fill="none" stroke="#1a73e8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>`;
const ICONE_MAIS = `<svg viewBox="0 0 24 24" fill="none" stroke="#1b1b33" stroke-width="2" stroke-linecap="round"><rect x="3" y="3" width="18" height="18" rx="4"/><path d="M12 8v8M8 12h8"/></svg>`;
const ICONE_MENU = `<svg viewBox="0 0 24 24" fill="#1b1b33"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>`;

/**
 * Mostra o convite (uma vez por visita, respeitando quem fechou). opcoes: { nome } — primeiro nome para a saudação.
 * Devolve true quando o convite apareceu.
 */
export function convidarInstalar({ nome = "" } = {}) {
  let visto = false;
  try { visto = !!sessionStorage.getItem("garbosa-instalar-visto"); } catch { /* sem armazenamento */ }
  if (noApp() || document.querySelector(".gi-fundo") || visto) return false;
  const fechadoEm = Number(ler(CHAVE)) || 0;
  if (Date.now() - fechadoEm < DIAS_SILENCIO * 864e5) return false;
  const pedido = window.__garbosaInstalar;
  if (!pedido && !ehCelular()) return false;          // computador sem o botão de instalar do navegador
  if (ehIOS() && !ehSafari()) return false;           // no iPhone só o Safari instala
  try { sessionStorage.setItem("garbosa-instalar-visto", "1"); } catch { /* sem armazenamento */ }

  if (!document.getElementById("gi-css")) { const st = document.createElement("style"); st.id = "gi-css"; st.textContent = CSS; document.head.appendChild(st); }
  const passos = pedido ? "" : ehIOS()
    ? `<div class="gi-passos"><span><b>1.</b> Toque em <i class="gi-ic">${ICONE_COMPARTILHAR}</i> <strong>Compartilhar</strong>, na barra do Safari</span>
       <span><b>2.</b> Escolha <i class="gi-ic">${ICONE_MAIS}</i> <strong>Adicionar à Tela de Início</strong></span><span><b>3.</b> Toque em <strong>Adicionar</strong></span></div>`
    : `<div class="gi-passos"><span><b>1.</b> Toque no menu <i class="gi-ic">${ICONE_MENU}</i> do navegador</span>
       <span><b>2.</b> Escolha <strong>Instalar app</strong> ou <strong>Adicionar à tela inicial</strong></span></div>`;
  const fundo = document.createElement("div");
  fundo.className = "gi-fundo";
  fundo.innerHTML = `<div class="gi-card" role="dialog" aria-modal="true" aria-labelledby="gi-titulo">
    <div class="gi-topo"><img src="/Assets/img/app/garbosa-192.png" alt=""><div><strong id="gi-titulo">${nome ? `${esc(nome)}, leve a Garbosa no celular!` : "Leve a Garbosa no celular!"}</strong>
      <small>Instale o app: é grátis e não ocupa quase nada.</small></div>
      <button type="button" class="gi-x" data-gi-fechar aria-label="Fechar">×</button></div>
    <div class="gi-corpo">
      <ul><li><b>✓</b> Suas viagens, parcelas e passagens a um toque</li>
        <li><b>✓</b> Passagem com QR Code pronta para o embarque</li>
        <li><b>✓</b> Abre direto da tela inicial, como um aplicativo</li></ul>
      ${passos}
      ${pedido ? `<button type="button" class="gi-btn" data-gi-instalar>Instalar o app</button>` : `<button type="button" class="gi-btn" data-gi-fechar>Entendi</button>`}
      <button type="button" class="gi-depois" data-gi-fechar>Agora não</button>
    </div></div>`;
  const fechar = () => { gravar(CHAVE, String(Date.now())); fundo.remove(); };
  fundo.addEventListener("click", (e) => { if (e.target === fundo || e.target.closest("[data-gi-fechar]")) fechar(); });
  fundo.querySelector("[data-gi-instalar]")?.addEventListener("click", async () => {
    try {
      pedido.prompt();
      const r = await pedido.userChoice;
      window.__garbosaInstalar = null;
      if (r?.outcome === "accepted") { fundo.remove(); return; }
    } catch { /* o navegador recusou: segue o fechar */ }
    fechar();
  });
  document.body.appendChild(fundo);
  return true;
}

/** Espera um pouco pelo aviso do navegador (Android) antes de convidar */
export function convidarQuandoPuder(opcoes) {
  if (window.__garbosaInstalar || ehIOS()) return setTimeout(() => convidarInstalar(opcoes), 1200);
  let feito = false;
  const ir = () => { if (!feito) { feito = true; convidarInstalar(opcoes); } };
  window.addEventListener("garbosa-instalavel", ir, { once: true });
  setTimeout(ir, 4000);   // navegador sem o aviso (Samsung, Firefox…): mostra o passo a passo
}
