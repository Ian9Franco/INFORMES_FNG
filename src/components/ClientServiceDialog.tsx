'use client'

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { Client } from '../data'
import { clientsMissingService, createClientForService, addServiceToClient, validateServiceAccount } from '../client-services'
import { serviceLabel, type WorkService } from '../work-services'

type Mode = 'new' | 'existing'

export default function ClientServiceDialog({
  platform,
  clients,
  presetClientId,
  onClose,
  onSubmit,
}: {
  platform: WorkService
  clients: readonly Client[]
  presetClientId?: string
  onClose: () => void
  onSubmit: (client: Client) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const needsAccount = platform !== 'meta_organic'
  const missing = useMemo(() => clientsMissingService(clients, platform), [clients, platform])
  const [mode, setMode] = useState<Mode>((presetClientId || missing.length) ? 'existing' : 'new')
  const [name, setName] = useState('')
  const [clientId, setClientId] = useState(presetClientId ?? missing[0]?.id ?? '')
  const [accountId, setAccountId] = useState('')
  const [owner, setOwner] = useState('')
  const [error, setError] = useState('')

  useEffect(() => { dialog.current?.showModal() }, [])
  useEffect(() => { if (!missing.some(client => client.id === clientId)) setClientId(missing[0]?.id ?? '') }, [clientId, missing])

  function submit() {
    setError('')
    try {
      const account = needsAccount ? { accountId, owner } : undefined
      if (needsAccount) {
        const validation = validateServiceAccount(platform, accountId, owner)
        if (validation) { setError(validation); return }
      }
      if (mode === 'new') {
        onSubmit(createClientForService(crypto.randomUUID(), name, platform, account))
      } else {
        const current = clients.find(client => client.id === clientId)
        if (!current) { setError('Elegí un cliente de la lista.'); return }
        onSubmit(addServiceToClient(current, platform, account))
      }
      onClose()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'No se pudo guardar el cliente.')
    }
  }

  return <dialog ref={dialog} className="review-modal screen" aria-labelledby={titleId} onCancel={event => { event.preventDefault(); onClose() }} onClick={event => { if (event.target === event.currentTarget) onClose() }}>
    <header>
      <div>
        <span className="section-kicker">CARTERA · {serviceLabel(platform).toUpperCase()}</span>
        <h2 id={titleId}>Añadir a {serviceLabel(platform)}</h2>
        <p>{presetClientId ? 'Se añadirá esta área al cliente elegido sin duplicar su ficha.' : 'Cada cliente tiene una sola ficha. Podés activar o archivar cada área por separado.'}</p>
      </div>
      <button type="button" className="icon-button" aria-label="Cerrar" onClick={onClose}>×</button>
    </header>
    <div className="review-modal-body">
      <div className="segmented review-platform-picker" role="tablist" aria-label="Tipo de alta">
        <button type="button" className={mode === 'new' ? 'active' : ''} aria-pressed={mode === 'new'} onClick={() => setMode('new')}>Cliente nuevo</button>
        <button type="button" className={mode === 'existing' ? 'active' : ''} aria-pressed={mode === 'existing'} disabled={!missing.length} onClick={() => setMode('existing')}>Cliente existente</button>
      </div>
      {mode === 'new' ? <label className="report-title-label">Nombre<input className="report-title-input" value={name} maxLength={120} onChange={event => setName(event.target.value)} placeholder="Nombre comercial" autoFocus /></label>
        : <label className="report-title-label">Cliente<select className="report-title-input" value={clientId} onChange={event => setClientId(event.target.value)}>
            {missing.map(client => <option key={client.id} value={client.id}>{client.name}</option>)}
          </select></label>}
      {needsAccount ? <>
        <label className="report-title-label">ID de cuenta<input className="report-title-input" value={accountId} onChange={event => setAccountId(event.target.value)} placeholder={platform === 'google_ads' ? '10 dígitos sin guiones' : 'ID numérico Meta'} inputMode="numeric" /></label>
        <label className="report-title-label">Titular <small>(opcional)</small><input className="report-title-input" value={owner} maxLength={120} onChange={event => setOwner(event.target.value)} placeholder="Nombre del titular" /></label>
      </> : <p className="helper-text">Meta orgánico no requiere cuenta de pauta.</p>}
      {error ? <p className="new-client-error" role="alert">{error}</p> : null}
      <footer className="day-celebration-actions">
        <button type="button" className="secondary-button" onClick={onClose}>Cancelar</button>
        <button type="button" className="primary-button" onClick={submit}>Guardar en {serviceLabel(platform)}</button>
      </footer>
    </div>
  </dialog>
}