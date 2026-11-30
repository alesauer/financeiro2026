from flask import Blueprint, request, jsonify
from flask_jwt_extended import jwt_required, get_jwt_identity
from app import db
from app.models import Configuracao, Usuario
from app.schemas import EmailsAlertaSchema, EmailItemSchema, AlertasConfigSchema, SobreSistemaConfigSchema
import json
import logging
import time
from datetime import datetime
from services.ai.client import (
    get_ia_config,
    salvar_ia_config,
    ensure_no_proxy,
    DEEPSEEK_BASE_URL,
)
from services.integrations import (
    testar_webhook_n8n,
    verificar_status_evolution,
    conectar_ou_criar_instancia_evolution,
    enviar_mensagem_evolution,
    desconectar_instancia_evolution,
    configurar_webhook_evolution,
    get_alertas_regras,
    salvar_alertas_regras,
    montar_resumo_semanal,
    enviar_resumo_semanal,
    testar_alerta_whatsapp,
    get_bot_config,
    salvar_bot_config,
)

logger = logging.getLogger(__name__)

bp_config = Blueprint("config", __name__)


KEY_EMAILS_ALERTA = "emails_alerta"
KEY_ALERTAS_CONFIG = "alertas_config"
KEY_SOBRE_SISTEMA = "sobre_sistema"


def _get_config_value(key: str, default_json: str = "{}") -> str:
    cfg = Configuracao.query.filter_by(chave=key).first()
    if cfg is None:
        cfg = Configuracao(chave=key, valor=default_json)
        db.session.add(cfg)
        db.session.commit()
    return cfg.valor


def _set_config_value(key: str, value_json: str):
    cfg = Configuracao.query.filter_by(chave=key).first()
    if cfg is None:
        cfg = Configuracao(chave=key, valor=value_json)
        db.session.add(cfg)
    else:
        cfg.valor = value_json
    db.session.commit()


@bp_config.route("/alertas-config", methods=["GET"])
@jwt_required()
def get_alertas_config():
    default = json.dumps({
        "ligado": False,
        "email": False,
        "whatsapp": False,
        "limite": 0.0,
    })
    raw = _get_config_value(KEY_ALERTAS_CONFIG, default_json=default)
    try:
        data = json.loads(raw) if raw else {}
    except Exception:
        data = {}
    # valida/aplica defaults
    cfg = AlertasConfigSchema().load(data)
    return jsonify(cfg), 200


@bp_config.route("/alertas-config", methods=["PUT"])
@jwt_required()
def put_alertas_config():
    payload = request.get_json(silent=True) or {}
    cfg = AlertasConfigSchema().load(payload)
    _set_config_value(KEY_ALERTAS_CONFIG, json.dumps(cfg))
    return jsonify(cfg), 200


@bp_config.route("/emails-alerta", methods=["GET"])
@jwt_required()
def get_emails_alerta():
    raw = _get_config_value(KEY_EMAILS_ALERTA, default_json=json.dumps({"emails": []}))
    try:
        data = json.loads(raw) if raw else {"emails": []}
        emails = data.get("emails", [])
    except Exception:
        emails = []
    return jsonify({"emails": emails}), 200


@bp_config.route("/emails-alerta", methods=["PUT"])
@jwt_required()
def put_emails_alerta():
    payload = request.get_json(silent=True) or {}
    schema = EmailsAlertaSchema()
    data = schema.load(payload)

    # normaliza e deduplica
    normalized = []
    seen = set()
    for e in data.get("emails", []):
        v = str(e).strip().lower()
        if v and v not in seen:
            seen.add(v)
            normalized.append(v)

    _set_config_value(KEY_EMAILS_ALERTA, json.dumps({"emails": normalized}))
    return jsonify({"emails": normalized}), 200


@bp_config.route("/emails-alerta", methods=["POST"])
@jwt_required()
def add_email_alerta():
    payload = request.get_json(silent=True) or {}
    item_schema = EmailItemSchema()
    item = item_schema.load(payload)

    raw = _get_config_value(KEY_EMAILS_ALERTA, default_json=json.dumps({"emails": []}))
    current = []
    try:
        current = json.loads(raw).get("emails", [])
    except Exception:
        current = []

    email = str(item["email"]).strip().lower()
    if email not in [s.lower() for s in current]:
        current.append(email)

    # revalida limite
    EmailsAlertaSchema().load({"emails": current})

    _set_config_value(KEY_EMAILS_ALERTA, json.dumps({"emails": current}))
    return jsonify({"emails": current}), 200


@bp_config.route("/emails-alerta", methods=["DELETE"])
@jwt_required()
def remove_email_alerta():
    payload = request.get_json(silent=True) or {}
    item_schema = EmailItemSchema()
    item = item_schema.load(payload)

    raw = _get_config_value(KEY_EMAILS_ALERTA, default_json=json.dumps({"emails": []}))
    try:
        current = json.loads(raw).get("emails", [])
    except Exception:
        current = []

    target = str(item["email"]).strip().lower()
    current = [e for e in current if str(e).strip().lower() != target]

    _set_config_value(KEY_EMAILS_ALERTA, json.dumps({"emails": current}))
    return jsonify({"emails": current}), 200


@bp_config.route("/sobre-sistema", methods=["GET"])
@jwt_required()
def get_sobre_sistema():
    default = json.dumps({
        "descricao": "",
        "versao": "",
    })
    raw = _get_config_value(KEY_SOBRE_SISTEMA, default_json=default)
    try:
        data = json.loads(raw) if raw else {}
    except Exception:
        data = {}
    cfg = SobreSistemaConfigSchema().load(data)

    # Usuário logado
    user_display = None
    try:
        ident = get_jwt_identity()
        uid = int(ident) if ident is not None else None
        if uid is not None:
            u = Usuario.query.get(uid)
            if u:
                user_display = u.nome or u.email
    except Exception:
        user_display = None

    # Data/hora do sistema (ISO)
    now_iso = datetime.now().isoformat()

    return jsonify({
        "descricao": cfg.get("descricao", ""),
        "versao": cfg.get("versao", ""),
        "usuario_logado": user_display,
        "data_hora": now_iso,
    }), 200


@bp_config.route("/sobre-sistema", methods=["PUT"])
@jwt_required()
def put_sobre_sistema():
    payload = request.get_json(silent=True) or {}
    cfg = SobreSistemaConfigSchema().load(payload)
    _set_config_value(KEY_SOBRE_SISTEMA, json.dumps(cfg))
    return jsonify(cfg), 200


@bp_config.route("/limpar-dados", methods=["POST"])
@jwt_required()
def limpar_dados():
    from app.models import (
        Transacao, Categoria, CategoriaAlias, FormaPagamento,
        Documento, DocumentoAnexo, Milha, Lembrete,
        Viagem, ViagemCusto, ViagemRoteiro, ViagemCustoAnexo,
        InvestmentWallet, InvestmentAsset, InvestmentTransaction, InvestmentQuote,
        OpenFinanceFatura
    )
    import random

    data = request.get_json(silent=True) or {}
    tipo = data.get("tipo", "transacoes")
    confirmacao = str(data.get("confirmacao", "")).strip().upper()

    if confirmacao != "EXCLUIR":
        return jsonify({"error": "Confirmação inválida. Digite 'EXCLUIR' para confirmar."}), 400

    removidos = {}

    if tipo == "transacoes":
        removidos["transacoes"] = Transacao.query.delete(synchronize_session=False)
        removidos["faturas_openfinance"] = OpenFinanceFatura.query.delete(synchronize_session=False)
        removidos["invest_txs"] = InvestmentTransaction.query.delete(synchronize_session=False)
        db.session.commit()
        return jsonify({"mensagem": "Todas as transações e faturas de cartão foram excluídas com sucesso.", "detalhes": removidos}), 200

    elif tipo == "milhas":
        q = Milha.query.delete(synchronize_session=False)
        db.session.commit()
        removidos["milhas"] = q
        return jsonify({"mensagem": "Todas as milhas foram excluídas.", "detalhes": removidos}), 200

    elif tipo == "lembretes":
        q = Lembrete.query.delete(synchronize_session=False)
        db.session.commit()
        removidos["lembretes"] = q
        return jsonify({"mensagem": "Todos os lembretes foram excluídos.", "detalhes": removidos}), 200

    elif tipo == "viagens":
        q4 = ViagemCustoAnexo.query.delete(synchronize_session=False)
        q3 = ViagemCusto.query.delete(synchronize_session=False)
        q2 = ViagemRoteiro.query.delete(synchronize_session=False)
        q1 = Viagem.query.delete(synchronize_session=False)
        db.session.commit()
        removidos["viagens"] = q1
        removidos["custos"] = q3
        removidos["roteiros"] = q2
        return jsonify({"mensagem": "Todas as viagens e custos foram excluídos.", "detalhes": removidos}), 200

    elif tipo == "documentos":
        q2 = DocumentoAnexo.query.delete(synchronize_session=False)
        q1 = Documento.query.delete(synchronize_session=False)
        db.session.commit()
        removidos["documentos"] = q1
        removidos["anexos"] = q2
        return jsonify({"mensagem": "Todos os documentos e anexos foram excluídos.", "detalhes": removidos}), 200

    elif tipo == "total":
        removidos["transacoes"] = Transacao.query.delete(synchronize_session=False)
        removidos["faturas_openfinance"] = OpenFinanceFatura.query.delete(synchronize_session=False)
        removidos["milhas"] = Milha.query.delete(synchronize_session=False)
        removidos["lembretes"] = Lembrete.query.delete(synchronize_session=False)
        removidos["viagem_anexos"] = ViagemCustoAnexo.query.delete(synchronize_session=False)
        removidos["viagem_custos"] = ViagemCusto.query.delete(synchronize_session=False)
        removidos["viagem_roteiros"] = ViagemRoteiro.query.delete(synchronize_session=False)
        removidos["viagens"] = Viagem.query.delete(synchronize_session=False)
        removidos["doc_anexos"] = DocumentoAnexo.query.delete(synchronize_session=False)
        removidos["documentos"] = Documento.query.delete(synchronize_session=False)
        removidos["invest_quotes"] = InvestmentQuote.query.delete(synchronize_session=False)
        removidos["invest_txs"] = InvestmentTransaction.query.delete(synchronize_session=False)
        removidos["invest_assets"] = InvestmentAsset.query.delete(synchronize_session=False)
        removidos["invest_wallets"] = InvestmentWallet.query.delete(synchronize_session=False)
        removidos["categoria_aliases"] = CategoriaAlias.query.delete(synchronize_session=False)
        db.session.commit()
        return jsonify({"mensagem": "Reset total executado com sucesso.", "detalhes": removidos}), 200

    elif tipo == "seed_demo":
        try:
            from scripts.seed_dados_ficticios import preparar_cadastros, gerar_lancamentos, persistir
            ano_atual = datetime.now().year
            rng = random.Random(42)
            categorias, formas = preparar_cadastros()
            lancamentos = gerar_lancamentos([ano_atual], rng)
            resultado = persistir(lancamentos, categorias, formas, False)
            return jsonify({
                "mensagem": f"Base demonstrativa criada com sucesso ({resultado['criadas']} lançamentos para o ano {ano_atual}).",
                "resultado": resultado
            }), 200
        except Exception as exc:
            db.session.rollback()
            return jsonify({"error": f"Erro ao gerar dados demo: {str(exc)}"}), 500

    return jsonify({"error": f"Tipo de limpeza desconhecido: {tipo}"}), 400


@bp_config.route("/backup/exportar-json", methods=["GET"])
@jwt_required()
def exportar_backup_json():
    from app.models import Transacao, Categoria, FormaPagamento, Milha, Lembrete, Viagem

    categorias = [{"id": c.id, "nome": c.nome, "tipo": c.tipo} for c in Categoria.query.all()]
    formas = [
        {
            "id": f.id,
            "nome": f.nome,
            "tipo": f.tipo,
            "cartao_credito": f.cartao_credito,
            "dia_fechamento": f.dia_fechamento,
            "dia_vencimento": f.dia_vencimento
        }
        for f in FormaPagamento.query.all()
    ]
    transacoes = [
        {
            "id": t.id,
            "tipo": t.tipo,
            "categoria_id": t.categoria_id,
            "forma_pagamento_id": t.forma_pagamento_id,
            "descricao": t.descricao,
            "valor": str(t.valor),
            "data_transacao": t.data_transacao.isoformat() if t.data_transacao else None,
            "status": t.status,
            "recorrente": t.recorrente,
            "parcelado": t.parcelado,
            "competencia_fatura": t.competencia_fatura.isoformat() if t.competencia_fatura else None,
            "observacoes": t.observacoes
        }
        for t in Transacao.query.all()
    ]
    milhas = [
        {
            "id": m.id,
            "programa": m.programa,
            "tipo": m.tipo,
            "quantidade": m.quantidade,
            "origem": m.origem,
            "data_movimentacao": m.data_movimentacao.isoformat() if m.data_movimentacao else None,
            "data_expiracao": m.data_expiracao.isoformat() if m.data_expiracao else None,
            "descricao": m.descricao
        }
        for m in Milha.query.all()
    ]
    lembretes = [
        {
            "id": l.id,
            "titulo": l.titulo,
            "descricao": l.descricao,
            "categoria": l.categoria,
            "data_lembrete": l.data_lembrete.isoformat() if l.data_lembrete else None,
            "status": l.status,
            "prioridade": l.prioridade
        }
        for l in Lembrete.query.all()
    ]
    viagens = [
        {
            "id": v.id,
            "titulo": v.titulo,
            "destino": v.destino,
            "data_inicio": v.data_inicio.isoformat() if v.data_inicio else None,
            "data_termino": v.data_termino.isoformat() if v.data_termino else None,
            "status": v.status,
            "custo_total": str(v.custo_total),
            "custos": [
                {
                    "id": c.id,
                    "nome": c.nome,
                    "descricao": c.descricao,
                    "tipo": c.tipo,
                    "valor": str(c.valor),
                    "data_gasto": c.data_gasto.isoformat() if c.data_gasto else None
                }
                for c in v.custos
            ]
        }
        for v in Viagem.query.all()
    ]

    export_data = {
        "timestamp": datetime.now().isoformat(),
        "versao": "2.0",
        "total_transacoes": len(transacoes),
        "categorias": categorias,
        "formas_pagamento": formas,
        "transacoes": transacoes,
        "milhas": milhas,
        "lembretes": lembretes,
        "viagens": viagens,
    }

    return jsonify(export_data), 200



# ==============================================================================
# CONFIGURAÇÕES E TESTE DE IA (DEEPSEEK & OPENAI)
# ==============================================================================

@bp_config.route("/ia-config", methods=["GET"])
@jwt_required()
def get_ia_config_route():
    cfg = get_ia_config()
    return jsonify(cfg), 200


@bp_config.route("/ia-config", methods=["PUT"])
@jwt_required()
def put_ia_config_route():
    payload = request.get_json(silent=True) or {}
    cfg = get_ia_config()

    if "provedor_ativo" in payload and payload["provedor_ativo"]:
        cfg["provedor_ativo"] = str(payload["provedor_ativo"]).lower().strip()
    if "deepseek_api_key" in payload and payload["deepseek_api_key"] is not None:
        cfg["deepseek_api_key"] = str(payload["deepseek_api_key"]).strip()
    if "deepseek_modelo" in payload and payload["deepseek_modelo"]:
        cfg["deepseek_modelo"] = str(payload["deepseek_modelo"]).strip()
    if "openai_api_key" in payload and payload["openai_api_key"] is not None:
        cfg["openai_api_key"] = str(payload["openai_api_key"]).strip()
    if "openai_modelo" in payload and payload["openai_modelo"]:
        cfg["openai_modelo"] = str(payload["openai_modelo"]).strip()

    salvar_ia_config(cfg)
    return jsonify(cfg), 200


@bp_config.route("/ia-testar", methods=["POST"])
@jwt_required()
def testar_ia_route():
    import openai
    ensure_no_proxy()
    payload = request.get_json(silent=True) or {}
    provedor = str(payload.get("provedor") or "deepseek").lower().strip()
    api_key = payload.get("api_key")
    modelo = payload.get("modelo")

    cfg = get_ia_config()
    if not api_key:
        if provedor == "deepseek":
            api_key = cfg.get("deepseek_api_key")
        else:
            api_key = cfg.get("openai_api_key")

    if not api_key:
        return jsonify({
            "sucesso": False,
            "mensagem": f"Nenhuma chave de API fornecida para o provedor {provedor.upper()}."
        }), 400

    if not modelo:
        modelo = "deepseek-chat" if provedor == "deepseek" else "gpt-4o-mini"

    inicio = time.time()
    try:
        if provedor == "deepseek":
            client = openai.OpenAI(
                api_key=api_key,
                base_url=DEEPSEEK_BASE_URL,
                max_retries=1,
                timeout=20.0
            )
        else:
            client = openai.OpenAI(
                api_key=api_key,
                max_retries=1,
                timeout=20.0
            )

        resp = client.chat.completions.create(
            model=modelo,
            messages=[{"role": "user", "content": "Olá! Responda apenas: Conexão bem-sucedida!"}],
            max_tokens=25,
            temperature=0.1
        )
        tempo_ms = int((time.time() - inicio) * 1000)
        texto_resp = resp.choices[0].message.content or "OK"
        return jsonify({
            "sucesso": True,
            "mensagem": f"Conexão com {provedor.upper()} ({modelo}) realizada com sucesso!",
            "resposta": texto_resp.strip(),
            "tempo_ms": tempo_ms
        }), 200
    except Exception as e:
        tempo_ms = int((time.time() - inicio) * 1000)
        err_msg = str(e)
        logger.error(f"Erro ao testar {provedor}: {e}")
        return jsonify({
            "sucesso": False,
            "mensagem": f"Falha na conexão com {provedor.upper()}: {err_msg}",
            "tempo_ms": tempo_ms
        }), 200


# =============================================================================
# INTEGRAÇÕES EXTERNAS (n8n + WhatsApp via Evolution API)
# =============================================================================

KEY_INTEGRACOES_CONFIG = "integracoes_config"

_INTEGRACOES_DEFAULT = {
    "n8n": {
        "ativo": False,
        "webhook_url": "",
        "auth_tipo": "none",  # none | bearer | header
        "auth_header": "X-API-Key",
        "auth_token": "",
        "eventos": {
            "nova_transacao": True,
            "alerta_vencimento": True,
            "fechamento_fatura": True,
            "anomalia_gasto": False,
        },
    },
    "whatsapp": {
        "ativo": False,
        "provedor": "evolution",
        "numero_padrao": "",
        "evolution": {
            "base_url": "",
            "api_key": "",
            "instance_name": "maluki-financeiro",
        },
    },
}


def _mascarar_segredo(valor: str) -> str:
    s = (valor or "").strip()
    if not s:
        return ""
    if len(s) <= 6:
        return "*" * len(s)
    return f"{s[:3]}{'*' * 8}{s[-4:]}"


def _eh_mascarado(valor: str) -> bool:
    return "****" in (valor or "")


def _get_integracoes_raw() -> dict:
    raw = _get_config_value(KEY_INTEGRACOES_CONFIG, default_json=json.dumps(_INTEGRACOES_DEFAULT))
    try:
        data = json.loads(raw) if raw else {}
    except Exception:
        data = {}

    n8n_in = data.get("n8n") or {}
    ev_in = (n8n_in.get("eventos") or {}) if isinstance(n8n_in, dict) else {}
    wpp_in = data.get("whatsapp") or {}
    evo_in = (wpp_in.get("evolution") or {}) if isinstance(wpp_in, dict) else {}

    return {
        "n8n": {
            "ativo": bool(n8n_in.get("ativo", False)),
            "webhook_url": str(n8n_in.get("webhook_url") or ""),
            "auth_tipo": str(n8n_in.get("auth_tipo") or "none"),
            "auth_header": str(n8n_in.get("auth_header") or "X-API-Key"),
            "auth_token": str(n8n_in.get("auth_token") or ""),
            "eventos": {
                "nova_transacao": bool(ev_in.get("nova_transacao", True)),
                "alerta_vencimento": bool(ev_in.get("alerta_vencimento", True)),
                "fechamento_fatura": bool(ev_in.get("fechamento_fatura", True)),
                "anomalia_gasto": bool(ev_in.get("anomalia_gasto", False)),
            },
        },
        "whatsapp": {
            "ativo": bool(wpp_in.get("ativo", False)),
            "provedor": str(wpp_in.get("provedor") or "evolution"),
            "numero_padrao": str(wpp_in.get("numero_padrao") or ""),
            "evolution": {
                "base_url": str(evo_in.get("base_url") or ""),
                "api_key": str(evo_in.get("api_key") or ""),
                "instance_name": str(evo_in.get("instance_name") or "maluki-financeiro"),
            },
        },
    }


def _serializar_integracoes_publico(cfg: dict) -> dict:
    return {
        "n8n": {
            **cfg["n8n"],
            "auth_token": _mascarar_segredo(cfg["n8n"]["auth_token"]),
            "auth_token_configurado": bool(cfg["n8n"]["auth_token"]),
        },
        "whatsapp": {
            **cfg["whatsapp"],
            "evolution": {
                **cfg["whatsapp"]["evolution"],
                "api_key": _mascarar_segredo(cfg["whatsapp"]["evolution"]["api_key"]),
                "api_key_configurada": bool(cfg["whatsapp"]["evolution"]["api_key"]),
            },
        },
    }


@bp_config.route("/integracoes", methods=["GET"])
@jwt_required()
def get_integracoes_config():
    cfg = _get_integracoes_raw()
    return jsonify(_serializar_integracoes_publico(cfg)), 200


@bp_config.route("/integracoes", methods=["PUT"])
@jwt_required()
def put_integracoes_config():
    payload = request.get_json(silent=True) or {}
    atual = _get_integracoes_raw()

    if "n8n" in payload and isinstance(payload["n8n"], dict):
        n8n_p = payload["n8n"]
        atual["n8n"]["ativo"] = bool(n8n_p.get("ativo", atual["n8n"]["ativo"]))
        if "webhook_url" in n8n_p:
            atual["n8n"]["webhook_url"] = str(n8n_p.get("webhook_url") or "").strip()
        if "auth_tipo" in n8n_p:
            atual["n8n"]["auth_tipo"] = str(n8n_p.get("auth_tipo") or "none").strip().lower()
        if "auth_header" in n8n_p:
            atual["n8n"]["auth_header"] = str(n8n_p.get("auth_header") or "X-API-Key").strip()
        if "auth_token" in n8n_p:
            token_novo = str(n8n_p.get("auth_token") or "").strip()
            if not _eh_mascarado(token_novo):
                atual["n8n"]["auth_token"] = token_novo
        if isinstance(n8n_p.get("eventos"), dict):
            for k in ("nova_transacao", "alerta_vencimento", "fechamento_fatura", "anomalia_gasto"):
                if k in n8n_p["eventos"]:
                    atual["n8n"]["eventos"][k] = bool(n8n_p["eventos"][k])

    if "whatsapp" in payload and isinstance(payload["whatsapp"], dict):
        wpp_p = payload["whatsapp"]
        atual["whatsapp"]["ativo"] = bool(wpp_p.get("ativo", atual["whatsapp"]["ativo"]))
        if "provedor" in wpp_p:
            atual["whatsapp"]["provedor"] = str(wpp_p.get("provedor") or "evolution").strip().lower()
        if "numero_padrao" in wpp_p:
            atual["whatsapp"]["numero_padrao"] = str(wpp_p.get("numero_padrao") or "").strip()
        if isinstance(wpp_p.get("evolution"), dict):
            evo_p = wpp_p["evolution"]
            if "base_url" in evo_p:
                atual["whatsapp"]["evolution"]["base_url"] = str(evo_p.get("base_url") or "").strip().rstrip("/")
            if "instance_name" in evo_p:
                atual["whatsapp"]["evolution"]["instance_name"] = str(evo_p.get("instance_name") or "").strip()
            if "api_key" in evo_p:
                key_nova = str(evo_p.get("api_key") or "").strip()
                if not _eh_mascarado(key_nova):
                    atual["whatsapp"]["evolution"]["api_key"] = key_nova

    _set_config_value(KEY_INTEGRACOES_CONFIG, json.dumps(atual))
    return jsonify(_serializar_integracoes_publico(atual)), 200


@bp_config.route("/integracoes/n8n/testar", methods=["POST"])
@jwt_required()
def testar_integracao_n8n():
    payload = request.get_json(silent=True) or {}
    cfg = _get_integracoes_raw()["n8n"]

    url = str(payload.get("webhook_url") or cfg["webhook_url"]).strip()
    auth_tipo = str(payload.get("auth_tipo") or cfg["auth_tipo"]).strip().lower()
    auth_header = str(payload.get("auth_header") or cfg["auth_header"]).strip()
    token_in = str(payload.get("auth_token") or "").strip()
    auth_token = cfg["auth_token"] if (not token_in or _eh_mascarado(token_in)) else token_in

    res = testar_webhook_n8n(
        url=url,
        auth_tipo=auth_tipo,
        auth_header=auth_header,
        auth_token=auth_token,
    )
    return jsonify(res), 200


def _resolver_credenciais_evolution(payload: dict) -> tuple[str, str, str, str]:
    cfg = _get_integracoes_raw()["whatsapp"]
    evo = cfg["evolution"]
    base_url = str(payload.get("base_url") or evo["base_url"]).strip().rstrip("/")
    instance_name = str(payload.get("instance_name") or evo["instance_name"]).strip()
    key_in = str(payload.get("api_key") or "").strip()
    api_key = evo["api_key"] if (not key_in or _eh_mascarado(key_in)) else key_in
    numero = str(payload.get("numero") or cfg["numero_padrao"]).strip()
    return base_url, api_key, instance_name, numero


@bp_config.route("/integracoes/whatsapp/status", methods=["POST"])
@jwt_required()
def status_whatsapp_evolution():
    payload = request.get_json(silent=True) or {}
    base_url, api_key, instance_name, _ = _resolver_credenciais_evolution(payload)
    res = verificar_status_evolution(base_url, api_key, instance_name)
    return jsonify(res), 200


@bp_config.route("/integracoes/whatsapp/qrcode", methods=["POST"])
@jwt_required()
def qrcode_whatsapp_evolution():
    payload = request.get_json(silent=True) or {}
    base_url, api_key, instance_name, _ = _resolver_credenciais_evolution(payload)
    res = conectar_ou_criar_instancia_evolution(base_url, api_key, instance_name)
    return jsonify(res), 200


@bp_config.route("/integracoes/whatsapp/testar-mensagem", methods=["POST"])
@jwt_required()
def testar_mensagem_whatsapp_evolution():
    payload = request.get_json(silent=True) or {}
    base_url, api_key, instance_name, numero = _resolver_credenciais_evolution(payload)
    texto = str(payload.get("mensagem") or "").strip() or (
        "✅ *Maluki Organiza* — Integração com WhatsApp (Evolution API) configurada e funcionando com sucesso!"
    )
    res = enviar_mensagem_evolution(base_url, api_key, instance_name, numero, texto)
    return jsonify(res), 200


@bp_config.route("/integracoes/whatsapp/desconectar", methods=["POST"])
@jwt_required()
def desconectar_whatsapp_evolution():
    payload = request.get_json(silent=True) or {}
    base_url, api_key, instance_name, _ = _resolver_credenciais_evolution(payload)
    res = desconectar_instancia_evolution(base_url, api_key, instance_name)
    return jsonify(res), 200


# =============================================================================
# REGRAS DE ALERTAS WHATSAPP / N8N (#4, #5, #6, #10)
# =============================================================================

@bp_config.route("/alertas-whatsapp", methods=["GET"])
@jwt_required()
def get_alertas_whatsapp_route():
    return jsonify(get_alertas_regras()), 200


@bp_config.route("/alertas-whatsapp", methods=["PUT"])
@jwt_required()
def put_alertas_whatsapp_route():
    payload = request.get_json(silent=True) or {}
    atual = salvar_alertas_regras(payload)
    return jsonify(atual), 200


@bp_config.route("/alertas-whatsapp/testar", methods=["POST"])
@jwt_required()
def testar_alerta_whatsapp_route():
    payload = request.get_json(silent=True) or {}
    tipo = str(payload.get("tipo") or "").strip()
    res = testar_alerta_whatsapp(tipo)
    return jsonify(res), 200


@bp_config.route("/alertas-whatsapp/resumo-semanal", methods=["POST"])
@jwt_required()
def resumo_semanal_route():
    payload = request.get_json(silent=True) or {}
    apenas_previa = bool(payload.get("apenas_previa", False))
    if apenas_previa:
        msg, dados = montar_resumo_semanal()
        return jsonify({"ok": True, "mensagem_previa": msg, "dados": dados}), 200
    res = enviar_resumo_semanal(forcar_envio=True)
    return jsonify(res), 200


# =============================================================================
# BOT FINANCEIRO CONVERSACIONAL NO WHATSAPP (FASE 1)
# =============================================================================

@bp_config.route("/whatsapp-bot", methods=["GET"])
@jwt_required()
def get_whatsapp_bot_route():
    cfg = get_bot_config()
    base = cfg["public_base_url"] or request.host_url.rstrip("/")
    cfg["webhook_url_completo"] = f"{base}/api/webhooks/whatsapp/{cfg['webhook_secret']}"
    return jsonify(cfg), 200


@bp_config.route("/whatsapp-bot", methods=["PUT"])
@jwt_required()
def put_whatsapp_bot_route():
    payload = request.get_json(silent=True) or {}
    cfg = salvar_bot_config(payload)
    base = cfg["public_base_url"] or request.host_url.rstrip("/")
    cfg["webhook_url_completo"] = f"{base}/api/webhooks/whatsapp/{cfg['webhook_secret']}"
    return jsonify(cfg), 200


@bp_config.route("/whatsapp-bot/configurar-webhook", methods=["POST"])
@jwt_required()
def configurar_webhook_bot_route():
    payload = request.get_json(silent=True) or {}
    if payload:
        bot_cfg = salvar_bot_config(payload)
    else:
        bot_cfg = get_bot_config()

    base_publica = (bot_cfg.get("public_base_url") or request.host_url.rstrip("/")).rstrip("/")
    webhook_url = f"{base_publica}/api/webhooks/whatsapp/{bot_cfg['webhook_secret']}"

    base_url, api_key, instance_name, _ = _resolver_credenciais_evolution(payload)
    res = configurar_webhook_evolution(base_url, api_key, instance_name, webhook_url)
    res["webhook_url_completo"] = webhook_url
    return jsonify(res), 200
