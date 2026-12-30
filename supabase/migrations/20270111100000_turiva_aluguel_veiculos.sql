-- Aluguel de veículos. A Turiva cadastra os modelos, com foto e valor por hora e por dia,
-- iguais para todos. A agência marca quais ela tem, quantos e onde entrega. O cliente escolhe
-- o período e vê um cartão por modelo, enquanto houver um livre na cidade. O pedido vai para
-- as agências com esse modelo livre e a primeira que aceitar atende. Aí o cliente paga o
-- sinal na plataforma. Quem aluga dirige: documentos e saldo ficam para a entrega. O
-- pagamento tem 2 partes (Turiva e agência) e usa a reserva e o repasse de sempre.
-- Pode ser rodado mais de uma vez. Só acrescenta: nada do que existe é apagado.
ALTER TYPE public.service_type ADD VALUE IF NOT EXISTS 'rental';

BEGIN;

-- 1 ─ O catálogo da Turiva. `regioes` vazio = todas as cidades: valor diferente em outra
-- cidade é outro modelo.
CREATE TABLE IF NOT EXISTS public.aluguel_modelos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome text NOT NULL CHECK (char_length(btrim(nome)) BETWEEN 2 AND 80),
  tipo text NOT NULL DEFAULT 'carro' CHECK (tipo IN ('carro', 'buggy', 'quadriciclo', 'utv', 'moto', 'bicicleta', 'outro')),
  descricao text,
  fotos jsonb NOT NULL DEFAULT '[]'::jsonb,
  lugares integer NOT NULL DEFAULT 2 CHECK (lugares BETWEEN 1 AND 60),
  cambio text CHECK (cambio IS NULL OR cambio IN ('manual', 'automatico')),
  cnh text NOT NULL DEFAULT 'B' CHECK (cnh IN ('nenhuma', 'A', 'B', 'C', 'D')),
  idade_min integer NOT NULL DEFAULT 18 CHECK (idade_min BETWEEN 16 AND 80),
  preco_hora numeric(10,2) CHECK (preco_hora IS NULL OR preco_hora > 0),
  min_horas integer NOT NULL DEFAULT 1 CHECK (min_horas BETWEEN 1 AND 24),
  preco_dia numeric(10,2) CHECK (preco_dia IS NULL OR preco_dia > 0),
  faixas jsonb NOT NULL DEFAULT '[]'::jsonb,
  especiais jsonb NOT NULL DEFAULT '[]'::jsonb,
  caucao numeric(10,2) NOT NULL DEFAULT 0 CHECK (caucao >= 0),
  km_dia integer CHECK (km_dia IS NULL OR km_dia > 0),
  regras text,
  regioes uuid[] NOT NULL DEFAULT '{}',
  is_active boolean NOT NULL DEFAULT true,
  arquivado_em timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT aluguel_modelos_preco CHECK (preco_hora IS NOT NULL OR preco_dia IS NOT NULL)
);
COMMENT ON COLUMN public.aluguel_modelos.caucao IS 'Garantia combinada na entrega, fora da plataforma. O valor pago no site é sinal, e desconta do total.';

-- 2 ─ Onde e quando cada agência entrega. Uma cidade e um lugar por agência.
CREATE TABLE IF NOT EXISTS public.aluguel_agencias (
  operator_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  region_id uuid REFERENCES public.regions(id) ON DELETE RESTRICT,
  local_texto text,
  lat numeric(10,7),
  lng numeric(10,7),
  abre time NOT NULL DEFAULT '08:00',
  fecha time NOT NULL DEFAULT '18:00',
  antecedencia_min integer NOT NULL DEFAULT 60 CHECK (antecedencia_min BETWEEN 60 AND 10080),
  intervalo_min integer NOT NULL DEFAULT 30 CHECK (intervalo_min BETWEEN 0 AND 1440),
  atualizado_em timestamptz NOT NULL DEFAULT now()
);
COMMENT ON COLUMN public.aluguel_agencias.intervalo_min IS 'Folga entre a devolução de um cliente e a entrega para o próximo.';

-- 3 ─ Os modelos que cada agência tem, e quantos.
CREATE TABLE IF NOT EXISTS public.aluguel_frota (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  modelo_id uuid NOT NULL REFERENCES public.aluguel_modelos(id) ON DELETE RESTRICT,
  operator_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  quantidade integer NOT NULL DEFAULT 1 CHECK (quantidade BETWEEN 1 AND 500),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT aluguel_frota_unica UNIQUE (operator_id, modelo_id)
);
CREATE INDEX IF NOT EXISTS aluguel_frota_modelo ON public.aluguel_frota (modelo_id) WHERE is_active;

-- 4 ─ O pedido, o aceite, a entrega e a devolução de cada reserva.
CREATE TABLE IF NOT EXISTS public.aluguel_reservas (
  booking_id uuid PRIMARY KEY REFERENCES public.bookings(id) ON DELETE CASCADE,
  modelo_id uuid NOT NULL REFERENCES public.aluguel_modelos(id) ON DELETE RESTRICT,
  region_id uuid NOT NULL REFERENCES public.regions(id) ON DELETE RESTRICT,
  loja_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  aceite_ate timestamptz NOT NULL,
  aceito_em timestamptz,
  aceito_por uuid REFERENCES public.users(id) ON DELETE SET NULL,
  operator_id uuid REFERENCES public.users(id) ON DELETE CASCADE,
  frota_id uuid REFERENCES public.aluguel_frota(id) ON DELETE SET NULL,
  unidade text NOT NULL CHECK (unidade IN ('hora', 'dia')),
  quantidade integer NOT NULL CHECK (quantidade BETWEEN 1 AND 365),
  inicio timestamptz NOT NULL,
  fim timestamptz NOT NULL,
  conta jsonb NOT NULL DEFAULT '[]'::jsonb,
  condicoes jsonb NOT NULL DEFAULT '{}'::jsonb,
  termo text NOT NULL DEFAULT '',
  termo_aceito_em timestamptz,
  codigo text NOT NULL,
  tentativas integer NOT NULL DEFAULT 0,
  tentativa_em timestamptz,
  condutor jsonb,
  entrega jsonb,
  entregue_em timestamptz,
  entregue_por uuid REFERENCES public.users(id) ON DELETE SET NULL,
  devolucao jsonb,
  devolvido_em timestamptz,
  devolvido_por uuid REFERENCES public.users(id) ON DELETE SET NULL,
  criado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT aluguel_reservas_periodo CHECK (fim > inicio)
);
COMMENT ON COLUMN public.aluguel_reservas.termo IS 'O texto como estava no dia do pedido: mudar o termo não muda o que o cliente aceitou.';
COMMENT ON COLUMN public.aluguel_reservas.loja_id IS 'Pedido feito na loja de uma agência: só ela pode aceitar.';
CREATE INDEX IF NOT EXISTS aluguel_reservas_frota ON public.aluguel_reservas (frota_id, inicio);
CREATE INDEX IF NOT EXISTS aluguel_reservas_agencia ON public.aluguel_reservas (operator_id, inicio);
CREATE INDEX IF NOT EXISTS aluguel_reservas_esperando ON public.aluguel_reservas (modelo_id, aceite_ate) WHERE aceito_em IS NULL;

-- 5 ─ Dias em que a agência segura o veículo: manutenção ou aluguel feito no balcão.
CREATE TABLE IF NOT EXISTS public.aluguel_bloqueios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  frota_id uuid NOT NULL REFERENCES public.aluguel_frota(id) ON DELETE CASCADE,
  inicio timestamptz NOT NULL,
  fim timestamptz NOT NULL,
  unidades integer NOT NULL DEFAULT 1 CHECK (unidades BETWEEN 1 AND 500),
  motivo text,
  criado_por uuid REFERENCES public.users(id) ON DELETE SET NULL,
  criado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT aluguel_bloqueios_periodo CHECK (fim > inicio)
);
CREATE INDEX IF NOT EXISTS aluguel_bloqueios_frota ON public.aluguel_bloqueios (frota_id, inicio);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['aluguel_modelos', 'aluguel_agencias', 'aluguel_frota', 'aluguel_reservas', 'aluguel_bloqueios'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN EXECUTE format('REVOKE ALL ON public.%I FROM anon', t); END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN EXECUTE format('REVOKE ALL ON public.%I FROM authenticated', t); END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN EXECUTE format('GRANT ALL ON public.%I TO service_role', t); END IF;
  END LOOP;
END $$;

-- 6 ─ Quem ocupa cada veículo. Reserva aceita e sem pagar segura a vaga até o prazo dela,
-- com 5 min de folga; com Pix gerado, até o servidor confirmar com o banco que ninguém
-- pagou. Veículo que não voltou continua ocupado.
CREATE OR REPLACE FUNCTION public.turiva_aluguel_usos(p_frotas uuid[])
RETURNS TABLE (frota_id uuid, inicio timestamptz, fim timestamptz, unidades integer)
LANGUAGE sql STABLE SET search_path TO '' AS $f$
  SELECT r.frota_id, r.inicio,
    CASE WHEN r.devolvido_em IS NOT NULL THEN least(r.fim, greatest(r.devolvido_em, r.inicio + interval '1 minute'))
         WHEN r.entregue_em IS NOT NULL THEN greatest(r.fim, now() + interval '1 hour') ELSE r.fim END, 1
  FROM public.aluguel_reservas r JOIN public.bookings b ON b.id = r.booking_id
  WHERE r.frota_id = ANY (p_frotas) AND b.status_operational::text <> 'cancelled'
    AND (b.status_commercial::text = 'paid'
      OR (b.status_commercial::text = 'awaiting_payment' AND (b.payment_deadline_at > now() - interval '5 minutes'
        OR (b.payment_deadline_at > now() - interval '3 hours' AND EXISTS (SELECT 1 FROM public.turiva_pix_sinal z WHERE z.booking_id = b.id AND z.mp IS NOT NULL)))))
    AND (r.fim > now() - interval '1 day' OR (r.entregue_em IS NOT NULL AND r.devolvido_em IS NULL))
  UNION ALL
  SELECT x.frota_id, x.inicio, x.fim, x.unidades FROM public.aluguel_bloqueios x
  WHERE x.frota_id = ANY (p_frotas) AND x.fim > now() - interval '1 day';
$f$;

-- Pedidos ainda sem resposta. Cada um guarda uma vaga na cidade: quem pediu antes tem a vez.
CREATE OR REPLACE FUNCTION public.turiva_aluguel_pedidos(p_modelos uuid[])
RETURNS TABLE (booking_id uuid, modelo_id uuid, region_id uuid, loja_id uuid, inicio timestamptz, fim timestamptz, aceite_ate timestamptz)
LANGUAGE sql STABLE SET search_path TO '' AS $f$
  SELECT r.booking_id, r.modelo_id, r.region_id, r.loja_id, r.inicio, r.fim, r.aceite_ate
  FROM public.aluguel_reservas r JOIN public.bookings b ON b.id = r.booking_id
  WHERE r.modelo_id = ANY (p_modelos) AND r.aceito_em IS NULL AND r.aceite_ate > now() AND b.status_commercial::text = 'awaiting_acceptance';
$f$;

-- O maior número de unidades na rua ao mesmo tempo dentro do período.
CREATE OR REPLACE FUNCTION public.turiva_aluguel_pico(p_de timestamptz[], p_ate timestamptz[], p_n integer[], p_inicio timestamptz, p_fim timestamptz)
RETURNS integer LANGUAGE sql STABLE SET search_path TO '' AS $f$
  WITH usos AS (SELECT u.i, u.f, u.n FROM unnest(p_de, p_ate, p_n) AS u(i, f, n) WHERE u.i < p_fim AND u.f > p_inicio),
    pontos AS (SELECT p_inicio AS p UNION SELECT i FROM usos WHERE i > p_inicio)
  SELECT coalesce(max(s.n), 0)::integer FROM (SELECT sum(u.n) AS n FROM pontos JOIN usos u ON u.i <= pontos.p AND u.f > pontos.p GROUP BY pontos.p) s;
$f$;

CREATE OR REPLACE FUNCTION public.turiva_aluguel_ocupados(p_frota uuid, p_inicio timestamptz, p_fim timestamptz)
RETURNS integer LANGUAGE sql STABLE SET search_path TO '' AS $f$
  SELECT public.turiva_aluguel_pico(array_agg(u.inicio), array_agg(u.fim + g.t), array_agg(u.unidades), p_inicio, p_fim + max(g.t))
  FROM public.turiva_aluguel_usos(ARRAY[p_frota]) u CROSS JOIN (
    SELECT make_interval(mins => coalesce((SELECT a.intervalo_min FROM public.aluguel_frota f
      JOIN public.aluguel_agencias a ON a.operator_id = f.operator_id WHERE f.id = p_frota), 30)) AS t) g;
$f$;

CREATE OR REPLACE FUNCTION public.turiva_aluguel_esperando(p_modelo uuid, p_regiao uuid, p_loja uuid, p_inicio timestamptz, p_fim timestamptz, p_menos uuid)
RETURNS integer LANGUAGE sql STABLE SET search_path TO '' AS $f$
  SELECT public.turiva_aluguel_pico(array_agg(r.inicio), array_agg(r.fim), array_agg(1), p_inicio, p_fim)
  FROM public.turiva_aluguel_pedidos(ARRAY[p_modelo]) r
  WHERE r.region_id = p_regiao AND (p_loja IS NULL OR r.loja_id = p_loja) AND r.booking_id IS DISTINCT FROM p_menos;
$f$;

-- 7 ─ O pedido do cliente. `frotas`: as que entregam naquele dia e hora (o servidor confere
-- horário, antecedência e dia fechado). Dois clientes ao mesmo tempo no último veículo: o
-- segundo espera o primeiro terminar e recebe "ocupado".
CREATE OR REPLACE FUNCTION public.turiva_aluguel_pedir(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'pg_temp' AS $f$
DECLARE m public.aluguel_modelos%rowtype; b public.bookings%rowtype;
  de timestamptz := (p->>'inicio')::timestamptz; ate timestamptz := (p->>'fim')::timestamptz; cliente uuid := (p->>'cliente')::uuid;
  cidade uuid := (p->>'regiao')::uuid; dona uuid := (p->>'loja')::uuid; quando timestamp; n integer; na_cidade integer; na_loja integer;
BEGIN
  SELECT * INTO m FROM public.aluguel_modelos WHERE id = (p->>'modelo')::uuid FOR UPDATE;
  IF NOT FOUND OR NOT m.is_active OR m.arquivado_em IS NOT NULL THEN RETURN '{"estado":"indisponivel"}'; END IF;
  IF ate <= de OR de < now() + interval '55 minutes' THEN RETURN '{"estado":"tarde"}'; END IF;
  -- Tocou duas vezes: é o mesmo pedido.
  SELECT x.* INTO b FROM public.bookings x JOIN public.aluguel_reservas r ON r.booking_id = x.id
    WHERE x.user_id = cliente AND r.modelo_id = m.id AND r.region_id = cidade AND r.loja_id IS NOT DISTINCT FROM dona AND r.inicio = de AND r.fim = ate
      AND r.unidade = p->>'unidade' AND x.total_amount = (p->>'total')::numeric
      AND ((x.status_commercial::text = 'awaiting_acceptance' AND r.aceite_ate > now())
        OR (x.status_commercial::text = 'awaiting_payment' AND x.payment_deadline_at > now() + interval '5 minutes')) LIMIT 1;
  IF FOUND THEN RETURN jsonb_build_object('estado', 'ok', 'booking_id', b.id, 'booking_code', b.booking_code, 'repetida', true); END IF;
  SELECT count(*) INTO n FROM public.bookings x JOIN public.aluguel_reservas r ON r.booking_id = x.id WHERE x.user_id = cliente
    AND ((x.status_commercial::text = 'awaiting_acceptance' AND r.aceite_ate > now()) OR (x.status_commercial::text = 'awaiting_payment' AND x.payment_deadline_at > now()));
  IF n >= 3 THEN RETURN '{"estado":"muitas"}'; END IF;
  -- Uma leitura só: um aceite no meio do caminho não conta duas vezes nem some.
  SELECT coalesce(sum(greatest(0, f.quantidade - public.turiva_aluguel_ocupados(f.id, de, ate))), 0) - public.turiva_aluguel_esperando(m.id, cidade, NULL, de, ate, NULL),
      coalesce(sum(greatest(0, f.quantidade - public.turiva_aluguel_ocupados(f.id, de, ate))) FILTER (WHERE f.operator_id = dona), 0) - public.turiva_aluguel_esperando(m.id, cidade, dona, de, ate, NULL)
    INTO na_cidade, na_loja
    FROM public.aluguel_frota f WHERE f.modelo_id = m.id AND f.is_active AND f.id IN (SELECT x::uuid FROM jsonb_array_elements_text(p->'frotas') x);
  IF na_cidade < 1 OR (dona IS NOT NULL AND na_loja < 1) THEN RETURN '{"estado":"ocupado"}'; END IF;

  quando := de AT TIME ZONE 'America/Fortaleza';
  INSERT INTO public.bookings (user_id, region_id, service_type, service_id, booking_mode, service_date, service_time,
      people_count, subtotal_amount, total_amount, operator_id, status_commercial, status_operational, payment_status, sinal_bps)
    VALUES (cliente, cidade, 'rental', m.id, 'private', quando::date, quando::time,
      1, (p->>'total')::numeric, (p->>'total')::numeric, dona, 'awaiting_acceptance', 'new', 'pending', (p->>'sinal_bps')::integer)
    RETURNING * INTO b;
  INSERT INTO public.aluguel_reservas (booking_id, modelo_id, region_id, loja_id, aceite_ate, unidade, quantidade, inicio, fim, conta, condicoes, termo, codigo)
    VALUES (b.id, m.id, cidade, dona, (p->>'aceite_ate')::timestamptz, p->>'unidade', (p->>'quantidade')::integer, de, ate, coalesce(p->'conta', '[]'::jsonb),
      coalesce(p->'condicoes', '{}'::jsonb), coalesce(p->>'termo', ''), p->>'codigo');
  RETURN jsonb_build_object('estado', 'ok', 'booking_id', b.id, 'booking_code', b.booking_code);
END $f$;

-- O aceite: a primeira agência com o veículo livre fica com o pedido. O sinal passa a ser o
-- dela, nunca maior que o mostrado ao cliente (turiva_reserva_sinal).
CREATE OR REPLACE FUNCTION public.turiva_aluguel_aceitar(p_agencia uuid, p_ator uuid, p_reserva uuid, p_pagar_ate timestamptz)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'pg_temp' AS $f$
DECLARE b public.bookings%rowtype; r public.aluguel_reservas%rowtype; g public.aluguel_agencias%rowtype; f public.aluguel_frota%rowtype; livres integer;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_reserva AND service_type::text = 'rental' FOR UPDATE;
  IF NOT FOUND THEN RETURN 'negado'; END IF;
  SELECT * INTO r FROM public.aluguel_reservas WHERE booking_id = p_reserva FOR UPDATE;
  IF NOT FOUND THEN RETURN 'negado'; END IF;
  IF b.status_commercial::text <> 'awaiting_acceptance' OR r.aceito_em IS NOT NULL THEN RETURN CASE WHEN r.operator_id = p_agencia THEN 'ja_aceito' ELSE 'ja_foi' END; END IF;
  IF b.operator_id IS NOT NULL AND b.operator_id <> p_agencia THEN RETURN 'ja_foi'; END IF;
  IF r.aceite_ate <= now() THEN RETURN 'venceu'; END IF;
  SELECT * INTO g FROM public.aluguel_agencias WHERE operator_id = p_agencia;
  IF NOT FOUND OR g.local_texto IS NULL OR g.region_id IS DISTINCT FROM r.region_id THEN RETURN 'fora'; END IF;
  SELECT * INTO f FROM public.aluguel_frota WHERE operator_id = p_agencia AND modelo_id = r.modelo_id AND is_active FOR UPDATE;
  IF NOT FOUND THEN RETURN 'sem_veiculo'; END IF;
  livres := f.quantidade - public.turiva_aluguel_ocupados(f.id, r.inicio, r.fim);
  -- Pedido do site oficial não toma o veículo de quem já pediu na loja dela.
  IF b.operator_id IS NULL THEN livres := livres - public.turiva_aluguel_esperando(r.modelo_id, r.region_id, p_agencia, r.inicio, r.fim, b.id); END IF;
  IF livres < 1 THEN RETURN 'ocupado'; END IF;
  UPDATE public.aluguel_reservas SET operator_id = p_agencia, frota_id = f.id, aceito_em = now(), aceito_por = p_ator,
    condicoes = condicoes || jsonb_build_object('local', jsonb_build_object('nome', g.local_texto, 'lat', g.lat, 'lon', g.lng)) WHERE booking_id = p_reserva;
  UPDATE public.bookings SET operator_id = p_agencia, status_commercial = 'awaiting_payment', status_operational = 'confirmed', payment_deadline_at = p_pagar_ate,
    origin_text = left(g.local_texto, 300), pickup_place_name = left(g.local_texto, 300), pickup_latitude = g.lat, pickup_longitude = g.lng WHERE id = p_reserva;
  RETURN 'ok';
END $f$;

-- 8 ─ Entrega: só com o código do cliente, que aparece depois que ele aceita o termo.
CREATE OR REPLACE FUNCTION public.turiva_aluguel_entregar(p_agencia uuid, p_ator uuid, p_reserva uuid, p jsonb)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'pg_temp' AS $f$
DECLARE b public.bookings%rowtype; r public.aluguel_reservas%rowtype; falta bigint; s jsonb;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_reserva AND operator_id = p_agencia AND service_type::text = 'rental' FOR UPDATE;
  IF NOT FOUND THEN RETURN 'negado'; END IF;
  SELECT * INTO r FROM public.aluguel_reservas WHERE booking_id = p_reserva FOR UPDATE;
  IF NOT FOUND THEN RETURN 'negado'; END IF;
  IF r.entregue_em IS NOT NULL THEN RETURN 'ja_entregue'; END IF;
  IF b.status_commercial::text <> 'paid' OR b.payment_status::text <> 'approved' OR b.status_operational::text = 'cancelled' THEN RETURN 'nao_paga'; END IF;
  IF EXISTS (SELECT 1 FROM public.turiva_revisao_sinal x WHERE x.booking_id = p_reserva AND x.solicitado_em IS NOT NULL AND x.decisao IS NULL) THEN RETURN 'em_revisao'; END IF;
  IF r.termo_aceito_em IS NULL THEN RETURN 'sem_termo'; END IF;
  IF r.tentativas >= 5 AND r.tentativa_em > now() - interval '10 minutes' THEN RETURN 'aguarde'; END IF;
  IF coalesce(p->>'codigo', '') <> r.codigo THEN
    UPDATE public.aluguel_reservas SET tentativas = CASE WHEN tentativa_em > now() - interval '10 minutes' THEN tentativas + 1 ELSE 1 END, tentativa_em = now()
      WHERE booking_id = p_reserva;
    RETURN 'codigo_errado';
  END IF;
  UPDATE public.aluguel_reservas SET condutor = p->'condutor', entrega = coalesce(p->'entrega', '{}'::jsonb), entregue_em = now(), entregue_por = p_ator, tentativas = 0
    WHERE booking_id = p_reserva;
  UPDATE public.bookings SET status_operational = 'in_progress' WHERE id = p_reserva;
  SELECT saldo_centavos INTO falta FROM public.booking_sinal_plans WHERE booking_id = p_reserva;
  IF coalesce(falta, 0) > 0 AND (p->>'recebeu')::boolean THEN
    s := public.turiva_controle_sinal(p_agencia, 'receber', p_reserva, falta);
    IF s <> '"registrado"'::jsonb THEN RAISE EXCEPTION 'aluguel_saldo'; END IF;
  END IF;
  RETURN 'ok';
END $f$;

CREATE OR REPLACE FUNCTION public.turiva_aluguel_devolver(p_agencia uuid, p_ator uuid, p_reserva uuid, p jsonb)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'pg_temp' AS $f$
DECLARE b public.bookings%rowtype; r public.aluguel_reservas%rowtype; falta bigint; s jsonb;
BEGIN
  SELECT * INTO b FROM public.bookings WHERE id = p_reserva AND operator_id = p_agencia AND service_type::text = 'rental' FOR UPDATE;
  IF NOT FOUND THEN RETURN 'negado'; END IF;
  SELECT * INTO r FROM public.aluguel_reservas WHERE booking_id = p_reserva FOR UPDATE;
  IF NOT FOUND THEN RETURN 'negado'; END IF;
  IF r.devolvido_em IS NOT NULL THEN RETURN 'ja_devolvido'; END IF;
  IF r.entregue_em IS NULL THEN RETURN 'nao_entregue'; END IF;
  IF EXISTS (SELECT 1 FROM public.turiva_revisao_sinal x WHERE x.booking_id = p_reserva AND x.solicitado_em IS NOT NULL AND x.decisao IS NULL) THEN RETURN 'em_revisao'; END IF;
  SELECT x.saldo_centavos INTO falta FROM public.booking_sinal_plans x WHERE x.booking_id = p_reserva
    AND NOT EXISTS (SELECT 1 FROM public.turiva_revisao_sinal t WHERE t.booking_id = p_reserva AND t.recebido_em IS NOT NULL);
  IF coalesce(falta, 0) > 0 THEN
    IF (p->>'recebeu')::boolean IS NOT TRUE THEN RETURN 'falta_saldo'; END IF;
    s := public.turiva_controle_sinal(p_agencia, 'receber', p_reserva, falta);
    IF s <> '"registrado"'::jsonb THEN RAISE EXCEPTION 'aluguel_saldo'; END IF;
  END IF;
  UPDATE public.aluguel_reservas SET devolucao = coalesce(p->'devolucao', '{}'::jsonb), devolvido_em = now(), devolvido_por = p_ator WHERE booking_id = p_reserva;
  UPDATE public.bookings SET status_operational = 'completed', completed_at = now(), completion_confirmed_via = 'pin', completion_confirmed_by = p_ator WHERE id = p_reserva;
  RETURN 'ok';
END $f$;

-- Pedido que ninguém aceitou a tempo e prazo do pagamento vencido: o servidor confere o
-- Pix, quando há, e encerra a reserva.
CREATE OR REPLACE FUNCTION public.turiva_aluguel_vencidos()
RETURNS TABLE (booking_id uuid, tentativa uuid, mp text, vence timestamptz, sem_aceite boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'pg_temp' AS $f$
  (SELECT b.id, z.tentativa, z.mp::text, z.vence, false FROM public.bookings b LEFT JOIN public.turiva_pix_sinal z ON z.booking_id = b.id
    WHERE b.service_type::text = 'rental' AND b.status_commercial::text = 'awaiting_payment'
      AND b.payment_deadline_at < now() - interval '1 minute' AND z.aprovado IS NULL AND NOT coalesce(z.revisao, false)
    ORDER BY b.payment_deadline_at LIMIT 50)
  UNION ALL
  (SELECT b.id, NULL, NULL, NULL, true FROM public.aluguel_reservas r JOIN public.bookings b ON b.id = r.booking_id
    WHERE r.aceito_em IS NULL AND r.aceite_ate < now() AND b.status_commercial::text = 'awaiting_acceptance' ORDER BY r.aceite_ate LIMIT 50);
$f$;

-- Saldo já recebido na entrega e pedido de cancelamento em análise, para a agenda.
CREATE OR REPLACE FUNCTION public.turiva_aluguel_acertos(p_ids uuid[])
RETURNS TABLE (booking_id uuid, recebido_em timestamptz, em_revisao boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'pg_temp' AS $f$
  SELECT x.booking_id, x.recebido_em, x.solicitado_em IS NOT NULL AND x.decisao IS NULL FROM public.turiva_revisao_sinal x WHERE x.booking_id = ANY (p_ids);
$f$;

-- O aluguel só anda pela entrega e pela devolução, nunca pelos botões das corridas.
CREATE OR REPLACE FUNCTION public.turiva_aluguel_etapas()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'public', 'pg_temp' AS $f$
BEGIN
  IF NEW.service_type::text <> 'rental' OR NEW.status_operational IS NOT DISTINCT FROM OLD.status_operational THEN RETURN NEW; END IF;
  IF NEW.status_operational::text = 'in_progress' AND NOT EXISTS (SELECT 1 FROM public.aluguel_reservas r WHERE r.booking_id = NEW.id AND r.entregue_em IS NOT NULL)
    THEN RAISE EXCEPTION 'aluguel_sem_entrega'; END IF;
  -- O Admin encerra na exceção: cliente que não apareceu ou devolução que a agência não registrou.
  IF NEW.status_operational::text = 'completed' AND NEW.completion_confirmed_via::text IS DISTINCT FROM 'admin_override' AND NOT EXISTS (SELECT 1 FROM public.aluguel_reservas r WHERE r.booking_id = NEW.id AND r.devolvido_em IS NOT NULL)
    THEN RAISE EXCEPTION 'aluguel_sem_devolucao'; END IF;
  RETURN NEW;
END $f$;
DROP TRIGGER IF EXISTS turiva_aluguel_etapas ON public.bookings;
CREATE TRIGGER turiva_aluguel_etapas BEFORE UPDATE OF status_operational ON public.bookings FOR EACH ROW EXECUTE FUNCTION public.turiva_aluguel_etapas();

-- 9 ─ O sinal, a loja e o Pix passam a aceitar o aluguel. Muda só o trecho necessário de cada
-- função; se alguma estiver diferente do esperado, nada é gravado.
DO $$
DECLARE x record; f text; novo text;
BEGIN
  FOR x IN SELECT * FROM (VALUES
    ('turiva_reserva_sinal', 'NEW.service_type::text NOT IN (''tour'', ''transfer'')', 'NEW.service_type::text NOT IN (''tour'', ''transfer'', ''rental'')'),
    ('turiva_pix_preparar', 'b.service_type not in (''tour'',''transfer'')', 'b.service_type::text not in (''tour'',''transfer'',''rental'')'),
    ('turiva_etapas_sinal_operador', 'if new.status_operational=''in_progress'' and (', 'if new.status_operational=''in_progress'' and new.service_type::text<>''rental'' and ('),
    -- Aluguel que o Admin encerra na exceção (sem retirada) não tem saldo recebido.
    ('turiva_etapas_sinal_operador', 'if new.status_operational=''completed'' and (', 'if new.status_operational=''completed'' and not (new.service_type::text=''rental'' and new.completion_confirmed_via is not distinct from ''admin_override'') and ('),
    ('turiva_loja_pedido_comissao', 'WHEN ''translado'' THEN ''transfer''', 'WHEN ''aluguel'' THEN ''rental'' WHEN ''translado'' THEN ''transfer''')
  ) AS t(nome, de, para) LOOP
    SELECT pg_get_functiondef(p.oid) INTO f FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = x.nome;
    IF f IS NULL THEN RAISE EXCEPTION 'Função % não encontrada. Nada foi mudado.', x.nome; END IF;
    CONTINUE WHEN position(x.para IN f) > 0;
    novo := replace(f, x.de, x.para);
    IF novo = f THEN RAISE EXCEPTION 'Função % está diferente do esperado. Nada foi mudado.', x.nome; END IF;
    EXECUTE novo;
  END LOOP;
END $$;
ALTER TABLE public.agencia_sinais DROP CONSTRAINT IF EXISTS agencia_sinais_service_type_check;
ALTER TABLE public.agencia_sinais ADD CONSTRAINT agencia_sinais_service_type_check CHECK (service_type IN ('tour', 'transfer', 'rental'));
ALTER TABLE public.loja_pedidos DROP CONSTRAINT IF EXISTS loja_pedidos_tipo_check;
ALTER TABLE public.loja_pedidos ADD CONSTRAINT loja_pedidos_tipo_check CHECK (tipo IN ('passeio', 'translado', 'aluguel'));

DO $$
DECLARE f text; papel text;
BEGIN
  FOREACH f IN ARRAY ARRAY['turiva_aluguel_usos(uuid[])', 'turiva_aluguel_pedidos(uuid[])', 'turiva_aluguel_pico(timestamptz[],timestamptz[],integer[],timestamptz,timestamptz)',
    'turiva_aluguel_ocupados(uuid,timestamptz,timestamptz)', 'turiva_aluguel_esperando(uuid,uuid,uuid,timestamptz,timestamptz,uuid)',
    'turiva_aluguel_pedir(jsonb)', 'turiva_aluguel_aceitar(uuid,uuid,uuid,timestamptz)',
    'turiva_aluguel_entregar(uuid,uuid,uuid,jsonb)', 'turiva_aluguel_devolver(uuid,uuid,uuid,jsonb)', 'turiva_aluguel_vencidos()', 'turiva_aluguel_acertos(uuid[])', 'turiva_aluguel_etapas()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC', f);
    FOREACH papel IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = papel) THEN EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM %I', f, papel); END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f); END IF;
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
COMMIT;

SELECT EXISTS (SELECT 1 FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid WHERE t.typname = 'service_type' AND e.enumlabel = 'rental')
         AND to_regclass('public.aluguel_modelos') IS NOT NULL AND to_regclass('public.aluguel_frota') IS NOT NULL AND to_regclass('public.aluguel_reservas') IS NOT NULL AS catalogo_do_aluguel,
       to_regprocedure('public.turiva_aluguel_pedir(jsonb)') IS NOT NULL AND to_regprocedure('public.turiva_aluguel_aceitar(uuid,uuid,uuid,timestamptz)') IS NOT NULL
         AND EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'turiva_aluguel_etapas' AND tgrelid = 'public.bookings'::regclass) AS pedido_e_entrega,
       position('''rental''' IN pg_get_functiondef('public.turiva_pix_preparar(uuid,uuid,text,bigint)'::regprocedure)) > 0
         AND position('''rental''' IN pg_get_functiondef('public.turiva_reserva_sinal()'::regprocedure)) > 0 AS sinal_do_aluguel;
