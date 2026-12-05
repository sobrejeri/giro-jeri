\set ON_ERROR_STOP on
-- Fixtures only: this file is intentionally outside the migration directory.
begin;
do $$ begin
  if current_database() !~ '^turiva_dot_fixture_[a-z0-9]+$'
     or current_setting('turiva_dot.fixture',true) is distinct from 'on' then
    raise exception 'Dot queue fixtures require an isolated fixture database';
  end if;
end $$;
create schema turiva_dot_fixture;
revoke all on schema turiva_dot_fixture from public;
set local search_path=turiva_dot_fixture,pg_catalog;

create table pilot_control (
  id boolean primary key default true check (id),
  paused boolean not null default true
);
insert into pilot_control default values;
create table work (
  event_id text primary key check (event_id ~ '^test_[a-z0-9][a-z0-9_-]{2,48}$'),
  subject_id text not null check (subject_id ~ '^test_[a-z0-9][a-z0-9_-]{2,48}$'),
  service text not null check (service in ('tour_private','tour_shared','tour_custom','transfer_private',
    'transfer_shared','transfer_custom','transfer_roundtrip','combo','parking')),
  lane text generated always as (case when service='parking' then 'estacionamento' else 'experiencias' end) stored,
  event_kind text not null check (event_kind in ('reservation.requested','quote.requested','payment.pending',
    'payment.verified','dispatch.requested','service.en_route','service.started','service.completion_requested',
    'parking.entry_requested','parking.extension_requested','parking.exit_requested','message.received',
    'cancellation.requested','occurrence.reported','finance.pending')),
  state text not null default 'queued' check (state in ('queued','leased','finished','human_review')),
  enqueued_at timestamptz not null default clock_timestamp(),
  available_at timestamptz not null default clock_timestamp(),
  attempts integer not null default 0 check (attempts between 0 and 3),
  lease_id uuid,
  lease_until timestamptz,
  actor text check (actor = 'turiva_operador_ia'),
  check ((state='leased' and lease_id is not null and lease_until is not null and actor is not null)
      or (state<>'leased' and lease_id is null and lease_until is null))
);
create index work_lane_order on work(lane,available_at,enqueued_at,event_id) where state in ('queued','leased');

create table work_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default clock_timestamp(),
  event_id text not null references work,
  actor text not null,
  action text not null check (action in ('queued','claimed','recorded_fixture_decision','retry','attempt_limit')),
  result text not null
);

create function enqueue(p_id text,p_subject text,p_service text,p_kind text) returns text
language plpgsql set search_path=turiva_dot_fixture,pg_catalog as $$
declare prior work;
begin
  if (p_kind like 'parking.%') and p_service<>'parking' then
    raise exception 'parking event requires parking service' using errcode='22023';
  end if;
  insert into work(event_id,subject_id,service,event_kind) values(p_id,p_subject,p_service,p_kind)
    on conflict (event_id) do nothing;
  if found then
    insert into work_log(event_id,actor,action,result) values(p_id,'fixture_source','queued','accepted_fixture');
    return 'queued';
  end if;
  select * into strict prior from work where event_id=p_id;
  if (prior.subject_id,prior.service,prior.event_kind) is distinct from (p_subject,p_service,p_kind) then
    return 'event_id_collision';
  end if;
  return 'already_queued';
end $$;

create function claim(p_lane text,p_lease_seconds integer default 30)
returns table(event_id text,subject_id text,service text,event_kind text,lease_id uuid,actor text)
language plpgsql set search_path=turiva_dot_fixture,pg_catalog as $$
declare w work; paused_now boolean; asof timestamptz := clock_timestamp();
begin
  if p_lane is null or p_lane not in ('experiencias','estacionamento') or p_lease_seconds is null or p_lease_seconds not between 1 and 300 then
    raise exception 'invalid fixture claim' using errcode='22023';
  end if;
  select paused into strict paused_now from pilot_control where id for share;
  if paused_now then return; end if;
  -- Expired final attempts go to human review instead of looping forever.
  with exhausted as (
    select x.event_id from work x where x.lane=p_lane and x.state='leased'
      and x.lease_until<=asof and x.attempts=3 order by x.enqueued_at,x.event_id limit 50 for update skip locked
  ), moved as (
    update work x set state='human_review',lease_id=null,lease_until=null
    from exhausted e where x.event_id=e.event_id returning x.event_id
  )
  insert into work_log(event_id,actor,action,result)
    select m.event_id,'turiva_operador_ia','attempt_limit','human_review' from moved m;
  select x.* into w from work x where x.lane=p_lane and x.attempts<3
    and ((x.state='queued' and x.available_at<=asof) or (x.state='leased' and x.lease_until<=asof))
    order by x.available_at,x.enqueued_at,x.event_id limit 1 for update skip locked;
  if not found then return; end if;
  update work x set state='leased',attempts=x.attempts+1,actor='turiva_operador_ia',
    lease_id=gen_random_uuid(),lease_until=clock_timestamp()+make_interval(secs=>p_lease_seconds)
    where x.event_id=w.event_id returning x.* into w;
  insert into work_log(event_id,actor,action,result) values(w.event_id,w.actor,'claimed',p_lane);
  return query select w.event_id,w.subject_id,w.service,w.event_kind,w.lease_id,w.actor;
end $$;

create function settle(p_id text,p_lease uuid,p_result text) returns text
language plpgsql set search_path=turiva_dot_fixture,pg_catalog as $$
declare w work; paused_now boolean; new_state text; logged_action text;
begin
  if p_result is null or p_result not in ('proposal_only','needs_human','temporary_failure') then
    raise exception 'fixture decisions only' using errcode='22023';
  end if;
  select paused into strict paused_now from pilot_control where id for share;
  if paused_now then return 'paused'; end if;
  select * into w from work where event_id=p_id for update;
  if not found or w.state<>'leased' or w.lease_id is distinct from p_lease
    or w.lease_until<=clock_timestamp() then return 'stale_lease'; end if;
  new_state:=case when p_result='proposal_only' then 'finished'
    when p_result='needs_human' or w.attempts=3 then 'human_review' else 'queued' end;
  logged_action:=case when p_result<>'temporary_failure' then 'recorded_fixture_decision'
    when w.attempts=3 then 'attempt_limit' else 'retry' end;
  update work set state=new_state,lease_id=null,lease_until=null,
    available_at=case when new_state='queued' then clock_timestamp()+interval '1 second' else available_at end
    where event_id=w.event_id;
  insert into work_log(event_id,actor,action,result) values(w.event_id,w.actor,logged_action,p_result);
  return new_state;
end $$;
revoke execute on all functions in schema turiva_dot_fixture from public;
commit;
