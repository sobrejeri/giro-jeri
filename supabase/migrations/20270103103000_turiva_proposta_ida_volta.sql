BEGIN;
CREATE OR REPLACE FUNCTION public.turiva_precificar_grupo_translado(
 p_grupo uuid, p_ator uuid, p_ida integer, p_volta integer,
 p_expira timestamptz, p_notas text, p_manual boolean, p_taxa_bps integer, p_vendedor uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE ida public.transfer_quotes%ROWTYPE; volta public.transfer_quotes%ROWTYPE;
 cliente uuid; ator_tipo text; comissao numeric; sinal_ida integer; sinal_volta integer;
 ids uuid[];
BEGIN
 IF p_grupo IS NULL OR p_ator IS NULL OR p_manual IS NULL OR p_ida IS NULL OR p_volta IS NULL
 OR p_ida NOT BETWEEN 1 AND 999999999 OR p_volta NOT BETWEEN 1 AND 999999999
 OR length(coalesce(p_notas,'')) > 2000
 OR (NOT p_manual AND (p_expira IS NULL OR p_expira <= now() OR p_taxa_bps IS NOT NULL))
 OR (p_taxa_bps IS NOT NULL AND p_taxa_bps NOT BETWEEN 0 AND 10000)
 THEN RETURN '{"estado":"invalido"}'::jsonb; END IF;
 SELECT user_type::text INTO ator_tipo FROM public.users WHERE id=p_ator AND is_active FOR SHARE;
 IF ator_tipo IS NULL OR ator_tipo NOT IN ('admin','operator') OR (p_manual AND (ator_tipo <> 'admin' OR p_vendedor IS NOT NULL))
 THEN RETURN '{"estado":"indisponivel"}'::jsonb; END IF;
 IF p_vendedor IS NOT NULL THEN
  SELECT v.comissao_pct INTO comissao FROM public.agencia_vendedores v JOIN public.users u ON u.id=v.user_id
  WHERE v.user_id=p_vendedor AND v.operator_id=p_ator AND v.pausado_em IS NULL AND v.removido_em IS NULL AND u.is_active FOR SHARE OF v,u;
  IF NOT FOUND THEN RETURN '{"estado":"indisponivel"}'::jsonb; END IF;
 END IF;
 SELECT user_id INTO cliente FROM public.turiva_transfer_quote_groups WHERE id=p_grupo FOR UPDATE;
 IF NOT FOUND THEN RETURN '{"estado":"invalido"}'::jsonb; END IF;
 SELECT array_agg(quote_id ORDER BY quote_id) INTO ids FROM public.turiva_transfer_quote_group_legs WHERE group_id=p_grupo AND user_id=cliente;
 IF cardinality(ids) IS DISTINCT FROM 2 THEN RETURN '{"estado":"invalido"}'::jsonb; END IF;
 -- As duas linhas ficam bloqueadas até o fim da transação. Nada parcial.
 PERFORM 1 FROM public.transfer_quotes WHERE id=ANY(ids) ORDER BY id FOR UPDATE;
 SELECT q.* INTO ida FROM public.transfer_quotes q JOIN public.turiva_transfer_quote_group_legs l ON l.quote_id=q.id WHERE l.group_id=p_grupo AND l.direction='ida' AND q.user_id=cliente;
 SELECT q.* INTO volta FROM public.transfer_quotes q JOIN public.turiva_transfer_quote_group_legs l ON l.quote_id=q.id WHERE l.group_id=p_grupo AND l.direction='volta' AND q.user_id=cliente;
 IF ida.id IS NULL OR volta.id IS NULL OR ida.status <> 'pending_quote' OR volta.status <> 'pending_quote'
 OR ida.booking_id IS NOT NULL OR volta.booking_id IS NOT NULL
 OR ida.service_date IS NULL OR ida.service_time IS NULL OR volta.service_date IS NULL OR volta.service_time IS NULL
 OR ((ida.service_date+ida.service_time) AT TIME ZONE 'America/Fortaleza') <= now()
 OR ((volta.service_date+volta.service_time) AT TIME ZONE 'America/Fortaleza') <= now()
 OR EXISTS (SELECT 1 FROM public.turiva_propostas_whatsapp WHERE tipo='translado' AND cotacao_id=ANY(ids))
 THEN RETURN '{"estado":"conflito"}'::jsonb; END IF;
 IF p_manual THEN
  IF p_taxa_bps IS NOT NULL THEN
   sinal_ida := (p_ida::bigint*p_taxa_bps+5000)/10000;
   sinal_volta := (p_volta::bigint*p_taxa_bps+5000)/10000;
   IF p_taxa_bps BETWEEN 1 AND 9999 AND (sinal_ida NOT BETWEEN 1 AND p_ida-1 OR sinal_volta NOT BETWEEN 1 AND p_volta-1) THEN
    RETURN '{"estado":"invalido"}'::jsonb;
   END IF;
  END IF;
  INSERT INTO public.turiva_propostas_whatsapp(tipo,cotacao_id,total_centavos,sinal_centavos,taxa_bps,registrado_por)
  VALUES('translado',ida.id,p_ida,sinal_ida,p_taxa_bps,p_ator),('translado',volta.id,p_volta,sinal_volta,p_taxa_bps,p_ator);
 ELSE
  UPDATE public.transfer_quotes SET quoted_price=CASE WHEN id=ida.id THEN p_ida::numeric/100 ELSE p_volta::numeric/100 END,
   quote_notes=p_notas,status='quoted',quoted_by_user_id=p_ator,quoted_at=now(),expires_at=p_expira
  WHERE id=ANY(ids);
  IF p_vendedor IS NOT NULL THEN
   INSERT INTO public.cotacao_vendedor(tipo,quote_id,operator_id,seller_id,comissao_pct)
   VALUES('translado',ida.id,p_ator,p_vendedor,comissao),('translado',volta.id,p_ator,p_vendedor,comissao);
  END IF;
 END IF;
 RETURN '{"estado":"ok"}'::jsonb;
END $$;
REVOKE ALL ON FUNCTION public.turiva_precificar_grupo_translado(uuid,uuid,integer,integer,timestamptz,text,boolean,integer,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.turiva_precificar_grupo_translado(uuid,uuid,integer,integer,timestamptz,text,boolean,integer,uuid) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
