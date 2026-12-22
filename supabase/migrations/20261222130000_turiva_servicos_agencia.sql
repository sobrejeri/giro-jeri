-- =============================================================================
-- 20261222130000_turiva_servicos_agencia.sql — Serviços próprios da agência
-- =============================================================================
-- A agência cadastra um serviço exclusivo dela pelo painel. Ele vira um passeio
-- "sob cotação" (quote_only, 128) com dono (owner_operator_id):
--   • nasce DESLIGADO e 'pending' — só aparece depois que o admin aprova;
--   • aprovado: aparece no app para todos e na lojinha da agência;
--   • os pedidos de cotação desse passeio vão só para a agência dona.
-- Passeios do catálogo da Turiva continuam com owner_operator_id NULL e
-- approval_status NULL (nada muda para eles). Aditivo e idempotente.
-- =============================================================================

ALTER TABLE tours ADD COLUMN IF NOT EXISTS owner_operator_id UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE tours ADD COLUMN IF NOT EXISTS approval_status   TEXT;
ALTER TABLE tours ADD COLUMN IF NOT EXISTS approval_note     TEXT;
-- Valor de referência "a partir de" mostrado na vitrine (não é cobrado: o valor
-- final sai na cotação).
ALTER TABLE tours ADD COLUMN IF NOT EXISTS price_from_hint   DECIMAL(10, 2);

DO $$ BEGIN
  ALTER TABLE tours ADD CONSTRAINT chk_tours_approval_status
    CHECK (approval_status IS NULL OR approval_status IN ('pending', 'approved', 'rejected', 'archived'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS idx_tours_owner_operator ON tours (owner_operator_id) WHERE owner_operator_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tours_approval_pending ON tours (approval_status) WHERE approval_status = 'pending';

COMMENT ON COLUMN tours.owner_operator_id IS 'Agência dona do serviço exclusivo (NULL = catálogo da Turiva).';
COMMENT ON COLUMN tours.approval_status   IS 'Serviço de agência: pending | approved | rejected | archived (NULL = catálogo da Turiva).';

-- =============================================================================
-- VERIFICAÇÃO
-- =============================================================================
/*
SELECT column_name FROM information_schema.columns
 WHERE table_name = 'tours' AND column_name IN ('owner_operator_id','approval_status','approval_note','price_from_hint');
*/
