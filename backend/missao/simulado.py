"""simulado.py: fonte com números FICTÍCIOS, para o front trabalhar sem credenciais e para os testes."""
from __future__ import annotations

from . import regras as R

_FAIXA = {"instalacoes": (18, 14), "retiradas": (4, 6), "base_instalada": (450, 200), "venda_zero": (20, 25),
          "perdidos": (2, 5)}


def _n(*chaves) -> int:
    return sum(ord(c) * (i + 7) for i, c in enumerate("|".join(map(str, chaves))))


class Simulado:
    svs = [f"{g}.{i}" for g in R.GERENCIAS for i in (1, 2)]
    # Supervisões segmentadas em gerências mistas: só no volume, para não mexer no comodato
    segmentadas = ["G1.3", "G2.3"]
    rotas_segmentadas = [f"{s}-{r}" for s in ("AP.1", "AT.1", "AT.2", "G1.3", "G2.3") for r in (1, 2, 3)] + [
        "AN.1-1", "AN.1-2", "GU.1-1", "PA.1-1", "RV.1-1"]
    pdvs = {"gc": dict.fromkeys(R.GERENCIAS, 200), "sv": {f"{g}.{i}": 100 for g in R.GERENCIAS for i in (1, 2)},
            "rota": {f"{g}.{i}-{r}": n for g in R.GERENCIAS for i in (1, 2) for r, n in ((1, 34), (2, 33), (3, 33))}}

    def comodato(self, nome, meses):
        minimo, amplitude = _FAIXA[nome]
        saida = []
        for s in self.svs:
            for m in (meses if R.MEDIDAS[nome]["mes"] else [None]):
                parte, resto = divmod(minimo + _n(nome, s, m) % amplitude, 3)      # divide o total entre as 3 rotas
                saida += [{"gc": s.split(".")[0], "sv": s, "rota": f"{s}-{r}", "mes": m,
                           "valor": float(parte + (r <= resto))} for r in (1, 2, 3)]
        return saida

    def comodato_lista(self, nome, meses, clientes):
        """Cerca de metade de cada valor cai em PDV da lista."""
        partes = []
        for l in self.comodato(nome, meses):
            foco = l["valor"] // 2 + _n(l["rota"], l["mes"]) % 2 * (l["valor"] % 2)
            partes += [{**l, "valor": foco, "foco": True}, {**l, "valor": l["valor"] - foco, "foco": False}]
        return partes

    def metas(self, meses):
        return [{"gc": g, "mes": m, "valor": 30.0} for g in R.GERENCIAS for m in meses]

    def estrutura(self):
        return [{"rota": f"{s}-{r}", "sv": s, "clientes": 100.0,
                 "segmentacao": "Segmentada Mod" if s.startswith("AT") or s in self.segmentadas else R.SEGMENTACAO_MISTA}
                for s in self.svs + self.segmentadas for r in (1, 2, 3)]

    def volume_meta(self, meses):
        return [{"rota": l["rota"], "mes": m, "valor": 9000.0} for l in self.estrutura() for m in meses]

    def volume_real(self, meses):
        return [{"rota": l["rota"], "mes": m, "valor": 7800.0 + _n(l["rota"], m) % 2400}
                for l in self.estrutura() for m in meses]

    def volume_marca_meta(self, meses):
        partes = {"FANTA": 1500.0, "SPRITE": 900.0, "KUAT": 500.0, "COCA-COLA": 6100.0}
        return [{**l, "marca": m, "valor": v} for l in self.volume_meta(meses) for m, v in partes.items()]

    def volume_marca_real(self, meses):
        saida = []
        for l in self.volume_real(meses):
            partes = {m: float(round(v * (0.86 + _n(m, l["rota"], l["mes"]) % 37 / 100)))
                      for m, v in (("FANTA", 1500), ("SPRITE", 900), ("KUAT", 500))}
            partes["COCA-COLA"] = l["valor"] - sum(partes.values())
            saida += [{**l, "marca": m, "valor": v} for m, v in partes.items()]
        return saida
