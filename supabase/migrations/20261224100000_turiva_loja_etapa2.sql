-- =============================================================================
-- 20261224100000_turiva_loja_etapa2.sql — Loja da agência, segunda etapa
-- =============================================================================
-- Rodar DEPOIS de 20261223150000_turiva_mensalidade_agencia.sql.
--   • loja_pedidos: cotação pedida DENTRO da loja de uma agência. Só ela (e o
--     admin) vê e responde. Sem linha = pedido comum, segue como sempre.
--   • loja_movimento_dia: visitas e toques no WhatsApp por dia, sem nenhum
--     dado de quem visitou.
--   • agencia_mensalidade_cobrancas: Pix gerado para a mensalidade. Aprovado
--     no Mercado Pago, vira pagamento por registrar_mensalidade (chave = id da
--     cobrança, então o mesmo Pix nunca conta duas vezes).
-- Tudo acessado só pela API (RLS ligada, sem políticas). Aditivo e idempotente.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.loja_pedidos (
  tipo         text NOT NULL CHECK (tipo IN ('passeio', 'translado')),
  cotacao_id   uuid NOT NULL,
  operator_id  uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tipo, cotacao_id)
);
CREATE INDEX IF NOT EXISTS idx_loja_pedidos_agencia ON public.loja_pedidos (operator_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.loja_movimento_dia (
  operator_id  uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  dia          date NOT NULL,
  visitas      integer NOT NULL DEFAULT 0,
  contatos     integer NOT NULL DEFAULT 0,
  PRIMARY KEY (operator_id, dia)
);

CREATE TABLE IF NOT EXISTS public.agencia_mensalidade_cobrancas (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operator_id  uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  valor        numeric(10,2) NOT NULL CHECK (valor > 0),
  dias         integer NOT NULL CHECK (dias BETWEEN 1 AND 366),
  mp_id        text UNIQUE,
  pix_code     text,
  qr_base64    text,
  expira_em    timestamptz,
  status       text NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'pago', 'expirado', 'revisar')),
  pago_em      timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_mensalidade_cobrancas ON public.agencia_mensalidade_cobrancas (operator_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mensalidade_cobrancas_pendentes ON public.agencia_mensalidade_cobrancas (created_at) WHERE status = 'pendente';

ALTER TABLE public.loja_pedidos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loja_movimento_dia ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agencia_mensalidade_cobrancas ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.contar_movimento_loja(p_operator uuid, p_contato boolean)
RETURNS void LANGUAGE sql SET search_path = public AS $$
  INSERT INTO loja_movimento_dia (operator_id, dia, visitas, contatos)
  VALUES (p_operator, (now() AT TIME ZONE 'America/Fortaleza')::date, CASE WHEN p_contato THEN 0 ELSE 1 END, CASE WHEN p_contato THEN 1 ELSE 0 END)
  ON CONFLICT (operator_id, dia) DO UPDATE
    SET visitas = loja_movimento_dia.visitas + EXCLUDED.visitas, contatos = loja_movimento_dia.contatos + EXCLUDED.contatos;
$$;

REVOKE ALL ON FUNCTION public.contar_movimento_loja(uuid, boolean) FROM PUBLIC;
DO $$ BEGIN
  REVOKE ALL ON FUNCTION public.contar_movimento_loja(uuid, boolean) FROM anon, authenticated;
  GRANT EXECUTE ON FUNCTION public.contar_movimento_loja(uuid, boolean) TO service_role;
  REVOKE ALL ON public.loja_pedidos, public.loja_movimento_dia, public.agencia_mensalidade_cobrancas FROM anon, authenticated;
  GRANT ALL ON public.loja_pedidos, public.loja_movimento_dia, public.agencia_mensalidade_cobrancas TO service_role;
EXCEPTION WHEN undefined_object THEN NULL; END $$;

NOTIFY pgrst, 'reload schema';

-- VERIFICAÇÃO
-- SELECT to_regclass('public.loja_pedidos'), to_regclass('public.loja_movimento_dia'), to_regclass('public.agencia_mensalidade_cobrancas');
