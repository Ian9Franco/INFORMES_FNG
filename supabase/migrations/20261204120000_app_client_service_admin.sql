-- Allow authenticated users to create clients and manage per-service membership from Informes.

create or replace function public.fng_bind_accounts() returns trigger language plpgsql security definer set search_path='' as $$
declare account jsonb;
begin
 if new.kind<>'client' then return new; end if;
 if current_user in ('authenticated','anon') and new.user_id is distinct from auth.uid() then raise exception 'Cliente fuera de alcance' using errcode='42501'; end if;
 if TG_OP='UPDATE' and new.payload->'advertisingAccounts' is not distinct from old.payload->'advertisingAccounts' and new.deleted=old.deleted then return new; end if;
 delete from public.fng_ad_accounts a where a.user_id=new.user_id and a.client_id=new.id and (new.deleted or not exists(select 1 from jsonb_array_elements(coalesce(new.payload->'advertisingAccounts','[]'::jsonb)) v where v->>'platform'=a.platform and v->>'accountId'=a.external_id));
 if not new.deleted then
  for account in select value from jsonb_array_elements(coalesce(new.payload->'advertisingAccounts','[]'::jsonb)) loop
   if (account->>'platform'='meta_ads' and coalesce(account->>'accountId','') !~ '^[1-9][0-9]{0,29}$') or (account->>'platform'='google_ads' and coalesce(account->>'accountId','') !~ '^[0-9]{10}$') then raise exception 'ID de cuenta inválido'; end if;
   if exists(select 1 from public.fng_ad_accounts where user_id=new.user_id and platform=account->>'platform' and external_id=account->>'accountId' and client_id<>new.id) then raise exception 'Cuenta ya vinculada a otro cliente'; end if;
   insert into public.fng_ad_accounts(user_id,platform,external_id,client_id) values(new.user_id,account->>'platform',account->>'accountId',new.id) on conflict(user_id,platform,external_id) do nothing;
  end loop;
 end if;
 return new;
end $$;
-- Deletes and tombstones remain restricted; name/account uniqueness rules stay in existing triggers.

create or replace function public.fng_validate_client_services(payload jsonb) returns void language plpgsql immutable set search_path='' as $$
declare
 service text;
 platform text;
begin
 if payload ? 'services' then
  if jsonb_typeof(payload->'services') is distinct from 'array' then raise exception 'Servicios inválidos'; end if;
  for service in select value#>>'{}' from jsonb_array_elements(payload->'services') loop
   if service not in ('meta_ads','google_ads','meta_organic') then raise exception 'Servicio inválido'; end if;
   platform:=case when service='google_ads' then 'google_ads' else 'meta_ads' end;
   if service in ('meta_ads','google_ads') and not exists(
    select 1 from jsonb_array_elements(coalesce(payload->'advertisingAccounts','[]'::jsonb)) a
     where a.value->>'platform'=platform
   ) then raise exception 'Falta la cuenta publicitaria para %', service; end if;
  end loop;
 end if;
 if coalesce(payload->>'name','')='' or length(payload->>'name')>120 then raise exception 'Nombre de cliente inválido'; end if;
 if payload ? 'active' and jsonb_typeof(payload->'active') is distinct from 'boolean' then raise exception 'Estado activo inválido'; end if;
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
  if new.user_id is distinct from old.user_id or new.id is distinct from old.id or new.kind is distinct from old.kind or new.deleted is distinct from old.deleted then raise exception 'Clientes: sólo se permite editar la cartera' using errcode='42501'; end if;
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