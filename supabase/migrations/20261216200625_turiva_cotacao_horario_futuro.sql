BEGIN;
SET LOCAL lock_timeout = '5s';

-- Vale para o aceite no site e para "Fechar pelo WhatsApp". A baixa pelo
-- WhatsApp é transacional: uma falha aqui também desfaz reserva e referência.
-- Atualizações históricas como "expired" continuam permitidas.
CREATE FUNCTION turiva_private.travar_cotacao_fora_de_horario()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status::text IN ('quoted','accepted')
     AND (NEW.service_date IS NULL OR NEW.service_time IS NULL OR NEW.service_time >= time '24:00'
          OR (NEW.service_date + NEW.service_time) <= (clock_timestamp() AT TIME ZONE 'America/Fortaleza')) THEN
    RAISE EXCEPTION 'turiva_cotacao_horario_passado' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION turiva_private.travar_cotacao_fora_de_horario() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER turiva_tour_quote_horario_futuro
BEFORE UPDATE OF status ON public.tour_quotes
FOR EACH ROW EXECUTE FUNCTION turiva_private.travar_cotacao_fora_de_horario();
CREATE TRIGGER turiva_transfer_quote_horario_futuro
BEFORE UPDATE OF status ON public.transfer_quotes
FOR EACH ROW EXECUTE FUNCTION turiva_private.travar_cotacao_fora_de_horario();

COMMIT;
