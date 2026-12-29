// tela.js: só mostra. Pontos, gatilhos, status e ranking vêm de motor.js; números de regra, de regras.json.
import { apurarTrimestre, totalizar, truncar } from "./motor.js";

const API = "../api/v1/", EXEMPLOS = "../exemplos/v1/";
const POR_PAGINA = 15;                       // linhas que cabem na janela maximizada de um notebook
const ABAS = ["rota", "supervisao", "gerencia", "ranking", "regras"];
const STATUS = { premiado: "Em posição premiada", fora: "Bateu os gatilhos", nao: "–", pendente: "Regra ou dado pendente" };
const PREMIADOS = { gerencias_agrupadas: "GC", gm_sm: "GM / SM", supervisoes_mistas: "Supervisão Mista" };
const FORMULAS = { sac: "SAC", apresentacao: "Apresentação" };

const $ = id => document.getElementById(id);
const E = { regras: null, dados: null, apurado: null, base: API, aba: "gerencia", gerencia: "", supervisao: "", pagina: 1, pedido: 0 };

const numero = (v, casas = 0) => {
  const t = truncar(v, casas);
  return t == null ? "–" : t.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas }).replace("-", "−");
};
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

// [rótulo, valor(unidade), classe da célula(unidade)]
const BLOCOS = [
  ["Pilar 1: Instalação líquida", "instalacao", [
    ["Meta", u => numero(u.instalacao.meta)],
    ["Instal.", u => numero(u.instalacao.instalacoes), () => "fraco"],
    ["Retir.", u => numero(u.instalacao.retiradas), () => "fraco"],
    ["Líquida", u => numero(u.instalacao.liquida), u => u.instalacao.liquida < 0 && "negativo"],
    ["Dif", u => numero(u.instalacao.dif), u => u.instalacao.dif < 0 && "negativo"],
    ["%", u => selo(percentual(u.instalacao.pct), `f${u.instalacao.faixa}`)],
    ["Pts", u => pontos(u.pontos.instalacao)]]],
  ["Pilar 2: Lista Foco", "lista", [
    ["%", u => percentual(u.lista.percentual)],
    ["Pts", u => pontos(u.pontos.lista)]]],
  ["Total", "pontos", [["Pts", u => pontos(u.pontos.total)]]],
  ["Gatilho: Volume Refri", "volume", [
    ["Meta", u => numero(u.volume.meta)],
    ["Real", u => numero(u.volume.realizado)],
    ["%", u => seloGatilho(u.volume.pct, u.gatilhos.volume)]]],
  ["Gatilho: CPI", "cpi", [
    ["Base", u => numero(u.cpi.base_instalada)],
    ["V. Zero", u => numero(u.cpi.venda_zero), () => "fraco"],
    ["Perdidas", u => numero(u.cpi.perdidos), () => "fraco"],
    ...Object.keys(FORMULAS).map(f => [f === "sac" ? "SAC" : "Apres.",
      u => seloGatilho(u.cpi[f], E.regras.gatilhos.cpi_formula === f ? u.gatilhos.cpi : null)])]],
];

function tabela(rotulo, unidades, total, codigo = u => u.id) {
  const colunas = BLOCOS.flatMap(([, classe, cs]) => cs.map(c => [classe, ...c]));
  const linha = (u, nome, extra) => el("tr", { class: extra }, el("th", { scope: "row" }, nome),
    ...colunas.map(([bloco, titulo, valor, classe]) => el("td", { class: [bloco, classe?.(u)].filter(Boolean).join(" ") },
      extra && titulo === "Pts" ? "" : valor(u))));        // o total não disputa: não tem pontos
  return el("table", {},
    el("thead", {},
      el("tr", { class: "blocos" }, el("th", {}), ...BLOCOS.map(([t, classe, cs]) => el("th", { class: classe, colspan: cs.length, scope: "colgroup" }, t))),
      el("tr", { class: "colunas" }, el("th", { scope: "col" }, rotulo), ...colunas.map(([, t]) => el("th", { scope: "col" }, t)))),
    el("tbody", {}, ...unidades.map(u => linha(u, codigo(u))), linha(total, total.id, "total")));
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

const TELAS = {
  rota() {
    if (!E.apurado.rotas.length) {
      $("paginas").hidden = true;
      return el("p", {}, "Os dados por rota ainda não foram publicados.");
    }
    const doFiltro = u => (!E.gerencia || u.gerencia === E.gerencia) && (!E.supervisao || u.supervisao === E.supervisao);
    const total = totalizar("Total", E.dados.rotas.filter(doFiltro), E.regras);
    return tabela("Rota", paginar(E.apurado.rotas.filter(doFiltro), "rotas"), total);
  },
  gerencia() {
    const ordem = E.dados.gerencias_agrupadas.map(u => u.id);
    const lista = [...E.apurado.gerencias_agrupadas].sort((a, b) => ordem.indexOf(a.id) - ordem.indexOf(b.id));
    return tabela("GC", paginar(lista, "gerências"), E.apurado.total);
  },
  supervisao() {
    const doFiltro = u => !E.gerencia || u.gerencia === E.gerencia;
    const lista = E.apurado.supervisoes_mistas.filter(doFiltro).sort((a, b) => a.id.localeCompare(b.id));
    const total = totalizar("Total", E.dados.supervisoes_mistas.filter(doFiltro), E.regras);
    return tabela("Supervisão", paginar(lista, "supervisões"), total, u => `SV.${u.id}`);
  },
  ranking() {
    const lista = paginar(E.apurado.gerencias_agrupadas, "gerências");
    const g = ok => (ok == null ? "Pendente" : ok ? selo("Bateu", "bateu") : selo("Ainda não", "falta"));
    const colunas = ["Ordem", "Posição oficial", "GC", "Pts instalação", "Pts Lista Foco", "Total", "Volume Refri", "CPI SAC", "CPI Apresentação", "Gatilho volume", "Gatilho CPI", "Status"];
    return el("table", { class: "ranking" },
      el("thead", {}, el("tr", { class: "colunas" }, ...colunas.map(c => el("th", { scope: "col" }, c)))),
      el("tbody", {}, ...lista.map(u => el("tr", { class: u.status },
        el("td", {}, u.ordem),
        el("td", { class: "oficial" }, u.posicao ? `${u.posicao}º` : "–"),
        el("th", { scope: "row" }, u.id),
        el("td", {}, pontos(u.pontos.instalacao)), el("td", {}, pontos(u.pontos.lista)),
        el("td", { class: "pontos" }, pontos(u.pontos.total)),
        el("td", {}, percentual(u.volume.pct)), el("td", {}, percentual(u.cpi.sac)), el("td", {}, percentual(u.cpi.apresentacao)),
        el("td", {}, g(u.gatilhos.volume)), el("td", {}, g(u.gatilhos.cpi)),
        el("td", {}, u.status === "nao" || u.status === "pendente" ? STATUS[u.status] : selo(STATUS[u.status], u.status === "premiado" ? "bateu" : "f2"))))));
  },
  regras() {
    $("paginas").hidden = true;
    const r = E.regras, fs = r.instalacao.faixas;
    const textoFaixa = (f, i) => (fs[i + 1] ? `De ${f.de_pct}% até menos de ${fs[i + 1].de_pct}%` : `${f.de_pct}% ou mais`);
    const valorFaixa = f => (f.pontos_por_pp ? `${f.pontos}, mais ${f.pontos_por_pp} por ponto percentual` : String(f.pontos));
    const linhas = pares => el("ul", { class: "linhas" }, ...pares.map(([a, b]) => el("li", {}, el("span", {}, a), el("b", {}, b))));
    return el("div", { class: "regras" },
      el("div", {},
        el("h2", {}, "Pontos de instalação líquida"),
        linhas([[`Abaixo de ${fs[0].de_pct}% da meta`, "0"], ...fs.map((f, i) => [textoFaixa(f, i), valorFaixa(f)])]),
        el("h2", {}, "Lista Foco"),
        linhas([[`${r.lista_foco.de_pct}% ou mais das ativadas na lista`, `+${r.lista_foco.pontos}`]]),
        el("h2", {}, "Gatilhos"),
        linhas([["Volume Refri", `mínimo de ${r.gatilhos.volume_pct}%`],
          ["CPI", `mínimo de ${r.gatilhos.cpi_pct}%`],
          ["Fórmula do CPI", FORMULAS[r.gatilhos.cpi_formula] ?? "pendente"]]),
        el("h2", {}, "Posições premiadas no trimestre"),
        linhas(Object.entries(PREMIADOS).map(([k, nome]) => [nome, `${r.posicoes_premiadas[k]} primeiros`])),
        linhas([["Desempate", "CPI, depois % de volume"]])),
      el("div", {},
        el("h2", {}, "Regras e dados pendentes", el("small", {}, `versão ${r.versao}, ${r.data}`)),
        el("ul", {}, ...r.pendencias.map(p => el("li", {}, el("b", {}, p.titulo + ": "), el("span", {}, p.texto))))));
  },
};

function desenhar() {
  for (const a of ABAS) {
    $(`aba-${a}`).setAttribute("aria-selected", a === E.aba);
    $(`aba-${a}`).tabIndex = a === E.aba ? 0 : -1;
  }
  $("painel").setAttribute("aria-labelledby", `aba-${E.aba}`);
  $("campo-gerencia").hidden = !["rota", "supervisao"].includes(E.aba);
  $("campo-supervisao").hidden = E.aba !== "rota";
  $("filtro").textContent = $("campo-gerencia").hidden ? "Todos os GCs, sem AT"
    : (E.aba === "rota" && E.supervisao && `SV.${E.supervisao}`) || E.gerencia || "Supervisões mistas, todas";
  $("painel").replaceChildren(TELAS[E.aba]());
}

/** Monta os dois filtros. A supervisão só oferece as da gerência escolhida. */
function montarFiltros() {
  const opcoes = (id, lista, rotulo = x => x) => {
    if (!lista.includes(E[id])) E[id] = "";
    $(id).replaceChildren(el("option", { value: "" }, "Todas"),
      ...lista.map(v => el("option", { value: v, selected: v === E[id] }, rotulo(v))));
  };
  const svs = E.dados.supervisoes_mistas;
  opcoes("gerencia", [...new Set(svs.map(s => s.gerencia))].sort());
  opcoes("supervisao", svs.filter(s => !E.gerencia || s.gerencia === E.gerencia).map(s => s.id), v => `SV.${v}`);
}

function abrir(aba) { E.aba = aba; E.pagina = 1; desenhar(); }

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
  if (pedido !== E.pedido) return;                    // outra escolha foi feita enquanto lia
  E.dados = dados;
  E.apurado = apurarTrimestre(dados, E.regras);
  E.pagina = 1;
  const corte = dataHora(dados.atualizado_em), parcial = dados.ate_mes !== dados.meses.at(-1);
  $("corte").textContent = dados.simulado ? "Fictício" : corte;
  $("situacao").textContent = `Prévia até ${nomeMes(dados.ate_mes)}${parcial ? ", meta do trimestre inteiro" : ""}`;
  $("aviso").hidden = !dados.simulado && dados.comodato_validado;
  $("aviso").textContent = dados.simulado
    ? "DEMONSTRAÇÃO COM DADOS FICTÍCIOS. O incentivo começa em janeiro de 2027. Só as metas de instalação são reais."
    : "Instalação e CPI ainda em conferência com o SAC. Não divulgar.";
  $("rodape").textContent = dados.simulado ? "Origem: arquivo de exemplo da API, com realizados fictícios."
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
  let periodos = indice.trimestres.filter(t => t >= regras.primeiro_trimestre);
  if (!periodos.length) {                             // antes de 2027 só existe a demonstração
    E.base = EXEMPLOS;
    periodos = (await ler(EXEMPLOS + "index.json")).trimestres;
  }
  $("periodo").replaceChildren(...periodos.map((t, i) => el("option", { value: t, selected: i === periodos.length - 1 }, nomeTrimestre(t))));
  await carregar();
}

ABAS.forEach((a, i) => {
  $(`aba-${a}`).onclick = () => E.apurado && abrir(a);
  $(`aba-${a}`).onkeydown = e => {
    const passo = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!passo || !E.apurado) return;
    const destino = ABAS[(i + passo + ABAS.length) % ABAS.length];
    abrir(destino);
    $(`aba-${destino}`).focus();
  };
});
$("periodo").onchange = () => carregar().catch(falhar);
for (const id of ["gerencia", "supervisao"]) {
  $(id).onchange = e => { E[id] = e.target.value; E.pagina = 1; montarFiltros(); desenhar(); };
}
iniciar().catch(falhar);
