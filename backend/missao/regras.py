"""
regras.py: ÚNICO arquivo com filtros, colunas e parâmetros das medidas.

Origem: planilha "Missão Zero Grau_Pilares.xlsx". Se a story do SAC usar outro filtro, ajuste MEDIDAS e rode
`python validar_sac.py` para conferir.
"""
from __future__ import annotations

# Passe para True somente quando validar_sac.py fechar com a story do SAC.
COMODATO_VALIDADO = False

# Nível rota: mostra o resultado de cada consultor, só com o código da rota. Publicação aprovada em 30/12/2026,
# por enquanto. Com False, nenhum arquivo gerado com dado real leva número por rota.
PUBLICAR_ROTAS = True

COMODATO = "AM_FAT_BND_COMODATO"
VOLUME = "AM_FAT_BND_ANALISE_META"
BASE_CLIENTE = "AM_BND_BASE_CLIENTE"
META_COMODATO = "VW_DIM_BND_META_COMODATO"      # view relacional: metas mensais por gerência

# Colunas do comodato
# CONTRATO entra em toda consulta: o modelo soma diferente conforme o detalhe pedido, e a story do SAC agrega por
# "Registro Comodato". Somar direto por gerência dá outro número.
CONTRATO = "ID_FAT_BND_COMODATO"
CLIENTE = "CD_CLIENTE_Clien"
DIA_VISITA = "DIA_VIS_Clien"
GC = "DS_GERENCIA_COMERCIAL_AT_Clien"
SV = "DS_SUPERVISOR_ATUAL_Clien"
AGRUPADOR = "AGRUPADOR_EQPTO"
CLASSE = "CLASSE_MATERIAL_Produto"
STATUS = "STATUS_COMODATO"
SEGMENTACAO = "DS_SEGMENTACAO_ATUAL_Clien"
ROTA = "CD_ROTA_ATUAL_Clien"
MES_INICIO = "CALMONTH_Data_Incio_Con"
MES_FIM = "CALMONTH_Data_Fim_Contr"
QTD = "QTD_ENTREGUE"
QTD_GIRO_ZERO = "FX_QTD_ENTREGUE_GIRO_ZERO"

# Grafia exata do Datasphere (um dos textos vem cortado na origem)
STATUS_CONTRATO = ["Concluído(Contrato)", "Falta Assinatura", "Concluído Aditivo(Contrato)",
                   "Falta Assinatura Aditivo(Con", "Falta Assinatura(Alt.Cont.)"]
STATUS_DISTRATO = ["Concluído(Distrato)", "Falta Assinatura(Distrato)"]
ROTAS_PERDIDOS = ["ANE", "APE", "DIE", "G1E", "G2E", "G3E", "GUE", "ITE", "MOE", "PAE", "POE", "RIE", "RVE", "URE", "SLE"]

_GELADEIRA_KO = {AGRUPADOR: ["Total Ko"], CLASSE: ["Geladeira"]}
# Não estão escritos na planilha: deduzidos ao conferir com a story CPI - 202612 em 28/12/2026. Não valem para
# perdidos, que ficam justamente em rotas eventuais.
_SEM_EVENTUAL = {SEGMENTACAO: ["Eventual"], DIA_VISITA: ["--"]}

# medida      : coluna somada
# filtros     : coluna -> valores aceitos
# excluir     : coluna -> valores recusados (ex.: {SEGMENTACAO: ["Eventual"]})
# extra       : trecho OData adicional
# mes         : coluna do mês (medida de fluxo); None = foto da situação atual
MEDIDAS: dict[str, dict] = {
    "instalacoes": {"medida": QTD, "mes": MES_INICIO, "excluir": _SEM_EVENTUAL,
                    "filtros": {**_GELADEIRA_KO, STATUS: STATUS_CONTRATO}},
    "retiradas": {"medida": QTD, "mes": MES_FIM, "excluir": _SEM_EVENTUAL,
                  "filtros": {**_GELADEIRA_KO, STATUS: STATUS_DISTRATO}},
    "base_instalada": {"medida": QTD, "mes": None, "excluir": _SEM_EVENTUAL,
                       "filtros": {**_GELADEIRA_KO, STATUS: STATUS_CONTRATO}},
    "venda_zero": {"medida": QTD_GIRO_ZERO, "mes": None, "extra": "VL_DIAS_CONTRATO gt 30", "excluir": _SEM_EVENTUAL,
                   "filtros": {**_GELADEIRA_KO, STATUS: STATUS_CONTRATO}},
    "perdidos": {"medida": QTD, "mes": None,
                 "filtros": {**_GELADEIRA_KO, STATUS: STATUS_CONTRATO, ROTA: ROTAS_PERDIDOS}},
}
FLUXO = [n for n, m in MEDIDAS.items() if m["mes"]]
FOTO = [n for n, m in MEDIDAS.items() if not m["mes"]]

# Volume de refrigerantes: mesmo critério do Incentivo-Q4 (chave da meta)
AGRUPADOR_REFRI = "Refrigerantes"
STATUS_NF_REAL = ["Acertado", "Meta Neg", "Em Aberto"]
FILTRO_PEDIDOS = "(FONTE ne 'WF Online' or SITUACAO_Pedido eq 'Inc. e Exp.')"

# Gerências do incentivo (Gc. Bl e Gc. Me ficam fora, como na story do SAC)
GERENCIAS = {"AN": "Anápolis", "AP": "Aparecida", "AT": "Atacados", "DI": "Dianópolis", "G1": "Goiânia 01",
             "G2": "Goiânia 02", "G3": "Goiânia 03", "GU": "Gurupi", "IT": "Itumbiara", "MO": "Morrinhos",
             "PA": "Palmas", "PO": "Porangatu", "RI": "Rialma", "RV": "Rio Verde", "SL": "São Luís", "UR": "Uruaçu"}
# GCs que disputam a instalação líquida, agrupadas como na apresentação. A At fica fora: segue a regra Segmentada.
AGRUPADAS = {"AN": ["AN"], "AP": ["AP"], "G1": ["G1"], "G2": ["G2"], "G3": ["G3"], "RV": ["RV"],
             "SL": ["SL"], "GU_PO": ["GU", "PO"], "RI_UR": ["RI", "UR"], "IT_MO": ["IT", "MO"], "PA_DI": ["PA", "DI"]}
# Metas de instalação líquida por trimestre, de janeiro a setembro de 2027 (apresentação de 30/12/2026, dados do slide
# "Metas 2027"). Substituem as do Datasphere nesse período. Somam 3.500: 1.167, 1.167 e 1.166. Gu + Po, Ri + Ur, It + Mo
# e Pa + Di só têm meta conjunta.
METAS_INCENTIVO = {"AN": [111, 111, 108], "AP": [126, 126, 127], "G1": [87, 87, 89], "G2": [98, 96, 96],
                   "G3": [60, 60, 60], "RV": [74, 75, 75], "SL": [66, 66, 66], "GU_PO": [108, 108, 108],
                   "RI_UR": [152, 150, 150], "IT_MO": [135, 138, 138], "PA_DI": [150, 150, 149]}
MESES_INCENTIVO = [f"2027{m:02d}" for m in range(1, 10)]


def meta_do_mes(grupo: str, mes: str) -> int:
    """Um terço da meta do trimestre, em número inteiro. Sai do acumulado, para os três meses somarem o trimestre."""
    trimestre, no_trimestre = divmod(MESES_INCENTIVO.index(mes), 3)
    meta = METAS_INCENTIVO[grupo][trimestre]
    return round(meta * (no_trimestre + 1) / 3) - round(meta * no_trimestre / 3)


SEGMENTACAO_MISTA = "Mista"
SEGMENTACAO_SEGMENTADA = "SEGMENTAD"             # começo do texto, em maiúsculas: "Segmentada Mod" e afins
# Pilares da Segmentada: nome no JSON -> valor da dimensão MARCA no SAC
MARCAS_SEGMENTADA = {"fanta": "Fanta", "sprite": "Sprite", "kuat": "Kuat"}
GERENCIA_SEGMENTADA = "AT"                       # a única GC da Segmentada: conta o volume inteiro dela
# Quem é da Segmentada, como no incentivo do Q4 de 2026 (decisão de 31/12/2026). A supervisão soma todas as rotas dela.
# A lista é fixa porque a base de clientes diverge: a AN.1, por exemplo, tem mais clientes da Mista.
SUPERVISOES_SEGMENTADAS = ["AN.1", "AP.1", "AT.1", "AT.2", "G1.3", "G2.3"]
# As três últimas são de supervisões mistas: a rota aparece na Segmentada e a supervisão continua na Mista.
ROTAS_SEGMENTADAS = ["A11", "A12", "511", "512", "513", "514", "515", "411", "421", "131", "132", "133",
                     "231", "232", "233", "234", "G11", "P11", "R11"]
PARQUE_MES = "202612"

# Textos do rodapé da tela de validação. Ao mudar um filtro acima, atualize aqui.
NOTAS = [
    ("Meta de instalação", "De janeiro a setembro de 2027, a da apresentação do incentivo. Nos demais meses, a do Datasphere."),
    ("Gc. At", "Fora da visão GC do incentivo e do total dela: segue a regra Segmentada."),
    ("Equipamentos", "Agrupador Total Ko e classe Geladeira, somados por registro de comodato."),
    ("Parque", "Ponto de partida, congelado em 31/12/2026. Até lá, mostra a base da última leitura como prévia."),
    ("Crescimento líquido", "Instalações menos retiradas do período: quanto o parque cresceu. É o valor comparado à meta."),
    ("Atingimento", "Crescimento líquido ÷ meta."),
    ("Base instalada", "Contratos ativos na data da leitura."),
    ("Venda Zero", "Contratos ativos com giro zero e mais de 30 dias."),
    ("Perdidos", "Contratos ativos nas rotas de perdidos de cada gerência (ANE, APE, DIE...)."),
    ("Fora da conta", "Rotas eventuais e clientes sem Dia de Visita, exceto em Perdidos."),
    ("CPI SAC", "(Base − Venda Zero − Perdidos) ÷ Base."),
    ("CPI Apresentação", "(Base + Meta − Venda Zero − Perdidos) ÷ (Base + Meta + Perdidos). Não aparece no SAC."),
    ("Segmentada", "Volume de Fanta, Sprite e Kuat pela dimensão Marca, nas supervisões e rotas da Segmentada."),
    ("Volume", "Agrupador Refrigerantes, pela rota da meta. Não inclui os pedidos de hoje."),
]
