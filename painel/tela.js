// tela.js: só mostra. Pontos, gatilhos, status e ranking vêm de motor.js; números de regra, de regras.json.
import { apurarMes, apurarInvasao, apurarParque, apurarSegmentada, apurarTrimestre, juntarInvasao, maximoPontos, maximoSegmentada, paraExibir, pct, primeiroMes, totalizarApuradas, totalizarInvasao, totalizarSegmentada, truncar } from "./motor.js";

const API = "../api/v1/", EXEMPLOS = "../exemplos/v1/";
const POR_PAGINA = 12;                       // linhas que cabem na janela maximizada de um notebook
const ABAS = ["gerencia", "supervisao", "rota", "segmentada", "ranking", "regras", "parque", "invasao"];
const NIVEIS = ["gerencia", "supervisao", "rota", "segmentada"];       // abas que têm visão mensal
const NIVEIS_SEG = {
  gc: { botao: "GC", rotulo: "GC", chave: "gerencias", nome: "gerência" },
  sv: { botao: "SV", rotulo: "Supervisão", chave: "supervisoes", nome: "supervisões" },
  rota: { botao: "Rota", rotulo: "Rota", chave: "rotas", nome: "rotas" },
};
const PREMIADOS = { gerencias_agrupadas: "GC", gm_sm: "GM / SM", supervisoes_mistas: "Supervisão Mista" };
const CONDICOES = { pontuacao: "pontuação mínima", volume: "Volume Refri", cpi: "CPI" };
const FORMULAS = { sac: "SAC", apresentacao: "Apresentação" };

const $ = id => document.getElementById(id);
const E = { regras: null, dados: null, apurado: null, indice: null, meses: {}, mes: null, previa: false, parque: null, segmentada: null, nivelSeg: "gc", invasao: {}, mesInvasao: "", base: API, aba: "gerencia", gerencia: "", supervisao: "", busca: "", pagina: 1, pedido: 0 };

const numero = (v, casas = 0) => {
  const t = truncar(v, casas);
  return t == null ? "–" : t.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas }).replace("-", "−");
};
// A meta do Datasphere, até dezembro de 2026, tem decimais; a do incentivo é inteira
const quantidade = v => numero(v, v == null || Number.isInteger(v) ? 0 : 2);
const percentual = v => (v == null ? "–" : numero(v, 2) + "%");
const pontos = v => (v == null ? "–" : numero(v, Number.isInteger(truncar(v, 1)) ? 0 : 1));

function el(tag, attrs = {}, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null && v !== false) e.setAttribute(k, v === true ? "" : v);
  e.append(...filhos.filter(f => f != null));
  return e;
}
const selo = (texto, classe) => (texto === "–" ? texto : el("span", { class: `selo ${classe ?? ""}` }, texto));
const seloGatilho = (valor, ok) => selo(percentual(valor), ok == null ? "" : ok ? "bateu" : "falta");

// "Bateu" só no trimestre, que é o que vale. O mês mostra se a unidade está no caminho.
const seloSituacao = ok => selo(ok == null ? "Pendente" : E.mes ? (ok ? "✓ Está no jogo" : "Ainda não") : ok ? "✓ Bateu!" : "Não bateu", ok == null ? "" : ok ? "bateu" : "falta");
// Cor da faixa alcançada: a mesma no % e nos pontos. Na Lista Foco são só duas, e os pontos podem ficar
// zerados mesmo com a meta batida, quando a regra exige o mínimo de instalação.
const corInstalacao = u => (u.instalacao.faixa == null ? "" : `f${u.instalacao.faixa}`);
const seloPontos = (v, cor) => selo(pontos(v), `pts ${cor}`);      // fundo cheio; o % usa a mesma cor, transparente
const corSimNao = ok => (ok == null ? "" : ok ? "bateu" : "falta");

/** Fórmulas do CPI na tela: só a oficial, ou todas enquanto a regra está pendente. */
const formulas = () => {
  const oficial = E.regras.gatilhos.cpi_formula;
  return oficial ? [["CPI", oficial]] : Object.entries(FORMULAS).map(([f, nome]) => [`CPI ${nome}`, f]);
};

/** O que a aba mostra: o trimestre, que é o que vale para pontos e ranking, ou um mês, para acompanhar. */
const visao = () => (E.mes ? E.meses[E.mes] : { dados: E.dados, apurado: E.apurado });
const total = (nome, lista) => totalizarApuradas("Total", visao().dados[nome], lista, E.regras);
const comMarca = (valor, marca) => (marca ? el("span", {}, valor, el("small", { class: "marca" }, marca)) : valor);

// Cada bloco: [título, classe, colunas]. Cada coluna: [rótulo, valor(unidade), classe da célula(unidade)].
// Os pontos do mês recomeçam a cada mês e não se somam: valem os do trimestre, com a régua sobre o total dos três meses.
// Antes do incentivo não há pontos.
const blocos = () => todosBlocos().map(([titulo, classe, colunas]) => [titulo, classe, colunas.filter(([t]) => !E.previa || t !== "Pts")])
  .filter(([, , colunas]) => colunas.length);
const todosBlocos = () => [
  ["Gatilhos", "volume", [
    ["Vol. Refri", u => seloGatilho(u.volume.pct, u.gatilhos.volume)],
    ...formulas().map(([nome, f]) => [nome, u => seloGatilho(u.cpi[f], u.gatilhos.cpi)])]],
  ["Instalação líquida", "instalacao", [
    ["Meta", u => quantidade(u.instalacao.meta)],
    ["Real", u => numero(u.instalacao.liquida), u => u.instalacao.liquida < 0 && "negativo"],
    ["Dif", u => quantidade(u.instalacao.dif), u => u.instalacao.dif < 0 && "negativo"],
    ["%", u => selo(percentual(u.instalacao.pct), corInstalacao(u))],
    ["Pts", u => seloPontos(u.pontos.instalacao, corInstalacao(u))]]],
  ["Lista Foco", "lista", [
    ["Meta", u => comMarca(numero(u.lista.meta), u.lista.curta && "curta")],
    ["Real", u => numero(u.lista.realizado)],
    ["Dif", u => numero(u.lista.dif), u => u.lista.dif < 0 && "negativo"],
    ["%", u => selo(percentual(u.lista.pct), corSimNao(u.lista.cumprida))],
    ["Pts", u => seloPontos(u.pontos.lista, corSimNao(u.pontos.lista == null ? null : u.pontos.lista > 0))]]],
  ...(E.aba === "rota" || E.previa ? [] : [["Invasão", "cpi", [         // só a liderança recebe esses pontos
    ["Pesq.", u => selo(percentual(u.invasao?.pctPesquisa), corSimNao(u.invasao?.condicoes.pesquisa))],
    ["Sem inv.", u => selo(percentual(u.invasao?.pctLivre), corSimNao(u.invasao?.condicoes.invasao))],
    ["Pts", u => seloPontos(u.pontos.invasao, corSimNao(u.invasao?.bateu))]]]]),
  ["Total", "pontos", [["Pts", u => pontos(u.pontos.total)]]],
  [E.mes ? "Status do mês" : "Status", "status", [[null, u => seloSituacao(u.bateu)]]],        // sem rótulo: o título ocupa as duas linhas
];

/** Combate à invasão: "Bateu" ou "Não bateu" também com o mês aberto; o topo diz se o mês está em andamento. */
const seloInvasao = ok => selo(ok == null ? "Sem dado" : ok ? "✓ Bateu!" : "Não bateu", ok == null ? "" : ok ? "bateu" : "falta");
// Vale por rota: a linha de total não tem status.
const blocosInvasao = [
  ["Geladeiras pesquisadas", "cpi", [
    ["Ativas", u => numero(u.ativas)],
    ["Meta", u => numero(u.meta)],
    ["Real", u => numero(u.pesquisadas)],
    ["Dif", u => numero(u.dif), u => u.dif < 0 && "negativo"],
    ["%", u => selo(percentual(u.pctPesquisa), corSimNao(u.condicoes.pesquisa))]]],
  ["Sem invasão", "instalacao", [
    ["Sem invasão", u => numero(u.sem_invasao)],
    ["Invadidas", u => numero(u.invadidas), u => u.invadidas > 0 && "negativo"],
    ["%", u => selo(percentual(u.pctLivre), corSimNao(u.condicoes.invasao))]]],
  ["Status do mês", "status", [[null, u => (u.gerencia ? seloInvasao(u.bateu) : "")]]],
];

/** Parque: quanto cada gerência cresceu sobre as geladeiras de 31/12/2026, acumulado desde janeiro. */
const blocosParque = [
  ["Ponto de partida", "cpi", [["Parque em 31/12/2026", u => numero(u.parque)]]],
  ["Meta", "meta-total", [[null, u => numero(u.meta)]]],
  ["Movimento acumulado", "instalacao", [
    ["Instaladas", u => numero(u.instaladas)],
    ["Retiradas", u => numero(u.retiradas)],
    ["Saldo", u => numero(u.dif), u => u.dif < 0 && "negativo"],
    ["% crescimento", u => selo(percentual(u.pct), u.dif ? corSimNao(u.dif > 0) : "")]]],
];

/** Segmentada: no mês, o volume de cada pilar; no trimestre, os pontos dos três meses, que se somam. O total não pontua. */
function blocosSegmentada() {
  const cores = ["lista", "meta-seg", "instalacao"], doMes = u => u.meses[E.mes];
  const cor = p => (p.faixa == null ? "" : `f${p.faixa}`), semTotal = f => u => (u.total ? "" : f(u));
  const pilares = Object.entries(E.regras.segmentada.pilares).map(([p, nome], i) => [nome, cores[i], E.mes ? [
    ["Meta", u => numero(doMes(u).pilares[p].meta)],
    ["Real", u => numero(doMes(u).pilares[p].realizado)],
    ["Dif", u => numero(doMes(u).pilares[p].dif), u => doMes(u).pilares[p].dif < 0 && "negativo"],
    ["%", u => selo(percentual(doMes(u).pilares[p].pct), cor(doMes(u).pilares[p]))],
    ...(E.previa ? [] : [["Pts", semTotal(u => seloPontos(doMes(u).pilares[p].pontos, cor(doMes(u).pilares[p])))]]),
  ] : E.dados.meses.map(m => [nomeMes(m).split("/")[0], semTotal(u => seloPontos(u.meses[m].pilares[p].pontos, cor(u.meses[m].pilares[p])))])]);
  const gatilho = ["Gatilho", "volume", [["Vol. Refri", u => { const v = E.mes ? doMes(u).volume : u.volume; return seloGatilho(v.pct, v.ok); }]]];
  if (E.previa) return [gatilho, ...pilares];
  if (E.mes) return [gatilho, ...pilares, ["Total", "pontos", [["Mês", semTotal(u => pontos(doMes(u).pontos))], ["Trimestre", semTotal(u => pontos(u.pontos))]]]];
  const situacao = u => (u.bateu == null ? selo("Em andamento", "") : seloSituacao(u.bateu));
  return [gatilho, ...pilares, ["Total", "pontos", [["Pts", semTotal(u => pontos(u.pontos))]]],
    ...(E.nivelSeg === "sv" ? [["Posição", "status", [[null, semTotal(u => (u.posicao ? `${u.posicao}º` : "–"))]]]] : []),
    ...(E.nivelSeg === "rota" ? [] : [["Status", "status", [[null, semTotal(situacao)]]]])];
}

function tabela(rotulo, unidades, soma, codigo = u => u.id, BLOCOS = blocos()) {
  const colunas = BLOCOS.flatMap(([, classe, cs]) => cs.map(c => [classe, ...c]));
  const linha = (u, nome, extra) => el("tr", { class: extra ?? (u.bateu ? "bateu" : null) }, el("th", { scope: "row" }, nome),
    ...colunas.map(([bloco, titulo, valor, classe]) => el("td", { class: [bloco, classe?.(u)].filter(Boolean).join(" ") },
      extra && titulo === "Pts" && u.id !== "BAND" ? "" : valor(u))));        // só o total da BAND tem pontuação própria
  return el("table", { class: "niveis", style: `--linhas:${Math.max(unidades.length, POR_PAGINA - 1) + 1}` },
    el("thead", {},
      el("tr", { class: "blocos" }, el("th", {}), ...BLOCOS.map(([t, classe, cs]) => el("th", { class: classe, colspan: cs.length, rowspan: cs[0][0] == null ? 2 : null, scope: cs[0][0] == null ? "col" : "colgroup" }, t))),
      el("tr", { class: "colunas" }, el("th", { scope: "col" }, rotulo), ...colunas.filter(([, t]) => t != null).map(([bloco, t]) => el("th", { class: bloco, scope: "col" }, t)))),
    el("tbody", {}, ...unidades.map(u => linha(u, codigo(u))), ...(soma ? [linha(soma, soma.id, "total")] : [])));
}

/** Páginas mostradas: todas, ou só as pontas e as vizinhas da atual quando são muitas. 0 vira reticências. */
function numeros(n) {
  const todas = Array.from({ length: n }, (_, i) => i + 1);
  if (n <= 9) return todas;
  const visiveis = todas.filter(i => i === 1 || i === n || Math.abs(i - E.pagina) <= 1);
  return visiveis.flatMap((i, k) => (k && i - visiveis[k - 1] > 1 ? [0, i] : [i]));
}

/** Corta a lista na página atual e monta os botões. Sem botões quando tudo cabe em uma página. */
function paginar(lista, nome) {
  const n = Math.max(1, Math.ceil(lista.length / POR_PAGINA));
  E.pagina = Math.min(E.pagina, n);
  const inicio = (E.pagina - 1) * POR_PAGINA, parte = lista.slice(inicio, inicio + POR_PAGINA);
  $("paginas").hidden = false;
  $("contagem").textContent = lista.length ? `${inicio + 1} a ${inicio + parte.length} de ${lista.length} ${nome}` : `Nenhuma linha em ${nome}`;
  const botao = (texto, destino, attrs) => {
    const b = el("button", { type: "button", ...attrs }, texto);
    b.onclick = () => { E.pagina = destino; desenhar(); };
    return b;
  };
  $("botoes").replaceChildren(...(n === 1 ? [] : [
    botao("‹", E.pagina - 1, { "aria-label": "Página anterior", disabled: E.pagina === 1 }),
    ...numeros(n).map(i => (i ? botao(String(i), i, { "aria-current": i === E.pagina ? "page" : null }) : el("span", {}, "…"))),
    botao("›", E.pagina + 1, { "aria-label": "Próxima página", disabled: E.pagina === n })]));
  return parte;
}

const naRota = u => (!E.gerencia || u.gerencia === E.gerencia) && (!E.supervisao || u.supervisao === E.supervisao) && u.id.toUpperCase().includes(E.busca);

const TELAS = {
  rota() {
    // As segmentadas têm aba própria; aqui ficam só as da Mista
    const segmentadas = new Set(E.segmentada ? E.dados.rotas.filter(r => r.segmentada).map(r => r.id) : []);
    const rotas = visao().apurado.rotas.filter(r => !segmentadas.has(r.id));
    if (!rotas.length) {
      $("paginas").hidden = true;
      return el("p", {}, "Os dados por rota ainda não foram publicados.");
    }
    const doFiltro = naRota;
    const lista = rotas.filter(doFiltro);
    if (!lista.length) {
      $("paginas").hidden = true;
      return el("p", { class: "vazio" }, `Nenhuma rota com “${E.busca}” nos filtros escolhidos.`);
    }
    return tabela("Rota", paginar(lista, "rotas"), total("rotas", lista));
  },
  gerencia() {
    const ordem = E.dados.gerencias_agrupadas.map(u => u.id);
    const { apurado } = visao();
    const lista = [...apurado.gerencias_agrupadas].sort((a, b) => ordem.indexOf(a.id) - ordem.indexOf(b.id));
    return tabela("GC", paginar(lista, "gerências"), apurado.total);
  },
  supervisao() {
    const doFiltro = u => !E.gerencia || u.gerencia === E.gerencia;
    const lista = visao().apurado.supervisoes_mistas.filter(doFiltro).sort((a, b) => a.id.localeCompare(b.id));
    return tabela("Supervisão", paginar(lista, "supervisões"), total("supervisoes_mistas", lista), u => `SV.${u.id}`);
  },
  parque() {
    return tabela("GC", paginar(E.parque.unidades, "gerências"), E.parque.total, undefined, blocosParque);
  },
  segmentada() {
    const nivel = NIVEIS_SEG[E.nivelSeg], lista = E.segmentada[nivel.chave].filter(E.nivelSeg === "rota" ? naRota : u => E.nivelSeg === "gc" || !E.gerencia || u.gerencia === E.gerencia);
    if (!lista.length) {
      $("paginas").hidden = true;
      return el("p", { class: "vazio" }, `Nenhum resultado em ${nivel.nome} com os filtros escolhidos.`);
    }
    const linha = u => ({ ...u, bateu: E.mes || !u.disputa ? null : u.bateu });       // só é pintado no trimestre quem disputa
    return tabela(nivel.rotulo, paginar(lista.map(linha), nivel.nome), E.nivelSeg === "gc" ? null : totalizarSegmentada("Total", lista, E.dados.meses, E.regras), u => (E.nivelSeg === "sv" ? `SV.${u.id}` : u.id), blocosSegmentada());
  },
  invasao() {
    if (!E.mesInvasao) {
      $("paginas").hidden = true;
      return el("p", { class: "vazio" }, "Nenhuma pesquisa enviada até agora.");
    }
    const lista = apurarInvasao(E.invasao[E.mesInvasao], E.regras).filter(naRota);
    if (!lista.length) {
      $("paginas").hidden = true;
      return el("p", { class: "vazio" }, "Nenhuma rota nos filtros escolhidos.");
    }
    return tabela("Rota", paginar(lista, "rotas"), totalizarInvasao("Total", lista, E.regras), undefined, blocosInvasao);
  },
  ranking() {
    const premiadas = E.regras.posicoes_premiadas.gerencias_agrupadas, maximo = maximoPontos(E.regras);
    const lista = paraExibir(E.apurado.gerencias_agrupadas), oficial = lista.some(u => u.posicao);
    const podio = lista.slice(0, 3).filter(u => u.status === "premiado"), resto = lista.slice(podio.length);
    const barra = u => el("div", { class: "barra-pontos", "aria-hidden": "true" },
      el("i", { class: "b-instalacao", style: `width:${pct(u.pontos.instalacao, maximo) ?? 0}%` }),
      el("i", { class: "b-lista", style: `width:${pct(u.pontos.lista, maximo) ?? 0}%` }),
      el("i", { class: "b-invasao", style: `width:${pct(u.pontos.invasao, maximo) ?? 0}%` }));
    const parte = (p, nome) => (p == null ? `${nome} sem dado` : `${pontos(p)} de ${nome}`);
    const partes = u => `${parte(u.pontos.instalacao, "instalação")} + ${parte(u.pontos.lista, "Lista Foco")}${u.pontos.invasao == null ? "" : ` + ${parte(u.pontos.invasao, "invasão")}`}`;
    const cpis = u => formulas().map(([nome, f]) => [nome, seloGatilho(u.cpi[f], u.gatilhos.cpi)]);
    const cartao = u => el("li", { class: `lugar-${u.posicao}` },
      el("span", { class: "lugar" }, `${u.posicao}º`),
      el("div", { class: "quem" }, el("b", {}, u.id), el("small", {}, partes(u)), barra(u)),
      el("div", { class: "total-pontos" }, el("b", {}, pontos(u.pontos.total)), el("small", {}, "pontos")),
      el("div", { class: "gatilhos" }, ...[["Volume Refri", seloGatilho(u.volume.pct, u.gatilhos.volume)], ...cpis(u)]
        .map(([nome, valor]) => el("span", {}, nome, " ", valor))));
    const situacao = u => {
      if (u.status === "premiado") return selo("Em posição premiada", "bateu");
      if (u.status === "fora") return selo("Fora da premiação", "f2");
      if (u.status === "pendente") return selo("Regra ou dado pendente", "");
      const falta = Object.keys(CONDICOES).filter(c => u.condicoes[c] === false).map(c => CONDICOES[c]);
      return selo(`Falta ${falta.join(", ").replace(/, ([^,]*)$/, " e $1")}`, "falta");
    };
    const colunas = ["Posição", "GC", "Pontos", "Composição", "Volume Refri", ...formulas().map(([nome]) => nome), "Status"];
    const linha = u => el("tr", { class: u.status },
      el("td", { class: u.posicao ? "oficial" : null }, u.posicao ? `${u.posicao}º` : u.linha),
      el("th", { scope: "row" }, u.id),
      el("td", { class: "total-linha" }, pontos(u.pontos.total)),
      el("td", { class: "composicao" }, barra(u), el("small", {}, partes(u))),
      el("td", {}, seloGatilho(u.volume.pct, u.gatilhos.volume)),
      ...cpis(u).map(([, valor]) => el("td", {}, valor)),
      el("td", {}, situacao(u)));
    const faixa = texto => el("tr", { class: "divisa" }, el("th", { colspan: colunas.length, scope: "rowgroup" }, texto));
    const pagina = paginar(resto, podio.length ? "gerências abaixo do pódio" : "gerências");
    $("paginas").hidden = resto.length <= POR_PAGINA;
    const dentro = pagina.filter(u => u.status === "premiado"), fora = pagina.filter(u => u.status !== "premiado");
    return el("div", { class: "ranking" },
      el("p", { class: "legenda" },
        el("span", {}, oficial ? `Os ${premiadas} primeiros entre os que bateram ficam em posição premiada.`
          : "Ainda sem posição oficial: há regra ou dado pendente. A ordem abaixo é só pelos pontos."),
        el("span", {}, el("i", { class: "b-instalacao" }), "Instalação líquida"),
        el("span", {}, el("i", { class: "b-lista" }), "Lista Foco"),
        el("span", {}, el("i", { class: "b-invasao" }), "Invasão")),
      podio.length ? el("ol", { class: "podio", "aria-label": "Primeiras posições" }, ...podio.map(cartao)) : null,
      el("div", { class: "rolagem" }, el("table", {},
        el("thead", {}, el("tr", { class: "colunas" }, ...colunas.map(c => el("th", { scope: "col" }, c)))),
        el("tbody", {}, ...(dentro.length ? [faixa("Também em posição premiada"), ...dentro.map(linha)] : []),
          ...(oficial && fora.length ? [faixa("Fora da premiação até aqui")] : []), ...fora.map(linha)))));
  },
  regras() {
    $("paginas").hidden = true;
    const r = E.regras, fs = r.instalacao.faixas;
    const textoFaixa = (f, i) => (fs[i + 1] ? `De ${f.de_pct}% até menos de ${fs[i + 1].de_pct}%` : `${f.de_pct}% ou mais`);
    const valorFaixa = f => (f.pontos_por_pp ? `${f.pontos}, mais ${f.pontos_por_pp} por ponto percentual completo` : String(f.pontos));
    const linhas = pares => el("ul", { class: "linhas" }, ...pares.map(([a, b, cor]) => el("li", {}, el("span", {}, a), el("b", { class: cor && `selo ${cor}` }, b))));
    return el("div", { class: "regras" },
      el("div", {},
        el("h2", {}, "Pontos de instalação líquida"),
        linhas([[`Abaixo de ${fs[0].de_pct}% da meta`, "0", "f-1"], ...fs.map((f, i) => [textoFaixa(f, i), valorFaixa(f), `f${i}`])]),
        linhas([["Pontos do mês", "recomeçam a cada mês e não se somam"], ["Pontos do trimestre", "são os que valem, sobre o total dos três meses"]]),
        el("h2", {}, "Lista Foco"),
        linhas([["Meta", `${r.lista_foco.de_pct}% da meta de instalação`], ["Real", "instalação líquida em clientes da lista"],
          ["Mês a mês", "o que faltou já vem somado na meta seguinte"], ["Cumpriu a meta", `+${r.lista_foco.pontos}`, "bateu"],
          ["Lista curta, não chega à meta", `+${r.lista_foco.pontos} automáticos`, "bateu"]]),
        el("h2", {}, "Gatilhos"),
        linhas([["Volume Refri", `mínimo de ${r.gatilhos.volume_pct}%`],
          ["CPI", `mínimo de ${r.gatilhos.cpi_pct}%`],
          ["Pontuação", `mínimo de ${r.gatilhos.pontos_min} pontos no trimestre`],
          ["Fórmula do CPI", FORMULAS[r.gatilhos.cpi_formula] ?? "pendente"]]),
        el("h2", {}, "Status"),
        linhas([["Bateu! (trimestre)", "cumpriu os três gatilhos"], ["Está no jogo (mês)", "mesmos critérios, com as metas do mês"], ["Premiação", "só para quem bateu"]]),
        ...(E.previa && !E.mesInvasao ? [] : [el("h2", {}, "Combate à invasão"),
          linhas([["Pesquisadas", `mínimo de ${r.invasao.pesquisada_pct}% das geladeiras ativas`], ["Sem invasão", `mínimo de ${r.invasao.sem_invasao_pct}% das pesquisadas`],
            ["SV, GC e GM/SM que cumprem os dois no trimestre", `+${r.invasao.pontos}`, "bateu"], ["Máximo do trimestre", `${maximoPontos(r)} pontos`]])]),
        ...(E.segmentada ? [el("h2", {}, "Segmentada"),
          linhas([["Pilares", `volume de ${Object.values(r.segmentada.pilares).join(", ")}, cada um com a régua acima`], ["Pontos", "apurados mês a mês; os três meses se somam"],
            ["Volume Refri no trimestre", `mínimo de ${r.segmentada.volume_pct}%`], ["Pontuação no trimestre", `mínimo de ${r.segmentada.pontos_min} de ${numero(maximoSegmentada(r))}`],
            ["GC", `só a ${r.segmentada.gerencia}`], ["Supervisão", "soma todas as rotas dela"],
            ["Premiação", `${r.segmentada.posicoes_premiadas} primeiras supervisões; a GC ${r.segmentada.gerencia}, se bater`]])] : []),
        el("h2", {}, "Parque"),
        linhas([["Meta", "total de instalação líquida do incentivo, de janeiro a setembro"], ["Saldo", "instaladas menos retiradas, desde janeiro"], ["% crescimento", "Saldo sobre o parque de 31/12/2026"]]),
        el("h2", {}, "Posições premiadas no trimestre"),
        linhas(Object.entries(PREMIADOS).map(([k, nome]) => [nome, `${r.posicoes_premiadas[k]} primeiros`])),
        linhas([["Desempate", "CPI, depois % de volume"]])),
      el("div", {},
        el("h2", {}, "Regras e dados pendentes", el("small", {}, `versão ${r.versao}, ${r.data}`)),
        el("ul", {}, ...r.pendencias.map(p => el("li", {}, el("b", {}, p.titulo + ": "), el("span", {}, p.texto)))),
        el("h2", {}, "Administração"),
        el("p", {}, el("a", { href: "envio.html" }, "Enviar pesquisa do Combate à invasão"))));
  },
};

function desenhar() {
  for (const a of ABAS) {
    $(`aba-${a}`).setAttribute("aria-selected", a === E.aba);
    $(`aba-${a}`).tabIndex = a === E.aba ? 0 : -1;
  }
  $("painel").setAttribute("aria-labelledby", `aba-${E.aba}`);
  const naSeg = E.aba === "segmentada" && E.nivelSeg;
  const porRota = E.aba === "rota" || naSeg === "rota" || (E.aba === "invasao" && Boolean(E.mesInvasao));
  $("campo-gerencia").hidden = !porRota && E.aba !== "supervisao" && naSeg !== "sv";
  $("campo-supervisao").hidden = !porRota;
  $("campo-busca").hidden = !porRota;
  const escolhido = naSeg === "gc" ? `GC ${E.regras.segmentada.gerencia}` : $("campo-gerencia").hidden ? "Todos os GCs, sem AT"
    : (porRota && E.supervisao && `SV.${E.supervisao}`) || E.gerencia || `Supervisões ${naSeg ? "segmentadas" : "mistas"}, todas`;
  $("campo-visao").hidden = !porRota && !NIVEIS.includes(E.aba);
  $("campo-nivel").hidden = !naSeg;
  if (naSeg) montarNivel();
  montarVisao();
  $("filtro").textContent = porRota && E.busca ? `${escolhido}, rota “${E.busca}”` : escolhido;
  $("painel").replaceChildren(TELAS[E.aba]());
}

/** GC, SV e Rota dentro da Segmentada. */
function montarNivel() {
  $("campo-nivel").replaceChildren(...Object.entries(NIVEIS_SEG).map(([n, { botao }]) => {
    const b = el("button", { type: "button", "aria-pressed": String(n === E.nivelSeg) }, botao);
    b.onclick = () => { E.nivelSeg = n; E.pagina = 1; montarFiltros(); desenhar(); [...$("campo-nivel").children].find(x => x.getAttribute("aria-pressed") === "true").focus(); };
    return b;
  }));
}

/** Botões dos meses e, por último, Trimestre. O painel abre no mês mais recente com leitura. O mês sem arquivo fica desabilitado. */
function montarVisao() {
  const mensal = E.mes && NIVEIS.includes(E.aba), parcial = E.dados.ate_mes !== E.dados.meses.at(-1);
  $("situacao").textContent = E.previa ? `Mês de ${nomeMes(E.dados.ate_mes)}, antes do incentivo`
    : mensal ? `Mês de ${nomeMes(E.mes)}, ${E.aba === "segmentada" ? "soma no trimestre" : "só acompanhamento"}`
    : `Prévia até ${nomeMes(E.dados.ate_mes)}${parcial ? ", meta do trimestre inteiro" : ""}`;
  if (E.aba === "parque") {
    const de = MESES[primeiroMes(E.regras).slice(4) - 1], aberto = E.indice.pendencias?.some(p => p.id === "parque");
    $("situacao").textContent = E.parque.previa ? "Prévia: o parque trava na leitura de 31/12/2026"
      : `Acumulado de ${de} a ${nomeMes(E.dados.ate_mes)}${aberto && !E.dados.simulado ? ", parque de 31/12 não travado" : ""}`;
  }
  // O combate à invasão só tem visão mensal, com mês próprio: não muda o período escolhido nas outras abas
  const naInvasao = E.aba === "invasao" && Boolean(E.mesInvasao), campo = naInvasao ? "mesInvasao" : "mes", comDado = naInvasao ? E.invasao : E.meses;
  if (naInvasao) $("situacao").textContent = `Mês de ${nomeMes(E.mesInvasao)}, ${E.invasao[E.mesInvasao].encerrado ? "encerrado" : "em andamento"}`;
  const opcoes = [...E.dados.meses.map(m => [m, nomeMes(m).split("/")[0]]), ...(naInvasao || E.previa ? [] : [["", "Trimestre"]])];
  $("campo-visao").replaceChildren(...opcoes.map(([m, rotulo]) => {
    const b = el("button", { type: "button", "aria-pressed": String(m === E[campo]), disabled: Boolean(m) && !comDado[m] }, rotulo);
    b.onclick = () => { E[campo] = m; desenhar(); [...$("campo-visao").children].find(x => x.getAttribute("aria-pressed") === "true").focus(); };
    return b;
  }));
}

/** Monta os dois filtros. A supervisão só oferece as da gerência escolhida. */
function montarFiltros() {
  const opcoes = (id, lista, rotulo = x => x) => {
    if (!lista.includes(E[id])) E[id] = "";
    $(id).replaceChildren(el("option", { value: "" }, "Todas"),
      ...lista.map(v => el("option", { value: v, selected: v === E[id] }, rotulo(v))));
  };
  // Na rota, as supervisões saem da própria lista: há rota mista em supervisão segmentada, e o contrário
  const dasRotas = rotas => [...new Map(rotas.map(r => [r.supervisao, { id: r.supervisao, gerencia: r.gerencia }])).values()].sort((a, b) => a.id.localeCompare(b.id));
  const svs = E.aba !== "segmentada" ? (E.aba === "supervisao" || !E.dados.rotas.length ? E.dados.supervisoes_mistas : dasRotas(E.dados.rotas))
    : E.nivelSeg === "rota" ? dasRotas(E.segmentada.rotas) : E.segmentada.supervisoes;
  opcoes("gerencia", [...new Set(svs.map(s => s.gerencia))].sort());
  opcoes("supervisao", svs.filter(s => !E.gerencia || s.gerencia === E.gerencia).map(s => s.id), v => `SV.${v}`);
}

function abrir(aba) { E.aba = aba; E.pagina = 1; montarFiltros(); desenhar(); }

async function ler(url) {
  const r = await fetch(url, { cache: "no-cache" });
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.json();
}

const nomeTrimestre = id => `${id.slice(5)}º trimestre de ${id.slice(0, 4)}`;
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const nomeMes = m => `${MESES[m.slice(4) - 1]}/${m.slice(0, 4)}`;
const dataHora = iso => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }).replace(",", "");

async function carregar() {
  const pedido = ++E.pedido;
  const dados = await ler(`${E.base}trimestres/${$("periodo").value}.json`);
  const publicados = dados.meses.filter(m => m <= dados.ate_mes && E.indice.meses.includes(m));
  const meses = await Promise.all(publicados.map(m => ler(`${E.base}meses/${m}.json`)));
  // Índice próprio, porque a pesquisa chega por outro caminho. Só entra mês que já tem a base de geladeiras.
  const { meses: comPesquisa } = await ler(`${E.base}invasao/index.json`);
  const invasao = await Promise.all(meses.filter(m => comPesquisa.includes(m.mes)).map(async m => juntarInvasao(await ler(`${E.base}invasao/${m.mes}.json`), m)));
  // O parque acumula desde o começo do incentivo: lê também os meses dos trimestres anteriores
  const antes = E.indice.meses.filter(m => m >= primeiroMes(E.regras) && m < dados.meses[0]);
  const anteriores = await Promise.all(antes.map(m => ler(`${E.base}meses/${m}.json`)));
  if (pedido !== E.pedido) return;                    // outra escolha foi feita enquanto lia
  E.meses = Object.fromEntries(meses.map((m, i) => [m.mes, { dados: m, apurado: E.previa ? apurarMes([m], { ...dados, meses: [m.mes] }, E.regras) : apurarMes(meses.slice(0, i + 1), dados, E.regras, invasao.find(x => x.mes === m.mes)?.rotas ?? null) }]));
  if (E.mes == null || (E.mes && !E.meses[E.mes])) E.mes = meses.at(-1)?.mes ?? "";      // abre no mês mais recente, com a meta dele
  E.invasao = Object.fromEntries(invasao.map(m => [m.mes, m]));
  if (!E.invasao[E.mesInvasao]) E.mesInvasao = invasao.at(-1)?.mes ?? "";
  E.parque = apurarParque([...anteriores, ...meses], E.regras);
  E.segmentada = meses.some(m => m.segmentada) ? apurarSegmentada(meses, dados.meses, E.regras) : null;
  $("aba-segmentada").hidden = !E.segmentada;
  if (!E.segmentada && E.aba === "segmentada") E.aba = "gerencia";
  $("aba-ranking").hidden = E.previa;                 // antes do incentivo não há pontos nem posição
  E.dados = dados;
  E.apurado = apurarTrimestre(dados, E.regras, invasao.length ? invasao.flatMap(m => m.rotas) : null);
  E.pagina = 1;
  const corte = dataHora(dados.atualizado_em);
  $("corte").textContent = dados.simulado ? "Fictício" : corte;
  $("aviso").hidden = !dados.simulado && dados.comodato_validado;
  $("aviso").textContent = dados.simulado
    ? "DEMONSTRAÇÃO COM DADOS FICTÍCIOS"
    : "INSTALAÇÃO E CPI EM CONFERÊNCIA. NÃO DIVULGAR";
  $("rodape").textContent = dados.simulado ? "Origem: arquivo de exemplo da API, com realizados fictícios. Só as metas de instalação são reais."
    : `Origem: SAP Datasphere, pela API da Missão Zero Grau. Corte: ${corte}.`;
  montarFiltros();
  desenhar();
}

function falhar(erro) {
  console.error(erro);
  $("painel").replaceChildren(el("p", {}, "Não foi possível carregar os dados. Recarregue a página; se continuar, confira se a API foi gerada."));
  $("paginas").hidden = true;
}

async function iniciar() {
  const [regras, indice] = await Promise.all([ler("regras.json"), ler(API + "index.json")]);
  E.regras = regras;
  E.indice = indice;
  let periodos = indice.trimestres.filter(t => t >= regras.primeiro_trimestre);
  if (location.search === "?demo") {                  // demonstração com dados fictícios, só para ver o layout
    E.base = EXEMPLOS;
    E.indice = await ler(EXEMPLOS + "index.json");
    periodos = E.indice.trimestres;
  } else if (!periodos.length) {                      // antes de 2027: a leitura real mais recente, só no mês
    E.previa = true;
    periodos = indice.trimestres.slice(-1);
  }
  $("periodo").replaceChildren(...periodos.map((t, i) => el("option", { value: t, selected: i === periodos.length - 1 }, nomeTrimestre(t))));
  await carregar();
}

ABAS.forEach(a => {
  $(`aba-${a}`).onclick = () => E.apurado && abrir(a);
  $(`aba-${a}`).onkeydown = e => {
    const passo = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!passo || !E.apurado) return;
    const visiveis = ABAS.filter(x => !$(`aba-${x}`).hidden);
    const destino = visiveis[(visiveis.indexOf(a) + passo + visiveis.length) % visiveis.length];
    abrir(destino);
    $(`aba-${destino}`).focus();
  };
});
$("periodo").onchange = () => { E.mes = null; carregar().catch(falhar); };
for (const id of ["gerencia", "supervisao"]) {
  $(id).onchange = e => { E[id] = e.target.value; E.pagina = 1; montarFiltros(); desenhar(); };
}
$("busca").oninput = e => { E.busca = e.target.value.trim().toUpperCase(); E.pagina = 1; if (E.apurado) desenhar(); };
iniciar().catch(falhar);
