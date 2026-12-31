"""
Planilha do parque com código de cliente. Usada só pelo fluxo "Exportar parque com código de cliente", que a cifra
antes de guardar: o repositório é público. Nada de cliente vai para o log.

Leva só códigos: gerência, supervisão, rota e cliente. Sem nome, sem contrato.
"""
from __future__ import annotations

import sys
from collections import defaultdict
from datetime import datetime
from pathlib import Path

from openpyxl import Workbook

from gerar import BRASILIA, so_codigo
from missao import regras as R
from missao.consultas import Datasphere, codigo_gc, codigo_rota, codigo_sv
from odata import ErroAutenticacao, ErroConfiguracao, ErroOData

COLUNAS = ["Gerência", "Supervisão", "Rota", "Cliente", "Equipamento", "Classe", "Status do contrato", "Segmentação",
           "Tem dia de visita", "Conta no parque", "Quantidade"]


def conta_no_parque(linha: dict) -> bool:
    """O mesmo filtro da base instalada."""
    regra = R.MEDIDAS["base_instalada"]
    return (all(linha[c] in v for c, v in regra["filtros"].items())
            and not any(linha[c] in v for c, v in regra["excluir"].items()))


def resumir(linhas: list[dict]) -> list[list]:
    """Uma linha por cliente e tipo de equipamento, com a quantidade."""
    soma: dict = defaultdict(float)
    for l in linhas:
        rota = codigo_rota(l[R.ROTA])
        soma[(codigo_gc(l[R.GC]), codigo_sv(l[R.SV]), rota if so_codigo(rota) else "outra", str(l[R.CLIENTE] or ""),
              *(str(l[c] or "") for c in (R.AGRUPADOR, R.CLASSE, R.STATUS, R.SEGMENTACAO)),
              "Não" if l[R.DIA_VISITA] in (None, "", "--") else "Sim",
              "Sim" if conta_no_parque(l) else "Não")] += float(l[R.QTD] or 0)
    return [[*chave, v] for chave, v in sorted(soma.items()) if v]


def gravar_planilha(tabela: list[list], destino: Path) -> None:
    livro = Workbook(write_only=True)
    aba = livro.create_sheet("Parque")
    aba.freeze_panes = "A2"
    aba.auto_filter.ref = f"A1:K{len(tabela) + 1}"
    for i, largura in enumerate((11, 12, 9, 14, 18, 18, 30, 20, 17, 16, 12)):
        aba.column_dimensions["ABCDEFGHIJK"[i]].width = largura
    aba.append(COLUNAS)
    for linha in tabela:
        aba.append(linha)
    livro.save(destino)


def main() -> None:
    agora = datetime.now(BRASILIA)
    if agora.strftime("%Y%m") > R.PARQUE_MES:
        sys.exit("O parque de 31/12/2026 não pode mais ser lido: o Datasphere já mostra outra data.")
    try:
        tabela = resumir(Datasphere().parque_detalhe())
    except (ErroAutenticacao, ErroConfiguracao, ErroOData) as erro:
        sys.exit(f"A leitura do Datasphere falhou: {type(erro).__name__}. Nada foi gerado.")
    if not tabela:
        sys.exit("O Datasphere não devolveu contratos. Nada foi gerado.")
    gravar_planilha(tabela, Path(sys.argv[1]))
    print(f"Lido em {agora:%d/%m/%Y %H:%M}: {len(tabela)} linhas, "
          f"{sum(l[-1] for l in tabela if l[-2] == 'Sim'):.0f} geladeiras no parque.")


if __name__ == "__main__":
    main()
