-- Triggers de reservas consultam booking_legs e audit_logs sem qualificar o schema.
alter function public.turiva_controle_sinal(uuid,text,uuid,bigint) set search_path=pg_catalog,public,pg_temp;
