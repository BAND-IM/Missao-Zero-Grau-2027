// motor.js: ÚNICO lugar que calcula pontos, gatilhos, status e ranking. A tela só mostra o que sai daqui.
// Todo número de regra vem de regras.json. null quer dizer "sem dado" ou "regra pendente", nunca zero.

// Folga para o erro do ponto flutuante (0,1 + 0,2). É menor que qualquer diferença real e não muda faixa.
const FOLGA = 1e-9;
const temDado = (...valores) => valores.every(v => v != null && Number.isFinite(v));

/** Percentual bruto, sem arredondar. */
export const pct = (parte, todo) => (temDado(parte, todo) && todo > 0 ? parte * 100 / todo : null);

/** Corta as casas sem arredondar: 99,996 vira 99,99. Só para mostrar na tela. */
export function truncar(valor, casas = 2) {
  if (!temDado(valor)) return null;
  const f = 10 ** casas;
  return Math.trunc(valor * f + Math.sign(valor) * FOLGA * f) / f || 0;
}

const atinge = (valor, minimo) => valor + FOLGA >= minimo;

/** Faixa em que o percentual cai; -1 quando não alcança a primeira. */
export function faixa(percentual, faixas) {
  return faixas.reduce((achada, f, i) => (atinge(percentual, f.de_pct) ? i : achada), -1);
}

export function pontosInstalacao(percentual, regra) {
  if (!temDado(percentual)) return null;
  const f = regra.faixas[faixa(percentual, regra.faixas)];
  if (!f) return 0;
  if (!f.pontos_por_pp) return f.pontos;
  const acima = percentual - f.de_pct;
  return f.pontos + f.pontos_por_pp * (regra.fracao === "inteira" ? Math.floor(acima + FOLGA) : acima);
}

/** true, false ou null (sem dado). Com quantidades vale a meta; só com o percentual, o mínimo da regra. */
function listaCumprida(lista, regra) {
  if (lista?.curta) return true;
  if (!lista || lista.status === "pendente") return null;
  return lista.alcancou ?? (temDado(lista.percentual) ? atinge(lista.percentual, regra.de_pct) : null);
}

export function pontosLista(lista, pctInstalacao, regras) {
  if (lista?.curta) return regras.lista_foco.pontos;      // automático, sem mínimo de nada
  const cumpriu = listaCumprida(lista, regras.lista_foco);
  if (cumpriu == null) return null;
  if (!cumpriu) return 0;
  if (!temDado(pctInstalacao)) return null;
  if (faixa(pctInstalacao, regras.instalacao.faixas) >= 0) return regras.lista_foco.pontos;
  const exige = regras.lista_foco.exige_faixa_instalacao;
  return exige == null ? null : exige ? 0 : regras.lista_foco.pontos;
}

/** % sobre a meta e se ela foi alcançada. */
function alcance(realizado, meta) {
  const p = pct(realizado, meta);
  return { pct: p, alcancou: p == null ? null : atinge(p, 100) };
}

/** Quantidade mínima na lista: o percentual da regra sobre a meta de instalação, para cima. */
const metaLista = (metaInstalacao, regra) => (temDado(metaInstalacao) ? Math.ceil(metaInstalacao * regra.de_pct / 100 - FOLGA) : null);

/**
 * Meta, real e % da Lista Foco em quantidade de geladeiras.
 * Meta: menor número inteiro que alcança o percentual da regra sobre a meta de instalação do período. Assim, real >= meta
 * equivale a cumprir a regra, e o % é real / meta, como nos outros blocos.
 * O real é a instalação líquida em clientes da lista.
 * Lista curta: quando nem com tudo o que a lista permite (maximo_foco) se chega a essa quantidade, a unidade
 * cumpre automaticamente. `mes` = { meta, saldo, curta } troca a meta pela do mês (ver metasDoMes).
 */
export function medirLista(lista, regra, metaInstalacao, mes = null) {
  const { ativacoes_foco: realizado = null, maximo_foco: maximo = null } = lista ?? {};
  const meta = mes ? mes.meta : metaLista(metaInstalacao, regra);
  const curta = mes ? mes.curta : temDado(meta, maximo) && maximo < meta;
  return { ...lista, meta, curta, saldo: mes?.saldo ?? 0, dif: temDado(realizado, meta) ? realizado - meta : null, realizado, percentual: pct(realizado, metaInstalacao) ?? lista?.percentual ?? null, ...alcance(realizado, meta) };
}

export const cpiSac = c =>
  temDado(c.base_instalada, c.venda_zero, c.perdidos)
    ? pct(c.base_instalada - c.venda_zero - c.perdidos, c.base_instalada) : null;

/** Regra do gatilho: (Ativas + Meta - Venda Zero - Perdidas) / (Ativas + Meta + Perdidas). As Ativas incluem as perdidas, que a base instalada da API não traz. */
export function cpiApresentacao(c, meta) {
  if (!temDado(c.base_instalada, c.venda_zero, c.perdidos, meta)) return null;
  const ativas = c.base_instalada + c.perdidos;
  return pct(ativas + meta - c.venda_zero - c.perdidos, ativas + meta + c.perdidos);
}

/** true, false ou null (sem dado ou regra pendente). */
const gatilho = (valor, minimo) => (temDado(valor) ? atinge(valor, minimo) : null);

/** Junta condições: false se algum falhou, null se falta decidir, true se todos bateram. */
const juntar = gs => (gs.includes(false) ? false : gs.includes(null) ? null : true);

/** Pontos extras da liderança: os dois mínimos do combate à invasão, na soma das rotas da equipe. */
const pontosInvasao = (pesquisa, regra) => (pesquisa?.bateu == null ? null : pesquisa.bateu ? regra.pontos : 0);

/** Pontuação mínima. Com ponto sem dado, só é false se nem com o máximo dele a unidade chega ao mínimo. */
function pontuacaoMinima(pontos, u, regras) {
  const maximos = { instalacao: maximoInstalacao(regras), lista: regras.lista_foco.pontos, invasao: u.temInvasao ? regras.invasao.pontos : 0 };
  const certo = Object.keys(maximos).reduce((t, k) => t + (pontos[k] ?? 0), 0);
  const possivel = Object.keys(maximos).reduce((t, k) => t + (pontos[k] ?? maximos[k]), 0);
  const minimo = regras.gatilhos.pontos_min;
  return atinge(certo, minimo) ? true : atinge(possivel, minimo) ? null : false;
}

/**
 * Pontos e status da unidade: bate quem cumpre os três gatilhos, Volume Refri, CPI e pontuação mínima.
 * Só quem bate pode ser premiado.
 */
function comStatus(u, regras) {
  const partes = { instalacao: pontosInstalacao(u.instalacao.pct, regras.instalacao), lista: pontosLista(u.lista, u.instalacao.pct, regras),
                   invasao: u.temInvasao ? pontosInvasao(u.invasao, regras.invasao) : null };
  const conhecidos = Object.values(partes).filter(p => p != null);
  const pontos = { ...partes, total: conhecidos.length ? conhecidos.reduce((a, b) => a + b, 0) : null,
                   incompleto: partes.instalacao == null || partes.lista == null };
  const condicoes = { pontuacao: pontuacaoMinima(partes, u, regras), volume: u.gatilhos.volume, cpi: u.gatilhos.cpi };
  return { ...u, lista: { ...u.lista, cumprida: listaCumprida(u.lista, regras.lista_foco) }, pontos, condicoes, bateu: juntar(Object.values(condicoes)) };
}

/** Pesquisas das rotas de uma equipe: por gerência nas GCs e no GM/SM, por supervisão nas SVs. */
const daEquipe = (u, rotas) => rotas.filter(r => (u.gerencias ? u.gerencias.includes(r.gerencia) : r.supervisao === u.id));

/**
 * Calcula uma unidade (GC, GM/SM ou supervisão) a partir do bloco da API.
 * `pesquisas` são as rotas do combate à invasão: null se nada foi enviado, undefined para quem não recebe esses pontos
 * (rota e linha de total). Com mais de um mês, as linhas se somam.
 */
export function apurar(unidade, regras, listaDoMes = null, pesquisas = undefined) {
  const { instalacao: ins, cpi, volume_refri: vol } = unidade;
  const lista = medirLista(unidade.lista_foco, regras.lista_foco, ins.meta, listaDoMes);
  const pctInst = pct(ins.liquida, ins.meta);
  const pctVol = pct(vol.realizado, vol.meta);
  const cpis = { sac: cpiSac(cpi), apresentacao: cpiApresentacao(cpi, ins.meta) };
  const formula = regras.gatilhos.cpi_formula;
  if (formula != null && !(formula in cpis)) throw new Error(`Fórmula de CPI desconhecida: ${formula}`);
  const cpiOficial = formula == null ? null : cpis[formula];
  const gVolume = gatilho(pctVol, regras.gatilhos.volume_pct), gCpi = gatilho(cpiOficial, regras.gatilhos.cpi_pct);
  return comStatus({
    id: unidade.id,
    gerencia: unidade.gerencia ?? null,
    supervisao: unidade.supervisao ?? null,
    instalacao: { ...ins, pct: pctInst, dif: temDado(ins.liquida, ins.meta) ? ins.liquida - ins.meta : null,
                  faixa: temDado(pctInst) ? faixa(pctInst, regras.instalacao.faixas) : null },
    lista,
    volume: { meta: vol.meta, realizado: vol.realizado, pct: pctVol },
    cpi: { ...cpi, ...cpis, oficial: cpiOficial },
    temInvasao: pesquisas !== undefined,
    invasao: pesquisas ? totalizarInvasao(unidade.id, daEquipe(unidade, pesquisas), regras) : null,
    gatilhos: { volume: gVolume, cpi: gCpi, todos: juntar([gVolume, gCpi]) },
  }, regras);
}

// Maior primeiro; sem dado vai para o fim.
const maior = (a, b) => (a == null ? (b == null ? 0 : 1) : b == null ? -1 : Math.abs(a - b) < FOLGA ? 0 : b - a);

/** Ordem do regulamento: pontos, depois CPI, depois % de volume. Sem fórmula oficial, o CPI não desempata. */
function comparar(a, b) {
  return maior(a.pontos.total, b.pontos.total) || maior(a.cpi.oficial, b.cpi.oficial)
    || (a.cpi.oficial == null ? 0 : maior(a.volume.pct, b.volume.pct));
}

/**
 * Ordena e dá o status:
 *   premiado  bateu os três gatilhos e está em posição premiada
 *   fora      bateu, mas está fora das posições premiadas
 *   nao       não bateu
 *   pendente  falta dado ou regra para decidir
 * `ordem` é só a ordem na tela, igual em caso de empate. `posicao` é a oficial.
 */
export function classificar(unidades, premiadas) {
  const lista = [...unidades].sort((a, b) => comparar(a, b) || a.id.localeCompare(b.id));
  const situacao = u => (u.bateu === false ? "nao" : u.bateu && !u.pontos.incompleto ? "apto" : "pendente");
  const estados = lista.map(situacao);
  // Enquanto alguém está pendente, a posição de todos ainda pode mudar: ninguém recebe posição oficial.
  const definido = !estados.includes("pendente");
  let ordem = 0, posicao = 0, aptos = 0, anterior = null;
  return lista.map((u, i) => {
    if (i === 0 || comparar(lista[i - 1], u) !== 0) ordem = i + 1;
    if (estados[i] !== "apto") return { ...u, ordem, posicao: null, status: estados[i] };
    if (!definido) return { ...u, ordem, posicao: null, status: "pendente" };
    aptos += 1;
    if (!anterior || comparar(anterior, u) !== 0) posicao = aptos;
    anterior = u;
    return { ...u, ordem, posicao, status: posicao <= premiadas ? "premiado" : "fora" };
  });
}

/** Ordem de leitura do ranking: primeiro quem tem posição oficial, depois os demais. `linha` é só a ordem na tela. */
export const paraExibir = classificadas => [...classificadas]
  .sort((a, b) => (a.posicao == null) - (b.posicao == null) || a.posicao - b.posicao || a.ordem - b.ordem)
  .map((u, i) => ({ ...u, linha: i + 1 }));

const maximoInstalacao = regras => Math.max(...regras.instalacao.faixas.map(f => f.pontos));
/** Máximo de pontos possível no trimestre. */
export const maximoPontos = regras => maximoInstalacao(regras) + regras.lista_foco.pontos + regras.invasao.pontos;

/** Lista Foco da linha de total: soma as metas e os realizados já apurados. */
function somarListas(apuradas) {
  const soma = campo => {
    const vs = apuradas.map(u => u.lista[campo]);
    return vs.length && temDado(...vs) ? vs.reduce((a, b) => a + b, 0) : null;
  };
  const meta = soma("meta"), realizado = soma("realizado");
  return { status: "total", percentual: null, meta, realizado, saldo: soma("saldo"), curta: apuradas.length > 0 && apuradas.every(u => u.lista.curta),
    dif: temDado(realizado, meta) ? realizado - meta : null, ...alcance(realizado, meta) };
}

/** Soma os blocos da API em um só. Se falta o valor de uma unidade, o total também fica sem dado. */
export function totalizar(id, unidades, regras) {
  const somar = (grupo, campos) => Object.fromEntries(campos.map(c => {
    const valores = unidades.map(u => u[grupo][c]);
    return [c, valores.length && temDado(...valores) ? valores.reduce((a, b) => a + b, 0) : null];
  }));
  const total = apurar({
    id,
    instalacao: somar("instalacao", ["parque_inicial", "instalacoes", "retiradas", "liquida", "meta"]),
    cpi: somar("cpi", ["base_instalada", "venda_zero", "perdidos"]),
    volume_refri: somar("volume_refri", ["meta", "realizado"]),
    lista_foco: { status: "pendente", percentual: null },
  }, regras);
  return comStatus({ ...total, lista: somarListas(unidades.map(u => apurar(u, regras))) }, regras);
}

/** Linha da BAND: mostra o combate à invasão, mas os pontos extras são só de SV, GC e GM/SM. */
function totalBand(dados, gerencias, regras, pesquisas) {
  const equipe = { gerencias: dados.gerencias_agrupadas.flatMap(u => u.gerencias ?? []) };
  return comStatus({ ...apurar({ id: "BAND", ...dados.incentivo }, regras), lista: somarListas(gerencias),
                     invasao: pesquisas && totalizarInvasao("BAND", daEquipe(equipe, pesquisas), regras) }, regras);
}

/** Apura todos os níveis de um arquivo de trimestre da API. `pesquisas`: rotas de todos os meses com pesquisa, ou null. */
export function apurarTrimestre(dados, regras, pesquisas = null) {
  const nivel = nome => classificar((dados[nome] ?? []).map(u => apurar(u, regras, null, pesquisas)), regras.posicoes_premiadas[nome]);
  const gerencias = nivel("gerencias_agrupadas");
  return {
    total: totalBand(dados, gerencias, regras, pesquisas),
    gerencias_agrupadas: gerencias,
    gm_sm: nivel("gm_sm"),
    supervisoes_mistas: nivel("supervisoes_mistas"),
    rotas: (dados.rotas ?? []).map(u => apurar(u, regras)),      // a rota acompanha, não disputa ranking
  };
}

/**
 * Meta da Lista Foco de cada unidade no último mês da sequência: a parte do mês mais o que faltou nos anteriores.
 * `meses` são os arquivos de mês, em ordem, desde o começo do trimestre: cada trimestre recomeça do zero.
 * A parte do mês sai do acumulado, para a soma dos meses fechar com a meta do trimestre mesmo com metas ímpares.
 * O que passou da meta só abate o mês seguinte se a regra excedente_abate for verdadeira.
 */
function metasDoMes(meses, nome, regra, curtas) {
  const estado = new Map();
  for (const mes of meses) for (const u of mes[nome] ?? []) {
    const e = estado.get(u.id) ?? { acumulada: 0, meta: 0, real: 0 };
    const acumulada = temDado(e.acumulada, u.instalacao.meta) ? e.acumulada + u.instalacao.meta : null;
    const parte = acumulada == null ? null : metaLista(acumulada, regra) - metaLista(e.acumulada, regra);
    const falta = temDado(e.meta, e.real) ? e.meta - e.real : null;
    const saldo = falta == null ? null : regra.excedente_abate ? falta : Math.max(0, falta);
    estado.set(u.id, { acumulada, saldo, meta: temDado(parte, saldo) ? Math.max(0, parte + saldo) : null,
                       real: u.lista_foco?.ativacoes_foco ?? null, curta: curtas.has(u.id) });
  }
  return estado;
}

/** Apura um mês, só para acompanhar: os pontos do mês não se somam. Valem a pontuação, o ranking e a premiação do trimestre. */
export function apurarMes(meses, trimestre, regras, pesquisas = null) {
  const dados = meses.at(-1), seguidos = meses.length === trimestre.meses.indexOf(dados.mes) + 1;
  const nivel = nome => {
    const curtas = new Set((trimestre[nome] ?? []).filter(u => apurar(u, regras).lista.curta).map(u => u.id));
    // Falta um mês anterior: não dá para saber o que acumulou, então a meta do mês fica sem dado
    const metas = metasDoMes(meses, nome, regras.lista_foco, curtas);
    return (dados[nome] ?? []).map(u => apurar(u, regras, seguidos ? metas.get(u.id) : { meta: null, saldo: null, curta: curtas.has(u.id) }, nome === "rotas" ? undefined : pesquisas));
  };
  const gerencias = nivel("gerencias_agrupadas");
  return {
    total: totalBand(dados, gerencias, regras, pesquisas),
    gerencias_agrupadas: gerencias,
    supervisoes_mistas: nivel("supervisoes_mistas"),
    rotas: nivel("rotas"),
  };
}

/** Linha de total de um recorte já apurado. */
export function totalizarApuradas(id, dados, apuradas, regras) {
  const ids = new Set(apuradas.map(u => u.id));
  return comStatus({ ...totalizar(id, dados.filter(u => ids.has(u.id)), regras), lista: somarListas(apuradas) }, regras);
}

const proximoMes = m => (m.endsWith("12") ? `${+m.slice(0, 4) + 1}01` : String(+m + 1));
/** Primeiro mês do incentivo: o trimestre de regras.json ("2027T1") vira "202701". */
export const primeiroMes = regras => regras.primeiro_trimestre.slice(0, 4) + String((regras.primeiro_trimestre.slice(5) - 1) * 3 + 1).padStart(2, "0");

/**
 * Crescimento do parque por gerência, acumulado desde o começo do incentivo: (instaladas - retiradas) / parque travado.
 * A meta é a total de instalação líquida, de janeiro a setembro, como está na apresentação.
 * `meses` são os arquivos de mês, em ordem, do primeiro mês do incentivo até o mais recente. Se falta algum no meio, o
 * movimento fica sem dado. Antes do incentivo só há o parque da última leitura, que ainda muda até ser travado.
 */
export function apurarParque(meses, regras) {
  const ultimo = meses.at(-1), inicio = primeiroMes(regras), previa = ultimo.mes < inicio;
  let esperado = inicio;
  const completo = !previa && meses.every(m => { const ok = m.mes === esperado; esperado = proximoMes(m.mes); return ok; });
  const somar = vs => (vs.length && temDado(...vs) ? vs.reduce((a, b) => a + b, 0) : null);
  const montar = (id, parque, meta, instaladas, retiradas) => {
    const dif = temDado(instaladas, retiradas) ? instaladas - retiradas : null;
    return { id, parque, meta, instaladas, retiradas, dif, pct: pct(dif, parque) };
  };
  const unidades = ultimo.gerencias_agrupadas.map(u => {
    const doMes = campo => (completo ? somar(meses.map(m => m.gerencias_agrupadas.find(x => x.id === u.id)?.instalacao[campo])) : null);
    return montar(u.id, (previa ? u.cpi.base_instalada : u.instalacao.parque_inicial) ?? null, regras.parque.meta_jan_set[u.id] ?? null, doMes("instalacoes"), doMes("retiradas"));
  });
  const soma = campo => somar(unidades.map(u => u[campo]));
  return { previa, unidades, total: montar("BAND", soma("parque"), soma("meta"), soma("instaladas"), soma("retiradas")) };
}

/**
 * Combate à invasão de uma rota no mês: pesquisar o mínimo das geladeiras ativas (KO e Monster) e, das pesquisadas,
 * ter o mínimo sem invasão. A mesma conta, na soma das rotas da equipe, dá os pontos extras da liderança.
 */
function apurarRotaInvasao(u, regra) {
  const { ativas = null, pesquisadas = null, sem_invasao: livres = null } = u;
  const meta = temDado(ativas) ? Math.ceil(ativas * regra.pesquisada_pct / 100 - FOLGA) : null;
  const pctPesquisa = pct(pesquisadas, ativas), pctLivre = pct(livres, pesquisadas);
  const condicoes = {
    pesquisa: temDado(pctPesquisa) ? atinge(pctPesquisa, regra.pesquisada_pct) : null,
    invasao: temDado(pctLivre) ? atinge(pctLivre, regra.sem_invasao_pct) : null,
  };
  return { id: u.id, gerencia: u.gerencia ?? null, supervisao: u.supervisao ?? null, ativas, pesquisadas, sem_invasao: livres, meta,
           dif: temDado(pesquisadas, meta) ? pesquisadas - meta : null,
           invadidas: temDado(pesquisadas, livres) ? pesquisadas - livres : null,
           pctPesquisa, pctLivre, condicoes, bateu: juntar(Object.values(condicoes)) };
}

/**
 * Junta os totais da pesquisa com a base do mês. A planilha traz o mês inteiro: rota ausente tem zero pesquisadas.
 * As ativas são a base instalada da API, a mesma do CPI.
 */
export const juntarInvasao = (envio, mes) => ({ ...envio, rotas: mes.rotas.map(r => {
  const [pesquisadas, sem_invasao] = envio.rotas[r.id] ?? [0, 0];
  return { id: r.id, gerencia: r.gerencia, supervisao: r.supervisao, ativas: r.cpi.base_instalada, pesquisadas, sem_invasao };
}) });

export const apurarInvasao = (mes, regras) => mes.rotas.map(u => apurarRotaInvasao(u, regras.invasao));

/** Total de um recorte do combate à invasão. Se falta o valor de uma rota, o total também fica sem dado. */
export function totalizarInvasao(id, rotas, regras) {
  const somar = c => (rotas.length && temDado(...rotas.map(u => u[c])) ? rotas.reduce((t, u) => t + u[c], 0) : null);
  return apurarRotaInvasao({ id, ativas: somar("ativas"), pesquisadas: somar("pesquisadas"), sem_invasao: somar("sem_invasao") }, regras.invasao);
}

/** Maior pontuação possível na Segmentada em um trimestre: todos os pilares no teto, nos três meses. */
export const maximoSegmentada = regras => Object.keys(regras.segmentada.pilares).length * 3 * maximoInstalacao(regras);

/**
 * Segmentada: um pilar de volume por marca, pontuado mês a mês pela régua da instalação. Aqui os pontos dos meses se somam,
 * ao contrário da Mista. O gatilho de Volume Refri vale sobre o total do trimestre.
 * `meses` são os arquivos de mês já publicados; `doTrimestre`, os três códigos de mês. Com mês faltando ou sem dado,
 * o resultado fica em aberto (null), a não ser que o mínimo de pontos já não possa ser alcançado.
 * Disputam prêmio a gerência da regra e as supervisões. As outras gerências e as rotas são só acompanhamento.
 */
export function apurarSegmentada(meses, doTrimestre, regras) {
  const regra = regras.segmentada;
  const nivel = nome => {
    const ids = [...new Set(meses.flatMap(m => m.segmentada?.[nome].map(u => u.id) ?? []))].sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true }));
    return ids.map(id => apurarSegmento(id, new Map(meses.map(m => [m.mes, m.segmentada?.[nome].find(u => u.id === id)])), doTrimestre, regras));
  };
  const supervisoes = nivel("supervisoes");
  const chave = u => [u.pontos ?? -1, u.volume.pct ?? -1];
  const posicoes = new Map(supervisoes.filter(u => u.bateu).sort((a, b) => chave(b).reduce((r, v, i) => r || v - chave(a)[i], 0)).map((u, i) => [u.id, i + 1]));
  return {
    gerencias: nivel("gerencias").map(u => ({ ...u, disputa: u.id === regra.gerencia })).sort((a, b) => b.disputa - a.disputa),
    supervisoes: supervisoes.map(u => ({ ...u, disputa: true, posicao: posicoes.get(u.id) ?? null, premiado: (posicoes.get(u.id) ?? Infinity) <= regra.posicoes_premiadas })),
    rotas: nivel("rotas").map(u => ({ ...u, disputa: false })),
  };
}

const somarTodos = vs => (vs.length && temDado(...vs) ? vs.reduce((a, b) => a + b, 0) : null);

/** Linha de total de um recorte da Segmentada: soma metas e realizados. Não pontua. */
export function totalizarSegmentada(id, unidades, doTrimestre, regras) {
  const somar = blocos => ({ meta: somarTodos(blocos.map(b => b?.meta ?? null)), realizado: somarTodos(blocos.map(b => b?.realizado ?? null)) });
  const blocos = new Map(doTrimestre.map(mes => {
    const bs = unidades.map(u => u.blocos.get(mes)).filter(Boolean);
    return [mes, bs.length ? { volume_refri: somar(bs.map(b => b.volume_refri)), pilares: Object.fromEntries(Object.keys(regras.segmentada.pilares).map(p => [p, somar(bs.map(b => b.pilares[p]))])) } : undefined];
  }));
  return { ...apurarSegmento(id, blocos, doTrimestre, regras), bateu: null, total: true };
}

/** `blocos`: Map de mês para { volume_refri, pilares }, como na API. */
function apurarSegmento(id, blocos, doTrimestre, regras) {
  const regra = regras.segmentada, pilares = Object.keys(regra.pilares), teto = maximoInstalacao(regras);
  const volume = bs => {
    const p = pct(somarTodos(bs.map(b => b.volume_refri?.realizado)), somarTodos(bs.map(b => b.volume_refri?.meta)));
    return { pct: p, ok: gatilho(p, regra.volume_pct) };
  };
  const porMes = Object.fromEntries(doTrimestre.map(mes => {
    const b = blocos.get(mes);
    const partes = Object.fromEntries(pilares.map(p => {
      const { meta = null, realizado = null } = b?.pilares?.[p] ?? {}, atingimento = pct(realizado, meta);
      return [p, { meta, realizado, dif: temDado(meta, realizado) ? realizado - meta : null, pct: atingimento,
                   faixa: temDado(atingimento) ? faixa(atingimento, regras.instalacao.faixas) : null, pontos: pontosInstalacao(atingimento, regras.instalacao) }];
    }));
    const conhecidos = pilares.map(p => partes[p].pontos).filter(p => p != null);
    return [mes, { pilares: partes, volume: volume(b ? [b] : []), pontos: conhecidos.length ? conhecidos.reduce((a, c) => a + c, 0) : null, faltam: pilares.length - conhecidos.length }];
  }));
  const lista = Object.values(porMes), faltam = lista.reduce((t, m) => t + m.faltam, 0);
  const pontos = faltam === pilares.length * doTrimestre.length ? null : lista.reduce((t, m) => t + (m.pontos ?? 0), 0);
  const refri = volume([...blocos.values()].filter(Boolean));
  const pontuacao = atinge(pontos ?? 0, regra.pontos_min) ? true : atinge((pontos ?? 0) + faltam * teto, regra.pontos_min) ? null : false;
  const condicoes = { pontuacao, volume: faltam === 0 ? refri.ok : null };
  const { gerencia = null, supervisao = null } = [...blocos.values()].findLast(Boolean) ?? {};
  return { id, gerencia, supervisao, blocos, meses: porMes, volume: refri, pontos, completo: faltam === 0, condicoes, bateu: juntar(Object.values(condicoes)) };
}
