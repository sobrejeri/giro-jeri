CREATE TABLE public.turiva_propostas_whatsapp (
  tipo text NOT NULL CHECK (tipo IN ('passeio', 'translado')),
  cotacao_id uuid NOT NULL,
  total_centavos integer NOT NULL CHECK (total_centavos BETWEEN 1 AND 999999999),
  sinal_centavos integer CHECK (sinal_centavos BETWEEN 0 AND total_centavos),
  registrado_por uuid NOT NULL,
  enviada_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tipo, cotacao_id)
);
ALTER TABLE public.turiva_propostas_whatsapp ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.turiva_propostas_whatsapp FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.turiva_propostas_whatsapp TO service_role;
