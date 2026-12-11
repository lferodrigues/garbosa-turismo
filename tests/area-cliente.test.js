// Área do cliente: excluir pedido, 2ª via (Pix/boleto) e alterar opcionais — com um Asaas falso que guarda as cobranças
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { criarDb } from "./fake-db.js";
import { resposta, pessoa } from "./util.js";
import { usarFalsos } from "../api/_lib/firebase.js";
import { usarFetch } from "../api/_lib/asaas.js";
import pedido from "../api/pedido.js";
import minhas from "../api/minhas-viagens.js";
import webhook from "../api/asaas-webhook.js";
import agencia from "../api/pedido-cancelar.js";
import { somarDias, hojeBR } from "../sistema/js/venda-regras.js";

process.env.ASAAS_API_KEY = "teste";
process.env.ASAAS_WEBHOOK_TOKEN = "token-do-webhook-com-mais-de-32-caracteres";
const OWN = "uidAgencia", EX = "exTeste123";
const SAIDA = somarDias(hojeBR(), 150);
let db, pagamentos, parcelamentos, chamadas, seq, falharDelete, falharPutEm;

beforeEach(() => {
  db = criarDb({
    inscricoes: { [EX]: { owner: OWN, agencia: "Garbosa", destino: "Aldeia das Águas", dataSaida: SAIDA, ativa: true } },
    excursoes: { [OWN]: { [EX]: {
      destino: "Aldeia das Águas", dataSaida: SAIDA, dataRetorno: SAIDA, localSaida: "Rodoviária", valorColo: 50,
      veiculos: { v1: { tipo: "onibus46", valorTransporte: 9000, valorIngressos: 1000, ordem: 0 } },
      venda: { ativa: true, maxParcelas: 6, primeiraParcela: somarDias(hojeBR(), 10) },
      opcionais: { o1: { titulo: "Passeio de barco", valor: 45, ordem: 0 }, o2: { titulo: "Almoço", valor: 30, ordem: 1 } }
    } } },
    clientes: { cli1: { nome: "Pessoa A Silva", cpf: pessoa(0).cpf, email: "p0@ex.com" }, cli2: { nome: "Outra", cpf: pessoa(5).cpf } }
  });
  usarFalsos({ db, auth: { verifyIdToken: async (t) => (t === "tok-cli" ? { uid: "cli1" } : t === "tok-cli2" ? { uid: "cli2" } : t === "tok-dono" ? { uid: OWN, name: "Igor" } : Promise.reject(new Error("x"))) } });
  pagamentos = {}; parcelamentos = {}; chamadas = []; seq = 0; falharDelete = false; falharPutEm = null;
  usarFetch(async (url, op) => {
    const corpo = op.body ? JSON.parse(op.body) : null;
    const caminho = url.replace(/^https:\/\/[^/]+\/v3/, "");
    chamadas.push({ metodo: op.method, caminho, corpo });
    const ok = (o) => ({ ok: true, status: 200, text: async () => JSON.stringify(o) });
    const nao = (s) => ({ ok: false, status: s, text: async () => JSON.stringify({ errors: [{ description: "erro" }] }) });
    if (caminho.startsWith("/customers")) return ok(caminho.includes("?") ? { data: [] } : caminho.endsWith("/notifications") ? { data: [] } : { id: "cus_1" });
    if (caminho === "/payments" && op.method === "POST") {
      const n = corpo.installmentCount || 1, ins = n > 1 ? `ins_${++seq}` : null;
      const total = Math.round((corpo.totalValue ?? corpo.value) * 100);
      const ids = [];
      for (let i = 0; i < n; i++) {
        const id = `pay_${++seq}`;
        const v = i === n - 1 ? total - Math.floor(total / n) * (n - 1) : Math.floor(total / n);
        pagamentos[id] = { id, installment: ins, installmentNumber: ins ? i + 1 : undefined, value: v / 100, dueDate: corpo.dueDate, status: "PENDING",
          billingType: corpo.billingType, invoiceUrl: `https://asaas/i/${id}`, bankSlipUrl: corpo.billingType === "BOLETO" ? `https://asaas/b/${id}` : null, externalReference: corpo.externalReference, description: corpo.description };
        ids.push(id);
      }
      if (ins) parcelamentos[ins] = ids;
      return ok({ ...pagamentos[ids[0]], installment: ins || undefined });
    }
    let m;
    if ((m = caminho.match(/^\/installments\/(\w+)\/payments/))) return ok({ data: (parcelamentos[m[1]] || []).map((id) => pagamentos[id]).filter((p) => !p.deleted) });
    if ((m = caminho.match(/^\/installments\/(\w+)$/)) && op.method === "DELETE") {
      if (falharDelete) return nao(500);
      (parcelamentos[m[1]] || []).forEach((id) => { pagamentos[id].deleted = true; });
      return ok({ deleted: true });
    }
    if ((m = caminho.match(/^\/payments\/(\w+)\/identificationField$/))) return ok({ identificationField: `23790.${m[1]}` });
    if ((m = caminho.match(/^\/payments\/(\w+)\/restore$/))) { delete pagamentos[m[1]].deleted; return ok(pagamentos[m[1]]); }
    if ((m = caminho.match(/^\/payments\/(\w+)\/pixQrCode$/))) return ok({ payload: `00020126pix-${m[1]}`, encodedImage: "iVBORw0KGgo=", expirationDate: "2099-01-01 23:59:59" });
    if ((m = caminho.match(/^\/payments\/(\w+)$/))) {
      const p = pagamentos[m[1]];
      if (!p) return nao(404);
      if (op.method === "GET") return ok(p);
      if (op.method === "DELETE") { if (falharDelete) return nao(500); p.deleted = true; return ok({ deleted: true }); }
      if (op.method === "PUT") { if (falharPutEm === m[1]) return nao(500); Object.assign(p, corpo, { status: p.status === "OVERDUE" ? "PENDING" : p.status }); return ok(p); }
    }
    return ok({});
  });
});

const chamar = async (fn, req) => { const res = resposta(); await fn({ headers: {}, query: {}, ...req }, res); return res; };
const cli = (token = "tok-cli") => ({ authorization: `Bearer ${token}` });
const comprar = (pessoas, extra = {}) => chamar(pedido, { method: "POST", headers: cli(), body: { e: EX, pessoas, aceite: true, forma: "BOLETO", parcelas: 3, ...extra } });
const acao = (body, token) => chamar(minhas, { method: "POST", headers: cli(token), body });
const detalhe = (pid, token) => chamar(minhas, { method: "GET", headers: cli(token), query: { pedido: pid } });
const ped = (pid) => db.dump().pedidos[OWN][EX][pid];
const pagar = (id) => {
  pagamentos[id].status = "RECEIVED"; pagamentos[id].paymentDate = hojeBR();
  return chamar(webhook, { method: "POST", headers: { "asaas-access-token": process.env.ASAAS_WEBHOOK_TOKEN },
    body: { id: `evt_${id}`, event: "PAYMENT_RECEIVED", payment: { ...pagamentos[id] } } });
};
const valorCheio = Math.round(10000 / 32 * 100);

async function compraDeDois(extra = {}) {
  const r = await comprar([pessoa(0, { assento: { vk: "v1", n: 3 }, opcionais: ["o1"] }), pessoa(1, { assento: { vk: "v1", n: 4 } })], extra);
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  return r.body.pedidoId;
}

test("detalhes trazem as ações permitidas e os opcionais de cada viajante", async () => {
  const pid = await compraDeDois();
  const r = await detalhe(pid);
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.acoes, { excluir: "cancelar", editar: true, soAcrescentar: false, motivoEditar: "", poltronas: true, passagem: false });
  assert.deepEqual(r.body.viajantes.map((v) => v.opcionais.map((o) => o.id)), [["o1"], []]);
  assert.deepEqual(r.body.opcionaisExcursao.map((o) => o.id), ["o1", "o2"]);
  assert.ok(r.body.viajantes.every((v) => v.vid));
});

test("excluir compra sem pagamento: cancela no Asaas, libera poltronas e some da lista", async () => {
  const pid = await compraDeDois();
  const outra = await acao({ acao: "excluir", pedido: pid }, "tok-cli2");
  assert.equal(outra.statusCode, 404);
  const r = await acao({ acao: "excluir", pedido: pid });
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  assert.equal(ped(pid).status, "cancelado");
  assert.match(ped(pid).motivo, /cliente/);
  assert.ok(Object.values(pagamentos).every((p) => p.deleted));
  const dump = db.dump();
  assert.equal(Object.values(dump.poltronas?.[OWN]?.[EX]?.v1 || {}).filter(Boolean).length, 0);
  assert.equal(dump.viajantes?.[OWN]?.[EX], undefined);
  const lista = await chamar(minhas, { method: "GET", headers: cli() });
  assert.equal(lista.body.viagens.length, 0);
  assert.equal((await detalhe(pid)).statusCode, 404);
  // a agência foi avisada
  assert.ok(Object.values(dump.notificacoes[OWN]).some((n) => /excluída pelo cliente/i.test(n.titulo)));
});

test("excluir: compra com pagamento não sai; pagamento que entrou agora também bloqueia", async () => {
  const pid = await compraDeDois();
  const [p1] = parcelamentos[ped(pid).asaas.installment];
  pagamentos[p1].status = "RECEIVED";              // pagou, mas o aviso do Asaas ainda não chegou
  let r = await acao({ acao: "excluir", pedido: pid });
  assert.equal(r.statusCode, 409); assert.match(r.body.erro, /acabou de ser confirmado/);
  await pagar(p1);
  r = await acao({ acao: "excluir", pedido: pid });
  assert.equal(r.statusCode, 409); assert.match(r.body.erro, /Fale com a agência/);
  assert.equal(ped(pid).status, "parcial");
});

test("2ª via: boleto em dia devolve linha digitável, PDF e Pix; vencido ganha vencimento novo", async () => {
  const pid = await compraDeDois();
  const [p1, p2] = parcelamentos[ped(pid).asaas.installment];
  let r = await acao({ acao: "segundaVia", pedido: pid, parcela: p1 });
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  assert.equal(r.body.linha, `23790.${p1}`);
  assert.equal(r.body.boleto, `https://asaas/b/${p1}`);
  assert.equal(r.body.pix.payload, `00020126pix-${p1}`);
  assert.equal(r.body.novoVencimento, false);
  pagamentos[p2].dueDate = somarDias(hojeBR(), -3); pagamentos[p2].status = "OVERDUE";
  r = await acao({ acao: "segundaVia", pedido: pid, parcela: p2 });
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  assert.equal(r.body.novoVencimento, true);
  assert.equal(r.body.vencimento, somarDias(hojeBR(), 1));
  assert.equal(pagamentos[p2].value * 100, r.body.valorCent);   // o valor não muda
  // parcela de outra compra / paga
  assert.equal((await acao({ acao: "segundaVia", pedido: pid, parcela: "pay_999" })).statusCode, 404);
  await pagar(p1);
  assert.equal((await acao({ acao: "segundaVia", pedido: pid, parcela: p1 })).statusCode, 409);
});

test("2ª via: Pix em aberto mostra o QR Code; Pix vencido não renova (as poltronas são liberadas)", async () => {
  const pid = await compraDeDois({ forma: "PIX", parcelas: 1 });
  const id = ped(pid).asaas.payment;
  let r = await acao({ acao: "segundaVia", pedido: pid, parcela: id });
  assert.equal(r.statusCode, 200);
  assert.equal(r.body.linha, ""); assert.ok(r.body.pix.imagem);
  pagamentos[id].dueDate = somarDias(hojeBR(), -1); pagamentos[id].status = "OVERDUE";
  r = await acao({ acao: "segundaVia", pedido: pid, parcela: id });
  assert.equal(r.statusCode, 409); assert.match(r.body.erro, /nova compra/);
});

test("opcionais sem pagamento: acrescenta e tira, refaz a cobrança com o total novo e atualiza os viajantes", async () => {
  const pid = await compraDeDois();
  const antes = ped(pid);
  const [vA, vB] = Object.keys(antes.viajantes);
  const antigo = antes.asaas.installment;
  assert.equal(antes.totalCent, 2 * valorCheio + 4500);
  const r = await acao({ acao: "opcionais", pedido: pid, viajantes: { [vA]: [], [vB]: ["o1", "o2", "inventado"] } });
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  assert.equal(r.body.refeita, true);
  assert.equal(r.body.deltaCent, 7500 - 4500);
  const p = ped(pid);
  assert.equal(p.totalCent, 2 * valorCheio + 7500);
  assert.notEqual(p.asaas.installment, antigo);
  assert.ok(parcelamentos[antigo].every((id) => pagamentos[id].deleted), "cobrança antiga apagada");
  const novas = parcelamentos[p.asaas.installment].map((id) => pagamentos[id]);
  assert.equal(novas.length, 3);
  assert.equal(Math.round(novas.reduce((s, x) => s + x.value * 100, 0)), p.totalCent);
  assert.equal(p.viajantes[vA].valorCent, valorCheio); assert.equal(p.viajantes[vA].opcionais, undefined);
  assert.equal(p.viajantes[vB].valorCent, valorCheio + 7500);
  const vj = db.dump().viajantes[OWN][EX];
  assert.deepEqual(Object.keys(vj[vB].opcionais), ["o1", "o2"]);
  assert.equal(vj[vB].valor, (valorCheio + 7500) / 100);
  assert.match(vj[vB].obs, /opcionais \+ R\$/);
  assert.doesNotMatch(vj[vA].obs, /opcionais/);
  assert.deepEqual(Object.values(Object.values(p.dados).find((x) => x.vid === vB).opcionais), ["o1", "o2"]);
  assert.equal(p.editando, undefined, "trava liberada");
  // sem mudança: avisa
  const igual = await acao({ acao: "opcionais", pedido: pid, viajantes: { [vB]: ["o2", "o1"] } });
  assert.equal(igual.statusCode, 400);
});

test("opcionais: se o Asaas não deixar apagar a cobrança antiga, nada muda", async () => {
  const pid = await compraDeDois();
  const antes = ped(pid);
  const [, vB] = Object.keys(antes.viajantes);
  falharDelete = true;
  const r = await acao({ acao: "opcionais", pedido: pid, viajantes: { [vB]: ["o2"] } });
  assert.equal(r.statusCode, 502, JSON.stringify(r.body));
  const p = ped(pid);
  assert.equal(p.totalCent, antes.totalCent);
  assert.equal(p.asaas.installment, antes.asaas.installment);
  assert.equal(p.edicoes, undefined);
  assert.equal(db.dump().viajantes[OWN][EX][vB].opcionais, undefined);
});

test("opcionais com pagamento: só acrescenta, a diferença vira cobrança extra que aparece nas parcelas e é registrada ao pagar", async () => {
  const pid = await compraDeDois({ forma: "PIX", parcelas: 1 });
  await pagar(ped(pid).asaas.payment);
  assert.equal(ped(pid).status, "pago");
  const [vA, vB] = Object.keys(ped(pid).viajantes);
  let r = await acao({ acao: "opcionais", pedido: pid, viajantes: { [vA]: [] } });
  assert.equal(r.statusCode, 409); assert.match(r.body.erro, /só dá para acrescentar/);
  const total = ped(pid).totalCent;
  r = await acao({ acao: "opcionais", pedido: pid, viajantes: { [vB]: ["o2"] } });
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  assert.equal(r.body.refeita, false);
  assert.equal(r.body.cobranca.valorCent, 3000);
  const p = ped(pid);
  assert.equal(p.totalCent, total + 3000);
  assert.equal(p.status, "parcial");
  const [extra] = Object.keys(p.asaas.extras);
  assert.equal(pagamentos[extra].billingType, "UNDEFINED");
  assert.equal(pagamentos[extra].value, 30);
  const d = await detalhe(pid);
  assert.equal(d.body.parcelasLista.length, 2);
  assert.equal(d.body.parcelasLista[1].extra, true);
  assert.equal(d.body.abertoCent, 3000);
  assert.equal(d.body.acoes.soAcrescentar, true);
  assert.equal(d.body.acoes.excluir, null);
  await pagar(extra);
  assert.equal(ped(pid).status, "pago");
  assert.equal(ped(pid).pagamentos[extra].extra, true);
});

test("opcionais: excursão que já saiu não deixa alterar", async () => {
  const pid = await compraDeDois();
  await db.ref(`pedidos/${OWN}/${EX}/${pid}/excursao/dataSaida`).set(hojeBR());
  const [, vB] = Object.keys(ped(pid).viajantes);
  const r = await acao({ acao: "opcionais", pedido: pid, viajantes: { [vB]: ["o2"] } });
  assert.equal(r.statusCode, 409); assert.match(r.body.erro, /já saiu/);
});

/* ---------- agência (Financeiro do sistema) ---------- */
const agOpc = (pid, viajantes, token = "tok-dono") => chamar(agencia, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: { pedido: pid, acao: "opcionais", viajantes } });

test("agência: só dono/colaborador/admin altera opcionais da compra", async () => {
  const pid = await compraDeDois();
  const [vA] = Object.keys(ped(pid).viajantes);
  const r = await agOpc(pid, { [vA]: [] }, "tok-cli");
  assert.equal(r.statusCode, 403);
});

test("agência: sem pagamento, tira opcional e a cobrança é refeita", async () => {
  const pid = await compraDeDois();
  const [vA] = Object.keys(ped(pid).viajantes);
  const r = await agOpc(pid, { [vA]: [] });
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  assert.equal(r.body.refeita, true);
  assert.equal(ped(pid).totalCent, 2 * valorCheio);
  assert.equal(Object.values(ped(pid).edicoes)[0].por, "agencia");
  assert.ok(Object.values(db.dump().notificacoes[OWN]).some((n) => /alterados no sistema/.test(n.titulo)));
});

test("agência: com parcela paga, tirar opcional desconta da última parcela em aberto", async () => {
  const pid = await compraDeDois();
  const [p1, p2, p3] = parcelamentos[ped(pid).asaas.installment];
  await pagar(p1);
  const v3 = Math.round(pagamentos[p3].value * 100);
  const [vA] = Object.keys(ped(pid).viajantes);
  const r = await agOpc(pid, { [vA]: [] });
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  assert.equal(r.body.refeita, false);
  assert.equal(r.body.aDevolverCent, 0);
  assert.equal(Math.round(pagamentos[p3].value * 100), v3 - 4500);
  assert.ok(!pagamentos[p2].deleted && !pagamentos[p3].deleted);
  assert.equal(ped(pid).totalCent, 2 * valorCheio);
  assert.equal(ped(pid).status, "parcial");
  // a soma das parcelas continua batendo com o total
  const soma = parcelamentos[ped(pid).asaas.installment].map((id) => pagamentos[id]).filter((x) => !x.deleted).reduce((s, x) => s + Math.round(x.value * 100), 0);
  assert.equal(soma, ped(pid).totalCent);
});

test("agência: compra quitada, tirar opcional fica a devolver; acrescentar cria cobrança extra", async () => {
  const pid = await compraDeDois({ forma: "PIX", parcelas: 1 });
  await pagar(ped(pid).asaas.payment);
  const [vA, vB] = Object.keys(ped(pid).viajantes);
  let r = await agOpc(pid, { [vA]: [] });
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  assert.equal(r.body.aDevolverCent, 4500);
  assert.equal(ped(pid).aDevolverCent, 4500);
  assert.equal(ped(pid).status, "pago");
  r = await agOpc(pid, { [vB]: ["o1", "o2"] });
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  assert.equal(r.body.cobranca.valorCent, 7500);
  assert.equal(ped(pid).status, "parcial");
  // tirar um deles de novo: desconta da cobrança extra ainda em aberto
  r = await agOpc(pid, { [vB]: ["o1"] });
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  const [extra] = Object.keys(ped(pid).asaas.extras);
  assert.equal(pagamentos[extra].value, 45);
  assert.equal(ped(pid).asaas.extras[extra].valorCent, 4500);
});

test("agência: se o Asaas falhar no meio do desconto, desfaz o que já tinha mudado", async () => {
  const pid = await compraDeDois();
  const [p1, p2, p3] = parcelamentos[ped(pid).asaas.installment];
  await pagar(p1);
  const [, vB] = Object.keys(ped(pid).viajantes);
  // opcional caro (R$ 400) guardado no viajante: tirar apaga a p3 inteira e precisa diminuir a p2
  await db.ref(`viajantes/${OWN}/${EX}/${vB}/opcionais`).set({ o9: { titulo: "Pacote caro", valor: 400 } });
  const antes = { v2: pagamentos[p2].value, v3: pagamentos[p3].value, total: ped(pid).totalCent };
  falharPutEm = p2;
  const r = await agOpc(pid, { [vB]: [] });
  assert.equal(r.statusCode, 502, JSON.stringify(r.body));
  assert.equal(pagamentos[p3].deleted, undefined, "p3 restaurada");
  assert.equal(pagamentos[p3].value, antes.v3);
  assert.equal(pagamentos[p2].value, antes.v2);
  assert.equal(ped(pid).totalCent, antes.total);
  assert.equal(ped(pid).editando, undefined);
  assert.ok(chamadas.some((c) => c.caminho === `/payments/${p3}/restore`));
});
