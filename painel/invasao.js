// invasao.js: transforma a planilha de pesquisas em totais por rota e mês. Não aplica regra: os percentuais e o
// status são do motor.js. O nome das colunas e os valores aceitos ficam em envio.json.

const chave = v => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const codigo = v => String(v ?? "").trim().toUpperCase();
const NOMES = { data: "Data da pesquisa", rota: "Rota", geladeira: "Geladeira", tipo: "Tipo", invadida: "Invadida" };

/** Data do Excel (número de dias) ou texto dd/mm/aaaa ou aaaa-mm-dd, com ou sem hora. Devolve "aaaa-mm-ddThh:mm" ou null. */
export function lerData(v) {
  if (typeof v === "number") return v > 0 && v < 2958466 ? new Date(Math.round((v - 25569) * 86400) * 1000).toISOString().slice(0, 16) : null;
  const t = String(v ?? "").trim();
  const br = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ T]+(\d{1,2}):(\d{2}))?/), iso = t.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/);
  const [a, m, d, h, min] = br ? [br[3], br[2], br[1], br[4], br[5]] : iso ? iso.slice(1) : [];
  if (!a) return null;
  const data = new Date(Date.UTC(a, m - 1, d, h ?? 0, min ?? 0));
  return data.getUTCMonth() === m - 1 && data.getUTCDate() === Number(d) ? data.toISOString().slice(0, 16) : null;
}

/** Acha a primeira aba e a linha que têm todas as colunas. O cabeçalho pode não estar na primeira linha. */
export function acharTabela(abas, config) {
  let melhor = Object.keys(NOMES);
  for (const { nome, linhas } of abas) {
    for (let i = 0; i < Math.min(linhas.length, 30); i++) {
      const titulos = linhas[i].celulas.map(chave), onde = {};
      for (const [campo, aceitos] of Object.entries(config.colunas)) onde[campo] = titulos.findIndex(t => t && aceitos.some(a => chave(a) === t));
      const faltam = Object.keys(NOMES).filter(c => onde[c] < 0);
      if (!faltam.length) return { aba: nome, onde, linhas: linhas.slice(i + 1) };
      if (faltam.length < melhor.length) melhor = faltam;
    }
  }
  throw new Error(`Não encontrei na planilha: ${melhor.map(c => NOMES[c]).join(", ")}.`);
}

/** Valida linha a linha. Linha com problema fica fora e volta em `erros`, com o número dela no Excel. */
export function lerPesquisas(abas, config, hoje) {
  const { aba, onde, linhas } = acharTabela(abas, config);
  const traduzir = (campo, v) => Object.entries(config.valores[campo]).find(([, aceitos]) => aceitos.some(a => chave(a) === chave(v)))?.[0];
  const pesquisas = [], erros = [];
  for (const { n, celulas } of linhas) {
    const c = Object.fromEntries(Object.entries(onde).map(([campo, i]) => [campo, celulas[i] ?? null]));
    if (Object.values(c).every(v => v == null || String(v).trim() === "")) continue;
    const p = { data: lerData(c.data), rota: codigo(c.rota), geladeira: codigo(c.geladeira), tipo: traduzir("tipo", c.tipo), invadida: traduzir("invadida", c.invadida) };
    const ruins = Object.keys(NOMES).filter(campo => !p[campo]).map(campo => `${NOMES[campo]} ${String(c[campo] ?? "").trim() ? "não reconhecida" : "vazia"}`);
    if (p.data && p.data.slice(0, 10) > hoje) ruins.push("Data da pesquisa no futuro");
    if (ruins.length) erros.push({ linha: n, motivo: ruins.join("; ") });
    else pesquisas.push({ ...p, invadida: p.invadida === "sim" });
  }
  return { aba, pesquisas, erros };
}

export const mesesDa = pesquisas => [...new Set(pesquisas.map(p => p.data.slice(0, 7).replace("-", "")))].sort();

/**
 * Totais do mês por rota. Cada geladeira conta uma vez, pela pesquisa mais recente do mês; na mesma data e hora,
 * vale a linha mais abaixo na planilha. `rotas` são os códigos que existem na base do mês.
 */
export function resumirMes(pesquisas, mes, rotas, config) {
  const conhecidas = new Set(rotas), ultimas = new Map(), doMes = pesquisas.filter(p => p.data.slice(0, 7).replace("-", "") === mes);
  const contadas = doMes.filter(p => config.tipos_contados.includes(p.tipo));
  for (const p of contadas) if (!(ultimas.get(p.geladeira)?.data > p.data)) ultimas.set(p.geladeira, p);
  const totais = {}, foraDaBase = {};
  for (const p of ultimas.values()) {
    if (!conhecidas.has(p.rota)) { foraDaBase[p.rota] = (foraDaBase[p.rota] ?? 0) + 1; continue; }
    const t = totais[p.rota] ??= [0, 0];
    t[0] += 1;
    if (!p.invadida) t[1] += 1;
  }
  return { mes, totais, foraDaBase, linhas: doMes.length, repetidas: contadas.length - ultimas.size, outrosTipos: doMes.length - contadas.length,
           ultima: doMes.reduce((m, p) => (p.data > m ? p.data : m), "").slice(0, 10) };
}
