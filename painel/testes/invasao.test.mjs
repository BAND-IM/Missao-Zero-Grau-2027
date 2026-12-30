// Leitura da planilha de pesquisas, só com dados fictícios.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { deflateRawSync } from "node:zlib";
import { lerData, lerPesquisas, mesesDa, resumirMes } from "../invasao.js";
import { lerXlsx } from "../planilha.js";

const CONFIG = JSON.parse(readFileSync(new URL("../envio.json", import.meta.url), "utf8"));
const CABECALHO = ["Data da pesquisa", "Rota", "Geladeira", "Tipo", "Invadida"], HOJE = "2027-02-10";
const abas = (...linhas) => [{ nome: "Pesquisas", linhas: linhas.map((celulas, i) => ({ n: i + 1, celulas })) }];
const pesquisas = (...linhas) => lerPesquisas(abas(CABECALHO, ...linhas), CONFIG, HOJE);

/** Monta um .xlsx mínimo, com os arquivos compactados como o Excel faz. */
function xlsx(arquivos) {
  const locais = [], indice = [];
  let posicao = 0;
  for (const [nome, conteudo] of Object.entries(arquivos)) {
    const dados = deflateRawSync(Buffer.from(conteudo)), n = Buffer.from(nome);
    const local = Buffer.alloc(30), central = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt16LE(n.length, 26);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(8, 10); central.writeUInt32LE(dados.length, 20);
    central.writeUInt16LE(n.length, 28); central.writeUInt32LE(posicao, 42);
    locais.push(local, n, dados); indice.push(central, n);
    posicao += 30 + n.length + dados.length;
  }
  const meio = Buffer.concat(indice), fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0); fim.writeUInt16LE(Object.keys(arquivos).length, 10);
  fim.writeUInt32LE(meio.length, 12); fim.writeUInt32LE(posicao, 16);
  return new Uint8Array(Buffer.concat([...locais, meio, fim])).buffer;
}

test("xlsx: textos comuns, texto na célula, número, célula pulada e linha vazia", async () => {
  const [aba] = await lerXlsx(xlsx({
    "xl/workbook.xml": '<workbook><sheets><sheet name="A &amp; B" sheetId="1" r:id="rId1"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Target="worksheets/s.xml" Id="rId1"/></Relationships>',
    "xl/sharedStrings.xml": "<sst><si><t>Rota</t></si><si><r><t>Inva</t></r><r><t>dida</t></r></si><si/></sst>",
    "xl/worksheets/s.xml": '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row r="2"/><row r="4"><c r="A4" t="inlineStr"><is><t>A11</t></is></c><c r="B4" s="3"/><c r="C4"><v>46400.5</v></c></row></sheetData></worksheet>',
  }));
  assert.equal(aba.nome, "A & B");
  assert.deepEqual(aba.linhas, [{ n: 1, celulas: ["Rota", null, "Invadida"] }, { n: 2, celulas: [] }, { n: 4, celulas: ["A11", null, 46400.5] }]);
  await assert.rejects(lerXlsx(new ArrayBuffer(100)), /não é um \.xlsx/);
});

test("o modelo oferecido para baixar é aceito e vem sem pesquisa", async () => {
  const arquivo = readFileSync(new URL("../modelo-pesquisa-invasao.xlsx", import.meta.url));
  const lido = lerPesquisas(await lerXlsx(new Uint8Array(arquivo).buffer), CONFIG, HOJE);
  assert.deepEqual([lido.aba, lido.pesquisas, lido.erros], ["Pesquisas", [], []]);
});

test("datas do Excel, brasileira e ISO; data impossível não passa", () => {
  assert.equal(lerData(46400), "2027-01-13T00:00");
  assert.equal(lerData(46400.5), "2027-01-13T12:00");
  assert.equal(lerData("05/01/2027"), "2027-01-05T00:00");
  assert.equal(lerData("05/01/2027 08:30:00"), "2027-01-05T08:30");
  assert.equal(lerData("2027-01-05"), "2027-01-05T00:00");
  for (const ruim of ["31/02/2027", "13/13/2027", "ontem", "", null, 0]) assert.equal(lerData(ruim), null);
});

test("acha o cabeçalho fora da primeira linha e diz o que falta", () => {
  const lido = lerPesquisas(abas(["Relatório"], [], ["x", "INVADIDA", "tipo", "Equipamento", "rota", "data da pesquisa"], [1, "não", "ko", 77, 233, "05/01/2027"]), CONFIG, HOJE);
  assert.deepEqual(lido.pesquisas, [{ data: "2027-01-05T00:00", rota: "233", geladeira: "77", tipo: "KO", invadida: false }]);
  assert.throws(() => lerPesquisas(abas(["Rota", "Geladeira", "Tipo"]), CONFIG, HOJE), /Data da pesquisa, Invadida/);
});

test("linha com problema fica fora, com o número dela na planilha", () => {
  const { pesquisas: ok, erros } = pesquisas(["05/01/2027", "a11 ", "G1", "KO", "Sim"], [null, null, null, null, null],
    ["05/01/2027", "A11", "", "KO", "talvez"], ["01/03/2027", "A11", "G2", "KO", "Não"]);
  assert.deepEqual(ok.map(p => [p.rota, p.invadida]), [["A11", true]]);
  assert.deepEqual(erros, [{ linha: 4, motivo: "Geladeira vazia; Invadida não reconhecida" }, { linha: 5, motivo: "Data da pesquisa no futuro" }]);
});

test("cada geladeira conta uma vez no mês, pela pesquisa mais recente", () => {
  const { pesquisas: p } = pesquisas(["10/01/2027", "A11", "G1", "KO", "Não"], ["05/01/2027", "A11", "G1", "KO", "Sim"],   // corrigida
    ["10/01/2027", "A11", "G2", "KO", "Não"], ["10/01/2027", "A11", "G2", "KO", "Sim"],                                    // mesma data: a de baixo
    ["10/01/2027", "A12", "G3", "Monster", "Não"], ["10/01/2027", "Z99", "G4", "KO", "Não"], ["02/02/2027", "A11", "G1", "KO", "Sim"]);
  assert.deepEqual(mesesDa(p), ["202701", "202702"]);
  const jan = resumirMes(p, "202701", ["A11", "A12"], CONFIG);
  assert.deepEqual(jan, { mes: "202701", totais: { A11: [2, 1] }, foraDaBase: { Z99: 1 }, linhas: 6, repetidas: 2, outrosTipos: 1, ultima: "2027-01-10" });
  assert.deepEqual(resumirMes(p, "202702", ["A11"], CONFIG).totais, { A11: [1, 0] });
});
