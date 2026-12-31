"""
Planilha do parque por contrato, com código de cliente, protegida por senha. Usada só pelo fluxo "Exportar parque com
código de cliente".

O repositório é público e qualquer conta do GitHub baixa um arquivo gerado por ele. Por isso a planilha só sai cifrada
(a senha do próprio Excel, AES-256) e a senha vem do secret SENHA_PARQUE. Nada de cliente vai para o log.
"""
from __future__ import annotations

import io
import os
import sys
from datetime import datetime
from pathlib import Path

import msoffcrypto
from msoffcrypto.format.ooxml import OOXMLFile
from openpyxl import Workbook

from missao import regras as R

SENHA_MINIMA = 14
COLUNAS = {R.GC: "Gerência", R.SV: "Supervisão", R.ROTA: "Rota", R.CLIENTE: "Cliente", R.CONTRATO: "Contrato",
           R.AGRUPADOR: "Equipamento", R.CLASSE: "Classe", R.STATUS: "Status do contrato", R.SEGMENTACAO: "Segmentação",
           R.DIA_VISITA: "Dia de visita", R.MES_INICIO: "Mês de início", R.QTD: "Quantidade"}


def conta_no_parque(linha: dict) -> bool:
    """O mesmo filtro da base instalada."""
    regra = R.MEDIDAS["base_instalada"]
    return (all(linha[c] in v for c, v in regra["filtros"].items())
            and not any(linha[c] in v for c, v in regra["excluir"].items()))


def montar(linhas: list[dict], senha: str, capturado_em: str) -> tuple[bytes, float]:
    """Devolve a planilha cifrada e o total de geladeiras do parque."""
    if len(senha) < SENHA_MINIMA:
        raise ValueError(f"O secret SENHA_PARQUE não existe ou tem menos de {SENHA_MINIMA} caracteres.")
    livro = Workbook(write_only=True)
    aba = livro.create_sheet("Parque")
    aba.freeze_panes = "A2"
    aba.append([*COLUNAS.values(), "Conta no parque", "Lido em"])
    total = 0.0
    for l in linhas:
        conta = conta_no_parque(l)
        total += float(l[R.QTD] or 0) if conta else 0
        aba.append([*(l[c] if c == R.QTD else str(l[c] or "") for c in COLUNAS), "Sim" if conta else "Não", capturado_em])
    aberta, cifrada = io.BytesIO(), io.BytesIO()
    livro.save(aberta)
    aberta.seek(0)
    OOXMLFile(aberta).encrypt(senha, cifrada)
    cifrada.seek(0)
    if not msoffcrypto.OfficeFile(cifrada).is_encrypted():
        raise ValueError("A planilha não saiu cifrada.")
    return cifrada.getvalue(), total


def main() -> None:
    from gerar import BRASILIA
    from missao.consultas import Datasphere
    from odata import ErroAutenticacao, ErroConfiguracao, ErroOData
    senha = os.getenv("SENHA_PARQUE") or ""
    if len(senha) < SENHA_MINIMA:
        sys.exit(f"Cadastre o secret SENHA_PARQUE com pelo menos {SENHA_MINIMA} caracteres. Nada foi lido.")
    agora = datetime.now(BRASILIA)
    try:
        linhas = Datasphere().parque_detalhe()
    except (ErroAutenticacao, ErroConfiguracao, ErroOData) as erro:
        sys.exit(f"A leitura do Datasphere falhou: {type(erro).__name__}. Nada foi gerado.")
    if not linhas:
        sys.exit("O Datasphere não devolveu contratos. Nada foi gerado.")
    dados, total = montar(linhas, senha, agora.strftime("%d/%m/%Y %H:%M"))
    destino = Path(sys.argv[1])
    destino.write_bytes(dados)
    print(f"Planilha cifrada: {len(linhas)} contratos, {total:.0f} geladeiras no parque.")


if __name__ == "__main__":
    main()
