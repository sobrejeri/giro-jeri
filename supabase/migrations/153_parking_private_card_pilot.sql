-- Separate R$1 card checkout associated with the authenticated pilot buyer only.
-- No commercial bookings, payments, parking stays, notifications or split ledger.
CREATE TABLE IF NOT EXISTS public.parking_private_card_pilot (
  slot text PRIMARY KEY DEFAULT 'credit-r1-v1' CHECK (slot='credit-r1-v1'),
  buyer_id uuid NOT NULL REFERENCES public.users(id),
  recipient_id text NOT NULL CHECK (recipient_id ~ '^re_[A-Za-z0-9]{6,64}$'),
  claim_key uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^TURIVA-CARD-PILOT-[A-Z0-9]{12,36}$'),
  amount_cents integer NOT NULL DEFAULT 100 CHECK (amount_cents=100),
  installments integer NOT NULL DEFAULT 1 CHECK (installments=1),
  claimed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  order_id text UNIQUE CHECK (order_id ~ '^or_[A-Za-z0-9]{6,64}$')
);
ALTER TABLE public.parking_private_card_pilot ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.parking_private_card_pilot FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.parking_private_card_pilot TO service_role;

CREATE OR REPLACE FUNCTION public.parking_private_card_authorized(p_buyer uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.parking_private_pix_pilot s
    JOIN public.parking_reservations r ON r.id=s.reservation_id
    JOIN public.parking_lots l ON l.id=r.lot_id
    JOIN public.users u ON u.id=r.user_id
    WHERE s.slot='r1-v1' AND s.confirmed_at IS NOT NULL AND r.user_id=p_buyer
      AND r.status='confirmed' AND r.payment_status='paid'
      AND r.policy_snapshot->>'turiva_private_pilot'='r1-v1'
      AND l.name='[TESTE DOT] Unidade B' AND l.is_active IS FALSE AND l.capacity=0
      AND u.is_active IS TRUE AND u.user_type='tourist'
  )
$$;

CREATE OR REPLACE FUNCTION public.parking_claim_private_card(p_buyer uuid,p_recipient text,p_until timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE s public.parking_private_card_pilot%ROWTYPE;
BEGIN
  IF p_until IS NULL OR p_until<=clock_timestamp() OR p_until>clock_timestamp()+interval '24 hours'
    OR p_recipient IS NULL OR p_recipient !~ '^re_[A-Za-z0-9]{6,64}$'
    OR NOT public.parking_private_card_authorized(p_buyer)
    OR NOT EXISTS (SELECT 1 FROM public.system_settings
       WHERE setting_key='payment_pagarme_platform_recipient_id' AND trim(setting_value)=p_recipient)
  THEN RETURN jsonb_build_object('state','unavailable'); END IF;
  INSERT INTO public.parking_private_card_pilot(buyer_id,recipient_id,code)
  VALUES (p_buyer,p_recipient,'TURIVA-CARD-PILOT-'||upper(replace(gen_random_uuid()::text,'-','')))
  ON CONFLICT (slot) DO NOTHING RETURNING * INTO s;
  IF NOT FOUND THEN RETURN jsonb_build_object('state','already_claimed'); END IF;
  RETURN jsonb_build_object('state','claimed','key',s.claim_key,'code',s.code);
END $$;

CREATE OR REPLACE FUNCTION public.parking_record_private_card_order(p_key uuid,p_order text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
BEGIN
  IF p_order IS NULL OR p_order !~ '^or_[A-Za-z0-9]{6,64}$' THEN RETURN false; END IF;
  UPDATE public.parking_private_card_pilot SET order_id=p_order
    WHERE claim_key=p_key AND (order_id IS NULL OR order_id=p_order);
  RETURN FOUND;
END $$;

REVOKE ALL ON FUNCTION public.parking_private_card_authorized(uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.parking_claim_private_card(uuid,text,timestamptz) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.parking_record_private_card_order(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.parking_private_card_authorized(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.parking_claim_private_card(uuid,text,timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.parking_record_private_card_order(uuid,text) TO service_role;
