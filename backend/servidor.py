"""
servidor.py: painel, tela de validação e API, só nesta máquina.

    http://localhost:8027/                  tela de validação
    http://localhost:8027/painel/           painel do incentivo
    http://localhost:8027/v1/index.json     API
    python servidor.py --exemplos           usa os dados fictícios
"""
from __future__ import annotations

import json
import re
import subprocess
import sys
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
PORTA = 8027
# Só páginas abertas na própria máquina podem ler: os dados são internos
ORIGEM_LOCAL = re.compile(r"^http://(localhost|127\.0\.0\.1)(:\d+)?$")
HOST_LOCAL = re.compile(r"^(localhost|127\.0\.0\.1)(:\d+)?$")
TELA = {"/validacao/": "index.html", "/validacao/index.html": "index.html",
        "/validacao/estilo.css": "estilo.css", "/validacao/tela.js": "tela.js"}
TELA = {url: f"validacao/{arq}" for url, arq in TELA.items()}
TELA |= {f"/painel/{arq}": f"painel/{arq}" for arq in ("index.html", "estilo.css", "tela.js", "motor.js", "neve.js", "logo.svg", "fundo.jpg", "coca-bandeirantes.png", "im.png", "regras.json", "envio.html", "envio.js", "envio.css", "envio.json", "invasao.js", "planilha.js", "modelo-pesquisa-invasao.xlsx")}
TELA["/painel/"] = "painel/index.html"
EXEMPLO = re.compile(r"/exemplos/v1/[A-Za-z0-9/]+\.json")     # o painel usa enquanto não há trimestre de 2027
_lendo = threading.Lock()


def rodar_gerador() -> str | None:
    """Roda gerar.py. Devolve None se deu certo ou o motivo da falha."""
    try:
        r = subprocess.run([sys.executable, "-X", "utf8", str(RAIZ / "backend" / "gerar.py")], capture_output=True,
                           text=True, encoding="utf-8", timeout=300)
    except subprocess.TimeoutExpired:
        return "O Datasphere demorou mais de 5 minutos."
    if r.returncode == 0:
        return None
    print(r.stderr, file=sys.stderr)        # o detalhe técnico fica só no terminal
    return "A leitura do Datasphere falhou. Veja o detalhe na janela do servidor."


class Api(SimpleHTTPRequestHandler):
    extensions_map = {".json": "application/json; charset=utf-8", ".html": "text/html; charset=utf-8",
                      ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
                      "": "application/octet-stream"}
    atualizavel = True
    gerador = staticmethod(rodar_gerador)

    def translate_path(self, path):
        caminho = path.split("?")[0]
        if caminho in TELA:
            return str(RAIZ / TELA[caminho])
        if EXEMPLO.fullmatch(caminho):
            return str(RAIZ / caminho.lstrip("/"))
        return super().translate_path(caminho.removeprefix("/api"))

    def do_GET(self):
        self._responder(super().do_GET)

    def do_HEAD(self):
        self._responder(super().do_HEAD)

    def _responder(self, seguir):
        caminho = self.path.split("?")[0]
        if not HOST_LOCAL.match(self.headers.get("Host", "")):
            return self.send_error(403)
        if caminho == "/":
            self.send_response(302)
            self.send_header("Location", "/validacao/")
            self.send_header("Content-Length", "0")
            return self.end_headers()
        if caminho == "/estado":
            return self._json(200, {"atualizavel": self.atualizavel})
        if (caminho not in TELA and not EXEMPLO.fullmatch(caminho)
                and not re.fullmatch(r"(/api)?/v1/[A-Za-z0-9/]+\.json", caminho)):
            return self.send_error(404)
        seguir()

    def do_POST(self):
        # Origem local + cabeçalho próprio: outro site aberto no navegador não consegue disparar a leitura
        if (self.path != "/atualizar" or not HOST_LOCAL.match(self.headers.get("Host", ""))
                or not ORIGEM_LOCAL.match(self.headers.get("Origin", "")) or self.headers.get("X-Missao") != "1"):
            return self._json(403, {"erro": "Pedido recusado."})
        if not self.atualizavel:
            return self._json(409, {"erro": "Os dados de exemplo não são atualizados."})
        if not _lendo.acquire(blocking=False):
            return self._json(409, {"erro": "Já existe uma leitura em andamento."})
        try:
            erro = self.gerador()
        finally:
            _lendo.release()
        self._json(502 if erro else 200, {"erro": erro} if erro else {"ok": True})

    def _json(self, status: int, corpo: dict) -> None:
        dados = json.dumps(corpo, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(dados)))
        self.end_headers()
        self.wfile.write(dados)

    def end_headers(self):
        origem = self.headers.get("Origin", "") if getattr(self, "headers", None) else ""
        if ORIGEM_LOCAL.match(origem):
            self.send_header("Access-Control-Allow-Origin", origem)
        self.send_header("Vary", "Origin")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()


def criar(pasta: Path, porta: int = PORTA, classe=Api) -> ThreadingHTTPServer:
    return ThreadingHTTPServer(("127.0.0.1", porta), partial(classe, directory=str(pasta)))


if __name__ == "__main__":
    exemplos = "--exemplos" in sys.argv
    Api.atualizavel = not exemplos
    print(f"Painel: http://localhost:{PORTA}/painel/\nTela de validação: http://localhost:{PORTA}/\nAPI: http://localhost:{PORTA}/v1/index.json\nCtrl+C encerra.",
          flush=True)
    try:
        criar(RAIZ / ("exemplos" if exemplos else "api")).serve_forever()
    except KeyboardInterrupt:
        pass
