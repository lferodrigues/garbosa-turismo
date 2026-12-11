// Instala o service worker (PWA) e guarda o pedido de instalação do navegador para o convite personalizado
// (sistema/js/instalar.js). Precisa carregar cedo: o navegador avisa uma vez só que o app pode ser instalado.
(function () {
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () { navigator.serviceWorker.register("/sw.js").catch(function () {}); });
  }
  window.addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault();
    window.__garbosaInstalar = e;
    window.dispatchEvent(new Event("garbosa-instalavel"));
  });
  window.addEventListener("appinstalled", function () {
    window.__garbosaInstalar = null;
    try { localStorage.setItem("garbosa-app-instalado", "1"); } catch (e) { /* sem armazenamento */ }
  });
})();
