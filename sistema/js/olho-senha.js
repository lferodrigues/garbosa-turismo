// "Olhinho" para mostrar/esconder a senha digitada. ligarOlhos(el) põe o botão em cada campo de senha dentro de el.
// O estilo vem junto (funciona na janela de login do site, na Área do cliente, na compra e na Verificação).
const CSS = `.senha-campo{position:relative;display:block}
.senha-campo input{padding-right:46px!important;width:100%}
.senha-olho{position:absolute;top:50%;right:6px;transform:translateY(-50%);width:36px;height:36px;border:0;background:none;border-radius:9px;color:#6b7080;cursor:pointer;display:grid;place-items:center}
.senha-olho:hover,.senha-olho:focus-visible{color:#2A1F88;background:#f0eeff;outline:none}
.senha-olho svg{width:20px;height:20px}`;
const ABERTO = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>`;
const FECHADO = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 5.1A10.4 10.4 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.1M6.6 6.6C3.9 8.4 2 12 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>`;

export function ligarOlhos(el) {
  if (!document.getElementById("senha-olho-css")) {
    const st = document.createElement("style"); st.id = "senha-olho-css"; st.textContent = CSS; document.head.appendChild(st);
  }
  el.querySelectorAll('input[type="password"]').forEach((inp) => {
    if (inp.closest(".senha-campo")) return;
    const caixa = document.createElement("span");
    caixa.className = "senha-campo";
    inp.parentNode.insertBefore(caixa, inp);
    caixa.appendChild(inp);
    const b = document.createElement("button");
    b.type = "button"; b.className = "senha-olho"; b.innerHTML = ABERTO;
    b.setAttribute("aria-label", "Mostrar senha"); b.title = "Mostrar senha";
    b.addEventListener("click", () => {
      const mostrar = inp.type === "password";
      inp.type = mostrar ? "text" : "password";
      b.innerHTML = mostrar ? FECHADO : ABERTO;
      b.setAttribute("aria-label", mostrar ? "Esconder senha" : "Mostrar senha"); b.title = b.getAttribute("aria-label");
      inp.focus({ preventScroll: true });
    });
    caixa.appendChild(b);
  });
}
