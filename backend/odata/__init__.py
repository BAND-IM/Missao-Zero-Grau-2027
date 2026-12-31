"""Acesso à API OData do SAP Datasphere (cliente copiado do projeto Incentivo-Q4)."""
from .autenticacao import ErroAutenticacao
from .cliente import ErroOData, get_xml, iterar_paginas
from .config import ErroConfiguracao, carregar_config

__all__ = ["ErroAutenticacao", "ErroConfiguracao", "ErroOData", "carregar_config", "get_xml", "iterar_paginas"]
