-- Teste com guia REAL da Taxa de Turismo: exclusivo do Admin e uma por vez.
-- O servidor cifra os dados e os arquivos antes de gravar; aqui só há texto
-- ilegível e um resumo mascarado. O robô nunca recebe acesso ao banco.
CREATE TABLE IF NOT EXISTS taxa_jeri.turiva_guia_real (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL,
  estado text NOT NULL DEFAULT 'aguardando_robo' CHECK (estado IN (
    'aguardando_robo','preenchendo','revisao','dados_liberados','enviando_dados','total','guia_liberada','gerando',
    'boleto','pago','concluido','conferir','parado','cancelado','apagado')),
  dados text,
  resumo jsonb NOT NULL DEFAULT '{}'::jsonb,
  portal jsonb NOT NULL DEFAULT '{}'::jsonb,
  motivo text,
  gerando_em timestamptz,          -- carimbo da única ordem de gerar; conta no limite para sempre
  visto_em timestamptz,            -- último sinal do robô nesta guia
  proxima_em timestamptz,          -- próxima conferência do pagamento
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now()
);
-- No máximo uma guia em andamento, garantido pelo banco.
CREATE UNIQUE INDEX IF NOT EXISTS turiva_guia_real_uma_ativa ON taxa_jeri.turiva_guia_real ((true))
  WHERE estado NOT IN ('concluido','parado','cancelado','apagado');
CREATE TABLE IF NOT EXISTS taxa_jeri.turiva_guia_real_arquivos (
  guia_id uuid NOT NULL REFERENCES taxa_jeri.turiva_guia_real(id) ON DELETE CASCADE,
  tipo text NOT NULL CHECK (tipo IN ('revisao','total','resultado','parada','boleto','voucher')),
  conteudo text NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (guia_id,tipo)
);
CREATE TABLE IF NOT EXISTS taxa_jeri.turiva_guia_real_robo (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  visto_em timestamptz
);
INSERT INTO taxa_jeri.turiva_guia_real_robo(singleton) VALUES(true) ON CONFLICT DO NOTHING;
ALTER TABLE taxa_jeri.turiva_guia_real ENABLE ROW LEVEL SECURITY;
ALTER TABLE taxa_jeri.turiva_guia_real_arquivos ENABLE ROW LEVEL SECURITY;
ALTER TABLE taxa_jeri.turiva_guia_real_robo ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON taxa_jeri.turiva_guia_real,taxa_jeri.turiva_guia_real_arquivos,taxa_jeri.turiva_guia_real_robo FROM PUBLIC,anon,authenticated,service_role;

-- Prazos. Robô mudo antes de gerar = parado (nada foi gerado). Robô mudo depois
-- da ordem de gerar = conferir: pode existir guia, então nunca se repete sozinho.
CREATE OR REPLACE FUNCTION public.turiva_guia_real_prazos()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  UPDATE taxa_jeri.turiva_guia_real SET estado='conferir',motivo='O robô parou logo depois da ordem de gerar. Confira se a guia existe antes de qualquer novo pedido.',proxima_em=now(),atualizado_em=now()
    WHERE estado='gerando' AND visto_em<now()-interval '4 minutes';
  UPDATE taxa_jeri.turiva_guia_real SET estado='parado',motivo='O robô parou de responder. Nenhuma guia foi gerada.',atualizado_em=now()
    WHERE estado IN ('preenchendo','revisao','dados_liberados','enviando_dados','total','guia_liberada') AND visto_em<now()-interval '4 minutes';
  -- Sem guia: os dados pessoais somem em 24 horas.
  UPDATE taxa_jeri.turiva_guia_real SET estado='apagado',dados=NULL,resumo='{}'::jsonb,portal='{}'::jsonb,motivo=NULL,atualizado_em=now()
    WHERE (estado IN ('parado','cancelado','aguardando_robo') AND atualizado_em<now()-interval '24 hours')
       OR (estado IN ('boleto','pago','conferir','concluido') AND criado_em<now()-interval '30 days');
  DELETE FROM taxa_jeri.turiva_guia_real_arquivos a USING taxa_jeri.turiva_guia_real g WHERE g.id=a.guia_id AND g.estado='apagado';
END $$;

CREATE OR REPLACE FUNCTION public.turiva_guia_real_admin(p_actor uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.users WHERE id=p_actor AND is_active=true AND user_type::text='admin')
  THEN RAISE EXCEPTION 'GUIA_FORBIDDEN' USING ERRCODE='42501'; END IF;
  PERFORM public.turiva_guia_real_prazos();
END $$;

CREATE OR REPLACE FUNCTION public.turiva_guia_real_ver(p_actor uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM public.turiva_guia_real_admin(p_actor);
  RETURN jsonb_build_object(
    'robo_visto_em',(SELECT visto_em FROM taxa_jeri.turiva_guia_real_robo),
    'geradas',(SELECT count(*) FROM taxa_jeri.turiva_guia_real WHERE gerando_em IS NOT NULL),
    'guia',(SELECT jsonb_build_object('id',g.id,'estado',g.estado,'resumo',g.resumo,'portal',g.portal,'motivo',g.motivo,'criado_em',g.criado_em,
        'atualizado_em',g.atualizado_em,'proxima_em',g.proxima_em,'gerou',g.gerando_em IS NOT NULL,'tem_dados',g.dados IS NOT NULL,
        'arquivos',COALESCE((SELECT jsonb_agg(a.tipo) FROM taxa_jeri.turiva_guia_real_arquivos a WHERE a.guia_id=g.id),'[]'::jsonb))
      FROM taxa_jeri.turiva_guia_real g WHERE g.estado NOT IN ('apagado','cancelado') ORDER BY g.criado_em DESC LIMIT 1));
END $$;

CREATE OR REPLACE FUNCTION public.turiva_guia_real_criar(p_actor uuid,p_id uuid,p_dados text,p_resumo jsonb,p_max integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM public.turiva_guia_real_admin(p_actor);
  IF p_id IS NULL OR length(coalesce(p_dados,'')) NOT BETWEEN 40 AND 20000 OR jsonb_typeof(p_resumo) IS DISTINCT FROM 'object'
  THEN RAISE EXCEPTION 'GUIA_INVALID' USING ERRCODE='22023'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('turiva-guia-real'));
  IF (SELECT count(*) FROM taxa_jeri.turiva_guia_real WHERE gerando_em IS NOT NULL)>=greatest(coalesce(p_max,1),0)
  THEN RAISE EXCEPTION 'GUIA_LIMITE' USING ERRCODE='P0001'; END IF;
  -- Um pedido parado que nunca gerou guia dá lugar ao novo.
  UPDATE taxa_jeri.turiva_guia_real SET estado='apagado',dados=NULL,resumo='{}'::jsonb,portal='{}'::jsonb,motivo=NULL,atualizado_em=now() WHERE estado IN ('parado','cancelado') AND gerando_em IS NULL;
  PERFORM public.turiva_guia_real_prazos();
  INSERT INTO taxa_jeri.turiva_guia_real(id,user_id,dados,resumo) VALUES(p_id,p_actor,p_dados,p_resumo);
END $$;

CREATE OR REPLACE FUNCTION public.turiva_guia_real_decidir(p_actor uuid,p_id uuid,p_acao text,p_max integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g taxa_jeri.turiva_guia_real%ROWTYPE;
BEGIN
  PERFORM public.turiva_guia_real_admin(p_actor);
  SELECT * INTO g FROM taxa_jeri.turiva_guia_real WHERE id=p_id FOR UPDATE;
  IF NOT FOUND OR g.estado='apagado' THEN RAISE EXCEPTION 'GUIA_NOT_FOUND' USING ERRCODE='P0002'; END IF;
  IF p_acao='liberar_dados' AND g.estado='revisao' THEN
    UPDATE taxa_jeri.turiva_guia_real SET estado='dados_liberados',atualizado_em=now() WHERE id=p_id;
  ELSIF p_acao='liberar_guia' AND g.estado='total' THEN
    IF (SELECT count(*) FROM taxa_jeri.turiva_guia_real WHERE gerando_em IS NOT NULL)>=greatest(coalesce(p_max,1),0)
    THEN RAISE EXCEPTION 'GUIA_LIMITE' USING ERRCODE='P0001'; END IF;
    UPDATE taxa_jeri.turiva_guia_real SET estado='guia_liberada',atualizado_em=now() WHERE id=p_id;
  ELSIF p_acao='cancelar' AND g.estado IN ('aguardando_robo','preenchendo','revisao','dados_liberados','total','parado') AND g.gerando_em IS NULL THEN
    UPDATE taxa_jeri.turiva_guia_real SET estado='cancelado',dados=NULL,resumo='{}'::jsonb,portal='{}'::jsonb,motivo=NULL,atualizado_em=now() WHERE id=p_id;
    DELETE FROM taxa_jeri.turiva_guia_real_arquivos WHERE guia_id=p_id;
  ELSIF p_acao='tentar_de_novo' AND g.estado='parado' AND g.gerando_em IS NULL AND g.dados IS NOT NULL THEN
    DELETE FROM taxa_jeri.turiva_guia_real_arquivos WHERE guia_id=p_id;
    UPDATE taxa_jeri.turiva_guia_real SET estado='aguardando_robo',portal='{}'::jsonb,motivo=NULL,visto_em=NULL,atualizado_em=now() WHERE id=p_id;
  ELSIF p_acao='conferir_agora' AND g.estado IN ('boleto','pago','conferir') THEN
    UPDATE taxa_jeri.turiva_guia_real SET proxima_em=now() WHERE id=p_id;
  ELSIF p_acao='apagar' AND g.estado IN ('boleto','pago','conferir','concluido','parado') THEN
    -- Some com dados e arquivos; a linha vazia fica para o limite continuar valendo.
    UPDATE taxa_jeri.turiva_guia_real SET estado='apagado',dados=NULL,resumo='{}'::jsonb,portal='{}'::jsonb,motivo=NULL,atualizado_em=now() WHERE id=p_id;
    DELETE FROM taxa_jeri.turiva_guia_real_arquivos WHERE guia_id=p_id;
  ELSE RAISE EXCEPTION 'GUIA_ETAPA' USING ERRCODE='23505'; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.turiva_guia_real_arquivo(p_actor uuid,p_id uuid,p_tipo text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM public.turiva_guia_real_admin(p_actor);
  RETURN (SELECT conteudo FROM taxa_jeri.turiva_guia_real_arquivos WHERE guia_id=p_id AND tipo=p_tipo);
END $$;

-- Porta única do robô. Cada permissão (dados, guia) só pode ser usada uma vez.
CREATE OR REPLACE FUNCTION public.turiva_guia_real_robo(p_acao text,p_id uuid DEFAULT NULL,p_args jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g taxa_jeri.turiva_guia_real%ROWTYPE; para text; f record; idade interval;
BEGIN
  PERFORM public.turiva_guia_real_prazos();
  UPDATE taxa_jeri.turiva_guia_real_robo SET visto_em=now() WHERE singleton;
  IF p_acao='proximo' THEN
    UPDATE taxa_jeri.turiva_guia_real SET estado='preenchendo',visto_em=now(),atualizado_em=now()
      WHERE id=(SELECT id FROM taxa_jeri.turiva_guia_real WHERE estado='aguardando_robo' ORDER BY criado_em LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING * INTO g;
    IF FOUND THEN RETURN jsonb_build_object('id',g.id,'etapa','preencher','dados',g.dados); END IF;
    -- Conferir o pagamento é só leitura no portal: 30 em 30 min no 1º dia, depois 3 em 3 h, até 20 dias.
    SELECT * INTO g FROM taxa_jeri.turiva_guia_real WHERE estado IN ('boleto','pago','conferir') AND proxima_em<=now() AND dados IS NOT NULL LIMIT 1 FOR UPDATE SKIP LOCKED;
    IF NOT FOUND THEN RETURN NULL; END IF;
    idade:=now()-g.criado_em;
    UPDATE taxa_jeri.turiva_guia_real SET visto_em=now(),proxima_em=CASE WHEN idade>interval '20 days' THEN NULL WHEN idade>interval '1 day' THEN now()+interval '3 hours' ELSE now()+interval '30 minutes' END WHERE id=g.id;
    RETURN jsonb_build_object('id',g.id,'etapa','acompanhar','dados',g.dados,'portal',g.portal,'estado',g.estado,
      'arquivos',COALESCE((SELECT jsonb_agg(a.tipo) FROM taxa_jeri.turiva_guia_real_arquivos a WHERE a.guia_id=g.id),'[]'::jsonb));
  END IF;
  SELECT * INTO g FROM taxa_jeri.turiva_guia_real WHERE id=p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'GUIA_NOT_FOUND' USING ERRCODE='P0002'; END IF;
  IF p_acao='pulso' THEN
    UPDATE taxa_jeri.turiva_guia_real SET visto_em=now() WHERE id=p_id;
    RETURN jsonb_build_object('estado',g.estado);
  ELSIF p_acao='permissao' THEN
    IF p_args->>'etapa'='dados' AND g.estado='dados_liberados' THEN para:='enviando_dados';
    ELSIF p_args->>'etapa'='guia' AND g.estado='guia_liberada' AND g.gerando_em IS NULL THEN para:='gerando';
    ELSE RAISE EXCEPTION 'GUIA_ETAPA' USING ERRCODE='23505'; END IF;
    UPDATE taxa_jeri.turiva_guia_real SET estado=para,visto_em=now(),atualizado_em=now(),gerando_em=CASE WHEN para='gerando' THEN now() ELSE gerando_em END,
      portal=portal||coalesce(p_args->'portal','{}'::jsonb) WHERE id=p_id;
    RETURN jsonb_build_object('ok',true);
  ELSIF p_acao='progresso' THEN
    para:=p_args->>'para';
    IF NOT coalesce((para='revisao' AND g.estado='preenchendo') OR (para='total' AND g.estado='enviando_dados')
      OR (para='boleto' AND g.estado IN ('gerando','conferir','boleto')) OR (para='conferir' AND g.estado IN ('gerando','conferir'))
      OR (para='pago' AND g.estado IN ('boleto','pago')) OR (para='concluido' AND g.estado IN ('boleto','pago'))
      OR (para='parado' AND g.gerando_em IS NULL AND g.estado IN ('preenchendo','revisao','dados_liberados','enviando_dados','total','guia_liberada')),false)
    THEN RAISE EXCEPTION 'GUIA_ETAPA' USING ERRCODE='23505'; END IF;
    FOR f IN SELECT key,value FROM jsonb_each_text(coalesce(p_args->'arquivos','{}'::jsonb)) LOOP
      INSERT INTO taxa_jeri.turiva_guia_real_arquivos(guia_id,tipo,conteudo) VALUES(p_id,f.key,f.value)
        ON CONFLICT(guia_id,tipo) DO UPDATE SET conteudo=excluded.conteudo,criado_em=now();
    END LOOP;
    IF para='concluido' AND NOT EXISTS(SELECT 1 FROM taxa_jeri.turiva_guia_real_arquivos WHERE guia_id=p_id AND tipo='voucher')
    THEN RAISE EXCEPTION 'GUIA_ETAPA' USING ERRCODE='23505'; END IF;
    UPDATE taxa_jeri.turiva_guia_real SET estado=para,visto_em=now(),atualizado_em=now(),motivo=left(p_args->>'motivo',400),
      portal=portal||coalesce(p_args->'portal','{}'::jsonb),
      dados=CASE WHEN para='concluido' THEN NULL WHEN p_args ? 'dados' THEN p_args->>'dados' ELSE dados END,
      proxima_em=CASE WHEN para IN ('boleto','conferir') AND proxima_em IS NULL THEN now()+interval '10 minutes' WHEN para='concluido' THEN NULL ELSE proxima_em END WHERE id=p_id;
    RETURN jsonb_build_object('ok',true);
  END IF;
  RAISE EXCEPTION 'GUIA_INVALID' USING ERRCODE='22023';
END $$;

REVOKE ALL ON FUNCTION public.turiva_guia_real_prazos(),public.turiva_guia_real_admin(uuid),public.turiva_guia_real_ver(uuid),public.turiva_guia_real_criar(uuid,uuid,text,jsonb,integer),public.turiva_guia_real_decidir(uuid,uuid,text,integer),public.turiva_guia_real_arquivo(uuid,uuid,text),public.turiva_guia_real_robo(text,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.turiva_guia_real_ver(uuid),public.turiva_guia_real_criar(uuid,uuid,text,jsonb,integer),public.turiva_guia_real_decidir(uuid,uuid,text,integer),public.turiva_guia_real_arquivo(uuid,uuid,text),public.turiva_guia_real_robo(text,uuid,jsonb) TO service_role;

-- Limpeza mesmo com o servidor dormindo, quando o agendador já existe no banco.
DO $$ BEGIN
  IF to_regprocedure('cron.schedule(text,text,text)') IS NOT NULL THEN
    EXECUTE 'SELECT cron.schedule($1,$2,$3)' USING 'turiva-guia-real-prazos','7,37 * * * *','SELECT public.turiva_guia_real_prazos()';
  END IF;
END $$;
NOTIFY pgrst, 'reload schema';
