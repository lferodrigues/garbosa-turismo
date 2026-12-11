// Service worker do site e do app Verificação (PWA).
// Páginas e arquivos do site: busca na internet primeiro e guarda uma cópia (sem sinal, abre a última versão).
// Bibliotecas das CDNs (Firebase, fontes, ícones, leitor de QR): usa a cópia guardada, que tem a versão no endereço.
// Nunca guarda /api (pagamentos, passagens, login) nem nada que não seja GET.
const VERSAO = "garbosa-v1";
const CASCA = ["/", "/sistema/verificacao.html", "/sistema/minha-conta.html"];
const CDN = ["www.gstatic.com", "cdn.jsdelivr.net", "cdnjs.cloudflare.com", "fonts.googleapis.com", "fonts.gstatic.com"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSAO).then((c) => Promise.all(CASCA.map((u) => c.add(u).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSAO).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

const guardar = (req, resp) => {
  if (resp && (resp.ok || resp.type === "opaque")) { const copia = resp.clone(); caches.open(VERSAO).then((c) => c.put(req, copia)).catch(() => {}); }
  return resp;
};
const semSinal = () => new Response(`<!DOCTYPE html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sem internet</title><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#14046a;color:#fff;font-family:Arial,sans-serif;text-align:center;padding:24px">
<div><h1 style="font-size:1.4rem">Sem internet</h1><p>Esta página ainda não foi aberta neste aparelho com internet.<br>Conecte-se e tente de novo.</p>
<button onclick="location.reload()" style="padding:12px 20px;border:0;border-radius:10px;background:#FFD54A;color:#14046a;font-weight:bold">Tentar de novo</button></div></body></html>`,
  { headers: { "Content-Type": "text/html; charset=utf-8" } });

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    if (url.pathname.startsWith("/api/") || url.pathname === "/sw.js") return;
    e.respondWith(fetch(req).then((r) => guardar(req, r)).catch(async () =>
      (await caches.match(req)) || (await caches.match(req, { ignoreSearch: true })) || (req.mode === "navigate" ? semSinal() : Response.error())));
    return;
  }
  if (CDN.includes(url.hostname)) {
    e.respondWith(caches.match(req).then((c) => c || fetch(req).then((r) => guardar(req, r))));
  }
});
