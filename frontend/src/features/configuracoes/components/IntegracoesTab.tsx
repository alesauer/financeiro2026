import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  LogOut,
  MessageCircle,
  Plug,
  QrCode,
  RefreshCw,
  Save,
  Send,
  Webhook,
  Wifi,
  WifiOff,
} from 'lucide-react'
import { configuracoesService } from '@/features/configuracoes/services/configuracoesService'
import type {
  EvolutionStatusResponse,
  IntegracoesConfig,
  N8nTestarResponse,
} from '@/shared/types/configuracao'
import { getErrorMessage } from '@/shared/utils/error'
import { WhatsAppBotCard } from './WhatsAppBotCard'

interface IntegracoesTabProps {
  token: string
}

const DEFAULT_CONFIG: IntegracoesConfig = {
  n8n: {
    ativo: false,
    webhook_url: '',
    auth_tipo: 'none',
    auth_header: 'X-API-Key',
    auth_token: '',
    eventos: {
      nova_transacao: true,
      alerta_vencimento: true,
      fechamento_fatura: true,
      anomalia_gasto: false,
    },
  },
  whatsapp: {
    ativo: false,
    provedor: 'evolution',
    numero_padrao: '',
    evolution: {
      base_url: '',
      api_key: '',
      instance_name: 'maluki-financeiro',
    },
  },
}

export function IntegracoesTab({ token }: IntegracoesTabProps) {
  const [config, setConfig] = useState<IntegracoesConfig>(DEFAULT_CONFIG)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState<{ tipo: 'sucesso' | 'erro'; texto: string } | null>(null)

  // Visibilidade de segredos
  const [showN8nToken, setShowN8nToken] = useState(false)
  const [showEvoKey, setShowEvoKey] = useState(false)

  // Estado de teste n8n
  const [testingN8n, setTestingN8n] = useState(false)
  const [n8nResult, setN8nResult] = useState<N8nTestarResponse | null>(null)

  // Estado Evolution / WhatsApp
  const [checkingStatus, setCheckingStatus] = useState(false)
  const [evoStatus, setEvoStatus] = useState<EvolutionStatusResponse | null>(null)
  const [loadingQr, setLoadingQr] = useState(false)
  const [qrCodeBase64, setQrCodeBase64] = useState<string | null>(null)
  const [pairingCode, setPairingCode] = useState<string | null>(null)
  const [qrInfo, setQrInfo] = useState<string | null>(null)
  const [sendingTestMsg, setSendingTestMsg] = useState(false)
  const [disconnecting, setDisconnecting] = useState(false)
  const [wppResult, setWppResult] = useState<{ ok: boolean; texto: string } | null>(null)

  const pollingRef = useRef<number | null>(null)

  const stopPolling = () => {
    if (pollingRef.current !== null) {
      window.clearInterval(pollingRef.current)
      pollingRef.current = null
    }
  }

  useEffect(() => {
    let active = true
    const load = async () => {
      setLoading(true)
      try {
        const data = await configuracoesService.getIntegracoes(token)
        if (active) setConfig(data)
      } catch (err) {
        if (active) {
          setFeedback({
            tipo: 'erro',
            texto: getErrorMessage(err, 'Erro ao carregar configurações de integrações.'),
          })
        }
      } finally {
        if (active) setLoading(false)
      }
    }
    load()
    return () => {
      active = false
      stopPolling()
    }
  }, [token])

  // Polling automático enquanto o QR Code estiver visível na tela
  useEffect(() => {
    stopPolling()
    if (!qrCodeBase64 && !pairingCode) return

    pollingRef.current = window.setInterval(async () => {
      try {
        const res = await configuracoesService.statusWhatsAppEvolution(token, {
          base_url: config.whatsapp.evolution.base_url,
          api_key: config.whatsapp.evolution.api_key,
          instance_name: config.whatsapp.evolution.instance_name,
        })
        setEvoStatus(res)
        if (res.conectado) {
          setQrCodeBase64(null)
          setPairingCode(null)
          setQrInfo(null)
          setWppResult({ ok: true, texto: 'WhatsApp conectado com sucesso via Evolution API!' })
          stopPolling()
        }
      } catch {
        // Silencioso durante polling
      }
    }, 4500)

    return () => stopPolling()
  }, [
    qrCodeBase64,
    pairingCode,
    token,
    config.whatsapp.evolution.base_url,
    config.whatsapp.evolution.api_key,
    config.whatsapp.evolution.instance_name,
  ])

  const handleSave = async () => {
    setSaving(true)
    setFeedback(null)
    try {
      const updated = await configuracoesService.saveIntegracoes(token, config)
      setConfig(updated)
      setFeedback({
        tipo: 'sucesso',
        texto: 'Configurações de integrações (n8n e WhatsApp) salvas com sucesso!',
      })
    } catch (err) {
      setFeedback({
        tipo: 'erro',
        texto: getErrorMessage(err, 'Não foi possível salvar as configurações de integrações.'),
      })
    } finally {
      setSaving(false)
    }
  }

  const handleTestarN8n = async () => {
    setTestingN8n(true)
    setN8nResult(null)
    try {
      const res = await configuracoesService.testarN8n(token, {
        webhook_url: config.n8n.webhook_url,
        auth_tipo: config.n8n.auth_tipo,
        auth_header: config.n8n.auth_header,
        auth_token: config.n8n.auth_token,
      })
      setN8nResult(res)
    } catch (err) {
      setN8nResult({
        ok: false,
        erro: getErrorMessage(err, 'Erro ao testar webhook do n8n.'),
      })
    } finally {
      setTestingN8n(false)
    }
  }

  const handleVerificarStatusEvo = async () => {
    setCheckingStatus(true)
    setWppResult(null)
    try {
      const res = await configuracoesService.statusWhatsAppEvolution(token, {
        base_url: config.whatsapp.evolution.base_url,
        api_key: config.whatsapp.evolution.api_key,
        instance_name: config.whatsapp.evolution.instance_name,
      })
      setEvoStatus(res)
      if (!res.ok && res.erro) {
        setWppResult({ ok: false, texto: res.erro })
      } else if (res.mensagem) {
        setWppResult({ ok: res.conectado, texto: res.mensagem })
      }
    } catch (err) {
      setWppResult({
        ok: false,
        texto: getErrorMessage(err, 'Não foi possível verificar o status da Evolution API.'),
      })
    } finally {
      setCheckingStatus(false)
    }
  }

  const handleGerarQrCode = async () => {
    setLoadingQr(true)
    setWppResult(null)
    setQrInfo(null)
    try {
      // Salva antes para garantir credenciais persistidas
      await configuracoesService.saveIntegracoes(token, config)
      const res = await configuracoesService.qrcodeWhatsAppEvolution(token, {
        base_url: config.whatsapp.evolution.base_url,
        api_key: config.whatsapp.evolution.api_key,
        instance_name: config.whatsapp.evolution.instance_name,
      })
      if (!res.ok) {
        setWppResult({ ok: false, texto: res.erro || 'Não foi possível gerar o QR Code.' })
        setQrCodeBase64(null)
        setPairingCode(null)
        return
      }
      if (res.conectado) {
        setQrCodeBase64(null)
        setPairingCode(null)
        setEvoStatus({ ok: true, state: 'open', conectado: true })
        setWppResult({ ok: true, texto: res.mensagem || 'WhatsApp já está conectado!' })
        return
      }
      setQrCodeBase64(res.qrcode_base64 ?? null)
      setPairingCode(res.pairing_code ?? null)
      setQrInfo(res.mensagem || 'Escaneie o QR Code no WhatsApp → Aparelhos conectados.')
      setEvoStatus({ ok: true, state: 'connecting', conectado: false })
    } catch (err) {
      setWppResult({
        ok: false,
        texto: getErrorMessage(err, 'Erro ao conectar instância na Evolution API.'),
      })
    } finally {
      setLoadingQr(false)
    }
  }

  const handleEnviarTesteWhatsApp = async () => {
    setSendingTestMsg(true)
    setWppResult(null)
    try {
      const res = await configuracoesService.testarMensagemWhatsApp(token, {
        base_url: config.whatsapp.evolution.base_url,
        api_key: config.whatsapp.evolution.api_key,
        instance_name: config.whatsapp.evolution.instance_name,
        numero: config.whatsapp.numero_padrao,
      })
      if (res.ok) {
        setWppResult({ ok: true, texto: res.mensagem || 'Mensagem de teste enviada com sucesso!' })
      } else {
        setWppResult({ ok: false, texto: res.erro || 'Falha ao enviar mensagem de teste.' })
      }
    } catch (err) {
      setWppResult({
        ok: false,
        texto: getErrorMessage(err, 'Erro ao enviar mensagem de teste.'),
      })
    } finally {
      setSendingTestMsg(false)
    }
  }

  const handleDesconectar = async () => {
    if (!confirm('Deseja desconectar a sessão atual do WhatsApp na Evolution API?')) return
    setDisconnecting(true)
    setWppResult(null)
    try {
      const res = await configuracoesService.desconectarWhatsAppEvolution(token, {
        base_url: config.whatsapp.evolution.base_url,
        api_key: config.whatsapp.evolution.api_key,
        instance_name: config.whatsapp.evolution.instance_name,
      })
      if (res.ok) {
        setEvoStatus({ ok: true, state: 'close', conectado: false })
        setQrCodeBase64(null)
        setPairingCode(null)
        setWppResult({ ok: true, texto: res.mensagem || 'WhatsApp desconectado.' })
      } else {
        setWppResult({ ok: false, texto: res.erro || 'Erro ao desconectar.' })
      }
    } catch (err) {
      setWppResult({ ok: false, texto: getErrorMessage(err, 'Erro ao desconectar instância.') })
    } finally {
      setDisconnecting(false)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12 text-sm text-[var(--color-muted)]">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        Carregando integrações...
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Cabeçalho + Salvar Geral */}
      <div className="flex flex-col gap-3 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-600">
            <Plug className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-[var(--color-text)]">
              Integrações Externas (n8n & WhatsApp)
            </h3>
            <p className="text-xs text-[var(--color-muted)]">
              Conecte o Maluki Organiza a fluxos do n8n e ao seu WhatsApp via Evolution API de forma simples.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="inline-flex items-center justify-center gap-2 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:opacity-90 disabled:opacity-50"
        >
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
          {saving ? 'Salvando...' : 'Salvar Integrações'}
        </button>
      </div>

      {feedback && (
        <div
          className={`flex items-center gap-2 rounded-[var(--radius-sm)] border p-3 text-sm ${
            feedback.tipo === 'sucesso'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          {feedback.tipo === 'sucesso' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
          )}
          <span>{feedback.texto}</span>
        </div>
      )}

      {/* ================================================================= */}
      {/* CARD 1: WHATSAPP VIA EVOLUTION API */}
      {/* ================================================================= */}
      <div className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border)] pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <MessageCircle className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h4 className="text-sm font-bold text-[var(--color-text)]">WhatsApp (Evolution API)</h4>
                {evoStatus?.conectado ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 border border-emerald-200">
                    <Wifi className="h-3 w-3" /> Conectado
                  </span>
                ) : evoStatus?.state === 'connecting' ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 border border-amber-200">
                    <QrCode className="h-3 w-3" /> Aguardando QR Code
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 border border-slate-200">
                    <WifiOff className="h-3 w-3" /> Desconectado
                  </span>
                )}
              </div>
              <p className="text-xs text-[var(--color-muted)]">
                Configure sua Evolution API, escaneie o QR Code direto por aqui e envie alertas/testes no WhatsApp.
              </p>
            </div>
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-[var(--color-text)]">
            <input
              type="checkbox"
              checked={config.whatsapp.ativo}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  whatsapp: { ...prev.whatsapp, ativo: e.target.checked },
                }))
              }
              className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
            />
            Ativar WhatsApp
          </label>
        </div>

        {/* Campos Evolution API */}
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold text-[var(--color-muted)]">
              Provedor WhatsApp
            </label>
            <select
              value={config.whatsapp.provedor}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  whatsapp: { ...prev.whatsapp, provedor: e.target.value as 'evolution' },
                }))
              }
              className="mt-1 w-full rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
            >
              <option value="evolution">Evolution API (QR Code / Baileys)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--color-muted)]">
              Nome da Instância *
            </label>
            <input
              type="text"
              value={config.whatsapp.evolution.instance_name}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  whatsapp: {
                    ...prev.whatsapp,
                    evolution: { ...prev.whatsapp.evolution, instance_name: e.target.value },
                  },
                }))
              }
              placeholder="Ex: maluki-financeiro"
              className="mt-1 w-full rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--color-muted)]">
              URL do Servidor Evolution API *
            </label>
            <input
              type="url"
              value={config.whatsapp.evolution.base_url}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  whatsapp: {
                    ...prev.whatsapp,
                    evolution: { ...prev.whatsapp.evolution, base_url: e.target.value },
                  },
                }))
              }
              placeholder="https://evo.seudominio.com"
              className="mt-1 w-full rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--color-muted)]">
              API Key (Global ou da Instância) *
            </label>
            <div className="relative mt-1">
              <input
                type={showEvoKey ? 'text' : 'password'}
                value={config.whatsapp.evolution.api_key}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    whatsapp: {
                      ...prev.whatsapp,
                      evolution: { ...prev.whatsapp.evolution, api_key: e.target.value },
                    },
                  }))
                }
                placeholder="Cole sua apikey da Evolution API"
                className="w-full rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] py-2 pl-3 pr-10 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowEvoKey((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--color-muted)] hover:text-[var(--color-text)]"
                title={showEvoKey ? 'Ocultar' : 'Mostrar'}
              >
                {showEvoKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-[var(--color-muted)]">
              Número Padrão de WhatsApp (para alertas e mensagem de teste)
            </label>
            <input
              type="text"
              value={config.whatsapp.numero_padrao}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  whatsapp: { ...prev.whatsapp, numero_padrao: e.target.value },
                }))
              }
              placeholder="Ex: 5531999999999 (DDI + DDD + Número, somente dígitos)"
              className="mt-1 w-full max-w-md rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
            />
          </div>
        </div>

        {/* Barra de Ações Rápidas Evolution */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={handleGerarQrCode}
            disabled={loadingQr}
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-50"
          >
            {loadingQr ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <QrCode className="h-3.5 w-3.5" />}
            {loadingQr ? 'Gerando QR Code...' : 'Conectar / Gerar QR Code'}
          </button>

          <button
            type="button"
            onClick={handleVerificarStatusEvo}
            disabled={checkingStatus}
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${checkingStatus ? 'animate-spin' : ''}`} />
            Verificar Status
          </button>

          <button
            type="button"
            onClick={handleEnviarTesteWhatsApp}
            disabled={sendingTestMsg}
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-50"
          >
            {sendingTestMsg ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            {sendingTestMsg ? 'Enviando...' : 'Enviar Mensagem de Teste'}
          </button>

          {evoStatus?.conectado && (
            <button
              type="button"
              onClick={handleDesconectar}
              disabled={disconnecting}
              className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50"
            >
              <LogOut className="h-3.5 w-3.5" />
              Desconectar
            </button>
          )}
        </div>

        {/* Painel do QR Code ao vivo */}
        {(qrCodeBase64 || pairingCode) && (
          <div className="flex flex-col items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-5 text-center sm:flex-row sm:text-left">
            {qrCodeBase64 && (
              <img
                src={qrCodeBase64}
                alt="QR Code WhatsApp Evolution API"
                className="h-48 w-48 rounded-lg border border-emerald-200 bg-white p-2 shadow-xs"
              />
            )}
            <div className="space-y-2">
              <p className="text-sm font-bold text-emerald-900">Escaneie com o seu WhatsApp</p>
              <p className="text-xs text-emerald-800">
                {qrInfo || 'Abra o WhatsApp no celular → Aparelhos conectados → Conectar aparelho.'}
              </p>
              {pairingCode && (
                <div className="inline-block rounded-lg border border-emerald-300 bg-white px-3 py-1.5 font-mono text-sm font-bold tracking-widest text-emerald-800">
                  Código: {pairingCode}
                </div>
              )}
              <p className="flex items-center justify-center gap-1.5 text-[11px] text-emerald-700 sm:justify-start">
                <Loader2 className="h-3 w-3 animate-spin" />
                Verificando conexão automaticamente...
              </p>
            </div>
          </div>
        )}

        {wppResult && (
          <div
            className={`rounded-[var(--radius-sm)] border p-3 text-xs font-medium ${
              wppResult.ok
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-rose-200 bg-rose-50 text-rose-800'
            }`}
          >
            {wppResult.texto}
          </div>
        )}
      </div>

      {/* ================================================================= */}
      {/* CARD 2: BOT CONVERSACIONAL NO WHATSAPP (FASE 1) */}
      {/* ================================================================= */}
      <WhatsAppBotCard token={token} evolutionConfig={config.whatsapp.evolution} />

      {/* ================================================================= */}
      {/* CARD 3: INTEGRAÇÃO VIA N8N (WEBHOOKS) */}
      {/* ================================================================= */}
      <div className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border)] pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-orange-50 text-orange-600">
              <Webhook className="h-5 w-5" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-[var(--color-text)]">Automação via n8n (Webhook)</h4>
              <p className="text-xs text-[var(--color-muted)]">
                Dispare eventos financeiros em tempo real para seus fluxos do n8n via HTTP POST.
              </p>
            </div>
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-[var(--color-text)]">
            <input
              type="checkbox"
              checked={config.n8n.ativo}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  n8n: { ...prev.n8n, ativo: e.target.checked },
                }))
              }
              className="h-4 w-4 rounded border-slate-300 text-orange-600 focus:ring-orange-500"
            />
            Ativar n8n
          </label>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-[var(--color-muted)]">
              URL do Webhook n8n *
            </label>
            <input
              type="url"
              value={config.n8n.webhook_url}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  n8n: { ...prev.n8n, webhook_url: e.target.value },
                }))
              }
              placeholder="https://n8n.seudominio.com/webhook/maluki-financeiro"
              className="mt-1 w-full rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--color-muted)]">
              Tipo de Autenticação
            </label>
            <select
              value={config.n8n.auth_tipo}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  n8n: { ...prev.n8n, auth_tipo: e.target.value as 'none' | 'bearer' | 'header' },
                }))
              }
              className="mt-1 w-full rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
            >
              <option value="none">Sem autenticação</option>
              <option value="bearer">Bearer Token (Authorization)</option>
              <option value="header">Header Customizado (ex: X-API-Key)</option>
            </select>
          </div>

          {config.n8n.auth_tipo === 'header' && (
            <div>
              <label className="block text-xs font-semibold text-[var(--color-muted)]">
                Nome do Header
              </label>
              <input
                type="text"
                value={config.n8n.auth_header}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    n8n: { ...prev.n8n, auth_header: e.target.value },
                  }))
                }
                placeholder="X-API-Key"
                className="mt-1 w-full rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
              />
            </div>
          )}

          {config.n8n.auth_tipo !== 'none' && (
            <div className={config.n8n.auth_tipo === 'bearer' ? '' : 'md:col-span-2'}>
              <label className="block text-xs font-semibold text-[var(--color-muted)]">
                Token / Chave Secreta
              </label>
              <div className="relative mt-1">
                <input
                  type={showN8nToken ? 'text' : 'password'}
                  value={config.n8n.auth_token}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      n8n: { ...prev.n8n, auth_token: e.target.value },
                    }))
                  }
                  placeholder="Informe o token de autenticação do n8n"
                  className="w-full rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] py-2 pl-3 pr-10 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowN8nToken((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--color-muted)] hover:text-[var(--color-text)]"
                >
                  {showN8nToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Eventos que disparam o webhook */}
        <div>
          <span className="block text-xs font-semibold text-[var(--color-muted)] mb-2">
            Eventos habilitados para disparo
          </span>
          <div className="grid gap-2 sm:grid-cols-2">
            {[
              { key: 'nova_transacao', label: 'Nova transação registrada' },
              { key: 'alerta_vencimento', label: 'Alertas de vencimento / lembretes' },
              { key: 'fechamento_fatura', label: 'Fechamento de fatura de cartão' },
              { key: 'anomalia_gasto', label: 'Anomalias e limite de gastos' },
            ].map((ev) => {
              const k = ev.key as keyof IntegracoesConfig['n8n']['eventos']
              return (
                <label
                  key={ev.key}
                  className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100/70"
                >
                  <input
                    type="checkbox"
                    checked={config.n8n.eventos[k]}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        n8n: {
                          ...prev.n8n,
                          eventos: { ...prev.n8n.eventos, [k]: e.target.checked },
                        },
                      }))
                    }
                    className="h-3.5 w-3.5 rounded border-slate-300 text-orange-600 focus:ring-orange-500"
                  />
                  <span>{ev.label}</span>
                </label>
              )
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleTestarN8n}
            disabled={testingN8n}
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-orange-200 bg-orange-50 px-3.5 py-2 text-xs font-semibold text-orange-700 transition hover:bg-orange-100 disabled:opacity-50"
          >
            {testingN8n ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            {testingN8n ? 'Testando Webhook...' : 'Testar Webhook n8n'}
          </button>
        </div>

        {n8nResult && (
          <div
            className={`rounded-[var(--radius-sm)] border p-3 text-xs font-medium ${
              n8nResult.ok
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-rose-200 bg-rose-50 text-rose-800'
            }`}
          >
            {n8nResult.ok ? n8nResult.mensagem : n8nResult.erro || n8nResult.mensagem}
          </div>
        )}
      </div>
    </div>
  )
}

