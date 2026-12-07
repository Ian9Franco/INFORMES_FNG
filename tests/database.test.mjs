import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

test('isolated PostgreSQL: CAS, RLS, account matching, event deduplication and lifecycle guards', async () => {
  const db = new PGlite()
  try {
    await db.exec(`create schema auth; create table auth.users(id uuid primary key,email text); create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$; create role anon; create role authenticated; grant usage on schema auth to anon,authenticated; grant execute on function auth.uid() to anon,authenticated; create table public.workspaces(user_id uuid,data jsonb);`)
    const files=(await readdir(new URL('../supabase/migrations/',import.meta.url))).filter(file=>file.endsWith('.sql')&&!file.includes('create_personal_workspaces')).sort()
    for (const file of files) {
      const sql = await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url),'utf8')
      await db.exec(sql.replace('alter publication supabase_realtime add table public.fng_records;',''))
    }
    const a='00000000-0000-4000-8000-000000000001',b='00000000-0000-4000-8000-000000000002'
    await db.exec(`insert into auth.users values('${a}','a@example.invalid'),('${b}','b@example.invalid'); set role authenticated; select set_config('request.jwt.claim.sub','${a}',false);`)
    const write = changes => db.query('select * from public.fng_apply_changes($1::jsonb)',[JSON.stringify(changes)])
    const adminWrite=async changes=>{await db.exec('reset role');try{return await write(changes)}finally{await db.exec('set role authenticated')}}
    const client={kind:'client',id:'c',expectedVersion:0,payload:{id:'c',name:'CLIENTE',active:true,services:['meta_ads'],advertisingAccounts:[{platform:'meta_ads',accountId:'987654321',owner:''}]}}
    await write([client])
    await write([{kind:'client',id:'organic',expectedVersion:0,payload:{id:'organic',name:'ORGÁNICO',active:true,services:['meta_organic']}}])
    await assert.rejects(write([{...client,expectedVersion:1,payload:{...client.payload,id:'otro'}}]),/cartera|ID/)
    const review={kind:'review',id:'r',expectedVersion:0,payload:{id:'r',clientId:'c',date:'2026-10-14',actions:'Acción',observations:'Nota',createdAt:'2026-10-14T12:00:00Z'}}
    await write([review])
    await assert.rejects(write([{...review,payload:{...review.payload,observations:'Stale'}}]),/FNG_CONFLICT/)
    await write([{...review,expectedVersion:1,payload:{...review.payload,observations:'Nueva'}}])
    assert.equal((await db.query("select version from public.fng_records where kind='review'")).rows[0].version,2)
    await assert.rejects(write([{...client,expectedVersion:1,deleted:true}]),/archivadas|historial|sólo se permite/)
    await write([{kind:'closure',id:'2026-10-12',expectedVersion:0,payload:{id:'2026-10-12'}}])
    await assert.rejects(write([{...review,expectedVersion:2,payload:{...review.payload,observations:'Cerrada'}}]),/cerrada/)
    await write([{...review,expectedVersion:2,payload:{...review.payload,observations:'Restaurada'}},{kind:'closure',id:'2026-10-12',expectedVersion:1,deleted:true,payload:{id:'2026-10-12'}}])
    assert.equal((await db.query("select payload->>'observations' as note from public.fng_records where kind='review'")).rows[0].note,'Restaurada')
    const story={id:'s',typeId:'meta.story.scheduled',quantity:2,source:'manual',evidence:'user_confirmed',scheduledDays:['mon','thu']}
    const storyReview={...review,expectedVersion:3,payload:{...review.payload,actionSchemaVersion:1,actionEntries:[story]}}
    await write([storyReview])
    assert.deepEqual((await db.query("select payload->'actionEntries'->0->'scheduledDays' as days from public.fng_records where kind='review'")).rows[0].days,['mon','thu'])
    for(const scheduledDays of [[],['bad'],['mon','mon'],[1],[null]]) await assert.rejects(write([{...storyReview,expectedVersion:4,payload:{...storyReview.payload,actionEntries:[{...story,scheduledDays}]}}]),/Días programados/)
    const counted={...story,quantity:5,scheduledDays:['sat','sun'],storyCounts:[{day:'sat',quantity:3},{day:'sun',quantity:2}]}
    await write([{...storyReview,expectedVersion:4,payload:{...storyReview.payload,actionEntries:[counted]}}])
    await assert.rejects(write([{...storyReview,expectedVersion:5,payload:{...storyReview.payload,actionEntries:[{...counted,quantity:4}]}}]),/no coincide con el reparto/)
    const ending={id:'camp',typeId:'meta.campaign.created',quantity:1,source:'manual',evidence:'user_confirmed',endsOn:'2026-12-24'}
    await write([{...storyReview,expectedVersion:5,payload:{...storyReview.payload,actionEntries:[ending]}}])
    await assert.rejects(write([{...storyReview,expectedVersion:6,payload:{...storyReview.payload,actionEntries:[{...ending,endsOn:'2026-02-31'}]}}]),/Fecha de fin/)
    await assert.rejects(write([{...storyReview,expectedVersion:6,payload:{...storyReview.payload,actionEntries:[{...story,endsOn:'2026-12-24'}]}}]),/Fecha de fin/)
    const titled={id:'ads',typeId:'meta.ad.created',quantity:2,source:'manual',evidence:'user_confirmed',itemTitles:['Promo A','Promo B']}
    await write([{...storyReview,expectedVersion:6,payload:{...storyReview.payload,actionEntries:[titled]}}])
    await write([{...storyReview,expectedVersion:7,payload:{...storyReview.payload,actionEntries:[{...titled,itemTitles:['A','B','C']}]}}])
    await assert.rejects(write([{...storyReview,expectedVersion:8,payload:{...storyReview.payload,actionEntries:[{...story,id:'budget',typeId:'meta.budget.updated',scheduledDays:undefined,itemTitles:['Nope']}]}}]),/Títulos de acción/)
    await assert.rejects(write([{...storyReview,expectedVersion:8,payload:{...storyReview.payload,actionEntries:[{...story,quantity:0}]}}]),/Acción inválida/)
    const namedDays={...counted,storyCounts:[{day:'sat',quantity:3,titles:['2026-11-SiamoAperti-V1.0-IH','Otra']},{day:'sun',quantity:2}]}
    await write([{...storyReview,expectedVersion:8,payload:{...storyReview.payload,actionEntries:[namedDays]}}])
    await assert.rejects(write([{...storyReview,expectedVersion:9,payload:{...storyReview.payload,actionEntries:[{...namedDays,storyCounts:[{day:'sat',quantity:3,titles:['A','B','C','D']},{day:'sun',quantity:2}]}]}}]),/Títulos de historias/)
    const definition={id:'custom.00000000-0000-4000-8000-000000000003',label:'Actualicé catálogo',platform:'meta_ads',scope:'client',clientId:'c'}
    const custom={...story,id:'custom-entry',typeId:definition.id,customDefinition:definition}; delete custom.scheduledDays
    const disposableAction={...definition,id:'custom.00000000-0000-4000-8000-0000000000aa',label:'Disposable client action'}
    await write([{kind:'action',id:disposableAction.id,expectedVersion:0,payload:disposableAction}])
    await write([{kind:'action',id:disposableAction.id,expectedVersion:1,payload:disposableAction,deleted:true}])
    assert.equal((await db.query("select deleted from public.fng_records where kind='action' and id=$1",[disposableAction.id])).rows[0].deleted,true)
    const customReview={...storyReview,expectedVersion:9,payload:{...storyReview.payload,actionEntries:[custom,{...story,id:'post',typeId:'meta.post.scheduled'}]}}
    // Reversed order must still create the definition before the review.
    await write([customReview,{kind:'action',id:definition.id,expectedVersion:0,payload:definition}])
    await assert.rejects(write([{...customReview,expectedVersion:10,payload:{...customReview.payload,actionEntries:[{...custom,customDefinition:{...definition,label:'Alterada'}}]}}]),/alterada/)
    await assert.rejects(write([{kind:'action',id:definition.id,expectedVersion:1,payload:{...definition,scope:'general'}}]),/general|inmutables/)
    const secondClient={...client,id:'d',expectedVersion:0,payload:{id:'d',name:'OTRO',active:true,services:['meta_organic']}}
    await adminWrite([secondClient])
    const otherReview={...customReview,id:'other',expectedVersion:0,payload:{...customReview.payload,id:'other',clientId:'d'}}
    await assert.rejects(write([otherReview]),/otro cliente/)
    const general={...definition,id:'custom.00000000-0000-4000-8000-000000000004',scope:'general'}; delete general.clientId
    const generalEntry={...custom,typeId:general.id,customDefinition:general}
    await write([{...otherReview,payload:{...otherReview.payload,actionEntries:[generalEntry]}},{kind:'action',id:general.id,expectedVersion:0,payload:general}])
    await write([{...customReview,expectedVersion:10,payload:{...customReview.payload,actionEntries:[generalEntry]}}])
    await assert.rejects(write([{kind:'action',id:general.id,expectedVersion:1,payload:general,deleted:true}]),/historial|conservan/)
    await assert.rejects(write([{kind:'action',id:'custom.00000000-0000-4000-8000-000000000005',expectedVersion:0,payload:{...general,id:'custom.00000000-0000-4000-8000-000000000005'}}]),/unique/)
    const events=[{id:'00000000-0000-4000-8000-000000000999',platform:'meta_ads',accountCandidate:'987654321',startedAt:new Date(Date.now()-600000).toISOString(),endedAt:new Date().toISOString(),focusedMs:600000,navigationSignals:4}]
    await db.query('select public.fng_ingest_activity($1::jsonb)',[JSON.stringify(events)])
    await db.query('select public.fng_ingest_activity($1::jsonb)',[JSON.stringify(events)])
    const result=await db.query("select client_id, payload->>'clientId' as mapped from public.fng_records where kind='event'")
    assert.equal(result.rows.length,1)
    assert.equal(result.rows[0].mapped,'c')
    const liveClient=(await db.query("select version,payload from public.fng_records where kind='client' and id='c'")).rows[0]
    await adminWrite([{kind:'client',id:'c',expectedVersion:liveClient.version,payload:{...liveClient.payload,services:['meta_ads','google_ads'],advertisingAccounts:[...liveClient.payload.advertisingAccounts,{platform:'google_ads',accountId:'9000000035',owner:'Urbano Propiedades'}]}},{kind:'client',id:'meta-only',expectedVersion:0,payload:{id:'meta-only',name:'META DISTINTO',active:true,services:['meta_ads'],advertisingAccounts:[{platform:'meta_ads',accountId:'9000000035',owner:''}]}}])
    const google={...events[0],id:'00000000-0000-4000-8000-000000000998',platform:'google_ads',accountCandidate:'9000000035'}
    await db.query('select public.fng_ingest_activity($1::jsonb)',[JSON.stringify([google])])
    assert.equal((await db.query("select client_id from public.fng_records where kind='event' and id=$1",[google.id])).rows[0].client_id,'c','Same numeric ID on Meta must not affect Google mapping')
    const unmatched={...google,id:'00000000-0000-4000-8000-000000000997',accountCandidate:'9000000053'}
    await db.query('select public.fng_ingest_activity($1::jsonb)',[JSON.stringify([unmatched])])
    assert.equal((await db.query("select client_id from public.fng_records where kind='event' and id=$1",[unmatched.id])).rows[0].client_id,null)
    await db.exec(`reset role;insert into public.fng_account_contexts(user_id,platform,context_kind,context_key,account_id) values('${a}','google_ads','google_context','8000000001:8000000002','9000000035');set role authenticated;`)
    const catalog=(await db.query('select public.fng_companion_catalog() as catalog')).rows[0].catalog
    assert.equal(catalog.contexts.length,1)
    assert.equal(catalog.accounts.filter(account=>account.platform==='google_ads').length,1)
    await write([{kind:'client',id:'c',expectedVersion:(await db.query("select version from public.fng_records where kind='client' and id='c'")).rows[0].version,payload:{...(await db.query("select payload from public.fng_records where kind='client' and id='c'")).rows[0].payload,name:'Changed'}}])
    assert.equal((await db.query("select payload->>'name' as name from public.fng_records where kind='client' and id='c'")).rows[0].name,'Changed')
    await assert.rejects(db.query("delete from public.fng_records where kind='client' and id='c'"),/eliminar|base de datos/)
    await assert.rejects(db.query("delete from public.fng_ad_accounts"),/permission denied/)
    await assert.rejects(db.query("delete from public.fng_account_contexts"),/permission denied/)
    const live=(await db.query("select * from public.fng_records where kind='client' and id='c'")).rows[0]
    await write([{kind:'client',id:'c',expectedVersion:live.version,payload:{...live.payload,archivedServices:['meta_ads']}}])
    const scopedCatalog=(await db.query('select public.fng_companion_catalog() as catalog')).rows[0].catalog
    assert.equal(scopedCatalog.accounts.find(a=>a.clientId==='c'&&a.platform==='meta_ads').active,false)
    assert.equal(scopedCatalog.accounts.find(a=>a.clientId==='c'&&a.platform==='google_ads').active,true)
    await assert.rejects(write([{kind:'client',id:'c',expectedVersion:live.version+1,payload:{...live.payload,archivedPlatforms:['youtube']}}]),/archivadas/)
    const scopedBase={clientId:'c',date:'2026-10-15',actions:'',observations:'',createdAt:'2026-10-15T12:00:00Z',actionSchemaVersion:1,actionEntries:[]}
    await write([{kind:'review',id:'platform-meta',expectedVersion:0,payload:{...scopedBase,id:'platform-meta',platform:'meta_ads'}},{kind:'review',id:'platform-google',expectedVersion:0,payload:{...scopedBase,id:'platform-google',platform:'google_ads'}}])
    await assert.rejects(write([{kind:'review',id:'duplicate-meta',expectedVersion:0,payload:{...scopedBase,id:'duplicate-meta',platform:'meta_ads'}}]),/unique/)
    await assert.rejects(write([{kind:'review',id:'cross-platform',expectedVersion:0,payload:{...scopedBase,id:'cross-platform',date:'2026-10-16',platform:'google_ads',actionEntries:[{id:'wrong',typeId:'meta.ad.created',quantity:1,source:'manual',evidence:'user_confirmed'}]}}]),/otra plataforma/)
    await assert.rejects(write([{kind:'review',id:'platform-google',expectedVersion:1,payload:{...scopedBase,id:'platform-google',platform:'meta_ads'}}]),/inmutable/)
    await write([{kind:'client',id:'c',expectedVersion:live.version+1,payload:{...live.payload,active:false}}])
    assert.equal((await db.query('select public.fng_companion_catalog() as catalog')).rows[0].catalog.contexts.length,1,'Archiving must preserve context links')
    const purgeClient={kind:'client',id:'purge',expectedVersion:0,payload:{id:'purge',name:'ELIMINAR',active:false,services:['meta_organic'],archivedServices:['meta_organic']}}
    await write([purgeClient])
    const purgeReview={kind:'review',id:'purge-review',expectedVersion:0,payload:{id:'purge-review',clientId:'purge',date:'2026-10-18',createdAt:'2026-10-18T12:00:00Z',actions:'',observations:''}}
    await write([purgeReview])
    await assert.rejects(write([{...purgeClient,expectedVersion:1,deleted:true}]),/historial/)
    await write([{...purgeReview,expectedVersion:1,deleted:true,payload:purgeReview.payload}])
    await write([{...purgeClient,expectedVersion:1,deleted:true,payload:purgeClient.payload}])
    assert.equal((await db.query("select deleted from public.fng_records where kind='client' and id='purge'")).rows[0].deleted,true)
    await db.exec(`select set_config('request.jwt.claim.sub','${b}',false);`)
    assert.equal((await db.query('select * from public.fng_records')).rows.length,0)
    assert.deepEqual((await db.query('select public.fng_companion_catalog() as catalog')).rows[0].catalog,{version:1,accounts:[],contexts:[]})
    await db.exec('reset role; set role anon;')
    await assert.rejects(db.query('select public.fng_ingest_activity($1::jsonb)',[JSON.stringify(events)]),/permission denied/)
    await assert.rejects(db.query('select public.fng_companion_catalog()'),/permission denied/)
  } finally { await db.close() }
})
