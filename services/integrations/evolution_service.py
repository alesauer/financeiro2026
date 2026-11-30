"""Serviço de integração com WhatsApp via Evolution API (v2 / compatível v1)."""

import logging
import re
import time
from typing import Any, Dict, Optional
from urllib.parse import quote

import requests

logger = logging.getLogger(__name__)


def _normalizar_base_url(base_url: str) -> str:
    return (base_url or "").strip().rstrip("/")


def _normalizar_numero_whatsapp(numero: str) -> str:
    """Remove caracteres não numéricos e garante formato DDI+DDD+Numero."""
    return re.sub(r"\D+", "", numero or "")


def _headers_evolution(api_key: str) -> Dict[str, str]:
    return {
        "Content-Type": "application/json",
        "apikey": (api_key or "").strip(),
    }


def _validar_credenciais(base_url: str, api_key: str, instance_name: str) -> Optional[str]:
    url = _normalizar_base_url(base_url)
    if not url or not (url.startswith("http://") or url.startswith("https://")):
        return "Informe a URL base do servidor Evolution API começando com http:// ou https://."
    if not (api_key or "").strip():
        return "Informe a API Key da Evolution API."
    if not (instance_name or "").strip():
        return "Informe o nome da instância (ex: maluki-financeiro)."
    return None


def _extrair_qrcode(data: Dict[str, Any]) -> Optional[str]:
    """Extrai imagem base64 de QR Code nos formatos retornados pela Evolution API v1/v2."""
    if not isinstance(data, dict):
        return None
    candidatos = [
        data.get("base64"),
        (data.get("qrcode") or {}).get("base64") if isinstance(data.get("qrcode"), dict) else None,
        (data.get("data") or {}).get("base64") if isinstance(data.get("data"), dict) else None,
    ]
    for c in candidatos:
        if isinstance(c, str) and c.strip():
            s = c.strip()
            if not s.startswith("data:image"):
                s = f"data:image/png;base64,{s}"
            return s
    return None


def verificar_status_evolution(
    base_url: str,
    api_key: str,
    instance_name: str,
    timeout: int = 10,
) -> Dict[str, Any]:
    """Consulta o estado da conexão da instância na Evolution API."""
    erro = _validar_credenciais(base_url, api_key, instance_name)
    if erro:
        return {"ok": False, "state": "disconnected", "conectado": False, "erro": erro}

    url_base = _normalizar_base_url(base_url)
    inst = quote(instance_name.strip(), safe="")
    endpoint = f"{url_base}/instance/connectionState/{inst}"

    inicio = time.monotonic()
    try:
        resp = requests.get(endpoint, headers=_headers_evolution(api_key), timeout=timeout)
        latencia_ms = int((time.monotonic() - inicio) * 1000)

        if resp.status_code == 404:
            return {
                "ok": True,
                "state": "not_found",
                "conectado": False,
                "instancia_existe": False,
                "latencia_ms": latencia_ms,
                "mensagem": f"Instância '{instance_name}' ainda não foi criada no servidor Evolution. Clique em 'Conectar / Gerar QR Code' para criá-la automaticamente.",
            }
        if resp.status_code in (401, 403):
            return {
                "ok": False,
                "state": "unauthorized",
                "conectado": False,
                "latencia_ms": latencia_ms,
                "erro": "API Key inválida ou sem permissão no servidor Evolution.",
            }

        data = resp.json() if resp.content else {}
        if not (200 <= resp.status_code < 300):
            return {
                "ok": False,
                "state": "error",
                "conectado": False,
                "latencia_ms": latencia_ms,
                "erro": f"Evolution API retornou HTTP {resp.status_code}: {str(data)[:250]}",
            }

        inst_data = data.get("instance") if isinstance(data.get("instance"), dict) else data
        state = str(inst_data.get("state") or data.get("state") or "close").lower()
        conectado = state in ("open", "connected")

        return {
            "ok": True,
            "state": state,
            "conectado": conectado,
            "instancia_existe": True,
            "latencia_ms": latencia_ms,
            "mensagem": (
                "WhatsApp conectado e pronto para envio!"
                if conectado
                else f"Instância encontrada com status '{state}'. Escaneie o QR Code para conectar."
            ),
        }
    except requests.exceptions.Timeout:
        return {"ok": False, "state": "error", "conectado": False, "erro": "Tempo esgotado ao consultar Evolution API."}
    except requests.exceptions.ConnectionError as err:
        return {"ok": False, "state": "error", "conectado": False, "erro": f"Falha de conexão com a Evolution API: {err}"}
    except Exception as err:
        logger.exception("Erro ao verificar status Evolution API")
        return {"ok": False, "state": "error", "conectado": False, "erro": str(err)}


def conectar_ou_criar_instancia_evolution(
    base_url: str,
    api_key: str,
    instance_name: str,
    timeout: int = 15,
) -> Dict[str, Any]:
    """Cria a instância automaticamente se ainda não existir e retorna o QR Code para conexão."""
    erro = _validar_credenciais(base_url, api_key, instance_name)
    if erro:
        return {"ok": False, "erro": erro}

    url_base = _normalizar_base_url(base_url)
    inst_raw = instance_name.strip()
    inst = quote(inst_raw, safe="")
    headers = _headers_evolution(api_key)

    # 1. Verifica status atual
    status_atual = verificar_status_evolution(url_base, api_key, inst_raw, timeout=timeout)
    if status_atual.get("conectado"):
        return {
            "ok": True,
            "conectado": True,
            "state": "open",
            "qrcode_base64": None,
            "mensagem": "Instância já está conectada ao WhatsApp!",
        }

    if not status_atual.get("ok") and status_atual.get("state") in ("unauthorized", "error"):
        return status_atual

    # 2. Se a instância não existe, cria automaticamente com qrcode=True
    qrcode_base64 = None
    pairing_code = None
    if status_atual.get("state") == "not_found":
        try:
            create_payload = {
                "instanceName": inst_raw,
                "qrcode": True,
                "integration": "WHATSAPP-BAILEYS",
            }
            resp_create = requests.post(
                f"{url_base}/instance/create",
                json=create_payload,
                headers=headers,
                timeout=timeout,
            )
            data_create = resp_create.json() if resp_create.content else {}
            if not (200 <= resp_create.status_code < 300):
                return {
                    "ok": False,
                    "erro": f"Erro ao criar instância na Evolution API (HTTP {resp_create.status_code}): {str(data_create)[:250]}",
                }
            qrcode_base64 = _extrair_qrcode(data_create)
            pairing_code = (
                data_create.get("pairingCode")
                or (data_create.get("qrcode") or {}).get("pairingCode")
                if isinstance(data_create, dict)
                else None
            )
            if qrcode_base64:
                return {
                    "ok": True,
                    "conectado": False,
                    "state": "connecting",
                    "instancia_criada": True,
                    "qrcode_base64": qrcode_base64,
                    "pairing_code": pairing_code,
                    "mensagem": "Instância criada! Escaneie o QR Code no WhatsApp → Dispositivos Conectados.",
                }
        except Exception as err:
            return {"ok": False, "erro": f"Erro ao criar instância na Evolution API: {err}"}

    # 3. Solicita o QR Code via /instance/connect/{instance}
    try:
        resp_conn = requests.get(
            f"{url_base}/instance/connect/{inst}",
            headers=headers,
            timeout=timeout,
        )
        data_conn = resp_conn.json() if resp_conn.content else {}
        if not (200 <= resp_conn.status_code < 300):
            return {
                "ok": False,
                "erro": f"Evolution API retornou HTTP {resp_conn.status_code} ao gerar QR Code: {str(data_conn)[:250]}",
            }

        qrcode_base64 = _extrair_qrcode(data_conn)
        pairing_code = data_conn.get("pairingCode") if isinstance(data_conn, dict) else None
        inst_state = str((data_conn.get("instance") or {}).get("state") or data_conn.get("state") or "").lower()

        if inst_state in ("open", "connected"):
            return {
                "ok": True,
                "conectado": True,
                "state": "open",
                "qrcode_base64": None,
                "mensagem": "WhatsApp conectado com sucesso!",
            }

        if not qrcode_base64 and not pairing_code:
            return {
                "ok": False,
                "erro": "A Evolution API respondeu, mas não retornou um QR Code. Verifique os logs do servidor Evolution.",
            }

        return {
            "ok": True,
            "conectado": False,
            "state": "connecting",
            "qrcode_base64": qrcode_base64,
            "pairing_code": pairing_code,
            "mensagem": "QR Code gerado! Abra o WhatsApp no celular → Aparelhos conectados → Conectar aparelho.",
        }
    except Exception as err:
        logger.exception("Erro ao obter QR Code da Evolution API")
        return {"ok": False, "erro": f"Erro ao obter QR Code: {err}"}


def enviar_mensagem_evolution(
    base_url: str,
    api_key: str,
    instance_name: str,
    numero: str,
    texto: str,
    timeout: int = 15,
) -> Dict[str, Any]:
    """Envia uma mensagem de texto via Evolution API."""
    erro = _validar_credenciais(base_url, api_key, instance_name)
    if erro:
        return {"ok": False, "erro": erro}

    numero_limpo = _normalizar_numero_whatsapp(numero)
    if len(numero_limpo) < 10:
        return {
            "ok": False,
            "erro": "Informe um número de WhatsApp válido com DDI e DDD (ex: 5531999999999).",
        }

    url_base = _normalizar_base_url(base_url)
    inst = quote(instance_name.strip(), safe="")
    endpoint = f"{url_base}/message/sendText/{inst}"

    payload = {
        "number": numero_limpo,
        "text": texto,
    }

    inicio = time.monotonic()
    try:
        resp = requests.post(endpoint, json=payload, headers=_headers_evolution(api_key), timeout=timeout)
        latencia_ms = int((time.monotonic() - inicio) * 1000)
        data = resp.json() if resp.content else {}

        if 200 <= resp.status_code < 300:
            return {
                "ok": True,
                "status_code": resp.status_code,
                "latencia_ms": latencia_ms,
                "mensagem": f"Mensagem enviada para {numero_limpo} em {latencia_ms} ms!",
                "dados": data,
            }

        return {
            "ok": False,
            "status_code": resp.status_code,
            "latencia_ms": latencia_ms,
            "erro": f"Falha ao enviar mensagem (HTTP {resp.status_code}): {str(data)[:250]}",
        }
    except requests.exceptions.Timeout:
        return {"ok": False, "erro": "Tempo esgotado ao enviar mensagem via Evolution API."}
    except Exception as err:
        logger.exception("Erro ao enviar mensagem Evolution API")
        return {"ok": False, "erro": f"Erro ao enviar mensagem: {err}"}


def desconectar_instancia_evolution(
    base_url: str,
    api_key: str,
    instance_name: str,
    timeout: int = 12,
) -> Dict[str, Any]:
    """Desconecta (logout) a instância na Evolution API."""
    erro = _validar_credenciais(base_url, api_key, instance_name)
    if erro:
        return {"ok": False, "erro": erro}

    url_base = _normalizar_base_url(base_url)
    inst = quote(instance_name.strip(), safe="")
    endpoint = f"{url_base}/instance/logout/{inst}"

    try:
        resp = requests.delete(endpoint, headers=_headers_evolution(api_key), timeout=timeout)
        if 200 <= resp.status_code < 300 or resp.status_code == 404:
            return {"ok": True, "mensagem": "Sessão do WhatsApp desconectada com sucesso."}
        return {"ok": False, "erro": f"Evolution API retornou HTTP {resp.status_code} ao desconectar."}
    except Exception as err:
        return {"ok": False, "erro": f"Erro ao desconectar instância: {err}"}


def configurar_webhook_evolution(
    base_url: str,
    api_key: str,
    instance_name: str,
    webhook_url: str,
    timeout: int = 12,
) -> Dict[str, Any]:
    """Configura o webhook MESSAGES_UPSERT na Evolution API v2 (com fallback v1)."""
    erro = _validar_credenciais(base_url, api_key, instance_name)
    if erro:
        return {"ok": False, "erro": erro}

    wh_url = (webhook_url or "").strip()
    if not wh_url or not (wh_url.startswith("http://") or wh_url.startswith("https://")):
        return {"ok": False, "erro": "Informe uma URL pública válida para o webhook (http:// ou https://)."}

    url_base = _normalizar_base_url(base_url)
    inst = quote(instance_name.strip(), safe="")
    headers = _headers_evolution(api_key)

    # Formato Evolution API v2
    payload_v2 = {
        "webhook": {
            "enabled": True,
            "url": wh_url,
            "webhookByEvents": False,
            "webhookBase64": False,
            "events": ["MESSAGES_UPSERT"],
        }
    }
    try:
        resp = requests.post(
            f"{url_base}/webhook/set/{inst}",
            json=payload_v2,
            headers=headers,
            timeout=timeout,
        )
        if 200 <= resp.status_code < 300:
            return {
                "ok": True,
                "status_code": resp.status_code,
                "webhook_url": wh_url,
                "mensagem": "Webhook configurado com sucesso na Evolution API! O bot já está pronto para receber mensagens.",
            }

        # Fallback formato Evolution API v1
        payload_v1 = {
            "enabled": True,
            "url": wh_url,
            "webhook_by_events": False,
            "events": ["MESSAGES_UPSERT"],
        }
        resp_v1 = requests.post(
            f"{url_base}/webhook/set/{inst}",
            json=payload_v1,
            headers=headers,
            timeout=timeout,
        )
        if 200 <= resp_v1.status_code < 300:
            return {
                "ok": True,
                "status_code": resp_v1.status_code,
                "webhook_url": wh_url,
                "mensagem": "Webhook configurado com sucesso na Evolution API!",
            }

        data = resp.text[:250] if resp.text else ""
        return {
            "ok": False,
            "status_code": resp.status_code,
            "erro": f"Evolution API retornou HTTP {resp.status_code}: {data}",
        }
    except Exception as err:
        logger.exception("Erro ao configurar webhook Evolution API")
        return {"ok": False, "erro": f"Erro ao configurar webhook: {err}"}


def enviar_presenca_digitando_evolution(
    base_url: str,
    api_key: str,
    instance_name: str,
    numero: str,
) -> None:
    """Envia status 'digitando...' (composing) no WhatsApp de forma best-effort."""
    try:
        numero_limpo = _normalizar_numero_whatsapp(numero)
        if not numero_limpo:
            return
        url_base = _normalizar_base_url(base_url)
        inst = quote(instance_name.strip(), safe="")
        requests.post(
            f"{url_base}/chat/sendPresence/{inst}",
            json={"number": numero_limpo, "presence": "composing", "delay": 1200},
            headers=_headers_evolution(api_key),
            timeout=4,
        )
    except Exception:
        pass

