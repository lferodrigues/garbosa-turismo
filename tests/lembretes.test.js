// Lembrete da viagem por e-mail 7 dias antes (agendamento diário da Vercel)
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { criarDb } from "./fake-db.js";
import { resposta } from "./util.js";
import { usarFalsos } from "../api/_lib/firebase.js";
import { usarFetchEmail } from "../api/_lib/email.js";
import minhas from "../api/minhas-viagens.js";
import { somarDias, hojeBR } from "../sistema/js/venda-regras.js";

const HOJE = hojeBR();
let db, lotes;

function excursao(dias, extra = {}) {
  return { destino: "Aldeia das Águas", dataSaida: somarDias(HOJE, dias), horaSaida: "05:00", dataRetorno: somarDias(HOJE, dias), horaRetorno: "19:00",
    localSaida: "Rodoviária de São João Nepomuceno", veiculos: { v1: { tipo: "onibus46", ordem: 0 },
      v2: { tipo: "van15", ordem: 1, embarque: { cidade: "Descoberto", ceps: "36690", local: "Praça da Matriz", hora: "04:30" } } }, ...extra };
}

beforeEach(() => {
  const nasc = (anos) => somarDias(HOJE, -anos * 366);
  db = criarDb({
    usuarios: { ag: { empresa: "Garbosa Turismo", whatsapp: "(32) 99999-0000", tipo: "agencia" } },
    inscricoes: { ex7: { owner: "ag", agencia: "Garbosa Turismo" } },
    excursoes: { ag: { ex7: excursao(7), ex3: excursao(3, { destino: "Hopi Hari" }), ex10: excursao(10, { destino: "Beto Carrero" }),
      exHoje: excursao(0, { destino: "Hoje" }), exSem: excursao(5, { destino: "Sem lembrete", lembreteViagem: false }) } },
    viajantes: { ag: {
      ex7: {
        a: { nome: "Edson Melo", email: "Edson@Ex.com", nascimento: nasc(40), docTipo: "RG" },
        b: { nome: "Ana Melo", email: "edson@ex.com", nascimento: nasc(10), docTipo: "CERTIDAO", responsavel: "Edson Melo" },
        c: { nome: "Bebê Melo", colo: true, docTipo: "CERTIDAO", nascimento: nasc(2), responsavel: "Edson Melo" },
        d: { nome: "Diego Lima", email: "diego@ex.com", idade: 30 },
        e: { nome: "Sem Poltrona", email: "sem@ex.com" },
        f: { nome: "Sem Email" },
        g: { nome: "Cancelado", email: "cancel@ex.com", statusVenda: "cancelado" }
      },
      ex3: { h: { nome: "Helena Prado", email: "helena@ex.com" } },
      ex10: { i: { nome: "Ivo", email: "ivo@ex.com" } },
      exHoje: { j: { nome: "Joana", email: "joana@ex.com" } },
      exSem: { k: { nome: "Kleber", email: "kleber@ex.com" } }
    } },
    poltronas: { ag: {
      ex7: { v1: { 1: "a", 2: "b", 9: "f", 10: "g" }, v2: { 3: "d" } },
      ex3: { v1: { 5: "h" } }, ex10: { v1: { 1: "i" } }, exHoje: { v1: { 1: "j" } }, exSem: { v1: { 1: "k" } }
    } }
  });
  usarFalsos({ db, auth: { verifyIdToken: async (t) => (t === "tok-admin" ? { uid: "adm", email: "contato@feliperodrigues.net" } : t === "tok-ag" ? { uid: "ag", email: "ag@x.com" } : Promise.reject(new Error("x"))) } });
  process.env.RESEND_API_KEY = "re_teste";
  process.env.CRON_SECRET = "segredo-do-cron";
  lotes = [];
  usarFetchEmail(async (url, op) => {
    const corpo = JSON.parse(op.body);
    lotes.push({ url, headers: op.headers, corpo });
    return { ok: true, status: 200, json: async () => ({ data: corpo.map((_, i) => ({ id: `em_${lotes.length}_${i}` })) }) };
  });
});

const rodar = async (headers = { authorization: "Bearer segredo-do-cron" }, query = {}) => {
  const res = resposta();
  await minhas({ method: "GET", headers, query: { cron: "lembretes", ...query } }, res);
  return res;
};
const emails = () => lotes.flatMap((l) => l.corpo);

test("envia um e-mail por endereço para quem tem poltrona, nas excursões que saem em até 7 dias", async () => {
  const r = await rodar();
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  assert.equal(lotes[0].url, "https://api.resend.com/emails/batch");
  assert.ok(emails().every((e) => e.reply_to === "atendimento.garbosaturismo@gmail.com"), "respostas vão para o atendimento");
  const para = emails().map((e) => e.to[0]).sort();
  assert.deepEqual(para, ["diego@ex.com", "edson@ex.com", "helena@ex.com"]);
  assert.equal(r.body.enviados, 3);
  assert.ok(Object.values(db.dump().notificacoes.ag).some((n) => n.titulo === "Lembrete da viagem enviado por e-mail"));
});

test("o e-mail traz a saída, a poltrona de cada um e os documentos (menor e declaração do cartório)", async () => {
  await rodar();
  const edson = emails().find((e) => e.to[0] === "edson@ex.com");
  assert.match(edson.subject, /^Faltam 7 dias: Aldeia das Águas · saída \d{2}\/\d{2}\/\d{4} às 05:00$/);
  for (const t of ["Rodoviária de São João Nepomuceno", "Edson Melo", "poltrona 1", "Ana Melo", "poltrona 2", "Bebê Melo", "no colo",
    "documento <b>original com foto</b>", "certidão de nascimento original", "firma reconhecida em cartório", "Ana, Bebê"]) {
    assert.ok(edson.html.includes(t), `faltou: ${t}`);
  }
  assert.match(edson.text, /declaração de autorização de viagem/);
  const diego = emails().find((e) => e.to[0] === "diego@ex.com");
  assert.match(diego.html, /Descoberto - Praça da Matriz, às 04:30/, "embarque próprio do veículo dele");
  assert.match(diego.html, /veículo 2/);
  assert.ok(!diego.html.includes("Nesta compra há menor"));
  const helena = emails().find((e) => e.to[0] === "helena@ex.com");
  assert.match(helena.subject, /^Faltam 3 dias: Hopi Hari/);
});

test("não repete: quem já recebeu fica marcado; quem comprou depois recebe no dia seguinte", async () => {
  await rodar();
  const n = emails().length;
  await db.ref("viajantes/ag/ex7/novo").set({ nome: "Nova Pessoa", email: "nova@ex.com" });
  await db.ref("poltronas/ag/ex7/v1/20").set("novo");
  const r = await rodar();
  assert.deepEqual(emails().slice(n).map((e) => e.to[0]), ["nova@ex.com"]);
  assert.equal(r.body.jaEnviados, 3);
  await rodar();
  assert.equal(emails().length, n + 1);
});

test("simular: o administrador vê a lista sem enviar nada", async () => {
  const r = await rodar({ authorization: "Bearer tok-admin" }, { simular: "1" });
  assert.equal(r.statusCode, 200, JSON.stringify(r.body));
  assert.equal(lotes.length, 0);
  const ex7 = r.body.excursoes.find((x) => x.exId === "ex7");
  assert.deepEqual(ex7.emails.find((x) => x.email === "edson@ex.com").pessoas, ["Edson Melo", "Ana Melo", "Bebê Melo"]);
  // simular num dia futuro: a excursão de 10 dias entra
  const fut = await rodar({ authorization: "Bearer tok-admin" }, { simular: "1", hoje: somarDias(HOJE, 3) });
  assert.ok(fut.body.excursoes.some((x) => x.exId === "ex10"));
});

test("só o agendamento (CRON_SECRET) ou o administrador disparam", async () => {
  assert.equal((await rodar({})).statusCode, 401);
  assert.equal((await rodar({ authorization: "Bearer errado" })).statusCode, 401);
  assert.equal((await rodar({ authorization: "Bearer tok-ag" })).statusCode, 401);
  assert.equal(lotes.length, 0);
  delete process.env.CRON_SECRET;
  assert.equal((await rodar({ authorization: "Bearer segredo-do-cron" })).statusCode, 401);
});

test("sem RESEND_API_KEY não envia nem marca", async () => {
  delete process.env.RESEND_API_KEY;
  const r = await rodar();
  assert.equal(r.body.ok, false);
  assert.equal(db.dump().lembretesViagem, undefined);
});
