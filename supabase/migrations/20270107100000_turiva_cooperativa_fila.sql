-- Cooperativa: agência que trabalha com motoristas, guias ou outra categoria em fila única. Cada um usa o
-- mesmo acesso do vendedor (agencia_vendedores); aqui ficam os veículos e serviços que
-- ele executa, a fila de cada um, quem foi chamado em cada pedido e quem aceitou.
-- Só acrescenta: agência que não é cooperativa continua igual. Pode rodar mais de uma vez.
BEGIN;

CREATE TABLE IF NOT EXISTS public.cooperativas (
  operator_id        uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  ativa              boolean NOT NULL DEFAULT true,
  papel              text NOT NULL DEFAULT 'driver' CHECK (papel IN ('driver', 'guide', 'outro')),  -- de motoristas, de guias ou de outra categoria
  minutos_aceite     smallint NOT NULL DEFAULT 3 CHECK (minutos_aceite BETWEEN 1 AND 15),
  minutos_pagamento  smallint NOT NULL DEFAULT 60 CHECK (minutos_pagamento BETWEEN 10 AND 1440),
  recusas_max        smallint NOT NULL DEFAULT 3 CHECK (recusas_max BETWEEN 0 AND 20),  -- 0 = sem limite
  faltas_max         smallint NOT NULL DEFAULT 3 CHECK (faltas_max BETWEEN 0 AND 20),   -- 0 = sem limite
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.cooperativa_motoristas (
  user_id       uuid PRIMARY KEY REFERENCES public.agencia_vendedores(user_id) ON DELETE CASCADE,
  operator_id   uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  categoria     varchar(40),                          -- Motorista, Guia ou a que a cooperativa escrever; vazio = a da cooperativa
  com_veiculo   boolean NOT NULL DEFAULT false,       -- na categoria escrita por ela: usa veículo próprio?
  disponivel    boolean NOT NULL DEFAULT true,
  motivo        text CHECK (motivo IN ('motorista', 'sem_resposta', 'cooperativa')),
  desde         timestamptz,
  faltas        smallint NOT NULL DEFAULT 0,          -- chamadas seguidas sem resposta
  pix_key       varchar(200),
  pix_key_type  varchar(20),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_cooperativa_motoristas_op ON public.cooperativa_motoristas (operator_id);

-- Uma linha por motorista e veículo (ou serviço opcional): é a fila daquele veículo.
-- Na frente fica quem tem a hora mais antiga entre `vez_em` e o último serviço pago que
-- aceitou (lib/filaCooperativa.js).
CREATE TABLE IF NOT EXISTS public.cooperativa_fila (
  driver_id      uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  vehicle_id     uuid NOT NULL REFERENCES public.vehicles(id) ON DELETE CASCADE,
  operator_id    uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  veiculo_texto  varchar(120),                        -- modelo, cor e placa do dele
  vez_em         timestamptz NOT NULL DEFAULT now(),
  recusas        smallint NOT NULL DEFAULT 0,         -- recusas seguidas nesta fila
  created_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (driver_id, vehicle_id)
);
CREATE INDEX IF NOT EXISTS idx_cooperativa_fila_op ON public.cooperativa_fila (operator_id, vehicle_id);

-- Uma vaga por veículo do pedido (dois buggies = duas vagas) ou uma por cotação.
CREATE TABLE IF NOT EXISTS public.cooperativa_vagas (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operator_id        uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  tipo               text NOT NULL CHECK (tipo IN ('reserva', 'passeio', 'translado')),
  ref_id             uuid NOT NULL,                   -- reserva ou cotação
  booking_id         uuid REFERENCES public.bookings(id) ON DELETE CASCADE,
  unidade            smallint NOT NULL DEFAULT 1,
  vehicle_id         uuid REFERENCES public.vehicles(id) ON DELETE SET NULL,  -- vazio = qualquer um de `opcoes`
  opcoes             uuid[] NOT NULL DEFAULT '{}',
  driver_id          uuid REFERENCES public.users(id) ON DELETE SET NULL,
  driver_vehicle_id  uuid REFERENCES public.vehicles(id) ON DELETE SET NULL,  -- a fila em que o serviço conta
  aceito_em          timestamptz,
  escalado           boolean NOT NULL DEFAULT false,  -- a cooperativa escolheu
  liberada_em        timestamptz,                     -- o cliente não pagou no prazo: o motorista volta a receber
  avisada_em         timestamptz,                     -- a cooperativa já soube que falta motorista
  contada            boolean NOT NULL DEFAULT false,  -- já somada em `vez_em` (serviço terminou ou a ordem foi mudada)
  encerrada_em       timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (operator_id, tipo, ref_id, unidade),
  CONSTRAINT cooperativa_vagas_reserva_chk CHECK ((tipo = 'reserva') = (booking_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_cooperativa_vagas_abertas ON public.cooperativa_vagas (operator_id) WHERE encerrada_em IS NULL;
CREATE INDEX IF NOT EXISTS idx_cooperativa_vagas_motorista ON public.cooperativa_vagas (driver_id, aceito_em DESC) WHERE driver_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_cooperativa_vagas_reserva ON public.cooperativa_vagas (booking_id) WHERE booking_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.cooperativa_chamadas (
  vaga_id        uuid NOT NULL REFERENCES public.cooperativa_vagas(id) ON DELETE CASCADE,
  driver_id      uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  vehicle_id     uuid REFERENCES public.vehicles(id) ON DELETE SET NULL,
  ordem          smallint NOT NULL,
  chamado_em     timestamptz NOT NULL DEFAULT now(),
  vence_em       timestamptz NOT NULL,
  resposta       text CHECK (resposta IN ('aceitou', 'recusou', 'sem_resposta')),
  respondida_em  timestamptz,
  PRIMARY KEY (vaga_id, driver_id),
  UNIQUE (vaga_id, ordem)                             -- dois servidores não chamam ao mesmo tempo
);
CREATE INDEX IF NOT EXISTS idx_cooperativa_chamadas_motorista ON public.cooperativa_chamadas (driver_id, chamado_em DESC);

-- Quem se cadastra pelo link pode pedir para entrar como cooperativa.
ALTER TABLE public.agencia_cadastros ADD COLUMN IF NOT EXISTS cooperativa text CHECK (cooperativa IN ('driver', 'guide', 'outro'));

-- A categoria de quem executou, para o despacho e a ordem de serviço (vazio = motorista, guia ou piloto).
ALTER TABLE public.operational_assignments ADD COLUMN IF NOT EXISTS executor_titulo varchar(40);

-- Acesso só pela API.
ALTER TABLE public.cooperativas           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cooperativa_motoristas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cooperativa_fila       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cooperativa_vagas      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cooperativa_chamadas   ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cooperativas, public.cooperativa_motoristas, public.cooperativa_fila,
  public.cooperativa_vagas, public.cooperativa_chamadas FROM anon, authenticated;
GRANT ALL ON public.cooperativas, public.cooperativa_motoristas, public.cooperativa_fila,
  public.cooperativa_vagas, public.cooperativa_chamadas TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Conferência: as três colunas devem dar true.
SELECT to_regclass('public.cooperativas') IS NOT NULL AS cooperativas,
       to_regclass('public.cooperativa_vagas') IS NOT NULL AND to_regclass('public.cooperativa_chamadas') IS NOT NULL AS fila,
       EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'agencia_cadastros' AND column_name = 'cooperativa')
   AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'operational_assignments' AND column_name = 'executor_titulo') AS cadastro;
