-- Arquiva o piloto comprovado sem substituir a prova ou marcar o saldo presencial.
begin;
alter table turiva_sinal_piloto.tentativa_real add column encerrada_confirmada_em timestamptz;
alter table turiva_sinal_piloto.tentativa_real add constraint tentativa_real_desfecho_exclusivo
  check (encerrada_sem_cobranca_em is null or encerrada_confirmada_em is null);
create unique index tentativa_real_uma_aberta_com_desfecho_idx on turiva_sinal_piloto.tentativa_real(unico)
  where encerrada_sem_cobranca_em is null and encerrada_confirmada_em is null;
drop index turiva_sinal_piloto.tentativa_real_uma_aberta_idx;
comment on column turiva_sinal_piloto.tentativa_real.encerrada_confirmada_em is 'Fechamento da janela do piloto já comprovado; não altera pagamento comercial nem prova original.';
commit;
