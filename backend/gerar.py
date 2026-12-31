"""
gerar.py: gera a API (arquivos JSON) da Missão Zero Grau.

    python gerar.py                      mês atual e o trimestre dele
    python gerar.py --mes 202612         outro mês (base, Venda Zero e perdidos só existem se foram salvos na época)
    python gerar.py --congelar-parque    salva a foto do parque: rodar em 31/12/2026
    python gerar.py --simulado           números fictícios em exemplos/, sem credenciais
"""
from __future__ import annotations

import argparse
import gzip
import json
import os
import re
import sys
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path

from missao import lista, regras as R
from missao.consultas import Datasphere, codigo_gc, codigo_rota, codigo_sv, coletar, coletar_marcas
from missao.indicadores import Calculo, id_trimestre, meses_do_trimestre, resumir_foto
from missao.simulado import Simulado
from odata import ErroAutenticacao, ErroConfiguracao, ErroOData

RAIZ = Path(__file__).resolve().parent.parent
BRASILIA = timezone(timedelta(hours=-3))


def ler(arquivo: Path):
    return json.loads(arquivo.read_text(encoding="utf-8")) if arquivo.exists() else None


def gravar(arquivo: Path, conteudo) -> None:
    """Grava em temporário e troca, para o front nunca ler um arquivo pela metade."""
    arquivo.parent.mkdir(parents=True, exist_ok=True)
    tmp = arquivo.with_suffix(".tmp")
    tmp.write_text(json.dumps(conteudo, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, arquivo)


def so_codigo(rota: str) -> bool:
    """Código de rota (T35, 233, APE): curto, sem espaço e com número, ou até 3 letras. O resto pode ser nome de pessoa."""
    return bool(re.fullmatch(r"(?=.*\d)[A-Z0-9.\-]{1,8}|[A-Z]{1,3}", rota))


def publicavel(foto: dict) -> dict:
    """Foto que pode ir para o repositório público: sem o nível rota, ou só com códigos de rota."""
    return {medida: {k: {r: v for r, v in n.items() if so_codigo(r)} if k == "rota" else n
                     for k, n in niveis.items() if k != "rota" or R.PUBLICAR_ROTAS} for medida, niveis in foto.items()}


def resumir_parque(linhas: list[dict]) -> list[dict]:
    """
    Quantidade de equipamentos por equipe e por cada campo que a regra do parque filtra. Permite refazer o parque se o
    filtro mudar, sem contrato, sem cliente e sem nome: serve para o repositório público.
    """
    soma: dict = defaultdict(float)
    for l in linhas:
        rota = codigo_rota(l[R.ROTA])
        soma[(codigo_gc(l[R.GC]), codigo_sv(l[R.SV]), rota if R.PUBLICAR_ROTAS and so_codigo(rota) else "outra",
              l[R.AGRUPADOR], l[R.CLASSE], l[R.STATUS], l[R.SEGMENTACAO], l[R.DIA_VISITA] not in (None, "", "--"))] += float(l[R.QTD] or 0)
    campos = ("gc", "sv", "rota", "agrupador", "classe", "status", "segmentacao", "tem_dia_visita")
    return [dict(zip(campos, chave), quantidade=v) for chave, v in sorted(soma.items(), key=lambda x: str(x[0])) if v]


def total_do_resumo(resumo: list[dict]) -> float:
    """O parque refeito a partir do resumo, com o mesmo filtro da base instalada."""
    regra = R.MEDIDAS["base_instalada"]
    return sum(l["quantidade"] for l in resumo
               if l["agrupador"] in regra["filtros"][R.AGRUPADOR] and l["classe"] in regra["filtros"][R.CLASSE]
               and l["status"] in regra["filtros"][R.STATUS] and l["segmentacao"] not in regra["excluir"][R.SEGMENTACAO]
               and l["tem_dia_visita"])


def congelar_parque(fonte, pasta: Path, agora: datetime, forcar: bool, detalhar: bool) -> None:
    destino = pasta / "parque.json"
    if agora.strftime("%Y%m") > R.PARQUE_MES and not forcar:
        sys.exit("O parque de 31/12/2026 não pode mais ser fotografado: o Datasphere já mostra outra data.\n"
                 "Use --forcar só se aceitar a posição de hoje como ponto de partida.")
    linhas = fonte.comodato("base_instalada", [])
    foto = resumir_foto({"base_instalada": linhas, "venda_zero": [], "perdidos": []})
    foto = (foto if isinstance(fonte, Simulado) else publicavel(foto))["base_instalada"]
    if not foto["gc"]:
        sys.exit("O Datasphere não devolveu o parque. Nada foi gravado.")
    if detalhar and isinstance(fonte, Datasphere):
        regra = R.MEDIDAS["base_instalada"]
        detalhe = fonte.parque_detalhe()
        conferido = sum(float(l[R.QTD] or 0) for l in detalhe
                        if all(l[c] in v for c, v in regra["filtros"].items())
                        and not any(l[c] in v for c, v in regra["excluir"].items()))
        if conferido != sum(l["valor"] for l in linhas):
            sys.exit(f"O detalhe ({conferido:.0f}) não fecha com o total do parque. Nada foi gravado; rode de novo.")
        arquivo = pasta / "parque_detalhe.json.gz"
        arquivo.parent.mkdir(parents=True, exist_ok=True)
        tmp = arquivo.with_suffix(".tmp")
        with gzip.open(tmp, "wt", encoding="utf-8") as f:
            json.dump({"capturado_em": agora.isoformat(timespec="seconds"), "linhas": detalhe}, f, ensure_ascii=False)
        os.replace(tmp, arquivo)
        print(f"Detalhe salvo: {len(detalhe)} contratos.")
    gravar(destino, {"capturado_em": agora.isoformat(timespec="seconds"), **foto})
    if isinstance(fonte, Datasphere):           # a foto acima já está salva: um problema aqui não a derruba
        try:
            resumo = resumir_parque(fonte.parque_detalhe())
            refeito, total = total_do_resumo(resumo), sum(l["valor"] for l in linhas)
            gravar(pasta / "parque_resumo.json", {"capturado_em": agora.isoformat(timespec="seconds"), "total_refeito": refeito,
                                                  "total_foto": total, "linhas": resumo})
            print(f"Resumo do parque salvo: {len(resumo)} linhas, {refeito:.0f} geladeiras refeitas contra {total:.0f} na foto."
                  + (" Atenção: a diferença é maior que a esperada." if abs(refeito - total) > 5 else ""))
        except (ErroOData, ValueError, KeyError) as erro:
            print(f"Atenção: o resumo do parque não foi gravado. {erro}")
    print(f"Parque salvo em {destino}: {sum(foto['gc'].get(g, 0) for g in R.GERENCIAS):.0f} geladeiras.")


def pendencias(parque_ok: bool, gm_sm, metas_ok: bool, foto, lista_ok: bool, segmentada_ok: bool) -> list[dict]:
    itens = [
        (not R.COMODATO_VALIDADO, "comodato_nao_validado", "Medidas de comodato ainda em conferência com a story do SAC."),
        (not segmentada_ok, "segmentada", "Segmentada sem dados: a leitura de volume por marca falhou ou não fechou com o total."),
        (not lista_ok, "lista_foco", "Lista Foco sem dados: falta o secret LISTA_FOCO ou a leitura por cliente não fechou com o total."),
        (True, "metas_supervisao", "Metas de instalação da Supervisão Mista ainda não existem no Datasphere."),
        (not gm_sm, "gm_sm", "Falta informar as gerências de cada GM/SM em config/gm_sm.json."),
        (not parque_ok, "parque", "Falta a foto do parque de 31/12/2026 (gerar.py --congelar-parque)."),
        (True, "metas_pares", "Em 2027, Gu + Po, Ri + Ur, It + Mo e Pa + Di têm só meta conjunta, sem divisão por gerência."),
        (not metas_ok, "metas_trimestre", "Metas de instalação incompletas no trimestre."),
        (not R.PUBLICAR_ROTAS, "rotas", "Dados por rota não publicados: falta a decisão (PUBLICAR_ROTAS em regras.py)."),
        (True, "metas_rota", "Metas de instalação por rota ainda não existem."),
        (not foto, "foto_mes", "Base, Venda Zero e perdidos deste mês não foram salvos na época."),
    ]
    return [{"id": i, "descricao": d} for falta, i, d in itens if falta]


def main() -> None:
    ap = argparse.ArgumentParser(description="Gera a API da Missão Zero Grau")
    ap.add_argument("--mes", help="AAAAMM (padrão: mês atual)")
    ap.add_argument("--congelar-parque", action="store_true")
    ap.add_argument("--forcar", action="store_true")
    ap.add_argument("--sem-detalhe", action="store_true", help="não grava o detalhe por contrato (GitHub Actions)")
    ap.add_argument("--simulado", action="store_true")
    a = ap.parse_args()

    agora = datetime.now(BRASILIA)
    atual = agora.strftime("%Y%m")
    mes = a.mes or ("202702" if a.simulado else atual)
    if not re.fullmatch(r"20\d{2}(0[1-9]|1[0-2])", mes):
        ap.error("--mes deve estar no formato AAAAMM, por exemplo 202701")
    fonte = Simulado() if a.simulado else Datasphere()
    dados_dir = RAIZ / ("exemplos/dados" if a.simulado else "dados")
    api = RAIZ / ("exemplos" if a.simulado else "api") / "v1"

    if a.congelar_parque:
        return congelar_parque(fonte, dados_dir, agora, a.forcar, not a.sem_detalhe)

    eh_atual = a.simulado or mes == atual
    if not eh_atual and mes > atual:
        ap.error("--mes não pode ser futuro")
    trimestre = meses_do_trimestre(mes)
    pdvs = Simulado.pdvs if a.simulado else ler(RAIZ / "config" / "lista_foco.json")
    try:
        clientes = {1} if a.simulado else lista.carregar(RAIZ / "dados" / "lista_foco.txt", pdvs and pdvs["pdvs"])
    except ValueError as erro:
        sys.exit(f"Nada foi gravado. {erro}")
    dados = coletar(fonte, trimestre, com_foto=eh_atual, clientes=clientes)
    lista_ok = bool(clientes) and all(lista.confere(dados[f"{n}_lista"], dados[n]) for n in R.FLUXO)
    if clientes and not lista_ok:               # sem a quebra certa, melhor sem dado do que número errado
        print("Atenção: a leitura da Lista Foco por cliente não fechou com o total. O pilar ficou sem dados.")
        dados = {k: v for k, v in dados.items() if not k.endswith("_lista")}

    dados |= coletar_marcas(fonte, dados, trimestre)

    arq_foto = dados_dir / "fotos" / f"{mes}.json"
    if eh_atual:
        foto = resumir_foto(dados)
        if not foto["base_instalada"]["gc"]:
            sys.exit("O Datasphere não devolveu a base instalada. Nada foi gravado.")
        if not a.simulado:
            gravar(arq_foto, {"capturado_em": agora.isoformat(timespec="seconds"), **publicavel(foto)})
    else:
        foto = ler(arq_foto)
    parque = {k: foto["base_instalada"][k] for k in ("gc", "sv", "rota")} if a.simulado else ler(dados_dir / "parque.json")
    parque_ok = a.simulado or bool(parque and parque["capturado_em"] >= "2026-12-31")
    if mes <= R.PARQUE_MES:
        parque = None                       # o ponto de partida só vale para 2027
    gm_sm = {"Exemplo GM": ["AN", "AP"], "Exemplo SM": ["G1", "G2", "G3"]} if a.simulado else (
        ler(RAIZ / "config" / "gm_sm.json") or {})
    if invalidas := {g for gs in gm_sm.values() for g in gs} - set(R.GERENCIAS):
        sys.exit(f"config/gm_sm.json tem gerências desconhecidas: {', '.join(sorted(invalidas))}")

    da_segmentada = Simulado.rotas_segmentadas if a.simulado else R.ROTAS_SEGMENTADAS
    calc = Calculo(dados, foto, parque, pdvs, da_segmentada)
    # Um contrato pode ser lançado depois da virada do mês: refaz os meses anteriores do trimestre do incentivo,
    # com a foto (base, Venda Zero e perdidos) guardada na época. Assim a soma dos meses fecha com o trimestre.
    fotos = {m: foto if a.simulado else ler(dados_dir / "fotos" / f"{m}.json")
             for m in trimestre if m < mes and m in R.MESES_INCENTIVO}
    cab = {"atualizado_em": agora.isoformat(timespec="seconds"), "simulado": a.simulado,
           "comodato_validado": R.COMODATO_VALIDADO}
    rotas = R.PUBLICAR_ROTAS or a.simulado
    def niveis(calculo, meses):
        saida = calculo.niveis(meses, gm_sm, rotas)
        return {**saida, "rotas": [r for r in saida["rotas"] if so_codigo(r["id"])]}

    tri = niveis(calc, trimestre)
    for m, f in {**fotos, mes: foto}.items():
        c = Calculo(dados, f, parque, pdvs, da_segmentada)
        seg = c.segmentada([m], rotas)
        if seg:
            seg["rotas"] = [r for r in seg["rotas"] if so_codigo(r["id"])]
        gravar(api / "meses" / f"{m}.json", {**cab, "mes": m, **niveis(c, [m]), **({"segmentada": seg} if seg else {})})
    gravar(api / "trimestres" / f"{id_trimestre(mes)}.json",
           {**cab, "trimestre": id_trimestre(mes), "meses": trimestre, "ate_mes": mes, **tri})
    gravar(api / "index.json", {
        **cab, "mes_referencia": mes, "trimestre_referencia": id_trimestre(mes),
        "meses": sorted(p.stem for p in (api / "meses").glob("*.json")),
        "trimestres": sorted(p.stem for p in (api / "trimestres").glob("*.json")),
        "gerencias": [{"id": g, "nome": n} for g, n in R.GERENCIAS.items()],
        "notas": [{"titulo": t, "texto": x} for t, x in R.NOTAS],
        "pendencias": pendencias(parque_ok, gm_sm, tri["incentivo"]["instalacao"]["meta"] is not None, foto, lista_ok, "marca_meta" in dados)})
    if fora := sum(not so_codigo(r) for r in calc.rota_sv):
        print(f"Atenção: {fora} rotas ficaram fora da API porque o código não parece um código de rota.")
    if faltam := (set(R.SUPERVISOES_SEGMENTADAS) - set(calc.segmentadas)) | (calc.rotas_segmentadas - set(calc.rota_sv)):
        print(f"Atenção: da lista da Segmentada, não estão no cadastro: {', '.join(sorted(faltam))}.")
    if outras := set(calc.segmentadas_base) - set(calc.segmentadas):
        print(f"Atenção: supervisões com mais clientes da Segmentada, fora da lista: {', '.join(sorted(outras))}.")
    print(f"API gerada em {api} (mês {mes}, trimestre {id_trimestre(mes)}).")


if __name__ == "__main__":
    try:
        main()
    except (ErroAutenticacao, ErroConfiguracao, ErroOData) as erro:
        sys.exit(f"Falha ao ler o Datasphere. Nada foi gravado.\n{erro}")
