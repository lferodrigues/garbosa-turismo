// Lembrete da viagem por e-mail, DIAS_ANTES dias antes da saída, para quem tem poltrona marcada no mapa.
// Roda todo dia pelo agendamento da Vercel (vercel.json → crons). Cada e-mail vai uma vez só por excursão:
// quem comprar depois (dentro dos 7 dias) recebe no dia seguinte; se o agendamento falhar um dia, o seguinte envia.
// Um e-mail por endereço: titular e dependentes com o mesmo e-mail recebem juntos, com a poltrona de cada um.
import { createHash } from "node:crypto";
import { db } from "./firebase.js";
import { enviarLote, emailConfigurado } from "./email.js";
import { notificar, R } from "./venda.js";

export const DIAS_ANTES = 7;
const LOTE = 100;
const siteUrl = () => String(process.env.SITE_URL || "https://garbosaturismo.com.br").replace(/\/+$/, "");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const chaveEmail = (e) => createHash("sha256").update(e).digest("base64url").slice(0, 24);
const diasEntre = (de, ate) => Math.round((Date.parse(`${ate}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / 864e5);
const primeiro = (n) => String(n || "").split(" ")[0];

/** Idade na data da saída (pela data de nascimento; sem ela, a idade do cadastro) */
function idadeNaSaida(p, saida) {
  const i = p.nascimento ? R.idadeEm(p.nascimento, saida) : Number.parseInt(p.idade, 10);
  return Number.isFinite(i) && i >= 0 ? i : null;
}

/** Onde e a que horas cada passageiro embarca: o embarque próprio do veículo dele ou a saída da excursão */
function saidaDe(ex, vk) {
  const e = R.embarqueDe(ex.veiculos?.[vk]);
  if (e) return { local: [e.cidade, e.local].filter(Boolean).join(" - ") || "A combinar", hora: e.hora || "" };
  return { local: ex.localSaida || "A combinar", hora: ex.horaSaida || "" };
}

/**
 * Destinatários de uma excursão: { email: { pessoas: [{ nome, poltrona, veiculo, colo, menor, saida }] } }.
 * Entra quem tem poltrona no mapa e e-mail no cadastro; criança de colo vai no e-mail do responsável.
 */
export function destinatarios(ex, vias, mapa) {
  const vs = R.veiculosDe(ex), saida = ex.dataSaida;
  const assento = {};
  for (const [vk, lugares] of Object.entries(mapa || {})) for (const [n, vid] of Object.entries(lugares || {})) if (vid) assento[vid] = { vk, n: Number(n) };
  const ativo = (p) => p?.nome && !["expirado", "cancelado"].includes(p.statusVenda);
  const pessoa = (vid, p, a) => {
    const idade = idadeNaSaida(p, saida), idx = a ? vs.findIndex(([k]) => k === a.vk) : -1;
    return { vid, nome: p.nome, colo: !!p.colo, poltrona: a ? a.n : null, veiculo: vs.length > 1 && idx >= 0 ? idx + 1 : null,
      menor: idade !== null && idade < 18, certidao: p.docTipo === "CERTIDAO", saida: a ? saidaDe(ex, a.vk) : null };
  };
  const porEmail = {}, nomes = {};
  for (const [vid, p] of Object.entries(vias || {})) {
    const a = assento[vid];
    if (!a || !ativo(p)) continue;
    const email = String(p.email || "").trim().toLowerCase();
    if (!R.emailValido(email)) continue;
    (porEmail[email] ||= { pessoas: [] }).pessoas.push(pessoa(vid, p, a));
    nomes[String(p.nome).trim().toLowerCase()] = email;
  }
  // colo: vai junto no e-mail do responsável (ou no próprio e-mail, se tiver)
  for (const [vid, p] of Object.entries(vias || {})) {
    if (!p?.colo || !ativo(p) || assento[vid]) continue;
    const email = nomes[String(p.responsavel || "").trim().toLowerCase()];
    if (email) { const pe = pessoa(vid, p, null); pe.saida = porEmail[email].pessoas[0].saida; porEmail[email].pessoas.push(pe); }
  }
  return porEmail;
}

export function conteudoLembrete(ex, agencia, pessoas, dias) {
  const saida = pessoas.find((p) => p.saida)?.saida || { local: ex.localSaida || "A combinar", hora: ex.horaSaida || "" };
  const locais = [...new Set(pessoas.filter((p) => p.saida).map((p) => `${p.saida.local}${p.saida.hora ? `, às ${p.saida.hora}` : ""}`))];
  const outras = R.saidasDe(ex).map(R.textoSaida);
  const menores = pessoas.filter((p) => p.menor);
  const quando = dias <= 1 ? "amanhã" : `daqui a ${dias} dias`;
  const nome = primeiro(pessoas.find((p) => !p.menor)?.nome || pessoas[0]?.nome) || "viajante";
  const lugar = (p) => (p.colo ? "no colo" : `poltrona ${p.poltrona}${p.veiculo ? ` · veículo ${p.veiculo}` : ""}`);
  const docLinha = (p) => (p.menor
    ? `certidão de nascimento original${p.certidao ? "" : " (ou RG)"}`
    : "documento original com foto (RG ou CNH)");
  const area = `${siteUrl()}/sistema/minha-conta.html`;
  const assunto = `Falta${dias > 1 ? "m" : ""} ${dias} dia${dias > 1 ? "s" : ""}: ${ex.destino || "sua excursão"} · saída ${R.fData(ex.dataSaida)}${saida.hora ? ` às ${saida.hora}` : ""}`;

  const html = `<!DOCTYPE html><html lang="pt-BR"><body style="margin:0;background:#f4f3fb;font-family:Arial,Helvetica,sans-serif;color:#1b1b33">
  <div style="max-width:560px;margin:0 auto;padding:24px 14px">
    <div style="background:#2A1F88;border-bottom:4px solid #FFD54A;border-radius:14px 14px 0 0;padding:20px 22px;color:#fff">
      <div style="font-size:20px;font-weight:bold">${esc(agencia.nome)}</div>
      <div style="font-size:13px;opacity:.85">Sua viagem é ${esc(quando)}!</div>
    </div>
    <div style="background:#fff;border-radius:0 0 14px 14px;padding:22px">
      <p style="margin:0 0 12px;font-size:16px">Olá, ${esc(nome)}! 🚌</p>
      <p style="margin:0 0 16px;line-height:1.5">Está chegando a hora da <b>${esc(ex.destino || "excursão")}</b>. Confira os detalhes do embarque e separe os documentos.</p>
      <div style="background:#f4f3fb;border-radius:12px;padding:14px 16px;margin-bottom:16px">
        <div style="font-size:12px;color:#777;text-transform:uppercase;letter-spacing:.5px">Saída</div>
        <div style="font-size:17px;font-weight:bold;margin:2px 0 8px">${esc(R.fData(ex.dataSaida))}${saida.hora ? ` às ${esc(saida.hora)}` : ""}</div>
        <div style="font-size:12px;color:#777;text-transform:uppercase;letter-spacing:.5px">Local de embarque</div>
        ${locais.map((l) => `<div style="font-size:15px;font-weight:bold">📍 ${esc(l)}</div>`).join("")}
        ${outras.length ? `<div style="font-size:13px;color:#555;margin-top:6px">Outras saídas: ${esc(outras.join(" · "))}</div>` : ""}
        ${ex.dataRetorno ? `<div style="font-size:13px;color:#555;margin-top:8px">Retorno: ${esc(R.fData(ex.dataRetorno))}${ex.horaRetorno ? ` às ${esc(ex.horaRetorno)}` : ""}</div>` : ""}
        <div style="font-size:13px;color:#555;margin-top:8px">Chegue com pelo menos <b>15 minutos de antecedência</b>.</div>
      </div>
      <table role="presentation" style="width:100%;border-collapse:collapse;font-size:14px;margin-bottom:18px">
        ${pessoas.map((p) => `<tr><td style="padding:7px 0;border-bottom:1px solid #eee">${esc(p.nome)}${p.menor ? ` <span style="font-size:11px;background:#fff3c4;color:#735a07;padding:1px 6px;border-radius:8px">menor</span>` : ""}<br><small style="color:#777">Levar: ${esc(docLinha(p))}</small></td>
          <td style="padding:7px 0;border-bottom:1px solid #eee;text-align:right;white-space:nowrap"><b>${esc(lugar(p))}</b></td></tr>`).join("")}
      </table>
      <div style="border:2px solid #FFD54A;border-radius:12px;padding:14px 16px;margin-bottom:16px">
        <div style="font-weight:bold;font-size:15px;margin-bottom:8px">🪪 Não esqueça os documentos</div>
        <ul style="margin:0;padding-left:18px;line-height:1.6;font-size:14px">
          <li><b>Adultos:</b> documento <b>original com foto</b> (RG ou CNH). Foto ou cópia do documento não é aceita.</li>
          <li><b>Menores de idade:</b> <b>certidão de nascimento original</b> (ou RG).</li>
          <li><b>Menor viajando sem o pai ou a mãe</b> (com avós, tios, amigos ou outro responsável): leve a <b>declaração de autorização de viagem assinada pelos pais e com firma reconhecida em cartório</b>, junto com o documento do responsável.</li>
        </ul>
        ${menores.length ? `<p style="margin:10px 0 0;font-size:13px;color:#735a07;background:#fff7df;border-radius:8px;padding:8px 10px">Nesta compra há menor${menores.length > 1 ? "es" : ""} de idade: ${esc(menores.map((p) => primeiro(p.nome)).join(", "))}. Se não for${menores.length > 1 ? "em" : ""} com o pai ou a mãe, a declaração reconhecida em cartório é obrigatória para o embarque.</p>` : ""}
      </div>
      <p style="text-align:center;margin:0 0 14px"><a href="${esc(area)}" style="display:inline-block;background:#2A1F88;color:#fff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:bold">Ver minha viagem e a passagem</a></p>
      <p style="font-size:12px;color:#888;line-height:1.5;margin:0">Dúvidas? É só responder este e-mail${agencia.whatsapp ? ` ou falar com a ${esc(agencia.nome)} pelo WhatsApp ${esc(agencia.whatsapp)}` : ""}. Boa viagem!</p>
    </div>
  </div></body></html>`;

  const texto = [`Olá, ${nome}!`, "", `Sua viagem para ${ex.destino || "a excursão"} é ${quando}.`, "",
    `Saída: ${R.fData(ex.dataSaida)}${saida.hora ? ` às ${saida.hora}` : ""}`, ...locais.map((l) => `Local de embarque: ${l}`),
    ...(outras.length ? [`Outras saídas: ${outras.join(" · ")}`] : []), "Chegue com pelo menos 15 minutos de antecedência.", "",
    ...pessoas.map((p) => `- ${p.nome}: ${lugar(p)} · levar ${docLinha(p)}`), "",
    "NÃO ESQUEÇA OS DOCUMENTOS:",
    "- Adultos: documento ORIGINAL com foto (RG ou CNH).",
    "- Menores de idade: certidão de nascimento original (ou RG).",
    "- Menor viajando sem o pai ou a mãe: declaração de autorização de viagem assinada pelos pais e com firma reconhecida em cartório.",
    "", `Sua viagem e a passagem: ${area}`, `Dúvidas? É só responder este e-mail${agencia.whatsapp ? ` ou chamar no WhatsApp ${agencia.whatsapp}` : ""}.`].join("\n");
  return { assunto, html, texto };
}

/**
 * Envia os lembretes de todas as excursões que saem nos próximos DIAS_ANTES dias.
 * simular: monta tudo e devolve a lista, sem enviar nem marcar. Devolve um resumo.
 */
export async function enviarLembretes({ hoje = R.hojeBR(), simular = false } = {}) {
  if (!simular && !emailConfigurado()) return { ok: false, motivo: "RESEND_API_KEY não configurada", enviados: 0 };
  const d = await db();
  const todas = (await d.ref("excursoes").get()).val() || {};
  const resumo = { ok: true, hoje, excursoes: [], enviados: 0, jaEnviados: 0, erros: [] };
  for (const [own, exs] of Object.entries(todas)) {
    for (const [exId, ex] of Object.entries(exs || {})) {
      if (!ex?.dataSaida || ex.lembreteViagem === false) continue;
      const dias = diasEntre(hoje, ex.dataSaida);
      if (dias < 1 || dias > DIAS_ANTES) continue;
      const [vias, mapa, perfil, pub, marcados] = await Promise.all([
        d.ref(`viajantes/${own}/${exId}`).get(), d.ref(`poltronas/${own}/${exId}`).get(), d.ref(`usuarios/${own}`).get(),
        d.ref(`inscricoes/${exId}`).get(), d.ref(`lembretesViagem/${exId}`).get()
      ]).then((s) => s.map((x) => x.val() || {}));
      const agencia = { nome: pub.agencia || perfil.empresa || "Garbosa Turismo", whatsapp: perfil.whatsapp || "" };
      const lista = Object.entries(destinatarios(ex, vias, mapa));
      const pendentes = lista.filter(([email]) => !marcados[chaveEmail(email)]);
      const info = { exId, destino: ex.destino || "", dataSaida: ex.dataSaida, dias, total: lista.length, enviar: pendentes.length, enviados: 0 };
      resumo.excursoes.push(info);
      resumo.jaEnviados += lista.length - pendentes.length;
      if (simular) { info.emails = pendentes.map(([email, g]) => ({ email, pessoas: g.pessoas.map((p) => p.nome) })); continue; }
      for (let i = 0; i < pendentes.length; i += LOTE) {
        const lote = pendentes.slice(i, i + LOTE);
        try {
          const ids = await enviarLote(lote.map(([email, g]) => ({ para: email, ...conteudoLembrete(ex, agencia, g.pessoas, dias) })),
            `lembrete-${exId}-${ex.dataSaida}-${chaveEmail(lote.map(([e]) => e).join(","))}`);
          const upd = {};
          lote.forEach(([email, g], k) => { upd[`lembretesViagem/${exId}/${chaveEmail(email)}`] = { em: Date.now(), id: ids[k] || "", qtd: g.pessoas.length, dias }; });
          await d.ref().update(upd);
          info.enviados += lote.length;
        } catch (e) {
          console.error("lembrete", exId, e.message);
          resumo.erros.push({ exId, erro: String(e.message || e).slice(0, 200) });
        }
      }
      resumo.enviados += info.enviados;
      if (info.enviados) {
        await notificar(own, ex, exId, { tipo: "viagem", titulo: "Lembrete da viagem enviado por e-mail",
          texto: `${info.enviados} e-mail(s) com o local de saída e os documentos — ${ex.destino || ""}, saída ${R.fData(ex.dataSaida)}.` }).catch(() => {});
      }
    }
  }
  return resumo;
}
