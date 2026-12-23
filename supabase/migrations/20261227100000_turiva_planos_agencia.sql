-- =============================================================================
-- 20261227100000_turiva_planos_agencia.sql — Planos Essencial e Completo
-- =============================================================================
-- Rodar DEPOIS de 20261224100000_turiva_loja_etapa2.sql.
--   • agencia_mensalidades.pacote: 'essencial' | 'completo'. VAZIO = agência sem
--     plano escolhido: tudo continua como está hoje.
--       essencial → só valores fixos (sem cotação personalizada); a comissão da
--                   Turiva é a de sempre.
--       completo  → tem cotação, e a venda feita na loja da própria agência não
--                   paga comissão da Turiva.
--   • loja_pedidos.sem_comissao: gravado pelo BANCO no instante do pedido. Vale o
--     plano daquele dia: trocar de plano depois não muda venda já feita.
--   • registrar_mensalidade: aceita o plano pago. Ao trocar de plano, os dias que
--     restam viram dias do plano novo na proporção do valor, sem perder dinheiro.
-- Aditivo e idempotente: pode rodar mais de uma vez. O servidor antigo continua
-- funcionando depois dele.
-- =============================================================================

ALTER TABLE public.agencia_mensalidades
  ADD COLUMN IF NOT EXISTS pacote text,
  ADD COLUMN IF NOT EXISTS pacote_pedido text;        -- plano que a agência disse que pagou
ALTER TABLE public.agencia_mensalidade_pagamentos
  ADD COLUMN IF NOT EXISTS pacote text,               -- plano pago
  ADD COLUMN IF NOT EXISTS pacote_antes text,         -- como estava, para desfazer
  ADD COLUMN IF NOT EXISTS valor_antes numeric(10,2),
  ADD COLUMN IF NOT EXISTS trocou_plano boolean NOT NULL DEFAULT false;
ALTER TABLE public.agencia_mensalidade_cobrancas
  ADD COLUMN IF NOT EXISTS pacote text;
ALTER TABLE public.loja_pedidos
  ADD COLUMN IF NOT EXISTS sem_comissao boolean NOT NULL DEFAULT false;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agencia_mensalidades_pacote_chk') THEN
    ALTER TABLE public.agencia_mensalidades ADD CONSTRAINT agencia_mensalidades_pacote_chk
      CHECK ((pacote IS NULL OR pacote IN ('essencial', 'completo')) AND (pacote_pedido IS NULL OR pacote_pedido IN ('essencial', 'completo')));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agencia_mensalidade_pagamentos_pacote_chk') THEN
    ALTER TABLE public.agencia_mensalidade_pagamentos ADD CONSTRAINT agencia_mensalidade_pagamentos_pacote_chk
      CHECK (pacote IS NULL OR pacote IN ('essencial', 'completo'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agencia_mensalidade_cobrancas_pacote_chk') THEN
    ALTER TABLE public.agencia_mensalidade_cobrancas ADD CONSTRAINT agencia_mensalidade_cobrancas_pacote_chk
      CHECK (pacote IS NULL OR pacote IN ('essencial', 'completo'));
  END IF;
END $$;

-- 1 ─ Comissão zero: quem decide é o banco, no momento em que o pedido nasce.
CREATE OR REPLACE FUNCTION public.turiva_loja_pedido_comissao()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.sem_comissao := EXISTS (
    SELECT 1 FROM agencia_mensalidades m
     WHERE m.operator_id = NEW.operator_id AND m.pacote = 'completo'
       AND (m.vence_em IS NULL OR m.vence_em >= (now() AT TIME ZONE 'America/Fortaleza')::date));
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS turiva_loja_pedido_comissao ON public.loja_pedidos;
CREATE TRIGGER turiva_loja_pedido_comissao BEFORE INSERT ON public.loja_pedidos
  FOR EACH ROW EXECUTE FUNCTION public.turiva_loja_pedido_comissao();

-- 2 ─ Dias que restam, ao trocar de plano: valem o mesmo dinheiro no plano novo.
-- Sem saber quanto a agência pagava por dia (ou no período de teste), 1 por 1.
CREATE OR REPLACE FUNCTION public.turiva_converter_dias(p_resta integer, p_dia_antes numeric, p_dia_novo numeric)
RETURNS integer LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN p_resta <= 0 THEN 0
    WHEN coalesce(p_dia_antes, 0) <= 0 OR coalesce(p_dia_novo, 0) <= 0 THEN p_resta
    ELSE ceil(round(p_resta * p_dia_antes / p_dia_novo, 4))::integer END;
$$;

-- 3 ─ Pagamento com plano. A versão de 7 campos sai para o Supabase não ficar em
-- dúvida entre as duas; quem chama sem o plano continua funcionando igual.
DROP FUNCTION IF EXISTS public.registrar_mensalidade(uuid, numeric, integer, text, text, uuid, uuid);
CREATE OR REPLACE FUNCTION public.registrar_mensalidade(
  p_operator uuid, p_valor numeric, p_dias integer, p_forma text,
  p_observacao text, p_admin uuid, p_chave uuid, p_pacote text DEFAULT NULL
) RETURNS date LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_hoje  date := (now() AT TIME ZONE 'America/Fortaleza')::date;
  v_atual public.agencia_mensalidades%ROWTYPE;
  v_novo  date;
  v_resta integer;
  v_troca boolean;
  v_dia   numeric;
BEGIN
  SELECT * INTO v_atual FROM agencia_mensalidades WHERE operator_id = p_operator FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'mensalidade_nao_iniciada'; END IF;
  SELECT vence_em INTO v_novo FROM agencia_mensalidade_pagamentos
    WHERE chave = p_chave AND operator_id = p_operator;
  IF FOUND THEN RETURN v_novo; END IF;

  v_resta := GREATEST(COALESCE(v_atual.vence_em, v_hoje) - v_hoje, 0);
  v_troca := p_pacote IS NOT NULL AND p_pacote IS DISTINCT FROM v_atual.pacote;
  IF v_troca AND v_atual.plano = 'mensal' AND v_resta > 0 THEN
    SELECT valor / dias INTO v_dia FROM agencia_mensalidade_pagamentos
      WHERE operator_id = p_operator AND cancelado_em IS NULL ORDER BY created_at DESC, id DESC LIMIT 1;
    v_resta := turiva_converter_dias(v_resta, COALESCE(v_dia, v_atual.valor / 30), p_valor / p_dias);
  END IF;
  v_novo := v_hoje + v_resta + p_dias;

  INSERT INTO agencia_mensalidade_pagamentos (operator_id, valor, dias, forma, observacao, vence_em, vencia_em, plano_antes, registrado_por, chave, pacote, pacote_antes, valor_antes, trocou_plano)
    VALUES (p_operator, p_valor, p_dias, p_forma, p_observacao, v_novo, v_atual.vence_em, v_atual.plano, p_admin, p_chave,
            COALESCE(p_pacote, v_atual.pacote), v_atual.pacote, v_atual.valor, v_troca);
  UPDATE agencia_mensalidades SET plano = 'mensal', vence_em = v_novo,
    pacote = COALESCE(p_pacote, pacote), pacote_pedido = NULL,
    valor = CASE WHEN v_troca THEN NULL ELSE valor END,   -- valor combinado era do plano antigo
    avisou_pagamento_em = NULL, ultimo_aviso = NULL, updated_at = now()
    WHERE operator_id = p_operator;
  RETURN v_novo;
END $$;

-- 4 ─ Desfazer o último pagamento devolve também o plano e o valor de antes.
CREATE OR REPLACE FUNCTION public.desfazer_mensalidade(p_operator uuid, p_pagamento uuid, p_admin uuid)
RETURNS void LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_atual public.agencia_mensalidades%ROWTYPE;
  v_pg    public.agencia_mensalidade_pagamentos%ROWTYPE;
  v_dia   date;
  v_volta boolean;
BEGIN
  SELECT * INTO v_atual FROM agencia_mensalidades WHERE operator_id = p_operator FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'mensalidade_nao_iniciada'; END IF;
  SELECT * INTO v_pg FROM agencia_mensalidade_pagamentos
    WHERE operator_id = p_operator AND cancelado_em IS NULL ORDER BY created_at DESC, id DESC LIMIT 1;
  IF NOT FOUND OR v_pg.id <> p_pagamento THEN RAISE EXCEPTION 'mensalidade_so_ultimo'; END IF;
  UPDATE agencia_mensalidade_pagamentos SET cancelado_em = now(), cancelado_por = p_admin WHERE id = v_pg.id;
  -- Só volta o plano se este pagamento o trocou e ninguém mexeu nele depois.
  v_volta := v_pg.trocou_plano AND v_atual.pacote IS NOT DISTINCT FROM v_pg.pacote;
  IF v_atual.vence_em = v_pg.vence_em THEN
    UPDATE agencia_mensalidades SET vence_em = v_pg.vencia_em, plano = v_pg.plano_antes, ultimo_aviso = NULL, updated_at = now() WHERE operator_id = p_operator;
  ELSIF v_atual.vence_em IS NOT NULL THEN
    -- O prazo mudou depois: saem só os dias que este pagamento trouxe.
    v_dia := (v_pg.created_at AT TIME ZONE 'America/Fortaleza')::date;
    UPDATE agencia_mensalidades SET vence_em = v_atual.vence_em - (v_pg.vence_em - GREATEST(COALESCE(v_pg.vencia_em, v_dia), v_dia)),
      ultimo_aviso = NULL, updated_at = now() WHERE operator_id = p_operator;
  END IF;
  IF v_volta THEN
    UPDATE agencia_mensalidades SET pacote = v_pg.pacote_antes, valor = v_pg.valor_antes WHERE operator_id = p_operator;
  END IF;
END $$;

REVOKE ALL ON FUNCTION public.turiva_loja_pedido_comissao() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.turiva_converter_dias(integer, numeric, numeric) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.registrar_mensalidade(uuid, numeric, integer, text, text, uuid, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.desfazer_mensalidade(uuid, uuid, uuid) FROM PUBLIC;
DO $$ BEGIN
  REVOKE ALL ON FUNCTION public.turiva_loja_pedido_comissao() FROM anon, authenticated;
  REVOKE ALL ON FUNCTION public.turiva_converter_dias(integer, numeric, numeric) FROM anon, authenticated;
  REVOKE ALL ON FUNCTION public.registrar_mensalidade(uuid, numeric, integer, text, text, uuid, uuid, text) FROM anon, authenticated;
  REVOKE ALL ON FUNCTION public.desfazer_mensalidade(uuid, uuid, uuid) FROM anon, authenticated;
  GRANT EXECUTE ON FUNCTION public.turiva_loja_pedido_comissao() TO service_role;
  GRANT EXECUTE ON FUNCTION public.turiva_converter_dias(integer, numeric, numeric) TO service_role;
  GRANT EXECUTE ON FUNCTION public.registrar_mensalidade(uuid, numeric, integer, text, text, uuid, uuid, text) TO service_role;
  GRANT EXECUTE ON FUNCTION public.desfazer_mensalidade(uuid, uuid, uuid) TO service_role;
EXCEPTION WHEN undefined_object THEN NULL; END $$;

NOTIFY pgrst, 'reload schema';
