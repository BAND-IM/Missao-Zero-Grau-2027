"""simulado.py: fonte com números FICTÍCIOS, para o front trabalhar sem credenciais e para os testes."""
from __future__ import annotations

from . import regras as R

_FAIXA = {"instalacoes": (18, 14), "retiradas": (4, 6), "base_instalada": (450, 200), "venda_zero": (20, 25),
          "perdidos": (2, 5)}


def _n(*chaves) -> int:
    return sum(ord(c) * (i + 7) for i, c in enumerate("|".join(map(str, chaves))))


class Simulado:
    svs = [f"{g}.{i}" for g in R.GERENCIAS for i in (1, 2)]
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
                 "segmentacao": "Segmentada Mod" if s.startswith("AT") else R.SEGMENTACAO_MISTA}
                for s in self.svs for r in (1, 2, 3)]

    def volume_meta(self, meses):
        return [{"rota": l["rota"], "mes": m, "valor": 9000.0} for l in self.estrutura() for m in meses]

    def volume_real(self, meses):
        return [{"rota": l["rota"], "mes": m, "valor": 7800.0 + _n(l["rota"], m) % 2400}
                for l in self.estrutura() for m in meses]
