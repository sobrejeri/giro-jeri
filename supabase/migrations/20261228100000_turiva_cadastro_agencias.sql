-- =============================================================================
-- 20261228100000_turiva_cadastro_agencias.sql — Cadastro de agências por link
-- =============================================================================
-- A agência abre turivabrasil.com/operador/cadastro, confirma o WhatsApp com um
-- código de 6 números, preenche os dados e espera a análise do admin.
--   • agencia_cadastro_codigos: códigos enviados (só o resumo cifrado fica
--     guardado). Não usa otp_codes porque aqui ainda não existe conta.
--   • agencia_cadastros: os pedidos. A conta do painel só nasce na APROVAÇÃO.
--       pendente → aprovado | correcao (volta para a agência ajustar) | recusado
-- Tudo acessado só pela API (RLS ligada, sem políticas). Aditivo e idempotente:
-- pode rodar mais de uma vez e não mexe em nada que já existe.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.agencia_cadastro_codigos (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_e164     text NOT NULL,
  code_hash      text NOT NULL,
  attempts       smallint NOT NULL DEFAULT 0,
  created_at     timestamptz NOT NULL DEFAULT now(),
  expires_at     timestamptz NOT NULL,
  consumed_at    timestamptz,
  invalidated_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_agencia_cadastro_codigos_fone ON public.agencia_cadastro_codigos (phone_e164, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_agencia_cadastro_codigos_data ON public.agencia_cadastro_codigos (created_at DESC);

CREATE TABLE IF NOT EXISTS public.agencia_cadastros (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  status          text NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'correcao', 'aprovado', 'recusado')),
  phone_e164      text NOT NULL,              -- confirmado pelo código
  agencia         text NOT NULL,
  responsavel     text NOT NULL,
  document_type   text NOT NULL CHECK (document_type IN ('cpf', 'cnpj')),
  document_number text NOT NULL,              -- só números
  email           text NOT NULL,
  username        text NOT NULL,              -- vira o link da loja
  region_ids      uuid[] NOT NULL DEFAULT '{}',
  cadastur        text,
  instagram       text,
  mensagem        text,
  pacote          text CHECK (pacote IS NULL OR pacote IN ('essencial', 'completo')), -- plano que interessa
  aceite_em       timestamptz NOT NULL,       -- aceitou termos e privacidade
  motivo          text,                       -- o que corrigir, ou por que foi recusado
  revisado_por    uuid REFERENCES public.users(id) ON DELETE SET NULL,
  revisado_em     timestamptz,
  user_id         uuid REFERENCES public.users(id) ON DELETE SET NULL, -- conta criada
  enviado_em      timestamptz NOT NULL DEFAULT now(),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
-- Um pedido por WhatsApp e, entre os que estão em aberto, um por documento e @.
CREATE UNIQUE INDEX IF NOT EXISTS uq_agencia_cadastros_fone ON public.agencia_cadastros (phone_e164) WHERE status IN ('pendente', 'correcao');
CREATE UNIQUE INDEX IF NOT EXISTS uq_agencia_cadastros_doc  ON public.agencia_cadastros (document_number) WHERE status IN ('pendente', 'correcao');
CREATE UNIQUE INDEX IF NOT EXISTS uq_agencia_cadastros_user ON public.agencia_cadastros (lower(username)) WHERE status IN ('pendente', 'correcao');
CREATE INDEX IF NOT EXISTS idx_agencia_cadastros_status ON public.agencia_cadastros (status, enviado_em DESC);

ALTER TABLE public.agencia_cadastro_codigos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agencia_cadastros ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';

SELECT to_regclass('public.agencia_cadastros') IS NOT NULL        AS cadastros,
       to_regclass('public.agencia_cadastro_codigos') IS NOT NULL AS codigos;
