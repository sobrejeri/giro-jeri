ALTER TABLE public.turiva_propostas_whatsapp
  ADD COLUMN taxa_bps integer,
  ADD CONSTRAINT turiva_propostas_whatsapp_taxa_valida CHECK (
    taxa_bps IS NULL OR (
      taxa_bps BETWEEN 0 AND 10000
      AND sinal_centavos IS NOT NULL
      AND sinal_centavos = (total_centavos::bigint * taxa_bps + 5000) / 10000
      AND (taxa_bps NOT BETWEEN 1 AND 9999 OR sinal_centavos BETWEEN 1 AND total_centavos - 1)
    )
  );
