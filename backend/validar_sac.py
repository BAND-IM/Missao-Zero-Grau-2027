"""validar_sac.py: compara a API com os números da story do SAC em referencia/sac_AAAAMM.csv. Sai com erro se divergir."""
from __future__ import annotations

import csv
import json
import sys
from pathlib import Path

AQUI = Path(__file__).resolve().parent
CAMPOS = {"liquida": ("instalacao", "liquida"), "base": ("cpi", "base_instalada"),
          "venda_zero": ("cpi", "venda_zero"), "perdidos": ("cpi", "perdidos")}


def comparar(api: dict, sac: list[dict]) -> list[tuple]:
    ger = {g["id"]: g for g in api["gerencias"]}
    return [(l["gc"], campo, ger[l["gc"]][b][c], float(l[campo]))
            for l in sac for campo, (b, c) in CAMPOS.items() if l[campo] != ""]


if __name__ == "__main__":
    mes = sys.argv[1] if len(sys.argv) > 1 else "202612"
    api = json.loads((AQUI.parent / "api/v1/meses" / f"{mes}.json").read_text(encoding="utf-8"))
    with open(AQUI / "referencia" / f"sac_{mes}.csv", encoding="utf-8") as f:
        linhas = comparar(api, list(csv.DictReader(f)))
    print(f"{'GC':4}{'medida':12}{'API':>9}{'SAC':>9}{'dif':>8}")
    for gc, campo, a, s in linhas:
        if a != s:
            print(f"{gc:4}{campo:12}{'-' if a is None else f'{a:.0f}':>9}{s:9.0f}{'' if a is None else f'{a - s:+.0f}':>8}")
    iguais = sum(a == s for *_, a, s in linhas)
    print(f"\n{iguais} de {len(linhas)} valores iguais ao SAC.")
    sys.exit(iguais != len(linhas))
