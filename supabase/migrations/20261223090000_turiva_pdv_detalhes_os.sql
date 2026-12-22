-- =============================================================================
-- 20261223090000_turiva_pdv_detalhes_os.sql — Lançamento completo no PDV
-- =============================================================================
-- Detalhes do lançamento da agência, usados na OS (ordem de serviço) que vai
-- para o executor e para o cliente:
--   { service_id, veiculo, opcional, data_hora, embarque,
--     executor: { nome, telefone, pix },
--     repasse:  { valor, pago } }
-- O repasse ao executor é pago pela agência, fora da plataforma; aqui só fica
-- registrado para mostrar quanto a agência recebeu de verdade.
-- Aditivo e idempotente.
-- =============================================================================

ALTER TABLE public.pdv_movimentos ADD COLUMN IF NOT EXISTS detalhes jsonb NOT NULL DEFAULT '{}';

NOTIFY pgrst, 'reload schema';

-- VERIFICAÇÃO
-- SELECT column_name FROM information_schema.columns WHERE table_name = 'pdv_movimentos' AND column_name = 'detalhes';
