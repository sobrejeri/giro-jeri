-- =============================================================================
-- 20261223150000_turiva_mensalidade_agencia.sql — Mensalidade das agências
-- =============================================================================
-- Controle da mensalidade do painel da agência. O dinheiro é recebido por fora
-- (Pix da Turiva); o admin confere e registra aqui.
--   • agencia_mensalidades: situação de cada agência. SEM linha = sem cobrança:
--     nada muda para quem já usa o painel até o admin iniciar a mensalidade.
--   • agencia_mensalidade_pagamentos: histórico, uma linha por pagamento.
-- Bloqueio: a partir do dia SEGUINTE ao vencimento (horário de Fortaleza).
-- Tudo acessado só pela API (RLS ligada, sem políticas). Aditivo e idempotente.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.agencia_mensalidades (
  operator_id   uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  plano         text NOT NULL CHECK (plano IN ('teste', 'mensal', 'cortesia')),
  valor         numeric(10,2) CHECK (valor IS NULL OR valor > 0),
  vence_em      date,
  avisou_pagamento_em timestamptz,   -- a agência disse que pagou
  ultimo_aviso  text,                -- não repetir o mesmo lembrete
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT agencia_mensalidades_prazo_chk CHECK ((plano = 'cortesia') = (vence_em IS NULL))
);

CREATE TABLE IF NOT EXISTS public.agencia_mensalidade_pagamentos (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operator_id    uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  valor          numeric(10,2) NOT NULL CHECK (valor > 0),
  dias           integer NOT NULL CHECK (dias BETWEEN 1 AND 366),
  forma          text NOT NULL CHECK (forma IN ('pix', 'cartao', 'dinheiro', 'outro')),
  observacao     text,
  vence_em       date NOT NULL,      -- novo vencimento depois deste pagamento
  vencia_em      date,               -- como estava antes, para poder desfazer
  plano_antes    text NOT NULL,
  cancelado_em   timestamptz,        -- registrado por engano e desfeito
  cancelado_por  uuid REFERENCES public.users(id) ON DELETE SET NULL,
  registrado_por uuid REFERENCES public.users(id) ON DELETE SET NULL,
  chave          uuid NOT NULL UNIQUE, -- clique repetido não registra duas vezes
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_mensalidade_pagamentos
  ON public.agencia_mensalidade_pagamentos (operator_id, created_at DESC);

ALTER TABLE public.agencia_mensalidades ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agencia_mensalidade_pagamentos ENABLE ROW LEVEL SECURITY;

-- Registra o pagamento e empurra o vencimento de uma vez só. Pagou antes: os
-- dias somam ao que resta. Pagou depois: contam a partir de hoje.
CREATE OR REPLACE FUNCTION public.registrar_mensalidade(
  p_operator uuid, p_valor numeric, p_dias integer, p_forma text,
  p_observacao text, p_admin uuid, p_chave uuid
) RETURNS date LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_hoje  date := (now() AT TIME ZONE 'America/Fortaleza')::date;
  v_atual public.agencia_mensalidades%ROWTYPE;
  v_novo  date;
BEGIN
  SELECT * INTO v_atual FROM agencia_mensalidades WHERE operator_id = p_operator FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'mensalidade_nao_iniciada'; END IF;
  SELECT vence_em INTO v_novo FROM agencia_mensalidade_pagamentos
    WHERE chave = p_chave AND operator_id = p_operator;
  IF FOUND THEN RETURN v_novo; END IF;
  v_novo := GREATEST(COALESCE(v_atual.vence_em, v_hoje), v_hoje) + p_dias;
  INSERT INTO agencia_mensalidade_pagamentos (operator_id, valor, dias, forma, observacao, vence_em, vencia_em, plano_antes, registrado_por, chave)
    VALUES (p_operator, p_valor, p_dias, p_forma, p_observacao, v_novo, v_atual.vence_em, v_atual.plano, p_admin, p_chave);
  UPDATE agencia_mensalidades SET plano = 'mensal', vence_em = v_novo,
    avisou_pagamento_em = NULL, ultimo_aviso = NULL, updated_at = now()
    WHERE operator_id = p_operator;
  RETURN v_novo;
END $$;
REVOKE ALL ON FUNCTION public.registrar_mensalidade(uuid, numeric, integer, text, text, uuid, uuid) FROM PUBLIC;

-- Desfaz o ÚLTIMO pagamento (registrado por engano). O vencimento volta ao que
-- era; se o prazo mudou depois, saem só os dias daquele pagamento.
CREATE OR REPLACE FUNCTION public.desfazer_mensalidade(p_operator uuid, p_pagamento uuid, p_admin uuid)
RETURNS void LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_atual public.agencia_mensalidades%ROWTYPE;
  v_pg    public.agencia_mensalidade_pagamentos%ROWTYPE;
BEGIN
  SELECT * INTO v_atual FROM agencia_mensalidades WHERE operator_id = p_operator FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'mensalidade_nao_iniciada'; END IF;
  SELECT * INTO v_pg FROM agencia_mensalidade_pagamentos
    WHERE operator_id = p_operator AND cancelado_em IS NULL ORDER BY created_at DESC, id DESC LIMIT 1;
  IF NOT FOUND OR v_pg.id <> p_pagamento THEN RAISE EXCEPTION 'mensalidade_so_ultimo'; END IF;
  UPDATE agencia_mensalidade_pagamentos SET cancelado_em = now(), cancelado_por = p_admin WHERE id = v_pg.id;
  IF v_atual.vence_em = v_pg.vence_em THEN
    UPDATE agencia_mensalidades SET vence_em = v_pg.vencia_em, plano = v_pg.plano_antes, ultimo_aviso = NULL, updated_at = now() WHERE operator_id = p_operator;
  ELSIF v_atual.vence_em IS NOT NULL THEN
    UPDATE agencia_mensalidades SET vence_em = v_atual.vence_em - v_pg.dias, ultimo_aviso = NULL, updated_at = now() WHERE operator_id = p_operator;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.desfazer_mensalidade(uuid, uuid, uuid) FROM PUBLIC;
DO $$ BEGIN
  REVOKE ALL ON FUNCTION public.desfazer_mensalidade(uuid, uuid, uuid) FROM anon, authenticated;
  GRANT EXECUTE ON FUNCTION public.desfazer_mensalidade(uuid, uuid, uuid) TO service_role;
  REVOKE ALL ON FUNCTION public.registrar_mensalidade(uuid, numeric, integer, text, text, uuid, uuid) FROM anon, authenticated;
  GRANT EXECUTE ON FUNCTION public.registrar_mensalidade(uuid, numeric, integer, text, text, uuid, uuid) TO service_role;
EXCEPTION WHEN undefined_object THEN NULL; END $$;

NOTIFY pgrst, 'reload schema';

-- VERIFICAÇÃO
-- SELECT to_regclass('public.agencia_mensalidades'), to_regclass('public.agencia_mensalidade_pagamentos');
