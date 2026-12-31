import { useCallback, useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  AlertCircle,
  ArrowDown,
  ArrowDownRight,
  ArrowLeft,
  ArrowUp,
  ArrowUpDown,
  Calendar,
  CheckCircle2,
  Clock,
  Edit2,
  PieChart as PieIcon,
  RefreshCw,
  Search,
  ShieldCheck,
  Tag,
  Trash2,
  X,
} from 'lucide-react'

import { useAuth } from '@/app/providers/AuthProvider'
import { categoriasService } from '@/features/categorias/services/categoriasService'
import { ConfirmarRetroativoModal } from '@/features/transacoes/components/ConfirmarRetroativoModal'
import { transacoesService } from '@/features/transacoes/services/transacoesService'
import { BankCardIcon } from '@/shared/components/BankCardIcon'
import { MerchantAvatar } from '@/shared/components/MerchantAvatar'
import type { Categoria } from '@/shared/types/categoria'
import type { FaturaCartao, Transacao, TransacaoPayload, TransacaoStatus } from '@/shared/types/transacao'
import { formatCurrency, getCurrentMonthRange } from '@/shared/utils/date'
import { getErrorMessage } from '@/shared/utils/error'

const FATURA_CHANNEL = 'financeiro-faturas'

function notificarAtualizacaoFatura() {
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(FATURA_CHANNEL)
      ch.postMessage({ type: 'fatura-updated' })
      ch.close()
    }
  } catch {
    // Ignora caso o navegador não suporte BroadcastChannel
  }
}

export function FaturaDetalhePage() {
  const { token } = useAuth()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()

  const defaultRange = useMemo(() => getCurrentMonthRange(), [])
  const formaPagamentoId = Number(searchParams.get('forma_pagamento_id') || 0)
  const competencia = searchParams.get('competencia') || ''
  const inicio = searchParams.get('inicio') || defaultRange.firstDay
  const fim = searchParams.get('fim') || defaultRange.lastDay

  const [fatura, setFatura] = useState<FaturaCartao | null>(null)
  const [categorias, setCategorias] = useState<Categoria[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  const [busca, setBusca] = useState('')
  const [categoriaFiltro, setCategoriaFiltro] = useState('')
  const [sortField, setSortField] = useState<'data_transacao' | 'descricao' | 'categoria_nome' | 'status' | 'valor'>('data_transacao')
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc')
  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const [loadingAcao, setLoadingAcao] = useState(false)
  const [statusUpdatingId, setStatusUpdatingId] = useState<number | null>(null)

  // Modal de edição rápida de lançamento
  const [editingItem, setEditingItem] = useState<Transacao | null>(null)
  const [editForm, setEditForm] = useState<{
    descricao: string
    valor: number
    categoria_id: number
    data_transacao: string
    status: TransacaoStatus
    observacoes: string
  } | null>(null)
  const [savingEdit, setSavingEdit] = useState(false)

  const [retroativoModalOpen, setRetroativoModalOpen] = useState(false)
  const [retroativoDados, setRetroativoDados] = useState<{
    estabelecimento: string
    categoriaNome: string
    quantidade: number
    itens: Array<{ id: number; descricao: string; data_transacao: string | null; valor: number; categoria_atual: string }>
    pendingPayload: Partial<TransacaoPayload> | null
    transacaoId: number | null
  }>({
    estabelecimento: '',
    categoriaNome: '',
    quantidade: 0,
    itens: [],
    pendingPayload: null,
    transacaoId: null,
  })

  const carregarFatura = useCallback(async () => {
    if (!token || !formaPagamentoId) {
      setLoading(false)
      return
    }
    setLoading(true)
    setError(null)
    try {
      const [resp, cats] = await Promise.all([
        transacoesService.cartaoCredito(token, inicio, fim),
        categorias.length === 0 ? categoriasService.list(token) : Promise.resolve(categorias),
      ])
      if (categorias.length === 0) setCategorias(cats)

      const encontrada =
        resp.faturas.find(
          (f) => f.forma_pagamento_id === formaPagamentoId && (!competencia || f.competencia === competencia),
        ) ?? null

      setFatura(encontrada)
      if (encontrada) {
        document.title = `Fatura ${encontrada.cartao_nome} (${encontrada.data_vencimento_label}) · Maluki Organiza`
      }
    } catch (err) {
      setError(getErrorMessage(err, 'Não foi possível carregar os dados da fatura.'))
    } finally {
      setLoading(false)
    }
  }, [token, formaPagamentoId, competencia, inicio, fim, categorias])

  useEffect(() => {
    carregarFatura()
  }, [carregarFatura])

  const itensFiltrados = useMemo(() => {
    if (!fatura?.transacoes) return []
    let list = fatura.transacoes

    if (busca.trim()) {
      const q = busca.toLowerCase()
      list = list.filter(
        (t) =>
          t.descricao.toLowerCase().includes(q) ||
          (t.categoria_nome && t.categoria_nome.toLowerCase().includes(q)) ||
          t.valor.includes(q),
      )
    }

    if (categoriaFiltro) {
      list = list.filter((t) => (t.categoria_nome || 'Outros') === categoriaFiltro)
    }

    return [...list].sort((a, b) => {
      let cmp = 0
      if (sortField === 'data_transacao') {
        cmp = (a.data_transacao || '').localeCompare(b.data_transacao || '')
      } else if (sortField === 'descricao') {
        cmp = (a.descricao || '').localeCompare(b.descricao || '', 'pt-BR', { sensitivity: 'base' })
      } else if (sortField === 'categoria_nome') {
        cmp = (a.categoria_nome || '').localeCompare(b.categoria_nome || '', 'pt-BR', { sensitivity: 'base' })
      } else if (sortField === 'status') {
        cmp = (a.status || '').localeCompare(b.status || '', 'pt-BR', { sensitivity: 'base' })
      } else if (sortField === 'valor') {
        const valA = parseFloat(a.valor_parcela || a.valor || '0')
        const valB = parseFloat(b.valor_parcela || b.valor || '0')
        cmp = valA - valB
      }

      if (cmp !== 0) {
        return sortOrder === 'asc' ? cmp : -cmp
      }
      return sortOrder === 'asc' ? a.id - b.id : b.id - a.id
    })
  }, [fatura?.transacoes, busca, categoriaFiltro, sortField, sortOrder])

  const handleSort = (field: typeof sortField) => {
    if (sortField === field) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortField(field)
      setSortOrder('asc')
    }
  }

  const renderSortIcon = (field: typeof sortField) => {
    if (sortField !== field) {
      return <ArrowUpDown className="h-3.5 w-3.5 opacity-50" />
    }
    return sortOrder === 'asc' ? (
      <ArrowUp className="h-3.5 w-3.5 text-[var(--color-primary)]" />
    ) : (
      <ArrowDown className="h-3.5 w-3.5 text-[var(--color-primary)]" />
    )
  }

  const showFeedback = (msg: string) => {
    setFeedback(msg)
    setTimeout(() => setFeedback(null), 5000)
  }

  const handleFecharJanela = () => {
    window.close()
    // Fallback se o navegador bloquear window.close()
    navigate('/transacoes')
  }

  const handleToggleSelectAll = () => {
    if (selectedIds.length === itensFiltrados.length) {
      setSelectedIds([])
    } else {
      setSelectedIds(itensFiltrados.map((item) => item.id))
    }
  }

  const handleToggleSelect = (id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]))
  }

  const handleQuitarFatura = async () => {
    if (!token || !fatura) return
    const isQuitada = fatura.status_fatura === 'Pago'
    const novoStatus: 'Pago' | 'Pendente' = isQuitada ? 'Pendente' : 'Pago'

    setLoadingAcao(true)
    setError(null)
    try {
      await transacoesService.quitarFatura(token, fatura.forma_pagamento_id, fatura.competencia, novoStatus)
      notificarAtualizacaoFatura()
      await carregarFatura()
      showFeedback(novoStatus === 'Pago' ? 'Fatura marcada como paga!' : 'Fatura reaberta como pendente.')
    } catch (err) {
      setError(getErrorMessage(err, 'Erro ao atualizar status da fatura.'))
    } finally {
      setLoadingAcao(false)
    }
  }

  const handleToggleItemStatus = async (item: Transacao) => {
    if (!token || statusUpdatingId === item.id) return
    const novoStatus: TransacaoStatus = item.status === 'Pago' ? 'Pendente' : 'Pago'
    setStatusUpdatingId(item.id)
    setError(null)
    try {
      await transacoesService.update(token, item.id, { status: novoStatus })
      notificarAtualizacaoFatura()
      await carregarFatura()
    } catch (err) {
      setError(getErrorMessage(err, 'Erro ao atualizar status do lançamento.'))
    } finally {
      setStatusUpdatingId(null)
    }
  }

  const handleExcluirTransacao = async (item: Transacao) => {
    if (!token) return
    if (!window.confirm(`Deseja excluir "${item.descricao}"?`)) return
    setError(null)
    try {
      await transacoesService.remove(token, item.id)
      setSelectedIds((prev) => prev.filter((id) => id !== item.id))
      notificarAtualizacaoFatura()
      await carregarFatura()
      showFeedback(`Lançamento "${item.descricao}" excluído.`)
    } catch (err) {
      setError(getErrorMessage(err, 'Não foi possível excluir o lançamento.'))
    }
  }

  const handleExcluirLote = async () => {
    if (!token || selectedIds.length === 0) return
    if (!window.confirm(`Deseja excluir os ${selectedIds.length} lançamentos selecionados desta fatura?`)) return
    setLoadingAcao(true)
    setError(null)
    try {
      await transacoesService.removeLote(token, selectedIds)
      setSelectedIds([])
      notificarAtualizacaoFatura()
      await carregarFatura()
      showFeedback('Lançamentos selecionados excluídos com sucesso.')
    } catch (err) {
      setError(getErrorMessage(err, 'Erro ao excluir lançamentos em lote.'))
    } finally {
      setLoadingAcao(false)
    }
  }

  const abrirEdicao = (item: Transacao) => {
    setEditingItem(item)
    setEditForm({
      descricao: item.descricao,
      valor: Number(item.valor_parcela || item.valor || 0),
      categoria_id: item.categoria_id,
      data_transacao: item.data_transacao,
      status: item.status,
      observacoes: item.observacoes ?? '',
    })
  }

  const handleSalvarEdicao = async (e: FormEvent) => {
    e.preventDefault()
    if (!token || !editingItem || !editForm) return

    const payload: Partial<TransacaoPayload> = {
      descricao: editForm.descricao.trim(),
      valor: Number(editForm.valor),
      categoria_id: editForm.categoria_id,
      data_transacao: editForm.data_transacao,
      status: editForm.status,
      observacoes: editForm.observacoes.trim() || null,
    }

    setSavingEdit(true)
    setError(null)
    try {
      if (editingItem.categoria_id !== editForm.categoria_id && editForm.categoria_id) {
        try {
          const verif = await transacoesService.verificarAnterioresEstabelecimento(
            token,
            editingItem.id,
            editForm.categoria_id,
          )
          if (verif.quantidade > 0) {
            const catNova = categorias.find((c) => c.id === editForm.categoria_id)
            setRetroativoDados({
              estabelecimento: verif.estabelecimento || editForm.descricao,
              categoriaNome: catNova?.nome || 'Nova Categoria',
              quantidade: verif.quantidade,
              itens: verif.itens,
              pendingPayload: payload,
              transacaoId: editingItem.id,
            })
            setRetroativoModalOpen(true)
            setSavingEdit(false)
            return
          }
        } catch {
          // Segue com update normal se falhar a checagem prévia
        }
      }

      await transacoesService.update(token, editingItem.id, payload)
      setEditingItem(null)
      setEditForm(null)
      notificarAtualizacaoFatura()
      await carregarFatura()
      showFeedback('Lançamento atualizado com sucesso!')
    } catch (err) {
      setError(getErrorMessage(err, 'Não foi possível salvar as alterações.'))
    } finally {
      setSavingEdit(false)
    }
  }

  const categoriasDoTipo = useMemo(() => {
    if (!editingItem) return categorias
    return categorias.filter((c) => c.tipo === editingItem.tipo)
  }, [categorias, editingItem])

  if (!formaPagamentoId) {
    return (
      <div className="min-h-screen bg-[var(--color-bg)] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6 text-center space-y-4 shadow-sm">
          <AlertCircle className="h-10 w-10 text-amber-500 mx-auto" />
          <h1 className="text-lg font-bold text-[var(--color-text)]">Fatura não especificada</h1>
          <p className="text-sm text-[var(--color-muted)]">
            Abra uma fatura a partir da tela de Transações para visualizar os detalhes.
          </p>
          <button
            type="button"
            onClick={() => navigate('/transacoes')}
            className="inline-flex items-center gap-2 rounded-lg bg-[var(--color-primary)] px-4 py-2 text-sm font-semibold text-white"
          >
            <ArrowLeft className="h-4 w-4" />
            Ir para Transações
          </button>
        </div>
      </div>
    )
  }

  const isQuitada = fatura?.status_fatura === 'Pago'
  const isParcial = fatura?.status_fatura === 'Parcial'

  return (
    <div className="min-h-screen bg-[var(--color-bg)] text-[var(--color-text)]">
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 space-y-6">
        {/* Barra Superior */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleFecharJanela}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--color-text)] hover:bg-[var(--color-bg)] transition cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Fechar janela</span>
          </button>

          <button
            type="button"
            onClick={carregarFatura}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--color-text)] hover:bg-[var(--color-bg)] transition cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Atualizar</span>
          </button>
        </div>

        {error ? (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {error}
          </div>
        ) : null}

        {feedback ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
            {feedback}
          </div>
        ) : null}

        {loading && !fatura ? (
          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-12 text-center text-sm text-[var(--color-muted)]">
            Carregando detalhes da fatura...
          </div>
        ) : !fatura ? (
          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-12 text-center space-y-3">
            <p className="text-sm font-semibold text-[var(--color-text)]">
              Nenhuma fatura encontrada para este cartão no período selecionado.
            </p>
            <button
              type="button"
              onClick={handleFecharJanela}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--color-primary)] px-4 py-2 text-xs font-semibold text-white"
            >
              Voltar às Transações
            </button>
          </div>
        ) : (
          <>
            {/* Cabeçalho da Fatura */}
            <header className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 shadow-xs space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <BankCardIcon
                    icone={fatura.forma_pagamento_icone}
                    cor={fatura.forma_pagamento_cor}
                    nome={fatura.cartao_nome}
                    size="lg"
                  />
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h1 className="text-xl font-bold text-[var(--color-text)]">
                        Fatura {fatura.cartao_nome}
                      </h1>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          isQuitada
                            ? 'bg-emerald-100 text-emerald-800'
                            : isParcial
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-rose-100 text-rose-800'
                        }`}
                      >
                        {isQuitada ? (
                          <>
                            <CheckCircle2 className="h-3 w-3" /> Fatura Quitada
                          </>
                        ) : isParcial ? (
                          <>
                            <Clock className="h-3 w-3" /> Parcialmente Paga
                          </>
                        ) : (
                          <>
                            <AlertCircle className="h-3 w-3" /> Pendente de Pagamento
                          </>
                        )}
                      </span>
                      {fatura.origem_oficial ? (
                        <span className="inline-flex items-center rounded border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-700">
                          Fatura Oficial
                        </span>
                      ) : null}
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-[var(--color-muted)]">
                      <span className="flex items-center gap-1 font-medium text-[var(--color-text)]">
                        <Calendar className="h-3.5 w-3.5 text-emerald-600" />
                        Vencimento do Boleto: <strong>{fatura.data_vencimento_label}</strong>
                      </span>
                      {fatura.periodo_compras_label ? (
                        <span>
                          · Compras realizadas: <strong>{fatura.periodo_compras_label}</strong>
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={loadingAcao}
                  onClick={handleQuitarFatura}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold shadow-xs transition cursor-pointer ${
                    isQuitada
                      ? 'border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                      : 'bg-emerald-600 text-white hover:bg-emerald-700'
                  }`}
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {isQuitada ? 'Reabrir Fatura' : 'Quitar Fatura Completa'}
                </button>
              </div>

              {/* Metric Cards */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-3.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-blue-800">
                    {fatura.origem_oficial ? 'Fatura Fechada' : 'Total Gastos'}
                  </p>
                  <p className="mt-0.5 text-xl font-bold text-blue-950">{formatCurrency(fatura.total)}</p>
                  <p className="mt-0.5 text-[11px] font-medium text-blue-700">
                    {fatura.origem_oficial &&
                    fatura.total_lancamentos !== undefined &&
                    Math.abs(fatura.total_lancamentos - fatura.total) > 0.05
                      ? `Lançamentos: ${formatCurrency(fatura.total_lancamentos)}`
                      : `${fatura.qtd_compras} compras ${fatura.qtd_estornos > 0 ? `· ${fatura.qtd_estornos} estorno(s)` : ''}`}
                  </p>
                </div>

                <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-800">Já Pago</p>
                  <p className="mt-0.5 text-xl font-bold text-emerald-950">{formatCurrency(fatura.total_pagas)}</p>
                  <p className="mt-0.5 text-[11px] font-medium text-emerald-700">
                    {fatura.total_pagas > 0 ? 'Abatido da fatura' : 'Nenhum pagamento'}
                  </p>
                </div>

                <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-800">
                    Saldo a Pagar
                  </p>
                  <p className="mt-0.5 text-xl font-bold text-amber-950">
                    {formatCurrency(fatura.total_pendentes)}
                  </p>
                  <p className="mt-0.5 text-[11px] font-medium text-amber-700">
                    {fatura.total_pendentes <= 0 ? '✓ Sem pendências' : `Boleto de ${fatura.data_vencimento_label}`}
                  </p>
                </div>
              </div>

              {fatura.origem_oficial &&
              fatura.total_lancamentos !== undefined &&
              Math.abs(fatura.total_lancamentos - fatura.total) > 0.05 ? (
                <div className="flex items-start gap-2.5 rounded-lg border border-sky-200 bg-sky-50/90 p-3 text-xs text-sky-950">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
                  <div className="leading-relaxed">
                    <span className="font-semibold text-sky-900">Fatura oficial confirmada pelo banco: </span>
                    O valor fechado cobrado/pago no boleto foi de <strong>{formatCurrency(fatura.total)}</strong>. Os
                    lançamentos individuais do período totalizam {formatCurrency(fatura.total_lancamentos)}, refletindo
                    pagamentos parciais antecipados e estornos do ciclo.
                  </div>
                </div>
              ) : null}

              {/* Pílulas de Categorias */}
              {fatura.categorias_resumo && fatura.categorias_resumo.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--color-border)]/60 pt-3 text-xs">
                  <span className="mr-1 flex items-center gap-1 text-[11px] font-semibold text-[var(--color-muted)]">
                    <PieIcon className="h-3.5 w-3.5" /> Categorias:
                  </span>
                  <button
                    type="button"
                    onClick={() => setCategoriaFiltro('')}
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition cursor-pointer ${
                      !categoriaFiltro
                        ? 'bg-[var(--color-primary)] text-white shadow-xs'
                        : 'border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-muted)] hover:text-[var(--color-text)]'
                    }`}
                  >
                    Todas ({fatura.qtd_transacoes})
                  </button>
                  {fatura.categorias_resumo.map((c) => (
                    <button
                      key={c.categoria}
                      type="button"
                      onClick={() => setCategoriaFiltro(categoriaFiltro === c.categoria ? '' : c.categoria)}
                      className={`flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium transition cursor-pointer ${
                        categoriaFiltro === c.categoria
                          ? 'bg-[var(--color-primary)] text-white shadow-xs'
                          : 'border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-muted)] hover:text-[var(--color-text)]'
                      }`}
                    >
                      <span>{c.categoria}</span>
                      <span className="font-normal opacity-75">({c.percentual}%)</span>
                    </button>
                  ))}
                </div>
              ) : null}
            </header>

            {/* Lista / Tabela de Lançamentos */}
            <section className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] shadow-xs overflow-hidden">
              {/* Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border)] bg-[var(--color-bg)]/30 px-5 py-3">
                <div className="flex flex-1 items-center gap-2 max-w-lg">
                  <div className="relative flex-1">
                    <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--color-muted)]" />
                    <input
                      type="text"
                      placeholder="Filtrar lançamentos por descrição, categoria ou valor..."
                      value={busca}
                      onChange={(e) => setBusca(e.target.value)}
                      className="h-9 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] pl-9 pr-3 text-xs text-[var(--color-text)] placeholder-[var(--color-muted)] focus:border-[var(--color-primary)] focus:outline-none"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => handleSort('data_transacao')}
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-bg)] transition cursor-pointer"
                  >
                    <ArrowUpDown className="h-3.5 w-3.5 text-[var(--color-muted)]" />
                    <span>{sortField === 'data_transacao' && sortOrder === 'desc' ? 'Última → 1ª' : '1ª → Última'}</span>
                  </button>
                </div>

                <div className="flex items-center gap-3 text-xs text-[var(--color-muted)]">
                  <span>{itensFiltrados.length} lançamento(s)</span>
                  {selectedIds.length > 0 ? (
                    <button
                      type="button"
                      disabled={loadingAcao}
                      onClick={handleExcluirLote}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 transition cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Excluir ({selectedIds.length})
                    </button>
                  ) : null}
                </div>
              </div>

              {itensFiltrados.length === 0 ? (
                <div className="py-14 text-center text-sm text-[var(--color-muted)]">
                  Nenhum lançamento encontrado para os filtros selecionados.
                </div>
              ) : (
                <>
                  {/* Tabela Desktop */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-[var(--color-border)] bg-[var(--color-bg)]/40 text-xs font-semibold uppercase tracking-wider text-[var(--color-muted)]">
                        <tr>
                          <th className="w-10 px-4 py-3 text-center">
                            <input
                              type="checkbox"
                              checked={itensFiltrados.length > 0 && selectedIds.length === itensFiltrados.length}
                              onChange={handleToggleSelectAll}
                              className="h-4 w-4 rounded border-[var(--color-border)] cursor-pointer"
                            />
                          </th>
                          <th className="px-4 py-3">
                            <button
                              type="button"
                              onClick={() => handleSort('data_transacao')}
                              className="inline-flex items-center gap-1 uppercase hover:text-[var(--color-primary)] transition-colors cursor-pointer"
                            >
                              <span>Data</span>
                              {renderSortIcon('data_transacao')}
                            </button>
                          </th>
                          <th className="px-4 py-3">
                            <button
                              type="button"
                              onClick={() => handleSort('descricao')}
                              className="inline-flex items-center gap-1 uppercase hover:text-[var(--color-primary)] transition-colors cursor-pointer"
                            >
                              <span>Descrição</span>
                              {renderSortIcon('descricao')}
                            </button>
                          </th>
                          <th className="px-4 py-3">
                            <button
                              type="button"
                              onClick={() => handleSort('categoria_nome')}
                              className="inline-flex items-center gap-1 uppercase hover:text-[var(--color-primary)] transition-colors cursor-pointer"
                            >
                              <span>Categoria</span>
                              {renderSortIcon('categoria_nome')}
                            </button>
                          </th>
                          <th className="px-4 py-3">
                            <button
                              type="button"
                              onClick={() => handleSort('status')}
                              className="inline-flex items-center gap-1 uppercase hover:text-[var(--color-primary)] transition-colors cursor-pointer"
                            >
                              <span>Status</span>
                              {renderSortIcon('status')}
                            </button>
                          </th>
                          <th className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => handleSort('valor')}
                              className="inline-flex items-center justify-end gap-1 uppercase hover:text-[var(--color-primary)] transition-colors cursor-pointer"
                            >
                              <span>Valor</span>
                              {renderSortIcon('valor')}
                            </button>
                          </th>
                          <th className="px-4 py-3 text-right">Ações</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--color-border)]/70">
                        {itensFiltrados.map((item) => {
                          const valor = parseFloat(item.valor_parcela || item.valor || '0')
                          const isEstorno = valor < 0 || item.tipo === 'Receita'
                          const isSelected = selectedIds.includes(item.id)
                          return (
                            <tr
                              key={item.id}
                              className={`transition ${
                                isSelected ? 'bg-[var(--color-primary)]/5' : 'hover:bg-[var(--color-bg)]/40'
                              }`}
                            >
                              <td className="px-4 py-3 text-center">
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={() => handleToggleSelect(item.id)}
                                  className="h-4 w-4 rounded border-[var(--color-border)] cursor-pointer"
                                />
                              </td>
                              <td className="whitespace-nowrap px-4 py-3 text-xs font-medium text-[var(--color-muted)]">
                                {item.data_transacao}
                              </td>
                              <td className="px-4 py-3">
                                <div className="flex items-center gap-2.5">
                                  <MerchantAvatar
                                    descricao={item.descricao}
                                    estabelecimentoNome={item.estabelecimento_nome}
                                    logoUrl={item.logo_url}
                                    categoriaNome={item.categoria_nome}
                                    size="sm"
                                  />
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-semibold text-[var(--color-text)]">{item.descricao}</span>
                                    {isEstorno ? (
                                      <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                                        <ArrowDownRight className="h-2.5 w-2.5" /> Estorno
                                      </span>
                                    ) : null}
                                    {item.parcelado && item.total_parcelas ? (
                                      <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800">
                                        Parc. {item.parcela_atual}/{item.total_parcelas}
                                      </span>
                                    ) : null}
                                  </div>
                                </div>
                              </td>
                              <td className="px-4 py-3">
                                <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--color-text)]">
                                  <Tag className="h-3 w-3 text-teal-600" />
                                  {item.categoria_nome || 'Sem Categoria'}
                                </span>
                              </td>
                              <td className="px-4 py-3">
                                <button
                                  type="button"
                                  disabled={statusUpdatingId === item.id}
                                  onClick={() => handleToggleItemStatus(item)}
                                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold cursor-pointer disabled:opacity-50 ${
                                    item.status === 'Pago'
                                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                      : 'border-amber-200 bg-amber-50 text-amber-800'
                                  }`}
                                >
                                  {statusUpdatingId === item.id ? 'Salvando...' : item.status}
                                </button>
                              </td>
                              <td
                                className={`whitespace-nowrap px-4 py-3 text-right font-bold tabular-nums ${
                                  isEstorno ? 'text-emerald-700' : 'text-[var(--color-text)]'
                                }`}
                              >
                                {isEstorno ? `- ${formatCurrency(Math.abs(valor))}` : formatCurrency(valor)}
                              </td>
                              <td className="whitespace-nowrap px-4 py-3 text-right">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => abrirEdicao(item)}
                                    className="rounded p-1.5 text-[var(--color-muted)] hover:bg-[var(--color-bg)] hover:text-[var(--color-text)] cursor-pointer"
                                    title="Editar lançamento"
                                  >
                                    <Edit2 className="h-4 w-4" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleExcluirTransacao(item)}
                                    className="rounded p-1.5 text-rose-500 hover:bg-rose-50 cursor-pointer"
                                    title="Excluir lançamento"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Cards Mobile */}
                  <div className="divide-y divide-[var(--color-border)] md:hidden">
                    {itensFiltrados.map((item) => {
                      const valor = parseFloat(item.valor_parcela || item.valor || '0')
                      const isEstorno = valor < 0 || item.tipo === 'Receita'
                      const isSelected = selectedIds.includes(item.id)
                      return (
                        <div key={item.id} className="p-4 space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => handleToggleSelect(item.id)}
                                className="h-4 w-4 rounded border-[var(--color-border)] shrink-0"
                              />
                              <MerchantAvatar
                                descricao={item.descricao}
                                estabelecimentoNome={item.estabelecimento_nome}
                                logoUrl={item.logo_url}
                                categoriaNome={item.categoria_nome}
                                size="sm"
                              />
                              <span className="font-semibold text-sm truncate">{item.descricao}</span>
                            </div>
                            <span className={`font-bold text-sm shrink-0 ${isEstorno ? 'text-emerald-700' : ''}`}>
                              {isEstorno ? `- ${formatCurrency(Math.abs(valor))}` : formatCurrency(valor)}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--color-muted)]">
                            <span>
                              {item.data_transacao} · {item.categoria_nome || 'Sem Categoria'}
                            </span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => abrirEdicao(item)}
                                className="rounded border border-[var(--color-border)] px-2 py-0.5 text-xs"
                              >
                                Editar
                              </button>
                              <button
                                type="button"
                                onClick={() => handleExcluirTransacao(item)}
                                className="rounded border border-rose-200 px-2 py-0.5 text-xs text-rose-600"
                              >
                                Excluir
                              </button>
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </>
              )}
            </section>
          </>
        )}
      </div>

      {/* Modal de Edição Rápida */}
      {editingItem && editForm ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--color-border)] pb-3">
              <h3 className="text-base font-bold text-[var(--color-text)]">Editar lançamento</h3>
              <button
                type="button"
                onClick={() => {
                  setEditingItem(null)
                  setEditForm(null)
                }}
                className="rounded p-1 text-[var(--color-muted)] hover:bg-[var(--color-bg)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSalvarEdicao} className="space-y-3 text-sm">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-[var(--color-muted)]">Descrição</span>
                <input
                  value={editForm.descricao}
                  onChange={(e) => setEditForm((prev) => (prev ? { ...prev, descricao: e.target.value } : prev))}
                  className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm"
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-[var(--color-muted)]">Valor</span>
                  <input
                    type="number"
                    step="0.01"
                    value={editForm.valor}
                    onChange={(e) =>
                      setEditForm((prev) => (prev ? { ...prev, valor: Number(e.target.value) } : prev))
                    }
                    className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-[var(--color-muted)]">Data</span>
                  <input
                    type="date"
                    value={editForm.data_transacao}
                    onChange={(e) =>
                      setEditForm((prev) => (prev ? { ...prev, data_transacao: e.target.value } : prev))
                    }
                    className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-[var(--color-muted)]">Categoria</span>
                  <select
                    value={editForm.categoria_id}
                    onChange={(e) =>
                      setEditForm((prev) => (prev ? { ...prev, categoria_id: Number(e.target.value) } : prev))
                    }
                    className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm"
                  >
                    {categoriasDoTipo.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nome}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-[var(--color-muted)]">Status</span>
                  <select
                    value={editForm.status}
                    onChange={(e) =>
                      setEditForm((prev) => (prev ? { ...prev, status: e.target.value as TransacaoStatus } : prev))
                    }
                    className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm"
                  >
                    <option value="Pago">Pago</option>
                    <option value="Pendente">Pendente</option>
                  </select>
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-[var(--color-muted)]">Observações</span>
                <textarea
                  rows={2}
                  value={editForm.observacoes}
                  onChange={(e) => setEditForm((prev) => (prev ? { ...prev, observacoes: e.target.value } : prev))}
                  className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm"
                />
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditingItem(null)
                    setEditForm(null)
                  }}
                  className="rounded-lg border border-[var(--color-border)] px-4 py-2 text-xs font-semibold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="rounded-lg bg-[var(--color-primary)] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
                >
                  {savingEdit ? 'Salvando...' : 'Salvar alterações'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      <ConfirmarRetroativoModal
        open={retroativoModalOpen}
        estabelecimento={retroativoDados.estabelecimento}
        categoriaNome={retroativoDados.categoriaNome}
        quantidade={retroativoDados.quantidade}
        amostraItens={retroativoDados.itens}
        onCancel={() => {
          setRetroativoModalOpen(false)
          setSavingEdit(false)
        }}
        onConfirm={async (alterarAnteriores) => {
          if (!token || !retroativoDados.transacaoId || !retroativoDados.pendingPayload) return
          setRetroativoModalOpen(false)
          setSavingEdit(true)
          try {
            const res = await transacoesService.update(token, retroativoDados.transacaoId, {
              ...retroativoDados.pendingPayload,
              alterar_meses_anteriores: alterarAnteriores,
            })
            setEditingItem(null)
            setEditForm(null)
            notificarAtualizacaoFatura()
            await carregarFatura()
            if (alterarAnteriores && res.anteriores_atualizadas) {
              showFeedback(
                `Categoria atualizada nesta transação e em mais ${res.anteriores_atualizadas} dos meses anteriores!`,
              )
            } else {
              showFeedback('Lançamento atualizado com sucesso!')
            }
          } catch (err) {
            setError(getErrorMessage(err, 'Erro ao atualizar categoria.'))
          } finally {
            setSavingEdit(false)
          }
        }}
      />
    </div>
  )
}
