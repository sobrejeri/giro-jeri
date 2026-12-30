-- Cooperativa: repasses da equipe.
--
--   cooperativas.parte_pct     quanto do serviço é de quem fez (vazio = 85%, o padrão)
--   cooperativas.parte_desde   dia do serviço a partir do qual a regra vale
--   cooperativa_repasses      o valor combinado de um serviço com uma pessoa e o pagamento
--
-- Só acrescenta. Pode rodar mais de uma vez.
BEGIN;

ALTER TABLE public.cooperativas ADD COLUMN IF NOT EXISTS parte_pct numeric(5,2) CHECK (parte_pct BETWEEN 0 AND 100);
ALTER TABLE public.cooperativas ADD COLUMN IF NOT EXISTS parte_desde date;

CREATE TABLE IF NOT EXISTS public.cooperativa_repasses (
  operator_id  uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  chave        varchar(90) NOT NULL,                  -- d:despacho ou v:vaga (outro veículo do mesmo pedido). O do balcão fica no Caixa
  driver_id    uuid REFERENCES public.users(id) ON DELETE SET NULL,  -- vazio = pessoa de fora da equipe
  pessoa       varchar(200),
  valor        numeric(10,2) NOT NULL,                -- negativo = a pessoa ficou com dinheiro da cooperativa
  acerto_id    uuid,                                  -- os serviços pagos de uma vez têm o mesmo acerto
  pago_em      timestamptz,
  forma        text CHECK (forma IN ('pix', 'dinheiro', 'outro')),
  nota         varchar(300),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (operator_id, chave),
  CONSTRAINT cooperativa_repasses_pago_chk CHECK ((pago_em IS NULL) = (acerto_id IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_cooperativa_repasses_acerto ON public.cooperativa_repasses (operator_id, acerto_id) WHERE acerto_id IS NOT NULL;

ALTER TABLE public.cooperativa_repasses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cooperativa_repasses FROM anon, authenticated;
GRANT ALL ON public.cooperativa_repasses TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;

SELECT to_regclass('public.cooperativa_repasses') IS NOT NULL AS repasses,
       EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'cooperativas' AND column_name = 'parte_pct') AS regra;
