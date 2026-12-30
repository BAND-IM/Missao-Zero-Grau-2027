"""
preparar_lista.py: prepara a Lista Foco para o painel. Rodar só quando a lista oficial mudar.

    pip install openpyxl
    python preparar_lista.py "caminho/da/planilha.xlsx"

Grava:
  dados/lista_foco.txt     códigos dos clientes, compactados. NÃO vai para o Git; copie para o secret LISTA_FOCO.
  config/lista_foco.json   só a quantidade de PDVs por gerência, supervisão e rota. Vai para o Git.
"""
import sys
from collections import Counter

from gerar import RAIZ, gravar, so_codigo
from missao.consultas import codigo_gc, codigo_rota, codigo_sv
from missao.lista import codificar, codigo_cliente

ABA = "Lista Foco Geladeira KO"


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    import openpyxl
    linhas = openpyxl.load_workbook(sys.argv[1], read_only=True, data_only=True)[ABA].iter_rows(values_only=True)
    titulos = next(linhas)
    pdvs = {}
    for l in linhas:
        c = dict(zip(titulos, l))
        if (cliente := codigo_cliente(c["Cód. Cliente"])) is not None:
            pdvs[cliente] = (codigo_gc(c["Gerência"]), codigo_sv(c["Supervisão"]), codigo_rota(c["Rota"]))
    if not pdvs or any(not all(p) or not so_codigo(p[2]) for p in pdvs.values()):
        sys.exit("Nada foi gravado: há PDV sem gerência, supervisão ou rota reconhecida.")
    niveis = {n: dict(sorted(Counter(p[i] for p in pdvs.values()).items())) for i, n in enumerate(("gc", "sv", "rota"))}
    gravar(RAIZ / "config" / "lista_foco.json", {"pdvs": len(pdvs), **niveis})
    (RAIZ / "dados" / "lista_foco.txt").write_text(codificar(pdvs), encoding="utf-8")
    print(f"{len(pdvs)} PDVs em {len(niveis['sv'])} supervisões. Copie dados/lista_foco.txt para o secret LISTA_FOCO.")


if __name__ == "__main__":
    main()
