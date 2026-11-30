"""Serviço de integração com n8n (Webhooks de saída e teste de conectividade)."""

from datetime import datetime, timezone
import logging
import time
from typing import Any, Dict, Optional

import requests

logger = logging.getLogger(__name__)


def _montar_headers_n8n(
    auth_tipo: str = "none",
    auth_header: str = "",
    auth_token: str = "",
) -> Dict[str, str]:
    headers = {
        "Content-Type": "application/json",
        "User-Agent": "MalukiOrganiza/1.0",
    }
    tipo = (auth_tipo or "none").strip().lower()
    token = (auth_token or "").strip()
    if tipo == "bearer" and token:
        headers["Authorization"] = f"Bearer {token}"
    elif tipo == "header" and token:
        header_name = (auth_header or "X-API-Key").strip() or "X-API-Key"
        headers[header_name] = token
    return headers


def disparar_webhook_n8n(
    url: str,
    evento: str,
    dados: Optional[Dict[str, Any]] = None,
    auth_tipo: str = "none",
    auth_header: str = "",
    auth_token: str = "",
    timeout: int = 12,
) -> Dict[str, Any]:
    """Envia um payload JSON para o webhook do n8n."""
    url_limpa = (url or "").strip()
    if not url_limpa:
        return {"ok": False, "erro": "URL do webhook do n8n não informada."}
    if not (url_limpa.startswith("http://") or url_limpa.startswith("https://")):
        return {"ok": False, "erro": "A URL do webhook deve começar com http:// ou https://."}

    payload = {
        "evento": evento,
        "origem": "Maluki Organiza",
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "dados": dados or {},
    }
    headers = _montar_headers_n8n(auth_tipo, auth_header, auth_token)

    inicio = time.monotonic()
    try:
        resp = requests.post(url_limpa, json=payload, headers=headers, timeout=timeout)
        latencia_ms = int((time.monotonic() - inicio) * 1000)
        ok = 200 <= resp.status_code < 300
        preview = (resp.text or "").strip()[:300]
        return {
            "ok": ok,
            "status_code": resp.status_code,
            "latencia_ms": latencia_ms,
            "resposta": preview,
            "mensagem": (
                f"Webhook respondido com sucesso (HTTP {resp.status_code}) em {latencia_ms} ms."
                if ok
                else f"O n8n retornou HTTP {resp.status_code}: {preview or 'sem detalhes'}"
            ),
        }
    except requests.exceptions.Timeout:
        latencia_ms = int((time.monotonic() - inicio) * 1000)
        return {
            "ok": False,
            "latencia_ms": latencia_ms,
            "erro": f"Tempo esgotado ({timeout}s) ao conectar no webhook do n8n.",
        }
    except requests.exceptions.ConnectionError as err:
        return {
            "ok": False,
            "erro": f"Não foi possível conectar ao servidor n8n: {err}",
        }
    except Exception as err:
        logger.exception("Erro inesperado ao chamar webhook n8n")
        return {
            "ok": False,
            "erro": f"Erro ao enviar webhook: {err}",
        }


def testar_webhook_n8n(
    url: str,
    auth_tipo: str = "none",
    auth_header: str = "",
    auth_token: str = "",
) -> Dict[str, Any]:
    """Dispara um evento de teste para validar a integração com n8n."""
    return disparar_webhook_n8n(
        url=url,
        evento="teste_conexao",
        dados={
            "mensagem": "Teste de integração enviado pelo Maluki Organiza.",
            "teste": True,
        },
        auth_tipo=auth_tipo,
        auth_header=auth_header,
        auth_token=auth_token,
        timeout=12,
    )

