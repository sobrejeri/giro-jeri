BEGIN;

-- Limit the uniqueness constraint to the one route covered by this rehearsal.
-- This also guards normal admin inserts after the first matrix is published.
CREATE UNIQUE INDEX IF NOT EXISTS uq_jijoca_first_matrix_global_model
  ON public.vehicle_pricing_rules (vehicle_id)
  WHERE service_type='transfer'
    AND service_id='850a3dfe-4e22-4281-b33e-001affa6178f'
    AND region_id IS NULL;

CREATE OR REPLACE FUNCTION public.save_jijoca_first_vehicle_matrix(
  p_route uuid, p_expected_updated_at timestamptz,
  p_hilux_cents integer, p_jardineira_cents integer
) RETURNS text
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_hilux constant uuid := 'dfc630a3-7f73-4d8e-bedc-0ec30339afef';
  v_jardineira constant uuid := 'b981fa54-1f11-4d8d-acf1-4d6d6c0a2161';
  v_route public.transfer_routes%ROWTYPE;
  v_count integer;
BEGIN
  IF p_route IS DISTINCT FROM '850a3dfe-4e22-4281-b33e-001affa6178f'::uuid THEN
    RETURN 'route_not_supported';
  END IF;
  IF p_hilux_cents IS NULL OR p_jardineira_cents IS NULL
     OR p_hilux_cents NOT BETWEEN 1 AND 999999999
     OR p_jardineira_cents NOT BETWEEN 1 AND 999999999 THEN
    RETURN 'both_fares_required';
  END IF;

  -- Serialize with existing price writers, including those not using this RPC.
  -- These short locks only run for the scoped, manual, first save.
  LOCK TABLE public.vehicle_pricing_rules IN SHARE ROW EXCLUSIVE MODE NOWAIT;
  LOCK TABLE public.vehicles, public.transfers IN SHARE MODE NOWAIT;
  SELECT * INTO v_route FROM public.transfer_routes
    WHERE id=p_route FOR UPDATE NOWAIT;
  IF NOT FOUND OR p_expected_updated_at IS NULL OR
      v_route.updated_at IS DISTINCT FROM p_expected_updated_at OR
      NOT v_route.is_active OR v_route.quote_only OR NOT EXISTS (
        SELECT FROM public.transfers WHERE id=v_route.transfer_id AND is_active AND modal='terrestre'
      ) THEN
    RETURN 'route_changed';
  END IF;
  IF EXISTS (SELECT FROM public.vehicle_pricing_rules WHERE service_type='transfer' AND service_id=p_route) THEN
    RETURN 'matrix_already_exists';
  END IF;
  SELECT count(*) INTO v_count FROM public.vehicles
    WHERE is_active AND is_transfer_allowed AND coalesce(is_transport,true)
      AND (modal IS NULL OR modal='terrestre');
  IF v_count<>2 OR 2<>(SELECT count(*) FROM public.vehicles
    WHERE id IN (v_hilux,v_jardineira) AND is_active AND is_transfer_allowed
      AND coalesce(is_transport,true) AND (modal IS NULL OR modal='terrestre')) THEN
    RETURN 'vehicle_scope_changed';
  END IF;

  INSERT INTO public.vehicle_pricing_rules
    (vehicle_id,service_type,service_id,region_id,pricing_mode,base_price,is_active)
  VALUES
    (v_hilux,'transfer',p_route,NULL,'per_vehicle',p_hilux_cents::numeric/100,true),
    (v_jardineira,'transfer',p_route,NULL,'per_vehicle',p_jardineira_cents::numeric/100,true);
  RETURN 'saved';
END;
$$;

REVOKE ALL ON FUNCTION public.save_jijoca_first_vehicle_matrix(uuid,timestamptz,integer,integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_jijoca_first_vehicle_matrix(uuid,timestamptz,integer,integer)
  TO service_role;

COMMIT;
