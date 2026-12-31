"""consultas.py: monta e executa as consultas OData. Cada função devolve linhas já normalizadas."""
from __future__ import annotations

import re
import unicodedata
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor

from odata import ErroOData, carregar_config, get_xml, iterar_paginas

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

    def coluna_marca(self) -> str:
        """Nome técnico da dimensão MARCA ligada à chave da meta, a mesma do agrupador e da rota. Sai do próprio modelo."""
        cfg = carregar_config()
        xml = get_xml(f"{cfg.url_consumo}/analytical/{cfg.space}/{R.VOLUME}/$metadata").decode("utf-8", "replace")
        colunas = sorted(set(re.findall(r'<Property\b[^>]*?\bName="([^"]+)"', xml)))
        return escolher_marca(colunas)

    def diagnostico_marca(self, mes: str) -> None:
        """
        Quando a marca não fecha: mostra no log a meta e o real por marca SEM o filtro de agrupador, quanto disso vem de
        cada agrupador, e em que outras tabelas há marca e meta. Só nomes de colunas e totais da empresa.
        """
        ref, rota, ag = "ANOMES_REF_Chave_Meta_SAP", "CD_ROTA_Chave_Meta_SAP", "AGRUPADOR_PRODU_Chave_Meta_SAP"
        marca, meta, vol = self.coluna_marca(), "META_VOLUME_Chave_Meta_SAP", "FX_VOL_PADRAO_FAT"
        alvo = um_de(marca, self.nomes_da_marca(marca, mes))
        for titulo, colunas in (("por marca", [ref, marca]), ("por marca e rota, somada", [ref, rota, marca]),
                                ("por marca e agrupador", [ref, rota, marca, ag])):
            soma: dict = defaultdict(lambda: [0.0, 0.0])
            for l in self._linhas("analytical", R.VOLUME, [*colunas, meta, vol], f"{igual(ref, mes)} and {alvo}"):
                s = soma[" / ".join(str(l[c]) for c in colunas if c not in (ref, rota))]
                s[0] += float(l[meta] or 0)
                s[1] += float(l[vol] or 0)
            print(f"  {mes} {titulo} [meta, volume]: { {k: [round(x, 1) for x in v] for k, v in sorted(soma.items()) if any(v)} }")

    def nomes_da_marca(self, marca: str, mes: str) -> list[str]:
        """Como Fanta, Sprite e Kuat estão escritos no modelo."""
        alvos = {_simples(n) for n in R.MARCAS_SEGMENTADA.values()}
        ref = "ANOMES_REF_Chave_Meta_SAP"
        nomes = {l[marca] for l in self._linhas("analytical", R.VOLUME, [ref, marca, "FX_VOL_PADRAO_FAT"], igual(ref, mes))}
        achados = sorted(n for n in nomes if n and _simples(n) in alvos)
        if not achados:
            raise ValueError("nenhuma das marcas foi encontrada")
        return achados

    def tabelas_com_marca(self) -> None:
        cfg = carregar_config()
        ativos = [a for pg in iterar_paginas(f"{cfg.url_catalogo}/spaces('{cfg.space}')/assets") for a in pg]
        def colunas(a: dict) -> tuple[str, list[str]]:
            url = a.get("assetAnalyticalMetadataUrl") or a.get("assetRelationalMetadataUrl")
            try:
                xml = get_xml(url).decode("utf-8", "replace") if url else ""
            except ErroOData:
                return a["name"], ["(sem acesso)"]
            return a["name"], sorted(set(re.findall(r'<Property\b[^>]*?\bName="([^"]+)"', xml)))
        with ThreadPoolExecutor(4) as ex:
            for nome, cols in ex.map(colunas, ativos):
                achadas = [c for c in cols if re.search("MARCA|META", c.upper())]
                if any("MARCA" in c.upper() for c in achadas) or "META" in nome.upper():
                    print(f"  Tabela {nome}: {', '.join(achadas[:25]) or 'sem coluna de marca ou meta'}")

    def volume_marca_meta(self, meses: list[str]) -> list[dict]:
        mes, rota, meta = "ANOMES_REF_Chave_Meta_SAP", "CD_ROTA_Chave_Meta_SAP", "META_VOLUME_Chave_Meta_SAP"
        marca = self.coluna_marca()
        linhas = self._linhas("analytical", R.VOLUME, [mes, rota, marca, meta],
                              um_de(mes, meses) + " and " + igual("AGRUPADOR_PRODU_Chave_Meta_SAP", R.AGRUPADOR_REFRI))
        return [{"rota": codigo_rota(l[rota]), "mes": l[mes], "marca": _simples(l[marca]), "valor": float(l[meta] or 0)} for l in linhas]

    def volume_marca_real(self, meses: list[str]) -> list[dict]:
        mes, rota, vol = "ANOMES_REF_Chave_Meta_SAP", "CD_ROTA_Chave_Meta_SAP", "FX_VOL_PADRAO_FAT"
        marca, aceitos = self.coluna_marca(), {_simples(s) for s in R.STATUS_NF_REAL}
        linhas = self._linhas("analytical", R.VOLUME, [mes, rota, marca, "NF_STATUS_Nota_Fiscal", vol],
                              um_de(mes, meses) + " and " + igual("AGRUPADOR_PRODU_Chave_Meta_SAP", R.AGRUPADOR_REFRI)
                              + " and " + R.FILTRO_PEDIDOS)
        return [{"rota": codigo_rota(l[rota]), "mes": l[mes], "marca": _simples(l[marca]), "valor": float(l[vol] or 0)}
                for l in linhas if _simples(l["NF_STATUS_Nota_Fiscal"]) in aceitos]


def escolher_marca(colunas: list[str]) -> str:
    """Entre as colunas do modelo, a da marca na chave da meta ou, sem ela, a única com MARCA no nome. Na dúvida, falha e diz o que achou, em vez de escolher."""
    todas = [c for c in colunas if "MARCA" in c.upper()]
    da_meta = [c for c in todas if c.upper().endswith("_CHAVE_META_SAP")]
    for grupo in ([c for c in da_meta if c.upper() == "MARCA_CHAVE_META_SAP"], da_meta, todas):
        nomes = [c for c in grupo if not c.upper().startswith("CD_")]      # o filtro é pelo nome da marca, não pelo código
        if len(nomes) == 1:
            return nomes[0]
        if grupo:
            break
    raise ValueError(f"coluna da marca não identificada. Colunas com MARCA no modelo: {todas}")


def coletar_marcas(fonte, dados: dict, meses: list[str]) -> dict:
    """
    Meta e realizado por marca, para a Segmentada. A soma de todas as marcas tem de fechar com o total de refrigerantes
    já lido, com folga de 0,5% porque há nota nova entre uma consulta e outra. Um problema aqui deixa só a Segmentada
    sem dado: não derruba o resto do painel.
    """
    try:
        with ThreadPoolExecutor(2) as ex:
            meta, real = ex.submit(fonte.volume_marca_meta, meses), ex.submit(fonte.volume_marca_real, meses)
            marcas = {"marca_meta": meta.result(), "marca_real": real.result()}
        for nome, total in (("marca_meta", "volume_meta"), ("marca_real", "volume_real")):
            for m in meses:
                a, b = (sum(l["valor"] for l in linhas if l["mes"] == m) for linhas in (marcas[nome], dados[total]))
                if abs(a - b) > abs(b) * 0.005 + 0.01:
                    raise ValueError(f"{total} de {m}: {a:.2f} somando as marcas, {b:.2f} no total")
        lidas = {l["marca"] for l in marcas["marca_meta"] if l["valor"]}
        if faltam := [n for n in R.MARCAS_SEGMENTADA.values() if _simples(n) not in lidas]:
            raise ValueError(f"marcas sem meta: {', '.join(faltam)}. Marcas com meta: {', '.join(sorted(lidas))}")
    except (ErroOData, ValueError, KeyError) as erro:
        print(f"Atenção: a Segmentada ficou sem dados. {erro}")
        if isinstance(fonte, Datasphere):
            for passo in (lambda: fonte.diagnostico_marca(meses[-1]), fonte.tabelas_com_marca):
                try:
                    passo()
                except (ErroOData, ValueError, KeyError, TypeError) as outro:
                    print(f"  O diagnóstico da marca parou: {type(outro).__name__}")
        return {}
    pilar = {_simples(n): p for p, n in R.MARCAS_SEGMENTADA.items()}
    return {nome: [{**l, "marca": pilar[l["marca"]]} for l in linhas if l["marca"] in pilar] for nome, linhas in marcas.items()}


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
