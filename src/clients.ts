import { normalizeName } from './account-catalog.ts'
import { addServiceToClient, materializeClientServices } from './client-services.ts'
import type { Client, Store } from './data.ts'
import { activePlatforms, clientPlatforms, platformActive, PLATFORMS } from './platforms.ts'
import type { WorkService } from './work-services.ts'

const alphabet = new Intl.Collator('es-AR', { sensitivity: 'base', numeric: true })
export function sortClients<T extends { name: string; id: string }>(clients: readonly T[]): T[] {
  return [...clients].sort((a, b) => alphabet.compare(a.name, b.name) || a.id.localeCompare(b.id))
}

/** Backups restore operational records, never add/remove/rename/rebind managed clients. */
export function withManagedClients(current: Store, imported: Store): Store {
  const ids = new Set(current.clients.map(client => client.id))
  if ([...imported.reviews, ...imported.pending, ...(imported.customActions ?? []).filter(action => action.scope === 'client')].some(item => !item.clientId || !ids.has(item.clientId))) throw Error('El respaldo contiene clientes inexistentes. Administralos primero desde la base de datos.')
  return { ...imported, clients: current.clients, accountCatalogVersion: current.accountCatalogVersion, ...(current.issueStates ? { issueStates: current.issueStates } : {}) }
}

export function isClientFullyArchived(client: Client): boolean {
  const platforms = clientPlatforms(client)
  return platforms.length > 0 && activePlatforms(client).length === 0
}

export function purgeClientFromStore(store: Store, clientId: string): Store {
  return {
    ...store,
    clients: store.clients.filter(client => client.id !== clientId),
    reviews: store.reviews.filter(review => review.clientId !== clientId),
    pending: store.pending.filter(task => task.clientId !== clientId),
    activity: store.activity?.filter(event => event.clientId !== clientId),
    issueStates: store.issueStates?.filter(state => state.clientId !== clientId),
    customActions: store.customActions?.filter(action => action.scope !== 'client' || action.clientId !== clientId),
  }
}

function mergeArchivedServices(clients: readonly Client[]): WorkService[] {
  const services = new Set<WorkService>()
  for (const client of clients) for (const service of materializeClientServices(client)) services.add(service)
  return PLATFORMS.filter(service => services.has(service) && !clients.some(client => materializeClientServices(client).includes(service) && platformActive(client, service)))
}

function pickCanonical(clients: readonly Client[], reviews: Store['reviews']): Client {
  const score = (client: Client) => reviews.filter(review => review.clientId === client.id).length
  return [...clients].sort((a, b) => score(b) - score(a) || a.id.localeCompare(b.id))[0]
}

function mergeClientGroup(clients: readonly Client[], reviews: Store['reviews']): Client {
  const canonical = pickCanonical(clients, reviews)
  let merged = { ...canonical }
  for (const client of clients) {
    if (client.id === canonical.id) continue
    for (const service of materializeClientServices(client)) {
      if (materializeClientServices(merged).includes(service)) continue
      const account = client.advertisingAccounts?.find(item => item.platform === (service === 'google_ads' ? 'google_ads' : 'meta_ads'))
      merged = addServiceToClient(merged, service, account ? { accountId: account.accountId, owner: account.owner } : undefined)
    }
  }
  const archivedServices = mergeArchivedServices(clients)
  return {
    ...merged,
    name: canonical.name,
    active: materializeClientServices(merged).some(service => !archivedServices.includes(service)),
    archivedServices: archivedServices.length ? archivedServices : undefined,
  }
}

function reviewRichness(review: Store['reviews'][number]) {
  const entries = review.actionEntries?.length ?? 0
  return (review.actions.trim() ? 1 : 0) + (review.observations.trim() ? 1 : 0) + entries + (review.issues?.length ?? 0)
}

/** Collapse legacy per-platform rows that share the same normalized name. Idempotent when names are already unique. */
export function mergeDuplicateClients(store: Store): Store {
  const groups = new Map<string, Client[]>()
  for (const client of store.clients) {
    const key = normalizeName(client.name)
    groups.set(key, [...(groups.get(key) ?? []), client])
  }
  const duplicateIds = new Set<string>()
  const replacements = new Map<string, string>()
  const mergedClients: Client[] = []
  for (const group of groups.values()) {
    if (group.length === 1) { mergedClients.push(group[0]); continue }
    const canonical = pickCanonical(group, store.reviews)
    const merged = mergeClientGroup(group, store.reviews)
    mergedClients.push(merged)
    for (const client of group) {
      if (client.id === merged.id) continue
      duplicateIds.add(client.id)
      replacements.set(client.id, merged.id)
    }
  }
  if (!duplicateIds.size) return store

  const remap = (clientId: string) => replacements.get(clientId) ?? clientId
  const reviewKey = (review: Store['reviews'][number]) => `${remap(review.clientId)}:${review.date}:${review.service ?? review.platform ?? 'legacy'}`
  const keptReviews = new Map<string, Store['reviews'][number]>()
  for (const review of store.reviews) {
    const next = { ...review, clientId: remap(review.clientId) }
    const key = reviewKey(next)
    const existing = keptReviews.get(key)
    if (!existing || reviewRichness(next) > reviewRichness(existing)) keptReviews.set(key, next)
  }

  return {
    ...store,
    clients: sortClients(mergedClients),
    reviews: [...keptReviews.values()],
    pending: store.pending.map(task => ({ ...task, clientId: remap(task.clientId) })),
    activity: store.activity?.map(event => ({ ...event, clientId: event.clientId ? remap(event.clientId) : event.clientId })),
    issueStates: store.issueStates?.map(state => ({ ...state, clientId: remap(state.clientId) })),
    customActions: store.customActions?.map(action => action.scope === 'client' && action.clientId ? { ...action, clientId: remap(action.clientId) } : action),
  }
}

export function mergeDuplicateClientsIfNeeded(store: Store): Store {
  const merged = mergeDuplicateClients(store)
  return merged.clients.length === store.clients.length ? store : merged
}