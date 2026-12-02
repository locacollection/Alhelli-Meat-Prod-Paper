CREATE OR REPLACE FUNCTION public.create_barcode_learning_price_version(
  p_profile_id uuid,
  p_unit_price_fils integer
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $function$
DECLARE
  v_owner_id uuid := auth.uid();
  v_anchor public.barcode_learning_profiles%ROWTYPE;
  v_product_name text;
  v_series_id uuid;
  v_next_version integer;
  v_new_profile_id uuid;
BEGIN
  IF v_owner_id IS NULL THEN
    RAISE EXCEPTION 'You must be signed in to create a price version.';
  END IF;

  IF p_unit_price_fils IS NULL OR p_unit_price_fils < 1 OR p_unit_price_fils > 999999 THEN
    RAISE EXCEPTION 'Enter a unit price between 0.001 and 999.999 BD/kg.';
  END IF;

  SELECT *
    INTO v_anchor
    FROM public.barcode_learning_profiles
   WHERE id = p_profile_id
     AND owner_id = v_owner_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'The selected learning profile could not be found.';
  END IF;

  v_product_name := regexp_replace(
    btrim(v_anchor.product_name),
    '[[:space:]]+[(][0-9]+[.][0-9]{3} BD[)]$',
    ''
  );

  IF EXISTS (
    SELECT 1
      FROM public.barcode_learning_profiles p
     WHERE p.owner_id = v_owner_id
       AND p.item_code = v_anchor.item_code
       AND lower(regexp_replace(
         btrim(p.product_name),
         '[[:space:]]+[(][0-9]+[.][0-9]{3} BD[)]$',
         ''
       )) = lower(v_product_name)
       AND p.unit_price_fils = p_unit_price_fils
  ) THEN
    RAISE EXCEPTION 'That price version already exists for this product.';
  END IF;

  SELECT p.price_series_id
    INTO v_series_id
    FROM public.barcode_learning_profiles p
   WHERE p.owner_id = v_owner_id
     AND p.item_code = v_anchor.item_code
     AND lower(regexp_replace(
       btrim(p.product_name),
       '[[:space:]]+[(][0-9]+[.][0-9]{3} BD[)]$',
       ''
     )) = lower(v_product_name)
   ORDER BY p.created_at, p.id
   LIMIT 1;

  v_series_id := COALESCE(v_series_id, gen_random_uuid());

  WITH grouped_profiles AS (
    SELECT p.id,
           row_number() OVER (ORDER BY p.created_at, p.id)::integer AS next_version
      FROM public.barcode_learning_profiles p
     WHERE p.owner_id = v_owner_id
       AND p.item_code = v_anchor.item_code
       AND lower(regexp_replace(
         btrim(p.product_name),
         '[[:space:]]+[(][0-9]+[.][0-9]{3} BD[)]$',
         ''
       )) = lower(v_product_name)
  )
  UPDATE public.barcode_learning_profiles p
     SET price_series_id = v_series_id,
         price_version = grouped_profiles.next_version,
         product_name = v_product_name,
         archived_at = COALESCE(p.archived_at, now()),
         updated_at = now()
    FROM grouped_profiles
   WHERE p.id = grouped_profiles.id;

  SELECT count(*)::integer + 1
    INTO v_next_version
    FROM public.barcode_learning_profiles p
   WHERE p.owner_id = v_owner_id
     AND p.price_series_id = v_series_id;

  INSERT INTO public.barcode_learning_profiles (
    owner_id,
    item_code,
    product_name,
    weight_step_grams,
    unit_price_fils,
    rounding_fils,
    barcode_prefix,
    pattern_mode,
    review_status,
    sample_count,
    price_series_id,
    price_version,
    archived_at
  )
  VALUES (
    v_owner_id,
    v_anchor.item_code,
    v_product_name,
    v_anchor.weight_step_grams,
    p_unit_price_fils,
    v_anchor.rounding_fils,
    '',
    'unknown',
    'collecting',
    0,
    v_series_id,
    v_next_version,
    NULL
  )
  RETURNING id INTO v_new_profile_id;

  RETURN v_new_profile_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.create_barcode_learning_price_version(uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_barcode_learning_price_version(uuid, integer) TO authenticated;
