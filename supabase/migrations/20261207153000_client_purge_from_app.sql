-- Let authenticated users purge fully archived clients (tombstone client + related records).

create or replace function public.fng_client_fully_archived(payload jsonb) returns boolean language sql immutable set search_path='' as $$
  with services as (
    select value#>>'{}' as service
    from jsonb_array_elements(
      case
        when jsonb_typeof(payload->'services') = 'array' and jsonb_array_length(payload->'services') > 0 then payload->'services'
        when jsonb_typeof(payload->'advertisingAccounts') = 'array' and jsonb_array_length(payload->'advertisingAccounts') > 0 then (
          select coalesce(jsonb_agg(distinct
            case when account->>'platform' = 'google_ads' then 'google_ads' else 'meta_ads' end
          ), '[]'::jsonb)
          from jsonb_array_elements(payload->'advertisingAccounts') account
        )
        else '["meta_ads"]'::jsonb
      end
    )
  ),
  archived as (
    select coalesce(array_agg(value#>>'{}'), array[]::text[]) as items
    from jsonb_array_elements(coalesce(payload->'archivedServices', '[]'::jsonb)) value
  )
  select exists(select 1 from services)
    and not exists(
      select 1
      from services s
      left join archived a on true
      where s.service not in (select unnest(a.items))
    );
$$;

create or replace function public.fng_guard_lifecycle() returns trigger language plpgsql security invoker set search_path='' as $$
declare entry jsonb; day date; definition jsonb;
begin
 if new.kind='action' then
  if new.deleted and coalesce(new.payload->>'scope','') = 'client' then return new; end if;
  if new.deleted then raise exception 'Las definiciones de acciones se conservan para el historial'; end if;
  if new.payload->>'id' is distinct from new.id or new.id !~ '^custom\.[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
   or jsonb_typeof(new.payload->'label') is distinct from 'string' or length(btrim(new.payload->>'label')) not between 2 and 80
   or new.payload->>'label' <> btrim(new.payload->>'label')
   or coalesce(new.payload->>'platform','') not in ('meta_ads','google_ads')
   or coalesce(new.payload->>'scope','') not in ('client','general') then raise exception 'Definición de acción inválida'; end if;
  if new.payload->>'scope'='client' then
   if jsonb_typeof(new.payload->'clientId') is distinct from 'string' or not exists(select 1 from public.fng_records where user_id=new.user_id and kind='client' and id=new.payload->>'clientId' and not deleted) then raise exception 'Cliente de la acción inexistente'; end if;
  elsif new.payload ? 'clientId' then raise exception 'Una acción general no tiene cliente'; end if;
  if tg_op='UPDATE' and new.payload is distinct from old.payload then raise exception 'Las definiciones son inmutables para conservar el historial'; end if;
 end if;
 if new.kind='client' and new.deleted then
  if not public.fng_client_fully_archived(new.payload) then raise exception 'Sólo podés eliminar clientes archivados en todas sus áreas'; end if;
  if exists(select 1 from public.fng_records where user_id=new.user_id and client_id=new.id and kind in ('review','task','event') and not deleted) then raise exception 'Eliminá el cliente desde la aplicación para borrar todo su historial primero'; end if;
  if exists(select 1 from public.fng_records where user_id=new.user_id and kind='action' and payload->>'clientId'=new.id and not deleted) then raise exception 'Eliminá el cliente desde la aplicación para borrar todo su historial primero'; end if;
 end if;
 if new.kind='task' and not new.deleted and not exists(select 1 from public.fng_records where user_id=new.user_id and kind='client' and id=new.payload->>'clientId' and not deleted) then raise exception 'Cliente inexistente'; end if;
 if new.kind='review' then
  day:=(new.payload->>'date')::date;
  if exists(select 1 from public.fng_records where user_id=new.user_id and kind='closure' and id=(day-((extract(dow from day)::integer+6)%7))::text and not deleted) then raise exception 'Semana cerrada: reabrila antes de editar'; end if;
  if new.payload ? 'actionEntries' then
   if jsonb_typeof(new.payload->'actionEntries') is distinct from 'array' or new.payload->>'actionSchemaVersion' is distinct from '1' or jsonb_array_length(new.payload->'actionEntries')>40 then raise exception 'Acciones inválidas'; end if;
   for entry in select value from jsonb_array_elements(new.payload->'actionEntries') loop
    if coalesce(entry->>'id','')='' or (coalesce(entry->>'typeId','') !~ '^custom\.' and coalesce(entry->>'typeId','') not in ('meta.ad.created','meta.ad.deleted','meta.ad.updated','meta.ad.paused','meta.campaign.created','meta.adset.created','meta.budget.updated','meta.audience.updated','meta.story.scheduled','meta.post.scheduled','google.ad.created','google.ad.deleted','google.ad.updated','google.campaign.created','google.adgroup.created','google.keyword.updated','google.keyword.negative_added','google.youtube.video_uploaded','google.asset_group.updated','google.budget.updated','google.bidding.updated'))
     or coalesce(entry->>'quantity','') !~ '^[1-9][0-9]{0,2}$'
     or coalesce(entry->>'source','') not in ('manual','companion')
     or coalesce(entry->>'evidence','') not in ('user_confirmed','observed')
     or (entry->>'source'='manual' and entry->>'evidence'<>'user_confirmed')
     or (entry->>'source'='companion' and coalesce(entry->>'sourceEventId','')='') then raise exception 'Acción inválida'; end if;

   if entry->>'typeId' like 'custom.%' then
    select payload into definition from public.fng_records where user_id=new.user_id and kind='action' and id=entry->>'typeId' and not deleted;
    if not found or entry->'customDefinition' is distinct from definition then raise exception 'Acción personalizada inexistente o alterada'; end if;
    if definition->>'scope'='client' and definition->>'clientId' is distinct from new.payload->>'clientId' then raise exception 'La acción pertenece a otro cliente'; end if;
   elsif entry ? 'customDefinition' then raise exception 'Una acción integrada no admite definición personalizada'; end if;
   if entry->>'typeId' in ('meta.story.scheduled','meta.post.scheduled') then
    if jsonb_typeof(entry->'scheduledDays') is distinct from 'array' then raise exception 'Días programados inválidos'; end if;
    if jsonb_array_length(entry->'scheduledDays') not between 1 and 7 then raise exception 'Días programados inválidos'; end if;
    if exists(select 1 from jsonb_array_elements(entry->'scheduledDays') d where jsonb_typeof(d.value) is distinct from 'string' or d.value#>>'{}' not in ('mon','tue','wed','thu','fri','sat','sun')) then raise exception 'Días programados inválidos'; end if;
    if (select count(*)<>count(distinct value) from jsonb_array_elements(entry->'scheduledDays')) then raise exception 'Días programados duplicados'; end if;
   elsif entry ? 'scheduledDays' then raise exception 'Días programados sólo corresponden a historias o publicaciones';
   end if;
   if entry ? 'storyCounts' then
    if entry->>'typeId' is distinct from 'meta.story.scheduled' or jsonb_typeof(entry->'storyCounts') is distinct from 'array' or jsonb_array_length(entry->'storyCounts') not between 1 and 7 then raise exception 'Reparto de historias inválido'; end if;
    if exists(select 1 from jsonb_array_elements(entry->'storyCounts') part where jsonb_typeof(part.value) is distinct from 'object' or coalesce(part.value->>'day','') not in ('mon','tue','wed','thu','fri','sat','sun') or coalesce(part.value->>'quantity','') !~ '^[1-9][0-9]{0,2}$') then raise exception 'Reparto de historias inválido'; end if;
    if (select count(*)<>count(distinct value->>'day') from jsonb_array_elements(entry->'storyCounts')) then raise exception 'Reparto de historias inválido'; end if;
    if (select array_agg(value->>'day' order by value->>'day') from jsonb_array_elements(entry->'storyCounts')) is distinct from (select array_agg(value#>>'{}' order by value#>>'{}') from jsonb_array_elements(entry->'scheduledDays')) then raise exception 'El reparto no coincide con los días de la historia'; end if;
    if (select coalesce(sum((value->>'quantity')::int),0) from jsonb_array_elements(entry->'storyCounts')) <> (entry->>'quantity')::int then raise exception 'El total de historias no coincide con el reparto'; end if;
    if exists(select 1 from jsonb_array_elements(entry->'storyCounts') part where part.value ? 'titles' and jsonb_typeof(part.value->'titles') is distinct from 'array') then raise exception 'Títulos de historias inválidos'; end if;
    if exists(select 1 from jsonb_array_elements(entry->'storyCounts') part where part.value ? 'titles' and (jsonb_array_length(part.value->'titles')<1 or jsonb_array_length(part.value->'titles')>(part.value->>'quantity')::int)) then raise exception 'Títulos de historias inválidos'; end if;
    if exists(select 1 from jsonb_array_elements(entry->'storyCounts') part where part.value ? 'titles' and exists(select 1 from jsonb_array_elements(part.value->'titles') title where jsonb_typeof(title.value) is distinct from 'string' or length(btrim(title.value#>>'{}')) not between 1 and 80 or btrim(title.value#>>'{}')<>title.value#>>'{}')) then raise exception 'Títulos de historias inválidos'; end if;
    if exists(select 1 from jsonb_array_elements(entry->'storyCounts') part where part.value ? 'titles' and (select count(*)<>count(distinct value#>>'{}') from jsonb_array_elements(part.value->'titles'))) then raise exception 'Títulos de historias inválidos'; end if;
    if (select coalesce(sum(jsonb_array_length(value->'titles')),0) from jsonb_array_elements(entry->'storyCounts') where value ? 'titles')>40 then raise exception 'Títulos de historias inválidos'; end if;
    if (select coalesce(sum(length(title.value#>>'{}')),0) from jsonb_array_elements(entry->'storyCounts') part cross join lateral jsonb_array_elements(part.value->'titles') title where part.value ? 'titles')>1000 then raise exception 'Títulos de historias inválidos'; end if;
   end if;
   if entry ? 'endsOn' then
    if coalesce(entry->>'typeId','') not in ('meta.ad.created','meta.adset.created','meta.campaign.created','google.ad.created','google.adgroup.created','google.campaign.created') or coalesce(entry->>'endsOn','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'Fecha de fin inválida'; end if;
    begin
     perform (entry->>'endsOn')::date;
    exception when others then raise exception 'Fecha de fin inválida'; end;
   end if;
   if entry ? 'itemTitles' then
    if coalesce(entry->>'typeId','') not in ('meta.ad.created','google.ad.created','meta.story.scheduled','meta.post.scheduled') or jsonb_typeof(entry->'itemTitles') is distinct from 'array' or jsonb_array_length(entry->'itemTitles')<1 or jsonb_array_length(entry->'itemTitles')>40 then raise exception 'Títulos de acción inválidos'; end if;
    if exists(select 1 from jsonb_array_elements(entry->'itemTitles') title where jsonb_typeof(title.value) is distinct from 'string' or length(btrim(title.value#>>'{}')) not between 1 and 80 or btrim(title.value#>>'{}')<>title.value#>>'{}') then raise exception 'Títulos de acción inválidos'; end if;
    if (select coalesce(sum(length(value#>>'{}')),0) from jsonb_array_elements(entry->'itemTitles'))>1000 then raise exception 'Títulos de acción inválidos'; end if;
    if (select count(*)<>count(distinct btrim(value#>>'{}')) from jsonb_array_elements(entry->'itemTitles')) then raise exception 'Títulos de acción duplicados'; end if;
   end if;
   end loop;
   if (select count(*)<>count(distinct value->>'id') or count(*)<>count(distinct value->>'typeId') from jsonb_array_elements(new.payload->'actionEntries')) then raise exception 'Acciones duplicadas'; end if;
  end if;
 end if;
 return new;
end $$;

create or replace function public.fng_guard_client_catalog() returns trigger language plpgsql security invoker set search_path='' as $$
declare allowed jsonb;
begin
 if TG_OP='DELETE' then
  if old.kind='client' then
   if current_user in ('authenticated','anon') then raise exception 'Clientes: no se pueden eliminar desde la aplicación' using errcode='42501'; end if;
   if exists(select 1 from public.fng_records where user_id=old.user_id and not deleted and (client_id=old.id or (kind='action' and payload->>'clientId'=old.id))) then raise exception 'Cliente con historial: archivá en lugar de eliminar'; end if;
  end if;
  return old;
 end if;
 if new.kind='client' then
  perform public.fng_validate_client_services(new.payload);
  if new.payload->>'id' is distinct from new.id then raise exception 'ID de cliente inconsistente'; end if;
 end if;
 if current_user in ('authenticated','anon') and (new.kind='client' or (TG_OP='UPDATE' and old.kind='client')) then
  if TG_OP='INSERT' then
   if new.deleted then raise exception 'Cliente inválido' using errcode='42501'; end if;
   return new;
  end if;
  if new.user_id is distinct from old.user_id or new.id is distinct from old.id or new.kind is distinct from old.kind then raise exception 'Clientes: sólo se permite editar la cartera' using errcode='42501'; end if;
  if new.deleted is distinct from old.deleted then
   if not new.deleted or not public.fng_client_fully_archived(new.payload) then raise exception 'Clientes: sólo se permite archivar o eliminar la cartera' using errcode='42501'; end if;
   return new;
  end if;
  allowed:=(old.payload-'name'-'active'-'services'-'advertisingAccounts'-'archivedServices'-'archivedPlatforms')
   || jsonb_strip_nulls(jsonb_build_object(
   'name',new.payload->'name',
   'active',new.payload->'active',
   'services',new.payload->'services',
   'advertisingAccounts',new.payload->'advertisingAccounts',
   'archivedServices',new.payload->'archivedServices',
   'archivedPlatforms',new.payload->'archivedPlatforms'
  ));
  if new.payload is distinct from allowed then raise exception 'Clientes: sólo se permite editar nombre, servicios, cuentas o archivo por área' using errcode='42501'; end if;
 end if;
 return new;
end $$;