alter table public.barcode_learning_profiles
  add column grn_only boolean not null default false;

create function public.inherit_profile_grn_only() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.price_series_id is not null and new.price_version > 1 then
    new.grn_only := coalesce((
      select p.grn_only from public.barcode_learning_profiles p
      where p.owner_id = new.owner_id and p.item_code = new.item_code
        and p.price_series_id = new.price_series_id
      order by p.price_version desc, p.created_at desc limit 1
    ), new.grn_only);
  end if;
  return new;
end;
$$;

create trigger inherit_profile_grn_only before insert on public.barcode_learning_profiles
for each row execute function public.inherit_profile_grn_only();

