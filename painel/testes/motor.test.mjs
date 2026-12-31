// Testes do motor, só com dados fictícios. Rodar na raiz: node --test painel/testes/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { apurar, apurarMes, apurarInvasao, apurarParque, apurarTrimestre, classificar, juntarInvasao, maximoPontos, medirLista, paraExibir, pontosInstalacao, pontosLista, totalizar, totalizarInvasao, truncar } from "../motor.js";

const ler = caminho => readFileSync(new URL(caminho, import.meta.url), "utf8");
const REGRAS = JSON.parse(ler("../regras.json"));
const com = mudancas => {
  const r = structuredClone(REGRAS);
  for (const [grupo, valores] of Object.entries(mudancas)) Object.assign(r[grupo], valores);
  return r;
};
const PENDENTE = com({ gatilhos: { cpi_formula: null } });
const DEFINIDA = com({ gatilhos: { cpi_formula: "sac" }, lista_foco: { exige_faixa_instalacao: true } });
const unidade = (id, o = {}) => ({
  id,
  instalacao: { parque_inicial: 1000, instalacoes: 0, retiradas: 0, liquida: o.liquida ?? 100, meta: "meta" in o ? o.meta : 100 },
  cpi: { base_instalada: 1000, venda_zero: o.vz ?? 50, perdidos: o.perdidos ?? 0 },
  volume_refri: { meta: 1000, realizado: o.volume ?? 1000 },
  lista_foco: o.lista ?? { status: "ok", percentual: 60 },
});
const status = (us, regras = DEFINIDA, n = 2) =>
  Object.fromEntries(classificar(us.map(u => apurar(u, regras)), n).map(u => [u.id, [u.posicao, u.status]]));

test("régua: os dois lados de cada limite", () => {
  const p = v => truncar(pontosInstalacao(v, REGRAS.instalacao));
  assert.deepEqual([-20, 0, 89.99, 90, 99.99, 100, 110, 119.99, 120, 300].map(p),
    [0, 0, 0, 90, 90, 100, 120, 138, 140, 140]);
});

test("régua: só o ponto percentual completo conta, e nos percentuais inteiros é igual ao simulador", () => {
  const simulador = v => (v < 90 ? 0 : v < 100 ? 90 : 100 + 2 * (Math.min(v, 120) - 100));
  for (let v = 8000; v <= 13000; v++) assert.equal(pontosInstalacao(v / 100, REGRAS.instalacao), simulador(Math.floor(v / 100)), `${v / 100}%`);
  for (let meta = 1; meta <= 160; meta++) for (let k = 100; k <= 120; k++) if (meta * k % 100 === 0)       // meta × k% inteiro: o erro do ponto flutuante não tira 2 pontos
    assert.equal(pontosInstalacao(meta * k / 100 * 100 / meta, REGRAS.instalacao), simulador(k), `${k}% de ${meta}`);
  assert.equal(pontosInstalacao(105.5, { ...REGRAS.instalacao, fracao: "continua" }), 111);
  assert.equal(pontosInstalacao(105.5, { ...REGRAS.instalacao, fracao: "inteira" }), 110);
});

test("nunca arredonda para mudar de faixa", () => {
  const u = apurar(unidade("A", { liquida: 99996, meta: 100000 }), REGRAS);
  assert.equal(u.pontos.instalacao, 90);
  assert.equal(truncar(u.instalacao.pct), 99.99);
  assert.equal(apurar(unidade("A", { volume: 899.9999 }), REGRAS).gatilhos.volume, false);
  assert.equal(apurar(unidade("A", { volume: 900 }), REGRAS).gatilhos.volume, true);
});

test("sem meta é sem dado, não zero", () => {
  const u = apurar(unidade("A", { meta: null, lista: { status: "pendente" } }), REGRAS);
  assert.equal(u.instalacao.pct, null);
  assert.equal(u.pontos.instalacao, null);
  assert.equal(u.pontos.total, null);
  assert.equal(apurar(unidade("A", { meta: 0 }), REGRAS).pontos.instalacao, null);
});

test("Lista Foco: limite, lista curta, pendência e mínimo de instalação", () => {
  const p = (lista, inst = 100, r = DEFINIDA) => pontosLista(lista, inst, r);
  assert.equal(p({ status: "ok", percentual: 49.99 }), 0);
  assert.equal(p({ status: "ok", percentual: 50 }), 50);
  assert.equal(p({ status: "pendente", percentual: null }), null);
  assert.equal(p({ status: "ok", percentual: 60 }, 80, REGRAS), 50);
  assert.equal(p({ status: "ok", percentual: 60 }, 80, com({ lista_foco: { exige_faixa_instalacao: null } })), null);
  assert.equal(p({ status: "ok", percentual: 60 }, 80), 0);
  assert.equal(p({ status: "ok", percentual: 60 }, 80, com({ lista_foco: { exige_faixa_instalacao: false } })), 50);
});

test("Lista Foco: bater a meta em quantidade é o mesmo que cumprir o percentual da regra", () => {
  for (let metaInst = 1; metaInst <= 60; metaInst++) for (let foco = 0; foco <= metaInst; foco++) {
    const l = medirLista({ status: "ok", ativacoes_foco: foco }, REGRAS.lista_foco, metaInst);
    assert.equal(l.pct >= 100, foco / metaInst >= 0.5, `${foco} de ${metaInst}`);
    assert.equal(l.pct >= 100, pontosLista(l, 100, REGRAS) > 0, `${foco} de ${metaInst}`);
  }
  assert.equal(medirLista({ status: "pendente", ativacoes_foco: null }, REGRAS.lista_foco, null).meta, null);
});

test("Lista Foco: metade da meta de instalação confere com a planilha oficial", () => {
  const meta = m => medirLista({ status: "ok", ativacoes_foco: 0 }, REGRAS.lista_foco, m).meta;
  // jan a set, coluna "50% da meta", na ordem AN, AP, G1, G2, G3, RV, SL, GU_PO, RI_UR, IT_MO, PA_DI
  assert.deepEqual([323, 420, 419, 382, 336, 188, 186, 265, 313, 289, 379].map(meta), [162, 210, 210, 191, 168, 94, 93, 133, 157, 145, 190]);
});

test("total da Lista Foco é a soma das linhas, e falta de dado não vira zero", () => {
  const u = (id, meta, ativacoes_foco) => unidade(id, { meta, lista: { status: "ok", ativacoes_foco } });
  const t = totalizar("T", [u("A", 15, 8), u("B", 15, 4)], DEFINIDA);
  assert.deepEqual([t.lista.meta, t.lista.realizado, t.lista.alcancou], [16, 12, false]);
  const p = totalizar("T", [u("A", 15, 8), unidade("B", { meta: 15, lista: { status: "pendente" } })], DEFINIDA);
  assert.deepEqual([p.lista.meta, p.lista.realizado, p.lista.alcancou, p.bateu], [16, null, null, true]);      // a meta é conhecida; o real, não; a régua sozinha já passa do mínimo
});

test("status dos gatilhos: um que falha basta; pendente só quando nada falhou", () => {
  const g = (o, r = DEFINIDA) => apurar(unidade("A", o), r).gatilhos.todos;
  assert.deepEqual([g({}), g({ volume: 899 }), g({ vz: 151 }), g({}, PENDENTE), g({ volume: 899 }, PENDENTE)], [true, false, false, null, false]);
});

test("só bate quem cumpre os três gatilhos: Volume Refri, CPI e pontuação mínima", () => {
  const lista = foco => ({ status: "ok", ativacoes_foco: foco });
  const b = (o, r = DEFINIDA) => apurar(unidade("A", { lista: lista(50), ...o }), r).bateu;
  assert.deepEqual([b({}), b({ liquida: 90 }), b({ liquida: 89 }), b({ lista: lista(49) }), b({ volume: 899 }), b({ vz: 151 })], [true, true, false, false, false, false]);
  // sem a Lista Foco, os 120 pontos podem vir da régua: 110% da meta
  assert.deepEqual([b({ lista: lista(49), liquida: 110 }), b({ lista: lista(49), liquida: 109.9 })], [true, false]);
  assert.deepEqual([b({}, PENDENTE), b({ lista: { status: "pendente" } }), b({ liquida: 110, lista: { status: "pendente" } }), b({ liquida: 89 }, PENDENTE)], [null, null, true, false]);
  const t = totalizar("T", [unidade("A", { lista: lista(60) }), unidade("B", { lista: lista(49) })], DEFINIDA);
  assert.deepEqual([t.bateu, totalizar("T", [unidade("B", { lista: lista(49) })], DEFINIDA).bateu], [true, false]);
});

test("ranking na tela: posições oficiais primeiro, sem perder ninguém", () => {
  const r = paraExibir(classificar([unidade("A", { liquida: 130, vz: 151 }), unidade("B", { liquida: 110 }), unidade("C")].map(u => apurar(u, DEFINIDA)), 2));
  assert.deepEqual(r.map(u => [u.id, u.posicao, u.linha]), [["B", 1, 1], ["C", 2, 2], ["A", null, 3]]);
});

const pesquisa = (...rs) => rs.map(([supervisao, ativas, pesquisadas, sem_invasao]) => ({ id: "r", gerencia: supervisao.split(".")[0], supervisao, ativas, pesquisadas, sem_invasao }));

test("invasão: pontos extras com os dois mínimos na soma dos meses, para SV e GC", () => {
  const gc = { ...unidade("GU_PO"), gerencias: ["GU", "PO"] }, sv = unidade("GU.1");
  const p = (u, rs) => apurar(u, REGRAS, null, rs).pontos.invasao;
  assert.deepEqual([p(gc, pesquisa(["GU.1", 100, 70, 63])), p(gc, pesquisa(["GU.1", 100, 69, 69])), p(gc, pesquisa(["GU.1", 100, 70, 62]))], [20, 0, 0]);
  const meses = pesquisa(["GU.1", 100, 50, 50], ["GU.1", 100, 90, 80], ["PO.1", 100, 0, 0], ["AN.1", 100, 0, 0]);
  assert.deepEqual([p(sv, meses), p(gc, meses)], [20, 0]);                    // SV: 140 de 200; GC: 140 de 300; AN não entra
  assert.deepEqual([p(sv, null), p(sv, undefined)], [null, null]);
});

test("invasão: conta para o mínimo e, sem pesquisa, só segura quem ainda pode chegar", () => {
  const u = (liquida, rs) => apurar(unidade("A.1", { liquida, lista: { status: "ok", percentual: 0 } }), REGRAS, null, rs);
  const boa = pesquisa(["A.1", 10, 10, 10]), ruim = pesquisa(["A.1", 10, 0, 0]);
  assert.deepEqual([u(100, boa), u(100, ruim), u(100, null), u(99, null), u(110, null), u(99, boa)].map(x => [x.pontos.total, x.bateu]),
    [[120, true], [100, false], [100, null], [90, false], [120, true], [110, false]]);
  assert.equal(u(100, undefined).bateu, false);                               // rota e total não recebem esses pontos
});

test("máximo do trimestre é 210", () => {
  assert.equal(apurar(unidade("A.1", { liquida: 500, lista: { status: "ok", percentual: 100 } }), DEFINIDA, null, pesquisa(["A.1", 10, 10, 10])).pontos.total, 210);
  assert.equal(maximoPontos(REGRAS), 210);
});

test("CPI: as duas fórmulas e a escolha da oficial", () => {
  const u = { ...unidade("A", { meta: 5 }), cpi: { base_instalada: 100, venda_zero: 10, perdidos: 5 } };
  const a = apurar(u, PENDENTE);
  assert.equal(a.cpi.sac, 85);
  assert.equal(truncar(a.cpi.apresentacao), 82.6);      // ativas 105: (105 + 5 - 10 - 5) / (105 + 5 + 5)
  assert.equal(a.gatilhos.cpi, null);
  assert.equal(apurar(u, com({ gatilhos: { cpi_formula: "sac" } })).gatilhos.cpi, true);
  assert.equal(apurar(u, com({ gatilhos: { cpi_formula: "apresentacao" } })).gatilhos.cpi, false);
  assert.throws(() => apurar(u, com({ gatilhos: { cpi_formula: "outra" } })));
});

test("sem a fórmula do CPI ninguém tem posição oficial, mas os pontos aparecem", () => {
  const r = classificar([unidade("A", { liquida: 120 }), unidade("B", { volume: 100 })].map(u => apurar(u, PENDENTE)), 6);
  assert.deepEqual(r.map(u => [u.id, u.pontos.total, u.posicao, u.status]), [["A", 190, null, "pendente"], ["B", 150, null, "nao"]]);
});

test("Lista Foco sem dados segura a posição oficial e marca os pontos como incompletos", () => {
  const u = apurar(unidade("A", { lista: { status: "pendente" } }), DEFINIDA);
  assert.equal(u.pontos.incompleto, true);
  assert.deepEqual(status([unidade("A", { lista: { status: "pendente" } })]), { A: [null, "pendente"] });
});

test("lista curta: 50 pontos automáticos, sem mínimo", () => {
  const u = (foco, maximo, o = {}, r = DEFINIDA) => apurar(unidade("A", { lista: { status: "ok", ativacoes_foco: foco, maximo_foco: maximo }, ...o }), r);
  const v = x => [x.lista.meta, x.lista.curta, x.pontos.lista, x.bateu];
  assert.deepEqual([v(u(0, 30)), v(u(0, 0))], [[50, true, 50, true], [50, true, 50, true]]);
  assert.deepEqual([v(u(49, 50)), v(u(50, 80))], [[50, false, 0, false], [50, false, 50, true]]);
  assert.deepEqual([v(u(0, 30, { liquida: 80 })), v(u(0, 30, { liquida: 80 }, REGRAS))].map(x => x[2]), [50, 50]);
});

const mes = (id, us) => ({ mes: id, incentivo: unidade("T"), gerencias_agrupadas: us.map(([i, meta, foco, liquida]) =>
  unidade(i, { meta, liquida, lista: foco == null ? { status: "pendente" } : { status: "ok", ativacoes_foco: foco } })) });
const TRI = { meses: ["202701", "202702", "202703"] };
const naLista = (meses, regras = DEFINIDA) => apurarMes(meses, TRI, regras).gerencias_agrupadas[0].lista;

test("Lista Foco no mês: o que faltou soma na meta seguinte e o que passou não abate", () => {
  const ms = [mes("202701", [["A", 47, 18]]), mes("202702", [["A", 47, 40]]), mes("202703", [["A", 47, 10]])];
  const v = (n, r) => { const l = naLista(ms.slice(0, n), r); return [l.meta, l.saldo, l.dif, l.alcancou]; };
  assert.deepEqual([v(1), v(2), v(3)], [[24, 0, -6, false], [29, 6, 11, true], [24, 0, -14, false]]);      // 24 + 23 + 24 = 71
  assert.deepEqual(v(3, com({ lista_foco: { excedente_abate: true } })).slice(0, 2), [13, -11]);
});

test("Lista Foco no mês: sem o mês anterior ou sem o real dele não há meta", () => {
  assert.equal(naLista([mes("202702", [["A", 47, 30]])]).meta, null);
  assert.equal(naLista([mes("202701", [["A", 47, null]]), mes("202702", [["A", 47, 30]])]).meta, null);
  assert.equal(naLista([mes("202701", [["A", 47, null]])]).meta, 24);
});

test("Lista Foco no mês: a soma das partes fecha com a meta do trimestre", () => {
  for (let m = 1; m <= 60; m++) {
    const ms = TRI.meses.map(id => mes(id, [["A", m, 60]]));      // sempre cumpre: não sobra saldo
    const soma = [1, 2, 3].reduce((t, n) => t + naLista(ms.slice(0, n)).meta, 0);
    assert.equal(soma, medirLista({}, REGRAS.lista_foco, m * 3).meta);
  }
});

test("exemplos: a visão mensal tem todas as unidades", () => {
  const tri = JSON.parse(ler("../../exemplos/v1/trimestres/2027T1.json"));
  const ms = tri.meses.filter(m => m <= tri.ate_mes).map(m => JSON.parse(ler(`../../exemplos/v1/meses/${m}.json`)));
  const u = apurarMes(ms, tri, REGRAS);
  assert.deepEqual([u.gerencias_agrupadas.length, u.supervisoes_mistas.length, u.rotas.length], [11, 28, 90]);
  assert.equal(u.total.instalacao.meta, ms.at(-1).incentivo.instalacao.meta);
});

test("só é premiado quem chega à pontuação mínima", () => {
  const semLista = { lista: { status: "ok", percentual: 49 } };
  assert.deepEqual(status([unidade("A", { liquida: 109, ...semLista }), unidade("B", { liquida: 90 }), unidade("C", { liquida: 89 })]),
    { A: [null, "nao"], B: [1, "premiado"], C: [null, "nao"] });
});

test("status: premiado, fora e não bateu", () => {
  assert.deepEqual(status([unidade("A", { liquida: 120 }), unidade("B", { liquida: 110 }), unidade("C"),
    unidade("D", { liquida: 130, vz: 151 }), unidade("E", { liquida: 50 })]),
  { A: [1, "premiado"], B: [2, "premiado"], C: [3, "fora"], D: [null, "nao"], E: [null, "nao"] });
});

test("uma pendência segura a posição de todos", () => {
  assert.deepEqual(status([unidade("A", { liquida: 120 }), unidade("B", { lista: { status: "pendente" } })]),
    { A: [null, "pendente"], B: [null, "pendente"] });
});

test("desempate: CPI, depois volume; empate total divide a posição", () => {
  assert.deepEqual(status([unidade("A", { vz: 60 }), unidade("B", { vz: 50, volume: 950 }), unidade("C", { vz: 50, volume: 990 })], DEFINIDA, 6),
    { C: [1, "premiado"], B: [2, "premiado"], A: [3, "premiado"] });
  assert.deepEqual(status([unidade("A"), unidade("B"), unidade("C", { liquida: 90 })], DEFINIDA, 6),
    { A: [1, "premiado"], B: [1, "premiado"], C: [3, "premiado"] });
});

test("arquivo de exemplo: 11 GCs, 28 supervisões mistas e 90 rotas, sem repetição e sem mudar a entrada", () => {
  const texto = ler("../../exemplos/v1/trimestres/2027T1.json"), dados = JSON.parse(texto);
  const r = apurarTrimestre(dados, REGRAS);
  assert.equal(new Set(r.gerencias_agrupadas.map(u => u.id)).size, 11);
  assert.equal(new Set(r.supervisoes_mistas.map(u => u.id)).size, 28);
  assert.ok(r.supervisoes_mistas.every(u => u.pontos.total === null));
  assert.equal(new Set(r.rotas.map(u => u.id)).size, 90);
  for (const s of r.supervisoes_mistas) {
    const rotas = dados.rotas.filter(x => x.supervisao === s.id), t = totalizar("T", rotas, REGRAS);
    assert.equal(t.instalacao.liquida, s.instalacao.liquida);
    assert.equal(t.cpi.sac, s.cpi.sac);
    assert.equal(t.volume.pct, s.volume.pct);
  }
  const soma = c => r.gerencias_agrupadas.reduce((t, u) => t + u.instalacao[c], 0);
  assert.equal(soma("meta"), r.total.instalacao.meta);
  assert.equal(soma("liquida"), r.total.instalacao.liquida);
  const t = totalizar("BAND", dados.gerencias_agrupadas, REGRAS);
  assert.deepEqual([t.volume, t.cpi.sac, t.pontos.instalacao], [r.total.volume, r.total.cpi.sac, r.total.pontos.instalacao]);
  assert.equal(totalizar("SV", dados.supervisoes_mistas, REGRAS).instalacao.pct, null);
  assert.deepEqual(dados, JSON.parse(texto));
});

test("combate à invasão: os dois mínimos, nos dois lados do limite", () => {
  const o = (ativas, pesquisadas, sem_invasao) => apurarInvasao({ rotas: [{ id: "A", ativas, pesquisadas, sem_invasao }] }, REGRAS)[0];
  const v = u => [u.meta, u.dif, u.invadidas, u.condicoes.pesquisa, u.condicoes.invasao, u.bateu];
  assert.deepEqual(v(o(100, 70, 63)), [70, 0, 7, true, true, true]);
  assert.deepEqual(v(o(100, 69, 69)), [70, -1, 0, false, true, false]);
  assert.deepEqual(v(o(100, 70, 62)), [70, 0, 8, true, false, false]);
  assert.deepEqual(v(o(101, 70, 70)).slice(0, 4), [71, -1, 0, false]);
  assert.deepEqual(v(o(100, 0, 0)), [70, -70, 0, false, null, false]);
  assert.deepEqual(v(o(null, 10, 10)), [null, null, 0, null, true, null]);
  const t = totalizarInvasao("T", [o(100, 80, 72), o(100, 40, 40)], REGRAS);
  assert.deepEqual([t.ativas, t.pesquisadas, t.sem_invasao, t.bateu], [200, 120, 112, false]);
  assert.equal(totalizarInvasao("T", [o(100, 80, 72), o(null, 1, 1)], REGRAS).ativas, null);
});

test("combate à invasão: junta a pesquisa com a base do mês, e rota sem pesquisa tem zero", () => {
  const mes = { rotas: ["A", "B"].map(id => ({ id, gerencia: "AN", supervisao: "AN.1", cpi: { base_instalada: 100 } })) };
  const [a, b] = apurarInvasao(juntarInvasao({ mes: "202701", rotas: { A: [80, 72], Z: [5, 5] } }, mes), REGRAS);
  assert.deepEqual([a.ativas, a.pesquisadas, a.bateu], [100, 80, true]);
  assert.deepEqual([b.ativas, b.pesquisadas, b.pctPesquisa, b.bateu], [100, 0, 0, false]);
});

test("parque: acumula desde janeiro, atravessa o trimestre e divide pelo parque travado", () => {
  const mes = (id, ...us) => ({ mes: id, gerencias_agrupadas: us.map(([u, parque, i, r]) => ({ id: u, instalacao: { parque_inicial: parque, instalacoes: i, retiradas: r }, cpi: { base_instalada: 900 } })) });
  const jan = mes("202701", ["AN", 1000, 30, 10], ["AP", 500, 5, 9]), fev = mes("202702", ["AN", 1000, 12, 7], ["AP", 500, 0, 21]),
    mar = mes("202703", ["AN", 1000, 1, 0], ["AP", 500, 0, 0]), abr = mes("202704", ["AN", 1000, 4, 0], ["AP", 500, 0, 0]);
  const v = u => [u.parque, u.instaladas, u.retiradas, u.dif, u.pct];
  const doisMeses = apurarParque([jan, fev], REGRAS);
  assert.deepEqual(doisMeses.unidades.map(v), [[1000, 42, 17, 25, 2.5], [500, 5, 30, -25, -5]]);
  assert.deepEqual(v(doisMeses.total), [1500, 47, 47, 0, 0]);
  assert.deepEqual(v(apurarParque([jan, fev, mar, abr], REGRAS).unidades[0]), [1000, 47, 17, 30, 3]);
  assert.deepEqual(v(apurarParque([jan, mar], REGRAS).total), [1500, null, null, null, null]);        // falta fevereiro
  assert.deepEqual(v(apurarParque([mes("202701", ["AN", null, 3, 1])], REGRAS).total), [null, 3, 1, 2, null]);
  assert.deepEqual([doisMeses.unidades[0].meta, doisMeses.total.meta], [330, 709]);                    // meta total, não a do mês
  assert.equal(Object.values(REGRAS.parque.meta_jan_set).reduce((x, y) => x + y), 3500);              // total da apresentação
  const previa = apurarParque([mes("202612", ["AN", null, 50, 60])], REGRAS);                         // dezembro não conta
  assert.deepEqual([previa.previa, previa.total.meta, ...v(previa.total)], [true, 330, 900, null, null, null, null]);
});

test("a tela não tem número de regra nem cálculo próprio", () => {
  const numeros = [...REGRAS.instalacao.faixas.flatMap(f => [f.de_pct, f.pontos]), REGRAS.gatilhos.volume_pct, REGRAS.gatilhos.cpi_pct, REGRAS.invasao.pesquisada_pct, REGRAS.invasao.sem_invasao_pct, REGRAS.gatilhos.pontos_min, 210];
  const tela = ler("../tela.js") + ler("../envio.js"), html = ler("../index.html").replace(/<head>[\s\S]*?<\/head>/, "");
  for (const n of new Set(numeros)) {
    assert.doesNotMatch(tela, new RegExp(`(?<![\\w.#-])${n}(?![\\w])`), `${n} escrito em tela.js`);
    assert.doesNotMatch(html, new RegExp(`(?<![\\w.#-])${n}(?![\\w])`), `${n} escrito em index.html`);
  }
  assert.doesNotMatch(ler("../regras.json") + tela + html, /R\$/);
});
