begin;
alter table public.yesmoa_price_history alter column changed_by drop not null;
alter table public.yesmoa_price_history add column if not exists source text not null default 'admin';
create or replace function public.yesmoa_prices_auto_sync(p_changes jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $fn$
declare item jsonb; old_row public.yesmoa_prices%rowtype; new_price bigint; changed_count integer := 0;
begin
 if current_user is distinct from 'service_role' then raise exception 'Service role required' using errcode = '42501'; end if;
 if jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes) < 1 or jsonb_array_length(p_changes) > 1000 then raise exception 'Invalid change batch'; end if;
 if (select count(distinct value->>'id') from jsonb_array_elements(p_changes)) <> jsonb_array_length(p_changes) then raise exception 'Duplicate product IDs'; end if;
 for item in select value from jsonb_array_elements(p_changes) loop
  if jsonb_typeof(item->'price') is distinct from 'number' or (item->>'price') !~ '^[0-9]+$' or (item->>'version') !~ '^[0-9]+$' or item->>'id' is null then raise exception 'Invalid change'; end if;
  new_price := (item->>'price')::bigint;
  if new_price < 0 or new_price > 9007199254740991 then raise exception 'Invalid price'; end if;
  select * into old_row from public.yesmoa_prices where id = item->>'id' and kind = 'normal' for update;
  if not found or old_row.version <> (item->>'version')::bigint or old_row.price is not distinct from new_price then raise exception 'Price conflict for %', item->>'id'; end if;
  update public.yesmoa_prices set price = new_price, version = version + 1, updated_at = now(), updated_by = null where id = old_row.id;
  insert into public.yesmoa_price_history(product_id,old_price,new_price,changed_by,source) values(old_row.id,old_row.price,new_price,null,'worldmemory');
  changed_count := changed_count + 1;
 end loop;
 return jsonb_build_object('updated',changed_count);
end;$fn$;
revoke all on function public.yesmoa_prices_auto_sync(jsonb) from public,anon,authenticated;
grant execute on function public.yesmoa_prices_auto_sync(jsonb) to service_role;
grant execute on function public.yesmoa_prices_get(text) to service_role;
notify pgrst,'reload schema';
commit;
