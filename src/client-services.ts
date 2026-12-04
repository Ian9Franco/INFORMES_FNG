import type { AdvertisingAccount } from './account-catalog.ts'
import type { AdPlatform, Client } from './data.ts'
import { clientPlatforms, platformActive, PLATFORMS, togglePlatform } from './platforms.ts'
import { serviceProvider, type WorkService } from './work-services.ts'

export function normalizeAccountId(platform: AdPlatform, raw: string): string {
  const trimmed = raw.trim().replace(/^act_/i, '')
  return platform === 'google_ads' ? trimmed.replace(/-/g, '') : trimmed
}

export function materializeClientServices(client: Client): WorkService[] {
  if (client.services?.length) return [...client.services]
  return clientPlatforms(client)
}

export function clientsMissingService(clients: readonly Client[], service: WorkService): Client[] {
  return clients.filter(client => !materializeClientServices(client).includes(service))
}

export function accountForService(client: Client, service: WorkService): AdvertisingAccount | undefined {
  const platform = serviceProvider(service)
  return client.advertisingAccounts?.find(account => account.platform === platform)
}

export function validateServiceAccount(service: WorkService, accountId: string, owner: string): string | null {
  if (service === 'meta_organic') return null
  const platform = serviceProvider(service)
  const normalized = normalizeAccountId(platform, accountId)
  if (platform === 'google_ads' && !/^[0-9]{10}$/.test(normalized)) return 'Google Ads necesita un ID de diez dígitos.'
  if (platform === 'meta_ads' && !/^[1-9][0-9]{0,29}$/.test(normalized)) return 'Meta Ads necesita un ID numérico válido.'
  if (owner.trim().length > 120) return 'El titular es demasiado largo.'
  return null
}

export function addServiceToClient(
  client: Client,
  service: WorkService,
  account?: { accountId: string; owner: string },
): Client {
  const services = new Set(materializeClientServices(client))
  services.add(service)
  const archived = new Set(
    client.active
      ? client.archivedServices ?? PLATFORMS.filter(item => client.archivedPlatforms?.includes(serviceProvider(item)))
      : materializeClientServices(client),
  )
  archived.delete(service)

  let advertisingAccounts = [...(client.advertisingAccounts ?? [])]
  if (service === 'meta_ads' || service === 'google_ads') {
    const platform = serviceProvider(service)
    const accountId = normalizeAccountId(platform, account?.accountId ?? '')
    const owner = account?.owner?.trim() ?? ''
    const error = validateServiceAccount(service, accountId, owner)
    if (error) throw new Error(error)
    advertisingAccounts = advertisingAccounts.filter(item => item.platform !== platform)
    advertisingAccounts.push({ platform, accountId, owner })
  }

  const archivedServices = PLATFORMS.filter(item => archived.has(item))
  const { archivedPlatforms: _legacyArchive, ...base } = client
  return {
    ...base,
    active: PLATFORMS.some(item => services.has(item) && !archived.has(item)),
    services: PLATFORMS.filter(item => services.has(item)),
    archivedServices: archivedServices.length ? archivedServices : undefined,
    advertisingAccounts: advertisingAccounts.length ? advertisingAccounts : undefined,
  }
}

export function createClientForService(
  id: string,
  name: string,
  service: WorkService,
  account?: { accountId: string; owner: string },
): Client {
  const trimmed = name.trim()
  if (!trimmed) throw new Error('Escribí el nombre del cliente.')
  if (trimmed.length > 120) throw new Error('El nombre es demasiado largo.')
  return addServiceToClient({ id, name: trimmed, active: true }, service, account)
}

export function archiveClientService(client: Client, service: WorkService): Client {
  if (!materializeClientServices(client).includes(service)) return client
  if (!platformActive(client, service)) return client
  return togglePlatform(client, service)
}