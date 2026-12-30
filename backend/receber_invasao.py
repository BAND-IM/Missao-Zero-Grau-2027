"""
receber_invasao.py: confere e grava os totais mensais do Combate à invasão (usado pelo GitHub Actions).

Recebe pelas variáveis de ambiente MES (AAAAMM) e DADOS, um JSON assim:
    {"ate": "2027-01-15", "encerrado": false, "rotas": {"A11": [50, 47]}}      # rota: [pesquisadas, sem invasão]

O envio traz o mês inteiro e substitui o anterior. Se algo não confere, nada é gravado.
"""
import json
import os
import re
import sys
from datetime import date, datetime
from pathlib import Path

from gerar import BRASILIA, RAIZ, gravar, ler, so_codigo

MES = re.compile(r"2027(0[1-9])")       # janeiro a setembro de 2027


class EnvioInvalido(Exception):
    pass


def conferir(mes: str, dados, base, anterior, hoje: date) -> dict:
    """Devolve o conteúdo pronto para gravar, ou levanta EnvioInvalido com o motivo."""
    if not MES.fullmatch(mes):
        raise EnvioInvalido("mês fora do período do incentivo")
    if not base:
        raise EnvioInvalido("o painel ainda não tem a base de geladeiras deste mês")
    if not isinstance(dados, dict) or set(dados) != {"ate", "encerrado", "rotas"}:
        raise EnvioInvalido("formato do envio não reconhecido")
    if not isinstance(dados["encerrado"], bool):
        raise EnvioInvalido("falta dizer se o mês está encerrado")
    try:
        ate = date.fromisoformat(dados["ate"])
    except (TypeError, ValueError):
        raise EnvioInvalido("data da última pesquisa inválida") from None
    if f"{ate:%Y%m}" != mes or ate > hoje:
        raise EnvioInvalido("a data da última pesquisa não é deste mês ou está no futuro")
    if dados["encerrado"] and mes >= f"{hoje:%Y%m}":
        raise EnvioInvalido("o mês só pode ser encerrado depois que termina")
    if anterior and anterior["encerrado"] and not dados["encerrado"]:
        raise EnvioInvalido("o mês já foi encerrado; para corrigir, envie de novo marcando o encerramento")
    rotas, conhecidas = dados["rotas"], {r["id"] for r in base["rotas"]}
    if not isinstance(rotas, dict) or not rotas:
        raise EnvioInvalido("nenhuma rota no envio")
    for rota, par in rotas.items():
        if not so_codigo(rota) or rota not in conhecidas:
            raise EnvioInvalido("há rota que não existe na base deste mês")
        if not (isinstance(par, list) and len(par) == 2 and all(type(n) is int for n in par) and 0 <= par[1] <= par[0] <= 9999):
            raise EnvioInvalido(f"quantidades inválidas na rota {rota}")
    return {"mes": mes, "ate": ate.isoformat(), "encerrado": dados["encerrado"], "rotas": dict(sorted(rotas.items()))}


def main() -> None:
    api = RAIZ / "api" / "v1"
    pasta, mes, agora = api / "invasao", os.environ.get("MES", ""), datetime.now(BRASILIA)
    if not MES.fullmatch(mes):              # antes de usar o valor em nome de arquivo
        sys.exit("Nada foi gravado: mês fora do período do incentivo.")
    try:
        dados = json.loads(os.environ.get("DADOS", ""))
        pronto = conferir(mes, dados, ler(api / "meses" / f"{mes}.json"), ler(pasta / f"{mes}.json"), agora.date())
    except json.JSONDecodeError:
        sys.exit("Nada foi gravado: o envio não é um JSON válido.")
    except EnvioInvalido as erro:
        sys.exit(f"Nada foi gravado: {erro}.")
    gravar(pasta / f"{mes}.json", {"atualizado_em": agora.isoformat(timespec="seconds"), **pronto})
    gravar(pasta / "index.json", {"meses": sorted(p.stem for p in pasta.glob("2*.json"))})
    print(f"Mês {mes}: {len(pronto['rotas'])} rotas gravadas, pesquisas até {pronto['ate']}.")


if __name__ == "__main__":
    main()
