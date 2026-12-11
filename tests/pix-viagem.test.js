import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { criarDb } from "./fake-db.js";
import { resposta } from "./util.js";
import { usarFalsos } from "../api/_lib/firebase.js";
import { usarFetch } from "../api/_lib/asaas.js";
import handler from "../api/asaas-whatsapp.js";
import * as R from "../sistema/js/venda-regras.js";

process.env.ASAAS_API_KEY = "teste";
const ok = (o) => ({ ok: true, status: 200, text: async () => JSON.stringify(o) });
const PED = "pedido123";
const HOJE = R.hojeBR();
const SAIDA = R.somarDias(HOJE, 40);
let db, pagamentos, chamadas, pedido;

const cobranca = (id, extra = {}) => ({ id, externalReference: PED, status: "PENDING", value: 150, dueDate: R.somarDias(HOJE, 2), billingType: "BOLETO",
  invoiceUrl: `https://asaas/i/${id}`, ...extra });

beforeEach(() => {
  chamadas = [];
  pagamentos = {
    payBol: cobranca("payBol", { status: "OVERDUE", dueDate: R.somarDias(HOJE, -3), installment: "ins1", installmentNumber: 2 }),
    payCartao: cobranca("payCartao", { billingType: "CREDIT_CARD" }),
    payCartaoParc: cobranca("payCartaoParc", { billingType: "CREDIT_CARD", installment: "ins9", installmentNumber: 1 }),
    payPago: cobranca("payPago", { status: "RECEIVED" }),
    payOutro: cobranca("payOutro", { externalReference: "outroPedido" })
  };
  pedido = { status: "aguardando", forma: "CREDIT_CARD", formaTxt: "Cartão de crédito à vista", parcelas: 1, totalCent: 15000,
    titular: { nome: "Ana Souza", whatsapp: "(32) 99977-5281" }, viajantes: { v1: { nome: "Ana Souza" } },
    excursao: { destino: "Aldeia", dataSaida: SAIDA }, asaas: { customer: "cus1", payment: "payCartao" } };
  db = criarDb({
    pedidosIdx: { [PED]: { own: "ag1", exId: "ex1" } },
    excursoes: { ag1: { ex1: { destino: "Aldeia das Águas", dataSaida: SAIDA } } },
    viajantes: { ag1: { ex1: { v1: { nome: "Ana Souza", formaPagamento: "Cartão de crédito à vista" } } } },
    pedidos: { ag1: { ex1: { [PED]: pedido } } }
  });
  usarFalsos({ db, auth: { verifyIdToken: async (t) => (t.startsWith("tok-") ? { uid: t.slice(4), email: `${t.slice(4)}@x.com` } : Promise.reject(new Error("token"))) } });
  usarFetch(async (url, op = {}) => {
    chamadas.push(`${op.method} ${url}`);
    const m = url.match(/\/payments\/(\w+)(\/pixQrCode)?$/);
    if (!m) throw new Error(`inesperado: ${url}`);
    const p = pagamentos[m[1]];
    if (!p) return { ok: false, status: 404, text: async () => JSON.stringify({ errors: [{ description: "não encontrada" }] }) };
    if (m[2]) return ok({ payload: `00020126PIX-${p.id}`, encodedImage: "iVBORw0KGgo=", expirationDate: `${p.dueDate} 23:59:59` });
    if (op.method === "PUT") {
      const corpo = JSON.parse(op.body);
      Object.assign(p, { dueDate: corpo.dueDate, billingType: corpo.billingType, status: "PENDING" });
    }
    return ok(p);
  });
});

const pedir = async (pagamento, token = "tok-ag1") => {
  const res = resposta();
  await handler({ method: "POST", headers: { authorization: `Bearer ${token}` }, body: { pedido: PED, acao: "pix", pagamento } }, res);
  return res;
};

test("regra: o Pix do Financeiro Asaas vence 6 dias antes da saída; perto da viagem vence hoje; viagem passada não tem", () => {
  assert.equal(R.DIAS_PIX_VIAGEM, 6);
  assert.deepEqual(R.vencimentoPixViagem("2027-03-06", "2027-01-10"), { vencimento: "2027-02-28", alvo: "2027-02-28", ajustado: false });
  assert.deepEqual(R.vencimentoPixViagem("2027-03-06", "2027-03-03"), { vencimento: "2027-03-03", alvo: "2027-02-28", ajustado: true });
  assert.equal(R.vencimentoPixViagem("2027-03-06", "2027-03-07"), null);
  assert.equal(R.vencimentoPixViagem("", "2027-03-07"), null);
});

test("boleto vencido: vencimento passa para 6 dias antes da saída e volta o QR Code do Pix", async () => {
  pedido.forma = "BOLETO"; pedido.parcelas = 3; pedido.asaas = { customer: "cus1", installment: "ins1" };
  const r = await pedir("payBol");
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  const alvo = R.somarDias(SAIDA, -6);
  assert.equal(r.body.vencimento, alvo);
  assert.equal(r.body.mudouVencimento, true);
  assert.equal(r.body.forma, "Boleto");
  assert.equal(r.body.pix.payload, "00020126PIX-payBol");
  assert.equal(r.body.titular.whatsapp, "(32) 99977-5281");
  assert.ok(chamadas.includes("PUT https://api.asaas.com/v3/payments/payBol"));
  assert.equal(pagamentos.payBol.billingType, "BOLETO");
  const reg = (await db.ref(`pedidos/ag1/ex1/${PED}/asaas/pix/payBol`).get()).val();
  assert.equal(reg.vencimento, alvo);
  assert.equal(reg.por, "ag1@x.com");
});

test("vencimento já certo: não altera a cobrança no Asaas, só gera o QR Code", async () => {
  pagamentos.payCartao.billingType = "PIX";
  pagamentos.payCartao.dueDate = R.somarDias(SAIDA, -6);
  const r = await pedir("payCartao");
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  assert.equal(r.body.mudouVencimento, false);
  assert.ok(!chamadas.some((c) => c.startsWith("PUT")));
});

test("cartão à vista vira Pix no Asaas e no sistema", async () => {
  const r = await pedir("payCartao");
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  assert.equal(r.body.convertido, true);
  assert.equal(pagamentos.payCartao.billingType, "PIX");
  const p = (await db.ref(`pedidos/ag1/ex1/${PED}`).get()).val();
  assert.deepEqual([p.forma, p.formaTxt, p.vencimento], ["PIX", "Pix", R.somarDias(SAIDA, -6)]);
  assert.equal((await db.ref("viajantes/ag1/ex1/v1/formaPagamento").get()).val(), "Pix");
});

test("faltando menos de 6 dias, o Pix vence hoje", async () => {
  const perto = R.somarDias(HOJE, 3);
  await db.ref("excursoes/ag1/ex1/dataSaida").set(perto);
  const r = await pedir("payCartao");
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.vencimento, r.body.ajustado], [HOJE, true]);
});

test("recusa: viagem que já saiu, parcela de cartão parcelado, cobrança paga, de outro pedido, compra encerrada e quem não é da excursão", async () => {
  await db.ref("excursoes/ag1/ex1/dataSaida").set(R.somarDias(HOJE, -1));
  assert.equal((await pedir("payCartao")).statusCode, 409);
  await db.ref("excursoes/ag1/ex1/dataSaida").set(SAIDA);
  assert.equal((await pedir("payCartaoParc")).statusCode, 409);
  assert.equal((await pedir("payPago")).statusCode, 409);
  assert.equal((await pedir("payOutro")).statusCode, 404);
  assert.equal((await pedir("naoExiste")).statusCode, 404);
  assert.equal((await pedir("payCartao", "tok-intruso")).statusCode, 403);
  await db.ref(`pedidos/ag1/ex1/${PED}/status`).set("expirado");
  assert.equal((await pedir("payCartao")).statusCode, 409);
  assert.ok(!chamadas.some((c) => c.startsWith("PUT")));
});

test("Asaas sem chave Pix: avisa em vez de mostrar QR Code vazio", async () => {
  usarFetch(async (url, op = {}) => {
    if (url.endsWith("/pixQrCode")) return { ok: false, status: 400, text: async () => JSON.stringify({ errors: [{ description: "Nenhuma chave Pix" }] }) };
    const p = pagamentos.payCartao;
    if (op.method === "PUT") Object.assign(p, JSON.parse(op.body));
    return ok(p);
  });
  const r = await pedir("payCartao");
  assert.equal(r.statusCode, 502);
  assert.match(r.body.erro, /chave Pix/);
});

test("compra online: o Pix vence 6 dias antes da saída; boleto na data da agência; cartão amanhã", () => {
  const op = { primeiroVencimento: "2027-01-20" };
  assert.equal(R.vencimentoCompra("PIX", op, "2027-03-06", "2026-12-11"), "2027-02-28");
  assert.equal(R.vencimentoCompra("PIX", op, "2026-12-14", "2026-12-11"), "2026-12-11");   // faltam menos de 6 dias: hoje
  assert.equal(R.vencimentoCompra("PIX", op, "", "2026-12-11"), "2026-12-12");             // sem data de saída: amanhã
  assert.equal(R.vencimentoCompra("BOLETO", op, "2027-03-06", "2026-12-11"), "2027-01-20");
  assert.equal(R.vencimentoCompra("CREDIT_CARD", op, "2027-03-06", "2026-12-11"), "2026-12-12");
});
