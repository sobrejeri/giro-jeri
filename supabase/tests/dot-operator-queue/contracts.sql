\set ON_ERROR_STOP on
set search_path=turiva_dot_fixture,pg_catalog;
do $$
declare a record; b record; c record; i integer;
begin
  assert enqueue('test_tour_evt','test_trip','tour_shared','reservation.requested')='queued';
  assert enqueue('test_park_evt','test_parking_a','parking','reservation.requested')='queued';
  assert enqueue('test_park_evt','test_parking_a','parking','reservation.requested')='already_queued';
  assert enqueue('test_park_evt','test_parking_b','parking','reservation.requested')='event_id_collision';
  assert (select subject_id from work where event_id='test_park_evt')='test_parking_a', 'collision must never reroute the original';
  assert (select count(*) from claim('estacionamento'))=0, 'default pause';
  update pilot_control set paused=false;
  select * into strict a from claim('experiencias');
  select * into strict b from claim('estacionamento');
  assert a.event_id='test_tour_evt' and b.event_id='test_park_evt';
  assert a.actor='turiva_operador_ia' and a.actor=b.actor, 'one worker identity for both lanes';
  assert (select count(*) from claim('experiencias'))=0;
  update pilot_control set paused=true;
  assert settle(a.event_id,a.lease_id,'proposal_only')='paused', 'pause applies to pending decisions';
  update pilot_control set paused=false;
  update work set lease_until=clock_timestamp()-interval '1 second' where event_id=a.event_id;
  select * into strict c from claim('experiencias');
  assert c.lease_id<>a.lease_id, 'a restarted worker gets a fresh lease';
  assert settle(a.event_id,a.lease_id,'proposal_only')='stale_lease', 'stale worker cannot acknowledge';
  assert settle(c.event_id,c.lease_id,'proposal_only')='finished';
  assert settle(c.event_id,c.lease_id,'proposal_only')='stale_lease', 'no duplicated acknowledgement';
  assert settle(b.event_id,b.lease_id,'needs_human')='human_review', 'exceptions are separated';
  assert enqueue('test_retry_evt','test_trip','combo','dispatch.requested')='queued';
  for i in 1..3 loop
    select * into strict a from claim('experiencias');
    assert settle(a.event_id,a.lease_id,'temporary_failure') = case when i=3 then 'human_review' else 'queued' end;
    update work set available_at=clock_timestamp() where event_id=a.event_id;
  end loop;
  assert (select count(*) from work_log where event_id='test_retry_evt' and action='attempt_limit')=1;
end $$;
select 'PASS: two lanes, one Dot, default pause, routing, deduplication, recovery and human escalation' as result;
