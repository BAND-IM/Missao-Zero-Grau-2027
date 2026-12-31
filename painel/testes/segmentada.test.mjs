// Segmentada, só com dados fictícios.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { apurarSegmentada, maximoSegmentada, totalizarSegmentada } from "../motor.js";

const REGRAS = JSON.parse(readFileSync(new URL("../regras.json", import.meta.url), "utf8"));
const TRI = ["202701", "202702", "202703"];
const bloco = (id, [f, s, k], refri = 95) => ({ id, volume_refri: { meta: 1000, realizado: refri * 10 },
  pilares: { fanta: { meta: 100, realizado: f }, sprite: { meta: 100, realizado: s }, kuat: { meta: 100, realizado: k } } });
const mes = (m, svs, gc = bloco("AT", [100, 100, 100])) => ({ mes: m, segmentada: { gerencias: [bloco("AP", [100, 100, 100]), gc], supervisoes: svs, rotas: svs.map(u => ({ ...u, id: `${u.id}-1`, gerencia: "AT", supervisao: u.id })) } });
const tri = (...fs) => TRI.slice(0, fs.length).map((m, i) => mes(m, fs[i]));
const sv = (meses, id = "AT.1") => apurarSegmentada(meses, TRI, REGRAS).supervisoes.find(u => u.id === id);

test("os pontos de cada mês e pilar se somam no trimestre", () => {
  const u = sv(tri([bloco("AT.1", [89.99, 90, 100])], [bloco("AT.1", [105.55, 119.99, 120])], [bloco("AT.1", [200, 99.99, 0])]));
  assert.deepEqual(TRI.map(m => u.meses[m].pontos), [190, 388, 230]);
  assert.equal(u.pontos, 808);
  assert.equal(u.bateu, true);
  assert.equal(maximoSegmentada(REGRAS), 1260);
});

test("mínimo de pontos: os dois lados do limite", () => {
  const com = ultimo => sv(tri([bloco("AT.1", [100, 100, 100])], [bloco("AT.1", [100, 100, 0])], [bloco("AT.1", [0, 0, ultimo])]));
  assert.equal(com(100).pontos, 600);
  assert.equal(com(100).bateu, true);
  assert.equal(com(99.99).pontos, 590);
  assert.equal(com(99.99).bateu, false);
});

test("Volume Refri vale sobre o total do trimestre, não mês a mês", () => {
  const com = (...refri) => sv(tri(...refri.map(r => [bloco("AT.1", [100, 100, 100], r)])));
  assert.equal(com(80, 90, 100).bateu, true);
  assert.equal(com(80, 90, 99.9).bateu, false);
});

test("mês que falta não vira derrota nem vitória, a não ser que o mínimo já seja impossível", () => {
  assert.equal(sv(tri([bloco("AT.1", [120, 120, 120])], [bloco("AT.1", [120, 120, 120])])).bateu, null);
  assert.equal(sv(tri([bloco("AT.1", [0, 0, 0])], [bloco("AT.1", [90, 0, 0])])).bateu, false);
  const semMeta = bloco("AT.1", [100, 100, 100]);
  semMeta.pilares.kuat.meta = null;
  const u = sv(tri([semMeta], [semMeta], [semMeta]));
  assert.equal(u.meses["202701"].pilares.kuat.pontos, null);
  assert.equal(u.pontos, 600);
  assert.equal(u.completo, false);
});

test("posição só para quem bateu; os dois primeiros são premiados; empate vai para o maior % de Volume Refri", () => {
  const svs = [bloco("AT.1", [100, 100, 100], 95), bloco("AT.2", [100, 100, 100], 97), bloco("AT.3", [120, 120, 120], 80), bloco("AT.4", [90, 90, 90], 99)];
  const r = apurarSegmentada(tri(svs, svs, svs), TRI, REGRAS).supervisoes;
  assert.deepEqual(r.map(u => [u.id, u.posicao, u.premiado]), [["AT.1", 2, true], ["AT.2", 1, true], ["AT.3", null, false], ["AT.4", 3, false]]);
});

test("a GC pontua sobre o volume dela, não pela soma das supervisões", () => {
  const r = apurarSegmentada(tri([bloco("AT.1", [0, 0, 0])], [bloco("AT.1", [0, 0, 0])], [bloco("AT.1", [0, 0, 0])]), TRI, REGRAS);
  assert.deepEqual(r.gerencias.map(u => [u.id, u.pontos, u.bateu, u.disputa]), [["AT", 900, true, true], ["AP", 900, true, false]]);
});

test("rota traz a equipe, e o total soma metas e realizados sem disputar", () => {
  const svs = [bloco("AT.1", [80, 100, 100]), bloco("AT.2", [120, 100, 100])], r = apurarSegmentada(tri(svs, svs, svs), TRI, REGRAS);
  assert.deepEqual([r.rotas[0].id, r.rotas[0].supervisao, r.rotas[0].disputa], ["AT.1-1", "AT.1", false]);
  const t = totalizarSegmentada("Total", r.supervisoes, TRI, REGRAS);
  assert.deepEqual([t.meses["202701"].pilares.fanta.realizado, t.meses["202701"].pilares.fanta.pct, t.bateu], [200, 100, null]);
});
