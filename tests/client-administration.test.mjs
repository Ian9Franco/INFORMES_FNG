import test from 'node:test'
import assert from 'node:assert/strict'
import { formatAccountId } from '../src/account-catalog.ts'
import { isClientFullyArchived, mergeDuplicateClients, purgeClientFromStore, sortClients, withManagedClients } from '../src/clients.ts'
import { initial } from '../src/data.ts'
import { platformActive } from '../src/platforms.ts'
import { readdir, readFile } from 'node:fs/promises'

test('new workspaces never ship or regenerate a private customer catalog',()=>{
  assert.deepEqual(initial(),{clients:[],reviews:[],pending:[],closed:[]})
})
test('frontend source cannot contain hardcoded numeric account/context IDs',async()=>{
  for(const file of await readdir(new URL('../src/',import.meta.url),{recursive:true})) {
    if(!/\.(?:ts|tsx)$/.test(file))continue
    const source=await readFile(new URL(`../src/${file.replaceAll('\\','/')}`,import.meta.url),'utf8')
    assert.doesNotMatch(source,/["'`]\d{8,}["'`]/,file)
  }
})
test('Google IDs have display-only hyphens and large Meta IDs remain strings',()=>{
  assert.equal(formatAccountId({platform:'google_ads',accountId:'9000000001'}),'900-000-0001')
  assert.equal(formatAccountId({platform:'meta_ads',accountId:'90000000000000001'}),'90000000000000001')
})
test('clients are sorted alphabetically without mutating their source',()=>{
  const clients=[{id:'z',name:'ZETA'},{id:'a',name:'ÁLAMO'}]
  assert.deepEqual(sortClients(clients).map(c=>c.id),['a','z'])
  assert.equal(clients[0].id,'z')
})
test('backups cannot add, remove, rename or rebind managed clients',()=>{
  const current={clients:[{id:'a',name:'Privado',active:false,advertisingAccounts:[{platform:'google_ads',accountId:'9000000001',owner:''}]}],reviews:[],pending:[],closed:[]}
  const restored=withManagedClients(current,{clients:[{id:'attacker',name:'Otro',active:true}],reviews:[{id:'r',clientId:'a'}],pending:[],closed:[]})
  assert.equal(restored.clients,current.clients)
  assert.equal(restored.reviews.length,1)
  assert.throws(()=>withManagedClients(current,{clients:[],reviews:[{id:'r',clientId:'missing'}],pending:[],closed:[]}),/inexistentes/)
})
test('duplicate clients with the same name merge into one canonical record',()=>{
  const store={
    clients:[
      {id:'meta',name:'Hotel Demo',active:true,services:['meta_ads'],advertisingAccounts:[{platform:'meta_ads',accountId:'9000000000000001',owner:''}]},
      {id:'google',name:'hotel demo',active:true,services:['google_ads'],advertisingAccounts:[{platform:'google_ads',accountId:'9000000001',owner:''}]},
    ],
    reviews:[{id:'r1',clientId:'google',date:'2026-10-14',createdAt:'2026-10-14T12:00:00Z',actions:'',observations:'Nota',platform:'google_ads'}],
    pending:[],
    closed:[],
  }
  const merged=mergeDuplicateClients(store)
  assert.equal(merged.clients.length,1)
  assert.equal(merged.clients[0].id,'google')
  assert.deepEqual(merged.clients[0].services?.sort(),['google_ads','meta_ads'])
  assert.equal(merged.reviews[0].clientId,'google')
  assert.equal(platformActive(merged.clients[0],'google_ads'),true)
})
test('purge removes every local record tied to a client',()=>{
  const store={
    clients:[{id:'c',name:'Cliente',active:false,services:['meta_organic'],archivedServices:['meta_organic']}],
    reviews:[{id:'r',clientId:'c',date:'2026-10-14',createdAt:'2026-10-14T12:00:00Z',actions:'',observations:''}],
    pending:[{id:'p',clientId:'c',text:'Pendiente',resolved:false}],
    closed:[],
    customActions:[{id:'custom.00000000-0000-4000-8000-000000000001',label:'Propia',platform:'meta_ads',scope:'client',clientId:'c'}],
    activity:[{id:'e',platform:'meta_ads',accountCandidate:null,clientId:'c',startedAt:'2026-10-14T12:00:00Z',endedAt:'2026-10-14T12:30:00Z',focusedMs:1,navigationSignals:1,date:'2026-10-14',status:'pending'}],
    issueStates:[{id:'s',clientId:'c',service:'meta_organic',date:'2026-10-14',reviewId:'r',issues:[]}],
  }
  const purged=purgeClientFromStore(store,'c')
  assert.equal(purged.clients.length,0)
  assert.equal(purged.reviews.length,0)
  assert.equal(purged.pending.length,0)
  assert.equal(purged.customActions?.length,0)
  assert.equal(purged.activity?.length,0)
  assert.equal(purged.issueStates?.length,0)
  assert.equal(isClientFullyArchived(store.clients[0]),true)
})