"""consultas.py: monta e executa as consultas OData. Cada função devolve linhas já normalizadas."""
from __future__ import annotations

import re
import unicodedata
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor

from odata import carregar_config, iterar_paginas

from . import regras as R
from .lista import codigo_cliente


def igual(coluna: str, valor: str) -> str:
    return f"{coluna} eq '" + str(valor).replace("'", "''") + "'"


def um_de(coluna: str, valores: list[str]) -> str:
    return "(" + " or ".join(igual(coluna, v) for v in valores) + ")"


def filtro_medida(regra: dict, meses: list[str]) -> str:
    partes = [um_de(c, v) for c, v in regra["filtros"].items()]
    partes += [f"{c} ne '" + v.replace("'", "''") + "'" for c, vs in regra.get("excluir", {}).items() for v in vs]
    if regra.get("extra"):
        partes.append(f"({regra['extra']})")
    if regra["mes"]:
        partes.append(um_de(regra["mes"], meses))
    return " and ".join(partes)


def codigo_gc(texto: object) -> str:
    """'Gc. An' -> 'AN'."""
    return re.sub(r"^GC\.", "", re.sub(r"\s+", "", str(texto or "")).upper())


def codigo_sv(texto: object) -> str:
    """'Sv. G3. 1' -> 'G3.1'; balcão e textos fora do padrão -> ''."""
    m = re.match(r"^SV\.([A-Z0-9]+)\.(\d+)$", re.sub(r"\s+", "", str(texto or "")).upper())
    return f"{m[1]}.{m[2]}" if m else ""


def codigo_rota(texto: object) -> str:
    return str(texto or "").strip().upper()


def _simples(texto: object) -> str:
    t = unicodedata.normalize("NFKD", str(texto or "")).encode("ascii", "ignore").decode()
    return " ".join(t.upper().split())


class Datasphere:
    """Fonte real. A fonte simulada (simulado.py) tem os mesmos métodos."""

    def _linhas(self, modo: str, objeto: str, select: list[str], filtro: str) -> list[dict]:
        cfg = carregar_config()
        url = f"{cfg.url_consumo}/{modo}/{cfg.space}/{objeto}/{objeto}"
        return [l for pg in iterar_paginas(url, {"$select": ",".join(select), "$filter": filtro}) for l in pg]

    def comodato(self, nome: str, meses: list[str], regra: dict | None = None) -> list[dict]:
        regra = regra or R.MEDIDAS[nome]
        select = [R.CONTRATO, R.GC, R.SV, R.ROTA] + ([regra["mes"]] if regra["mes"] else []) + [regra["medida"]]
        return [{"gc": codigo_gc(l[R.GC]), "sv": codigo_sv(l[R.SV]), "rota": codigo_rota(l[R.ROTA]),
                 "mes": l.get(regra["mes"]) if regra["mes"] else None,
                 "valor": float(l[regra["medida"]] or 0)}
                for l in self._linhas("analytical", R.COMODATO, select, filtro_medida(regra, meses))]

    def comodato_lista(self, nome: str, meses: list[str], clientes: set[int]) -> list[dict]:
        """A mesma medida, aberta por cliente. Devolve só se cada linha é da Lista Foco: o código do cliente para aqui."""
        regra = R.MEDIDAS[nome]
        select = [R.CONTRATO, R.CLIENTE, R.GC, R.SV, R.ROTA, regra["mes"], regra["medida"]]
        return [{"gc": codigo_gc(l[R.GC]), "sv": codigo_sv(l[R.SV]), "rota": codigo_rota(l[R.ROTA]), "mes": l[regra["mes"]],
                 "valor": float(l[regra["medida"]] or 0), "foco": codigo_cliente(l[R.CLIENTE]) in clientes}
                for l in self._linhas("analytical", R.COMODATO, select, filtro_medida(regra, meses))]

    def parque_detalhe(self) -> list[dict]:
        """Um registro por contrato ativo, sem filtro de equipamento: permite refazer o parque se a regra mudar."""
        select = [R.CONTRATO, R.DIA_VISITA, R.CLIENTE, "STATUS_CLIENTE_Clien", R.GC, R.SV, R.ROTA, R.SEGMENTACAO,
                  R.AGRUPADOR, R.CLASSE, R.STATUS, R.MES_INICIO, R.QTD]
        linhas = self._linhas("analytical", R.COMODATO, select, um_de(R.STATUS, R.STATUS_CONTRATO))
        return [{c: l.get(c) for c in select} for l in linhas]

    def metas(self, meses: list[str]) -> list[dict]:
        linhas = self._linhas("relational", R.META_COMODATO,
                              ["ANOMES_REF", "DS_GERENCIA_COMERCIAL", "META_COMODATO_INST"], um_de("ANOMES_REF", meses))
        return [{"gc": codigo_gc(l["DS_GERENCIA_COMERCIAL"]), "mes": l["ANOMES_REF"],
                 "valor": float(l["META_COMODATO_INST"])} for l in linhas if l["META_COMODATO_INST"] is not None]

    def estrutura(self) -> list[dict]:
        """Rota -> supervisão, com a quantidade de clientes ativos por segmentação."""
        linhas = self._linhas("analytical", R.BASE_CLIENTE,
                              ["CD_ROTA", "DS_SUPERVISOR_ATUAL", "DS_SEGMENTACAO_ATUAL", "QUANTIDADE"],
                              "FL_CORRENTE eq 'S' and STATUS_CLIENTE eq 'Ativo'")
        return [{"rota": codigo_rota(l["CD_ROTA"]), "sv": codigo_sv(l["DS_SUPERVISOR_ATUAL"]),
                 "segmentacao": l["DS_SEGMENTACAO_ATUAL"], "clientes": float(l["QUANTIDADE"] or 0)} for l in linhas]

    def volume_meta(self, meses: list[str]) -> list[dict]:
        mes, rota, meta = "ANOMES_REF_Chave_Meta_SAP", "CD_ROTA_Chave_Meta_SAP", "META_VOLUME_Chave_Meta_SAP"
        linhas = self._linhas("analytical", R.VOLUME, [mes, rota, meta],
                              um_de(mes, meses) + " and " + igual("AGRUPADOR_PRODU_Chave_Meta_SAP", R.AGRUPADOR_REFRI))
        return [{"rota": codigo_rota(l[rota]), "mes": l[mes], "valor": float(l[meta] or 0)} for l in linhas]

    def volume_real(self, meses: list[str]) -> list[dict]:
        mes, rota, vol = "ANOMES_REF_Chave_Meta_SAP", "CD_ROTA_Chave_Meta_SAP", "FX_VOL_PADRAO_FAT"
        aceitos = {_simples(s) for s in R.STATUS_NF_REAL}
        linhas = self._linhas("analytical", R.VOLUME, [mes, rota, "NF_STATUS_Nota_Fiscal", vol],
                              um_de(mes, meses) + " and " + igual("AGRUPADOR_PRODU_Chave_Meta_SAP", R.AGRUPADOR_REFRI)
                              + " and " + R.FILTRO_PEDIDOS)
        soma: dict = defaultdict(float)
        for l in linhas:
            if _simples(l["NF_STATUS_Nota_Fiscal"]) in aceitos:
                soma[(codigo_rota(l[rota]), l[mes])] += float(l[vol] or 0)
        return [{"rota": r, "mes": m, "valor": v} for (r, m), v in soma.items()]


def coletar(fonte, meses: list[str], com_foto: bool = True, clientes: set[int] | None = None) -> dict:
    """Todas as consultas, no máximo 4 ao mesmo tempo. Qualquer falha interrompe: nunca grava resultado parcial."""
    tarefas = {n: (fonte.comodato, n, meses) for n in R.FLUXO + (R.FOTO if com_foto else [])}
    tarefas |= {"metas": (fonte.metas, meses), "estrutura": (fonte.estrutura,),
                "volume_meta": (fonte.volume_meta, meses), "volume_real": (fonte.volume_real, meses)}
    if clientes:
        tarefas |= {f"{n}_lista": (fonte.comodato_lista, n, meses, clientes) for n in R.FLUXO}
    with ThreadPoolExecutor(4) as ex:
        futuros = {n: ex.submit(t[0], *t[1:]) for n, t in tarefas.items()}
        return {n: f.result() for n, f in futuros.items()}
