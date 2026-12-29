-- Um passeio pode sair de mais de um lugar. O primeiro local continua nas colunas
-- meeting_* (migração 124); os outros entram aqui. O cliente escolhe um deles.
-- Só acrescenta: nada do que já está cadastrado muda. Pode rodar de novo.
alter table public.tours add column if not exists meeting_points_extra jsonb;
alter table public.tours drop constraint if exists tours_meeting_points_extra_lista;
alter table public.tours add constraint tours_meeting_points_extra_lista
  check (meeting_points_extra is null or jsonb_typeof(meeting_points_extra) = 'array');
comment on column public.tours.meeting_points_extra is
  'Outros locais de embarque, além do principal: [{nome, lat, lon, orientacao}]. O cliente escolhe entre eles e o principal.';
notify pgrst, 'reload schema';

select count(*) = 1 as varios_embarques
from information_schema.columns
where table_schema = 'public' and table_name = 'tours' and column_name = 'meeting_points_extra';
