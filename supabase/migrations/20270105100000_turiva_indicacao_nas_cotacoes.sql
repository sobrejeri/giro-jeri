-- Quem indicou o cliente fica guardado no pedido de cotação. O cliente costuma
-- aceitar o valor horas depois, às vezes em outro aparelho, onde o link do
-- afiliado nunca foi aberto: sem isto a indicação se perdia. Pode rodar de novo.
alter table public.tour_quotes     add column if not exists affiliate_id uuid references public.users(id) on delete set null;
alter table public.transfer_quotes add column if not exists affiliate_id uuid references public.users(id) on delete set null;
notify pgrst, 'reload schema';

select count(*) = 2 as indicacao_nas_cotacoes
from information_schema.columns
where table_schema = 'public' and table_name in ('tour_quotes', 'transfer_quotes') and column_name = 'affiliate_id';
