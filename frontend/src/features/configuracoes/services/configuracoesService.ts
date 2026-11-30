import { httpClient } from '@/shared/api/httpClient'
import type {
  AlertasConfig,
  AlertasWhatsAppRegras,
  AlertaWhatsAppTesteResponse,
  AlertaWhatsAppTipo,
  EmailsAlertaResponse,
  EvolutionActionResponse,
  EvolutionQrCodeResponse,
  EvolutionStatusResponse,
  IAConfig,
  IATestarPayload,
  IATestarResponse,
  IntegracoesConfig,
  LimparDadosPayload,
  LimparDadosResponse,
  N8nTestarResponse,
  SobreSistemaConfig,
  WhatsAppBotConfig,
  WhatsAppBotWebhookResponse,
} from '@/shared/types/configuracao'

const BASE = '/api/config'

export const configuracoesService = {
  getAlertas(token: string) {
    return httpClient.get<AlertasConfig>(`${BASE}/alertas-config`, token)
  },
  saveAlertas(token: string, payload: AlertasConfig) {
    return httpClient.put<AlertasConfig>(`${BASE}/alertas-config`, payload, token)
  },

  getEmailsAlerta(token: string) {
    return httpClient.get<EmailsAlertaResponse>(`${BASE}/emails-alerta`, token)
  },
  addEmailAlerta(token: string, email: string) {
    return httpClient.post<EmailsAlertaResponse>(`${BASE}/emails-alerta`, { email }, token)
  },
  removeEmailAlerta(token: string, email: string) {
    return httpClient.del<EmailsAlertaResponse>(`${BASE}/emails-alerta`, token, undefined, { email })
  },

  getSobreSistema(token: string) {
    return httpClient.get<SobreSistemaConfig>(`${BASE}/sobre-sistema`, token)
  },
  saveSobreSistema(token: string, payload: { descricao: string; versao: string }) {
    return httpClient.put<SobreSistemaConfig>(`${BASE}/sobre-sistema`, payload, token)
  },

  limparDados(token: string, payload: LimparDadosPayload) {
    return httpClient.post<LimparDadosResponse>(`${BASE}/limpar-dados`, payload, token)
  },

  exportarBackupJson(token: string) {
    return httpClient.get<Record<string, unknown>>(`${BASE}/backup/exportar-json`, token)
  },

  recalcularCompetencias(token: string, formaPagamentoId: number) {
    return httpClient.post<{ atualizados: number; total_considerado: number }>(
      '/api/transacoes/recalcular_competencia',
      { forma_pagamento_id: formaPagamentoId },
      token,
    )
  },

  getIAConfig(token: string) {
    return httpClient.get<IAConfig>(`${BASE}/ia-config`, token)
  },
  saveIAConfig(token: string, payload: IAConfig) {
    return httpClient.put<IAConfig>(`${BASE}/ia-config`, payload, token)
  },
  testarIA(token: string, payload: IATestarPayload) {
    return httpClient.post<IATestarResponse>(`${BASE}/ia-testar`, payload, token)
  },

  getIntegracoes(token: string) {
    return httpClient.get<IntegracoesConfig>(`${BASE}/integracoes`, token)
  },
  saveIntegracoes(token: string, payload: Partial<IntegracoesConfig>) {
    return httpClient.put<IntegracoesConfig>(`${BASE}/integracoes`, payload, token)
  },
  testarN8n(
    token: string,
    payload: { webhook_url?: string; auth_tipo?: string; auth_header?: string; auth_token?: string },
  ) {
    return httpClient.post<N8nTestarResponse>(`${BASE}/integracoes/n8n/testar`, payload, token)
  },
  statusWhatsAppEvolution(
    token: string,
    payload: { base_url?: string; api_key?: string; instance_name?: string },
  ) {
    return httpClient.post<EvolutionStatusResponse>(`${BASE}/integracoes/whatsapp/status`, payload, token)
  },
  qrcodeWhatsAppEvolution(
    token: string,
    payload: { base_url?: string; api_key?: string; instance_name?: string },
  ) {
    return httpClient.post<EvolutionQrCodeResponse>(`${BASE}/integracoes/whatsapp/qrcode`, payload, token)
  },
  testarMensagemWhatsApp(
    token: string,
    payload: { base_url?: string; api_key?: string; instance_name?: string; numero?: string; mensagem?: string },
  ) {
    return httpClient.post<EvolutionActionResponse>(`${BASE}/integracoes/whatsapp/testar-mensagem`, payload, token)
  },
  desconectarWhatsAppEvolution(
    token: string,
    payload: { base_url?: string; api_key?: string; instance_name?: string },
  ) {
    return httpClient.post<EvolutionActionResponse>(`${BASE}/integracoes/whatsapp/desconectar`, payload, token)
  },

  getAlertasWhatsApp(token: string) {
    return httpClient.get<AlertasWhatsAppRegras>(`${BASE}/alertas-whatsapp`, token)
  },
  saveAlertasWhatsApp(token: string, payload: AlertasWhatsAppRegras) {
    return httpClient.put<AlertasWhatsAppRegras>(`${BASE}/alertas-whatsapp`, payload, token)
  },
  testarAlertaWhatsApp(token: string, tipo: AlertaWhatsAppTipo) {
    return httpClient.post<AlertaWhatsAppTesteResponse>(`${BASE}/alertas-whatsapp/testar`, { tipo }, token)
  },
  previaResumoSemanal(token: string) {
    return httpClient.post<AlertaWhatsAppTesteResponse>(
      `${BASE}/alertas-whatsapp/resumo-semanal`,
      { apenas_previa: true },
      token,
    )
  },

  getWhatsAppBot(token: string) {
    return httpClient.get<WhatsAppBotConfig>(`${BASE}/whatsapp-bot`, token)
  },
  saveWhatsAppBot(
    token: string,
    payload: Partial<WhatsAppBotConfig> & { regenerar_secret?: boolean },
  ) {
    return httpClient.put<WhatsAppBotConfig>(`${BASE}/whatsapp-bot`, payload, token)
  },
  configurarWebhookWhatsAppBot(
    token: string,
    payload: Partial<WhatsAppBotConfig> & { base_url?: string; api_key?: string; instance_name?: string },
  ) {
    return httpClient.post<WhatsAppBotWebhookResponse>(
      `${BASE}/whatsapp-bot/configurar-webhook`,
      payload,
      token,
    )
  },
}
