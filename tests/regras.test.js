import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../sistema/js/venda-regras.js";

test("parcelas do boleto terminam antes da saída e respeitam o máximo", () => {
  const o = R.opcoesPagamento({ maxParcelas: 6, primeiraParcela: "2026-11-10" }, "2027-03-20", 100000, "2026-10-30");
  assert.equal(o.PIX, 1);
  assert.equal(o.CREDIT_CARD, 6);
  assert.equal(o.primeiroVencimento, "2026-11-10");
  assert.equal(o.BOLETO, 5); // 10/11, 10/12, 10/01, 10/02, 10/03 < 20/03
});
test("primeira parcela já passou: vence em hoje + 3", () => {
  const o = R.opcoesPagamento({ maxParcelas: 3, primeiraParcela: "2026-10-01" }, "2027-05-01", 90000, "2026-10-30");
  assert.equal(o.primeiroVencimento, "2026-11-02");
  assert.equal(o.BOLETO, 3);
});
test("saída antes do 1º vencimento: sem boleto", () => {
  const o = R.opcoesPagamento({ maxParcelas: 6, primeiraParcela: "2026-12-10" }, "2026-12-05", 90000, "2026-10-30");
  assert.equal(o.BOLETO, 0);
});
test("parcela mínima de R$ 5", () => {
  const o = R.opcoesPagamento({ maxParcelas: 6 }, "2027-12-01", 1200, "2026-10-30");
  assert.equal(o.CREDIT_CARD, 2);
});
test("cupom vale só para as N primeiras pessoas da compra; colo não usa cupom", () => {
  const cupom = R.avaliarCupom({ valor: 150, porCompra: 5 }, 0, "2026-10-30");
  const pessoas = [{}, {}, { colo: true }, {}, {}, {}, {}, {}];
  const c = R.calcularItens(pessoas, { valorCent: 20000, valorColoCent: 3000, cupom });
  assert.deepEqual(c.itens.map((i) => i.valorCent), [15000, 15000, 3000, 15000, 15000, 15000, 20000, 20000]);
  assert.equal(c.comCupom, 5);
  assert.equal(c.totalCent, 15000 * 5 + 3000 + 40000);
  assert.equal(c.descontoCent, 5 * 5000);
});
test("cupom com limite total usa só as vagas que restam", () => {
  const cupom = R.avaliarCupom({ valor: 150, porCompra: 5, limite: 10 }, 8, "2026-10-30");
  assert.equal(cupom.restam, 2);
  const c = R.calcularItens([{}, {}, {}], { valorCent: 20000, cupom });
  assert.equal(c.comCupom, 2);
  assert.equal(R.avaliarCupom({ valor: 150, porCompra: 5, limite: 10 }, 10).ok, false);
  assert.equal(R.avaliarCupom({ valor: 150, validade: "2026-10-01" }, 0, "2026-10-30").ok, false);
});
test("valor por pessoa segue o rateio do sistema", () => {
  const ex = { veiculos: { a: { tipo: "onibus46", valorTransporte: 9000, valorIngressos: 1000, ordem: 0 } } };
  assert.equal(R.precoPessoaCent(ex), Math.round(10000 / 32 * 100));
});
test("validação de pessoa", () => {
  const p = { nome: "Ana Souza", cpf: "52998224725", rg: "MG1", nascimento: "2000-01-01", email: "a@b.com", whatsapp: "32999999999",
    endereco: { cep: "36680000", rua: "R", numero: "1", bairro: "B", cidade: "C", uf: "MG" } };
  assert.equal(R.erroPessoa(p, "2027-01-01", true), "");
  assert.match(R.erroPessoa({ ...p, cpf: "11111111111" }, "2027-01-01", true), /CPF/);
  assert.match(R.erroPessoa({ ...p, nascimento: "2015-01-01" }, "2027-01-01", true), /maior de idade/);
  assert.equal(R.erroPessoa({ ...p, cpf: "", rg: "", colo: true, nascimento: "2024-01-01" }, "2027-01-01"), "");
  assert.match(R.erroPessoa({ ...p, colo: true }, "2027-01-01"), /colo/);
});
test("somar meses no fim do mês", () => {
  assert.equal(R.somarMeses("2027-01-31", 1), "2027-02-28");
  assert.equal(R.dividir(1000, 3).join(), "333,333,334");
});

test("rotas internas dizem qual variável falta na Vercel; páginas públicas não", async () => {
  const { tratarErro } = await import("../api/_lib/http.js");
  const { ErroConfig } = await import("../api/_lib/firebase.js");
  const res = () => ({ h: {}, setHeader() {}, status(c) { this.c = c; return this; }, json(o) { this.b = o; } });
  const a = res(), b = res();
  tratarErro(a, new ErroConfig("GITHUB_TOKEN não configurada na Vercel."), { interno: true });
  tratarErro(b, new ErroConfig("GITHUB_TOKEN não configurada na Vercel."));
  assert.match(a.b.erro, /GITHUB_TOKEN/);
  assert.doesNotMatch(b.b.erro, /GITHUB_TOKEN/);
});

test("Double Decker 60: dois pisos com todas as poltronas de 1 a 60, sem repetir", async () => {
  const R = await import("../sistema/js/venda-regras.js");
  assert.equal(R.VEICULOS.dd60.cap, 60);
  assert.equal(R.VEICULOS.dd60.div, 40);
  assert.equal(R.VEICULOS.onibus64.cap, 64); // as excursões antigas continuam com o de 64
  const planta = R.plantaVeiculo("dd60");
  assert.deepEqual(planta.map((p) => p.titulo), ["Piso superior", "Piso inferior"]);
  const nums = R.numerosDaPlanta(planta);
  assert.equal(nums.length, 60);
  assert.deepEqual([...nums].sort((a, b) => a - b), Array.from({ length: 60 }, (_, i) => i + 1));
  assert.deepEqual(planta[0].linhas[0], { esq: [1, 2], dir: [4, 3] });
  assert.deepEqual(planta[1].linhas.at(-1), { esq: [58, 59], dir: [60], largo: true });
  assert.equal(R.plantaVeiculo("onibus46").length, 1);
});

test("leito do Double Decker (49 a 60) custa + R$ 20, também com cupom e criança", async () => {
  const R = await import("../sistema/js/venda-regras.js");
  assert.equal(R.extraPoltronaCent("dd60", 48), 0);
  assert.equal(R.extraPoltronaCent("dd60", 49), 2000);
  assert.equal(R.extraPoltronaCent("dd60", 60), 2000);
  assert.equal(R.extraPoltronaCent("onibus46", 50), 0);
  const c = R.calcularItens([{ extraCent: 2000 }, { extraCent: 0 }, { infantil: true, extraCent: 2000 }, { colo: true, extraCent: 2000 }],
    { valorCent: 10000, valorInfantilCent: 6000, valorColoCent: 1000, cupom: { ok: true, valorCent: 8000, porCompra: 1, restam: 5 } });
  assert.deepEqual(c.itens.map((i) => i.valorCent), [10000, 10000, 8000, 1000]); // cupom 80 + leito 20 / cheio / infantil 60 + 20 / colo
  assert.equal(c.totalCent, 29000);
  assert.equal(c.descontoCent, 2000);
});

test("selo automático: últimas vagas faltando 40% ou menos, esgotado quando lota", async () => {
  const R = await import("../sistema/js/venda-regras.js");
  assert.equal(R.seloVagas(46, 27), "");          // faltam 19 (> 18)
  assert.equal(R.seloVagas(46, 28), "ultimas");   // faltam 18 = 40% de 46 arredondado para baixo
  assert.equal(R.seloVagas(46, 30), "ultimas");   // caso do Frei Gilson: 30 marcadas
  assert.equal(R.seloVagas(46, 46), "esgotado");
  assert.equal(R.seloVagas(15, 8), "");           // faltam 7
  assert.equal(R.seloVagas(15, 9), "ultimas");    // faltam 6
  assert.equal(R.seloVagas(0, 0), "");
  assert.equal(R.seloDosVeiculos([{ cap: 46, ocupadas: Array(30) }, { cap: 15, ocupadas: Array(8) }]), "ultimas"); // faltam 23 de 61 (máx. 24)
});

test("valor final à mão substitui o gerado pelo sistema (e criança em branco = mesmo valor)", async () => {
  const R = await import("../sistema/js/venda-regras.js");
  const ex = { veiculos: { v1: { tipo: "onibus46", valorTransporte: 3200, ordem: 0 } }, ingresso: { valor: 50, valorInfantil: 25 }, valorColo: 10 };
  const auto = R.precoPessoaCent(ex);
  assert.equal(auto, 17188); // (3200 + 50×46) ÷ 32 = 171,875
  assert.equal(R.precoPessoaCent({ ...ex, valorFinal: 199.9 }), 19990);
  assert.equal(R.precoInfantilCent({ ...ex, valorFinal: 199.9 }), 19990);
  assert.equal(R.precoInfantilCent({ ...ex, valorFinal: 199.9, valorFinalInfantil: 120 }), 12000);
  assert.equal(R.precoDeCent({ ...ex, valorFinal: 199.9 }, { colo: true }), 1000);       // colo continua o valor de colo
  assert.equal(R.precoPessoaCent({ ...ex, valorFinal: null }), auto);                    // sem valor à mão volta ao sistema
  const c = R.custosVeiculo({ ...ex, valorFinal: 199.9 }, ex.veiculos.v1);
  assert.equal(c.manual, true); assert.equal(Math.round(c.calculado * 100), auto);
});

test("notificações do Asaas: WhatsApp ligado, cobrança criada garantida e lembrete 5 dias antes do vencimento", async () => {
  const { ajustesNotificacoes } = await import("../api/_lib/asaas.js");
  // configuração padrão de um cliente novo no Asaas (WhatsApp desligado em tudo)
  const padrao = [
    { id: "n1", event: "PAYMENT_CREATED", scheduleOffset: 0, enabled: true, whatsappEnabledForCustomer: false },
    { id: "n2", event: "PAYMENT_DUEDATE_WARNING", scheduleOffset: 0, enabled: true, whatsappEnabledForCustomer: false },
    { id: "n3", event: "PAYMENT_DUEDATE_WARNING", scheduleOffset: 10, enabled: true, whatsappEnabledForCustomer: false },
    { id: "n4", event: "PAYMENT_OVERDUE", scheduleOffset: 0, enabled: true, whatsappEnabledForCustomer: false },
    { id: "n5", event: "PAYMENT_RECEIVED", scheduleOffset: 0, enabled: false, whatsappEnabledForCustomer: false }
  ];
  const { mudar, lembrete } = ajustesNotificacoes(padrao);
  assert.equal(lembrete, true);
  assert.deepEqual(mudar, [
    { id: "n1", whatsappEnabledForCustomer: true },
    { id: "n2", whatsappEnabledForCustomer: true },
    { id: "n3", scheduleOffset: 5, whatsappEnabledForCustomer: true },
    { id: "n4", whatsappEnabledForCustomer: true }
  ]); // n5 desligado no painel continua desligado
  // cobrança criada e lembrete desligados no painel: são religados com WhatsApp
  const r = ajustesNotificacoes([
    { id: "a", event: "PAYMENT_CREATED", enabled: false, whatsappEnabledForCustomer: false },
    { id: "b", event: "PAYMENT_DUEDATE_WARNING", scheduleOffset: 10, enabled: false, whatsappEnabledForCustomer: true }
  ]);
  assert.deepEqual(r.mudar, [{ id: "a", enabled: true, whatsappEnabledForCustomer: true }, { id: "b", scheduleOffset: 5, enabled: true }]);
  // já configurado: não muda nada
  assert.deepEqual(ajustesNotificacoes([{ id: "c", event: "PAYMENT_DUEDATE_WARNING", scheduleOffset: 5, enabled: true, whatsappEnabledForCustomer: true }]).mudar, []);
});

test("outras saídas: limpa a lista, ignora linha sem local e monta o texto", () => {
  const s = R.saidasDe({ saidas: [{ local: " Praça de Descoberto ", hora: "03:30" }, { local: "", hora: "04:00" }, { local: "Rio Novo" }] });
  assert.deepEqual(s, [{ local: "Praça de Descoberto", hora: "03:30" }, { local: "Rio Novo", hora: "" }]);
  assert.equal(R.textoSaida(s[0]), "Praça de Descoberto, às 03:30");
  assert.equal(R.textoSaida(s[1]), "Rio Novo");
  assert.deepEqual(R.saidasDe({}), []);
  assert.equal(R.saidasDe({ saidas: Array.from({ length: 15 }, (_, i) => ({ local: `L${i}` })) }).length, R.MAX_SAIDAS);
});

test("CEP 36690-000 vai para o veículo 2, com ou sem embarque cadastrado; outros CEPs não têm veículo definido", () => {
  const dois = [{ id: "v1" }, { id: "v2" }];
  assert.equal(R.veiculoDoCep(dois, "36690-000")?.id, "v2");
  assert.equal(R.veiculoDoCep(dois, "36680-000"), undefined);
  assert.equal(R.veiculoDoCep(dois, ""), undefined);
  assert.equal(R.veiculoDoCep([{ id: "v1" }], "36690-000"), undefined); // só um veículo: fica nele
  const tres = [{ id: "v1" }, { id: "v2" }, { id: "v3", embarque: { cidade: "Descoberto", ceps: ["36690000"] } }];
  assert.equal(R.veiculoDoCep(tres, "36690000")?.id, "v3"); // embarque cadastrado tem prioridade
});

test("veiculoLiberado: quem tem veículo pelo CEP só vai nele; outro CEP segue o embarque", () => {
  const dois = [{ id: "v1" }, { id: "v2" }];
  assert.equal(R.veiculoLiberado(dois, dois[0], "36690-000"), false);
  assert.equal(R.veiculoLiberado(dois, dois[1], "36690-000"), true);
  assert.equal(R.veiculoLiberado(dois, dois[0], "36680-000"), true);
  assert.equal(R.veiculoLiberado(dois, dois[1], "36680-000"), true);
  const emb = [{ id: "v1" }, { id: "v2", embarque: { cidade: "Descoberto", ceps: ["36690000"] } }];
  assert.equal(R.veiculoLiberado(emb, emb[1], "36680-000"), false);
  assert.equal(R.veiculoLiberado(emb, emb[0], "36690-000"), false);
});

test("cupom: valor por pessoa por tipo de desconto, sem aceitar desconto inválido", () => {
  assert.equal(R.valorComCupom(300, "reais", 50), 250);
  assert.equal(R.valorComCupom(312.5, "pct", 10), 281.25);
  assert.equal(R.valorComCupom(300, "final", 199.9), 199.9);
  assert.equal(R.valorComCupom(300, "reais", 300), 0);
  assert.equal(R.valorComCupom(300, "pct", 100), 0);
  assert.equal(R.valorComCupom(300, "final", 300), 0);
  assert.equal(R.valorComCupom(0, "final", 50), 50);
  assert.equal(R.valorComCupom(300, "final", 0), 0);
});

test("agruparViajantes: cada dependente fica logo abaixo do titular", () => {
  const nomes = (l) => l.map(([id]) => id);
  const lista = [
    ["agatha", { nome: "Ágatha Gouvea", pedido: "A", responsavel: "Vania Gouvea" }],
    ["ana", { nome: "Ana Cristina", pedido: "B", responsavel: "Edson Melo" }],
    ["ayla", { nome: "Ayla Helena", responsavel: "Priscila Assis" }],
    ["bruno", { nome: "Bruno Sozinho" }],
    ["edson", { nome: "Edson Melo", pedido: "B" }],
    ["eloa", { nome: "Eloá Gouvea", pedido: "A", responsavel: "Vania Gouvea" }],
    ["priscila", { nome: "Priscila Assis" }],
    ["vania", { nome: "Vania Gouvea", pedido: "A" }]
  ];
  assert.deepEqual(nomes(R.agruparViajantes(lista)), ["bruno", "edson", "ana", "priscila", "ayla", "vania", "agatha", "eloa"]);
  // homônimos de compras diferentes não se misturam, e dependente sem titular na lista não some
  const outra = [["x", { nome: "João", pedido: "C" }], ["y", { nome: "João", pedido: "D" }], ["z", { nome: "Zeca", responsavel: "Fulano" }]];
  assert.equal(R.agruparViajantes(outra).length, 3);
  assert.deepEqual(R.agruparViajantes([]), []);
});

test("dependentesPorTitular: só titular presente na lista ganha o botão", () => {
  const lista = [
    ["edson", { nome: "Edson Melo", pedido: "B" }],
    ["ana", { nome: "Ana Cristina", pedido: "B", responsavel: "Edson Melo" }],
    ["priscila", { nome: "Priscila Assis" }],
    ["ayla", { nome: "Ayla Helena", responsavel: "PRISCILA ASSIS" }],
    ["bruno", { nome: "Bruno Sozinho" }],
    ["zeca", { nome: "Zeca", responsavel: "Fulano" }]
  ];
  assert.deepEqual(R.dependentesPorTitular(lista), { edson: ["ana"], priscila: ["ayla"] });
});

test("guias por veículo: conta só os marcados como guia, sem repetir e sem o próprio viajante", async () => {
  const { guiasNoVeiculo, MAX_GUIAS_VEICULO } = await import("../sistema/js/venda-regras.js");
  assert.equal(MAX_GUIAS_VEICULO, 6);
  const viaj = { a: { guia: true }, b: { guia: true }, c: {}, d: { guia: false } };
  const mapa = { 1: "a", 2: "b", 3: "c", 4: "d", 5: null };
  assert.equal(guiasNoVeiculo(mapa, viaj), 2);
  assert.equal(guiasNoVeiculo(mapa, viaj, "a"), 1);
  assert.equal(guiasNoVeiculo({}, viaj), 0);
  assert.equal(guiasNoVeiculo(undefined, viaj), 0);
});
