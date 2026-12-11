// "Não sou um robô" (Cloudflare Turnstile) nas telas de acesso: Área do cliente / compra online e Garbosa System.
// O widget gera um código de uso único; antes de entrar, criar conta, pedir nova senha ou entrar com o Google,
// o código é conferido no servidor (POST /api/minhas-viagens { acao: "robo" }, com a TURNSTILE_SECRET_KEY da Vercel).
// Painel da Cloudflare → Turnstile → o site precisa ter o domínio garbosaturismo.com.br (e o da Vercel, se usar) em "Hostnames".
export const SITE_KEY = "0x4AAAAAAGrEfoxYiOkj2bpT";
const SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

let carregando = null;
function carregar() {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (!carregando) {
    carregando = new Promise((ok, erro) => {
      const s = document.createElement("script");
      s.src = SCRIPT; s.async = true; s.defer = true;
      s.onload = () => (window.turnstile ? ok(window.turnstile) : erro(new Error("sem turnstile")));
      s.onerror = () => { carregando = null; erro(new Error("Não foi possível carregar o “Não sou um robô”. Verifique a internet ou desative o bloqueador de anúncios e recarregue a página.")); };
      document.head.appendChild(s);
    });
  }
  return carregando;
}

/**
 * Coloca o widget dentro de `el` e devolve { conferir, reiniciar }.
 * conferir() lança um Error com a mensagem para a pessoa quando falta marcar ou o servidor recusa;
 * depois de cada conferência o widget é reiniciado (o código só vale uma vez).
 */
export function criarRobo(el, { tema = "light" } = {}) {
  let id = null, token = "", erroCarga = "";
  el.classList.add("robo-box");
  el.innerHTML = `<div data-robo-widget></div><p class="robo-erro hidden" data-robo-erro></p>`;
  const alvo = el.querySelector("[data-robo-widget]"), aviso = el.querySelector("[data-robo-erro]");
  const mostrarErro = (t) => { aviso.textContent = t; aviso.classList.toggle("hidden", !t); };

  carregar().then((ts) => {
    if (!el.isConnected) return;
    id = ts.render(alvo, {
      sitekey: SITE_KEY, language: "pt-br", theme: tema, size: "flexible", appearance: "always",
      callback: (t) => { token = t; mostrarErro(""); },
      "expired-callback": () => { token = ""; },
      "timeout-callback": () => { token = ""; },
      "error-callback": () => { token = ""; mostrarErro("A verificação não carregou. Toque em “Tentar de novo” no quadro acima ou recarregue a página."); return true; }
    });
  }).catch((e) => { erroCarga = e.message; mostrarErro(e.message); });

  const reiniciar = () => { token = ""; if (id !== null && window.turnstile) { try { window.turnstile.reset(id); } catch { /* sem widget */ } } };

  async function conferir() {
    if (erroCarga) throw new Error(erroCarga);
    if (!token && id !== null && window.turnstile) token = window.turnstile.getResponse(id) || "";
    if (!token) throw new Error("Marque a caixa “Não sou um robô” para continuar.");
    const usado = token;
    let r, d = {};
    try {
      r = await fetch("/api/minhas-viagens", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "robo", token: usado }) });
      d = await r.json().catch(() => ({}));
    } catch { reiniciar(); throw new Error("Sem conexão com a internet."); }
    reiniciar();
    if (!r.ok) throw new Error(d.erro || "Não conseguimos confirmar que você não é um robô. Tente de novo.");
    return true;
  }
  return { conferir, reiniciar };
}
