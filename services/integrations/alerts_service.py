"""Motor de Alertas Inteligentes via WhatsApp (Evolution API) e n8n.

Implementa os 4 alertas aprovados:
  - #4: Compra de valor alto (alerta instantâneo)
  - #5: Meta / Teto de gastos por categoria (atenção % e estouro 100%)
  - #6: Anomalia / gasto fora do padrão e possível duplicidade
  - #10: Resumo Semanal consolidado (com dados reais do banco)
"""

from datetime import date, timedelta
from decimal import Decimal
import json
import logging
from typing import Any, Dict, List, Optional

from sqlalchemy import func

from app import db
from app.models import Categoria, Configuracao, MetaOrcamento, Transacao
from .evolution_service import enviar_mensagem_evolution
from .n8n_service import disparar_webhook_n8n

logger = logging.getLogger(__name__)

KEY_ALERTAS_WHATSAPP = "alertas_whatsapp_regras"
KEY_INTEGRACOES_CONFIG = "integracoes_config"

DEFAULT_ALERTAS_REGRAS: Dict[str, Any] = {
    "compra_alta": {
        "ativo": True,
        "valor_minimo": 1000.0,
        "enviar_whatsapp": True,
        "enviar_n8n": False,
    },
    "meta_categoria": {
        "ativo": True,
        "percentual_atencao": 80,
        "alertar_estouro": True,
        "enviar_whatsapp": True,
        "enviar_n8n": False,
    },
    "anomalia": {
        "ativo": True,
        "detectar_duplicidade": True,
        "detectar_fora_padrao": True,
        "multiplicador_media": 2.0,
        "enviar_whatsapp": True,
        "enviar_n8n": False,
    },
    "resumo_semanal": {
        "ativo": True,
        "dia_semana": "domingo",  # domingo | segunda
        "horario": "20:00",
        "incluir_top_categorias": True,
        "incluir_contas_proximas": True,
        "enviar_whatsapp": True,
        "enviar_n8n": False,
    },
}


def _fmt_brl(valor: float | Decimal) -> str:
    v = float(valor or 0)
    s = f"{v:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")
    return f"R$ {s}"


def get_alertas_regras() -> Dict[str, Any]:
    cfg = Configuracao.query.filter_by(chave=KEY_ALERTAS_WHATSAPP).first()
    try:
        saved = json.loads(cfg.valor) if (cfg and cfg.valor) else {}
    except Exception:
        saved = {}

    result: Dict[str, Any] = {}
    for k, defaults in DEFAULT_ALERTAS_REGRAS.items():
        bloco = saved.get(k) if isinstance(saved.get(k), dict) else {}
        merged = dict(defaults)
        for field, default_val in defaults.items():
            if field in bloco and bloco[field] is not None:
                merged[field] = bloco[field]
        result[k] = merged
    return result


def salvar_alertas_regras(payload: Dict[str, Any]) -> Dict[str, Any]:
    atual = get_alertas_regras()
    for k, defaults in DEFAULT_ALERTAS_REGRAS.items():
        if k in payload and isinstance(payload[k], dict):
            for field, default_val in defaults.items():
                if field in payload[k]:
                    val = payload[k][field]
                    if isinstance(default_val, bool):
                        atual[k][field] = bool(val)
                    elif isinstance(default_val, int):
                        try:
                            atual[k][field] = int(val)
                        except Exception:
                            pass
                    elif isinstance(default_val, float):
                        try:
                            atual[k][field] = float(val)
                        except Exception:
                            pass
                    else:
                        atual[k][field] = str(val or default_val).strip()

    cfg = Configuracao.query.filter_by(chave=KEY_ALERTAS_WHATSAPP).first()
    if cfg is None:
        cfg = Configuracao(chave=KEY_ALERTAS_WHATSAPP, valor=json.dumps(atual))
        db.session.add(cfg)
    else:
        cfg.valor = json.dumps(atual)
    db.session.commit()
    return atual


def _obter_integracoes_salvas() -> Dict[str, Any]:
    cfg = Configuracao.query.filter_by(chave=KEY_INTEGRACOES_CONFIG).first()
    try:
        return json.loads(cfg.valor) if (cfg and cfg.valor) else {}
    except Exception:
        return {}


def _despachar_alerta(
    evento: str,
    mensagem_whatsapp: str,
    dados_n8n: Dict[str, Any],
    usar_whatsapp: bool,
    usar_n8n: bool,
    forcar_envio: bool = False,
) -> Dict[str, Any]:
    """Despacha a mensagem pelos canais habilitados (WhatsApp Evolution e/ou n8n)."""
    integracoes = _obter_integracoes_salvas()
    resultados: Dict[str, Any] = {"whatsapp": None, "n8n": None, "ok": False}

    if usar_whatsapp:
        wpp = integracoes.get("whatsapp") or {}
        evo = wpp.get("evolution") or {}
        if wpp.get("ativo") or forcar_envio:
            res_wpp = enviar_mensagem_evolution(
                base_url=str(evo.get("base_url") or ""),
                api_key=str(evo.get("api_key") or ""),
                instance_name=str(evo.get("instance_name") or ""),
                numero=str(wpp.get("numero_padrao") or ""),
                texto=mensagem_whatsapp,
            )
            resultados["whatsapp"] = res_wpp
            if res_wpp.get("ok"):
                resultados["ok"] = True
        else:
            resultados["whatsapp"] = {
                "ok": False,
                "erro": "Integração WhatsApp não está ativada em Configurações → Integrações.",
            }

    if usar_n8n:
        n8n = integracoes.get("n8n") or {}
        if n8n.get("ativo") or forcar_envio:
            res_n8n = disparar_webhook_n8n(
                url=str(n8n.get("webhook_url") or ""),
                evento=evento,
                dados={**dados_n8n, "mensagem": mensagem_whatsapp},
                auth_tipo=str(n8n.get("auth_tipo") or "none"),
                auth_header=str(n8n.get("auth_header") or "X-API-Key"),
                auth_token=str(n8n.get("auth_token") or ""),
            )
            resultados["n8n"] = res_n8n
            if res_n8n.get("ok"):
                resultados["ok"] = True

    return resultados


def avaliar_alertas_nova_transacao(tx: Transacao) -> List[Dict[str, Any]]:
    """Avalia os alertas #4 (compra alta), #5 (meta categoria) e #6 (anomalia/duplicidade) ao cadastrar uma despesa."""
    disparos: List[Dict[str, Any]] = []
    if not tx or tx.tipo != "Despesa":
        return disparos

    try:
        regras = get_alertas_regras()
        valor = float(tx.valor_parcela if (tx.parcelado and tx.valor_parcela is not None) else (tx.valor or 0))
        if valor <= 0:
            return disparos

        cat_nome = tx.categoria.nome if getattr(tx, "categoria", None) else "Sem categoria"
        forma_nome = tx.forma_pagamento.nome if getattr(tx, "forma_pagamento", None) else "Conta"
        desc = tx.descricao or "Despesa sem descrição"
        data_fmt = tx.data_transacao.strftime("%d/%m/%Y") if tx.data_transacao else date.today().strftime("%d/%m/%Y")

        # ------------------------------------------------------------------
        # ALERTA #4: Compra de valor alto
        # ------------------------------------------------------------------
        r4 = regras["compra_alta"]
        if r4.get("ativo") and valor >= float(r4.get("valor_minimo") or 0):
            msg = (
                f"🚨 *Alerta de Compra Alta — Maluki Organiza*\n\n"
                f"• *Valor:* {_fmt_brl(valor)}\n"
                f"• *Descrição:* {desc}\n"
                f"• *Categoria:* {cat_nome}\n"
                f"• *Forma:* {forma_nome}\n"
                f"• *Data:* {data_fmt}\n\n"
                f"_Limite configurado: {_fmt_brl(r4.get('valor_minimo') or 0)}_"
            )
            res = _despachar_alerta(
                evento="alerta_compra_alta",
                mensagem_whatsapp=msg,
                dados_n8n={"transacao_id": tx.id, "valor": valor, "descricao": desc, "categoria": cat_nome},
                usar_whatsapp=bool(r4.get("enviar_whatsapp")),
                usar_n8n=bool(r4.get("enviar_n8n")),
            )
            disparos.append({"alerta": "compra_alta", "resultado": res})

        # ------------------------------------------------------------------
        # ALERTA #5: Meta / Teto de gastos por categoria
        # ------------------------------------------------------------------
        r5 = regras["meta_categoria"]
        if r5.get("ativo") and tx.categoria_id and tx.data_transacao:
            mes = tx.data_transacao.month
            ano = tx.data_transacao.year
            meta = MetaOrcamento.query.filter_by(
                categoria_id=tx.categoria_id,
                mes=mes,
                ano=ano,
                ativo=True,
            ).first()
            if meta and float(meta.valor_meta or 0) > 0:
                ini_mes = date(ano, mes, 1)
                fim_mes = date(ano + (1 if mes == 12 else 0), 1 if mes == 12 else mes + 1, 1) - timedelta(days=1)
                total_cat = (
                    db.session.query(func.coalesce(func.sum(Transacao.valor), 0))
                    .filter(
                        Transacao.tipo == "Despesa",
                        Transacao.categoria_id == tx.categoria_id,
                        Transacao.data_transacao.between(ini_mes, fim_mes),
                    )
                    .scalar()
                )
                total_cat_f = float(total_cat or 0)
                meta_val = float(meta.valor_meta)
                pct = (total_cat_f / meta_val) * 100.0
                pct_atencao = float(r5.get("percentual_atencao") or 80)

                if pct >= 100.0 and r5.get("alertar_estouro", True):
                    msg = (
                        f"🔴 *Meta Estourada — Maluki Organiza*\n\n"
                        f"A categoria *{cat_nome}* atingiu *{pct:.1f}%* do orçamento de {mes:02d}/{ano}!\n"
                        f"• *Realizado:* {_fmt_brl(total_cat_f)}\n"
                        f"• *Meta:* {_fmt_brl(meta_val)}\n"
                        f"• *Último lançamento:* {desc} ({_fmt_brl(valor)})"
                    )
                    res = _despachar_alerta(
                        evento="alerta_meta_estourada",
                        mensagem_whatsapp=msg,
                        dados_n8n={"categoria": cat_nome, "percentual": round(pct, 1), "realizado": total_cat_f, "meta": meta_val},
                        usar_whatsapp=bool(r5.get("enviar_whatsapp")),
                        usar_n8n=bool(r5.get("enviar_n8n")),
                    )
                    disparos.append({"alerta": "meta_categoria_estouro", "resultado": res})
                elif pct >= pct_atencao:
                    msg = (
                        f"📊 *Atenção ao Teto de Gastos — Maluki Organiza*\n\n"
                        f"A categoria *{cat_nome}* chegou a *{pct:.1f}%* da meta de {mes:02d}/{ano}.\n"
                        f"• *Realizado:* {_fmt_brl(total_cat_f)} de {_fmt_brl(meta_val)}\n"
                        f"• *Último lançamento:* {desc} ({_fmt_brl(valor)})"
                    )
                    res = _despachar_alerta(
                        evento="alerta_meta_atencao",
                        mensagem_whatsapp=msg,
                        dados_n8n={"categoria": cat_nome, "percentual": round(pct, 1), "realizado": total_cat_f, "meta": meta_val},
                        usar_whatsapp=bool(r5.get("enviar_whatsapp")),
                        usar_n8n=bool(r5.get("enviar_n8n")),
                    )
                    disparos.append({"alerta": "meta_categoria_atencao", "resultado": res})

        # ------------------------------------------------------------------
        # ALERTA #6: Anomalia / Possível duplicidade
        # ------------------------------------------------------------------
        r6 = regras["anomalia"]
        if r6.get("ativo") and tx.data_transacao:
            if r6.get("detectar_duplicidade", True):
                janela_ini = tx.data_transacao - timedelta(days=1)
                janela_fim = tx.data_transacao + timedelta(days=1)
                duplicada = (
                    Transacao.query.filter(
                        Transacao.id != tx.id,
                        Transacao.tipo == "Despesa",
                        Transacao.data_transacao.between(janela_ini, janela_fim),
                        func.lower(Transacao.descricao) == desc.lower(),
                        Transacao.valor.between(valor - 0.01, valor + 0.01),
                    ).first()
                )
                if duplicada:
                    msg = (
                        f"🤖 *Possível Duplicidade Detectada — Maluki Organiza*\n\n"
                        f"Encontramos outro lançamento idêntico próximo a {data_fmt}:\n"
                        f"• *Descrição:* {desc}\n"
                        f"• *Valor:* {_fmt_brl(valor)}\n"
                        f"• *Forma:* {forma_nome}\n\n"
                        f"_Verifique no extrato se houve cobrança duplicada._"
                    )
                    res = _despachar_alerta(
                        evento="alerta_duplicidade",
                        mensagem_whatsapp=msg,
                        dados_n8n={"transacao_id": tx.id, "duplicada_id": duplicada.id, "valor": valor, "descricao": desc},
                        usar_whatsapp=bool(r6.get("enviar_whatsapp")),
                        usar_n8n=bool(r6.get("enviar_n8n")),
                    )
                    disparos.append({"alerta": "anomalia_duplicidade", "resultado": res})

            if r6.get("detectar_fora_padrao", True) and tx.categoria_id:
                hist_ini = tx.data_transacao - timedelta(days=90)
                hist_rows = (
                    db.session.query(Transacao.valor)
                    .filter(
                        Transacao.id != tx.id,
                        Transacao.tipo == "Despesa",
                        Transacao.categoria_id == tx.categoria_id,
                        Transacao.data_transacao.between(hist_ini, tx.data_transacao),
                    )
                    .all()
                )
                if len(hist_rows) >= 3:
                    media = sum(float(r[0] or 0) for r in hist_rows) / len(hist_rows)
                    mult = float(r6.get("multiplicador_media") or 2.0)
                    if media > 0 and valor >= (media * mult):
                        msg = (
                            f"🤖 *Gasto Fora do Padrão — Maluki Organiza*\n\n"
                            f"O lançamento *{desc}* ({_fmt_brl(valor)}) está *{(valor / media):.1f}x acima* da sua média recente na categoria *{cat_nome}* ({_fmt_brl(media)})."
                        )
                        res = _despachar_alerta(
                            evento="alerta_gasto_fora_padrao",
                            mensagem_whatsapp=msg,
                            dados_n8n={"transacao_id": tx.id, "valor": valor, "media_categoria": round(media, 2), "categoria": cat_nome},
                            usar_whatsapp=bool(r6.get("enviar_whatsapp")),
                            usar_n8n=bool(r6.get("enviar_n8n")),
                        )
                        disparos.append({"alerta": "anomalia_fora_padrao", "resultado": res})
    except Exception:
        logger.exception("Erro ao avaliar alertas automáticos para transação")

    return disparos


def montar_resumo_semanal(regras_resumo: Optional[Dict[str, Any]] = None) -> tuple[str, Dict[str, Any]]:
    """Monta a mensagem e os dados estruturados do Resumo Semanal (#10) usando dados reais do banco."""
    r10 = regras_resumo or get_alertas_regras()["resumo_semanal"]
    hoje = date.today()
    ini_sem = hoje - timedelta(days=7)
    ini_mes = date(hoje.year, hoje.month, 1)
    fim_prox = hoje + timedelta(days=7)

    despesas_sem = float(
        db.session.query(func.coalesce(func.sum(Transacao.valor), 0))
        .filter(Transacao.tipo == "Despesa", Transacao.data_transacao.between(ini_sem, hoje))
        .scalar()
        or 0
    )
    despesas_mes = float(
        db.session.query(func.coalesce(func.sum(Transacao.valor), 0))
        .filter(Transacao.tipo == "Despesa", Transacao.data_transacao.between(ini_mes, hoje))
        .scalar()
        or 0
    )
    receitas_mes = float(
        db.session.query(func.coalesce(func.sum(Transacao.valor), 0))
        .filter(Transacao.tipo == "Receita", Transacao.data_transacao.between(ini_mes, hoje))
        .scalar()
        or 0
    )
    saldo_mes = receitas_mes - despesas_mes

    linhas = [
        f"📅 *Resumo Semanal — Maluki Organiza*",
        f"_Período: {ini_sem.strftime('%d/%m')} a {hoje.strftime('%d/%m/%Y')}_",
        "",
        f"💸 *Gasto nos últimos 7 dias:* {_fmt_brl(despesas_sem)}",
        f"📈 *Receitas no mês:* {_fmt_brl(receitas_mes)}",
        f"📉 *Despesas no mês:* {_fmt_brl(despesas_mes)}",
        f"💰 *Saldo parcial do mês:* {_fmt_brl(saldo_mes)}",
    ]

    top_cats_data = []
    if r10.get("incluir_top_categorias", True):
        top_cats = (
            db.session.query(Categoria.nome, func.sum(Transacao.valor).label("tot"))
            .join(Categoria, Transacao.categoria_id == Categoria.id)
            .filter(Transacao.tipo == "Despesa", Transacao.data_transacao.between(ini_sem, hoje))
            .group_by(Categoria.nome)
            .order_by(func.sum(Transacao.valor).desc())
            .limit(3)
            .all()
        )
        if top_cats:
            linhas.append("")
            linhas.append("🏆 *Top 3 Categorias da Semana:*")
            for idx, (cnome, cval) in enumerate(top_cats, 1):
                linhas.append(f"  {idx}. {cnome}: {_fmt_brl(cval)}")
                top_cats_data.append({"categoria": cnome, "total": float(cval or 0)})

    contas_prox_data = []
    if r10.get("incluir_contas_proximas", True):
        pendentes = (
            Transacao.query.filter(
                Transacao.tipo == "Despesa",
                Transacao.status == "Pendente",
                Transacao.data_transacao.between(hoje, fim_prox),
            )
            .order_by(Transacao.data_transacao.asc())
            .limit(5)
            .all()
        )
        if pendentes:
            linhas.append("")
            linhas.append("🔔 *Próximas contas (próximos 7 dias):*")
            for p in pendentes:
                linhas.append(f"  • {p.data_transacao.strftime('%d/%m')} — {p.descricao}: {_fmt_brl(p.valor)}")
                contas_prox_data.append({
                    "data": p.data_transacao.isoformat(),
                    "descricao": p.descricao,
                    "valor": float(p.valor or 0),
                })

    dados = {
        "periodo_inicio": ini_sem.isoformat(),
        "periodo_fim": hoje.isoformat(),
        "despesas_semana": round(despesas_sem, 2),
        "receitas_mes": round(receitas_mes, 2),
        "despesas_mes": round(despesas_mes, 2),
        "saldo_mes": round(saldo_mes, 2),
        "top_categorias": top_cats_data,
        "contas_proximas": contas_prox_data,
    }
    return "\n".join(linhas), dados


def enviar_resumo_semanal(forcar_envio: bool = True) -> Dict[str, Any]:
    r10 = get_alertas_regras()["resumo_semanal"]
    msg, dados = montar_resumo_semanal(r10)
    res = _despachar_alerta(
        evento="resumo_semanal",
        mensagem_whatsapp=msg,
        dados_n8n=dados,
        usar_whatsapp=bool(r10.get("enviar_whatsapp", True)),
        usar_n8n=bool(r10.get("enviar_n8n", False)),
        forcar_envio=forcar_envio,
    )
    return {"mensagem_enviada": msg, "dados": dados, "resultado": res, "ok": res.get("ok", False)}


def testar_alerta_whatsapp(tipo: str) -> Dict[str, Any]:
    """Envia um teste real pelo WhatsApp/n8n para qualquer um dos 4 alertas configurados."""
    regras = get_alertas_regras()
    tipo_clean = (tipo or "").strip().lower()

    if tipo_clean == "resumo_semanal":
        return enviar_resumo_semanal(forcar_envio=True)

    if tipo_clean == "compra_alta":
        r = regras["compra_alta"]
        limite = float(r.get("valor_minimo") or 1000)
        msg = (
            f"🚨 *[TESTE] Alerta de Compra Alta — Maluki Organiza*\n\n"
            f"• *Valor:* {_fmt_brl(limite + 250)}\n"
            f"• *Descrição:* Exemplo Mercado Livre\n"
            f"• *Categoria:* Compras Online\n"
            f"• *Forma:* Cartão Nubank\n\n"
            f"_Limite configurado: {_fmt_brl(limite)}_"
        )
        res = _despachar_alerta("teste_compra_alta", msg, {"teste": True}, bool(r.get("enviar_whatsapp", True)), bool(r.get("enviar_n8n", False)), forcar_envio=True)
        return {"mensagem_enviada": msg, "resultado": res, "ok": res.get("ok", False)}

    if tipo_clean == "meta_categoria":
        r = regras["meta_categoria"]
        pct = int(r.get("percentual_atencao") or 80)
        msg = (
            f"📊 *[TESTE] Atenção ao Teto de Gastos — Maluki Organiza*\n\n"
            f"A categoria *Restaurante* atingiu *{pct}%* da meta mensal.\n"
            f"• *Realizado:* R$ 1.200,00 de R$ 1.500,00\n"
            f"• *Último lançamento:* Restaurante Exemplo (R$ 145,00)"
        )
        res = _despachar_alerta("teste_meta_categoria", msg, {"teste": True}, bool(r.get("enviar_whatsapp", True)), bool(r.get("enviar_n8n", False)), forcar_envio=True)
        return {"mensagem_enviada": msg, "resultado": res, "ok": res.get("ok", False)}

    if tipo_clean == "anomalia":
        r = regras["anomalia"]
        msg = (
            f"🤖 *[TESTE] Possível Duplicidade / Anomalia — Maluki Organiza*\n\n"
            f"Encontramos 2 lançamentos de *R$ 89,90* em *Uber* no mesmo dia.\n"
            f"_Multiplicador de média configurado: {r.get('multiplicador_media', 2.0)}x_"
        )
        res = _despachar_alerta("teste_anomalia", msg, {"teste": True}, bool(r.get("enviar_whatsapp", True)), bool(r.get("enviar_n8n", False)), forcar_envio=True)
        return {"mensagem_enviada": msg, "resultado": res, "ok": res.get("ok", False)}

    return {"ok": False, "erro": f"Tipo de alerta inválido: '{tipo}'. Use compra_alta, meta_categoria, anomalia ou resumo_semanal."}

