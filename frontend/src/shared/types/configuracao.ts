export type AlertasConfig = {
  ligado: boolean
  email: boolean
  whatsapp: boolean
  limite: number
}

export type EmailsAlertaResponse = {
  emails: string[]
}

export type SobreSistemaConfig = {
  descricao: string
  versao: string
  usuario_logado?: string | null
  data_hora?: string | null
}

export type LimparDadosTipo =
  | 'transacoes'
  | 'milhas'
  | 'lembretes'
  | 'viagens'
  | 'documentos'
  | 'total'
  | 'seed_demo'

export type LimparDadosPayload = {
  tipo: LimparDadosTipo
  confirmacao: string
}

export type LimparDadosResponse = {
  mensagem: string
  detalhes?: Record<string, number>
}

export interface IAConfig {
  provedor_ativo: 'deepseek' | 'openai'
  deepseek_api_key: string
  deepseek_modelo: string
  openai_api_key: string
  openai_modelo: string
}

export interface IATestarPayload {
  provedor: 'deepseek' | 'openai'
  api_key?: string
  modelo?: string
}

export interface IATestarResponse {
  sucesso: boolean
  mensagem: string
  resposta?: string
  tempo_ms?: number
}

export interface N8nEventosConfig {
  nova_transacao: boolean
  alerta_vencimento: boolean
  fechamento_fatura: boolean
  anomalia_gasto: boolean
}

export interface N8nConfig {
  ativo: boolean
  webhook_url: string
  auth_tipo: 'none' | 'bearer' | 'header'
  auth_header: string
  auth_token: string
  auth_token_configurado?: boolean
  eventos: N8nEventosConfig
}

export interface EvolutionConfig {
  base_url: string
  api_key: string
  api_key_configurada?: boolean
  instance_name: string
}

export interface WhatsAppIntegracaoConfig {
  ativo: boolean
  provedor: 'evolution'
  numero_padrao: string
  evolution: EvolutionConfig
}

export interface IntegracoesConfig {
  n8n: N8nConfig
  whatsapp: WhatsAppIntegracaoConfig
}

export interface N8nTestarResponse {
  ok: boolean
  status_code?: number
  latencia_ms?: number
  resposta?: string
  mensagem?: string
  erro?: string
}

export interface EvolutionStatusResponse {
  ok: boolean
  state: string
  conectado: boolean
  instancia_existe?: boolean
  latencia_ms?: number
  mensagem?: string
  erro?: string
}

export interface EvolutionQrCodeResponse {
  ok: boolean
  conectado?: boolean
  state?: string
  instancia_criada?: boolean
  qrcode_base64?: string | null
  pairing_code?: string | null
  mensagem?: string
  erro?: string
}

export interface EvolutionActionResponse {
  ok: boolean
  status_code?: number
  latencia_ms?: number
  mensagem?: string
  erro?: string
}

export interface AlertaCompraAltaConfig {
  ativo: boolean
  valor_minimo: number
  enviar_whatsapp: boolean
  enviar_n8n: boolean
}

export interface AlertaMetaCategoriaConfig {
  ativo: boolean
  percentual_atencao: number
  alertar_estouro: boolean
  enviar_whatsapp: boolean
  enviar_n8n: boolean
}

export interface AlertaAnomaliaConfig {
  ativo: boolean
  detectar_duplicidade: boolean
  detectar_fora_padrao: boolean
  multiplicador_media: number
  enviar_whatsapp: boolean
  enviar_n8n: boolean
}

export interface AlertaResumoSemanalConfig {
  ativo: boolean
  dia_semana: 'domingo' | 'segunda'
  horario: string
  incluir_top_categorias: boolean
  incluir_contas_proximas: boolean
  enviar_whatsapp: boolean
  enviar_n8n: boolean
}

export interface AlertasWhatsAppRegras {
  compra_alta: AlertaCompraAltaConfig
  meta_categoria: AlertaMetaCategoriaConfig
  anomalia: AlertaAnomaliaConfig
  resumo_semanal: AlertaResumoSemanalConfig
}

export type AlertaWhatsAppTipo = 'compra_alta' | 'meta_categoria' | 'anomalia' | 'resumo_semanal'

export interface AlertaWhatsAppTesteResponse {
  ok: boolean
  mensagem_enviada?: string
  mensagem_previa?: string
  erro?: string
  resultado?: {
    ok: boolean
    whatsapp?: { ok: boolean; mensagem?: string; erro?: string } | null
    n8n?: { ok: boolean; mensagem?: string; erro?: string } | null
  }
}

export interface WhatsAppBotConfig {
  ativo: boolean
  webhook_secret: string
  webhook_url_completo?: string
  public_base_url: string
  numeros_autorizados: string[]
  modo_proprio_numero: boolean
  prefixo: string
}

export interface WhatsAppBotWebhookResponse {
  ok: boolean
  webhook_url_completo?: string
  mensagem?: string
  erro?: string
}
