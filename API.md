# API Missão Zero Grau 2027

Guia para quem vai construir o front. A API entrega **dados e indicadores**. Pontos, gatilhos, ranking e prêmios são calculados no front.

## Como acessar

São arquivos JSON. Para começar sem credenciais, use a pasta `exemplos/v1/`: ela tem o mesmo formato, com **realizados fictícios** (`"simulado": true`) e as metas de instalação de 2027.

Com o projeto na sua máquina e Python 3.12 instalado:

```
cd backend
python servidor.py --exemplos
```

Endereço: `http://localhost:8027/v1/index.json`. O servidor atende somente páginas abertas na própria máquina (`localhost`).

| Arquivo | Conteúdo |
|---|---|
| `index.json` | Leia primeiro: data da atualização, mês e trimestre de referência, períodos disponíveis, gerências e pendências |
| `meses/{AAAAMM}.json` | Indicadores de um mês, ex.: `meses/202702.json`. Os meses anteriores do trimestre são refeitos a cada leitura |
| `trimestres/{AAAA}T{N}.json` | Indicadores do trimestre, ex.: `trimestres/2027T1.json`. É a base da apuração |

## Níveis

Os arquivos de mês e de trimestre trazem os mesmos níveis, cada um com o mesmo bloco de indicadores:

| Campo | O que é |
|---|---|
| `incentivo` | Total das GCs do incentivo, **sem a AT**. É o que se compara com a meta da BAND (3.500 de janeiro a setembro: 1.167, 1.167 e 1.166 por trimestre) |
| `empresa` | Total das 16 gerências, com a AT, para conferir com o SAC. Em 2027 vem sem meta de instalação |
| `gerencias` | Uma por gerência (`AN`, `AP`...) |
| `gerencias_agrupadas` | Agrupamento da apresentação: `GU_PO`, `RI_UR`, `IT_MO`, `PA_DI` e as demais sozinhas. **Use este nível no ranking de GC**, pois é nele que existe a meta. A `AT` não entra: ela segue a regra Segmentada |
| `gm_sm` | Um por GM/SM. Vem vazio até definirmos as gerências de cada um |
| `supervisoes_mistas` | Supervisões em que a maioria dos clientes é da segmentação Mista, menos as da lista da Segmentada. Os números incluem todas as rotas da supervisão |
| `rotas` | Rotas das supervisões mistas e da AN.1, com `supervisao` e `gerencia`. Publicadas por decisão de 30/12/2026; para parar, `PUBLICAR_ROTAS = False` em `regras.py`. Não há meta de instalação por rota |

## Bloco de indicadores

```json
{
  "instalacao": { "parque_inicial": 2936, "instalacoes": 44, "retiradas": 20, "liquida": 24, "meta": 36, "atingimento_pct": 66.66 },
  "cpi": { "base_instalada": 2960, "venda_zero": 120, "perdidos": 16, "cpi_pct": 94.95, "cpi_sac_pct": 95.4 },
  "volume_refri": { "meta": 372000, "realizado": 341000, "atingimento_pct": 91.66 },
  "lista_foco": { "status": "pendente", "ativacoes": null, "ativacoes_foco": null, "maximo_foco": null, "percentual": null }
}
```

| Campo | Significado |
|---|---|
| `instalacao.parque_inicial` | Geladeiras no mercado em 31/12/2026 |
| `instalacao.liquida` | `instalacoes - retiradas` no período |
| `instalacao.atingimento_pct` | `liquida / meta`. Pode ser negativo |
| `cpi.cpi_pct` | **Use este no gatilho.** `(ativas + meta - venda zero - perdidas) / (ativas + meta + perdidas)`, com "ativas" = base instalada + perdidos (a base não traz os perdidos) e a meta de instalação do período |
| `cpi.cpi_sac_pct` | Fórmula do relatório do SAC, só para conferência |
| `volume_refri` | Refrigerantes, realizado contra a meta |

Regras de leitura:

- **Metas de instalação de 2027:** vêm do slide "Metas 2027" (janeiro a setembro). Em `gerencias`, as que formam pares (GU, PO, RI, UR, IT, MO, PA e DI) vêm com meta `null`, porque só existe a meta conjunta.
- **AT:** aparece em `gerencias` só para conferência. Não a inclua no ranking nem no resultado da BAND.
- **`null` é "sem dado", não zero.** A meta só aparece quando todos os meses do período estão carregados.
- **Percentuais têm duas casas e não são arredondados para cima.** 89,999% vem como `89.99`. Compare direto com 90, 100 e 120, sem arredondar antes.
- **Lista Foco:** a meta é um percentual da meta de instalação do período. `ativacoes` é o total de geladeiras ativadas (informativo), `ativacoes_foco`, a instalação líquida em clientes da lista e `maximo_foco`, o máximo de geladeiras que a lista permite no trimestre (quando ele não chega ao percentual da regra, os pontos são automáticos). `status` é `pendente`, com os três em `null`, enquanto a lista não estiver cadastrada. O PDV conta na supervisão e na rota atuais dele, como na instalação.
- Perdidos ficam em rotas sem supervisão. Por isso, em `supervisoes_mistas` e `rotas` eles vêm zerados e aparecem só na gerência.
- Base instalada, Venda Zero e perdidos são a situação na data da atualização, não uma soma dos meses.
- Durante o trimestre, a meta é a do trimestre inteiro e o realizado vai até a data da atualização.

## Segmentada

Só nos arquivos de mês, em `segmentada`, com três listas: `gerencias`, `supervisoes` (com `gerencia`) e `rotas` (com `gerencia` e `supervisao`). Cada item traz:

```json
{ "id": "AP.1", "volume_refri": { "meta": 61000, "realizado": 60200 },
  "pilares": { "fanta": { "meta": 9000, "realizado": 9450 }, "sprite": { "meta": 5000, "realizado": 5100 }, "kuat": { "meta": 3000, "realizado": 2800 } } }
```

- As supervisões e rotas são uma lista fixa em `regras.py`, igual à do Q4 de 2026: `SUPERVISOES_SEGMENTADAS` e `ROTAS_SEGMENTADAS`. A supervisão soma todas as rotas dela.
- Supervisão da lista não aparece em `supervisoes_mistas`. Rota da lista continua em `rotas`, com `"segmentada": true`, porque o combate à invasão vale para todas.
- A única gerência é a `AT`, com o volume inteiro dela.
- Meta e realizado vêm da dimensão Marca, dentro do agrupador Refrigerantes. A soma de todas as marcas precisa fechar com o total de refrigerantes, com folga de 0,5%; se não fechar, `segmentada` não é publicada e `pendencias` avisa.

## Combate à invasão

`invasao/index.json` lista os meses com pesquisa: `{"meses": ["202701"]}`. Cada `invasao/{AAAAMM}.json` tem `ate` (data da última pesquisa), `encerrado` e `rotas`, no formato `{"A11": [50, 47]}`: geladeiras pesquisadas e, dessas, as sem invasão. Rota ausente tem zero pesquisadas. As ativas vêm de `cpi.base_instalada` da rota em `meses/{AAAAMM}.json`.

## Regras para calcular no front

Da apresentação do incentivo, por trimestre:

- **Pontos de instalação:** abaixo de 90% = 0; de 90% até menos de 100% = 90; a partir de 100% = 100, mais 2 por ponto percentual **completo**, com teto de 140 em 120%. A fração não conta: 105,55% vale 110 pontos. Vale a pontuação do trimestre; os pontos de cada mês recomeçam do zero e não se somam.
- **Lista Foco:** +50 pontos quando a instalação líquida em clientes da lista chega a 50% da meta de instalação. Se a lista não alcança esse número, os 50 pontos são automáticos. Mês a mês, o que faltou soma na meta do mês seguinte, dentro do trimestre.
- **Combate à invasão:** +20 pontos para SV, GC e GM/SM que, no trimestre, pesquisam pelo menos 70% das geladeiras ativas da equipe e têm pelo menos 90% das pesquisadas sem invasão. Máximo de 210 pontos.
- **Gatilhos:** volume de refrigerantes de pelo menos 90%, CPI de pelo menos 85% e no mínimo 120 pontos no trimestre.
- **Desempate:** maior CPI, depois maior percentual de volume.
- **Segmentada:** cada marca (Fanta, Sprite e Kuat) pontua todo mês pela mesma régua da instalação, e os três meses **se somam**, até 1.260 pontos. Gatilhos: Volume Refri de pelo menos 90% no trimestre e no mínimo 600 pontos.

## Antes de publicar números

Leia `comodato_validado` e `pendencias` no `index.json`. Enquanto `comodato_validado` for `false`, instalação e CPI **não podem ser divulgados**: ainda estão em conferência com o SAC.
