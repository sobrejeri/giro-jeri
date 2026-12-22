-- =============================================================================
-- 20261222120000_turiva_lojinha_agencia.sql — Lojinha da agência
-- =============================================================================
-- Configurações da página /loja/<slug>: WhatsApp de atendimento (cadastrado
-- pela própria agência para aparecer na loja), descrição, cidade, Instagram,
-- cor e se a loja está ligada. A capa reaproveita users.cover_photo_url (015)
-- e o logo, a foto de perfil. Aditivo e idempotente.
-- =============================================================================

ALTER TABLE users ADD COLUMN IF NOT EXISTS store_settings JSONB;

COMMENT ON COLUMN users.store_settings IS
  'Lojinha da agência: {active, whatsapp, bio, city, instagram, color}. NULL = loja não configurada.';

-- =============================================================================
-- VERIFICAÇÃO
-- =============================================================================
/*
SELECT column_name, data_type FROM information_schema.columns
 WHERE table_name = 'users' AND column_name = 'store_settings';
*/
