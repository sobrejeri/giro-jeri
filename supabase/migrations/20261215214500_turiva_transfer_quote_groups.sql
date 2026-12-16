BEGIN;
ALTER TABLE public.transfer_quotes ADD CONSTRAINT transfer_quotes_id_owner_roundtrip_key UNIQUE(id,user_id);

CREATE TABLE public.turiva_transfer_quote_groups (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES public.users(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(id,user_id)
);
CREATE TABLE public.turiva_transfer_quote_group_legs (
 group_id uuid NOT NULL,
 user_id uuid NOT NULL,
 direction text NOT NULL CHECK(direction IN ('ida','volta')),
 quote_id uuid NOT NULL UNIQUE,
 PRIMARY KEY(group_id,direction),
 FOREIGN KEY(group_id,user_id) REFERENCES public.turiva_transfer_quote_groups(id,user_id),
 FOREIGN KEY(quote_id,user_id) REFERENCES public.transfer_quotes(id,user_id)
);
ALTER TABLE public.turiva_transfer_quote_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.turiva_transfer_quote_group_legs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.turiva_transfer_quote_groups,public.turiva_transfer_quote_group_legs FROM public,anon,authenticated,service_role;
GRANT SELECT ON public.turiva_transfer_quote_groups,public.turiva_transfer_quote_group_legs TO service_role;

CREATE FUNCTION public.turiva_agrupar_cotacoes_transfer(p_ator uuid,p_ida uuid,p_volta uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a public.transfer_quotes; b public.transfer_quotes; g uuid;
BEGIN
 IF p_ator IS NULL OR p_ida IS NULL OR p_volta IS NULL OR p_ida=p_volta THEN RETURN '{"estado":"indisponivel"}'; END IF;
 PERFORM 1 FROM public.users WHERE id=p_ator AND is_active FOR SHARE;
 IF NOT FOUND THEN RETURN '{"estado":"indisponivel"}'; END IF;
 -- Stable acquisition order, and no cross-owner quote lock.
 PERFORM 1 FROM public.transfer_quotes WHERE id IN (p_ida,p_volta) AND user_id=p_ator ORDER BY id FOR UPDATE;
 SELECT * INTO a FROM public.transfer_quotes WHERE id=p_ida AND user_id=p_ator;
 SELECT * INTO b FROM public.transfer_quotes WHERE id=p_volta AND user_id=p_ator;
 IF a.id IS NULL OR b.id IS NULL THEN RETURN '{"estado":"indisponivel"}'; END IF;
 SELECT i.group_id INTO g FROM public.turiva_transfer_quote_group_legs i
 JOIN public.turiva_transfer_quote_group_legs v USING(group_id,user_id)
 WHERE i.quote_id=a.id AND v.quote_id=b.id AND i.direction='ida' AND v.direction='volta';
 IF g IS NULL THEN
  IF a.status IS DISTINCT FROM 'pending_quote' OR b.status IS DISTINCT FROM 'pending_quote'
   OR a.booking_id IS NOT NULL OR b.booking_id IS NOT NULL
   OR a.region_id IS DISTINCT FROM b.region_id
   OR (b.service_date,b.service_time)<=(a.service_date,a.service_time)
   OR EXISTS(SELECT 1 FROM public.turiva_transfer_quote_group_legs l WHERE l.quote_id IN(a.id,b.id))
  THEN RETURN '{"estado":"bloqueado"}'; END IF;
  INSERT INTO public.turiva_transfer_quote_groups(user_id) VALUES(p_ator) RETURNING id INTO g;
  INSERT INTO public.turiva_transfer_quote_group_legs(group_id,user_id,direction,quote_id)
  VALUES(g,p_ator,'ida',a.id),(g,p_ator,'volta',b.id);
 END IF;
 RETURN jsonb_build_object('estado','agrupado','grupo_id',g,'trechos',jsonb_build_array(
  jsonb_build_object('direcao','ida','cotacao_id',a.id,'data',a.service_date,'hora',a.service_time,'estado',a.status),
  jsonb_build_object('direcao','volta','cotacao_id',b.id,'data',b.service_date,'hora',b.service_time,'estado',b.status)));
END $$;
REVOKE ALL ON FUNCTION public.turiva_agrupar_cotacoes_transfer(uuid,uuid,uuid) FROM public,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.turiva_agrupar_cotacoes_transfer(uuid,uuid,uuid) TO service_role;
COMMENT ON FUNCTION public.turiva_agrupar_cotacoes_transfer(uuid,uuid,uuid) IS
 'Links two explicit pending quotes from the authenticated owner. Route inversion, same passengers and route feasibility are handled by quote entry, not inferred from free text. Does not book, accept, dispatch or charge either leg.';
COMMIT;
