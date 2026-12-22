-- =============================================================================
-- 20261222140000_turiva_pdv_agencia.sql — PDV da agência
-- =============================================================================
-- Ponto de venda no painel do operador (referência de uso: PDVs de balcão):
--   • pdv_clientes   — clientes da agência (nome, telefone, observações);
--   • pdv_caixas     — abertura e fechamento de caixa (valor inicial e contado);
--   • pdv_movimentos — vendas (com itens), vendas livres e despesas, com forma
--     de pagamento e situação (pago / a receber / cancelado).
-- É controle da própria agência: não cobra o cliente, não gera repasse nem
-- comissão da Turiva. Tudo acessado só pela API (RLS ligada, sem políticas).
-- Aditivo e idempotente.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.pdv_clientes (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operator_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  name        varchar(200) NOT NULL,
  phone       varchar(30),
  notes       text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pdv_clientes_nome_chk CHECK (length(btrim(name)) > 0)
);
CREATE INDEX IF NOT EXISTS idx_pdv_clientes_operador ON public.pdv_clientes (operator_id, name);

CREATE TABLE IF NOT EXISTS public.pdv_caixas (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operator_id     uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  opened_at       timestamptz NOT NULL DEFAULT now(),
  opening_amount  numeric(10,2) NOT NULL DEFAULT 0,
  closed_at       timestamptz,
  counted_amount  numeric(10,2),
  expected_amount numeric(10,2),
  notes           text,
  CONSTRAINT pdv_caixas_valores_chk CHECK (opening_amount >= 0 AND (counted_amount IS NULL OR counted_amount >= 0))
);
-- Um caixa aberto por agência.
CREATE UNIQUE INDEX IF NOT EXISTS uq_pdv_caixa_aberto ON public.pdv_caixas (operator_id) WHERE closed_at IS NULL;

CREATE TABLE IF NOT EXISTS public.pdv_movimentos (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operator_id    uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  caixa_id       uuid REFERENCES public.pdv_caixas(id) ON DELETE SET NULL,
  cliente_id     uuid REFERENCES public.pdv_clientes(id) ON DELETE SET NULL,
  customer_name  varchar(200),
  customer_phone varchar(30),
  kind           text NOT NULL,
  description    varchar(300),
  items          jsonb NOT NULL DEFAULT '[]',
  service_date   date,
  total          numeric(10,2) NOT NULL,
  payment_method text NOT NULL,
  status         text NOT NULL DEFAULT 'paid',
  code           varchar(12) NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  paid_at        timestamptz,
  CONSTRAINT pdv_mov_kind_chk    CHECK (kind IN ('venda', 'venda_livre', 'despesa')),
  CONSTRAINT pdv_mov_pag_chk     CHECK (payment_method IN ('pix', 'cartao', 'dinheiro', 'outro')),
  CONSTRAINT pdv_mov_status_chk  CHECK (status IN ('paid', 'pending', 'cancelled')),
  CONSTRAINT pdv_mov_total_chk   CHECK (total > 0)
);
CREATE INDEX IF NOT EXISTS idx_pdv_mov_operador_data ON public.pdv_movimentos (operator_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pdv_mov_pendentes ON public.pdv_movimentos (operator_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_pdv_mov_cliente ON public.pdv_movimentos (cliente_id) WHERE cliente_id IS NOT NULL;

ALTER TABLE public.pdv_clientes   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pdv_caixas     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pdv_movimentos ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';

-- =============================================================================
-- VERIFICAÇÃO
-- =============================================================================
/*
SELECT table_name FROM information_schema.tables
 WHERE table_schema = 'public' AND table_name IN ('pdv_clientes','pdv_caixas','pdv_movimentos');
*/
