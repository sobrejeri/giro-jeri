-- Exclusivo do PostgreSQL descartável do ensaio. Não é migração de produção.
create schema ensaio_sinal;
create table ensaio_sinal.reserva (
 id text primary key, versao integer not null default 0,
 sinal integer not null check(sinal>0), total integer not null check(total>sinal),
 pago integer check(pago is null or pago=sinal),
 agenda_ate bigint not null, embarque_em bigint not null check(embarque_em>=agenda_ate),
 estado text not null default 'aberta' check(estado in
 ('aberta','despachada','aguarda_comprovacao','cancelada_estornada','cancelada_sem_pagamento')),
 tentativa text, estornado integer not null default 0,
 check ((estado in ('aguarda_comprovacao','cancelada_estornada')) = (tentativa is not null)),
 check ((estado='cancelada_estornada' and estornado=sinal) or (estado<>'cancelada_estornada' and estornado=0))
);
create table ensaio_sinal.evento (
 id text not null references ensaio_sinal.reserva(id),
 versao integer not null, estado text not null, primary key(id,versao)
);
-- O único UPDATE compara a versão observada, reavalia as regras no banco e
-- grava a transição e o evento na mesma transação. Sem chamadas a sistemas externos.
create function ensaio_sinal.transicao(p_id text,p_v integer,p_acao text,p_agora bigint,
 p_agenda boolean,p_antecedencia bigint,p_tentativa text,p_gateway text,p_valor integer)
returns text language sql set search_path='' as $$
 with mudou as (
  update ensaio_sinal.reserva r
  set versao=r.versao+1,
      estado=case p_acao when 'despachar' then 'despachada'
        when 'cancelar' then case when r.pago is null then 'cancelada_sem_pagamento' else 'aguarda_comprovacao' end
        else 'cancelada_estornada' end,
      tentativa=case when p_acao='cancelar' and r.pago is not null then p_tentativa else r.tentativa end,
      estornado=case when p_acao='conciliar' then r.sinal else r.estornado end
  where r.id=p_id and r.versao=p_v and p_agora>=0 and (
    (p_acao='despachar' and r.estado='aberta' and r.pago=r.sinal and p_agenda is true and p_agora<r.agenda_ate)
    or (p_acao='cancelar' and r.estado='aberta' and (
      (r.pago is null and p_gateway='encerrado_sem_pagamento') or
      (r.pago=r.sinal and p_antecedencia>=0 and p_agora<r.embarque_em and
        r.embarque_em-p_agora>=p_antecedencia and nullif(btrim(p_tentativa),'') is not null)))
    or (p_acao='conciliar' and r.estado='aguarda_comprovacao' and p_tentativa=r.tentativa
      and p_gateway='confirmado' and p_valor=r.sinal)
  )
  returning r.id,r.versao,r.estado
 ), auditou as (
   insert into ensaio_sinal.evento select id,versao,estado from mudou returning estado
 )
 select coalesce((select estado from auditou),'bloqueada_ou_reler')
$$;
