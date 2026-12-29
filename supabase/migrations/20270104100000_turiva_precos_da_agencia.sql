-- Valores da própria agência, por serviço e por veículo ou serviço opcional.
-- Valem só nas vendas dela: na loja da agência e no balcão. No site oficial
-- continuam os preços da Turiva. Onde não há linha aqui, vale o preço da Turiva.
--   vehicle_id vazio = valor por pessoa do passeio compartilhado;
--   ativo = false    = ela não oferece este veículo neste serviço.
-- O que a própria agência criou segue em vehicle_pricing_rules, como já era.
-- Só acrescenta: agência sem linha continua igual. Pode rodar mais de uma vez.
BEGIN;

CREATE TABLE IF NOT EXISTS public.agencia_precos (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operator_id   uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  service_type  text NOT NULL CHECK (service_type IN ('tour', 'transfer')),
  service_id    uuid NOT NULL,
  vehicle_id    uuid REFERENCES public.vehicles(id) ON DELETE CASCADE,
  preco         numeric(10,2) CHECK (preco > 0),
  ativo         boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  -- Ligado precisa de valor; por pessoa só existe em passeio e não se desliga.
  CONSTRAINT agencia_precos_valor_chk  CHECK (preco IS NOT NULL OR NOT ativo),
  CONSTRAINT agencia_precos_pessoa_chk CHECK (vehicle_id IS NOT NULL OR (service_type = 'tour' AND ativo))
);
CREATE UNIQUE INDEX IF NOT EXISTS agencia_precos_veiculo_uq ON public.agencia_precos (operator_id, service_type, service_id, vehicle_id) WHERE vehicle_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS agencia_precos_pessoa_uq  ON public.agencia_precos (operator_id, service_type, service_id) WHERE vehicle_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_agencia_precos_vehicle ON public.agencia_precos (vehicle_id);

-- Só a API lê e grava.
ALTER TABLE public.agencia_precos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.agencia_precos FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.agencia_precos TO service_role;

COMMENT ON TABLE public.agencia_precos IS 'Valor da agência para um serviço da Turiva, por veículo ou opcional. Vale na loja dela e no balcão.';

NOTIFY pgrst, 'reload schema';
COMMIT;
