-- Preparação da regra de agendamento sem lotação. Nenhuma reserva existente é
-- marcada, nenhuma flag é ligada, nenhum piloto anterior é reaberto.
ALTER TABLE public.bookings
  ADD COLUMN shared_tour_agenda_only boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT bookings_shared_tour_agenda_only_scope_check
    CHECK (NOT shared_tour_agenda_only OR (
       service_type::text IS NOT DISTINCT FROM 'tour'
       AND booking_mode::text IS NOT DISTINCT FROM 'shared'
       AND order_group_id IS NULL
    ));

CREATE FUNCTION public.guard_shared_tour_agenda_only()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.shared_tour_agenda_only IS DISTINCT FROM OLD.shared_tour_agenda_only THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Regra de lotação da reserva é imutável';
    END IF;
  ELSIF NEW.shared_tour_agenda_only AND current_user NOT IN ('service_role', 'postgres') THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Regra de lotação gerenciada pelo servidor';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_guard_shared_tour_agenda_only
BEFORE INSERT OR UPDATE ON public.bookings
FOR EACH ROW EXECUTE FUNCTION public.guard_shared_tour_agenda_only();

CREATE OR REPLACE FUNCTION public.update_availability_on_booking()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  -- Usar a política gravada na criação também no cancelamento. Assim não
  -- devolvemos lugares nunca debitados, nem alteramos o legado retroativamente.
  IF OLD.shared_tour_agenda_only THEN
    RETURN NEW;
  END IF;

  IF NEW.status_commercial = 'paid'
     AND OLD.status_commercial != 'paid'
     AND NEW.booking_mode = 'shared'
     AND NEW.schedule_id IS NOT NULL
  THEN
    UPDATE public.services_availability
    SET used_capacity = used_capacity + NEW.people_count
    WHERE service_type = NEW.service_type
      AND service_id = NEW.service_id
      AND avail_date = NEW.service_date
      AND schedule_id = NEW.schedule_id;
  END IF;

  IF NEW.status_commercial = 'cancelled'
     AND OLD.status_commercial = 'paid'
     AND NEW.booking_mode = 'shared'
     AND NEW.schedule_id IS NOT NULL
  THEN
    UPDATE public.services_availability
    SET used_capacity = GREATEST(0, used_capacity - NEW.people_count)
    WHERE service_type = NEW.service_type
      AND service_id = NEW.service_id
      AND avail_date = NEW.service_date
      AND schedule_id = NEW.schedule_id;
  END IF;

  RETURN NEW;
END;
$$;
