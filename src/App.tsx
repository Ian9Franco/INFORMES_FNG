'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, LayoutGroup, MotionConfig, motion, useReducedMotion } from 'motion/react'
import ThemeToggle from './components/ThemeToggle'
import SlidingFilter from './components/SlidingFilter'
import { openPendingTasks } from './pending-tasks'
import ReviewIssues from './components/ReviewIssues'
import { latestIssues, reviewIssueText, reviewConditionTone, conditionMark, validReviewIssues, type ReviewIssue } from './review-issues'
import { serviceProvider, reviewService, type WorkService } from './work-services'
import { cadenceLabel, dailyRequired, mandatoryDayReady, weeklyServiceProgress } from './service-cadence'
import useConfirmation from './components/useConfirmation'
import ClientPicker from './components/ClientPicker'
import NotebookReport from './components/NotebookReport'
import ReportPreview from './components/ReportPreview'
import { activeReportStore, reportFileName } from './report-export'
import { captureReportPngs, pdfFromPngs } from './report-pdf'
import ReportArchivePanel from './components/ReportArchivePanel'
import { formatAccountId } from './account-catalog'
import { isClientFullyArchived, mergeDuplicateClientsIfNeeded, purgeClientFromStore, sortClients, withManagedClients } from './clients'
import ClientServiceDialog from './components/ClientServiceDialog'
import { ExternalLink } from 'lucide-react'
import { monthBounds, samePayload } from './sync/records'
import { activePlatforms, clientPlatforms, platformActive, platformLabel, PLATFORMS, scopedReviews, togglePlatform } from './platforms'
import QuickActions from './components/QuickActions'
import ReviewDetailsFields from './components/ReviewDetailsFields'
import RapidReviewSection from './components/RapidReviewSection'
import { NavigationIndicator, RapidSaveBar, ReviewState, ReviewStateLabel } from './components/ReviewFeedback'
import NotebookPage from './components/NotebookPage'
import { draftChanged, draftKey, nextPendingClient, readDrafts, reviewSignature, type ReviewDrafts } from './review-workflow'
import { AnimatedChart } from './components/AnimatedSymbols'
import { ACTION_SCHEMA_VERSION, describeReviewActions, entryService, storyDaysLabel, validReviewActions, type CustomAction, validCustomAction, type ReviewAction } from './review-actions'
import {
  type Client,
  type Review,
  type Store,
  date,
  format,
  keyDate,
  load,
  monday,
  persist,
  weekDays,
} from './data'

type Tab = 'jornada' | 'semana' | 'clientes' | 'informes'
type PrintMode = 'grilla' | 'detalle'
type ClientFilter = 'activos' | 'archivados'
type DailyFilter = 'todos' | 'pendientes' | 'revisados'
const clientFilters: readonly { value: ClientFilter; label: string }[] = [{ value: 'activos', label: 'Activos' }, { value: 'archivados', label: 'Archivados' }]
const dailyFilters: readonly { value: DailyFilter; label: string }[] = [{ value: 'todos', label: 'Todos' }, { value: 'pendientes', label: 'Por revisar' }, { value: 'revisados', label: 'Revisados' }]
type IconName = 'home' | 'calendar' | 'users' | 'report' | 'plus' | 'search' | 'check' | 'clock' | 'archive' | 'trash' | 'download' | 'upload' | 'print' | 'chevron-left' | 'chevron-right' | 'close' | 'lock' | 'unlock'

const weekdays = ['LUN', 'MAR', 'MIÉ', 'JUE', 'VIE', 'SÁB']
const uid = () => crypto.randomUUID()

const iconPaths: Record<IconName, React.ReactNode> = {
  home: <><path d="M3 10.8 12 3l9 7.8"/><path d="M5.5 9.5V21h13V9.5M9 21v-7h6v7"/></>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/></>,
  users: <><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></>,
  report: <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h6"/></>,
  plus: <path d="M12 5v14M5 12h14"/>,
  search: <><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></>,
  check: <path d="m5 12 4 4L19 6"/>,
  clock: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
  archive: <><path d="M3 6h18M5 6v14h14V6M9 10h6"/><path d="M4 3h16v3H4z"/></>,
  trash: <><path d="M3 6h18M8 6V4h8v2M19 6l-1 15H6L5 6M10 11v6M14 11v6"/></>,
  download: <><path d="M12 3v12m0 0 5-5m-5 5-5-5"/><path d="M5 20h14"/></>,
  upload: <><path d="M12 16V4m0 0 5 5m-5-5L7 9"/><path d="M5 20h14"/></>,
  print: <><path d="M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 14h12v7H6z"/></>,
  'chevron-left': <path d="m15 18-6-6 6-6"/>,
  'chevron-right': <path d="m9 18 6-6-6-6"/>,
  close: <path d="M6 6l12 12M18 6 6 18"/>,
  lock: <><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></>,
  unlock: <><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 7.5-2"/></>,
}

function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return <svg aria-hidden="true" className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{iconPaths[name]}</svg>
}

const navItems: { id: Tab; label: string; icon: IconName }[] = [
  { id: 'jornada', label: 'Mi jornada', icon: 'home' },
  { id: 'semana', label: 'Semana', icon: 'calendar' },
  { id: 'clientes', label: 'Clientes', icon: 'users' },
  { id: 'informes', label: 'Informes', icon: 'report' },
]

function WeekPicker({ label, onPrevious, onNext }: { label: string; onPrevious: () => void; onNext: () => void }) {
  return <div className="week-picker" aria-label="Cambiar semana">
    <button className="icon-button" onClick={onPrevious} aria-label="Semana anterior"><Icon name="chevron-left" /></button>
    <span>{label}</span>
    <button className="icon-button" onClick={onNext} aria-label="Semana siguiente"><Icon name="chevron-right" /></button>
  </div>
}

function EmptyState({ icon, title, text }: { icon: IconName; title: string; text: string }) {
  return <div className="empty-state"><span><Icon name={icon} size={22} /></span><h3>{title}</h3><p>{text}</p></div>
}

export default function App({ initialData, onChange, storageMode = 'local', userId, onPeriodChange, onExport, onImport, onSync, headerTools, readOnly = false }: { onSync?: () => Promise<void>; readOnly?: boolean; headerTools?: React.ReactNode; initialData?: Store; onChange?: (data: Store) => void; storageMode?: 'local' | 'cloud'; userId?: string; onPeriodChange?: (start: string, end: string) => void; onExport?: () => Promise<Store>; onImport?: (store: Store) => Promise<void> }) {
  const [db, setDbState] = useState<Store>(() => { const store = mergeDuplicateClientsIfNeeded(initialData ?? load()); return { ...store, clients: sortClients(store.clients) } })
  const { confirm, confirmation } = useConfirmation()
  const dbRef = useRef(db)
  dbRef.current = db
  const firstPersistence = useRef(true)
  function setDb(update: Store | ((current: Store) => Store)) {
    const next = typeof update === 'function' ? update(dbRef.current) : update
    dbRef.current = next
    setDbState(next)
    // Persist to the durable outbox in the event handler, before any remote render.
    onChange?.(next)
  }
  const [tab, setTab] = useState<Tab>('jornada')
  const [direction, setDirection] = useState(1)
  const [turningPage, setTurningPage] = useState(false)
  const [week, setWeek] = useState(() => monday(new Date()))
  const [reportPeriod, setReportPeriod] = useState<'week' | 'month'>('week')
  const [reportMonth, setReportMonth] = useState(() => keyDate(new Date()).slice(0, 7))
  const remoteRef = useRef(initialData)
  const formRevision = useRef<number | undefined>(undefined)
  const [selected, setSelected] = useState<{ id: string; day: string; platform: WorkService; mode: 'inline' | 'modal' } | null>(null)
  const [syncingReport, setSyncingReport] = useState(false)
  const formBase = useRef<Review | undefined>(undefined)
  const draftStorageKey = `fng-review-drafts:v1:${userId ?? 'local'}`
  const [drafts, setDrafts] = useState<ReviewDrafts>(() => { try { return readDrafts(localStorage, draftStorageKey) } catch { return {} } })
  const draftsRef = useRef(drafts)
  const [undoReview, setUndoReview] = useState<Review | null>(null)
  const [actions, setActions] = useState('')
  const [actionEntries, setActionEntries] = useState<ReviewAction[]>([])
  const [issues, setIssues] = useState<ReviewIssue[]>([])
  const calm = useReducedMotion()
  const [observations, setObservations] = useState('')
  const [pendingText, setPendingText] = useState('')
  const [clientSearch, setClientSearch] = useState('')
  const [clientFilter, setClientFilter] = useState<ClientFilter>('activos')
  const [clientServiceAdd, setClientServiceAdd] = useState<{ platform: WorkService; clientId?: string } | null>(null)
  const [printMode, setPrintMode] = useState<PrintMode>('grilla')
  const [printBundle, setPrintBundle] = useState<'single' | 'both'>('single')
  const [celebrate, setCelebrate] = useState(false)
  const [reportTitle, setReportTitle] = useState(() => { try { return localStorage.getItem('informe-fng-report-title') || 'Informe Ian' } catch { return 'Informe Ian' } })
  const [exportingImage, setExportingImage] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [dailySearch, setDailySearch] = useState('')
  const [dailyFilter, setDailyFilter] = useState<DailyFilter>('todos')
  const [showActivity, setShowActivity] = useState(false)
  const [closingReview, setClosingReview] = useState(false)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const printHost = useRef<HTMLDivElement>(null)
  const [capture, setCapture] = useState<null | { period: 'week' | 'month'; id: string; mode: PrintMode }>(null)
  const saveBarRef = useRef<HTMLDivElement>(null)
  const rowScrollTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const scrollPositions = useRef<Partial<Record<Tab, number>>>({})
  const selectedOpen = selected?.mode === 'modal'
  const documentTitle = reportTitle.trim() || 'Informe Ian'
  const restorePrintTitle = useRef<(() => void) | null>(null)
  useEffect(() => () => restorePrintTitle.current?.(), [])

  useEffect(() => { try { localStorage.setItem('informe-fng-report-title', reportTitle) } catch { /* Title remains usable without storage. */ } }, [reportTitle])

  const today = keyDate(new Date())
  const days = weekDays(week)
  const clients = useMemo(() => sortClients(db.clients), [db.clients])
  const active = clients.filter(clientItem => activePlatforms(clientItem).length)
  const reviews = useMemo(() => scopedReviews(db.reviews,db.clients), [db.reviews,db.clients])
  const targetsToday = active.reduce((sum,client) => sum + activePlatforms(client).filter(service => dailyRequired(service,today)).length,0)
  const closed = db.closed.includes(week)
  const inWeek = reviews.filter(reviewItem => days.includes(reviewItem.date))
  const monthRange = monthBounds(reportMonth)
  const reportStore = useMemo(() => activeReportStore(db), [db])
  const reportReviews = reportStore.reviews.filter(review => reportPeriod === 'month' ? review.date >= monthRange.start && review.date < monthRange.end : days.includes(review.date))
  const pending = useMemo(() => openPendingTasks(db), [db])
  const reportPending = pending
  const reviewsToday = active.reduce((sum,client) => sum + activePlatforms(client).filter(platform => dailyRequired(platform,today) && reviews.some(review => review.clientId === client.id && review.date === today && reviewService(review) === platform)).length,0)
  const reportsReady = mandatoryDayReady(targetsToday, reviewsToday)
  const optionalOpen = active.reduce((sum, client) => sum + activePlatforms(client).filter(service => !dailyRequired(service, today) && !reviews.some(review => review.clientId === client.id && review.date === today && reviewService(review) === service)).length, 0)
  const completion = targetsToday ? Math.round((reviewsToday / targetsToday) * 100) : 0
  const wasReady = useRef(reportsReady)
  useEffect(() => {
    if (!wasReady.current && reportsReady && targetsToday > 0) setCelebrate(true)
    if (!reportsReady) setCelebrate(false)
    wasReady.current = reportsReady
  }, [reportsReady, targetsToday])
  const current = selected ? reviews.find(reviewItem => reviewItem.clientId === selected.id && reviewItem.date === selected.day && reviewService(reviewItem) === selected.platform) : undefined
  const client = selected ? db.clients.find(clientItem => clientItem.id === selected.id) : undefined
  const weekLabel = `${format(days[0])} al ${format(days[5])} de ${date(days[5]).getFullYear()}`
  const reportLabel = reportPeriod === 'month' ? new Intl.DateTimeFormat('es-AR', { month: 'long', year: 'numeric' }).format(date(monthRange.start)) : `Semana del ${weekLabel}`
  const longToday = new Intl.DateTimeFormat('es-AR', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date())
  const dailyClients = active.filter(item => item.name.toLocaleLowerCase('es').includes(dailySearch.trim().toLocaleLowerCase('es')))

  function updateDraft(key: string, draft: ReviewDrafts[string] | null) {
    if (!draft && !draftsRef.current[key]) return
    const next = { ...draftsRef.current }
    if (draft) next[key] = draft
    else delete next[key]
    draftsRef.current = next
    setDrafts(next)
    try { localStorage.setItem(draftStorageKey, JSON.stringify(next)) } catch { setError('El borrador sigue en esta pantalla, pero no pudo guardarse en el dispositivo. Guardá la revisión antes de salir.') }
  }

  function stashDraft() {
    if (!selected || closingReview) return
    const draft = { clientId: selected.id, day: selected.day, platform: selected.platform, serviceVersion: 1 as const, base: formBase.current, actions, observations, actionEntries, issues, pendingText, updatedAt: new Date().toISOString() }
    if (selected.id) updateDraft(draftKey(selected.id, selected.day, selected.platform), draftChanged(draft) ? draft : null)
  }

  useEffect(() => { stashDraft() }, [selected, actions, observations, actionEntries, issues, pendingText, closingReview])
  useEffect(() => {
    if (!undoReview) return
    const timer = setTimeout(() => setUndoReview(null), 8000)
    return () => clearTimeout(timer)
  }, [undoReview])

  useEffect(() => {
    if (!initialData || initialData === remoteRef.current) return
    remoteRef.current = initialData
    dbRef.current = initialData
    setDbState(initialData)
  }, [initialData])

  useEffect(() => {
    const periodWeek = tab === 'jornada' ? monday(new Date()) : week
    const end = date(periodWeek); end.setDate(end.getDate() + 7)
    if (tab === 'informes' && reportPeriod === 'month') onPeriodChange?.(monthRange.start, monthRange.end)
    else onPeriodChange?.(periodWeek, keyDate(end))
  }, [tab, week, reportPeriod, reportMonth, onPeriodChange])

  function navigate(next: Tab) {
    if (next === tab || turningPage) return
    if (rowScrollTimer.current) clearTimeout(rowScrollTimer.current)
    if (selected?.mode === 'inline') { stashDraft(); setSelected(null) }
    scrollPositions.current[tab] = window.scrollY
    setDirection(navItems.findIndex(item => item.id === next) > navItems.findIndex(item => item.id === tab) ? 1 : -1)
    setTurningPage(!calm)
    setTab(next)
  }

  function closeReview(force = false) {
    if (!selected || closingReview) return
    if (rowScrollTimer.current) clearTimeout(rowScrollTimer.current)
    if (!force) stashDraft()
    if (selected?.mode === 'inline') { setSelected(null); return }
    const dialog = dialogRef.current
    if (dialog) {
      const style = getComputedStyle(dialog)
      dialog.style.setProperty('--review-close-transform', style.transform)
      dialog.style.setProperty('--review-close-opacity', style.opacity)
      dialog.style.setProperty('--review-close-backdrop', getComputedStyle(dialog, '::backdrop').opacity)
      for (const child of dialog.querySelectorAll<HTMLElement>(':scope > header,:scope > .review-modal-body,:scope > footer')) {
        const current = getComputedStyle(child)
        child.style.setProperty('--review-content-transform', current.transform)
        child.style.setProperty('--review-content-opacity', current.opacity)
      }
    }
    setClosingReview(true)
  }

  useEffect(() => {
    if (!closingReview) return
    let alive = true
    const animations = calm ? [] : dialogRef.current?.getAnimations().filter(animation => animation instanceof CSSAnimation && animation.animationName === 'review-sheet-out') ?? []
    // Keep the native dialog and its focus trap until the real exit animation ends.
    void Promise.all(animations.map(animation => animation.finished.catch(() => {}))).then(() => {
      if (alive) { setSelected(null); setClosingReview(false) }
    })
    return () => { alive = false }
  }, [closingReview, calm])

  useEffect(() => {
    if (!selectedOpen) return
    const dialog = dialogRef.current
    const scrollY = window.scrollY
    const previousStyle = document.body.style.cssText
    document.body.style.position = 'fixed'
    document.body.style.top = `-${scrollY}px`
    document.body.style.width = '100%'
    dialog?.showModal()
    const viewport = window.visualViewport
    const syncViewport = () => {
      if (!dialog || !viewport || viewport.scale !== 1) return
      dialog.style.setProperty('--visible-height', `${viewport.height}px`)
      dialog.style.setProperty('--keyboard-inset', `${Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)}px`)
    }
    syncViewport()
    viewport?.addEventListener('resize', syncViewport)
    viewport?.addEventListener('scroll', syncViewport)
    return () => {
      viewport?.removeEventListener('resize', syncViewport)
      viewport?.removeEventListener('scroll', syncViewport)
      dialog?.close()
      document.body.style.cssText = previousStyle
      window.scrollTo({ top: scrollY, behavior: 'instant' })
    }
  }, [selectedOpen])

  useEffect(() => () => { if (rowScrollTimer.current) clearTimeout(rowScrollTimer.current) }, [])
  useEffect(() => {
    if (selected?.mode !== 'inline') return
    const viewport = window.visualViewport
    const adjust = () => { if (viewport?.scale === 1) saveBarRef.current?.style.setProperty('--rapid-keyboard-inset', `${Math.max(0, innerHeight - viewport.height - viewport.offsetTop)}px`) }
    adjust()
    viewport?.addEventListener('resize', adjust)
    viewport?.addEventListener('scroll', adjust)
    return () => { viewport?.removeEventListener('resize', adjust); viewport?.removeEventListener('scroll', adjust) }
  }, [selected?.mode])

  const filteredClients = useMemo(() => {
    const query = clientSearch.trim().toLocaleLowerCase('es')
    return clients.filter(clientItem => {
      const archived = isClientFullyArchived(clientItem)
      if (clientFilter === 'activos' ? archived : !archived) return false
      const searchable = `${clientItem.name} ${clientItem.advertisingAccounts?.map(account => `${account.owner} ${account.accountId}`).join(' ') ?? ''}`.toLocaleLowerCase('es')
      return !query || searchable.includes(query)
    })
  }, [clientFilter, clientSearch, clients])

  useEffect(() => {
    try {
      if (!userId) persist(db)
      if (firstPersistence.current) { firstPersistence.current = false; onChange?.(db) }
      setError('')
    } catch {
      setError('No se pudieron guardar los datos. Exportá una copia de seguridad.')
    }
  }, [db, onChange, userId])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 3200)
    return () => window.clearTimeout(timer)
  }, [notice])

  function findReview(clientId: string, day: string, platform: WorkService = selected?.platform ?? 'meta_ads') {
    return reviews.find(reviewItem => reviewItem.clientId === clientId && reviewItem.date === day && reviewService(reviewItem) === platform)
  }

  function observedService(event: NonNullable<Store['activity']>[number]): WorkService {
    if (event.service) return event.service
    const target = clients.find(client => client.id === event.clientId)
    return event.platform === 'meta_ads' && target && !platformActive(target,'meta_ads') && platformActive(target,'meta_organic') ? 'meta_organic' : event.platform
  }

  function openReview(clientId: string, day: string, mode: 'inline' | 'modal' = 'modal', discardDraft = false, platform: WorkService = selected?.platform ?? 'meta_ads') {
    const target = dbRef.current.clients.find(client => client.id === clientId)
    if (target && !platformActive(target,platform)) { setNotice('Esta cuenta está archivada en la plataforma seleccionada. Reactivala desde Clientes.'); return }
    if (db.closed.includes(monday(date(day)))) {
      setNotice('Semana cerrada. Reabrila desde Semana para editar.')
      return
    }
    stashDraft()
    if (discardDraft) updateDraft(draftKey(clientId, day,platform), null)
    const scoped = scopedReviews(dbRef.current.reviews,dbRef.current.clients)
    const reviewItem = scoped.find(item => item.clientId === clientId && item.date === day && reviewService(item) === platform)
    const draft = discardDraft ? undefined : draftsRef.current[draftKey(clientId, day,platform)]
    formBase.current = draft ? draft.base : reviewItem
    formRevision.current = formBase.current?.revision
    setSelected({ id: clientId, day, mode, platform })
    setActions(draft?.actions ?? reviewItem?.actions ?? '')
    setActionEntries(draft?.actionEntries ?? (validReviewActions(reviewItem?.actionEntries) ? reviewItem.actionEntries : []))
    setIssues(draft?.issues ?? latestIssues(scoped,clientId,platform,day,dbRef.current.issueStates))
    setObservations(draft?.observations ?? reviewItem?.observations ?? '')
    setPendingText(draft?.pendingText ?? '')
    // Expanding a client must keep the user's reading position unchanged.
    if (rowScrollTimer.current) clearTimeout(rowScrollTimer.current)
  }

  function saveReview(andNext = false) {
    if (!selected?.id || closingReview || db.closed.includes(monday(date(selected.day))) || !validReviewActions(actionEntries) || !validReviewIssues(issues)) return
    if (actionEntries.some(entry => entryService(entry) !== selected.platform)) { setError('Una acción pertenece a otro servicio. Volvé a abrir la revisión para separar el registro.'); return }
    if (actionEntries.some(entry => entry.customDefinition && (entry.customDefinition.scope === 'client' && entry.customDefinition.clientId !== selected.id || !dbRef.current.customActions?.some(definition => definition.id === entry.typeId)))) { setError('Una acción no está disponible para este cliente. Quitala y seleccioná una del catálogo.'); return }
    const group = scopedReviews(dbRef.current.reviews.filter(item => item.clientId === selected.id && item.date === selected.day),dbRef.current.clients)
    const previous = group.find(item => reviewService(item) === selected.platform)
    if (previous?.revision !== formRevision.current || reviewSignature(previous) !== reviewSignature(formBase.current)) { setNotice('Esta revisión cambió en otro dispositivo. Tu borrador está conservado; copiá tus notas y cargá la versión actual antes de guardar.'); return }
    const item: Review = {
      id: previous?.id ?? uid(),
      clientId: selected.id,
      platform: serviceProvider(selected.platform),
      service: selected.platform,
      issues,
      date: selected.day,
      createdAt: previous?.createdAt ?? new Date().toISOString(),
      actions: actions.trim(),
      actionSchemaVersion: ACTION_SCHEMA_VERSION,
      actionEntries,
      observations: observations.trim(),
    }
    setDb(currentDb => ({
      ...currentDb,
      reviews: [...currentDb.reviews.filter(reviewItem => reviewItem.clientId !== selected.id || reviewItem.date !== selected.day), ...group.filter(review => reviewService(review) !== selected.platform), item],
      pending: pendingText.trim() ? [...currentDb.pending, { id: uid(), clientId: selected.id, platform: serviceProvider(selected.platform), service: selected.platform, text: pendingText.trim(), resolved: false }] : currentDb.pending,
    }))
    updateDraft(draftKey(selected.id, selected.day,selected.platform), null)
    const next = andNext ? nextPendingClient((tab === 'jornada' ? dailyClients : active).filter(client => platformActive(client,selected.platform)), scopedReviews(dbRef.current.reviews,dbRef.current.clients).filter(review => reviewService(review) === selected.platform), selected.day, selected.id) : undefined
    if (next) {
      // Reset the saved form before opening the next client; never re-stash it.
      const draft = draftsRef.current[draftKey(next.id, selected.day,selected.platform)]
      formBase.current = draft?.base
      formRevision.current = draft?.base?.revision
      setSelected({ ...selected, id: next.id })
      setActions(draft?.actions ?? ''); setObservations(draft?.observations ?? '')
      setActionEntries(draft?.actionEntries ?? []); setPendingText(draft?.pendingText ?? '')
      setIssues(draft?.issues ?? latestIssues(scopedReviews(dbRef.current.reviews,dbRef.current.clients),next.id,selected.platform,selected.day,dbRef.current.issueStates))
      if (selected.mode === 'inline') {
        if (rowScrollTimer.current) clearTimeout(rowScrollTimer.current)
        rowScrollTimer.current = setTimeout(() => {
        const row = document.querySelector<HTMLElement>(`.review-item[data-client-id="${CSS.escape(next.id)}"][data-platform="${selected.platform}"]`)
        row?.scrollIntoView({ block: 'start', behavior: calm ? 'instant' : 'smooth' })
        row?.querySelector<HTMLButtonElement>('.review-row')?.focus({ preventScroll: true })
        }, calm ? 0 : 220)
      }
      else if (dialogRef.current) dialogRef.current.querySelector('.review-modal-body')?.scrollTo({ top: 0 })
    } else closeReview(true)
    setNotice(previous ? 'Revisión actualizada' : 'Revisión registrada')
  }

  function reviewWithoutChanges(clientId: string, platform: WorkService) {
    const group = scopedReviews(dbRef.current.reviews.filter(item => item.clientId === clientId && item.date === today),dbRef.current.clients)
    if (dbRef.current.closed.includes(monday(date(today))) || group.some(item => reviewService(item) === platform) || draftsRef.current[draftKey(clientId, today,platform)]) return
    const item: Review = { id: uid(), clientId, platform: serviceProvider(platform), service: platform, issues: latestIssues(scopedReviews(dbRef.current.reviews,dbRef.current.clients),clientId,platform,today,dbRef.current.issueStates), date: today, createdAt: new Date().toISOString(), actions: '', observations: '', actionSchemaVersion: ACTION_SCHEMA_VERSION, actionEntries: [] }
    setDb(currentDb => ({ ...currentDb, reviews: [...currentDb.reviews.filter(review => review.clientId !== clientId || review.date !== today), ...group, item] }))
    setUndoReview(item)
  }

  function undoQuickReview() {
    if (!undoReview) return
    const latest = dbRef.current.reviews.find(item => item.id === undoReview.id)
    if (dbRef.current.closed.includes(monday(date(undoReview.date))) || reviewSignature(latest) !== reviewSignature(undoReview)) { setNotice('La revisión cambió o la semana se cerró. No se deshizo para conservar ese cambio.'); setUndoReview(null); return }
    setDb(currentDb => ({ ...currentDb, reviews: currentDb.reviews.filter(item => item.id !== undoReview.id) }))
    setUndoReview(null); setNotice('Revisión sin cambios deshecha')
  }

  async function removeReview() {
    if (!current) return
    if (!await confirm({ title: '¿Quitar esta revisión?', message: 'Las acciones y observaciones asociadas también se eliminarán.', accept: 'Eliminar revisión', danger: true })) return
    const group = scopedReviews(dbRef.current.reviews.filter(item => item.clientId === current.clientId && item.date === current.date),dbRef.current.clients)
    if (reviewSignature(group.find(item => item.id === current.id)) !== reviewSignature(current) || dbRef.current.closed.includes(monday(date(current.date)))) { setError('La revisión cambió o la semana se cerró. Volvé a abrirla antes de eliminar.'); return }
    setDb(currentDb => ({ ...currentDb, reviews: [...currentDb.reviews.filter(item => item.clientId !== current.clientId || item.date !== current.date), ...group.filter(item => item.id !== current.id)] }))
    if (selected) updateDraft(draftKey(selected.id, selected.day,selected.platform), null)
    closeReview(true)
    setNotice('Revisión eliminada')
  }

  function addPending() {
    if (!selected?.id || !pendingText.trim()) return
    setDb(currentDb => ({
      ...currentDb,
      pending: [...currentDb.pending, { id: uid(), clientId: selected.id, platform: serviceProvider(selected.platform), service: selected.platform, text: pendingText.trim(), resolved: false }],
    }))
    setPendingText('')
    setNotice('Pendiente agregado')
  }

  function reviewShortcut(event: React.KeyboardEvent) {
    if (event.key !== 'Enter' || (!event.ctrlKey && !event.metaKey) || event.nativeEvent.isComposing) return
    event.preventDefault(); saveReview(event.shiftKey)
  }

  async function reloadReview() {
    if (selected && await confirm({ title: '¿Descartar el borrador?', message: 'Se cargará la revisión actual. Copiá antes las notas que quieras conservar.', accept: 'Cargar revisión' })) openReview(selected.id, selected.day, selected.mode, true)
  }

  function resolvePending(pendingId: string) {
    setDb(currentDb => ({
      ...currentDb,
      pending: currentDb.pending.map(item => item.id === pendingId ? { ...item, resolved: true } : item),
    }))
    setNotice('Pendiente completado')
  }


  function toggleClient(clientItem: Client, platform: WorkService) {
    setDb(currentDb => ({
      ...currentDb,
      clients: currentDb.clients.map(item => item.id === clientItem.id ? togglePlatform(item,platform) : item),
    }))
    setNotice(`${platformLabel(platform)} · ${platformActive(clientItem,platform) ? 'cliente archivado' : 'cliente reactivado'}`)
  }

  function saveClientForService(clientItem: Client) {
    const area = clientServiceAdd?.platform
    setDb(currentDb => ({
      ...currentDb,
      clients: sortClients(currentDb.clients.some(item => item.id === clientItem.id)
        ? currentDb.clients.map(item => item.id === clientItem.id ? clientItem : item)
        : [...currentDb.clients, clientItem]),
    }))
    setClientServiceAdd(null)
    if (area) setNotice(`Cliente guardado en ${platformLabel(area)}`)
  }

  async function deleteClient(clientItem: Client) {
    if (!isClientFullyArchived(clientItem)) { setNotice('Archivá todas las áreas antes de eliminar este cliente.'); return }
    if (!await confirm({
      title: `¿Eliminar «${clientItem.name}» permanentemente?`,
      message: 'Esta acción borra todos los datos del cliente en tu base de datos: revisiones, pendientes, acciones personalizadas, registros de actividad y sincronización. No se puede deshacer.',
      accept: 'Eliminar cliente',
      danger: true,
    })) return
    setDb(currentDb => purgeClientFromStore(currentDb, clientItem.id))
    setNotice(`${clientItem.name} eliminado de tu cartera`)
  }


  function changeWeek(amount: number) {
    const next = date(week)
    next.setDate(next.getDate() + (7 * amount))
    setWeek(keyDate(next))
  }

  async function exportBackup() {
    let snapshot: Store
    try { snapshot = onExport ? await onExport() : db } catch { setError('No se pudo descargar el respaldo completo. Revisá la conexión.'); return }
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `informes-fng-${today}.json`
    anchor.click()
    URL.revokeObjectURL(url)
    setNotice('Respaldo descargado')
  }

  async function downloadPng() {
    if (exportingImage) return
    const paper = document.querySelector<HTMLElement>('.print-paper')
    if (!paper) return
    setExportingImage(true)
    try {
      await document.fonts.ready
      const { toPng } = await import('html-to-image')
      const width = paper.offsetWidth, height = paper.offsetHeight
      // A detailed PNG is one vertical image of all physical sheets, never only page one.
      // Bound canvas memory/dimensions for very long monthly histories.
      const pixelRatio = Math.min(3.125, 32760 / height, Math.sqrt(32000000 / (width * height)))
      const image = await toPng(paper, { width, height, pixelRatio, backgroundColor: '#ffffff', skipFonts: true, filter: node => !(node instanceof HTMLElement && node.classList.contains('detail-measure')), style: { position: 'static', left: '0', top: '0' } })
      const anchor = document.createElement('a')
      anchor.download = `${reportFileName(documentTitle, reportPeriod, reportPeriod === 'month' ? reportMonth : week, printMode)}.png`
      anchor.href = image
      anchor.click()
      setNotice('Informe PNG descargado')
    } catch {
      setError('No se pudo generar la imagen. Intentá descargarla nuevamente.')
    } finally { setExportingImage(false) }
  }

  async function buildPdf(period: 'week' | 'month', id: string, mode: PrintMode) {
    const token = `${period}:${id}:${mode}`
    setCapture({ period, id, mode })
    try {
      await document.fonts.ready
      const start = performance.now()
      while (performance.now() - start < 5000) {
        const host = printHost.current
        const shown = host?.dataset.capture === token
        const ready = mode === 'detalle' ? host?.querySelector('[data-layout-ready="true"]') : host?.querySelector('.report-grid')
        if (shown && ready) break
        await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
      }
      if (printHost.current?.dataset.capture !== token) throw new Error('No se pudo armar el informe.')
      return pdfFromPngs(await captureReportPngs(printHost.current))
    } finally { setCapture(null) }
  }

  function printReport(fileMode: PrintMode | 'ambos' = printMode) {
    restorePrintTitle.current?.()
    const previous = document.title
    const restore = () => {
      document.title = previous
      window.removeEventListener('afterprint', restore)
      restorePrintTitle.current = null
      if (fileMode === 'ambos') setPrintBundle('single')
    }
    restorePrintTitle.current = restore
    window.addEventListener('afterprint', restore, { once: true })
    document.title = reportFileName(documentTitle, reportPeriod, reportPeriod === 'month' ? reportMonth : week, fileMode)
    try { window.print() } catch { restore(); setError('No se pudo abrir el diálogo de impresión.') }
  }

  function saveDayReports() {
    setCelebrate(false)
    setReportPeriod('week')
    setWeek(monday(date(today)))
    setPrintBundle('both')
  }

  useEffect(() => {
    if (printBundle !== 'both') return
    let cancelled = false
    const wait = async () => {
      await document.fonts.ready
      const start = performance.now()
      while (!cancelled && performance.now() - start < 5000) {
        const host = document.querySelector('.print-report-host')
        if (host?.querySelector('.report-grid') && host.querySelector('[data-layout-ready="true"]')) break
        await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
      }
      if (!cancelled) printReport('ambos')
    }
    void wait()
    return () => { cancelled = true }
  }, [printBundle])

  function importBackup(file: File) {
    file.text().then(async content => {
      const value: unknown = JSON.parse(content)
      if (!value || typeof value !== 'object' || !('clients' in value) || !('reviews' in value) || !('pending' in value) || !('closed' in value) || !Array.isArray(value.clients) || !Array.isArray(value.reviews) || !Array.isArray(value.pending) || !Array.isArray(value.closed)) throw Error('Formato inválido')
      if ('customActions' in value && (!Array.isArray(value.customActions) || !value.customActions.every(validCustomAction))) throw Error('Catálogo inválido')
      if (value.reviews.some(item => !item || typeof item !== 'object' || ('actionEntries' in item && (!validReviewActions(item.actionEntries) || item.actionSchemaVersion !== ACTION_SCHEMA_VERSION)))) throw Error('Acciones inválidas')
      if (value.reviews.some(item => 'issues' in item && !validReviewIssues(item.issues))) throw Error('Incidencias inválidas')
      if (await confirm({ title: '¿Restaurar respaldo?', message: 'Se restaurarán los registros operativos. El catálogo de clientes y cuentas se conserva desde la base de datos. Descargá una copia actual antes de continuar.', accept: 'Restaurar registros', danger: true })) {
        const store = withManagedClients(dbRef.current, value as Store)
        // Old backups must not tombstone immutable definitions or orphan their clients.
        const catalog = new Map((dbRef.current.customActions ?? []).map(item => [item.id, item]))
        for (const definition of store.customActions ?? []) {
          if (catalog.has(definition.id) && !samePayload(catalog.get(definition.id), definition)) throw Error('Definición histórica alterada')
          catalog.set(definition.id, definition)
        }
        store.customActions = [...catalog.values()]
        for (const definition of store.customActions) if (definition.clientId && !store.clients.some(item => item.id === definition.clientId)) {
          const client = dbRef.current.clients.find(item => item.id === definition.clientId)
          if (client) continue
          else throw Error('Cliente de acción inexistente')
        }
        if (onImport) await onImport(store)
        else setDb({ ...store, clients: sortClients(store.clients) })
        setNotice('Respaldo restaurado')
      }
    }).catch(() => setError('El respaldo no es válido.'))
  }

  async function toggleWeekClosed() {
    const message = closed ? '¿Reabrir esta semana para volver a editarla?' : '¿Cerrar esta semana y bloquear su edición?'
    if (!await confirm({ title: closed ? 'Reabrir semana' : 'Cerrar semana', message, accept: closed ? 'Reabrir' : 'Cerrar semana' })) return
    setDb(currentDb => ({
      ...currentDb,
      closed: closed ? currentDb.closed.filter(item => item !== week) : [...currentDb.closed, week],
    }))
    setNotice(closed ? 'Semana reabierta' : 'Semana cerrada')
  }

  function createAction(definition: CustomAction) {
    setDb(currentDb => ({ ...currentDb, customActions: [...(currentDb.customActions ?? []), definition] }))
    setNotice(definition.scope === 'client' ? 'Acción creada sólo para este cliente' : 'Acción creada para todos tus clientes')
  }

  const pageTitles: Record<Tab, { eyebrow: string; title: string; description: string }> = {
    jornada: { eyebrow: 'RESUMEN DIARIO', title: 'Mi jornada', description: 'Organizá las revisiones de hoy y resolvé tus pendientes.' },
    semana: { eyebrow: 'SEGUIMIENTO', title: 'Control semanal', description: 'Registrá el seguimiento diario de cada cliente.' },
    clientes: { eyebrow: 'CARTERA', title: 'Clientes', description: 'Un cliente por nombre: activá Meta Ads, Google o Meta orgánico sin duplicar la ficha.' },
    informes: { eyebrow: 'ENTREGABLES', title: 'Informes', description: 'Prepará un informe semanal o mensual, simple o detallado.' },
  }

  const title = pageTitles[tab]

  return <MotionConfig reducedMotion="user"><div className="app-shell">{confirmation}
    <header className="app-navigation screen">
      <div className="wordmark"><span className="wordmark-symbol">f.</span><div><strong>Informes FNG</strong><small>Mi libreta de trabajo</small></div></div>
      <LayoutGroup id="workspace-navigation"><nav aria-label="Navegación principal">
        {navItems.map(item => <motion.button whileHover={calm ? undefined : { scale: 1.035 }} whileTap={calm ? undefined : { scaleX: 1.06, scaleY: .9 }} transition={{ type: 'spring', stiffness: 450, damping: 18, mass: .55 }} key={item.id} aria-current={tab === item.id ? 'page' : undefined} className={tab === item.id ? 'active' : ''} onClick={() => navigate(item.id)}>{tab === item.id ? <NavigationIndicator /> : null}<span className="navigation-icon">{item.id === 'jornada' ? <AnimatedChart active={tab === item.id} /> : <Icon name={item.icon} />}</span><span className="navigation-label">{item.label}</span>{item.id === 'jornada' && pending.length > 0 ? <b>{pending.length}</b> : null}</motion.button>)}
      </nav></LayoutGroup>
      <div className="navigation-tools">{headerTools ?? <><span className="storage-indicator">Guardado local</span><ThemeToggle /></>}</div>
    </header>

    <div className="notebook-pages screen" inert={readOnly}><AnimatePresence mode="wait" initial={false} custom={direction} onExitComplete={() => requestAnimationFrame(() => window.scrollTo({ top: scrollPositions.current[tab] ?? 0, behavior: 'instant' }))}>
    <NotebookPage key={tab} name={tab} side={direction} onEntered={() => setTurningPage(false)}>
      <header className="page-header">
        <div><span className="eyebrow">{title.eyebrow}</span><h1>{title.title}</h1><p>{title.description}</p></div>
        <div className="header-actions"><span className="date-chip">{longToday}</span><button className="primary-button" onClick={() => openReview('', today)} disabled={active.length === 0}><Icon name="plus" />Registrar revisión</button></div>
      </header>

      {error ? <div role="alert" className="alert"><span>{error}</span><button onClick={() => setError('')} aria-label="Cerrar aviso"><Icon name="close" /></button></div> : null}
      {notice ? <div role="status" className="toast"><Icon name="check" />{notice}</div> : null}

      {tab === 'jornada' ? <>
        {(db.activity ?? []).some(event => event.status === 'pending' && event.date === today) ? <section className={`panel activity-inbox ${showActivity ? 'is-open' : ''}`}>
          <div className="panel-heading"><div><span className="section-kicker">COMPANION</span><h2>Actividad de tu PC</h2><p>Sesiones observadas; confirmá la revisión para completar el día.</p></div><button type="button" className="text-button" aria-expanded={showActivity} aria-controls="activity-records" onClick={() => setShowActivity(!showActivity)}>{showActivity ? 'Ocultar' : `Ver ${(db.activity ?? []).filter(event => event.status === 'pending' && event.date === today).length}`}<Icon name="chevron-right" size={15} /></button></div>
          <div id="activity-records" hidden={!showActivity}>{(db.activity ?? []).filter(event => event.status === 'pending' && event.date === today).map(event => <article key={event.id}><div><strong>{clients.find(client => client.id === event.clientId)?.name ?? `Cuenta sin vincular: ${event.accountCandidate ?? 'sin ID'}`}</strong><p>{platformLabel(observedService(event))} · {Math.floor(event.focusedMs / 60000)} min estimados · {event.navigationSignals} señales</p></div>{event.clientId ? <button className="secondary-button" onClick={() => openReview(event.clientId!, event.date, 'modal', false, observedService(event))}>{findReview(event.clientId, event.date, observedService(event)) ? 'Ver revisión' : 'Registrar revisión'}</button> : null}<button className="icon-button" aria-label="Descartar sesión" onClick={() => setDb(currentDb => ({ ...currentDb, activity: currentDb.activity?.map(item => item.id === event.id ? { ...item, status: 'dismissed' } : item) }))}><Icon name="close" /></button></article>)}</div>
        </section> : null}
        <div className="daily-overview"><section className="hero-panel">
          <div><span className="section-kicker">REVISIÓN DIARIA · META ADS</span><h2>{!targetsToday ? 'Sin obligación diaria hoy' : reportsReady ? 'Jornada obligatoria lista' : 'Seguimiento en curso'}</h2><p>{reviewsToday} de {targetsToday} cuentas Meta Ads revisadas. Google y orgánico se pueden seguir después.</p></div>
          <div className="progress-ring" style={{ '--progress': `${completion * 3.6}deg` } as React.CSSProperties}><span><b>{targetsToday ? `${completion}%` : '—'}</b><small>Meta Ads</small></span></div>
        </section>

        <section className="metrics-grid" aria-label="Resumen de la jornada">
          <article><span className="metric-icon success"><Icon name="check" /></span><div><small>Meta Ads revisados</small><strong>{reviewsToday}</strong><p>Con registro confirmado</p></div></article>
          <article><span className="metric-icon pending"><Icon name="clock" /></span><div><small>Meta Ads por revisar</small><strong>{Math.max(0, targetsToday - reviewsToday)}</strong><p>De lunes a viernes</p></div></article>
          <article><span className="metric-icon neutral"><Icon name="report" /></span><div><small>Pendientes abiertos</small><strong>{pending.length}</strong><p>Acciones para continuar</p></div></article>
        </section></div>

        <div className="dashboard-grid">
          <section className="panel daily-list">
            <div className="panel-heading"><div><span className="section-kicker">CUENTAS ACTIVAS</span><h2>Revisiones de hoy</h2></div><button className="text-button" onClick={() => navigate('semana')}>Ver semana <Icon name="chevron-right" /></button></div>
            <div className="search-box daily-search"><Icon name="search" /><input type="search" value={dailySearch} onChange={event => { if (selected?.mode === 'inline') closeReview(); setDailySearch(event.target.value) }} placeholder="Buscar en tus clientes" aria-label="Buscar en la jornada" /></div>
            <SlidingFilter label="Filtrar revisiones de hoy" className="daily-filter" value={dailyFilter} options={dailyFilters} onChange={filter => { if (selected?.mode === 'inline') closeReview(); setDailyFilter(filter) }} />
            {PLATFORMS.map(platform => {
              const accounts = active.filter(client => platformActive(client,platform))
              const visible = dailyClients.filter(client => platformActive(client,platform) && (dailyFilter === 'todos' || Boolean(findReview(client.id,today,platform)) === (dailyFilter === 'revisados')))
              const emptyText = !accounts.length ? 'Sin cuentas activas en esta plataforma.' : dailySearch.trim() ? 'No hay cuentas que coincidan con la búsqueda y el filtro.' : dailyFilter === 'revisados' ? 'Todavía no hay revisiones registradas hoy en esta plataforma.' : dailyFilter === 'pendientes' ? 'Todas las cuentas de esta plataforma están revisadas hoy.' : 'Sin cuentas para mostrar.'
              return <section key={platform} className="platform-section" data-service={platform} aria-label={`Revisiones ${platformLabel(platform)}`}><header className="platform-section-heading"><div><h3>{platformLabel(platform)}</h3><p className="service-cadence">{cadenceLabel(platform)}{dailyRequired(platform,today) ? ' · obligatoria hoy' : ' · opcional hoy'}</p></div><span>{accounts.length} {accounts.length === 1 ? 'cliente' : 'clientes'}</span></header>
            {visible.length ? <div className="review-list">{visible.map(clientItem => {
              const reviewItem = findReview(clientItem.id, today,platform)
              const expanded = selected?.mode === 'inline' && selected.id === clientItem.id && selected.day === today && selected.platform === platform
              const hasDraft = Boolean(drafts[draftKey(clientItem.id, today,platform)])
              const rowIssues = reviewItem?.issues ?? latestIssues(reviews,clientItem.id,platform,today,db.issueStates)
              const issueLabel = reviewIssueText({ issues: rowIssues })
              const tone = reviewConditionTone({ issues: rowIssues })
              const dayClosed = db.closed.includes(monday(date(today)))
              return <article key={clientItem.id} data-client-id={clientItem.id} data-platform={platform} className={`review-item ${expanded ? 'is-expanded' : ''} ${tone === 'alert' ? 'has-issue' : tone === 'paused' ? 'is-client-paused' : ''}`}>
              <div className="review-row-header"><button className="review-row" aria-expanded={expanded} aria-controls={`rapid-${platform}-${clientItem.id}`} onClick={() => expanded ? closeReview() : openReview(clientItem.id, today, 'inline',false,platform)}>
                <ReviewState reviewed={Boolean(reviewItem)} issue={tone === 'alert'} paused={tone === 'paused'} />
                <span className="review-name"><strong>{clientItem.name}</strong><small className={tone === 'alert' ? 'issue-text' : tone === 'paused' ? 'client-pause-text' : undefined}>{issueLabel ? `${issueLabel} · ` : ''}{reviewItem ? `${storyDaysLabel([reviewItem]) ? `Historia → ${storyDaysLabel([reviewItem])} · ` : ''}${storyDaysLabel([reviewItem], true, 'meta.post.scheduled') ? `Publicación → ${storyDaysLabel([reviewItem], true, 'meta.post.scheduled')} · ` : ''}${describeReviewActions(reviewItem) || reviewItem.observations || 'Revisión registrada'}` : 'Todavía sin revisar'}</small>{platform !== 'meta_ads' ? <small className="service-progress">{weeklyServiceProgress(reviews,clientItem.id,platform,today).label}</small> : null}</span>
                <ReviewStateLabel reviewed={Boolean(reviewItem)} issue={tone === 'alert'} paused={tone === 'paused'} label={hasDraft ? 'Borrador' : reviewItem ? tone === 'alert' ? 'Con alerta' : tone === 'paused' ? 'Pausa' : 'Revisado' : dailyRequired(platform,today) ? 'Pendiente' : 'Opcional'} />
                <Icon name="chevron-right" />
              </button>
              <div className="review-row-tools"><button type="button" className={`one-touch-review ${reviewItem ? 'is-confirmed' : ''}`} aria-disabled={Boolean(reviewItem) || dayClosed || hasDraft || expanded} onClick={() => { if (!dayClosed && !hasDraft && !expanded && !reviewItem) reviewWithoutChanges(clientItem.id,platform) }} aria-label={`${reviewItem ? 'Revisión confirmada' : 'Revisado sin cambios'}: ${clientItem.name}`}><Icon name="check" size={15} /><span>{reviewItem ? 'Revisado' : 'Sin cambios'}</span></button><button type="button" className="quick-register" disabled={dayClosed} onClick={() => expanded ? closeReview() : openReview(clientItem.id, today, 'inline',false,platform)} aria-label={`${expanded ? 'Cerrar registro' : reviewItem ? 'Editar revisión' : 'Registrar acciones'}: ${clientItem.name}`}>{expanded ? 'Cerrar' : hasDraft ? 'Continuar' : reviewItem ? 'Editar' : 'Registrar'}</button></div></div>
              <AnimatePresence initial={false}>{expanded ? <RapidReviewSection id={`rapid-${platform}-${clientItem.id}`} key="editor" label={`Registro rápido de ${clientItem.name}`} onKeyDown={reviewShortcut}>
                <div className="rapid-review-heading"><span>Borrador en este dispositivo · confirmá para completar</span><button type="button" className="text-button" onClick={() => setSelected({ ...selected!, mode: 'modal' })}>Edición detallada <Icon name="chevron-right" size={14} /></button></div>
                <ReviewIssues value={issues} onChange={setIssues} organic={platform === 'meta_organic'} />
                {reviewSignature(current) !== reviewSignature(formBase.current) ? <div className="draft-conflict" role="status">La revisión cambió. Conservamos tu borrador.<button type="button" onClick={reloadReview}>Cargar versión actual</button></div> : null}
                <QuickActions lockedPlatform={platform} clientId={selected?.id} catalog={db.customActions} onCreate={createAction} value={actionEntries} onChange={setActionEntries} compact storageKey={`fng-action-prefs:${userId ?? 'local'}`} />
                <details className="rapid-details"><summary>Notas y pendientes{actions || observations || pendingText ? ' · con contenido' : ' · opcional'}</summary><ReviewDetailsFields actions={actions} observations={observations} pendingText={pendingText} onActions={setActions} onObservations={setObservations} onPending={setPendingText} onAddPending={addPending} /></details>
              </RapidReviewSection> : null}</AnimatePresence>
              </article>
            })}</div> : <p className="platform-empty">{emptyText}</p>}</section>})}
          </section>

          <section className="panel tasks-panel" aria-label="Próximas acciones">
            <div className="panel-heading"><div><span className="section-kicker">PRÓXIMAS ACCIONES</span><h2>Mis pendientes</h2></div><span className="count-chip">{pending.length}</span></div>
            <p className="tasks-help">Pendientes guardados, de cualquier fecha. Las cuentas sin revisar están en «Por revisar».</p>
            {pending.length ? <div className="task-list">{pending.map(item => <div className="task-row" key={item.id}>
              <button className="task-check" onClick={() => resolvePending(item.id)} aria-label={`Completar pendiente: ${item.text}`}><Icon name="check" /></button>
              <div><div className="task-identity"><strong>{db.clients.find(clientItem => clientItem.id === item.clientId)?.name}</strong><span className="task-platform" data-service={item.service ?? item.platform ?? 'general'}>{item.service || item.platform ? platformLabel(item.service ?? item.platform!) : 'General'}</span></div><p>{item.text.trim()}</p></div>
            </div>)}</div> : <EmptyState icon="check" title="Sin pendientes abiertos" text="Agregá un «Nuevo pendiente» en una revisión. Las acciones ya realizadas, como programar una historia, no generan pendientes automáticamente." />}
          </section>
        </div>
      </> : null}

      {tab === 'semana' ? <section className="panel week-panel">
        <div className="panel-heading week-heading"><div><div className="inline-title"><span className="section-kicker">SEMANA DEL</span>{closed ? <span className="closed-badge"><Icon name="lock" size={13} />Cerrada</span> : null}</div><h2>{weekLabel}</h2><p>{inWeek.length} revisiones registradas en este período.</p></div><WeekPicker label={weekLabel} onPrevious={() => changeWeek(-1)} onNext={() => changeWeek(1)} /></div>
        {PLATFORMS.map(platform => <section className="platform-section" aria-label={`Semana ${platformLabel(platform)}`} key={platform}><header className="platform-section-heading"><div><h3>{platformLabel(platform)}</h3><p className="service-cadence">{cadenceLabel(platform)}</p></div><span>{active.filter(client => platformActive(client,platform)).length} clientes</span></header><div className="table-scroll"><table className="week-table"><thead><tr><th>Cliente</th>{days.map((day, index) => <th key={day}><span>{weekdays[index]}</span><small>{format(day)}</small></th>)}</tr></thead><tbody>{active.filter(client => platformActive(client,platform)).map(clientItem => <tr key={clientItem.id}><th><span className="client-avatar">{clientItem.name.slice(0, 2)}</span><strong>{clientItem.name}</strong></th>{days.map(day => {
          const reviewItem = findReview(clientItem.id, day,platform)
          const issue = reviewItem ? reviewIssueText(reviewItem) : ''
          const tone = reviewItem ? reviewConditionTone(reviewItem) : undefined
          return <td key={day}><button disabled={closed} className={`${reviewItem ? 'reviewed' : ''} ${tone === 'alert' ? 'has-issue' : tone === 'paused' ? 'is-client-paused' : ''}`} title={issue || undefined} onClick={() => openReview(clientItem.id, day,'modal',false,platform)} aria-label={`Revisión de ${clientItem.name} para ${day}${issue ? ` · ${issue}` : ''}`}>{reviewItem && conditionMark([reviewItem]) || (reviewItem ? <Icon name="check" /> : <Icon name="plus" size={15} />)}</button></td>
        })}</tr>)}</tbody></table></div></section>)}
        {!active.length ? <EmptyState icon="users" title="No hay clientes activos" text="Reactivá un cliente archivado o administrá el catálogo desde la base de datos." /> : null}
        <div className="panel-footer"><p><span className="legend-dot reviewed" />Revisado <span className="legend-dot" />Sin revisar</p><div><button className="secondary-button" onClick={toggleWeekClosed}><Icon name={closed ? 'unlock' : 'lock'} />{closed ? 'Reabrir semana' : 'Cerrar semana'}</button><button className="primary-button" onClick={() => { setPrintMode('grilla'); navigate('informes') }}><Icon name="print" />Preparar informe</button></div></div>
      </section> : null}

      {tab === 'clientes' ? <>
        <section className="panel client-toolbar">
          <div><span className="section-kicker">CARTERA</span><p className="helper-text">Cada cliente aparece una sola vez. Activá o archivá Meta Ads, Google o Meta orgánico por separado. En archivados podés eliminar la ficha y todo su historial.</p></div>
          <motion.button type="button" className="primary-button add-client" onClick={() => setClientServiceAdd({ platform: 'meta_ads' })} aria-label="Añadir cliente"><Icon name="plus" /><span>Añadir cliente</span></motion.button>
          <div className="backup-actions"><span>Respaldo de datos</span><div><button className="secondary-button" onClick={exportBackup}><Icon name="download" />Exportar</button><label className="secondary-button file-button"><Icon name="upload" />Importar<input type="file" accept=".json,application/json" onChange={event => { const file = event.target.files?.[0]; if (file) importBackup(file); event.target.value = '' }} /></label></div></div>
        </section>

        <section className="panel clients-panel">
          <div className="clients-controls"><div className="search-box"><Icon name="search" /><input value={clientSearch} onChange={event => setClientSearch(event.target.value)} placeholder="Buscar cliente" aria-label="Buscar cliente" /></div><SlidingFilter label="Filtrar clientes" value={clientFilter} options={clientFilters} onChange={setClientFilter} /></div>
          <div className="client-list-header client-list-header-unified"><span>Cliente</span><span>Áreas</span><span>Actividad</span><span>Acciones</span></div>
          {filteredClients.length ? <div className="client-management-list">{filteredClients.map(clientItem => {
            const reviewCount = reviews.filter(item => item.clientId === clientItem.id).length
            const pendingCount = db.pending.filter(item => item.clientId === clientItem.id && !item.resolved).length
            return <article key={clientItem.id} className="client-management-row client-management-row-unified">
              <div className="client-identity"><span className="client-avatar large">{clientItem.name.slice(0, 2)}</span><div><strong>{clientItem.name}</strong>{clientItem.advertisingAccounts?.length ? clientItem.advertisingAccounts.map(account => <small key={`${account.platform}:${account.accountId}`} className="account-binding"><span>{account.owner}</span><button type="button" title="Copiar ID de cuenta publicitaria" onClick={() => { navigator.clipboard.writeText(account.accountId).then(() => setNotice('ID de cuenta copiado')).catch(() => setError('No se pudo copiar el ID.')) }}>{account.platform === 'google_ads' ? 'Google Ads' : 'Meta'} · {formatAccountId(account)}</button></small>) : <small>Meta orgánico u otras áreas sin cuenta de pauta</small>}</div></div>
              <div className="client-platforms" role="group" aria-label={`Áreas de ${clientItem.name}`}>{PLATFORMS.map(platform => {
                const enabled = clientPlatforms(clientItem).includes(platform)
                if (!enabled) return <button type="button" key={platform} className="platform-chip is-add" onClick={() => setClientServiceAdd({ platform, clientId: clientItem.id })} aria-label={`Añadir ${platformLabel(platform)} a ${clientItem.name}`}>+ {platformLabel(platform)}</button>
                const active = platformActive(clientItem, platform)
                return <button type="button" key={platform} className={`platform-chip ${active ? 'is-active' : 'is-archived'}`} onClick={() => toggleClient(clientItem, platform)} aria-pressed={active} title={active ? `Archivar ${platformLabel(platform)}` : `Reactivar ${platformLabel(platform)}`}>{platformLabel(platform)}</button>
              })}</div>
              <div className="client-stats"><span><b>{reviewCount}</b> revisiones</span><span><b>{pendingCount}</b> pendientes</span></div>
              <div className="row-actions">{clientFilter === 'archivados' ? <button className="icon-button danger" onClick={() => void deleteClient(clientItem)} title="Eliminar cliente" aria-label={`Eliminar ${clientItem.name}`}><Icon name="trash" /></button> : null}</div>
            </article>
          })}</div> : <p className="platform-empty">{clientFilter === 'activos' ? 'No hay clientes activos. Añadí uno nuevo o reactivá un área archivada.' : 'No hay clientes archivados en todas sus áreas.'}</p>}
        </section>
        {clientServiceAdd ? <ClientServiceDialog platform={clientServiceAdd.platform} clients={clients} presetClientId={clientServiceAdd.clientId} onClose={() => setClientServiceAdd(null)} onSubmit={saveClientForService} /> : null}
      </> : null}

      {tab === 'informes' ? <div className="reports-layout">
        <section className="panel report-controls">
          <div><span className="section-kicker">PERÍODO</span><h2>{reportLabel}</h2></div>
          <div className="segmented report-period" aria-label="Período del informe"><button className={reportPeriod === 'week' ? 'active' : ''} onClick={() => setReportPeriod('week')}>Semanal</button><button className={reportPeriod === 'month' ? 'active' : ''} onClick={() => setReportPeriod('month')}>Histórico mensual</button></div>
          {reportPeriod === 'week' ? <WeekPicker label={weekLabel} onPrevious={() => changeWeek(-1)} onNext={() => changeWeek(1)} /> : <label className="report-title-label">Mes<input type="month" className="report-title-input" value={reportMonth} onChange={event => { if (/^\d{4}-(0[1-9]|1[0-2])$/.test(event.target.value)) setReportMonth(event.target.value) }} /></label>}
          <label className="report-title-label" htmlFor="report-title">Título del documento<input className="report-title-input" id="report-title" value={reportTitle} maxLength={80} onChange={event => setReportTitle(event.target.value)} placeholder="Informe Ian" /></label>
          <div className="report-mode" role="group" aria-label="Formato del informe"><span className="section-kicker">FORMATO DEL INFORME</span><button className={printMode === 'grilla' ? 'active' : ''} aria-pressed={printMode === 'grilla'} onClick={() => setPrintMode('grilla')}><span><Icon name="calendar" /></span><div><strong>Simple</strong><small>{reportPeriod === 'month' ? 'Resumen de clientes del mes' : 'Matriz de clientes por día'}</small></div><i>{printMode === 'grilla' ? <Icon name="check" size={14} /> : null}</i></button><button className={printMode === 'detalle' ? 'active' : ''} aria-pressed={printMode === 'detalle'} onClick={() => setPrintMode('detalle')}><span><Icon name="report" /></span><div><strong>Detallado</strong><small>Acciones y observaciones</small></div><i>{printMode === 'detalle' ? <Icon name="check" size={14} /> : null}</i></button></div>
          <div className="report-summary"><div><span>Revisiones</span><strong>{reportReviews.length}</strong></div><div><span>Clientes cubiertos</span><strong>{new Set(reportReviews.map(item => item.clientId)).size}</strong></div><div><span>Pendientes</span><strong>{reportPending.length}</strong></div></div>
          <div className="report-downloads"><button className="primary-button print-button" onClick={() => printReport()}><Icon name="print" />Imprimir o guardar PDF</button><button className="secondary-button" onClick={downloadPng} disabled={exportingImage}><Icon name="download" />{exportingImage ? 'Preparando imagen…' : 'Descargar PNG'}</button></div>
          <p className="helper-text">El navegador abrirá el diálogo de impresión. Elegí “Guardar como PDF” para generar el archivo.</p>
          <ReportArchivePanel title={documentTitle} today={today} week={week} confirm={confirm} buildPdf={buildPdf} />
          {onSync ? <div className="report-sync"><button className="secondary-button" disabled={syncingReport} onClick={async () => { setSyncingReport(true); try { await onSync(); setNotice('Estado sincronizado con la DB. Disponible en tus otros navegadores.'); } catch (error) { setError(error instanceof Error ? error.message : 'No se pudo sincronizar. Los pendientes siguen en este dispositivo.'); } finally { setSyncingReport(false) } }}><Icon name="check" />{syncingReport ? 'Sincronizando…' : 'Sincronizar con DB'}</button><p>Guardado automático por registro. Envía pendientes y recupera cambios; no guarda otra copia del informe.</p></div> : null}
        </section>

        <ReportPreview store={reportStore} week={week} month={reportPeriod === 'month' ? reportMonth : undefined} mode={printMode} title={documentTitle} />
      </div> : null}
    </NotebookPage></AnimatePresence></div>

    <footer className="site-footer screen"><a href="https://ian-pontorno-portfolio.vercel.app" target="_blank" rel="noopener noreferrer">© {new Date().getFullYear()} Ian Pontorno<span>Diseño y desarrollo</span><ExternalLink size={13} aria-hidden="true" /></a><a className="repository-link" href="https://github.com/Ian9Franco/INFORMES_FNG" target="_blank" rel="noopener noreferrer" aria-label="Ver el código de Informes FNG en GitHub"><svg width="19" height="19" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 0a8 8 0 0 0-2.53 15.59c.4.07.55-.17.55-.38v-1.49c-2.23.48-2.7-.95-2.7-.95-.36-.92-.89-1.17-.89-1.17-.73-.5.06-.49.06-.49.8.06 1.22.82 1.22.82.71 1.22 1.87.87 2.33.67.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.58.82-2.14-.08-.2-.36-1.02.08-2.12 0 0 .67-.22 2.2.82A7.65 7.65 0 0 1 8 3.87c.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.14 0 3.07-1.87 3.75-3.65 3.95.29.25.54.74.54 1.49v2.19c0 .21.15.46.55.38A8 8 0 0 0 8 0Z" /></svg><span>GitHub</span></a></footer>

    <AnimatePresence initial={false}>{selected?.mode === 'inline' ? <RapidSaveBar key="rapid-save" barRef={saveBarRef} onKeyDown={reviewShortcut}><div><strong>{client?.name}</strong><small>Borrador local · Ctrl/⌘ + Enter para guardar</small></div><button className="primary-button save-button" onClick={() => saveReview()} disabled={!client}><Icon name="check" size={16} />Guardar</button><button className="secondary-button save-next-button" onClick={() => saveReview(true)} disabled={!client}>Guardar y siguiente <Icon name="chevron-right" /></button></RapidSaveBar> : null}</AnimatePresence>
    {tab === 'jornada' ? <div className="day-save-bar screen" role="region" aria-label="Cierre de la jornada"><p>{reportsReady ? 'Listo para guardar el informe simple y el detallado de esta semana.' : `Faltan ${Math.max(0, targetsToday - reviewsToday)} ${targetsToday - reviewsToday === 1 ? 'revisión obligatoria' : 'revisiones obligatorias'} de Meta Ads.`}</p><button type="button" className="primary-button" disabled={!reportsReady || printBundle === 'both'} onClick={saveDayReports}><Icon name="print" />Guardar informes</button></div> : null}
    {celebrate ? <div className="day-celebration screen" role="dialog" aria-modal="true" aria-labelledby="day-done-title" onKeyDown={event => { if (event.key === 'Escape') setCelebrate(false) }}><div className="confetti" aria-hidden="true">{Array.from({ length: 16 }, (_, index) => <i key={index} style={{ left: `${6 + (index * 37) % 90}%`, background: ['#2d8a54', '#3c7dce', '#d08a32', '#e7c15a'][index % 4], animationDelay: `${index * 0.04}s` }} />)}</div><div className="day-celebration-card"><span className="section-kicker">JORNADA</span><h2 id="day-done-title">Terminaste lo obligatorio</h2><p>Meta Ads de hoy está completo. Podés guardar el informe simple y el detallado juntos, o seguir con Google y orgánico.</p><div className="day-celebration-actions"><button type="button" className="primary-button" onClick={saveDayReports}><Icon name="print" />Guardar informe simple y detallado</button><button type="button" className="secondary-button" onClick={() => setCelebrate(false)}>{optionalOpen ? `Seguir con ${optionalOpen} ${optionalOpen === 1 ? 'opcional' : 'opcionales'}` : 'Seguir en la jornada'}</button></div></div></div> : null}
    {undoReview ? <div className="quick-undo screen" role="status"><span>{clients.find(item => item.id === undoReview.clientId)?.name} · revisado sin cambios</span><button type="button" onClick={undoQuickReview}>Deshacer</button></div> : null}

    {selected?.mode === 'modal' ? <dialog ref={dialogRef} className={`review-modal screen ${closingReview ? 'is-closing' : ''}`} aria-labelledby="review-title" inert={closingReview} onKeyDown={reviewShortcut} onCancel={event => { event.preventDefault(); closeReview() }} onClick={event => { if (event.target === event.currentTarget) { const bounds = event.currentTarget.getBoundingClientRect(); if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) closeReview() } }}>
        <header><div><span className="section-kicker">REVISIÓN · {format(selected.day)}</span><h2 id="review-title">{client?.name ?? 'Nueva revisión'}</h2><p>Una revisión también cuenta si no hiciste cambios.</p></div><button className="icon-button" onClick={() => closeReview()} aria-label="Cerrar"><Icon name="close" /></button></header>
        <div className="review-modal-body">
        {reviewSignature(current) !== reviewSignature(formBase.current) ? <div className="draft-conflict" role="status">La revisión cambió. Conservamos tu borrador.<button type="button" onClick={reloadReview}>Cargar versión actual</button></div> : null}
        <div className="segmented review-platform-picker" aria-label="Plataforma de la revisión">{PLATFORMS.map(platform => <button type="button" key={platform} className={selected.platform === platform ? 'active' : ''} aria-pressed={selected.platform === platform} onClick={() => openReview(client && platformActive(client,platform) ? client.id : '',selected.day,'modal',false,platform)}>{platformLabel(platform)}</button>)}</div>
        <ClientPicker clients={active.filter(client => platformActive(client,selected.platform))} value={selected.id} onChange={id => openReview(id, selected.day)} />
        <ReviewIssues value={issues} onChange={setIssues} organic={selected.platform === 'meta_organic'} />
        <QuickActions lockedPlatform={selected.platform} clientId={selected?.id} catalog={db.customActions} onCreate={createAction} value={actionEntries} onChange={setActionEntries} storageKey={`fng-action-prefs:${userId ?? 'local'}`} />
        <ReviewDetailsFields actions={actions} observations={observations} pendingText={pendingText} onActions={setActions} onObservations={setObservations} onPending={setPendingText} onAddPending={addPending} />
        </div>
        <footer>{current ? <button className="danger-button" onClick={removeReview}><Icon name="trash" />Quitar revisión</button> : null}<div><button className="secondary-button" onClick={() => closeReview()}>Salir</button><button className="primary-button save-button" disabled={!client || closingReview} onClick={() => saveReview()}><Icon name="check" />Guardar revisión</button><button className="secondary-button save-next-button" disabled={!client || closingReview} onClick={() => saveReview(true)}>Guardar y siguiente</button></div></footer>
    </dialog> : null}

    <div ref={printHost} className="print-report-host" data-capture={capture ? `${capture.period}:${capture.id}:${capture.mode}` : 'screen'}>{capture ? <NotebookReport store={reportStore} week={capture.period === 'week' ? capture.id : week} month={capture.period === 'month' ? capture.id : undefined} mode={capture.mode} title={documentTitle} /> : printBundle === 'both' ? <><NotebookReport store={reportStore} week={week} mode="grilla" title={documentTitle} /><NotebookReport store={reportStore} week={week} mode="detalle" title={documentTitle} /></> : <NotebookReport store={reportStore} week={week} month={reportPeriod === 'month' ? reportMonth : undefined} mode={printMode} title={documentTitle} />}</div>
  </div></MotionConfig>
}
