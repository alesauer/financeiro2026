"""Bot Financeiro Conversacional no WhatsApp (Fase 1 — Consultas + Faturas + Investimentos).

Recebe eventos MESSAGES_UPSERT da Evolution API, valida whitelist de números
autorizados, roteia a pergunta para o Assistente com IA (DeepSeek / OpenAI) e
responde diretamente no WhatsApp.
"""

import json
import logging
import re
import secrets
from typing import Any, Dict, List, Optional

from app import db
from app.models import Configuracao, IAConversa, Usuario
from services.ai.assistant import processar_pergunta_assistente
from .evolution_service import (
    enviar_mensagem_evolution,
    enviar_presenca_digitando_evolution,
)

logger = logging.getLogger(__name__)

KEY_WHATSAPP_BOT = "whatsapp_bot_config"
KEY_INTEGRACOES_CONFIG = "integracoes_config"


def _normalizar_telefone(valor: str) -> str:
    return re.sub(r"\D+", "", valor or "")


def _formatar_markdown_whatsapp(texto: str) -> str:
    """Converte Markdown padrão (**negrito**, ### títulos) para formatação nativa do WhatsApp."""
    if not texto:
        return ""
    s = texto.replace("\r\n", "\n")
    # **texto** -> *texto*
    s = re.sub(r"\*\*(.+?)\*\*", r"*\1*", s)
    # ### Título -> *Título*
    s = re.sub(r"^#{1,6}\s+(.+)$", r"*\1*", s, flags=re.MULTILINE)
    # Limita tamanho excessivo para leitura confortável no celular
    if len(s) > 3500:
        s = s[:3450] + "\n\n_(Resposta truncada — consulte o painel web para ver tudo.)_"
    return s.strip()


def get_bot_config() -> Dict[str, Any]:
    cfg = Configuracao.query.filter_by(chave=KEY_WHATSAPP_BOT).first()
    try:
        saved = json.loads(cfg.valor) if (cfg and cfg.valor) else {}
    except Exception:
        saved = {}

    secret = str(saved.get("webhook_secret") or "").strip()
    if not secret:
        secret = secrets.token_urlsafe(24)
        saved["webhook_secret"] = secret
        if cfg is None:
            cfg = Configuracao(chave=KEY_WHATSAPP_BOT, valor=json.dumps(saved))
            db.session.add(cfg)
        else:
            cfg.valor = json.dumps(saved)
        db.session.commit()

    nums_raw = saved.get("numeros_autorizados") or []
    if isinstance(nums_raw, str):
        nums_list = [_normalizar_telefone(x) for x in re.split(r"[,;\n]+", nums_raw) if _normalizar_telefone(x)]
    else:
        nums_list = [_normalizar_telefone(str(x)) for x in nums_raw if _normalizar_telefone(str(x))]

    return {
        "ativo": bool(saved.get("ativo", False)),
        "webhook_secret": secret,
        "public_base_url": str(saved.get("public_base_url") or "").strip().rstrip("/"),
        "numeros_autorizados": nums_list,
        "modo_proprio_numero": bool(saved.get("modo_proprio_numero", False)),
        "prefixo": str(saved.get("prefixo") or "").strip(),
    }


def salvar_bot_config(payload: Dict[str, Any]) -> Dict[str, Any]:
    atual = get_bot_config()

    if "ativo" in payload:
        atual["ativo"] = bool(payload["ativo"])
    if "public_base_url" in payload:
        atual["public_base_url"] = str(payload.get("public_base_url") or "").strip().rstrip("/")
    if "modo_proprio_numero" in payload:
        atual["modo_proprio_numero"] = bool(payload["modo_proprio_numero"])
    if "prefixo" in payload:
        atual["prefixo"] = str(payload.get("prefixo") or "").strip()
    if "numeros_autorizados" in payload:
        raw = payload["numeros_autorizados"]
        if isinstance(raw, str):
            atual["numeros_autorizados"] = [
                _normalizar_telefone(x) for x in re.split(r"[,;\n]+", raw) if _normalizar_telefone(x)
            ]
        elif isinstance(raw, list):
            atual["numeros_autorizados"] = [
                _normalizar_telefone(str(x)) for x in raw if _normalizar_telefone(str(x))
            ]
    if payload.get("regenerar_secret"):
        atual["webhook_secret"] = secrets.token_urlsafe(24)

    cfg = Configuracao.query.filter_by(chave=KEY_WHATSAPP_BOT).first()
    if cfg is None:
        cfg = Configuracao(chave=KEY_WHATSAPP_BOT, valor=json.dumps(atual))
        db.session.add(cfg)
    else:
        cfg.valor = json.dumps(atual)
    db.session.commit()
    return atual


def _obter_evolution_config() -> Dict[str, Any]:
    cfg = Configuracao.query.filter_by(chave=KEY_INTEGRACOES_CONFIG).first()
    try:
        data = json.loads(cfg.valor) if (cfg and cfg.valor) else {}
    except Exception:
        data = {}
    return data.get("whatsapp") or {}


def _extrair_mensagem_evolution(payload: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Extrai remetente, texto e flag fromMe do payload de webhook da Evolution API."""
    if not isinstance(payload, dict):
        return None

    event = str(payload.get("event") or "").lower()
    if event and "messages.upsert" not in event and "messages_upsert" not in event:
        return None

    data = payload.get("data")
    if isinstance(data, list):
        data = data[0] if data else None
    if not isinstance(data, dict):
        return None

    key = data.get("key") or {}
    remote_jid = str(key.get("remoteJid") or "")
    from_me = bool(key.get("fromMe", False))

    # Ignora grupos (@g.us) e status/broadcast
    if not remote_jid or "@g.us" in remote_jid or "broadcast" in remote_jid:
        return None

    numero = _normalizar_telefone(remote_jid.split("@")[0])
    msg_obj = data.get("message") or {}
    texto = (
        msg_obj.get("conversation")
        or (msg_obj.get("extendedTextMessage") or {}).get("text")
        or (msg_obj.get("imageMessage") or {}).get("caption")
        or ""
    )
    texto = str(texto).strip()
    if not numero or not texto:
        return None

    return {
        "numero": numero,
        "remote_jid": remote_jid,
        "from_me": from_me,
        "texto": texto,
    }


def _numero_autorizado(numero: str, whitelist: List[str], numero_padrao: str) -> bool:
    permitidos = list(whitelist)
    padrao_norm = _normalizar_telefone(numero_padrao)
    if not permitidos and padrao_norm:
        permitidos = [padrao_norm]
    if not permitidos:
        return False

    # Compara por sufixo de 10-11 dígitos também para tolerar variação do 9º dígito / DDI
    for p in permitidos:
        if numero == p or (len(p) >= 10 and (numero.endswith(p[-10:]) or p.endswith(numero[-10:]))):
            return True
    return False


def _obter_ou_criar_conversa_whatsapp(usuario_id: int, numero: str, reiniciar: bool = False) -> IAConversa:
    titulo = f"WhatsApp ({numero[-4:]})"
    if not reiniciar:
        conv = (
            IAConversa.query.filter_by(usuario_id=usuario_id, titulo=titulo)
            .order_by(IAConversa.id.desc())
            .first()
        )
        if conv:
            return conv

    nova = IAConversa(usuario_id=usuario_id, titulo=titulo)
    db.session.add(nova)
    db.session.commit()
    return nova


def processar_webhook_whatsapp(payload: Dict[str, Any], secret_recebido: str) -> Dict[str, Any]:
    """Processa uma mensagem recebida via webhook da Evolution API e responde no WhatsApp."""
    bot_cfg = get_bot_config()

    if not secret_recebido or secret_recebido != bot_cfg["webhook_secret"]:
        return {"ok": False, "status": 403, "motivo": "Secret inválido."}

    if not bot_cfg["ativo"]:
        return {"ok": True, "ignorado": True, "motivo": "Bot WhatsApp desativado."}

    extraido = _extrair_mensagem_evolution(payload)
    if not extraido:
        return {"ok": True, "ignorado": True, "motivo": "Evento ignorado (não é mensagem de texto privada)."}

    numero = extraido["numero"]
    from_me = extraido["from_me"]
    texto = extraido["texto"]

    # Anti-loop: se mensagem foi enviada pelo próprio bot (ou pelo próprio número sem modo_proprio_numero)
    if from_me and not bot_cfg["modo_proprio_numero"]:
        return {"ok": True, "ignorado": True, "motivo": "Mensagem enviada pelo próprio número (fromMe=true)."}

    wpp_cfg = _obter_evolution_config()
    evo_cfg = wpp_cfg.get("evolution") or {}

    if not _numero_autorizado(numero, bot_cfg["numeros_autorizados"], str(wpp_cfg.get("numero_padrao") or "")):
        return {"ok": True, "ignorado": True, "motivo": f"Número {numero} não está na whitelist."}

    # Verificação de prefixo (obrigatório se from_me=True para evitar loop infinito com a resposta do bot!)
    prefixo = bot_cfg["prefixo"]
    if from_me:
        prefixo_efetivo = prefixo or "/"
        if not texto.startswith(prefixo_efetivo):
            return {"ok": True, "ignorado": True, "motivo": f"Sem prefixo '{prefixo_efetivo}' no modo próprio número."}
        texto = texto[len(prefixo_efetivo):].strip()
    elif prefixo:
        if not texto.startswith(prefixo):
            return {"ok": True, "ignorado": True, "motivo": f"Mensagem sem prefixo '{prefixo}'."}
        texto = texto[len(prefixo):].strip()

    if not texto:
        return {"ok": True, "ignorado": True, "motivo": "Texto vazio após remover prefixo."}

    base_url = str(evo_cfg.get("base_url") or "")
    api_key = str(evo_cfg.get("api_key") or "")
    instance_name = str(evo_cfg.get("instance_name") or "")

    # Envia indicador "digitando..."
    enviar_presenca_digitando_evolution(base_url, api_key, instance_name, numero)

    # Identifica usuário principal do sistema
    usuario = Usuario.query.order_by(Usuario.id.asc()).first()
    if not usuario:
        return {"ok": False, "motivo": "Nenhum usuário cadastrado no sistema."}

    cmd = texto.lower().strip()
    if cmd in ("ajuda", "/ajuda", "menu", "/menu"):
        resposta_wpp = (
            "🤖 *Assistente Financeiro — Maluki Organiza*\n\n"
            "Você pode me perguntar em linguagem natural sobre:\n"
            "• *Resumo do mês:* \"Quanto gastei este mês?\"\n"
            "• *Faturas de cartão:* \"Quanto está minha fatura do Nubank?\"\n"
            "• *Investimentos:* \"Quanto tenho investido hoje?\"\n"
            "• *Categorias:* \"Onde estou gastando mais?\"\n"
            "• *Metas:* \"Como estão minhas metas de gastos?\"\n"
            "• *Buscas:* \"Quanto gastei no Mercado Livre?\"\n\n"
            "Comandos rápidos: `/resumo` • `/fatura` • `/investimentos` • `/limpar`"
        )
    elif cmd in ("limpar", "/limpar", "nova", "/nova"):
        _obter_ou_criar_conversa_whatsapp(usuario.id, numero, reiniciar=True)
        resposta_wpp = "🧹 Conversa reiniciada! Pode mandar sua próxima pergunta financeira."
    else:
        atalhos = {
            "resumo": "Me dê o resumo financeiro do mês atual com receitas, despesas e saldo.",
            "/resumo": "Me dê o resumo financeiro do mês atual com receitas, despesas e saldo.",
            "fatura": "Consulte minhas faturas de cartão de crédito atuais (Nubank, C6 e outros) com valor e vencimento.",
            "/fatura": "Consulte minhas faturas de cartão de crédito atuais (Nubank, C6 e outros) com valor e vencimento.",
            "investimentos": "Consulte meu resumo de investimentos (patrimônio total, Renda Fixa, Renda Variável e principais ativos).",
            "/investimentos": "Consulte meu resumo de investimentos (patrimônio total, Renda Fixa, Renda Variável e principais ativos).",
        }
        pergunta_final = atalhos.get(cmd, texto)
        conversa = _obter_ou_criar_conversa_whatsapp(usuario.id, numero, reiniciar=False)
        res_ia = processar_pergunta_assistente(conversa.id, usuario.id, pergunta_final)
        resposta_wpp = _formatar_markdown_whatsapp(str(res_ia.get("conteudo") or "Consulta concluída."))

    envio = enviar_mensagem_evolution(
        base_url=base_url,
        api_key=api_key,
        instance_name=instance_name,
        numero=numero,
        texto=resposta_wpp,
    )
    return {
        "ok": envio.get("ok", False),
        "numero": numero,
        "resposta_preview": resposta_wpp[:150],
        "envio": envio,
    }
