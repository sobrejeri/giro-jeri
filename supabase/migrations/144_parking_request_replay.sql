-- O carrinho pode reenviar uma vaga depois de perder a resposta HTTP.
-- Mantém compatibilidade com reservas antigas e limita o escopo ao comprador.
ALTER TABLE public.parking_reservations
  ADD COLUMN IF NOT EXISTS request_key text;

CREATE UNIQUE INDEX IF NOT EXISTS parking_reservations_buyer_request_key_uq
  ON public.parking_reservations (user_id, request_key)
  WHERE request_key IS NOT NULL;
