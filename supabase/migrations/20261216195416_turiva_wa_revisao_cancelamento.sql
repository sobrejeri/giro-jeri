BEGIN;
SET LOCAL lock_timeout = '5s';

-- Revisão da baixa do WhatsApp, sem gateway e sem alterar os planos legados.
CREATE TABLE turiva_private.revisoes_cancelamento_whatsapp (
  booking_id uuid PRIMARY KEY REFERENCES public.turiva_fechamentos_whatsapp(booking_id),
  solicitante uuid NOT NULL REFERENCES public.users(id),
  solicitado_em timestamptz NOT NULL DEFAULT now(),
  decisao text CHECK (decisao IN ('aprovar','recusar')),
  revisor uuid REFERENCES public.users(id),
  decidido_em timestamptz,
  CHECK ((decisao IS NULL AND revisor IS NULL AND decidido_em IS NULL)
      OR (decisao IS NOT NULL AND revisor IS NOT NULL AND decidido_em IS NOT NULL))
);
ALTER TABLE turiva_private.revisoes_cancelamento_whatsapp ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE turiva_private.revisoes_cancelamento_whatsapp FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.turiva_controle_wa_cancelamento(ator uuid,acao text,reserva uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE tipo text;
  b public.bookings%rowtype; f public.turiva_fechamentos_whatsapp%rowtype;
  r turiva_private.revisoes_cancelamento_whatsapp%rowtype; lista jsonb;
BEGIN
  SELECT u.user_type::text INTO tipo FROM public.users u WHERE u.id=ator AND u.is_active;
  IF tipo IS NULL OR acao IS NULL OR acao NOT IN ('consulta','listar','pedir','aprovar','recusar','receber','embarcar','concluir') THEN
    RETURN '"negado"';
  END IF;
  IF acao='listar' AND tipo <> 'admin' THEN RETURN '[]'; END IF;
  IF acao<>'listar' THEN
    IF NOT EXISTS (SELECT FROM public.turiva_fechamentos_whatsapp x WHERE x.booking_id=reserva) THEN RETURN '"comum"'; END IF;
    SELECT * INTO b FROM public.bookings WHERE id=reserva FOR UPDATE;
    IF NOT FOUND OR (tipo<>'admin' AND b.user_id IS DISTINCT FROM ator) THEN RETURN '"negado"'; END IF;
    SELECT * INTO f FROM public.turiva_fechamentos_whatsapp WHERE booking_id=reserva;
    SELECT * INTO r FROM turiva_private.revisoes_cancelamento_whatsapp WHERE booking_id=reserva;
  END IF;

  IF acao IN ('listar','consulta') THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', b0.id,'codigo',b0.booking_code,'data',b0.service_date,'sinal',f0.pago_centavos,
      'saldo',f0.saldo_centavos,'recebido',f0.saldo_recebido_em,'pedido',r0.solicitado_em,'decisao',r0.decisao,
      'cancelada',b0.status_commercial IN ('cancelled','expired','refunded') OR b0.status_operational='cancelled',
      'concluido',b0.status_operational='completed','iniciado',b0.status_operational IN ('in_progress','completed'),
      'pago',true,'whatsapp',true,'manual',false
    ) ORDER BY r0.solicitado_em DESC NULLS LAST, b0.created_at DESC),'[]'::jsonb) INTO lista
    FROM public.turiva_fechamentos_whatsapp f0 JOIN public.bookings b0 ON b0.id=f0.booking_id
    LEFT JOIN turiva_private.revisoes_cancelamento_whatsapp r0 ON r0.booking_id=b0.id
    WHERE (acao='consulta' AND b0.id=reserva) OR (acao='listar' AND (
      r0.booking_id IS NOT NULL OR (b0.status_commercial='paid'
        AND b0.status_operational NOT IN ('in_progress','completed','cancelled') AND f0.saldo_recebido_em IS NULL)
    ));
    IF acao='consulta' THEN RETURN lista->0; END IF;
    RETURN lista;
  END IF;

  IF b.status_commercial IS DISTINCT FROM 'paid'
     OR b.status_operational IS NULL OR b.status_operational IN ('cancelled','completed','in_progress')
     OR b.completed_at IS NOT NULL OR f.saldo_recebido_em IS NOT NULL THEN
    RETURN '"bloqueado"';
  END IF;
  IF acao='pedir' THEN
    IF r.decisao IS NOT NULL THEN RETURN '"decidido"'; END IF;
    INSERT INTO turiva_private.revisoes_cancelamento_whatsapp(booking_id,solicitante)
    VALUES(reserva,ator) ON CONFLICT(booking_id) DO NOTHING;
    RETURN '"em_revisao"';
  ELSIF acao IN ('aprovar','recusar') THEN
    IF tipo<>'admin' THEN RETURN '"negado"'; END IF;
    IF r.booking_id IS NULL OR r.decisao IS NOT NULL THEN RETURN '"bloqueado"'; END IF;
    UPDATE turiva_private.revisoes_cancelamento_whatsapp
    SET decisao=acao, revisor=ator,decidido_em=now() WHERE booking_id=reserva;
    IF acao='aprovar' THEN
      UPDATE public.bookings SET status_commercial='cancelled',status_operational='cancelled',
        cancelled_at=now(),cancel_reason='Cotação WhatsApp: cancelamento aprovado manualmente, sem estorno automático.'
        WHERE id=reserva;
    END IF;
    RETURN '"registrado"';
  END IF;
  RETURN '"bloqueado"';
END $$;
REVOKE ALL ON FUNCTION public.turiva_controle_wa_cancelamento(uuid,text,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.turiva_controle_wa_cancelamento(uuid,text,uuid) TO service_role;

CREATE FUNCTION turiva_private.travar_operacao_durante_revisao_whatsapp()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE d text; existe boolean;
BEGIN
  IF NOT EXISTS (SELECT FROM public.turiva_fechamentos_whatsapp f WHERE f.booking_id=NEW.id) THEN RETURN NEW; END IF;
  SELECT r.decisao INTO d FROM turiva_private.revisoes_cancelamento_whatsapp r WHERE r.booking_id=NEW.id;
  existe:=FOUND;
  IF ((NEW.status_commercial='cancelled' AND OLD.status_commercial IS DISTINCT FROM NEW.status_commercial)
       OR (NEW.status_operational='cancelled' AND OLD.status_operational IS DISTINCT FROM NEW.status_operational))
     AND d IS DISTINCT FROM 'aprovar' THEN
    RAISE EXCEPTION 'wa_cancelamento_requer_revisao' USING ERRCODE='23514';
  END IF;
  IF NEW.status_operational IS DISTINCT FROM OLD.status_operational
     AND NEW.status_operational IN ('en_route','in_progress','completed')
     AND existe AND d IS NULL THEN
    RAISE EXCEPTION 'wa_cancelamento_em_revisao' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION turiva_private.travar_operacao_durante_revisao_whatsapp() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER turiva_wa_trava_revisao_cancelamento
BEFORE UPDATE OF status_commercial,status_operational ON public.bookings
FOR EACH ROW EXECUTE FUNCTION turiva_private.travar_operacao_durante_revisao_whatsapp();

CREATE FUNCTION turiva_private.travar_despacho_wa_em_revisao()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE estado text;
BEGIN
  IF NOT EXISTS (SELECT FROM public.turiva_fechamentos_whatsapp f WHERE f.booking_id=NEW.booking_id) THEN RETURN NEW; END IF;
  SELECT status_commercial::text INTO estado FROM public.bookings WHERE id=NEW.booking_id FOR UPDATE;
  IF estado IS DISTINCT FROM 'paid' OR EXISTS (
    SELECT FROM turiva_private.revisoes_cancelamento_whatsapp r WHERE r.booking_id=NEW.booking_id AND r.decisao IS NULL
  ) THEN
    RAISE EXCEPTION 'wa_cancelamento_em_revisao' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION turiva_private.travar_despacho_wa_em_revisao() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER turiva_wa_trava_despacho_revisao
BEFORE INSERT OR UPDATE OF driver_name,driver_phone,assignment_status ON public.operational_assignments
FOR EACH ROW EXECUTE FUNCTION turiva_private.travar_despacho_wa_em_revisao();

CREATE OR REPLACE FUNCTION public.turiva_saldo_whatsapp_recebido(p_ator uuid, p_reserva uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE ator public.users; b public.bookings; f public.turiva_fechamentos_whatsapp;
BEGIN
  SELECT * INTO ator FROM public.users WHERE id = p_ator AND is_active;
  IF NOT FOUND OR ator.user_type NOT IN ('admin','operator') THEN RETURN '{"estado":"negado"}'; END IF;
  SELECT * INTO b FROM public.bookings WHERE id = p_reserva FOR UPDATE;
  IF NOT FOUND OR (ator.user_type = 'operator' AND b.operator_id IS DISTINCT FROM p_ator) THEN RETURN '{"estado":"negado"}'; END IF;
  SELECT * INTO f FROM public.turiva_fechamentos_whatsapp WHERE booking_id = p_reserva FOR UPDATE;
  IF NOT FOUND THEN RETURN '{"estado":"sem_fechamento"}'; END IF;
  IF f.saldo_centavos = 0 OR f.saldo_recebido_em IS NOT NULL THEN RETURN '{"estado":"ja_registrado"}'; END IF;
  IF b.status_commercial IS DISTINCT FROM 'paid' OR b.status_operational IS DISTINCT FROM 'in_progress'
     OR EXISTS (SELECT FROM turiva_private.revisoes_cancelamento_whatsapp r
       WHERE r.booking_id=p_reserva AND r.decisao IS NULL) THEN
    RETURN '{"estado":"bloqueado"}';
  END IF;
  UPDATE public.turiva_fechamentos_whatsapp SET saldo_recebido_por = p_ator, saldo_recebido_em = now()
   WHERE booking_id = p_reserva;
  RETURN '{"estado":"registrado"}';
END $$;
REVOKE ALL ON FUNCTION public.turiva_saldo_whatsapp_recebido(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.turiva_saldo_whatsapp_recebido(uuid,uuid) TO service_role;

COMMIT;
