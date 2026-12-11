// Área do cliente: trocar poltrona, passagem com a compra quitada, e-mail automático (Resend) com o PDF,
// foto de perfil e "Não sou um robô" (Turnstile)
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { criarDb } from "./fake-db.js";
import { resposta, pessoa } from "./util.js";
import { usarFalsos } from "../api/_lib/firebase.js";
import { usarFetch } from "../api/_lib/asaas.js";
import { usarFetchEmail } from "../api/_lib/email.js";
import { usarFetchTurnstile } from "../api/_lib/turnstile.js";
import pedido from "../api/pedido.js";
import minhas from "../api/minhas-viagens.js";
import webhook from "../api/asaas-webhook.js";
import { somarDias, hojeBR } from "../sistema/js/venda-regras.js";

process.env.ASAAS_API_KEY = "teste";
process.env.ASAAS_WEBHOOK_TOKEN = "token-do-webhook-com-mais-de-32-caracteres";
const OWN = "uidAgencia", EX = "exTeste123";
const SAIDA = somarDias(hojeBR(), 150);
let db, pagamentos, seq, emails, falharEmail;

function montar(veiculos = { v1: { tipo: "onibus46", valorTransporte: 9000, valorIngressos: 1000, ordem: 0 } }) {
  db = criarDb({
    usuarios: { [OWN]: { nome: "Igor", tipo: "agencia", empresa: "Garbosa Turismo", documento: "12.345.678/0001-90", whatsapp: "(32) 99999-0000" } },
    inscricoes: { [EX]: { owner: OWN, agencia: "Garbosa Turismo", destino: "Aldeia das Águas", dataSaida: SAIDA, ativa: true } },
    excursoes: { [OWN]: { [EX]: {
      destino: "Aldeia das Águas", dataSaida: SAIDA, dataRetorno: SAIDA, horaSaida: "05:00", localSaida: "Rodoviária", valorColo: 50,
      veiculos, venda: { ativa: true, maxParcelas: 6, primeiraParcela: somarDias(hojeBR(), 10) }
    } } },
    clientes: { cli1: { nome: "Pessoa A Silva", cpf: pessoa(0).cpf, email: "p0@ex.com" }, cli2: { nome: "Pessoa F Silva", cpf: pessoa(5).cpf, email: "p5@ex.com" } }
  });
  usarFalsos({ db, auth: { verifyIdToken: async (t) => (t === "tok-cli" ? { uid: "cli1" } : t === "tok-cli2" ? { uid: "cli2" } : Promise.reject(new Error("x"))) } });
}

beforeEach(() => {
  montar();
  pagamentos = {}; seq = 0; emails = []; falharEmail = false;
  process.env.RESEND_API_KEY = "re_teste";
  delete process.env.TURNSTILE_SECRET_KEY;
  usarFetchEmail(async (url, op) => {
    emails.push({ url, headers: op.headers, corpo: JSON.parse(op.body) });
    if (falharEmail) return { ok: false, status: 422, json: async () => ({ message: "domínio não verificado" }) };
    return { ok: true, status: 200, json: async () => ({ id: `email_${emails.length}` }) };
  });
  usarFetch(async (url, op) => {
    const corpo = op.body ? JSON.parse(op.body) : null;
    const caminho = url.replace(/^https:\/\/[^/]+\/v3/, "");
    const ok = (o) => ({ ok: true, status: 200, text: async () => JSON.stringify(o) });
    if (caminho.startsWith("/customers")) return ok(caminho.includes("?") ? { data: [] } : caminho.endsWith("/notifications") ? { data: [] } : { id: "cus_1" });
    if (caminho === "/payments" && op.method === "POST") {
      const n = corpo.installmentCount || 1, ins = n > 1 ? `ins_${++seq}` : null;
      const total = Math.round((corpo.totalValue ?? corpo.value) * 100);
      let primeiro;
      for (let i = 0; i < n; i++) {
        const id = `pay_${++seq}`;
        const v = i === n - 1 ? total - Math.floor(total / n) * (n - 1) : Math.floor(total / n);
        pagamentos[id] = { id, installment: ins, installmentNumber: ins ? i + 1 : undefined, value: v / 100, dueDate: corpo.dueDate, status: "PENDING",
          billingType: corpo.billingType, invoiceUrl: `https://asaas/i/${id}`, externalReference: corpo.externalReference };
        primeiro = primeiro || pagamentos[id];
      }
      return ok({ ...primeiro, installment: ins || undefined });
    }
    let m;
    if ((m = caminho.match(/^\/installments\/(\w+)\/payments/))) return ok({ data: Object.values(pagamentos).filter((p) => p.installment === m[1]) });
    if ((m = caminho.match(/^\/payments\/(\w+)$/))) return ok(pagamentos[m[1]] || {});
    return ok({});
  });
});

const chamar = async (fn, req) => { const res = resposta(); await fn({ headers: {}, query: {}, ...req }, res); return res; };
const cli = (token = "tok-cli") => ({ authorization: `Bearer ${token}` });
const comprar = (pessoas, extra = {}, token = "tok-cli") => chamar(pedido, { method: "POST", headers: cli(token), body: { e: EX, pessoas, aceite: true, forma: "BOLETO", parcelas: 2, ...extra } });
const acao = (body, token) => chamar(minhas, { method: "POST", headers: cli(token), body });
const mapaDe = (pid, token) => chamar(minhas, { method: "GET", headers: cli(token), query: { pedido: pid, mapa: "1" } });
const ped = (pid) => db.dump().pedidos[OWN][EX][pid];
const mapaPoltronas = () => db.dump().poltronas[OWN][EX];
const pagar = (id, ev = `evt_${id}`) => {
  pagamentos[id].status = "RECEIVED"; pagamentos[id].paymentDate = hojeBR();
  return chamar(webhook, { method: "POST", headers: { "asaas-access-token": process.env.ASAAS_WEBHOOK_TOKEN },
    body: { id: ev, event: "PAYMENT_RECEIVED", payment: { ...pagamentos[id] } } });
};
const pagarTudo = async (pid) => { for (const p of Object.values(pagamentos).filter((x) => x.externalReference === pid)) assert.equal((await pagar(p.id)).statusCode, 200); };

async function compraDeDois() {
  const r = await comprar([pessoa(0, { assento: { vk: "v1", n: 3 } }), pessoa(1, { assento: { vk: "v1", n: 4 } })]);
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  const vids = Object.keys(ped(r.body.pedidoId).viajantes);
  return { pid: r.body.pedidoId, titular: vids.find((v) => mapaPoltronas().v1[3] === v), dep: vids.find((v) => mapaPoltronas().v1[4] === v) };
}

/* ---------- poltronas ---------- */
test("trocar poltrona: muda no mapa e no pedido, e a poltrona antiga fica livre", async () => {
  const { pid, titular } = await compraDeDois();
  const m = await mapaDe(pid);
  assert.equal(m.statusCode, 200, JSON.stringify(m.body));
  assert.deepEqual(m.body.veiculos[0].ocupadas, [], "as poltronas da própria compra não aparecem como reservadas");
  assert.equal(m.body.pessoas.length, 2);
  assert.deepEqual(m.body.pessoas.find((p) => p.vid === titular).assento, { vk: "v1", n: 3 });

  const r = await acao({ acao: "poltronas", pedido: pid, poltronas: { [titular]: { vk: "v1", n: 10 } } });
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  assert.equal(mapaPoltronas().v1[10], titular);
  assert.equal(mapaPoltronas().v1[3], undefined);
  assert.equal(ped(pid).viajantes[titular].assento, "v1/10");
  assert.ok(Object.values(ped(pid).edicoes).some((e) => e.tipo === "poltronas"));
  assert.ok(Object.values(db.dump().notificacoes[OWN]).some((n) => n.titulo === "Cliente trocou de poltrona"));
  const d = await chamar(minhas, { method: "GET", headers: cli(), query: { pedido: pid } });
  assert.equal(d.body.viajantes.find((v) => v.vid === titular).poltrona, 10);
});

test("trocar poltrona: as duas pessoas da compra trocam de lugar entre si", async () => {
  const { pid, titular, dep } = await compraDeDois();
  const r = await acao({ acao: "poltronas", pedido: pid, poltronas: { [titular]: { vk: "v1", n: 4 }, [dep]: { vk: "v1", n: 3 } } });
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  assert.equal(mapaPoltronas().v1[4], titular);
  assert.equal(mapaPoltronas().v1[3], dep);
});

test("trocar poltrona: não pega lugar de outra compra, não troca compra de outra conta", async () => {
  const { pid, titular } = await compraDeDois();
  const outra = await comprar([pessoa(5, { assento: { vk: "v1", n: 20 } })], {}, "tok-cli2");
  assert.equal(outra.statusCode, 200, JSON.stringify(outra.body));
  const r = await acao({ acao: "poltronas", pedido: pid, poltronas: { [titular]: { vk: "v1", n: 20 } } });
  assert.equal(r.statusCode, 409);
  assert.equal(mapaPoltronas().v1[3], titular, "nada muda");
  const m = await mapaDe(pid);
  assert.deepEqual(m.body.veiculos[0].ocupadas, [20]);
  const alheio = await acao({ acao: "poltronas", pedido: pid, poltronas: { [titular]: { vk: "v1", n: 30 } } }, "tok-cli2");
  assert.equal(alheio.statusCode, 404);
  const fora = await acao({ acao: "poltronas", pedido: pid, poltronas: { [titular]: { vk: "v1", n: 99 } } });
  assert.equal(fora.statusCode, 400);
});

test("trocar poltrona: leito só troca por leito (o valor da compra não muda)", async () => {
  montar({ v1: { tipo: "dd60", valorTransporte: 9000, valorIngressos: 1000, ordem: 0 } });
  const r = await comprar([pessoa(0, { assento: { vk: "v1", n: 5 } }), pessoa(1, { assento: { vk: "v1", n: 50 } })]);
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  const pid = r.body.pedidoId, vids = Object.keys(ped(pid).viajantes);
  const comum = vids.find((v) => mapaPoltronas().v1[5] === v), leito = vids.find((v) => mapaPoltronas().v1[50] === v);
  assert.equal((await acao({ acao: "poltronas", pedido: pid, poltronas: { [comum]: { vk: "v1", n: 55 } } })).statusCode, 400);
  assert.equal((await acao({ acao: "poltronas", pedido: pid, poltronas: { [leito]: { vk: "v1", n: 6 } } })).statusCode, 400);
  assert.equal((await acao({ acao: "poltronas", pedido: pid, poltronas: { [leito]: { vk: "v1", n: 58 } } })).statusCode, 200);
  assert.equal((await acao({ acao: "poltronas", pedido: pid, poltronas: { [comum]: { vk: "v1", n: 7 } } })).statusCode, 200);
});

test("trocar poltrona: ônibus com embarque próprio só para quem tem o CEP da cidade", async () => {
  montar({
    v1: { tipo: "onibus46", valorTransporte: 9000, valorIngressos: 1000, ordem: 0 },
    v2: { tipo: "onibus46", valorTransporte: 9000, valorIngressos: 1000, ordem: 1, embarque: { cidade: "Descoberto", ceps: "36690", local: "Praça", hora: "03:30" } }
  });
  const { pid, titular } = await compraDeDois();
  const m = await mapaDe(pid);
  assert.deepEqual(m.body.pessoas.find((p) => p.vid === titular).veiculos, ["v1"]);
  const r = await acao({ acao: "poltronas", pedido: pid, poltronas: { [titular]: { vk: "v2", n: 1 } } });
  assert.equal(r.statusCode, 400);
  assert.match(r.body.erro, /Veículo 2/);
});

test("trocar poltrona: excursão que sai hoje ou compra cancelada não deixa trocar", async () => {
  const { pid, titular } = await compraDeDois();
  await db.ref(`pedidos/${OWN}/${EX}/${pid}/excursao/dataSaida`).set(hojeBR());
  assert.equal((await acao({ acao: "poltronas", pedido: pid, poltronas: { [titular]: { vk: "v1", n: 9 } } })).statusCode, 409);
  const d = await chamar(minhas, { method: "GET", headers: cli(), query: { pedido: pid } });
  assert.equal(d.body.acoes.poltronas, false);
});

/* ---------- passagem + e-mail ---------- */
test("compra quitada: o webhook manda um e-mail pelo Resend com o PDF e a passagem abre na Área do cliente", async () => {
  const { pid } = await compraDeDois();
  assert.equal((await acao({ acao: "passagem", pedido: pid })).statusCode, 409, "antes de quitar não abre");
  const [p1, p2] = Object.values(pagamentos).filter((x) => x.externalReference === pid);
  await pagar(p1.id);
  assert.equal(ped(pid).status, "parcial");
  assert.equal(emails.length, 0, "pagou só a 1ª parcela: nada de e-mail");
  await pagar(p2.id);
  assert.equal(ped(pid).status, "pago");
  assert.equal(emails.length, 1);
  const e = emails[0];
  assert.equal(e.url, "https://api.resend.com/emails");
  assert.equal(e.headers.Authorization, "Bearer re_teste");
  assert.deepEqual(e.corpo.to, ["p0@ex.com"]);
  assert.equal(e.corpo.reply_to, "atendimento.garbosaturismo@gmail.com");
  assert.match(e.corpo.subject, /Aldeia das Águas/);
  assert.match(e.corpo.html, /Poltrona 3/);
  assert.equal(e.corpo.attachments.length, 1);
  assert.match(e.corpo.attachments[0].filename, /^passagem-aldeia-das-aguas-.+\.pdf$/);
  assert.ok(Buffer.from(e.corpo.attachments[0].content, "base64").subarray(0, 5).toString() === "%PDF-");
  assert.ok(e.headers["Idempotency-Key"]);
  assert.equal(ped(pid).emailPassagem.para, "p0@ex.com");

  const r = await acao({ acao: "passagem", pedido: pid });
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  assert.equal(r.body.qtd, 2);
  assert.match(r.body.url, /\/sistema\/passagem\.html\?t=/);
  const d = await chamar(minhas, { method: "GET", headers: cli(), query: { pedido: pid } });
  assert.equal(d.body.acoes.passagem, true);
  assert.equal(d.body.emailPassagem.para, "p0@ex.com");

  // o Asaas repete o aviso (outro id de evento): não manda de novo
  pagamentos[p2.id].status = "CONFIRMED";
  await pagar(p2.id, "evt_repetido");
  assert.equal(emails.length, 1);
});

test("reenviar o e-mail: só com a compra quitada e no máximo um por minuto", async () => {
  const { pid } = await compraDeDois();
  assert.equal((await acao({ acao: "emailPassagem", pedido: pid })).statusCode, 409);
  await pagarTudo(pid);
  assert.equal(emails.length, 1);
  assert.equal((await acao({ acao: "emailPassagem", pedido: pid })).statusCode, 429);
  await db.ref(`pedidos/${OWN}/${EX}/${pid}/emailPassagem/em`).set(Date.now() - 120000);
  const r = await acao({ acao: "emailPassagem", pedido: pid });
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  assert.equal(emails.length, 2);
  assert.equal(ped(pid).emailPassagem.reenviado, true);
});

test("Resend fora do ar ou sem chave: o pagamento é registrado do mesmo jeito e a agência é avisada", async () => {
  const { pid } = await compraDeDois();
  falharEmail = true;
  await pagarTudo(pid);
  assert.equal(ped(pid).status, "pago");
  assert.match(ped(pid).emailPassagem.erro.msg, /domínio não verificado/);
  assert.ok(Object.values(db.dump().notificacoes[OWN]).some((n) => n.titulo === "E-mail da passagem não foi enviado"));

  const outra = await comprar([pessoa(5, { assento: { vk: "v1", n: 30 } })], { parcelas: 1 }, "tok-cli2");
  delete process.env.RESEND_API_KEY;
  const n = emails.length;
  await pagarTudo(outra.body.pedidoId);
  assert.equal(ped(outra.body.pedidoId).status, "pago");
  assert.equal(emails.length, n);
});

/* ---------- foto ---------- */
test("foto de perfil: grava, lê e apaga; recusa o que não é imagem", async () => {
  const foto = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==";
  assert.equal((await acao({ acao: "foto", foto })).statusCode, 200);
  const g = await chamar(minhas, { method: "GET", headers: cli(), query: { foto: "1" } });
  assert.equal(g.body.foto, foto);
  assert.equal((await acao({ acao: "foto", foto: "data:text/html;base64,PHNjcmlwdD4=" })).statusCode, 400);
  assert.equal((await acao({ acao: "foto", foto: "data:image/jpeg;base64," + "A".repeat(400000) })).statusCode, 400);
  assert.equal((await acao({ acao: "foto", foto: null })).statusCode, 200);
  assert.equal((await chamar(minhas, { method: "GET", headers: cli(), query: { foto: "1" } })).body.foto, null);
  assert.equal((await chamar(minhas, { method: "GET", headers: {}, query: { foto: "1" } })).statusCode, 401);
});

/* ---------- não sou um robô ---------- */
test("Turnstile: confere o código na Cloudflare; sem a chave secreta não bloqueia", async () => {
  const robo = (token, ip) => chamar(minhas, { method: "POST", headers: ip ? { "x-forwarded-for": ip } : {}, body: { acao: "robo", token } });
  let r = await robo("");
  assert.equal(r.statusCode, 200);
  assert.equal(r.body.configurado, false);

  process.env.TURNSTILE_SECRET_KEY = "segredo";
  const enviados = [];
  usarFetchTurnstile(async (url, op) => {
    enviados.push({ url, corpo: new URLSearchParams(op.body) });
    const tok = new URLSearchParams(op.body).get("response");
    return { json: async () => (tok === "bom" ? { success: true } : { success: false, "error-codes": [tok === "velho" ? "timeout-or-duplicate" : "invalid-input-response"] }) };
  });
  r = await robo("bom", "200.1.2.3, 10.0.0.1");
  assert.equal(r.statusCode, 200);
  assert.equal(r.body.configurado, true);
  assert.equal(enviados[0].url, "https://challenges.cloudflare.com/turnstile/v0/siteverify");
  assert.equal(enviados[0].corpo.get("secret"), "segredo");
  assert.equal(enviados[0].corpo.get("remoteip"), "200.1.2.3");
  r = await robo("ruim");
  assert.equal(r.statusCode, 400);
  assert.equal(r.body.robo, true);
  r = await robo("velho");
  assert.match(r.body.erro, /expirou/);
  r = await robo("");
  assert.equal(r.statusCode, 400);
});
