import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  BarChart3,
  Bot,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  Eye,
  Loader2,
  MessageCircle,
  Plug,
  Save,
  Send,
} from 'lucide-react'
import { configuracoesService } from '@/features/configuracoes/services/configuracoesService'
import type {
  AlertasWhatsAppRegras,
  AlertaWhatsAppTipo,
} from '@/shared/types/configuracao'
import { getErrorMessage } from '@/shared/utils/error'

interface AlertasWhatsAppPanelProps {
  token: string
  onOpenIntegracoes?: () => void
}

const DEFAULT_REGRAS: AlertasWhatsAppRegras = {
  compra_alta: {
    ativo: true,
    valor_minimo: 1000,
    enviar_whatsapp: true,
    enviar_n8n: false,
  },
  meta_categoria: {
    ativo: true,
    percentual_atencao: 80,
    alertar_estouro: true,
    enviar_whatsapp: true,
    enviar_n8n: false,
  },
  anomalia: {
    ativo: true,
    detectar_duplicidade: true,
    detectar_fora_padrao: true,
    multiplicador_media: 2.0,
    enviar_whatsapp: true,
    enviar_n8n: false,
  },
  resumo_semanal: {
    ativo: true,
    dia_semana: 'domingo',
    horario: '20:00',
    incluir_top_categorias: true,
    incluir_contas_proximas: true,
    enviar_whatsapp: true,
    enviar_n8n: false,
  },
}

export function AlertasWhatsAppPanel({ token, onOpenIntegracoes }: AlertasWhatsAppPanelProps) {
  const [regras, setRegras] = useState<AlertasWhatsAppRegras>(DEFAULT_REGRAS)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [testingTipo, setTestingTipo] = useState<AlertaWhatsAppTipo | null>(null)
  const [loadingPrevia, setLoadingPrevia] = useState(false)
  const [previaResumo, setPreviaResumo] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<{ tipo: 'sucesso' | 'erro'; texto: string } | null>(null)

  useEffect(() => {
    let active = true
    const load = async () => {
      setLoading(true)
      try {
        const data = await configuracoesService.getAlertasWhatsApp(token)
        if (active) setRegras(data)
      } catch (err) {
        if (active) {
          setFeedback({
            tipo: 'erro',
            texto: getErrorMessage(err, 'Erro ao carregar regras de alertas WhatsApp.'),
          })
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

  const handleSalvar = async () => {
    setSaving(true)
    setFeedback(null)
    try {
      const updated = await configuracoesService.saveAlertasWhatsApp(token, regras)
      setRegras(updated)
      setFeedback({
        tipo: 'sucesso',
        texto: 'Regras dos alertas inteligentes salvas com sucesso!',
      })
    } catch (err) {
      setFeedback({
        tipo: 'erro',
        texto: getErrorMessage(err, 'Não foi possível salvar as regras de alertas.'),
      })
    } finally {
      setSaving(false)
    }
  }

  const handleTestar = async (tipo: AlertaWhatsAppTipo, label: string) => {
    setTestingTipo(tipo)
    setFeedback(null)
    try {
      await configuracoesService.saveAlertasWhatsApp(token, regras)
      const res = await configuracoesService.testarAlertaWhatsApp(token, tipo)
      if (res.ok) {
        setFeedback({
          tipo: 'sucesso',
          texto: `Alerta "${label}" enviado com sucesso! Confira seu WhatsApp.`,
        })
      } else {
        const detalheWpp = res.resultado?.whatsapp?.erro
        const detalheN8n = res.resultado?.n8n?.erro
        setFeedback({
          tipo: 'erro',
          texto:
            detalheWpp ||
            detalheN8n ||
            res.erro ||
            `Não foi possível enviar o teste de "${label}". Verifique a conexão na aba Integrações.`,
        })
      }
    } catch (err) {
      setFeedback({
        tipo: 'erro',
        texto: getErrorMessage(err, `Erro ao testar alerta "${label}".`),
      })
    } finally {
      setTestingTipo(null)
    }
  }

  const handleVerPrevia = async () => {
    setLoadingPrevia(true)
    setFeedback(null)
    try {
      await configuracoesService.saveAlertasWhatsApp(token, regras)
      const res = await configuracoesService.previaResumoSemanal(token)
      setPreviaResumo(res.mensagem_previa || 'Sem dados para prévia.')
    } catch (err) {
      setFeedback({
        tipo: 'erro',
        texto: getErrorMessage(err, 'Erro ao gerar prévia do resumo semanal.'),
      })
    } finally {
      setLoadingPrevia(false)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] py-10 text-sm text-[var(--color-muted)]">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        Carregando regras de alertas WhatsApp...
      </div>
    )
  }

  return (
    <div className="space-y-5">
      {/* Cabeçalho da Seção */}
      <div className="flex flex-col gap-3 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
            <MessageCircle className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-[var(--color-text)]">
              Alertas Inteligentes no WhatsApp & n8n
            </h3>
            <p className="text-xs text-[var(--color-muted)]">
              Personalize quando e como cada alerta financeiro deve ser enviado automaticamente para o seu WhatsApp.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenIntegracoes && (
            <button
              type="button"
              onClick={onOpenIntegracoes}
              className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
            >
              <Plug className="h-3.5 w-3.5 text-emerald-600" />
              Configurar Evolution / n8n
            </button>
          )}
          <button
            type="button"
            onClick={handleSalvar}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--color-primary)] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:opacity-90 disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            {saving ? 'Salvando...' : 'Salvar Regras'}
          </button>
        </div>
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

      {/* Grid dos 4 Alertas */}
      <div className="grid gap-4 lg:grid-cols-2">
        {/* =============================================================== */}
        {/* ALERTA #4: COMPRA DE VALOR ALTO */}
        {/* =============================================================== */}
        <article className="flex flex-col justify-between rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-5 space-y-4">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
                  <CreditCard className="h-4 w-4" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-[var(--color-text)]">Compra de Valor Alto</h4>
                  <p className="text-xs text-[var(--color-muted)]">
                    Disparo imediato ao lançar uma despesa acima do valor limite.
                  </p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={regras.compra_alta.ativo}
                onChange={(e) =>
                  setRegras((prev) => ({
                    ...prev,
                    compra_alta: { ...prev.compra_alta, ativo: e.target.checked },
                  }))
                }
                className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                title="Ativar alerta"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--color-muted)]">
                Alertar despesas a partir de (R$)
              </label>
              <input
                type="number"
                min={0}
                step="50"
                value={regras.compra_alta.valor_minimo}
                onChange={(e) =>
                  setRegras((prev) => ({
                    ...prev,
                    compra_alta: { ...prev.compra_alta, valor_minimo: Number(e.target.value) || 0 },
                  }))
                }
                className="mt-1 w-full max-w-[200px] rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border)] pt-3">
            <div className="flex items-center gap-3 text-xs text-slate-600">
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={regras.compra_alta.enviar_whatsapp}
                  onChange={(e) =>
                    setRegras((prev) => ({
                      ...prev,
                      compra_alta: { ...prev.compra_alta, enviar_whatsapp: e.target.checked },
                    }))
                  }
                  className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600"
                />
                WhatsApp
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={regras.compra_alta.enviar_n8n}
                  onChange={(e) =>
                    setRegras((prev) => ({
                      ...prev,
                      compra_alta: { ...prev.compra_alta, enviar_n8n: e.target.checked },
                    }))
                  }
                  className="h-3.5 w-3.5 rounded border-slate-300 text-orange-600"
                />
                n8n
              </label>
            </div>
            <button
              type="button"
              disabled={testingTipo !== null}
              onClick={() => handleTestar('compra_alta', 'Compra de Valor Alto')}
              className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-50"
            >
              {testingTipo === 'compra_alta' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              Testar Alerta
            </button>
          </div>
        </article>

        {/* =============================================================== */}
        {/* ALERTA #5: TETO DE GASTOS / META DE CATEGORIA */}
        {/* =============================================================== */}
        <article className="flex flex-col justify-between rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-5 space-y-4">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
                  <BarChart3 className="h-4 w-4" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-[var(--color-text)]">Teto de Gastos / Meta de Categoria</h4>
                  <p className="text-xs text-[var(--color-muted)]">
                    Avisa quando uma categoria se aproxima ou ultrapassa o orçamento mensal.
                  </p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={regras.meta_categoria.ativo}
                onChange={(e) =>
                  setRegras((prev) => ({
                    ...prev,
                    meta_categoria: { ...prev.meta_categoria, ativo: e.target.checked },
                  }))
                }
                className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                title="Ativar alerta"
              />
            </div>

            <div className="flex flex-wrap items-end gap-4">
              <div>
                <label className="block text-xs font-semibold text-[var(--color-muted)]">
                  Percentual de atenção (%)
                </label>
                <input
                  type="number"
                  min={50}
                  max={99}
                  value={regras.meta_categoria.percentual_atencao}
                  onChange={(e) =>
                    setRegras((prev) => ({
                      ...prev,
                      meta_categoria: { ...prev.meta_categoria, percentual_atencao: Number(e.target.value) || 80 },
                    }))
                  }
                  className="mt-1 w-28 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
                />
              </div>

              <label className="inline-flex cursor-pointer items-center gap-2 pb-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={regras.meta_categoria.alertar_estouro}
                  onChange={(e) =>
                    setRegras((prev) => ({
                      ...prev,
                      meta_categoria: { ...prev.meta_categoria, alertar_estouro: e.target.checked },
                    }))
                  }
                  className="h-3.5 w-3.5 rounded border-slate-300 text-amber-600"
                />
                Alertar também ao estourar 100%
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border)] pt-3">
            <div className="flex items-center gap-3 text-xs text-slate-600">
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={regras.meta_categoria.enviar_whatsapp}
                  onChange={(e) =>
                    setRegras((prev) => ({
                      ...prev,
                      meta_categoria: { ...prev.meta_categoria, enviar_whatsapp: e.target.checked },
                    }))
                  }
                  className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600"
                />
                WhatsApp
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={regras.meta_categoria.enviar_n8n}
                  onChange={(e) =>
                    setRegras((prev) => ({
                      ...prev,
                      meta_categoria: { ...prev.meta_categoria, enviar_n8n: e.target.checked },
                    }))
                  }
                  className="h-3.5 w-3.5 rounded border-slate-300 text-orange-600"
                />
                n8n
              </label>
            </div>
            <button
              type="button"
              disabled={testingTipo !== null}
              onClick={() => handleTestar('meta_categoria', 'Teto de Gastos / Meta')}
              className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-50"
            >
              {testingTipo === 'meta_categoria' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              Testar Alerta
            </button>
          </div>
        </article>

        {/* =============================================================== */}
        {/* ALERTA #6: ANOMALIAS & POSSÍVEL DUPLICIDADE */}
        {/* =============================================================== */}
        <article className="flex flex-col justify-between rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-5 space-y-4">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-purple-50 text-purple-600">
                  <Bot className="h-4 w-4" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-[var(--color-text)]">Anomalias & Possível Duplicidade</h4>
                  <p className="text-xs text-[var(--color-muted)]">
                    Detecta lançamentos duplicados e gastos muito acima da média da categoria.
                  </p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={regras.anomalia.ativo}
                onChange={(e) =>
                  setRegras((prev) => ({
                    ...prev,
                    anomalia: { ...prev.anomalia, ativo: e.target.checked },
                  }))
                }
                className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                title="Ativar alerta"
              />
            </div>

            <div className="space-y-2.5">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={regras.anomalia.detectar_duplicidade}
                  onChange={(e) =>
                    setRegras((prev) => ({
                      ...prev,
                      anomalia: { ...prev.anomalia, detectar_duplicidade: e.target.checked },
                    }))
                  }
                  className="h-3.5 w-3.5 rounded border-slate-300 text-purple-600"
                />
                Alertar possível duplicidade (mesmo valor e estabelecimento)
              </label>

              <div className="flex flex-wrap items-center gap-3">
                <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={regras.anomalia.detectar_fora_padrao}
                    onChange={(e) =>
                      setRegras((prev) => ({
                        ...prev,
                        anomalia: { ...prev.anomalia, detectar_fora_padrao: e.target.checked },
                      }))
                    }
                    className="h-3.5 w-3.5 rounded border-slate-300 text-purple-600"
                  />
                  Gasto fora do padrão acima de
                </label>
                <input
                  type="number"
                  min={1.2}
                  max={10}
                  step="0.5"
                  value={regras.anomalia.multiplicador_media}
                  onChange={(e) =>
                    setRegras((prev) => ({
                      ...prev,
                      anomalia: { ...prev.anomalia, multiplicador_media: Number(e.target.value) || 2.0 },
                    }))
                  }
                  className="w-20 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1 text-xs font-semibold text-[var(--color-text)]"
                />
                <span className="text-xs text-[var(--color-muted)]">× a média</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border)] pt-3">
            <div className="flex items-center gap-3 text-xs text-slate-600">
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={regras.anomalia.enviar_whatsapp}
                  onChange={(e) =>
                    setRegras((prev) => ({
                      ...prev,
                      anomalia: { ...prev.anomalia, enviar_whatsapp: e.target.checked },
                    }))
                  }
                  className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600"
                />
                WhatsApp
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={regras.anomalia.enviar_n8n}
                  onChange={(e) =>
                    setRegras((prev) => ({
                      ...prev,
                      anomalia: { ...prev.anomalia, enviar_n8n: e.target.checked },
                    }))
                  }
                  className="h-3.5 w-3.5 rounded border-slate-300 text-orange-600"
                />
                n8n
              </label>
            </div>
            <button
              type="button"
              disabled={testingTipo !== null}
              onClick={() => handleTestar('anomalia', 'Anomalias e Duplicidade')}
              className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-50"
            >
              {testingTipo === 'anomalia' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              Testar Alerta
            </button>
          </div>
        </article>

        {/* =============================================================== */}
        {/* ALERTA #10: RESUMO SEMANAL */}
        {/* =============================================================== */}
        <article className="flex flex-col justify-between rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-5 space-y-4">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
                  <CalendarClock className="h-4 w-4" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-[var(--color-text)]">Resumo Semanal</h4>
                  <p className="text-xs text-[var(--color-muted)]">
                    Total gasto na semana, saldo parcial do mês, top 3 categorias e contas próximas.
                  </p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={regras.resumo_semanal.ativo}
                onChange={(e) =>
                  setRegras((prev) => ({
                    ...prev,
                    resumo_semanal: { ...prev.resumo_semanal, ativo: e.target.checked },
                  }))
                }
                className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                title="Ativar alerta"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[var(--color-muted)]">Dia de envio</label>
                <select
                  value={regras.resumo_semanal.dia_semana}
                  onChange={(e) =>
                    setRegras((prev) => ({
                      ...prev,
                      resumo_semanal: {
                        ...prev.resumo_semanal,
                        dia_semana: e.target.value as 'domingo' | 'segunda',
                      },
                    }))
                  }
                  className="mt-1 w-full rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-xs font-medium text-[var(--color-text)]"
                >
                  <option value="domingo">Domingo</option>
                  <option value="segunda">Segunda-feira</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--color-muted)]">Horário</label>
                <input
                  type="time"
                  value={regras.resumo_semanal.horario}
                  onChange={(e) =>
                    setRegras((prev) => ({
                      ...prev,
                      resumo_semanal: { ...prev.resumo_semanal, horario: e.target.value },
                    }))
                  }
                  className="mt-1 w-full rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-xs font-medium text-[var(--color-text)]"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-4 text-xs font-medium text-slate-700">
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={regras.resumo_semanal.incluir_top_categorias}
                  onChange={(e) =>
                    setRegras((prev) => ({
                      ...prev,
                      resumo_semanal: { ...prev.resumo_semanal, incluir_top_categorias: e.target.checked },
                    }))
                  }
                  className="h-3.5 w-3.5 rounded border-slate-300 text-sky-600"
                />
                Incluir Top 3 Categorias
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={regras.resumo_semanal.incluir_contas_proximas}
                  onChange={(e) =>
                    setRegras((prev) => ({
                      ...prev,
                      resumo_semanal: { ...prev.resumo_semanal, incluir_contas_proximas: e.target.checked },
                    }))
                  }
                  className="h-3.5 w-3.5 rounded border-slate-300 text-sky-600"
                />
                Incluir Contas Próximas (7 dias)
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border)] pt-3">
            <div className="flex items-center gap-3 text-xs text-slate-600">
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={regras.resumo_semanal.enviar_whatsapp}
                  onChange={(e) =>
                    setRegras((prev) => ({
                      ...prev,
                      resumo_semanal: { ...prev.resumo_semanal, enviar_whatsapp: e.target.checked },
                    }))
                  }
                  className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600"
                />
                WhatsApp
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={regras.resumo_semanal.enviar_n8n}
                  onChange={(e) =>
                    setRegras((prev) => ({
                      ...prev,
                      resumo_semanal: { ...prev.resumo_semanal, enviar_n8n: e.target.checked },
                    }))
                  }
                  className="h-3.5 w-3.5 rounded border-slate-300 text-orange-600"
                />
                n8n
              </label>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={loadingPrevia}
                onClick={handleVerPrevia}
                className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50"
              >
                <Eye className="h-3.5 w-3.5" />
                Prévia
              </button>
              <button
                type="button"
                disabled={testingTipo !== null}
                onClick={() => handleTestar('resumo_semanal', 'Resumo Semanal')}
                className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-700 transition hover:bg-sky-100 disabled:opacity-50"
              >
                {testingTipo === 'resumo_semanal' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                Enviar Agora
              </button>
            </div>
          </div>
        </article>
      </div>

      {/* Prévia do Resumo Semanal */}
      {previaResumo && (
        <div className="rounded-[var(--radius-md)] border border-sky-200 bg-sky-50/50 p-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-sky-800">
              Prévia da Mensagem (Dados Reais)
            </span>
            <button
              type="button"
              onClick={() => setPreviaResumo(null)}
              className="text-xs font-medium text-sky-700 hover:underline"
            >
              Fechar
            </button>
          </div>
          <pre className="whitespace-pre-wrap rounded-lg border border-sky-100 bg-white p-3 font-sans text-xs leading-relaxed text-slate-800">
            {previaResumo}
          </pre>
        </div>
      )}
    </div>
  )
}

