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
import simular_ano
from missao import regras as R
from missao.consultas import codigo_gc, codigo_sv, coletar, coletar_marcas, escolher_marca, filtro_medida
from missao.indicadores import (Calculo, cpi_apresentacao, cpi_sac, id_trimestre, meses_do_trimestre, pct,
                                resumir_foto)
from missao.lista import carregar, codificar, codigo_cliente, confere, decodificar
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
        self.assertEqual(n["gm_sm"][0]["instalacao"]["meta"], 111 + 126)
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

    def test_metas_por_trimestre_e_por_mes(self):
        self.assertEqual([sum(m[t] for m in R.METAS_INCENTIVO.values()) for t in range(3)], [1167, 1167, 1166])
        for grupo, metas in R.METAS_INCENTIVO.items():
            for t, meta in enumerate(metas):
                partes = [R.meta_do_mes(grupo, m) for m in R.MESES_INCENTIVO[t * 3:t * 3 + 3]]
                self.assertEqual(sum(partes), meta)
                self.assertLessEqual(max(partes) - min(partes), 1)

    def test_metas_do_slide(self):
        n = Calculo(self.d, self.foto).niveis(MESES, {})
        tri = {g["id"]: g["instalacao"]["meta"] for g in n["gerencias_agrupadas"]}
        self.assertEqual(tri, {"AN": 111, "AP": 126, "G1": 87, "G2": 98, "G3": 60, "RV": 74, "SL": 66, "GU_PO": 108,
                               "RI_UR": 152, "IT_MO": 135, "PA_DI": 150})
        self.assertEqual(n["incentivo"]["instalacao"]["meta"], 1167)
        self.assertIsNone(n["empresa"]["instalacao"]["meta"])      # inclui a At, que não tem meta de instalação
        so = {g["id"]: g["instalacao"]["meta"] for g in n["gerencias"]}
        self.assertEqual((so["AN"], so["GU"], so["AT"]), (111, None, None))
        c = Calculo(self.d, self.foto)
        self.assertEqual(c.bloco("gc", ["GU", "PO"], ["202701"])["instalacao"]["meta"], 36)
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


class ResumoDoParque(unittest.TestCase):
    def linha(self, **o):
        return {R.CONTRATO: "C1", R.CLIENTE: "987654", R.DIA_VISITA: "Seg", R.GC: "Gc. An", R.SV: "Sv. An.1", R.ROTA: "A11",
                R.SEGMENTACAO: "Mista", R.AGRUPADOR: "Total Ko", R.CLASSE: "Geladeira", R.STATUS: R.STATUS_CONTRATO[0], R.QTD: 1, **o}

    def test_refaz_o_total_com_o_filtro_da_regra(self):
        fora = [{R.DIA_VISITA: "--"}, {R.SEGMENTACAO: "Eventual"}, {R.AGRUPADOR: "Monster"}, {R.CLASSE: "Post Mix"}]
        r = gerar.resumir_parque([self.linha(), self.linha(**{R.QTD: 2}), *(self.linha(**f) for f in fora)])
        self.assertEqual(sum(l["quantidade"] for l in r), 7)
        self.assertEqual(gerar.total_do_resumo(r), 3)

    def test_nao_leva_cliente_contrato_nem_nome(self):
        r = gerar.resumir_parque([self.linha(**{R.ROTA: "FULANO DE TAL"})])
        self.assertEqual(r[0]["rota"], "outra")
        self.assertFalse([x for x in ("987654", "C1", "FULANO") if x in str(r)])


class Segmentada(unittest.TestCase):
    def setUp(self):
        self.d = coletar(Simulado(), MESES)
        self.d |= coletar_marcas(Simulado(), self.d, MESES)

    def calcular(self):
        return Calculo(self.d, rotas_segmentadas=Simulado.rotas_segmentadas)

    def test_supervisoes_da_lista_saem_da_mista(self):
        c = self.calcular()
        self.assertEqual(c.segmentadas, R.SUPERVISOES_SEGMENTADAS)
        self.assertIn("AN.1", c.mistas_base)                # na base de clientes ela é mista; a lista prevalece
        self.assertFalse(set(c.segmentadas) & set(c.mistas))
        s = c.segmentada(["202701"])
        self.assertEqual([g["id"] for g in s["gerencias"]], ["AT"])
        self.assertEqual([x["id"] for x in s["supervisoes"]], R.SUPERVISOES_SEGMENTADAS)

    def test_rota_segmentada_de_supervisao_mista(self):
        c = self.calcular()
        s = c.segmentada(["202701"])
        self.assertEqual({r["id"] for r in s["rotas"]}, set(Simulado.rotas_segmentadas))
        self.assertIn("GU.1", c.mistas)
        # Continuam em "rotas", marcadas: o combate à invasão vale para todas
        rotas = {r["id"]: r["segmentada"] for r in c.niveis(["202701"], {})["rotas"]}
        self.assertEqual((rotas["GU.1-1"], rotas["GU.1-2"], rotas["AN.1-1"], rotas["AN.1-3"]), (True, False, True, False))
        self.assertEqual(c.segmentada(["202702"], rotas=False)["rotas"], [])

    def test_supervisao_e_gc_somam_todas_as_rotas(self):
        s = self.calcular().segmentada(["202702"])
        meta = lambda nivel, i: next(u for u in s[nivel] if u["id"] == i)["pilares"]["fanta"]["meta"]
        self.assertEqual(meta("supervisoes", "AN.1"), 3 * 1500)            # as três, com a que é da Mista
        self.assertEqual(meta("gerencias", "AT"), meta("supervisoes", "AT.1") + meta("supervisoes", "AT.2"))

    def test_lista_da_segmentada(self):
        self.assertEqual((len(R.SUPERVISOES_SEGMENTADAS), len(set(R.ROTAS_SEGMENTADAS))), (6, 19))

    def test_leitura_que_nao_fecha_deixa_so_a_segmentada_sem_dado(self):
        fonte = Simulado()
        with mock.patch.object(fonte, "volume_marca_real", lambda m: []), mock.patch("builtins.print") as aviso:
            self.assertEqual(coletar_marcas(fonte, self.d, MESES), {})
        self.assertIn("volume_real", aviso.call_args[0][0])
        sem = {k: v for k, v in self.d.items() if not k.startswith("marca")}
        self.assertIsNone(Calculo(sem).segmentada(["202701"]))

    def test_coluna_da_marca(self):
        self.assertEqual(escolher_marca(["CD_ROTA", "DS_MARCA_Produto", "MARCA_Chave_Meta_SAP"]), "MARCA_Chave_Meta_SAP")
        self.assertEqual(escolher_marca(["CD_MARCA_Produto", "DS_MARCA_Produto"]), "DS_MARCA_Produto")
        for colunas in (["CD_ROTA"], ["DS_MARCA_Produto", "DS_MARCA_Clien"], ["A_MARCA_Chave_Meta_SAP", "B_MARCA_Chave_Meta_SAP"]):
            with self.assertRaises(ValueError):
                escolher_marca(colunas)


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


class ListaFoco(unittest.TestCase):
    PDVS = {"gc": {"AN": 9, "AP": 3}, "sv": {"AN.1": 5, "AN.2": 4}, "rota": {"AN.1-1": 2}}

    def dados(self):
        return coletar(Simulado(), MESES, clientes={1})

    def test_codigos_vao_e_voltam(self):
        self.assertEqual([codigo_cliente(c) for c in ("0000000912", 912, "BL AN", None)], [912, 912, None, None])
        clientes = {905, 907, 912}
        self.assertEqual(decodificar(codificar(clientes)), clientes)

    def test_lista_ausente_ou_estragada(self):
        nada = Path(__file__).parent / "nao_existe.txt"
        with mock.patch.dict("os.environ", {"LISTA_FOCO": ""}):
            self.assertIsNone(carregar(nada, 3))
        for texto, n in ((codificar({1, 2, 3}), 4), (codificar({1, 2, 3})[:-6], 3), ("@@", 3)):
            with self.subTest(texto), mock.patch.dict("os.environ", {"LISTA_FOCO": texto}), self.assertRaises(ValueError):
                carregar(nada, n)

    def test_sem_lista_fica_pendente(self):
        b = Calculo(coletar(Simulado(), MESES), None, None, self.PDVS).bloco("sv", ["AN.1"], MESES)
        self.assertEqual((b["lista_foco"]["status"], b["lista_foco"]["ativacoes_foco"]), ("pendente", None))

    def test_real_da_supervisao_e_a_liquida_dos_pdvs_dela(self):
        d = self.dados()
        d["instalacoes_lista"] = [{"gc": "AN", "sv": s, "rota": r, "mes": m, "valor": v, "foco": f} for s, r, m, v, f in (
            ("AN.1", "AN.1-1", "202701", 3.0, True), ("AN.1", "AN.1-2", "202702", 2.0, True), ("AN.1", "AN.1-1", "202701", 7.0, False),
            ("AN.2", "AN.2-1", "202701", 4.0, True), ("AN.1", "AN.1-1", "202704", 9.0, True))]
        d["retiradas_lista"] = [{"gc": "AN", "sv": "AN.1", "rota": "AN.1-1", "mes": "202701", "valor": 1.0, "foco": True}]
        c = Calculo(d, None, None, self.PDVS)
        l = c.bloco("sv", ["AN.1"], MESES)["lista_foco"]
        self.assertEqual((l["status"], l["ativacoes_foco"], l["maximo_foco"], l["percentual"]), ("ok", 4.0, 5, None))   # SV sem meta
        self.assertEqual(c.bloco("sv", ["AN.1"], ["202701"])["lista_foco"]["ativacoes_foco"], 2.0)
        self.assertEqual(c.bloco("rota", ["AN.1-1"], MESES)["lista_foco"]["ativacoes_foco"], 2.0)
        self.assertEqual(c.bloco("gc", ["AN"], MESES)["lista_foco"]["ativacoes_foco"], 8.0)

    def test_quebra_por_cliente_fecha_com_o_total(self):
        d = self.dados()
        self.assertTrue(confere(d["instalacoes_lista"], d["instalacoes"]))
        d["instalacoes_lista"][0]["valor"] += 1
        self.assertFalse(confere(d["instalacoes_lista"], d["instalacoes"]))

    def test_quantidades_publicadas_fecham(self):
        c = gerar.ler(gerar.RAIZ / "config" / "lista_foco.json")
        self.assertEqual({sum(c[n].values()) for n in ("gc", "sv", "rota")}, {c["pdvs"]})
        self.assertTrue(all(gerar.so_codigo(r) for r in c["rota"]))

    def test_codigo_de_cliente_nao_sai_da_consulta(self):
        class Fonte(gerar.Datasphere):
            def _linhas(self, *a):
                return [{R.CONTRATO: "9", R.CLIENTE: "0000000912", R.GC: "Gc. An", R.SV: "Sv. An. 1", R.ROTA: "A11", R.MES_INICIO: "202701", R.QTD: 2}]
        self.assertEqual(Fonte().comodato_lista("instalacoes", ["202701"], {912}),
                         [{"gc": "AN", "sv": "AN.1", "rota": "A11", "mes": "202701", "valor": 2.0, "foco": True}])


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


class SimularAno(unittest.TestCase):
    def test_resumo_por_gerencia_e_mes(self):
        def l(gc, valor, mes="202601"):
            return {"gc": gc, "mes": mes, "valor": valor}
        linhas = {"instalacoes": [l("GU", 5), l("PO", 3), l("AT", 9), l("GU", 4, "202602")], "retiradas": [l("PO", 10)],
                  "instalacoes_encerradas": [l("GU", 2)], "instalacoes_sem_exclusao": [l("GU", 6), l("PO", 3), l("GU", 4, "202602")],
                  "retiradas_sem_exclusao": [l("PO", 14)]}
        metas = [l("GU", 1.5), l("PO", 2.5), l("GU", 1.5, "202602")]
        meses = next(g for g in simular_ano.resumir(linhas, metas, ["202601", "202602"]) if g["id"] == "GU_PO")["meses"]
        self.assertEqual(meses["202601"], {"instalacoes": 8, "retiradas": 10, "liquida": -2, "meta_datasphere": 4.0,
                                           "instalacoes_encerradas": 2, "instalacoes_fora": 1, "retiradas_fora": 4})
        self.assertIsNone(meses["202602"]["meta_datasphere"])       # falta a meta de Porangatu

    def test_encerradas_usam_o_mes_de_inicio_e_o_status_de_distrato(self):
        f = filtro_medida(simular_ano.LEITURAS["instalacoes_encerradas"], ["202601"])
        self.assertIn(f"{R.MES_INICIO} eq '202601'", f)
        self.assertIn("Concluído(Distrato)", f)
        self.assertNotIn("Concluído(Contrato)", f)


if __name__ == "__main__":
    unittest.main()
