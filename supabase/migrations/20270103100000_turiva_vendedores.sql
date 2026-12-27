-- Vendedores da agência: cada um entra com o próprio CPF ou WhatsApp e trabalha
-- em nome da agência. Aqui ficam o cadastro, quem atende cada pedido, o caixa de
-- cada vendedor, os clientes que ele atendeu e a comissão.
-- Só acrescenta: agência sem vendedor continua igual. Pode rodar mais de uma vez.
ALTER TYPE public.user_type ADD VALUE IF NOT EXISTS 'seller';

BEGIN;

CREATE TABLE IF NOT EXISTS public.agencia_vendedores (
  user_id           uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  operator_id       uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  comissao_pct      numeric(5,2) NOT NULL DEFAULT 0,
  desconto_max_pct  numeric(5,2),                      -- vazio = sem limite
  meta_mensal       numeric(12,2),
  pode_despesas     boolean NOT NULL DEFAULT true,
  pode_cancelar     boolean NOT NULL DEFAULT false,
  pausado_em        timestamptz,                       -- desativado: não atende nem vende
  removido_em       timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT agencia_vendedores_pct_chk CHECK (comissao_pct BETWEEN 0 AND 100
    AND (desconto_max_pct IS NULL OR desconto_max_pct BETWEEN 0 AND 100)
    AND (meta_mensal IS NULL OR meta_mensal > 0) AND user_id <> operator_id)
);
CREATE INDEX IF NOT EXISTS idx_agencia_vendedores_agencia ON public.agencia_vendedores (operator_id, created_at);

-- Quem atende cada reserva (vazio = a agência assumiu de volta) e de quem é a
-- venda para a comissão, com o percentual do dia em que a pessoa assumiu.
CREATE TABLE IF NOT EXISTS public.reserva_vendedor (
  booking_id    uuid PRIMARY KEY REFERENCES public.bookings(id) ON DELETE CASCADE,
  operator_id   uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  seller_id     uuid REFERENCES public.users(id) ON DELETE SET NULL,
  venda_de      uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  comissao_pct  numeric(5,2) NOT NULL DEFAULT 0 CHECK (comissao_pct BETWEEN 0 AND 100),
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_reserva_vendedor_pessoa ON public.reserva_vendedor (seller_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reserva_vendedor_venda ON public.reserva_vendedor (venda_de, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reserva_vendedor_agencia ON public.reserva_vendedor (operator_id, created_at DESC);

-- Quem respondeu cada cotação. Quando o cliente aceita, a reserva já nasce com ele.
CREATE TABLE IF NOT EXISTS public.cotacao_vendedor (
  tipo          text NOT NULL CHECK (tipo IN ('passeio', 'translado')),
  quote_id      uuid NOT NULL,
  operator_id   uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  seller_id     uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  comissao_pct  numeric(5,2) NOT NULL DEFAULT 0 CHECK (comissao_pct BETWEEN 0 AND 100),
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tipo, quote_id)
);
CREATE INDEX IF NOT EXISTS idx_cotacao_vendedor_pessoa ON public.cotacao_vendedor (seller_id);

CREATE OR REPLACE FUNCTION public.turiva_vendedor_da_cotacao()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  INSERT INTO public.reserva_vendedor (booking_id, operator_id, seller_id, venda_de, comissao_pct)
  SELECT b.id, c.operator_id, c.seller_id, c.seller_id, c.comissao_pct
    FROM public.cotacao_vendedor c JOIN public.bookings b ON b.id = NEW.booking_id AND b.operator_id = c.operator_id
   WHERE c.tipo = TG_ARGV[0] AND c.quote_id = NEW.id
  ON CONFLICT (booking_id) DO NOTHING;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.turiva_vendedor_da_cotacao() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS turiva_vendedor_cotacao_passeio ON public.tour_quotes;
CREATE TRIGGER turiva_vendedor_cotacao_passeio AFTER UPDATE OF booking_id ON public.tour_quotes
  FOR EACH ROW WHEN (NEW.booking_id IS NOT NULL AND NEW.booking_id IS DISTINCT FROM OLD.booking_id)
  EXECUTE FUNCTION public.turiva_vendedor_da_cotacao('passeio');
DROP TRIGGER IF EXISTS turiva_vendedor_cotacao_translado ON public.transfer_quotes;
CREATE TRIGGER turiva_vendedor_cotacao_translado AFTER UPDATE OF booking_id ON public.transfer_quotes
  FOR EACH ROW WHEN (NEW.booking_id IS NOT NULL AND NEW.booking_id IS DISTINCT FROM OLD.booking_id)
  EXECUTE FUNCTION public.turiva_vendedor_da_cotacao('translado');

-- Caixa: sem vendedor = da própria agência. Cada pessoa tem um caixa aberto por vez.
ALTER TABLE public.pdv_caixas ADD COLUMN IF NOT EXISTS seller_id uuid REFERENCES public.users(id) ON DELETE SET NULL;
ALTER TABLE public.pdv_caixas ADD COLUMN IF NOT EXISTS conferido_em timestamptz;
ALTER TABLE public.pdv_caixas ADD COLUMN IF NOT EXISTS conferido_valor numeric(10,2);
ALTER TABLE public.pdv_caixas ADD COLUMN IF NOT EXISTS conferido_nota varchar(300);
CREATE UNIQUE INDEX IF NOT EXISTS uq_pdv_caixa_aberto_pessoa ON public.pdv_caixas (operator_id, COALESCE(seller_id, operator_id)) WHERE closed_at IS NULL;
DROP INDEX IF EXISTS public.uq_pdv_caixa_aberto;

ALTER TABLE public.pdv_movimentos ADD COLUMN IF NOT EXISTS seller_id uuid REFERENCES public.users(id) ON DELETE SET NULL;
ALTER TABLE public.pdv_movimentos ADD COLUMN IF NOT EXISTS comissao_pct numeric(5,2);
CREATE INDEX IF NOT EXISTS idx_pdv_mov_vendedor ON public.pdv_movimentos (seller_id, created_at DESC) WHERE seller_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_pdv_caixas_vendedor ON public.pdv_caixas (seller_id, opened_at DESC) WHERE seller_id IS NOT NULL;

-- Clientes que cada vendedor atendeu: ele só vê estes.
CREATE TABLE IF NOT EXISTS public.pdv_cliente_vendedor (
  cliente_id  uuid NOT NULL REFERENCES public.pdv_clientes(id) ON DELETE CASCADE,
  seller_id   uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (cliente_id, seller_id)
);
CREATE INDEX IF NOT EXISTS idx_pdv_cliente_vendedor_pessoa ON public.pdv_cliente_vendedor (seller_id);

-- Comissão que a agência já pagou ao vendedor.
CREATE TABLE IF NOT EXISTS public.vendedor_comissao_pagamentos (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operator_id   uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  seller_id     uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  valor         numeric(12,2) NOT NULL CHECK (valor > 0),
  forma         text NOT NULL CHECK (forma IN ('pix', 'dinheiro', 'outro')),
  nota          varchar(300),
  created_at    timestamptz NOT NULL DEFAULT now(),
  cancelado_em  timestamptz
);
CREATE INDEX IF NOT EXISTS idx_vendedor_comissao_pag ON public.vendedor_comissao_pagamentos (seller_id, created_at DESC);

-- Acesso só pela API.
ALTER TABLE public.agencia_vendedores           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reserva_vendedor             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cotacao_vendedor             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pdv_cliente_vendedor         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendedor_comissao_pagamentos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.agencia_vendedores, public.reserva_vendedor, public.cotacao_vendedor,
  public.pdv_cliente_vendedor, public.vendedor_comissao_pagamentos FROM anon, authenticated;
GRANT ALL ON public.agencia_vendedores, public.reserva_vendedor, public.cotacao_vendedor,
  public.pdv_cliente_vendedor, public.vendedor_comissao_pagamentos TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Conferência: as três colunas devem dar true.
SELECT to_regclass('public.agencia_vendedores') IS NOT NULL AS vendedores,
       to_regclass('public.uq_pdv_caixa_aberto_pessoa') IS NOT NULL AS caixa_por_vendedor,
       EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'turiva_vendedor_cotacao_translado') AS cotacoes;
