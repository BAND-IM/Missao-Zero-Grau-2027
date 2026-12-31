"""indicadores.py: transforma as linhas do Datasphere nos indicadores. Sem rede e sem arquivos."""
from __future__ import annotations

from collections import defaultdict

from . import regras as R


def meses_do_trimestre(mes: str) -> list[str]:
    inicio = (int(mes[4:]) - 1) // 3 * 3 + 1
    return [f"{mes[:4]}{m:02d}" for m in range(inicio, inicio + 3)]


def id_trimestre(mes: str) -> str:
    return f"{mes[:4]}T{(int(mes[4:]) - 1) // 3 + 1}"


def pct(parte: float | None, todo: float | None) -> float | None:
    """Percentual com 2 casas, truncado (99,999 não vira 100 e não muda a faixa de pontos)."""
    if parte is None or not todo:
        return None
    return int(round(parte / todo * 1e6) / 100) / 100


def cpi_apresentacao(ativas, meta, venda_zero, perdidos) -> float | None:
    """(Ativas + Meta - Venda Zero - Perdidas) / (Ativas + Meta + Perdidas); Ativas = base instalada + perdidas."""
    if None in (ativas, meta, venda_zero, perdidos):
        return None
    return pct(ativas + meta - venda_zero - perdidos, ativas + meta + perdidos)


def cpi_sac(base, venda_zero, perdidos) -> float | None:
    """(Base - Venda Zero - Perdidos) / Base."""
    return None if None in (base, venda_zero, perdidos) else pct(base - venda_zero - perdidos, base)


def estrutura_rotas(linhas: list[dict]) -> tuple[dict[str, str], list[str], list[str]]:
    """({rota: supervisão}, supervisões em que a Mista tem mais clientes, e em que a Segmentada tem mais)."""
    por_rota: dict = defaultdict(lambda: defaultdict(float))
    por_sv: dict = defaultdict(lambda: defaultdict(float))
    for l in linhas:
        if l["sv"]:
            por_rota[l["rota"]][l["sv"]] += l["clientes"]
            por_sv[l["sv"]][l["segmentacao"]] += l["clientes"]
    rotas = {r: max(s, key=s.get) for r, s in por_rota.items()}
    maior = {s: str(max(g, key=g.get) or "") for s, g in por_sv.items() if s.split(".")[0] in R.GERENCIAS}
    return (rotas, sorted(s for s, g in maior.items() if g == R.SEGMENTACAO_MISTA),
            sorted(s for s, g in maior.items() if g.upper().startswith(R.SEGMENTACAO_SEGMENTADA)))


class Calculo:
    def __init__(self, dados: dict, foto: dict | None = None, parque: dict | None = None, pdvs: dict | None = None,
                 rotas_segmentadas: list[str] = R.ROTAS_SEGMENTADAS):
        self.d = dados
        self.foto = foto                    # {medida: {"gc": {...}, "sv": {...}, "rota": {...}}} ou None
        self.parque = parque                # {"gc": {...}, "sv": {...}, "rota": {...}} ou None
        self.pdvs = pdvs                    # PDVs da Lista Foco: {"gc": {...}, "sv": {...}, "rota": {...}} ou None
        # Pela base de clientes. A lista da Segmentada vem de regras.py e prevalece: quem está nela sai da Supervisão Mista
        self.rota_sv, self.mistas_base, self.segmentadas_base = estrutura_rotas(dados["estrutura"])
        self.mistas = [s for s in self.mistas_base if s not in R.SUPERVISOES_SEGMENTADAS]
        self.segmentadas = [s for s in R.SUPERVISOES_SEGMENTADAS if s in self.rota_sv.values()]
        self.rotas_segmentadas = set(rotas_segmentadas)

    def _fluxo(self, nome: str, campo: str, ids: set[str], meses: list[str]) -> float:
        return sum(l["valor"] for l in self.d[nome] if l[campo] in ids and l["mes"] in meses)

    def _volume(self, nome: str, campo: str, ids: set[str], meses: list[str]) -> float:
        def dono(rota):
            if campo == "rota":
                return rota
            sv = self.rota_sv.get(rota, "")
            return sv if campo == "sv" else sv.split(".")[0]
        return sum(l["valor"] for l in self.d[nome] if l["mes"] in meses and dono(l["rota"]) in ids)

    def _meta(self, ids: set[str], meses: list[str]) -> float | None:
        """Soma das metas; None se faltar qualquer gerência ou mês (meta parcial daria atingimento falso)."""
        if any(m in R.MESES_INCENTIVO for m in meses):
            return self._meta_incentivo(ids, meses)
        metas = {(l["gc"], l["mes"]): l["valor"] for l in self.d["metas"]}
        chaves = [(g, m) for g in ids for m in meses]
        return sum(metas[c] for c in chaves) if all(c in metas for c in chaves) else None

    @staticmethod
    def _meta_incentivo(ids: set[str], meses: list[str]) -> float | None:
        """Metas da apresentação. None quando os ids não formam GCs completas (ex.: só Gurupi, que tem meta com Porangatu)."""
        if not all(m in R.MESES_INCENTIVO for m in meses):
            return None
        faltam = set(ids)
        total = 0
        for grupo in R.METAS_INCENTIVO:
            if set(R.AGRUPADAS[grupo]) <= faltam:
                total += sum(R.meta_do_mes(grupo, m) for m in meses)
                faltam -= set(R.AGRUPADAS[grupo])
        return None if faltam else total

    def bloco(self, campo: str, ids: list[str], meses: list[str]) -> dict:
        ids = set(ids)
        inst, ret = (self._fluxo(n, campo, ids, meses) for n in ("instalacoes", "retiradas"))
        # Fotos salvas sem o nível rota não têm a chave: o valor fica sem dado, não zero
        def somar(foto):
            return sum(foto[campo].get(i, 0) for i in ids) if foto and campo in foto else None
        foto = {n: somar(self.foto[n]) if self.foto else None for n in R.FOTO}
        parque = somar(self.parque)
        meta = self._meta(ids, meses) if campo == "gc" else None
        v_meta, v_real = (self._volume(n, campo, ids, meses) for n in ("volume_meta", "volume_real"))
        base, vz, perd = foto["base_instalada"], foto["venda_zero"], foto["perdidos"]
        return {
            "instalacao": {"parque_inicial": parque, "instalacoes": inst, "retiradas": ret, "liquida": inst - ret,
                           "meta": None if meta is None else round(meta, 2), "atingimento_pct": pct(inst - ret, meta)},
            "cpi": {"base_instalada": base, "venda_zero": vz, "perdidos": perd,
                    "cpi_pct": cpi_apresentacao(None if None in (base, perd) else base + perd, meta, vz, perd), "cpi_sac_pct": cpi_sac(base, vz, perd)},
            "volume_refri": {"meta": round(v_meta, 2) or None, "realizado": round(v_real, 2),
                             "atingimento_pct": pct(v_real, v_meta)},
            "lista_foco": self._lista(campo, ids, meses, inst, meta),
        }

    def _lista(self, campo: str, ids: set[str], meses: list[str], instalacoes: float, meta: float | None) -> dict:
        """Lista Foco: instalação líquida nos PDVs da lista, na supervisão atual de cada um (a mesma da instalação)."""
        if not self.pdvs or "instalacoes_lista" not in self.d:
            return {"status": "pendente", "ativacoes": None, "ativacoes_foco": None, "maximo_foco": None, "percentual": None}
        inst, ret = (sum(l["valor"] for l in self.d[f"{n}_lista"] if l["foco"] and l[campo] in ids and l["mes"] in meses)
                     for n in ("instalacoes", "retiradas"))
        return {"status": "ok", "ativacoes": instalacoes, "ativacoes_foco": inst - ret,
                "maximo_foco": sum(self.pdvs[campo].get(i, 0) for i in ids), "percentual": pct(inst - ret, meta)}

    def segmentada(self, meses: list[str], rotas: bool = True) -> dict | None:
        """
        Volume de refrigerantes e das marcas para a GC, as supervisões e as rotas da Segmentada. A GC e a supervisão
        somam todas as rotas delas. None sem a leitura por marca.
        """
        if "marca_meta" not in self.d:
            return None
        def bloco(campo, ids):
            def dono(rota):
                return rota if campo == "rota" else self.rota_sv.get(rota, "")
            def medir(meta, real, marca=None):
                m, r = (round(sum(l["valor"] for l in self.d[n] if l["mes"] in meses and dono(l["rota"]) in ids
                                  and (marca is None or l["marca"] == marca)), 2) for n in (meta, real))
                return {"meta": m or None, "realizado": r}
            return {"volume_refri": medir("volume_meta", "volume_real"),
                    "pilares": {p: medir("marca_meta", "marca_real", p) for p in R.MARCAS_SEGMENTADA}}
        da_gc = {s for s in self.rota_sv.values() if s.split(".")[0] == R.GERENCIA_SEGMENTADA}
        return {
            "gerencias": [{"id": R.GERENCIA_SEGMENTADA, **bloco("sv", da_gc)}],
            "supervisoes": [{"id": s, "gerencia": s.split(".")[0], **bloco("sv", {s})} for s in self.segmentadas],
            "rotas": [{"id": r, "gerencia": s.split(".")[0], "supervisao": s, **bloco("rota", {r})}
                      for r, s in sorted(self.rota_sv.items(), key=lambda x: (x[1], x[0])) if r in self.rotas_segmentadas and rotas],
        }

    def niveis(self, meses: list[str], gm_sm: dict[str, list[str]], rotas: bool = True) -> dict:
        mistas = set(self.mistas_base)
        return {
            "empresa": self.bloco("gc", list(R.GERENCIAS), meses),
            "incentivo": self.bloco("gc", [g for gs in R.AGRUPADAS.values() for g in gs], meses),
            "gerencias": [{"id": g, "nome": n, **self.bloco("gc", [g], meses)} for g, n in R.GERENCIAS.items()],
            "gerencias_agrupadas": [{"id": i, "nome": " + ".join(R.GERENCIAS[g] for g in gs), "gerencias": gs,
                                     **self.bloco("gc", gs, meses)} for i, gs in R.AGRUPADAS.items()],
            "gm_sm": [{"id": n, "nome": n, "gerencias": gs, **self.bloco("gc", gs, meses)} for n, gs in gm_sm.items()],
            "supervisoes_mistas": [{"id": s, "gerencia": s.split(".")[0], **self.bloco("sv", [s], meses)}
                                   for s in self.mistas],
            "rotas": [{"id": r, "gerencia": s.split(".")[0], "supervisao": s, "segmentada": r in self.rotas_segmentadas,
                       **self.bloco("rota", [r], meses)}
                      for r, s in sorted(self.rota_sv.items(), key=lambda x: (x[1], x[0])) if s in mistas and rotas],
        }


def resumir_foto(dados: dict) -> dict:
    """{medida: {"gc": {id: total}, "sv": {id: total}, "rota": {id: total}}} das medidas de situação atual."""
    saida = {}
    for nome in R.FOTO:
        saida[nome] = {"gc": defaultdict(float), "sv": defaultdict(float), "rota": defaultdict(float)}
        for l in dados[nome]:
            saida[nome]["gc"][l["gc"]] += l["valor"]
            if l["sv"]:
                saida[nome]["sv"][l["sv"]] += l["valor"]
                saida[nome]["rota"][l["rota"]] += l["valor"]
        saida[nome] = {k: dict(v) for k, v in saida[nome].items()}
    return saida
