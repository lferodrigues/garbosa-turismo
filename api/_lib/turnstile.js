// "Não sou um robô" (Cloudflare Turnstile): confere no servidor o código gerado pelo widget das telas de acesso.
// Vercel: TURNSTILE_SECRET_KEY = a "Secret Key" do site no painel da Cloudflare (Turnstile → o site → Settings).
// A chave pública (site key) fica em sistema/js/robo.js.
import { ErroUsuario } from "./http.js";

const VERIFICAR = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
let _fetch = (...a) => fetch(...a);
/** Para os testes: troca o fetch usado para falar com a Cloudflare */
export function usarFetchTurnstile(fn) { _fetch = fn; }

const ipDe = (req) => String(req.headers?.["cf-connecting-ip"] || req.headers?.["x-forwarded-for"] || "").split(",")[0].trim();

/**
 * Confere o código do widget. Sem TURNSTILE_SECRET_KEY na Vercel não bloqueia ninguém (só avisa no log),
 * para o site não travar o acesso enquanto a chave secreta não é cadastrada.
 */
export async function conferirRobo(req, token) {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) {
    console.warn("TURNSTILE_SECRET_KEY não configurada: verificação 'não sou um robô' desligada no servidor.");
    return { ok: true, configurado: false };
  }
  token = String(token || "");
  if (!token || token.length > 2048) throw new ErroUsuario("Marque a caixa “Não sou um robô” para continuar.", 400, { robo: true });
  const corpo = new URLSearchParams({ secret, response: token });
  const ip = ipDe(req);
  if (ip) corpo.set("remoteip", ip);
  let r;
  try {
    const resp = await _fetch(VERIFICAR, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: corpo.toString() });
    r = await resp.json();
  } catch (e) {
    console.error("TURNSTILE:", e.message);
    throw new ErroUsuario("Não foi possível conferir o “Não sou um robô” agora. Tente de novo em instantes.", 503, { robo: true });
  }
  if (!r?.success) {
    const codigos = r?.["error-codes"] || [];
    if (codigos.includes("invalid-input-secret")) console.error("TURNSTILE: TURNSTILE_SECRET_KEY inválida");
    const expirou = codigos.includes("timeout-or-duplicate");
    throw new ErroUsuario(expirou ? "A verificação “Não sou um robô” expirou. Marque a caixa de novo." : "Não conseguimos confirmar que você não é um robô. Tente de novo.", 400, { robo: true });
  }
  return { ok: true, configurado: true };
}
