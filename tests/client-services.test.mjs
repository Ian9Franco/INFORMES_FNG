import test from 'node:test'
import assert from 'node:assert/strict'
import { addServiceToClient, clientsMissingService, createClientForService, normalizeAccountId } from '../src/client-services.ts'
import { clientPlatforms, platformActive } from '../src/platforms.ts'

test('per-service add keeps other areas untouched and materializes services', () => {
  const googleOnly = { id: 'g', name: 'GOOGLE', active: true, services: ['google_ads'], advertisingAccounts: [{ platform: 'google_ads', accountId: '9000000001', owner: '' }] }
  const withOrganic = addServiceToClient(googleOnly, 'meta_organic')
  assert.deepEqual(withOrganic.services, ['google_ads', 'meta_organic'])
  assert.equal(withOrganic.advertisingAccounts?.length, 1)
  assert.equal(platformActive(withOrganic, 'google_ads'), true)
  assert.equal(platformActive(withOrganic, 'meta_organic'), true)
})

test('new clients are created only in the requested service', () => {
  const meta = createClientForService('m', 'NUEVO META', 'meta_ads', { accountId: '9000000000000001', owner: 'Dueño' })
  assert.deepEqual(meta.services, ['meta_ads'])
  assert.equal(meta.advertisingAccounts?.[0]?.accountId, '9000000000000001')
  assert.equal(platformActive(meta, 'meta_ads'), true)
  assert.equal(platformActive(meta, 'google_ads'), false)
  assert.equal(normalizeAccountId('google_ads', '900-000-0001'), '9000000001')
})

test('existing clients without the service can be listed for assignment', () => {
  const clients = [
    { id: 'a', name: 'A', active: true, services: ['meta_ads'], advertisingAccounts: [{ platform: 'meta_ads', accountId: '9000000000000001', owner: '' }] },
    { id: 'b', name: 'B', active: true, services: ['google_ads'], advertisingAccounts: [{ platform: 'google_ads', accountId: '9000000001', owner: '' }] },
  ]
  assert.deepEqual(clientsMissingService(clients, 'meta_organic').map(c => c.id), ['a', 'b'])
  assert.deepEqual(clientPlatforms(addServiceToClient(clients[1], 'meta_organic')).sort(), ['google_ads', 'meta_organic'])
})