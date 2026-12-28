"use strict";
// Caminhos relativos: funciona no servidor local e em um site estático com as pastas validacao/ e api/ lado a lado.
const API = "../api/v1/";
const MESES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
const $ = id => document.getElementById(id);

const subtrair = (a, b) => (a == null || b == null ? null : a - b);
// O SAC arredonda o CPI; a API trunca. Aqui a conta é refeita para a comparação visual bater na última casa.
const cpiSac = c => (c.base_instalada ? (c.base_instalada - c.venda_zero - c.perdidos) / c.base_instalada * 100 : null);

// O parque só é congelado em 31/12/2026. Até lá, mostra a base da última leitura como prévia.
const antesDe2027 = () => $("periodo").value < "2027";
const parque = i => (antesDe2027() ? i.cpi.base_instalada : i.instalacao.parque_inicial);

// Cada grupo: [título, [[coluna, valor(item), formato, classe]]]
const TABELAS = {
  comodato: [
    ["Pilar 1: Instalação líquida", [
      [() => (antesDe2027() ? "Parque (prévia)" : "Parque"), parque, "int"],
      ["+ Instalações", i => i.instalacao.instalacoes, "int"],
      ["− Retiradas", i => i.instalacao.retiradas, "int"],
      ["= Crescimento líquido", i => i.instalacao.liquida, "dif", "forte"],
      ["Meta", i => i.instalacao.meta, "int"],
      ["Atingimento", i => i.instalacao.atingimento_pct, "pct"]]],
    ["CPI", [
      ["Base instalada", i => i.cpi.base_instalada, "int"],
      ["Venda Zero", i => i.cpi.venda_zero, "int"],
      ["Perdidos", i => i.cpi.perdidos, "int"],
      ["SAC", i => cpiSac(i.cpi), "pct"],
      ["Apresentação", i => i.cpi.cpi_pct, "pct"]]],
  ],
  volume: [
    ["Volume de refrigerantes", [
      ["Meta", i => i.volume_refri.meta, "int"],
      ["Realizado", i => i.volume_refri.realizado, "int"],
      ["Dif", i => subtrair(i.volume_refri.realizado, i.volume_refri.meta), "dif"],
      ["Atingimento", i => i.volume_refri.atingimento_pct, "pct"]]],
  ],
};
const TITULOS = { comodato: "Comodato e CPI", volume: "Volume de refrigerantes" };

let indice = null, dados = null, aba = "comodato", pedido = 0;

const inteiro = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function formatar(valor, formato) {
  if (valor == null) return "–";
  if (formato === "pct") return decimal.format(valor) + "%";
  const n = Math.round(valor) || 0;                       // evita "-0"
  return (formato === "dif" && n > 0 ? "+" : "") + inteiro.format(n);
}

function el(tag, texto, attrs = {}) {
  const e = document.createElement(tag);
  if (texto != null) e.textContent = texto;
  for (const [k, v] of Object.entries(attrs)) if (v != null && v !== "") e.setAttribute(k, v);
  return e;
}

const nivel = () => document.querySelector("input[name=nivel]:checked").value;
const sigla = g => g[0] + g.slice(1).toLowerCase();       // AN -> An, G1 -> G1 (como no SAC)
function rotulo(item) {
  if (nivel() !== "supervisoes_mistas") return "Gc. " + item.id.split("_").map(sigla).join(" + ");
  const [g, n] = item.id.split(".");
  return `Sv. ${sigla(g)}. ${n}`;
}
function nomePeriodo(id) {
  return id.includes("T") ? `${id.slice(5)}º trimestre ${id.slice(0, 4)}` : `${MESES[id.slice(4) - 1]}/${id.slice(0, 4)}`;
}

function linha(item, nome, grupos) {
  const tr = el("tr");
  tr.append(el("th", nome, { scope: "row" }));
  for (const [, colunas] of grupos) colunas.forEach(([, valor, formato, classe], i) => {
    const v = valor(item), n = v == null ? 0 : Math.round(v);
    const cor = v == null ? "vazio" : formato !== "dif" || !n ? "" : n < 0 ? "neg" : "pos";
    tr.append(el("td", formatar(v, formato), { class: [i ? "" : "grupo", cor, classe].filter(Boolean).join(" ") }));
  });
  return tr;
}

function desenhar() {
  if (!dados) return;
  const grupos = TABELAS[aba], porGerencia = nivel() !== "supervisoes_mistas";
  const t1 = el("tr"), t2 = el("tr");
  t1.append(el("th", porGerencia ? "Gerência" : "Supervisão", { class: "fixa", rowspan: 2, scope: "col" }));
  for (const [titulo, colunas] of grupos) {
    t1.append(el("th", titulo, { colspan: colunas.length, scope: "colgroup", class: "grupo" }));
    colunas.forEach(([c], i) => t2.append(el("th", typeof c === "function" ? c() : c, { scope: "col", class: i ? "" : "grupo" })));
  }
  const total = nivel() === "gerencias_agrupadas" ? linha(dados.incentivo, "BAND sem At", grupos) : linha(dados.empresa, "BAND", grupos);
  const tabela = $("tabela");
  tabela.tHead.replaceChildren(t1, t2);
  tabela.tBodies[0].replaceChildren(...dados[nivel()].map(i => linha(i, rotulo(i), grupos)));
  tabela.tFoot.replaceChildren(...(porGerencia ? [total] : []));
  $("legenda").textContent = `${TITULOS[aba]}, ${nomePeriodo($("periodo").value)}`;
}

function avisar(texto) {
  if (!texto && indice && indice.simulado) texto = "Realizados fictícios de exemplo. Não compare com o SAC.";
  $("aviso").textContent = texto || ""; $("aviso").hidden = !texto;
}

async function ler(caminho) {
  const r = await fetch(API + caminho, { cache: "no-store" });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

async function carregarPeriodo() {
  const id = $("periodo").value, meu = ++pedido;
  const novo = await ler((id.includes("T") ? "trimestres/" : "meses/") + id + ".json");
  if (meu !== pedido) return;                             // outra escolha foi feita enquanto lia
  dados = novo;
  $("leitura").textContent = new Date(dados.atualizado_em)
    .toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  desenhar();
}

async function carregarIndice() {
  indice = await ler("index.json");
  const sel = $("periodo"), antes = sel.value;
  const grupo = (nome, ids) => {
    const g = el("optgroup", null, { label: nome });
    [...ids].reverse().forEach(id => g.append(el("option", nomePeriodo(id), { value: id })));
    return g;
  };
  sel.replaceChildren(grupo("Meses", indice.meses), grupo("Trimestres", indice.trimestres));
  sel.value = [...indice.meses, ...indice.trimestres].includes(antes) ? antes : indice.mes_referencia;
  $("notas").replaceChildren(...(indice.notas || []).flatMap(n => [el("dt", n.titulo), el("dd", n.texto)]));
  $("pendencias").replaceChildren(...indice.pendencias.map(p => el("li", p.descricao)));
  $("rodape").hidden = false;
  await carregarPeriodo();
}

async function atualizar() {
  const b = $("atualizar");
  if (b.getAttribute("aria-disabled") === "true") return;
  b.setAttribute("aria-disabled", "true");                // continua com o foco do teclado durante a leitura
  b.textContent = "Lendo o Datasphere…";
  $("estado").textContent = "Lendo o Datasphere. Leva cerca de 15 segundos.";
  avisar();
  try {
    const r = await fetch("../atualizar", { method: "POST", headers: { "X-Missao": "1" } });
    const corpo = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(corpo.erro || "O servidor local não respondeu como esperado.");
    await carregarIndice();
    $("estado").textContent = `Dados de ${nomePeriodo(indice.mes_referencia)} atualizados.`;
  } catch (erro) {
    const motivo = erro instanceof TypeError ? "O servidor local não está respondendo." : erro.message;
    avisar(`Não foi possível atualizar. ${motivo} A tabela continua com a última leitura.`);
    $("estado").textContent = "";
  } finally {
    b.removeAttribute("aria-disabled");
    b.textContent = "Atualizar dados";
  }
}

function trocarAba(botao) {
  aba = botao.id.replace("aba-", "");
  document.querySelectorAll("[role=tab]").forEach(b => {
    b.setAttribute("aria-selected", b === botao);
    b.tabIndex = b === botao ? 0 : -1;
  });
  $("painel").setAttribute("aria-labelledby", botao.id);
  desenhar();
}

document.querySelectorAll("[role=tab]").forEach((b, i, abas) => {
  b.addEventListener("click", () => trocarAba(b));
  b.addEventListener("keydown", e => {
    const passo = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!passo) return;
    e.preventDefault();
    const outra = abas[(i + passo + abas.length) % abas.length];
    outra.focus();
    trocarAba(outra);
  });
});
document.querySelectorAll("input[name=nivel]").forEach(r => r.addEventListener("change", desenhar));
$("periodo").addEventListener("change", async () => {
  avisar();
  try { await carregarPeriodo(); } catch {
    dados = null;
    $("tabela").tHead.replaceChildren(); $("tabela").tBodies[0].replaceChildren(); $("tabela").tFoot.replaceChildren();
    $("leitura").textContent = "–";
    avisar(`Não foi possível abrir ${nomePeriodo($("periodo").value)}. Escolha outro período.`);
  }
});
$("atualizar").addEventListener("click", atualizar);

(async () => {
  // Sem o servidor Python (site estático), a rota não existe e o botão fica escondido.
  fetch("../estado", { cache: "no-store" }).then(r => (r.ok ? r.json() : {})).then(e => { $("atualizar").hidden = !e.atualizavel; }).catch(() => {});
  try {
    await carregarIndice();
    avisar();
  } catch {
    $("tabela").tBodies[0].replaceChildren();
    avisar("Nenhum dado disponível. Clique em Atualizar dados ou rode python gerar.py na pasta backend.");
  }
})();
