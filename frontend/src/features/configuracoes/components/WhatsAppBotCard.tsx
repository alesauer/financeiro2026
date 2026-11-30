import { useEffect, useState } from 'react'
import {
  Bot,
  Check,
  CheckCircle2,
  Copy,
  Link2,
  Loader2,
  Save,
  ShieldCheck,
  AlertTriangle,
} from 'lucide-react'
import { configuracoesService } from '@/features/configuracoes/services/configuracoesService'
import type { EvolutionConfig, WhatsAppBotConfig } from '@/shared/types/configuracao'
import { getErrorMessage } from '@/shared/utils/error'

interface WhatsAppBotCardProps {
  token: string
  evolutionConfig: EvolutionConfig
}

const DEFAULT_BOT: WhatsAppBotConfig = {
  ativo: false,
  webhook_secret: '',
  webhook_url_completo: '',
  public_base_url: '',
  numeros_autorizados: [],
  modo_proprio_numero: false,
  prefixo: '',
}

export function WhatsAppBotCard({ token, evolutionConfig }: WhatsAppBotCardProps) {
  const [bot, setBot] = useState<WhatsAppBotConfig>(DEFAULT_BOT)
  const [numerosTexto, setNumerosTexto] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [configuringWh, setConfiguringWh] = useState(false)
  const [copied, setCopied] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; texto: string } | null>(null)

  useEffect(() => {
    let active = true
    const load = async () => {
      setLoading(true)
      try {
        const data = await configuracoesService.getWhatsAppBot(token)
        if (!active) return
        const baseFallback = data.public_base_url || window.location.origin
        setBot({ ...data, public_base_url: baseFallback })
        setNumerosTexto((data.numeros_autorizados || []).join(', '))
      } catch (err) {
        if (active) {
          setResult({ ok: false, texto: getErrorMessage(err, 'Erro ao carregar configuração do Bot.') })
        }
      } finally {
        if (active) setLoading(false)
      }
    }
    load()
    return () => {
      active = false
    }
  }, [token])

  const parseNumeros = (txt: string) =>
    txt
      .split(/[,;\n]+/)
      .map((s) => s.replace(/\D+/g, '').trim())
      .filter(Boolean)

  const handleSaveBot = async () => {
    setSaving(true)
    setResult(null)
    try {
      const updated = await configuracoesService.saveWhatsAppBot(token, {
        ativo: bot.ativo,
        public_base_url: bot.public_base_url,
        numeros_autorizados: parseNumeros(numerosTexto),
        modo_proprio_numero: bot.modo_proprio_numero,
        prefixo: bot.prefixo,
      })
      setBot(updated)
      setNumerosTexto((updated.numeros_autorizados || []).join(', '))
      setResult({ ok: true, texto: 'Configurações do Bot WhatsApp salvas com sucesso!' })
    } catch (err) {
      setResult({ ok: false, texto: getErrorMessage(err, 'Erro ao salvar configurações do Bot.') })
    } finally {
      setSaving(false)
    }
  }

  const handleConfigurarWebhook = async () => {
    setConfiguringWh(true)
    setResult(null)
    try {
      const res = await configuracoesService.configurarWebhookWhatsAppBot(token, {
        ativo: true,
        public_base_url: bot.public_base_url,
        numeros_autorizados: parseNumeros(numerosTexto),
        modo_proprio_numero: bot.modo_proprio_numero,
        prefixo: bot.prefixo,
        base_url: evolutionConfig.base_url,
        api_key: evolutionConfig.api_key,
        instance_name: evolutionConfig.instance_name,
      })
      if (res.ok) {
        setBot((prev) => ({
          ...prev,
          ativo: true,
          webhook_url_completo: res.webhook_url_completo || prev.webhook_url_completo,
        }))
        setResult({
          ok: true,
          texto: res.mensagem || 'Webhook configurado com sucesso na Evolution API!',
        })
      } else {
        setResult({ ok: false, texto: res.erro || 'Não foi possível configurar o webhook na Evolution API.' })
      }
    } catch (err) {
      setResult({ ok: false, texto: getErrorMessage(err, 'Erro ao configurar webhook na Evolution API.') })
    } finally {
      setConfiguringWh(false)
    }
  }

  const webhookDisplay =
    bot.webhook_url_completo ||
    `${(bot.public_base_url || window.location.origin).replace(/\/$/, '')}/api/webhooks/whatsapp/${bot.webhook_secret}`

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(webhookDisplay)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // ignore
    }
  }

  if (loading) return null

  return (
    <div className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border)] pb-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
            <Bot className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h4 className="text-sm font-bold text-[var(--color-text)]">
                Bot Financeiro no WhatsApp (Consultas com IA)
              </h4>
              <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-700 border border-sky-200">
                Fase 1
              </span>
            </div>
            <p className="text-xs text-[var(--color-muted)]">
              Converse pelo WhatsApp com o Assistente de IA sobre seus gastos, faturas do cartão, metas e investimentos.
            </p>
          </div>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-[var(--color-text)]">
          <input
            type="checkbox"
            checked={bot.ativo}
            onChange={(e) => setBot((prev) => ({ ...prev, ativo: e.target.checked }))}
            className="h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
          />
          Ativar Bot
        </label>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <label className="block text-xs font-semibold text-[var(--color-muted)]">
            URL do Servidor Maluki (acessível pela Evolution API) *
          </label>
          <input
            type="url"
            value={bot.public_base_url}
            onChange={(e) => setBot((prev) => ({ ...prev, public_base_url: e.target.value }))}
            placeholder="https://financas.seudominio.com"
            className="mt-1 w-full rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
          />
          <span className="mt-1 block text-[11px] text-[var(--color-muted)]">
            Se Evolution e backend estiverem no mesmo Docker, pode usar a URL pública HTTPS ou o endereço interno.
          </span>
        </div>

        <div>
          <label className="block text-xs font-semibold text-[var(--color-muted)]">
            Números Autorizados (Whitelist de Segurança) *
          </label>
          <input
            type="text"
            value={numerosTexto}
            onChange={(e) => setNumerosTexto(e.target.value)}
            placeholder="Ex: 5531999999999 (separe vários com vírgula)"
            className="mt-1 w-full rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
          />
          <span className="mt-1 flex items-center gap-1 text-[11px] text-emerald-700">
            <ShieldCheck className="h-3 w-3" />
            Grupos e números fora desta lista são ignorados automaticamente.
          </span>
        </div>

        <div className="md:col-span-2 flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={bot.modo_proprio_numero}
              onChange={(e) =>
                setBot((prev) => ({
                  ...prev,
                  modo_proprio_numero: e.target.checked,
                  prefixo: e.target.checked && !prev.prefixo ? '/' : prev.prefixo,
                }))
              }
              className="h-3.5 w-3.5 rounded border-slate-300 text-sky-600"
            />
            Usar no meu próprio número (chat &ldquo;Você&rdquo; com prefixo obrigatório para evitar loop)
          </label>

          <div className="flex items-center gap-2">
            <label className="text-xs font-semibold text-slate-600">Prefixo opcional:</label>
            <input
              type="text"
              maxLength={5}
              value={bot.prefixo}
              onChange={(e) => setBot((prev) => ({ ...prev, prefixo: e.target.value }))}
              placeholder={bot.modo_proprio_numero ? '/' : 'Nenhum'}
              className="w-20 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-mono text-slate-800"
            />
          </div>
        </div>

        {/* URL do Webhook gerada */}
        <div className="md:col-span-2">
          <label className="block text-xs font-semibold text-[var(--color-muted)]">
            Endpoint Webhook do Bot (protegido por token secreto)
          </label>
          <div className="mt-1 flex items-center gap-2">
            <input
              type="text"
              readOnly
              value={webhookDisplay}
              className="w-full rounded-[var(--radius-sm)] border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-700"
            />
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex shrink-0 items-center gap-1 rounded-[var(--radius-sm)] border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copiado' : 'Copiar'}
            </button>
          </div>
        </div>
      </div>

      {/* Ações */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleConfigurarWebhook}
          disabled={configuringWh}
          className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-sky-700 disabled:opacity-50"
        >
          {configuringWh ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Link2 className="h-3.5 w-3.5" />}
          {configuringWh ? 'Configurando...' : 'Configurar Webhook na Evolution (1 clique)'}
        </button>

        <button
          type="button"
          onClick={handleSaveBot}
          disabled={saving}
          className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50"
        >
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
          Salvar Bot
        </button>
      </div>

      {result && (
        <div
          className={`flex items-center gap-2 rounded-[var(--radius-sm)] border p-3 text-xs font-medium ${
            result.ok
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          {result.ok ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
          )}
          <span>{result.texto}</span>
        </div>
      )}

      {/* Exemplos de perguntas */}
      <div className="rounded-xl border border-sky-100 bg-sky-50/50 p-3.5 text-xs text-sky-900">
        <p className="font-semibold mb-1.5">Exemplos do que você pode perguntar no WhatsApp:</p>
        <div className="flex flex-wrap gap-1.5 text-[11px]">
          {[
            'Quanto está minha fatura do Nubank?',
            'Quanto gastei este mês?',
            'Quanto tenho investido?',
            'Quais minhas maiores despesas?',
            '/resumo',
            '/fatura',
            '/investimentos',
            '/ajuda',
          ].map((ex) => (
            <span
              key={ex}
              className="rounded-full border border-sky-200 bg-white px-2.5 py-0.5 font-medium text-sky-800"
            >
              {ex}
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}
