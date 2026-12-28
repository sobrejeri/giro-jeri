-- Edição administrativa do catálogo de terceiros. A gravação do serviço,
-- dos preços e da auditoria é uma única transação.
create or replace function public.turiva_admin_editar_servico_agencia(
  p_actor uuid, p_tipo text, p_id uuid, p_revisao timestamptz,
  p_linha jsonb, p_pai jsonb default null, p_precos jsonb default null
) returns jsonb
language plpgsql security invoker set search_path = public, pg_temp
as $$
declare
  tabela text; tipo_preco text; campos text[]; dono uuid; antes jsonb;
  depois jsonb; pai_antes jsonb; pai_depois jsonb; pai_id uuid;
  precos_antes jsonb; precos_depois jsonb; sets text; n integer;
  agora timestamptz := clock_timestamp();
begin
  if not exists(select 1 from public.users where id=p_actor and user_type='admin' and is_active) then
    raise exception 'Acesso exclusivo do Admin' using errcode='42501';
  end if;
  case p_tipo
    when 'passeio' then
      tabela := 'tours'; tipo_preco := 'tour';
      campos := array['name','short_description','full_description','category_id','category_ids','duration_hours','max_people','includes_text','excludes_text','cancellation_policy_text','quote_only','is_private_enabled','is_shared_enabled','shared_price_per_person','price_from_hint','min_advance_hours','booking_cutoff_time','service_window_start','service_window_end','cover_image_url'];
    when 'rota' then
      tabela := 'transfer_routes'; tipo_preco := 'transfer';
      campos := array['origin_name','destination_name','description','quote_only','default_price','cover_image_url','origin_latitude','origin_longitude','origin_place_id','origin_place_name','destination_latitude','destination_longitude','destination_place_id','destination_place_name'];
    when 'veiculo' then
      tabela := 'vehicles';
      campos := array['name','vehicle_type','description','seat_capacity','luggage_capacity','modal','is_transport','is_tour_allowed','is_transfer_allowed','image_url'];
    else raise exception 'Tipo inválido' using errcode='22023';
  end case;
  if p_revisao is null or jsonb_typeof(p_linha) is distinct from 'object' or
     exists(select 1 from jsonb_object_keys(p_linha) k where not(k=any(campos))) then
    raise exception 'Campos de edição inválidos' using errcode='22023';
  end if;
  execute format('select to_jsonb(t) from public.%I t where id=$1 and owner_operator_id is not null and approval_status in (''pending'',''approved'',''rejected'') for update',tabela) into antes using p_id;
  if antes is null then raise exception 'Serviço de agência não encontrado' using errcode='P0002'; end if;
  if (antes->>'updated_at')::timestamptz is distinct from p_revisao then
    raise exception 'O serviço foi alterado. Reabra a edição.' using errcode='40001';
  end if;
  dono := (antes->>'owner_operator_id')::uuid;
  if p_tipo='rota' then
    pai_id := (antes->>'transfer_id')::uuid;
    if jsonb_typeof(p_pai) is distinct from 'object' or exists(
       select 1 from jsonb_object_keys(p_pai) k where k not in ('min_advance_hours','booking_cutoff_time','service_window_start','service_window_end','modal','base_price','pricing_mode')) then
      raise exception 'Dados do translado inválidos' using errcode='22023';
    end if;
    select to_jsonb(t) into pai_antes from public.transfers t where id=pai_id and owner_operator_id=dono for update;
    if pai_antes is null then raise exception 'Cadastro pai não pertence à agência' using errcode='42501'; end if;
    -- Um cadastro pai compartilhado com outra rota não deve ser alterado por engano.
    if exists(select 1 from public.transfer_routes where transfer_id=pai_id and id<>p_id) then
      raise exception 'Rota compartilha cadastro pai; ajuste pelo catálogo da agência' using errcode='22023';
    end if;
  elsif p_pai is not null then raise exception 'Cadastro pai inválido' using errcode='22023'; end if;

  if tipo_preco is not null then
    if jsonb_typeof(p_precos) is distinct from 'array' or jsonb_array_length(p_precos)>60 then
      raise exception 'Lista de veículos inválida' using errcode='22023';
    end if;
    if exists(select 1 from jsonb_array_elements(p_precos) x where jsonb_typeof(x) is distinct from 'object' or not(x ? 'id' and x ? 'preco') or (x->>'preco')::numeric <= 0 or (x->>'preco')::numeric > 99999)
       or (select count(*) from jsonb_array_elements(p_precos))<>(select count(distinct x->>'id') from jsonb_array_elements(p_precos) x) then
      raise exception 'Veículo ou preço inválido' using errcode='22023';
    end if;
    if exists(select 1 from jsonb_array_elements(p_precos) x left join public.vehicles v on v.id=(x->>'id')::uuid
      where v.id is null or (v.owner_operator_id is not null and v.owner_operator_id<>dono)
      or (not v.is_active and coalesce(v.approval_status,'')<>'pending')
      or (tipo_preco='tour' and not v.is_tour_allowed) or (tipo_preco='transfer' and (not v.is_transfer_allowed or not v.is_transport))) then
      raise exception 'Veículo incompatível ou de outra agência' using errcode='22023';
    end if;
    -- Preserva regras regionais extraordinárias e evita sobrescrever estruturas legadas.
    if exists(select 1 from public.vehicle_pricing_rules where service_id=p_id and service_type::text=tipo_preco and region_id is not null) then
      raise exception 'Serviço com preços regionais; ajuste pelo motor de preços' using errcode='22023';
    end if;
    if exists(select 1 from public.vehicle_pricing_rules where service_id=p_id and service_type::text=tipo_preco group by vehicle_id having count(*)>1) then
      raise exception 'Preços duplicados; revise pelo motor de preços' using errcode='22023';
    end if;
    select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) into precos_antes from public.vehicle_pricing_rules r where service_id=p_id and service_type::text=tipo_preco;
  elsif p_precos is not null then raise exception 'Preço inválido para veículo' using errcode='22023'; end if;

  -- Os campos são uma lista fechada e o proprietário, status e região não
  -- fazem parte dela. jsonb_populate_record converte para os tipos reais.
  select string_agg(format('%I=(jsonb_populate_record(null::public.%I,$1)).%I',k,tabela,k),',') into sets from jsonb_object_keys(p_linha) k;
  if sets is null then raise exception 'Nada para editar' using errcode='22023'; end if;
  execute format('update public.%I t set %s, updated_at=$2 where id=$3 and owner_operator_id=$4 returning to_jsonb(t)',tabela,sets)
    into depois using p_linha,agora,p_id,dono;

  if pai_id is not null then
    select string_agg(format('%I=(jsonb_populate_record(null::public.transfers,$1)).%I',k,k),',') into sets from jsonb_object_keys(p_pai) k;
    if sets is not null then
      execute format('update public.transfers t set %s, updated_at=$2 where id=$3 and owner_operator_id=$4 returning to_jsonb(t)',sets)
        into pai_depois using p_pai,agora,pai_id,dono;
    end if;
  end if;
  if tipo_preco is not null then
    update public.vehicle_pricing_rules r set is_active=false,updated_at=agora
      where service_id=p_id and service_type::text=tipo_preco and is_active
      and not exists(select 1 from jsonb_array_elements(p_precos) x where (x->>'id')::uuid=r.vehicle_id);
    update public.vehicle_pricing_rules r set base_price=(x->>'preco')::numeric,is_active=true,updated_at=agora
      from jsonb_array_elements(p_precos) x where r.service_id=p_id and r.service_type::text=tipo_preco and r.vehicle_id=(x->>'id')::uuid;
    -- Cast baseado no enum real da coluna, sem interpolar parâmetros do cliente.
    if tipo_preco='tour' then
      insert into public.vehicle_pricing_rules(vehicle_id,base_price,service_type,service_id,region_id,pricing_mode,is_active)
      select (x->>'id')::uuid,(x->>'preco')::numeric,'tour',p_id,null,'per_vehicle',true from jsonb_array_elements(p_precos) x
      where not exists(select 1 from public.vehicle_pricing_rules r where r.service_id=p_id and r.service_type='tour' and r.vehicle_id=(x->>'id')::uuid);
    else
      insert into public.vehicle_pricing_rules(vehicle_id,base_price,service_type,service_id,region_id,pricing_mode,is_active)
      select (x->>'id')::uuid,(x->>'preco')::numeric,'transfer',p_id,null,'per_vehicle',true from jsonb_array_elements(p_precos) x
      where not exists(select 1 from public.vehicle_pricing_rules r where r.service_id=p_id and r.service_type='transfer' and r.vehicle_id=(x->>'id')::uuid);
    end if;
    select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) into precos_depois from public.vehicle_pricing_rules r where service_id=p_id and service_type::text=tipo_preco;
  end if;
  insert into public.audit_logs(user_id,entity_type,entity_id,action_type,old_values_json,new_values_json)
  values(p_actor,'agency_service_'||p_tipo,p_id,'update',
    jsonb_build_object('servico',antes,'translado',pai_antes,'precos',precos_antes),
    jsonb_build_object('servico',depois,'translado',pai_depois,'precos',precos_depois));
  return jsonb_build_object('ok',true,'updated_at',agora);
end;
$$;
revoke all on function public.turiva_admin_editar_servico_agencia(uuid,text,uuid,timestamptz,jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.turiva_admin_editar_servico_agencia(uuid,text,uuid,timestamptz,jsonb,jsonb,jsonb) to service_role;
notify pgrst,'reload schema';
