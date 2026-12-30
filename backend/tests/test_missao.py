import sys
import threading
import unittest
import urllib.error
import urllib.request
from datetime import date
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import gerar
import receber_invasao
import servidor
from missao import regras as R
from missao.consultas import codigo_gc, codigo_sv, coletar, filtro_medida
from missao.indicadores import (Calculo, cpi_apresentacao, cpi_sac, id_trimestre, meses_do_trimestre, pct,
                                resumir_foto)
from missao.simulado import Simulado

MESES = ["202701", "202702", "202703"]


class Regras(unittest.TestCase):
    def test_cpi_do_sac_reproduz_o_print(self):
        self.assertEqual(cpi_sac(3040, 120, 16), 95.52)      # o SAC mostra 95,53 (arredondado); aqui trunca

    def test_cpi_da_apresentacao(self):
        self.assertEqual(cpi_apresentacao(90, 10, 5, 5), 85.71)       # (90+10-5-5)/(90+10+5)
        self.assertIsNone(cpi_apresentacao(90, None, 5, 5))

    def test_percentual_nao_sobe_de_faixa(self):
        self.assertEqual(pct(99.999, 100), 99.99)
        self.assertEqual(pct(90, 100), 90.0)
        self.assertIsNone(pct(5, 0))

    def test_periodos(self):
        self.assertEqual(meses_do_trimestre("202702"), MESES)
        self.assertEqual(id_trimestre("202709"), "2027T3")

    def test_codigos(self):
        self.assertEqual((codigo_gc("Gc. An"), codigo_sv("Sv. G3. 1"), codigo_sv("Sv. Ap.2")), ("AN", "G3.1", "AP.2"))
        self.assertEqual(codigo_sv("Sv. Bl. An"), "")

    def test_filtro(self):
        f = filtro_medida({"filtros": {"A": ["x", "d'y"]}, "excluir": {"B": ["z"]}, "mes": "M"}, ["202701"])
        self.assertEqual(f, "(A eq 'x' or A eq 'd''y') and B ne 'z' and (M eq '202701')")


class Niveis(unittest.TestCase):
    def setUp(self):
        self.d = coletar(Simulado(), MESES)
        self.foto = resumir_foto(self.d)

    def test_soma_das_gerencias_fecha_com_a_empresa(self):
        n = Calculo(self.d, self.foto).niveis(MESES, {"GM": ["AN", "AP"]})
        for bloco, campo in (("instalacao", "liquida"), ("cpi", "base_instalada"), ("volume_refri", "realizado")):
            for nivel, total in (("gerencias", "empresa"), ("gerencias_agrupadas", "incentivo")):
                self.assertAlmostEqual(sum(g[bloco][campo] for g in n[nivel]), n[total][bloco][campo], places=1)
            at = next(g for g in n["gerencias"] if g["id"] == "AT")
            self.assertAlmostEqual(n["empresa"][bloco][campo] - n["incentivo"][bloco][campo], at[bloco][campo], places=1)
        self.assertEqual(n["gm_sm"][0]["instalacao"]["meta"], 108 + 141)
        self.assertFalse([s for s in n["supervisoes_mistas"] if s["gerencia"] == "AT"])

    def test_soma_das_rotas_fecha_com_a_supervisao(self):
        n = Calculo(self.d, self.foto, self.foto["base_instalada"]).niveis(MESES, {})
        self.assertEqual(len({r["id"] for r in n["rotas"]}), 90)
        for s in n["supervisoes_mistas"]:
            rotas = [r for r in n["rotas"] if r["supervisao"] == s["id"]]
            for bloco, campo in (("instalacao", "parque_inicial"), ("instalacao", "liquida"), ("cpi", "base_instalada"),
                                 ("cpi", "venda_zero"), ("volume_refri", "meta"), ("volume_refri", "realizado")):
                self.assertAlmostEqual(sum(r[bloco][campo] for r in rotas), s[bloco][campo], places=1)
        self.assertIsNone(n["rotas"][0]["instalacao"]["meta"])

    def test_rota_so_sai_quando_a_publicacao_e_decidida(self):
        self.assertEqual(Calculo(self.d, self.foto).niveis(MESES, {}, rotas=False)["rotas"], [])
        self.assertIn("rota", self.foto["venda_zero"])
        with mock.patch.object(R, "PUBLICAR_ROTAS", False):
            self.assertTrue(all("rota" not in m for m in gerar.publicavel(self.foto).values()))

    def test_so_codigo_de_rota_e_publicado(self):
        foto = {"base_instalada": {"gc": {}, "sv": {}, "rota": {"T35": 1.0, "APE": 2.0, "T35 - NOME FICTICIO": 3.0}}}
        self.assertEqual(gerar.publicavel(foto)["base_instalada"]["rota"], {"T35": 1.0, "APE": 2.0})
        self.assertEqual([gerar.so_codigo(r) for r in ("233", "AN.1-1", "NOME FICTICIO", "NOME", "")],
                         [True, True, False, False, False])

    def test_foto_antiga_sem_rota_fica_sem_dado(self):
        b = Calculo(self.d, {m: {"gc": {}, "sv": {}} for m in self.foto}).bloco("rota", ["AN.1-1"], MESES)
        self.assertIsNone(b["cpi"]["base_instalada"])
        self.assertIsNone(b["cpi"]["cpi_sac_pct"])

    def test_meta_incompleta_vira_nula(self):
        meses = ["202610", "202611", "202612"]
        d = coletar(Simulado(), meses)
        self.assertEqual(Calculo(d, self.foto).bloco("gc", ["AN"], meses)["instalacao"]["meta"], 90)
        d["metas"] = [m for m in d["metas"] if m["mes"] != "202612"]
        b = Calculo(d, self.foto).bloco("gc", ["AN"], meses)
        self.assertIsNone(b["instalacao"]["meta"])
        self.assertIsNone(b["instalacao"]["atingimento_pct"])

    def test_metas_do_slide(self):
        n = Calculo(self.d, self.foto).niveis(MESES, {})
        tri = {g["id"]: g["instalacao"]["meta"] for g in n["gerencias_agrupadas"]}
        self.assertEqual(tri, {"AN": 108, "AP": 141, "G1": 141, "G2": 126, "G3": 111, "RV": 63, "SL": 63, "GU_PO": 90,
                               "RI_UR": 102, "IT_MO": 96, "PA_DI": 126})
        self.assertEqual(n["incentivo"]["instalacao"]["meta"], 1167)
        self.assertIsNone(n["empresa"]["instalacao"]["meta"])      # inclui a At, que não tem meta de instalação
        so = {g["id"]: g["instalacao"]["meta"] for g in n["gerencias"]}
        self.assertEqual((so["AN"], so["GU"], so["AT"]), (108, None, None))
        c = Calculo(self.d, self.foto)
        self.assertEqual(c.bloco("gc", ["GU", "PO"], ["202701"])["instalacao"]["meta"], 30)
        self.assertIsNone(c.bloco("gc", ["AN"], ["202710"])["instalacao"]["meta"])

    def test_cpi_soma_as_perdidas_nas_ativas(self):
        b = Calculo(self.d, self.foto).bloco("gc", ["AN"], ["202701"])
        c, meta = b["cpi"], b["instalacao"]["meta"]
        self.assertGreater(c["perdidos"], 0)
        ativas = c["base_instalada"] + c["perdidos"]
        self.assertEqual(c["cpi_pct"], cpi_apresentacao(ativas, meta, c["venda_zero"], c["perdidos"]))

    def test_mes_sem_foto(self):
        b = Calculo(self.d, None).bloco("gc", ["AN"], MESES)
        self.assertIsNone(b["cpi"]["base_instalada"])
        self.assertIsNone(b["cpi"]["cpi_pct"])


class Servidor(unittest.TestCase):
    def test_so_entrega_json_da_api_e_cors_local(self):
        class Falso(servidor.Api):
            falha = None

            def gerador(self):
                return Falso.falha

            def log_message(self, *a):
                pass
        raiz = Path(__file__).resolve().parent / "_api"
        (raiz / "v1").mkdir(parents=True, exist_ok=True)
        (raiz / "v1" / "index.json").write_text("{}", encoding="utf-8")
        s = servidor.criar(raiz, 0, Falso)
        threading.Thread(target=s.serve_forever, daemon=True).start()
        try:
            base = f"http://127.0.0.1:{s.server_port}"

            def abrir(caminho, origem):
                return urllib.request.urlopen(urllib.request.Request(base + caminho, headers={"Origin": origem}))
            self.assertEqual(abrir("/v1/index.json", "http://localhost:5500").headers["Access-Control-Allow-Origin"],
                             "http://localhost:5500")
            self.assertIsNone(abrir("/v1/index.json", "https://site.com").headers["Access-Control-Allow-Origin"])
            self.assertIn("Validação", abrir("/", "http://localhost").read().decode("utf-8"))
            self.assertEqual(abrir("/api/v1/index.json", "http://localhost").status, 200)

            def atualizar(origem, cabecalho="1", host=None):
                h = {"Origin": origem, "X-Missao": cabecalho, **({"Host": host} if host else {})}
                try:
                    return urllib.request.urlopen(urllib.request.Request(base + "/atualizar", b"", h)).status
                except urllib.error.HTTPError as e:
                    return e.code
            self.assertEqual(atualizar("http://localhost:8027"), 200)
            self.assertEqual(atualizar("https://site.com"), 403)
            self.assertEqual(atualizar("http://localhost:8027", ""), 403)
            self.assertEqual(atualizar("http://localhost:8027", "1", "site.com"), 403)
            Falso.falha = "motivo"
            self.assertEqual(atualizar("http://localhost:8027"), 502)
            for ruim in ("/validacao/../backend/.env", "/backend/.env", "/api/v1/../../backend/.env", "/v1/", "/v1/../../backend/.env", "/v1/nada.json"):
                with self.assertRaises(urllib.error.HTTPError):
                    abrir(ruim, "http://localhost")
        finally:
            s.shutdown()
            s.server_close()
            (raiz / "v1" / "index.json").unlink()
            (raiz / "v1").rmdir()
            raiz.rmdir()


class EnvioDaInvasao(unittest.TestCase):
    BASE = {"rotas": [{"id": "A11"}, {"id": "233"}]}

    def conferir(self, mes="202701", anterior=None, hoje=date(2027, 1, 20), base=BASE, **mudancas):
        dados = {"ate": "2027-01-15", "encerrado": False, "rotas": {"A11": [50, 47]}, **mudancas}
        return receber_invasao.conferir(mes, dados, base, anterior, hoje)

    def test_envio_correto(self):
        self.assertEqual(self.conferir(), {"mes": "202701", "ate": "2027-01-15", "encerrado": False, "rotas": {"A11": [50, 47]}})

    def test_recusa_o_que_nao_confere(self):
        for caso in ({"mes": "202612"}, {"mes": "../index"}, {"base": None}, {"ate": "2027-02-01"}, {"ate": "2027-01-21"}, {"ate": None},
                     {"rotas": {}}, {"rotas": {"Z99": [1, 1]}}, {"rotas": {"A11": [5, 6]}}, {"rotas": {"A11": [5, -1]}},
                     {"rotas": {"A11": [5.5, 1]}}, {"rotas": {"A11": [True, True]}}, {"rotas": {"A11": [5]}}, {"encerrado": "sim"}, {"cliente": 1}):
            with self.subTest(caso), self.assertRaises(receber_invasao.EnvioInvalido):
                self.conferir(**caso)

    def test_encerramento(self):
        with self.assertRaises(receber_invasao.EnvioInvalido):
            self.conferir(encerrado=True)                                       # o mês ainda não terminou
        depois = date(2027, 2, 2)
        self.assertTrue(self.conferir(encerrado=True, hoje=depois)["encerrado"])
        with self.assertRaises(receber_invasao.EnvioInvalido):
            self.conferir(anterior={"encerrado": True}, hoje=depois)            # não reabre sem querer
        self.assertTrue(self.conferir(anterior={"encerrado": True}, encerrado=True, hoje=depois)["encerrado"])


if __name__ == "__main__":
    unittest.main()
