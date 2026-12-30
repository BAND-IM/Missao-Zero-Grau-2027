// envio.js: tela de envio do Combate à invasão. Lê a planilha no navegador, mostra a conferência e manda só os
// totais por rota. Quem grava é o fluxo "Receber pesquisa de invasão" do GitHub, que confere tudo de novo.
import { apurarInvasao, juntarInvasao, totalizarInvasao, truncar } from "./motor.js";
import { lerPesquisas, mesesDa, resumirMes } from "./invasao.js";
import { lerXlsx } from "./planilha.js";

const API = "../api/v1/", EXEMPLOS = "../exemplos/v1/", POR_PAGINA = 12;
const $ = id => document.getElementById(id);
const E = { config: null, regras: null, base: API, meses: [], lido: null, resumo: null, lista: [], pagina: 1, pedido: 0 };

const numero = v => (v == null ? "–" : v.toLocaleString("pt-BR"));
const percentual = v => (v == null ? "–" : truncar(v, 2).toLocaleString("pt-BR", { minimumFractionDigits: 2 }) + "%");
const dia = iso => iso.split("-").reverse().join("/");
const nomeMes = m => `${m.slice(4)}/${m.slice(0, 4)}`;
const hoje = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

function el(tag, attrs = {}, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) e.setAttribute(k, v);
  e.append(...filhos);
  return e;
}
const selo = (texto, ok) => el("span", { class: `selo ${ok == null ? "" : ok ? "bateu" : "falta"}` }, texto);
function dizer(id, texto, classe = "") { $(id).textContent = texto; $(id).className = classe; }

async function ler(url) {
  const r = await fetch(url, { cache: "no-cache" });
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.json();
}

async function preparar() {
  const [config, regras, indice] = await Promise.all([ler("envio.json"), ler("regras.json"), ler(API + "index.json")]);
  Object.assign(E, { config, regras, meses: indice.meses });
  // Antes de 2027 só existe a demonstração: dá para testar a leitura, mas não para publicar
  if (!indice.trimestres.some(t => t >= regras.primeiro_trimestre)) {
    E.base = EXEMPLOS;
    E.meses = (await ler(EXEMPLOS + "index.json")).meses;
  }
}
const pronto = preparar();

async function abrirArquivo(arquivo) {
  $("previa").hidden = $("publicar").hidden = true;
  dizer("resultado", "");
  if (!arquivo) return dizer("mensagem", "");
  dizer("mensagem", "Lendo a planilha…");
  try {
    await pronto;
    // A demonstração usa meses que ainda não chegaram
    E.lido = lerPesquisas(await lerXlsx(await arquivo.arrayBuffer()), E.config, E.base === EXEMPLOS ? "9999" : hoje());
  } catch (erro) {
    return dizer("mensagem", erro.message, "erro");
  }
  const meses = mesesDa(E.lido.pesquisas), comBase = meses.filter(m => E.meses.includes(m));
  if (!meses.length) return dizer("mensagem", E.lido.erros.length ? `Nenhuma linha válida. Linha ${E.lido.erros[0].linha}: ${E.lido.erros[0].motivo}.` : "A planilha não tem nenhuma pesquisa.", "erro");
  if (!comBase.length) return dizer("mensagem", `O painel ainda não tem a base de geladeiras de ${meses.map(nomeMes).join(", ")}.`, "erro");
  dizer("mensagem", `Linhas válidas na aba “${E.lido.aba}”: ${numero(E.lido.pesquisas.length)}.`, "certo");
  $("mes").replaceChildren(...comBase.map(m => el("option", { value: m }, nomeMes(m))));
  $("mes").value = comBase.at(-1);
  await conferir();
}

async function conferir() {
  const mes = $("mes").value, pedido = ++E.pedido;
  const base = await ler(`${E.base}meses/${mes}.json`);
  if (pedido !== E.pedido) return;
  const r = E.resumo = resumirMes(E.lido.pesquisas, mes, base.rotas.map(x => x.id), E.config);
  E.lista = apurarInvasao(juntarInvasao({ rotas: r.totais }, base), E.regras);
  const soma = totalizarInvasao("Total", E.lista, E.regras);
  $("totais").replaceChildren(...[
    ["Geladeiras pesquisadas", numero(soma.pesquisadas)], ["Sem invasão", numero(soma.sem_invasao)],
    ["Rotas com pesquisa", `${numero(Object.keys(r.totais).length)} de ${numero(E.lista.length)}`],
    ["Rotas que bateram", numero(E.lista.filter(u => u.bateu).length)], ["Última pesquisa", dia(r.ultima)],
  ].map(([t, v]) => el("div", {}, el("dt", {}, t), el("dd", {}, v))));

  const fora = Object.entries(r.foraDaBase), acima = E.lista.filter(u => u.pesquisadas > u.ativas), { erros } = E.lido;
  const alguns = (lista, texto) => lista.slice(0, 5).map(texto).join("; ") + (lista.length > 5 ? `; e mais ${lista.length - 5}` : "");
  $("avisos").replaceChildren(...[
    erros.length && `Linhas da planilha fora por erro: ${numero(erros.length)}. ${alguns(erros, e => `Linha ${e.linha}: ${e.motivo}`)}.`,
    fora.length && `Rotas que não existem na base do mês, fora da soma: ${alguns(fora, ([rota, n]) => `${rota} (${n})`)}.`,
    r.repetidas && `Linhas de geladeira repetida no mês: ${numero(r.repetidas)}. Valeu a pesquisa mais recente.`,
    r.outrosTipos && `Linhas de outro tipo de geladeira, fora da soma: ${numero(r.outrosTipos)}. Hoje só contam: ${E.config.tipos_contados.join(", ")}.`,
    acima.length && `Rotas com mais geladeiras pesquisadas do que ativas: ${alguns(acima, u => u.id)}.`,
  ].filter(Boolean).map(t => el("li", {}, t)));

  E.pagina = 1;
  mostrarPagina();
  $("previa").hidden = $("publicar").hidden = false;
  const demo = E.base === EXEMPLOS, terminou = mes < hoje().slice(0, 7).replace("-", "");
  $("encerrar").checked = false;
  $("encerrar").disabled = !terminou;
  $("enviar").disabled = demo || !Object.keys(r.totais).length;
  dizer("resultado", demo ? "Demonstração com dados fictícios: a publicação só funciona depois da primeira leitura de janeiro de 2027." : "");
}

function mostrarPagina() {
  const n = Math.max(1, Math.ceil(E.lista.length / POR_PAGINA)), inicio = (E.pagina - 1) * POR_PAGINA;
  const parte = E.lista.slice(inicio, inicio + POR_PAGINA);
  const celula = v => el("td", {}, v);
  $("tabela").replaceChildren(el("table", { class: "niveis" },
    el("thead", {}, el("tr", { class: "colunas" }, ...["Rota", "Ativas", "Pesquisadas", "% pesquisadas", "Sem invasão", "% sem invasão", "Status"].map(t => el("th", { scope: "col" }, t)))),
    el("tbody", {}, ...parte.map(u => el("tr", {}, el("th", { scope: "row" }, u.id), celula(numero(u.ativas)), celula(numero(u.pesquisadas)),
      celula(selo(percentual(u.pctPesquisa), u.condicoes.pesquisa)), celula(numero(u.sem_invasao)), celula(selo(percentual(u.pctLivre), u.condicoes.invasao)),
      celula(selo(u.bateu == null ? "Sem dado" : u.bateu ? "✓ Bateu!" : "Não bateu", u.bateu)))))));
  $("contagem").textContent = `${inicio + 1} a ${inicio + parte.length} de ${E.lista.length} rotas`;
  const botao = (texto, passo, desligado) => {
    const b = el("button", { type: "button", "aria-label": passo < 0 ? "Página anterior" : "Próxima página" }, texto);
    b.disabled = desligado;
    b.onclick = () => { E.pagina += passo; mostrarPagina(); };
    return b;
  };
  $("botoes").replaceChildren(...(n === 1 ? [] : [botao("‹", -1, E.pagina === 1), el("span", {}, `${E.pagina} de ${n}`), botao("›", 1, E.pagina === n)]));
}

const FALHAS = { 401: "Chave de envio inválida ou vencida.", 403: "Esta chave não tem permissão para enviar.", 404: "Esta chave não tem acesso ao painel." };

async function github(caminho, corpo) {
  const { repositorio, fluxo } = E.config.destino;
  const r = await fetch(`https://api.github.com/repos/${repositorio}/actions/workflows/${fluxo}/${caminho}`, {
    method: corpo ? "POST" : "GET", body: corpo && JSON.stringify(corpo),
    headers: { Authorization: `Bearer ${$("chave").value.trim()}`, Accept: "application/vnd.github+json" } });
  if (!r.ok) throw new Error(FALHAS[r.status] ?? `O GitHub recusou o envio (código ${r.status}).`);
  return corpo ? null : r.json();
}
const ultimaExecucao = async () => (await github("runs?event=workflow_dispatch&per_page=1")).workflow_runs[0];

async function publicar(evento) {
  evento.preventDefault();
  $("enviar").disabled = true;
  dizer("resultado", "Enviando…");
  try {
    const { mes, ultima, totais } = E.resumo, antes = (await ultimaExecucao())?.id ?? 0;
    await github("dispatches", { ref: E.config.destino.ramo, inputs: { mes, dados: JSON.stringify({ ate: ultima, encerrado: $("encerrar").checked, rotas: totais }) } });
    dizer("resultado", "Recebido. Conferindo e gravando, leva cerca de um minuto…");
    for (let i = 0; i < 30; i++) {
      await new Promise(ok => setTimeout(ok, 6000));
      const execucao = await ultimaExecucao();
      if (!(execucao?.id > antes) || execucao.status !== "completed") continue;
      if (execucao.conclusion !== "success") throw new Error("O envio foi recusado na conferência e nada mudou no painel. O motivo está na página Actions do repositório.");
      return dizer("resultado", "Totais gravados. O painel atualiza em alguns minutos.", "certo");
    }
    dizer("resultado", "O envio foi recebido, mas ainda não terminou. Confira o painel em alguns minutos.");
  } catch (erro) {
    dizer("resultado", erro instanceof TypeError ? "Sem conexão com o GitHub. Tente de novo." : erro.message, "erro");
  } finally {
    $("enviar").disabled = false;
  }
}

$("arquivo").onchange = e => abrirArquivo(e.target.files[0]);
$("mes").onchange = () => conferir().catch(erro => dizer("mensagem", erro.message, "erro"));
$("formulario").onsubmit = publicar;
pronto.catch(() => dizer("mensagem", "Não foi possível carregar os dados do painel. Recarregue a página.", "erro"));
