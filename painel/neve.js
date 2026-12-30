// neve.js: só decoração. Flocos da apresentação caindo no fundo, atrás do quadro. Não toca em nenhum número.
const eixos = desenho => [0, 60, 120].map(r => `<g transform='rotate(${r})'>${desenho}</g>`).join("");
const svg = corpo => `url("data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='-50 -50 100 100'>${corpo}</svg>`)}")`;
const FLOCOS = [
  svg(`<g stroke='#eaf8ff' stroke-width='4' stroke-linecap='round' fill='none'>${eixos("<path d='M0-46V46M0-30l-10-10M0-30l10-10M0 30l-10 10M0 30l10 10M0-14l-7-7M0-14l7-7M0 14l-7 7M0 14l7 7'/>")}</g><circle r='5' fill='#fff'/>`),
  svg(`<g stroke='#d6f1ff' stroke-width='5' stroke-linecap='round' fill='none'>${eixos("<path d='M0-44V44M-8-34L0-26 8-34M-8 34L0 26 8 34'/>")}</g><polygon points='0,-12 10,-6 10,6 0,12 -10,6 -10,-6' fill='#d6f1ff'/>`),
];
const QUANTOS = matchMedia("(max-width: 760px)").matches ? 34 : 90;
const camada = document.getElementById("neve"), botao = document.getElementById("pausar-neve");

camada.replaceChildren(...Array.from({ length: QUANTOS }, (_, i) => {
  const f = document.createElement("i"), perto = (i * 7) % 11, tamanho = 10 + perto * 2.6, duracao = 12 + (i % 6) * 2.4;
  f.style.cssText = `left:${(i * 53) % 100}%;width:${tamanho}px;height:${tamanho}px;background-image:${FLOCOS[i % FLOCOS.length]};`
    + `--x:${(i * 31) % 90 - 45}px;--r:${(i % 2 ? 1 : -1) * (180 + perto * 30)}deg;--o:${0.35 + perto * 0.05};`
    + `animation-duration:${duracao}s;animation-delay:${-((i * 4.7) % duracao)}s`;
  return f;
}));

// Quem prefere sem movimento, ou vai tirar um print, pode parar. A escolha fica só neste navegador.
const guardar = v => { try { localStorage.setItem("neve", v); } catch { /* sem armazenamento: vale só agora */ } };
const lembrar = () => { try { return localStorage.getItem("neve"); } catch { return null; } };
function mostrar(parada) {
  camada.classList.toggle("parada", parada);
  botao.setAttribute("aria-pressed", parada);
  botao.textContent = parada ? "Ligar a neve" : "Parar a neve";
}
const escolha = lembrar();
mostrar(escolha ? escolha === "parada" : matchMedia("(prefers-reduced-motion: reduce)").matches);
botao.onclick = () => {
  const parada = !camada.classList.contains("parada");
  mostrar(parada);
  guardar(parada ? "parada" : "caindo");
};
