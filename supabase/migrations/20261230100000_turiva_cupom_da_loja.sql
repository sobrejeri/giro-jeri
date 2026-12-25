-- Cupom da agência que vale só na loja dela, em tudo que ela vende lá (inclusive
-- os serviços da Turiva). Os cupons que já existem continuam como estão: valem só
-- no que a agência criou, na loja dela e no site oficial.
-- Pode rodar mais de uma vez.
BEGIN;

ALTER TABLE public.coupons ADD COLUMN IF NOT EXISTS so_na_loja BOOLEAN NOT NULL DEFAULT FALSE;

-- "Só na loja" sem agência não serviria em lugar nenhum.
ALTER TABLE public.coupons DROP CONSTRAINT IF EXISTS coupons_so_na_loja_tem_dona;
ALTER TABLE public.coupons ADD CONSTRAINT coupons_so_na_loja_tem_dona CHECK (NOT so_na_loja OR owner_operator_id IS NOT NULL);

COMMENT ON COLUMN public.coupons.so_na_loja IS 'Vale só em compras feitas na loja da agência dona, para qualquer serviço vendido lá.';

NOTIFY pgrst, 'reload schema';
COMMIT;
