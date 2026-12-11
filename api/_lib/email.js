// E-mail automático da compra quitada, enviado pelo Resend (https://resend.com) com o PDF das passagens anexado.
// Vercel: RESEND_API_KEY (chave "re_...") e, se quiser outro remetente, RESEND_FROM ("Garbosa Turismo <passagens@garbosaturismo.com.br>").
// As respostas dos clientes vão para atendimento.garbosaturismo@gmail.com (reply_to; outro endereço: RESEND_REPLY_TO).
// O domínio do remetente precisa estar verificado no Resend (Domains → Add domain → registros DNS).
import { db } from "./firebase.js";
import { ErroUsuario } from "./http.js";
import { passagensDoPedido } from "./passagem.js";
import { pdfPassagens } from "./passagem-pdf.js";
import { R } from "./venda.js";

const API = "https://api.resend.com/emails";
const REMETENTE = "Garbosa Turismo <passagens@garbosaturismo.com.br>";
/** Para onde vão as respostas dos clientes (outro endereço: variável RESEND_REPLY_TO na Vercel) */
const RESPOSTAS = "atendimento.garbosaturismo@gmail.com";
const responderPara = () => process.env.RESEND_REPLY_TO || RESPOSTAS;
const TRAVA_MS = 2 * 60 * 1000;   // dois envios ao mesmo tempo (webhook repetido, botão clicado duas vezes) viram um só
const siteUrl = () => String(process.env.SITE_URL || "https://garbosaturismo.com.br").replace(/\/+$/, "");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const arquivo = (t) => String(t).normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "passagens";

let _fetch = (...a) => fetch(...a);
/** Para os testes: troca o fetch usado para falar com o Resend */
export function usarFetchEmail(fn) { _fetch = fn; }

export const emailConfigurado = () => !!process.env.RESEND_API_KEY;

/** Envia um e-mail pelo Resend. anexos = [{ filename, content (Buffer) }] */
export async function enviarEmail({ para, assunto, html, texto, anexos = [], chave }) {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new ErroUsuario("O envio de e-mail ainda não foi configurado (RESEND_API_KEY). Fale com a agência.", 503, { config: "RESEND_API_KEY" });
  const r = await _fetch(API, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...(chave ? { "Idempotency-Key": chave } : {}) },
    body: JSON.stringify({
      from: process.env.RESEND_FROM || REMETENTE, to: [para], subject: assunto, html, text: texto,
      reply_to: responderPara(),
      attachments: anexos.map((a) => ({ filename: a.filename, content: a.content.toString("base64") }))
    })
  });
  const corpo = await r.json().catch(() => ({}));
  if (!r.ok) {
    console.error("RESEND:", r.status, JSON.stringify(corpo));
    throw new ErroUsuario(`O Resend recusou o e-mail: ${corpo.message || `erro ${r.status}`}`, 502);
  }
  return corpo.id || "";
}

/**
 * Vários e-mails numa chamada só (Resend batch, até 100 por vez; sem anexos).
 * itens = [{ para, assunto, html, texto }] → devolve os ids na mesma ordem.
 */
export async function enviarLote(itens, chave) {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new ErroUsuario("RESEND_API_KEY não configurada.", 503, { config: "RESEND_API_KEY" });
  if (!itens.length) return [];
  if (itens.length > 100) throw new Error("No máximo 100 e-mails por lote.");
  const r = await _fetch(`${API}/batch`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...(chave ? { "Idempotency-Key": chave } : {}) },
    body: JSON.stringify(itens.map((i) => ({
      from: process.env.RESEND_FROM || REMETENTE, to: [i.para], subject: i.assunto, html: i.html, text: i.texto,
      reply_to: responderPara()
    })))
  });
  const corpo = await r.json().catch(() => ({}));
  if (!r.ok) {
    console.error("RESEND batch:", r.status, JSON.stringify(corpo));
    throw new ErroUsuario(`O Resend recusou os e-mails: ${corpo.message || `erro ${r.status}`}`, 502);
  }
  return (corpo.data || []).map((x) => x?.id || "");
}

function conteudo(ped, dados, pedidoId) {
  const ex = dados.excursao, nome = String(ped.titular?.nome || "").split(" ")[0] || "viajante";
  const codigo = pedidoId.slice(-6).toUpperCase();
  const qtd = dados.passagens.length;
  const lista = dados.passagens.map((t) => `<tr><td style="padding:6px 0;border-bottom:1px solid #eee">${esc(t.nome)}</td><td style="padding:6px 0;border-bottom:1px solid #eee;text-align:right"><b>${t.poltrona === "Colo" ? "Colo" : `Poltrona ${esc(t.poltrona)}`}</b>${t.veiculo ? `<br><small style="color:#777">${esc(t.veiculo)}</small>` : ""}</td></tr>`).join("");
  const embarque = dados.passagens[0] ? `${dados.passagens[0].origem}${dados.passagens[0].horaSaida ? `, às ${dados.passagens[0].horaSaida}` : ""}` : "";
  const area = `${siteUrl()}/sistema/minha-conta.html`;
  const html = `<!DOCTYPE html><html lang="pt-BR"><body style="margin:0;background:#f4f3fb;font-family:Arial,Helvetica,sans-serif;color:#1b1b33">
  <div style="max-width:560px;margin:0 auto;padding:24px 14px">
    <div style="background:#2A1F88;border-bottom:4px solid #FFD54A;border-radius:14px 14px 0 0;padding:20px 22px;color:#fff">
      <div style="font-size:20px;font-weight:bold">${esc(dados.agencia.nome)}</div>
      <div style="font-size:13px;opacity:.85">Compra quitada · pedido #${esc(codigo)}</div>
    </div>
    <div style="background:#fff;border-radius:0 0 14px 14px;padding:22px">
      <p style="margin:0 0 12px;font-size:16px">Olá, ${esc(nome)}! 🎉</p>
      <p style="margin:0 0 16px;line-height:1.5">O pagamento da sua compra foi concluído. ${qtd > 1 ? `As ${qtd} passagens estão` : "Sua passagem está"} no PDF anexado a este e-mail — é só apresentar no embarque (no celular ou impressa), com um documento com foto.</p>
      <table role="presentation" style="width:100%;border-collapse:collapse;font-size:14px;margin-bottom:16px">
        <tr><td style="color:#777;padding:4px 0">Excursão</td><td style="text-align:right;padding:4px 0"><b>${esc(ex.destino)}</b></td></tr>
        <tr><td style="color:#777;padding:4px 0">Saída</td><td style="text-align:right;padding:4px 0"><b>${esc(R.fData(ex.dataSaida))}</b></td></tr>
        ${embarque ? `<tr><td style="color:#777;padding:4px 0">Embarque</td><td style="text-align:right;padding:4px 0"><b>${esc(embarque)}</b></td></tr>` : ""}
        ${ex.dataRetorno ? `<tr><td style="color:#777;padding:4px 0">Retorno</td><td style="text-align:right;padding:4px 0"><b>${esc(R.fData(ex.dataRetorno))}${ex.horaRetorno ? `, às ${esc(ex.horaRetorno)}` : ""}</b></td></tr>` : ""}
        <tr><td style="color:#777;padding:4px 0">Total pago</td><td style="text-align:right;padding:4px 0"><b>${esc(R.brl(ped.totalCent || 0))}</b></td></tr>
      </table>
      <table role="presentation" style="width:100%;border-collapse:collapse;font-size:14px;margin-bottom:20px">${lista}</table>
      ${dados.url ? `<p style="text-align:center;margin:0 0 10px"><a href="${esc(dados.url)}" style="display:inline-block;background:#2A1F88;color:#fff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:bold">Abrir minhas passagens</a></p>` : ""}
      <p style="text-align:center;margin:0 0 18px"><a href="${esc(area)}" style="color:#2A1F88">Área do cliente</a></p>
      <p style="font-size:12px;color:#888;line-height:1.5;margin:0">Comprovante emitido pela agência. Não é documento fiscal. Dúvidas? É só responder este e-mail${dados.agencia.whatsapp ? ` ou chamar no WhatsApp ${esc(dados.agencia.whatsapp)}` : ""}.</p>
    </div>
  </div></body></html>`;
  const texto = [`Olá, ${nome}!`, "", `O pagamento da compra #${codigo} foi concluído. ${qtd > 1 ? "As passagens estão" : "A passagem está"} no PDF anexado.`, "",
    `Excursão: ${ex.destino}`, `Saída: ${R.fData(ex.dataSaida)}${embarque ? ` · ${embarque}` : ""}`, `Total pago: ${R.brl(ped.totalCent || 0)}`, "",
    ...dados.passagens.map((t) => `${t.nome}: ${t.poltrona === "Colo" ? "colo" : `poltrona ${t.poltrona}`}${t.veiculo ? ` (${t.veiculo})` : ""}`), "",
    dados.url ? `Passagens on-line: ${dados.url}` : "", `Área do cliente: ${area}`].join("\n");
  return { assunto: `Sua passagem · ${ex.destino} · ${R.fData(ex.dataSaida)}`, html, texto };
}

/**
 * Manda o e-mail com o PDF das passagens para o titular da compra.
 * Automático: só com a compra quitada e uma vez por total (se acrescentar opcionais e quitar de novo, vai outro e-mail).
 * forcar: reenviar a pedido do cliente (Área do cliente), também só com a compra quitada.
 * Devolve { enviado, para, motivo }.
 */
export async function enviarPassagemQuitada(info, { forcar = false } = {}) {
  const { pedidoId, own, exId } = info;
  const d = await db();
  const base = `pedidos/${own}/${exId}/${pedidoId}`;
  const ped = (await d.ref(base).get()).val() || info.ped;
  if (ped.status !== "pago") return { enviado: false, motivo: "A compra ainda não está quitada." };
  if (!emailConfigurado()) {
    console.warn("RESEND_API_KEY não configurada: e-mail da passagem não enviado", pedidoId);
    if (forcar) throw new ErroUsuario("O envio de e-mail ainda não foi configurado. Use o botão Ver minha passagem.", 503);
    return { enviado: false, motivo: "RESEND_API_KEY não configurada" };
  }
  let para = String(ped.titular?.email || "").trim().toLowerCase();
  if (!R.emailValido(para) && ped.clienteUid) para = String((await d.ref(`clientes/${ped.clienteUid}/email`).get()).val() || "").trim().toLowerCase();
  if (!R.emailValido(para)) return { enviado: false, motivo: "Compra sem e-mail válido do titular." };

  // trava: um envio por vez; o automático não repete o mesmo total
  let ja = false;
  const r = await d.ref(`${base}/emailPassagem`).transaction((atual) => {
    if (atual?.enviando && Date.now() - atual.enviando < TRAVA_MS) return;
    if (!forcar && atual?.em && atual.totalCent === ped.totalCent) { ja = true; return; }
    return { ...(atual || {}), enviando: Date.now() };
  });
  if (ja) return { enviado: false, motivo: "E-mail já enviado." };
  if (!r.committed) {
    if (forcar) throw new ErroUsuario("O e-mail já está sendo enviado. Aguarde um minuto e confira sua caixa de entrada.", 409);
    return { enviado: false, motivo: "Envio em andamento." };
  }
  try {
    const dados = await passagensDoPedido({ own, exId, ped });
    if (!dados.passagens.length) throw new ErroUsuario("Nenhuma passagem liberada nesta compra.", 409);
    const { assunto, html, texto } = conteudo(ped, dados, pedidoId);
    const id = await enviarEmail({
      para, assunto, html, texto, chave: forcar ? undefined : `passagem-${pedidoId}-${ped.totalCent}`,
      anexos: [{ filename: `passagem-${arquivo(dados.excursao.destino)}-${pedidoId.slice(-6).toLowerCase()}.pdf`, content: pdfPassagens(dados) }]
    });
    await d.ref(`${base}/emailPassagem`).set({ em: Date.now(), para, id, totalCent: ped.totalCent, qtd: dados.passagens.length, ...(forcar ? { reenviado: true } : {}) });
    return { enviado: true, para };
  } catch (e) {
    await d.ref(`${base}/emailPassagem/enviando`).set(null).catch(() => {});
    await d.ref(`${base}/emailPassagem/erro`).set({ em: Date.now(), msg: String(e.message || e).slice(0, 200) }).catch(() => {});
    throw e;
  }
}
