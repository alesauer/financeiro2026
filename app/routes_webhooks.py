"""Rotas públicas de Webhook (autenticadas por token secreto próprio)."""

from flask import Blueprint, jsonify, request
from services.integrations import processar_webhook_whatsapp

bp_webhooks = Blueprint("webhooks", __name__)


@bp_webhooks.route("/whatsapp/<secret>", methods=["POST"])
def receber_webhook_whatsapp(secret: str):
    payload = request.get_json(silent=True) or {}
    res = processar_webhook_whatsapp(payload, secret_recebido=secret)
    status_code = int(res.get("status", 200))
    return jsonify(res), status_code
