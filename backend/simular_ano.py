"""
simular_ano.py: movimento de geladeiras de 2026, mês a mês e por gerência, para simular a regra de 2027 no passado.

    python simular_ano.py            lê o Datasphere e grava api/v1/simulacao/2026.json

O painel não usa este arquivo. Além das medidas oficiais, lê dois controles, porque o Datasphere mostra a situação de
hoje e não a da época:
  encerradas  geladeiras instaladas no mês cujo registro já está com status de distrato. A medida oficial não as conta.
  fora        movimento de clientes hoje em rota eventual ou sem Dia de Visita, que a medida oficial também não conta.
"""
from __future__ import annotations

import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime

from gerar import BRASILIA, RAIZ, gravar
from missao import regras as R
from missao.consultas import Datasphere
from odata import ErroAutenticacao, ErroConfiguracao, ErroOData

ANO = "2026"
INST, RET = R.MEDIDAS["instalacoes"], R.MEDIDAS["retiradas"]
LEITURAS = {
    "instalacoes": INST,
    "retiradas": RET,
    "instalacoes_encerradas": {**INST, "filtros": {**INST["filtros"], R.STATUS: R.STATUS_DISTRATO}},
    "instalacoes_sem_exclusao": {**INST, "excluir": {}},
    "retiradas_sem_exclusao": {**RET, "excluir": {}},
}


def resumir(linhas: dict[str, list[dict]], metas: list[dict], meses: list[str]) -> list[dict]:
    """Uma entrada por gerência agrupada, com os meses. Sem meta para toda a gerência no mês: null, nunca zero."""
    meta = {(m["gc"], m["mes"]): m["valor"] for m in metas}

    def mes_de(gs: list[str], mes: str) -> dict:
        v = {n: sum(l["valor"] for l in ls if l["gc"] in gs and l["mes"] == mes) for n, ls in linhas.items()}
        chaves = [(g, mes) for g in gs]
        return {"instalacoes": v["instalacoes"], "retiradas": v["retiradas"], "liquida": v["instalacoes"] - v["retiradas"],
                "meta_datasphere": round(sum(meta[c] for c in chaves), 2) if all(c in meta for c in chaves) else None,
                "instalacoes_encerradas": v["instalacoes_encerradas"],
                "instalacoes_fora": v["instalacoes_sem_exclusao"] - v["instalacoes"],
                "retiradas_fora": v["retiradas_sem_exclusao"] - v["retiradas"]}
    return [{"id": i, "meses": {m: mes_de(gs, m) for m in meses}} for i, gs in R.AGRUPADAS.items()]


def main() -> None:
    agora = datetime.now(BRASILIA)
    meses = [f"{ANO}{m:02d}" for m in range(1, 13)]
    fonte = Datasphere()
    with ThreadPoolExecutor(4) as ex:
        futuros = {n: ex.submit(fonte.comodato, n, meses, r) for n, r in LEITURAS.items()}
        metas = ex.submit(fonte.metas, meses)
        linhas = {n: f.result() for n, f in futuros.items()}
    if not linhas["instalacoes"] or not linhas["retiradas"]:
        sys.exit("O Datasphere não devolveu o movimento do ano. Nada foi gravado.")
    destino = RAIZ / "api" / "v1" / "simulacao" / f"{ANO}.json"
    gravar(destino, {"atualizado_em": agora.isoformat(timespec="seconds"), "ano": ANO, "meses": meses,
                     "gerencias_agrupadas": resumir(linhas, metas.result(), meses)})
    print(f"Simulação gravada em {destino}.")


if __name__ == "__main__":
    try:
        main()
    except (ErroAutenticacao, ErroConfiguracao, ErroOData) as erro:
        sys.exit(f"Falha ao ler o Datasphere. Nada foi gravado.\n{erro}")
