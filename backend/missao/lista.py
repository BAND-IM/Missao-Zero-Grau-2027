"""lista.py: clientes da Lista Foco. Os códigos nunca vão para o repositório: ficam no secret LISTA_FOCO ou em dados/lista_foco.txt."""
from __future__ import annotations

import base64
import os
import zlib
from collections import defaultdict
from pathlib import Path


def codigo_cliente(valor: object) -> int | None:
    """'0001234567' e 1234567 são o mesmo cliente."""
    t = str(valor or "").strip()
    return int(t) if t.isdigit() else None


def codificar(clientes) -> str:
    """Um texto só, curto o bastante para um secret do GitHub (48 KB): as diferenças entre os códigos, compactadas."""
    ordem = sorted(set(clientes))
    passos = [b - a for a, b in zip([0] + ordem, ordem)]
    return base64.b64encode(zlib.compress(",".join(map(str, passos)).encode(), 9)).decode()


def decodificar(texto: str) -> set[int]:
    total, saida = 0, set()
    for passo in zlib.decompress(base64.b64decode(texto.strip(), validate=True)).decode().split(","):
        total += int(passo)
        saida.add(total)
    return saida


def carregar(arquivo: Path, esperados: int | None) -> set[int] | None:
    """None quando a lista não foi cadastrada. Lista cortada ou de outra versão interrompe: daria número errado."""
    texto = os.getenv("LISTA_FOCO", "").strip() or (arquivo.read_text(encoding="utf-8") if arquivo.exists() else "")
    if not texto:
        return None
    try:
        clientes = decodificar(texto)
    except (ValueError, zlib.error):
        raise ValueError("LISTA_FOCO está incompleta ou foi colada errado.") from None
    if len(clientes) != esperados:
        raise ValueError("LISTA_FOCO não tem a mesma quantidade de PDVs de config/lista_foco.json.")
    return clientes


def confere(por_cliente: list[dict], original: list[dict]) -> bool:
    """A consulta por cliente tem de somar o mesmo que a do painel, em cada gerência, supervisão e mês."""
    def somar(linhas):
        s: dict = defaultdict(float)
        for l in linhas:
            s[(l["gc"], l["sv"], l["mes"])] += l["valor"]
        return s
    a, b = somar(por_cliente), somar(original)
    return all(abs(a[k] - b[k]) < 0.01 for k in set(a) | set(b))
