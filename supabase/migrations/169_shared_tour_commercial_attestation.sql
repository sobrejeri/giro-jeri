ALTER TABLE public.bookings ADD COLUMN shared_tour_commercial_ready boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT bookings_shared_tour_commercial_scope_check CHECK (NOT shared_tour_commercial_ready OR
    (NOT shared_tour_agenda_only AND service_type::text IS NOT DISTINCT FROM 'tour'
      AND booking_mode::text IS NOT DISTINCT FROM 'shared' AND order_group_id IS NULL));
INSERT INTO public.system_settings(setting_key,setting_value)
VALUES ('shared_tour_agenda_commercial_enabled','false') ON CONFLICT(setting_key) DO NOTHING;
CREATE FUNCTION public.guard_shared_tour_commercial_booking() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE armed text; caller text:=coalesce(nullif(nullif(current_setting('role',true),'none'),''),session_user);
BEGIN
  IF TG_OP='UPDATE' THEN
    IF NEW.shared_tour_commercial_ready IS DISTINCT FROM OLD.shared_tour_commercial_ready THEN
      RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='shared_tour_commercial_cohort_is_immutable';
    END IF;
    IF OLD.shared_tour_commercial_ready AND
      ROW(NEW.service_id,NEW.region_id,NEW.service_date,NEW.service_time,NEW.schedule_id) IS DISTINCT FROM
      ROW(OLD.service_id,OLD.region_id,OLD.service_date,OLD.service_time,OLD.schedule_id)
    THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='shared_tour_commercial_departure_is_immutable'; END IF;
  ELSIF NEW.shared_tour_commercial_ready THEN
    IF NEW.status_operational::text IN ('confirmed','en_route','in_progress','completed') THEN
      RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='shared_tour_commercial_operational_gate';
    END IF;
    IF caller NOT IN ('service_role','postgres') THEN
      RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='shared_tour_commercial_server_only';
    END IF;
    SELECT setting_value INTO armed FROM public.system_settings
      WHERE setting_key='shared_tour_agenda_commercial_enabled' FOR SHARE;
    IF armed IS DISTINCT FROM 'true' THEN
      RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='shared_tour_commercial_disabled';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_shared_tour_commercial_booking() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER trg_guard_shared_tour_commercial_booking BEFORE INSERT OR UPDATE ON public.bookings
FOR EACH ROW EXECUTE FUNCTION public.guard_shared_tour_commercial_booking();
CREATE OR REPLACE FUNCTION public.update_availability_on_booking() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF OLD.shared_tour_agenda_only OR OLD.shared_tour_commercial_ready THEN RETURN NEW; END IF;
  IF NEW.status_commercial='paid' AND OLD.status_commercial!='paid' AND NEW.booking_mode='shared' AND NEW.schedule_id IS NOT NULL THEN
    UPDATE public.services_availability SET used_capacity=used_capacity+NEW.people_count
    WHERE service_type=NEW.service_type AND service_id=NEW.service_id
      AND avail_date=NEW.service_date AND schedule_id=NEW.schedule_id;
  END IF;
  IF NEW.status_commercial='cancelled' AND OLD.status_commercial='paid' AND NEW.booking_mode='shared' AND NEW.schedule_id IS NOT NULL THEN
    UPDATE public.services_availability SET used_capacity=GREATEST(0,used_capacity-NEW.people_count)
    WHERE service_type=NEW.service_type AND service_id=NEW.service_id
      AND avail_date=NEW.service_date AND schedule_id=NEW.schedule_id;
  END IF;
  RETURN NEW;
END $$;
CREATE TABLE public.shared_tour_commercial_receivers(
  gateway text PRIMARY KEY CHECK (gateway IN ('mercado_pago','pagarme')),
  collector text NOT NULL CHECK (collector ~ '^[A-Za-z0-9_-]{1,50}$')
);
ALTER TABLE public.shared_tour_commercial_receivers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.shared_tour_commercial_receivers FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.shared_tour_commercial_receivers TO service_role;
CREATE TABLE public.shared_tour_provider_attestations(
  payment_id uuid PRIMARY KEY REFERENCES public.payments(id) ON DELETE RESTRICT,
  booking_id uuid NOT NULL UNIQUE REFERENCES public.bookings(id) ON DELETE RESTRICT,
  operator_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  gateway text NOT NULL CHECK (gateway in ('mercado_pago','pagarme')),
  transaction_id text NOT NULL CHECK (transaction_id ~ '^[A-Za-z0-9_-]{1,200}$' AND transaction_id !~* '^TEST[-_]'),
  booking_reference text NOT NULL CHECK (booking_reference=booking_id::text),
  collector text NOT NULL CHECK (collector ~ '^[A-Za-z0-9_-]{1,50}$'),
  amount_cents bigint NOT NULL CHECK (amount_cents BETWEEN 1 AND 9999999999),
  currency text NOT NULL CHECK (currency='BRL'),
  paid_at timestamptz NOT NULL,
  verified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  revoked_at timestamptz,
  UNIQUE(gateway,transaction_id)
);
ALTER TABLE public.shared_tour_provider_attestations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.shared_tour_provider_attestations FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.guard_shared_tour_commercial_payment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE target uuid; previous uuid; caller text:=coalesce(nullif(nullif(current_setting('role',true),'none'),''),session_user);
BEGIN
  IF TG_OP!='INSERT' THEN previous:=OLD.booking_id; END IF;
  IF TG_OP!='DELETE' THEN target:=NEW.booking_id; END IF;
  IF EXISTS (SELECT 1 FROM public.bookings b WHERE b.shared_tour_commercial_ready AND (b.id=target OR b.id=previous)) THEN
    IF caller NOT IN ('service_role','postgres') THEN
      RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='shared_tour_commercial_receipt_server_only';
    END IF;
    IF TG_OP='UPDATE' AND target IS DISTINCT FROM previous THEN
      RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='shared_tour_commercial_receipt_retarget_forbidden';
    END IF;
    IF TG_OP='UPDATE' AND EXISTS (
      SELECT 1 FROM public.shared_tour_provider_attestations v WHERE v.payment_id=OLD.id
        AND NEW.collector_id IS NOT NULL AND v.collector IS DISTINCT FROM NEW.collector_id
    ) THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='shared_tour_commercial_collector_is_immutable'; END IF;
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_shared_tour_commercial_payment() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER trg_guard_shared_tour_commercial_payment BEFORE INSERT OR UPDATE OR DELETE ON public.payments
FOR EACH ROW EXECUTE FUNCTION public.guard_shared_tour_commercial_payment();
CREATE FUNCTION public.revoke_shared_tour_attestation_on_payment_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  UPDATE public.shared_tour_provider_attestations v SET revoked_at=clock_timestamp()
  WHERE v.payment_id=NEW.id AND v.revoked_at IS NULL AND (
    NEW.status::text IS DISTINCT FROM 'approved' OR
    (NEW.collector_id IS NOT NULL AND NEW.collector_id IS DISTINCT FROM v.collector) OR
    ROW(NEW.booking_id,NEW.gateway_name::text,NEW.gateway_transaction_id::text,
        NEW.amount_gross*100,NEW.currency::text) IS DISTINCT FROM
    ROW(v.booking_id,v.gateway,v.transaction_id,v.amount_cents,v.currency)
  );
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.revoke_shared_tour_attestation_on_payment_change() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER trg_revoke_shared_tour_attestation_on_payment_change AFTER UPDATE ON public.payments
FOR EACH ROW EXECUTE FUNCTION public.revoke_shared_tour_attestation_on_payment_change();
CREATE FUNCTION public.record_shared_tour_provider_attestation(
  p_booking_id uuid,p_payment_id uuid,p_gateway text,p_transaction_id text,p_booking_reference text,
  p_collector text,p_amount_cents bigint,p_currency text,p_paid_at timestamptz
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b public.bookings%ROWTYPE; p public.payments%ROWTYPE; v public.shared_tour_provider_attestations%ROWTYPE; armed text;
BEGIN
  SELECT setting_value INTO armed FROM public.system_settings
  WHERE setting_key='shared_tour_agenda_commercial_enabled' FOR SHARE;
  IF armed IS DISTINCT FROM 'true' THEN RETURN jsonb_build_object('ok',false,'state','disabled'); END IF;
  SELECT * INTO b FROM public.bookings WHERE id=p_booking_id AND shared_tour_commercial_ready FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'state','not_commercial'); END IF;
  IF b.status_commercial::text IS DISTINCT FROM 'paid' OR b.payment_status::text IS DISTINCT FROM 'approved'
  THEN RETURN jsonb_build_object('ok',false,'state','not_payable'); END IF;
  PERFORM 1 FROM public.users WHERE id=b.operator_id AND is_active AND user_type::text='operator' FOR SHARE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'state','not_payable'); END IF;
  PERFORM 1 FROM public.shared_tour_commercial_receivers
    WHERE gateway=p_gateway AND collector=p_collector FOR SHARE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'state','invalid_receipt'); END IF;
  SELECT * INTO p FROM public.payments WHERE id=p_payment_id AND booking_id=b.id FOR UPDATE;
  IF NOT FOUND OR p.order_group_id IS NOT NULL OR p.payment_type::text IS DISTINCT FROM 'full'
     OR p.status::text IS DISTINCT FROM 'approved' OR p.gateway_name IS DISTINCT FROM p_gateway
     OR p.gateway_transaction_id IS DISTINCT FROM p_transaction_id OR (p.collector_id IS NOT NULL AND p.collector_id IS DISTINCT FROM p_collector)
     OR p.currency IS DISTINCT FROM 'BRL' OR p_currency IS DISTINCT FROM 'BRL'
     OR p_gateway IS NULL OR p_gateway NOT IN ('mercado_pago','pagarme')
     OR p_transaction_id IS NULL OR p_transaction_id !~ '^[A-Za-z0-9_-]{1,200}$' OR p_transaction_id ~* '^TEST[-_]'
     OR p_collector IS NULL OR p_collector !~ '^[A-Za-z0-9_-]{1,50}$'
     OR p_booking_reference IS DISTINCT FROM b.id::text
     OR p_amount_cents IS NULL OR p_amount_cents NOT BETWEEN 1 AND 9999999999
     OR p_amount_cents IS DISTINCT FROM b.total_amount*100 OR p_amount_cents IS DISTINCT FROM p.amount_gross*100
     OR p_paid_at IS NULL OR NOT isfinite(p_paid_at) OR p_paid_at>clock_timestamp()
     OR p_paid_at<p.created_at-interval '5 minutes'
  THEN RETURN jsonb_build_object('ok',false,'state','invalid_receipt'); END IF;
  INSERT INTO public.shared_tour_provider_attestations(payment_id,booking_id,operator_id,gateway,transaction_id,booking_reference,collector,amount_cents,currency,paid_at)
  VALUES(p.id,b.id,b.operator_id,p_gateway,p_transaction_id,p_booking_reference,p_collector,p_amount_cents,p_currency,p_paid_at)
  ON CONFLICT DO NOTHING;
  SELECT * INTO v FROM public.shared_tour_provider_attestations WHERE payment_id=p.id FOR UPDATE;
  IF NOT FOUND OR ROW(v.booking_id,v.operator_id,v.gateway,v.transaction_id,v.booking_reference,v.collector,v.amount_cents,v.currency,v.paid_at)
    IS DISTINCT FROM ROW(b.id,b.operator_id,p_gateway,p_transaction_id,p_booking_reference,p_collector,p_amount_cents,p_currency,p_paid_at)
  THEN RETURN jsonb_build_object('ok',false,'state','conflict'); END IF;
  IF v.revoked_at IS NOT NULL THEN RETURN jsonb_build_object('ok',false,'state','revoked'); END IF;
  UPDATE public.shared_tour_provider_attestations SET verified_at=clock_timestamp() WHERE payment_id=p.id;
  -- Attestation is independent of approval/ledger. Never rewrite local financial state.
  RETURN jsonb_build_object('ok',true,'state','verified');
END $$;
REVOKE ALL ON FUNCTION public.record_shared_tour_provider_attestation(uuid,uuid,text,text,text,text,bigint,text,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.record_shared_tour_provider_attestation(uuid,uuid,text,text,text,text,bigint,text,timestamptz) TO service_role;
CREATE FUNCTION public.revoke_shared_tour_provider_attestation(
  p_booking_id uuid,p_payment_id uuid,p_gateway text,p_transaction_id text,p_reason text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF p_reason IS NULL OR p_reason NOT IN ('refunded','partially_refunded','chargeback') THEN
    RETURN jsonb_build_object('ok',false,'state','invalid_reason'); END IF;
  UPDATE public.shared_tour_provider_attestations SET revoked_at=COALESCE(revoked_at,clock_timestamp())
    WHERE booking_id=p_booking_id AND payment_id=p_payment_id AND gateway=p_gateway AND transaction_id=p_transaction_id;
  IF FOUND THEN RETURN jsonb_build_object('ok',true,'state','revoked'); END IF;
  RETURN jsonb_build_object('ok',false,'state','not_found');
END $$;
REVOKE ALL ON FUNCTION public.revoke_shared_tour_provider_attestation(uuid,uuid,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_shared_tour_provider_attestation(uuid,uuid,text,text,text) TO service_role;
CREATE FUNCTION public.check_shared_tour_commercial_dispatch(p_booking_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b public.bookings%ROWTYPE; armed text;
BEGIN
  SELECT setting_value INTO armed FROM public.system_settings
  WHERE setting_key='shared_tour_agenda_commercial_enabled' FOR SHARE;
  IF armed IS DISTINCT FROM 'true' THEN RETURN jsonb_build_object('eligible',false,'state','disabled'); END IF;
  SELECT * INTO b FROM public.bookings WHERE id=p_booking_id AND shared_tour_commercial_ready FOR SHARE;
  IF NOT FOUND THEN RETURN jsonb_build_object('eligible',false,'state','not_commercial'); END IF;
  PERFORM 1 FROM public.users WHERE id=b.operator_id AND is_active AND user_type::text='operator' FOR SHARE;
  IF FOUND AND b.status_commercial::text='paid' AND b.payment_status::text='approved' THEN
    PERFORM 1 FROM public.shared_tour_provider_attestations v JOIN public.payments p ON p.id=v.payment_id
      JOIN public.shared_tour_commercial_receivers r ON r.gateway=v.gateway AND r.collector=v.collector
      WHERE v.booking_id=b.id AND v.operator_id=b.operator_id AND v.revoked_at IS NULL
        AND v.verified_at BETWEEN clock_timestamp()-interval '15 minutes' AND clock_timestamp()
        AND v.amount_cents=b.total_amount*100 AND v.amount_cents=p.amount_gross*100
        AND p.booking_id=b.id AND p.order_group_id IS NULL AND p.payment_type::text='full' AND p.status::text='approved'
        AND p.currency=v.currency AND p.gateway_name=v.gateway
        AND p.gateway_transaction_id=v.transaction_id AND (p.collector_id IS NULL OR p.collector_id=v.collector)
      FOR SHARE OF v,p,r;
    IF FOUND THEN RETURN jsonb_build_object('eligible',true,'state','verified'); END IF;
  END IF;
  RETURN jsonb_build_object('eligible',false,'state','payment_required');
END $$;
REVOKE ALL ON FUNCTION public.check_shared_tour_commercial_dispatch(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.check_shared_tour_commercial_dispatch(uuid) TO service_role;
CREATE TABLE public.shared_tour_commercial_assignment_claims(
  booking_id uuid PRIMARY KEY REFERENCES public.bookings(id) ON DELETE RESTRICT,
  assignment_id uuid NOT NULL UNIQUE REFERENCES public.operational_assignments(id) DEFERRABLE INITIALLY DEFERRED
);
ALTER TABLE public.shared_tour_commercial_assignment_claims ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.shared_tour_commercial_assignment_claims FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.guard_shared_tour_commercial_assignment()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF TG_OP='UPDATE' AND NEW.booking_id IS DISTINCT FROM OLD.booking_id AND EXISTS(
    SELECT 1 FROM public.bookings WHERE shared_tour_commercial_ready AND id=OLD.booking_id)
  THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='shared_tour_commercial_assignment_retarget_forbidden'; END IF;
  IF EXISTS(SELECT 1 FROM public.bookings WHERE shared_tour_commercial_ready AND id=NEW.booking_id) THEN
    IF NEW.assigned_operator_user_id IS DISTINCT FROM (SELECT operator_id FROM public.bookings WHERE id=NEW.booking_id)
    THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='shared_tour_commercial_wrong_operator'; END IF;
    IF public.check_shared_tour_commercial_dispatch(NEW.booking_id)->>'eligible' IS DISTINCT FROM 'true'
    THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='shared_tour_commercial_payment_required'; END IF;
    INSERT INTO public.shared_tour_commercial_assignment_claims AS claim (booking_id,assignment_id)
      VALUES (NEW.booking_id,NEW.id)
      ON CONFLICT (booking_id) DO UPDATE SET assignment_id=EXCLUDED.assignment_id
      WHERE claim.assignment_id=EXCLUDED.assignment_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='shared_tour_commercial_assignment_already_exists';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_shared_tour_commercial_assignment() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER trg_guard_shared_tour_commercial_assignment BEFORE INSERT OR UPDATE ON public.operational_assignments
FOR EACH ROW EXECUTE FUNCTION public.guard_shared_tour_commercial_assignment();
CREATE FUNCTION public.guard_shared_tour_commercial_operational_status()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NOT OLD.shared_tour_commercial_ready OR NEW.status_operational IS NOT DISTINCT FROM OLD.status_operational
    OR NEW.status_operational::text NOT IN ('confirmed','en_route','in_progress','completed') THEN RETURN NEW; END IF;
  IF NEW.status_commercial::text IS DISTINCT FROM 'paid' OR NEW.payment_status::text IS DISTINCT FROM 'approved'
    OR public.check_shared_tour_commercial_dispatch(NEW.id)->>'eligible' IS DISTINCT FROM 'true'
    OR NOT EXISTS(
      SELECT 1 FROM public.shared_tour_commercial_assignment_claims c
      JOIN public.operational_assignments a ON a.id=c.assignment_id AND a.booking_id=c.booking_id
      WHERE c.booking_id=NEW.id AND a.assignment_status::text IN ('assigned','confirmed','in_service','completed')
    ) THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='shared_tour_commercial_operational_gate'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_shared_tour_commercial_operational_status() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER trg_guard_shared_tour_commercial_operational_status BEFORE UPDATE OF status_operational ON public.bookings
FOR EACH ROW EXECUTE FUNCTION public.guard_shared_tour_commercial_operational_status();
