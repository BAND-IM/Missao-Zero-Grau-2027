# Missão Zero Grau 2027: API

Lê o SAP Datasphere (somente leitura) e gera os indicadores do incentivo em JSON. O formato para o front está em [API.md](API.md).

## Uso

```
cd backend
pip install -r requirements.txt
python gerar.py                      # mês e trimestre atuais
python servidor.py                   # tela de validação: http://localhost:8027/
python validar_sac.py 202612         # compara com a story do SAC
python gerar.py --congelar-parque    # foto do parque: rodar em 31/12/2026
python gerar.py --simulado           # dados fictícios em exemplos/
python tests/test_missao.py          # testes
```

As credenciais ficam em `backend/.env` (modelo em `.env.example`). Não envie esse arquivo a ninguém.

## Tela de validação

Com o servidor aberto, acesse `http://localhost:8027/` e compare a tabela com a story do SAC. **Atualizar dados** lê o Datasphere de novo, sempre no mês atual. Os arquivos ficam em `validacao/`.

**Na internet:** https://band-im.github.io/Missao-Zero-Grau-2027/ (pública). É republicada a cada leitura automática. O botão **Atualizar dados** não aparece nela; para ler na hora, use o Actions.

## Painel do incentivo

Com o servidor aberto, acesse `http://localhost:8027/painel/`. Ele abre no mês mais recente, com a meta do mês. Enquanto não houver trimestre de 2027 na API, mostra a leitura real de dezembro de 2026, sem pontos nem ranking. A **demonstração com dados fictícios** fica em `painel/?demo`.

| Arquivo | O que faz |
|---|---|
| `painel/regras.json` | Faixas, gatilhos, posições premiadas e pendências. **Mudou uma regra, mude aqui** |
| `painel/motor.js` | Único lugar que calcula pontos, gatilhos, status e ranking |
| `painel/tela.js` | Só mostra o resultado do motor |

A fórmula do CPI é a da apresentação (`"cpi_formula": "apresentacao"`), com as perdidas dentro das Ativas. Com `null`, o painel mostra as duas fórmulas e ninguém recebe posição oficial.

Testes do motor: `node --test painel/testes/*.test.mjs` (Node 22).

## Lista Foco

Os códigos dos clientes não vão para o repositório. `python preparar_lista.py planilha.xlsx` gera dois arquivos:

- `dados/lista_foco.txt`: os códigos, compactados. Fica fora do Git. Cole o conteúdo no secret **LISTA_FOCO** (Settings > Secrets and variables > Actions).
- `config/lista_foco.json`: só a quantidade de PDVs por gerência, supervisão e rota. Vai para o Git.

A cada leitura, a quebra por cliente é comparada com o total de instalações e retiradas de cada supervisão. Se não fechar, o pilar fica sem dados.

## Combate à invasão

A pesquisa entra por `painel/envio.html` (no painel: Regras > Administração). O modelo da planilha está na mesma tela.

1. O navegador lê o `.xlsx`, conta cada geladeira uma vez no mês (vale a pesquisa mais recente) e mostra a conferência. A planilha não sai do computador.
2. **Publicar totais** envia só `rota: [pesquisadas, sem invasão]` ao fluxo **Receber pesquisa de invasão** (`.github/workflows/enviar-invasao.yml`).
3. O fluxo confere tudo de novo (`backend/receber_invasao.py`), grava em `api/v1/invasao/` e republica o painel.

Cada envio traz o mês inteiro e substitui o anterior. Mês encerrado só muda com outro envio também marcado como encerrado.

**Chave de envio:** token *fine-grained* do GitHub, só deste repositório, com a permissão **Actions: Read and write** e validade definida. Não grave a chave no repositório.

| Mudou | Arquivo |
|---|---|
| Nome das colunas, valores aceitos, tipos de geladeira que contam | `painel/envio.json` |
| Percentuais mínimos | `painel/regras.json` |

As ativas são a base instalada da API, que hoje só tem geladeiras KO.

## Atualização automática

O GitHub Actions (`.github/workflows/atualizar-dados.yml`) lê o Datasphere todos os dias, das 7h às 19h de 2 em 2 horas e às 22h, e grava `api/` e `dados/`. Para rodar na hora: aba **Actions > Atualizar dados > Run workflow**.

- As credenciais ficam nos Secrets do repositório. Nunca coloque o `.env` no Git.
- O repositório é **público**: tudo em `api/` e `dados/` pode ser visto por qualquer pessoa.
- `dados/parque_resumo.json` guarda o parque por rota e por campo do filtro (equipamento, classe, status, segmentação e se tem dia de visita), sem cliente nem contrato. Com ele dá para refazer o parque se o filtro mudar.
- `dados/parque_detalhe.json.gz` tem código de cliente e existe só na máquina que rodou `--congelar-parque`.
- O fluxo **Exportar parque com código de cliente** gera a lista em Excel, por cliente, e a guarda cifrada num rascunho de release (só abre com a chave privada do par de `config/parque_cert.pem`). Apague o rascunho depois de baixar.
- Antes de baixar as atualizações, descarte os dados gerados localmente: `git checkout -- api dados` e depois `git pull`.

## Rotina

- **Até 31/12/2026:** o Actions renova a foto do parque a cada leitura. Por segurança, rode também `python gerar.py --congelar-parque` no seu computador em 31/12, para guardar o detalhe por contrato.
- **Fim de cada mês:** confira se a leitura das 22h do último dia rodou. Base instalada, Venda Zero e perdidos só existem no momento da leitura.

## Onde ajustar

| Assunto | Arquivo |
|---|---|
| Filtros das medidas, status, rotas de perdidos | `backend/missao/regras.py` |
| Gerências de cada GM/SM | `config/gm_sm.json`, ex.: `{"Nome": ["AN", "AP"]}` |
| Números do SAC para conferência | `backend/referencia/sac_AAAAMM.csv` |

Depois que `validar_sac.py` fechar, mude `COMODATO_VALIDADO` para `True` em `regras.py`.
