// planilha.js: lê um .xlsx no próprio navegador, sem biblioteca. Um .xlsx é um .zip com arquivos XML dentro.
// Nada sai da máquina de quem abriu o arquivo.

const texto = bytes => new TextDecoder().decode(bytes);

/** Abre o .zip pelo índice que fica no fim do arquivo. Devolve ler(nome), que descompacta só o que for pedido. */
function abrirZip(buffer) {
  const v = new DataView(buffer), bytes = new Uint8Array(buffer);
  let fim = buffer.byteLength - 22;
  while (fim >= 0 && v.getUint32(fim, true) !== 0x06054b50) fim--;
  if (fim < 0) throw new Error("O arquivo não é um .xlsx válido.");
  const itens = new Map();
  let p = v.getUint32(fim + 16, true);
  for (let i = v.getUint16(fim + 10, true); i > 0; i--) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error("O arquivo .xlsx está corrompido.");
    const nome = v.getUint16(p + 28, true);
    itens.set(texto(bytes.subarray(p + 46, p + 46 + nome)),
      { metodo: v.getUint16(p + 10, true), tamanho: v.getUint32(p + 20, true), inicio: v.getUint32(p + 42, true) });
    p += 46 + nome + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return async nome => {
    const item = itens.get(nome);
    if (!item) return null;
    const de = item.inicio + 30 + v.getUint16(item.inicio + 26, true) + v.getUint16(item.inicio + 28, true);
    const dados = bytes.subarray(de, de + item.tamanho);
    if (item.metodo === 0) return texto(dados);
    return new Response(new Blob([dados]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
  };
}

const ENTIDADES = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
const limpar = s => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (tudo, hex, dec, nome) =>
  (hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) : ENTIDADES[nome] ?? tudo));
const atributo = (tag, nome) => { const m = tag.match(new RegExp(`(?:^|\\s)${nome}="([^"]*)"`)); return m && limpar(m[1]); };
const trechos = xml => [...xml.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map(m => limpar(m[1])).join("");
const coluna = ref => [...ref.replace(/\d+/g, "")].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

function lerAba(xml, textos) {
  const linhas = [];
  for (const [, tag, corpo = ""] of xml.matchAll(/<(?:\w+:)?row(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g)) {
    const linha = [];
    for (const [, attrs, dentro = ""] of corpo.matchAll(/<(?:\w+:)?c(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const tipo = atributo(attrs ?? "", "t"), ref = atributo(attrs ?? "", "r");
      const v = dentro.match(/<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/)?.[1];
      const valor = tipo === "inlineStr" ? trechos(dentro) : v == null ? null
        : tipo === "s" ? textos[v] ?? null : tipo === "b" ? (v === "1" ? "Sim" : "Não")
          : tipo === "str" || tipo === "d" ? limpar(v) : tipo === "e" ? null : Number(v);
      linha[ref ? coluna(ref) : linha.length] = valor;
    }
    linhas.push({ n: Number(atributo(tag ?? "", "r")) || (linhas.at(-1)?.n ?? 0) + 1, celulas: Array.from(linha, c => c ?? null) });
  }
  return linhas;
}

/** Devolve [{ nome, linhas: [{ n, celulas }] }], uma por aba. n é o número da linha no Excel. */
export async function lerXlsx(buffer) {
  const ler = abrirZip(buffer);
  const livro = await ler("xl/workbook.xml"), ligacoes = await ler("xl/_rels/workbook.xml.rels");
  if (!livro || !ligacoes) throw new Error("O arquivo não é uma planilha do Excel (.xlsx).");
  const destino = new Map([...ligacoes.matchAll(/<(?:\w+:)?Relationship\s[^>]*>/g)].map(([t]) => [atributo(t, "Id"), atributo(t, "Target")]));
  const comuns = await ler("xl/sharedStrings.xml") ?? "";
  const textos = [...comuns.matchAll(/<(?:\w+:)?si(?:\s[^>]*)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?si>)/g)].map(m => trechos(m[1] ?? ""));
  const abas = [];
  for (const [tag] of livro.matchAll(/<(?:\w+:)?sheet\s[^>]*>/g)) {
    const alvo = destino.get(atributo(tag, "r:id"));
    const xml = alvo && await ler(alvo.startsWith("/") ? alvo.slice(1) : `xl/${alvo}`);
    if (xml) abas.push({ nome: atributo(tag, "name"), linhas: lerAba(xml, textos) });
  }
  return abas;
}
