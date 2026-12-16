BEGIN;
CREATE TABLE public.turiva_dados_os_sinal_externo (
 booking_id uuid PRIMARY KEY REFERENCES public.turiva_sinais_externos(booking_id) ON DELETE CASCADE,
 dados jsonb NOT NULL CHECK (jsonb_typeof(dados) = 'object'),
 registrado_por uuid NOT NULL REFERENCES public.users(id),
 registrado_em timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.turiva_dados_os_sinal_externo ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.turiva_dados_os_sinal_externo FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.turiva_confirmar_sinal_com_ordem(p_ator uuid,p_acao text,p_reserva uuid,p_meio text,p_valor_centavos bigint,p_referencia text,p_conferido boolean,p_dados jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b public.bookings; resultado jsonb; pessoas jsonb; anterior jsonb; n integer; documentos integer;
BEGIN
 PERFORM 1 FROM public.users WHERE id=p_ator AND is_active AND user_type='admin' FOR SHARE;
 IF NOT FOUND THEN RETURN '{"estado":"indisponivel"}'; END IF;
 IF p_acao='listar' THEN
  resultado := public.turiva_sinal_externo(p_ator,p_acao,p_reserva,p_meio,p_valor_centavos,p_referencia,p_conferido);
  RETURN jsonb_build_object('lista',coalesce((
   SELECT jsonb_agg(l.item || jsonb_build_object('quantidade_passageiros',x.people_count) ORDER BY l.pos)
   FROM jsonb_array_elements(resultado->'lista') WITH ORDINALITY AS l(item,pos)
   JOIN public.bookings x ON x.id=(l.item->>'id')::uuid
  ),'[]'::jsonb));
 END IF;
 IF p_acao IS DISTINCT FROM 'confirmar' THEN RETURN '{"estado":"indisponivel"}'; END IF;
 SELECT * INTO b FROM public.bookings WHERE id=p_reserva FOR UPDATE;
 IF NOT FOUND THEN RETURN '{"estado":"indisponivel"}'; END IF;
 IF jsonb_typeof(p_dados) IS DISTINCT FROM 'object'
    OR jsonb_typeof(p_dados->'passageiros') IS DISTINCT FROM 'array'
    OR jsonb_typeof(p_dados->'responsavel') IS DISTINCT FROM 'object'
    OR jsonb_typeof(p_dados->'responsavel_viaja') IS DISTINCT FROM 'boolean'
    OR jsonb_typeof(p_dados->'total_centavos') IS DISTINCT FROM 'number' THEN RETURN '{"estado":"dados_ordem_invalidos"}'; END IF;
 IF (p_dados->>'total_centavos')::numeric IS DISTINCT FROM b.total_amount*100 THEN RETURN '{"estado":"dados_ordem_invalidos"}'; END IF;
 n:=jsonb_array_length(p_dados->'passageiros') + ((p_dados->>'responsavel_viaja')::boolean)::integer;
 IF n NOT BETWEEN 1 AND 100 OR n IS DISTINCT FROM b.people_count THEN RETURN '{"estado":"dados_ordem_invalidos"}'; END IF;
 pessoas:=jsonb_build_array(p_dados->'responsavel') || (p_dados->'passageiros');
 IF EXISTS(SELECT FROM jsonb_array_elements(pessoas) AS t(p)
   WHERE char_length(coalesce(p->>'nome','')) NOT BETWEEN 3 AND 160 OR coalesce(p->>'cpf','') !~ '^[0-9]{11}$')
 THEN RETURN '{"estado":"dados_ordem_invalidos"}'; END IF;
 SELECT count(DISTINCT p->>'cpf') INTO documentos FROM jsonb_array_elements(pessoas) AS t(p);
 IF documentos <> jsonb_array_length(pessoas) THEN RETURN '{"estado":"dados_ordem_invalidos"}'; END IF;
 SELECT dados INTO anterior FROM public.turiva_dados_os_sinal_externo WHERE booking_id=b.id;
 IF FOUND AND anterior IS DISTINCT FROM p_dados THEN RETURN '{"estado":"dados_ordem_invalidos"}'; END IF;
 resultado:=public.turiva_sinal_externo(p_ator,p_acao,p_reserva,p_meio,p_valor_centavos,p_referencia,p_conferido);
 IF resultado->>'estado'='confirmado' AND resultado->>'novo'='true' THEN
  INSERT INTO public.turiva_dados_os_sinal_externo(booking_id,dados,registrado_por) VALUES(b.id,p_dados,p_ator);
 END IF;
 RETURN resultado;
END $$;
REVOKE ALL ON FUNCTION public.turiva_confirmar_sinal_com_ordem(uuid,text,uuid,text,bigint,text,boolean,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.turiva_confirmar_sinal_com_ordem(uuid,text,uuid,text,bigint,text,boolean,jsonb) TO service_role;

-- O link atual da OS é compartilhável. CPF nunca sai inteiro por esse canal.
CREATE FUNCTION public.turiva_os_sinal_externo_resumo(p_reserva uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object(
   'responsavel',jsonb_build_object('nome',d.dados->'responsavel'->>'nome','cpf','***.***.***-'||right(d.dados->'responsavel'->>'cpf',2)),
   'responsavel_viaja',d.dados->'responsavel_viaja',
   'passageiros',coalesce((SELECT jsonb_agg(jsonb_build_object('nome',j.p->>'nome','cpf','***.***.***-'||right(j.p->>'cpf',2)) ORDER BY j.pos)
    FROM jsonb_array_elements(d.dados->'passageiros') WITH ORDINALITY AS j(p,pos)),'[]'::jsonb),
   'total_centavos',s.total_centavos,'sinal_centavos',s.sinal_centavos,'saldo_centavos',s.saldo_centavos)
 FROM public.turiva_dados_os_sinal_externo d
 JOIN public.booking_sinal_plans s ON s.booking_id=d.booking_id
 JOIN public.bookings b ON b.id=d.booking_id
 WHERE d.booking_id=p_reserva AND b.cancelled_at IS NULL
   AND b.status_commercial NOT IN ('cancelled','expired','refunded')
   AND EXISTS(SELECT FROM public.operational_assignments a WHERE a.booking_id=b.id);
$$;
REVOKE ALL ON FUNCTION public.turiva_os_sinal_externo_resumo(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.turiva_os_sinal_externo_resumo(uuid) TO service_role;
COMMIT;
