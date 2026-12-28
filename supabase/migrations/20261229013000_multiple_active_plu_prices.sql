-- Archive is an independent per-rate switch. No existing rows are changed.
create unique index if not exists barcode_learning_active_plu_rate
  on public.barcode_learning_profiles(owner_id,item_code,unit_price_fils)
  where archived_at is null;
drop index if exists public.barcode_learning_one_active_price_version;

create or replace function public.create_barcode_learning_price_version(
  p_profile_id uuid, p_unit_price_fils integer
) returns uuid language plpgsql security invoker set search_path = ''
as $$
declare
  account uuid := auth.uid();
  anchor public.barcode_learning_profiles%rowtype;
  next_version integer;
  created uuid;
begin
  if account is null then raise exception 'Sign in first.'; end if;
  if p_unit_price_fils is null or p_unit_price_fils not between 1 and 999999 then
    raise exception 'Invalid unit price.';
  end if;
  select * into anchor from public.barcode_learning_profiles
    where owner_id=account and id=p_profile_id;
  if not found then raise exception 'Product not found.'; end if;

  -- Serialize additions even when different versions are open on two devices.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(account::text || ':' || anchor.item_code,0));
  if exists(select 1 from public.barcode_learning_profiles
    where owner_id=account and item_code=anchor.item_code and unit_price_fils=p_unit_price_fils) then
    raise exception 'Price already saved. Select it in Products.';
  end if;
  select coalesce(max(price_version),0)+1 into next_version
    from public.barcode_learning_profiles where owner_id=account and price_series_id=anchor.price_series_id;
  insert into public.barcode_learning_profiles(
    owner_id,item_code,product_name,weight_step_grams,unit_price_fils,rounding_fils,
    barcode_prefix,pattern_mode,review_status,sample_count,price_series_id,price_version,archived_at,grn_only
  ) values (
    account,anchor.item_code,regexp_replace(btrim(anchor.product_name),'[[:space:]]+[(][0-9]+[.][0-9]{3} BD[)]$',''),
    anchor.weight_step_grams,p_unit_price_fils,anchor.rounding_fils,
    case when anchor.item_code ~ '^[0-9]{4}$' then '96'||anchor.item_code else coalesce(anchor.barcode_prefix,'') end,
    coalesce(anchor.pattern_mode,'unknown'),'collecting',0,anchor.price_series_id,next_version,null,anchor.grn_only
  ) returning id into created;
  return created;
end;
$$;

create or replace function public.start_barcode_learning_price_version(
  p_profile_id uuid, p_new_unit_price_fils integer, p_expected_unit_price_fils integer
) returns uuid language plpgsql security invoker set search_path = ''
as $$
begin
  if not exists(select 1 from public.barcode_learning_profiles
    where owner_id=auth.uid() and id=p_profile_id and archived_at is null
      and unit_price_fils=p_expected_unit_price_fils) then
    raise exception 'Active price changed. Refresh the product.';
  end if;
  return public.create_barcode_learning_price_version(p_profile_id,p_new_unit_price_fils);
end;
$$;
revoke all on function public.create_barcode_learning_price_version(uuid,integer) from public,anon;
revoke all on function public.start_barcode_learning_price_version(uuid,integer,integer) from public,anon;
grant execute on function public.create_barcode_learning_price_version(uuid,integer) to authenticated;
grant execute on function public.start_barcode_learning_price_version(uuid,integer,integer) to authenticated;
