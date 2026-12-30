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

Com o servidor aberto, acesse `http://localhost:8027/painel/`. Enquanto não houver trimestre de 2027 na API, ele abre uma **demonstração com dados fictícios** da pasta `exemplos/`. O painel ainda não é publicado na internet.

| Arquivo | O que faz |
|---|---|
| `painel/regras.json` | Faixas, gatilhos, posições premiadas e pendências. **Mudou uma regra, mude aqui** |
| `painel/motor.js` | Único lugar que calcula pontos, gatilhos, status e ranking |
| `painel/tela.js` | Só mostra o resultado do motor |

A fórmula do CPI é a da apresentação (`"cpi_formula": "apresentacao"`), com as perdidas dentro das Ativas. Com `null`, o painel mostra as duas fórmulas e ninguém recebe posição oficial.

Testes do motor: `node --test painel/testes/*.test.mjs` (Node 22).

## Atualização automática

O GitHub Actions (`.github/workflows/atualizar-dados.yml`) lê o Datasphere todos os dias, das 7h às 19h de 2 em 2 horas e às 22h, e grava `api/` e `dados/`. Para rodar na hora: aba **Actions > Atualizar dados > Run workflow**.

- As credenciais ficam nos Secrets do repositório. Nunca coloque o `.env` no Git.
- O repositório é **público**: tudo em `api/` e `dados/` pode ser visto por qualquer pessoa.
- `dados/parque_detalhe.json.gz` tem código de cliente e existe só na máquina que rodou `--congelar-parque`.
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
