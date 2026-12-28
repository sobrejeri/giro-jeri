BEGIN;
-- Fonte: IBGE Municípios Defrontantes com o Mar 2024.
-- https://geoftp.ibge.gov.br/organizacao_do_territorio/estrutura_territorial/municipios_defrontantes_com_o_mar/2024/Municipios_Defrontantes_com_o_Mar_2024.ods
-- 156 códigos de municípios dos nove estados do Nordeste. Coordenadas da base
-- de municípios da plataforma (centro aproximado), preservando regiões legadas.
ALTER TABLE public.regions ADD COLUMN IF NOT EXISTS catalog_only boolean NOT NULL DEFAULT false;
DO $$
DECLARE c record; r public.regions%ROWTYPE;
BEGIN
 FOR c IN SELECT * FROM (VALUES
('2100204','Alcântara','MA','Maranhão','alcantara',-2.39574,-44.4062,'America/Fortaleza'),
('2100832','Apicum-Açu','MA','Maranhão','apicum-acu',-1.45862,-45.0864,'America/Fortaleza'),
('2100907','Araioses','MA','Maranhão','araioses',-2.89091,-41.905,'America/Fortaleza'),
('2101103','Axixá','MA','Maranhão','axixa',-2.83939,-44.062,'America/Fortaleza'),
('2101251','Bacabeira','MA','Maranhão','bacabeira',-2.96452,-44.3164,'America/Fortaleza'),
('2101301','Bacuri','MA','Maranhão','bacuri',-1.6965,-45.1328,'America/Fortaleza'),
('2101350','Bacurituba','MA','Maranhão','bacurituba',-2.71,-44.7329,'America/Fortaleza'),
('2101707','Barreirinhas','MA','Maranhão','barreirinhas',-2.75863,-42.8232,'America/Fortaleza'),
('2101905','Bequimão','MA','Maranhão','bequimao',-2.44162,-44.7842,'America/Fortaleza'),
('2102408','Cajapió','MA','Maranhão','cajapio',-2.87326,-44.6741,'America/Fortaleza'),
('2102606','Cândido Mendes','MA','Maranhão','candido-mendes',-1.43265,-45.7161,'America/Fortaleza'),
('2102903','Carutapera','MA','Maranhão','carutapera',-1.19696,-46.0085,'America/Fortaleza'),
('2103109','Cedral','MA','Maranhão','cedral',-2.00027,-44.5281,'America/Fortaleza'),
('2103703','Cururupu','MA','Maranhão','cururupu',-1.81475,-44.8644,'America/Fortaleza'),
('2104305','Godofredo Viana','MA','Maranhão','godofredo-viana',-1.40259,-45.7795,'America/Fortaleza'),
('2104909','Guimarães','MA','Maranhão','guimaraes',-2.12755,-44.602,'America/Fortaleza'),
('2105005','Humberto de Campos','MA','Maranhão','humberto-de-campos',-2.59828,-43.4649,'America/Fortaleza'),
('2105104','Icatu','MA','Maranhão','icatu',-2.77206,-44.0501,'America/Fortaleza'),
('2106201','Luís Domingues','MA','Maranhão','luis-domingues',-1.27492,-45.867,'America/Fortaleza'),
('2107506','Paço do Lumiar','MA','Maranhão','paco-do-lumiar',-2.51657,-44.1019,'America/Fortaleza'),
('2108058','Paulino Neves','MA','Maranhão','paulino-neves',-2.72094,-42.5258,'America/Fortaleza'),
('2109056','Porto Rico do Maranhão','MA','Maranhão','porto-rico-do-maranhao',-1.85925,-44.5842,'America/Fortaleza'),
('2109403','Primeira Cruz','MA','Maranhão','primeira-cruz',-2.50568,-43.4232,'America/Fortaleza'),
('2109452','Raposa','MA','Maranhão','raposa',-2.4254,-44.0973,'America/Fortaleza'),
('2109601','Rosário','MA','Maranhão','rosario',-2.93444,-44.2531,'America/Fortaleza'),
('2110203','Santa Rita','MA','Maranhão','santa-rita',-3.14241,-44.3211,'America/Fortaleza'),
('2110278','Santo Amaro do Maranhão','MA','Maranhão','santo-amaro-do-maranhao',-2.50068,-43.238,'America/Fortaleza'),
('2111003','São João Batista','MA','Maranhão','sao-joao-batista',-2.95398,-44.7953,'America/Fortaleza'),
('2111201','São José de Ribamar','MA','Maranhão','sao-jose-de-ribamar',-2.54704,-44.0597,'America/Fortaleza'),
('2111300','São Luís','MA','Maranhão','sao-luis',-2.53874,-44.2825,'America/Fortaleza'),
('2111789','Serrano do Maranhão','MA','Maranhão','serrano-do-maranhao',-1.85229,-45.1207,'America/Fortaleza'),
('2112407','Turiaçu','MA','Maranhão','turiacu',-1.65893,-45.3798,'America/Fortaleza'),
('2112506','Tutóia','MA','Maranhão','tutoia',-2.76141,-42.2755,'America/Fortaleza'),
('2202083','Cajueiro da Praia','PI','Piauí','cajueiro-da-praia',-2.93111,-41.3408,'America/Fortaleza'),
('2204659','Ilha Grande','PI','Piauí','ilha-grande',-2.85774,-41.8186,'America/Fortaleza'),
('2205706','Luís Correia','PI','Piauí','luis-correia',-2.88438,-41.6641,'America/Fortaleza'),
('2207702','Parnaíba','PI','Piauí','parnaiba',-2.90585,-41.7754,'America/Fortaleza'),
('2300200','Acaraú','CE','Ceará','acarau',-2.88769,-40.1183,'America/Fortaleza'),
('2300754','Amontada','CE','Ceará','amontada',-3.36017,-39.8288,'America/Fortaleza'),
('2301000','Aquiraz','CE','Ceará','aquiraz',-3.89929,-38.3896,'America/Fortaleza'),
('2301109','Aracati','CE','Ceará','aracati',-4.55826,-37.7679,'America/Fortaleza'),
('2302057','Barroquinha','CE','Ceará','barroquinha',-3.02051,-41.1358,'America/Fortaleza'),
('2302206','Beberibe','CE','Ceará','beberibe',-4.17741,-38.1271,'America/Fortaleza'),
('2302602','Camocim','CE','Ceará','camocim',-2.9005,-40.8544,'America/Fortaleza'),
('2303501','Cascavel','CE','Ceará','cascavel',-4.12967,-38.2412,'America/Fortaleza'),
('2303709','Caucaia','CE','Ceará','caucaia',-3.72797,-38.6619,'America/Fortaleza'),
('2304251','Cruz','CE','Ceará','cruz',-2.91813,-40.176,'America/Fortaleza'),
('2304400','Fortaleza','CE','Ceará','fortaleza',-3.71664,-38.5423,'America/Fortaleza'),
('2304459','Fortim','CE','Ceará','fortim',-4.45126,-37.7981,'America/Fortaleza'),
('2305357','Icapuí','CE','Ceará','icapui',-4.71206,-37.3531,'America/Fortaleza'),
('2306405','Itapipoca','CE','Ceará','itapipoca',-3.49933,-39.5836,'America/Fortaleza'),
('2306553','Itarema','CE','Ceará','itarema',-2.9248,-39.9167,'America/Fortaleza'),
('2307254','Jijoca de Jericoacoara','CE','Ceará','jijoca-de-jericoacoara',-2.79331,-40.5127,'America/Fortaleza'),
('2310209','Paracuru','CE','Ceará','paracuru',-3.41436,-39.03,'America/Fortaleza'),
('2310258','Paraipaba','CE','Ceará','paraipaba',-3.43799,-39.1479,'America/Fortaleza'),
('2312403','São Gonçalo do Amarante','CE','Ceará','sao-goncalo-do-amarante',-3.60515,-38.9726,'America/Fortaleza'),
('2313500','Trairi','CE','Ceará','trairi',-3.26932,-39.2681,'America/Fortaleza'),
('2401107','Areia Branca','RN','Rio Grande do Norte','areia-branca',-4.95254,-37.1252,'America/Fortaleza'),
('2401404','Baía Formosa','RN','Rio Grande do Norte','baia-formosa',-6.37161,-35.0033,'America/Fortaleza'),
('2401859','Caiçara do Norte','RN','Rio Grande do Norte','caicara-do-norte',-5.07091,-36.0717,'America/Fortaleza'),
('2402204','Canguaretama','RN','Rio Grande do Norte','canguaretama',-6.37193,-35.1281,'America/Fortaleza'),
('2402600','Ceará-Mirim','RN','Rio Grande do Norte','ceara-mirim',-5.64323,-35.4247,'America/Fortaleza'),
('2403251','Parnamirim','RN','Rio Grande do Norte','parnamirim',-5.91116,-35.271,'America/Fortaleza'),
('2403608','Extremoz','RN','Rio Grande do Norte','extremoz',-5.70143,-35.3048,'America/Fortaleza'),
('2404101','Galinhos','RN','Rio Grande do Norte','galinhos',-5.0909,-36.2754,'America/Fortaleza'),
('2404408','Grossos','RN','Rio Grande do Norte','grossos',-4.98068,-37.1621,'America/Fortaleza'),
('2404507','Guamaré','RN','Rio Grande do Norte','guamare',-5.10619,-36.3222,'America/Fortaleza'),
('2407203','Macau','RN','Rio Grande do Norte','macau',-5.10795,-36.6318,'America/Fortaleza'),
('2407500','Maxaranguape','RN','Rio Grande do Norte','maxaranguape',-5.52181,-35.2631,'America/Fortaleza'),
('2408102','Natal','RN','Rio Grande do Norte','natal',-5.79357,-35.1986,'America/Fortaleza'),
('2408201','Nísia Floresta','RN','Rio Grande do Norte','nisia-floresta',-6.09329,-35.1991,'America/Fortaleza'),
('2408953','Rio do Fogo','RN','Rio Grande do Norte','rio-do-fogo',-5.2765,-35.3794,'America/Fortaleza'),
('2409506','Pedra Grande','RN','Rio Grande do Norte','pedra-grande',-5.14988,-35.876,'America/Fortaleza'),
('2410256','Porto do Mangue','RN','Rio Grande do Norte','porto-do-mangue',-5.05441,-36.7887,'America/Fortaleza'),
('2411056','Tibau','RN','Rio Grande do Norte','tibau',-4.83729,-37.2554,'America/Fortaleza'),
('2411601','São Bento do Norte','RN','Rio Grande do Norte','sao-bento-do-norte',-5.09259,-35.9587,'America/Fortaleza'),
('2412559','São Miguel do Gostoso','RN','Rio Grande do Norte','sao-miguel-do-gostoso',-5.12302,-35.6354,'America/Fortaleza'),
('2413201','Senador Georgino Avelino','RN','Rio Grande do Norte','senador-georgino-avelino',-6.1576,-35.1299,'America/Fortaleza'),
('2414209','Tibau do Sul','RN','Rio Grande do Norte','tibau-do-sul',-6.19176,-35.0866,'America/Fortaleza'),
('2414407','Touros','RN','Rio Grande do Norte','touros',-5.20182,-35.4621,'America/Fortaleza'),
('2501401','Baía da Traição','PB','Paraíba','baia-da-traicao',-6.69209,-34.9381,'America/Fortaleza'),
('2503209','Cabedelo','PB','Paraíba','cabedelo',-6.98731,-34.8284,'America/Fortaleza'),
('2504603','Conde','PB','Paraíba','conde',-7.25746,-34.8999,'America/Fortaleza'),
('2507507','João Pessoa','PB','Paraíba','joao-pessoa',-7.11509,-34.8641,'America/Fortaleza'),
('2508604','Lucena','PB','Paraíba','lucena',-6.90258,-34.8748,'America/Fortaleza'),
('2509057','Marcação','PB','Paraíba','marcacao',-6.76535,-35.0087,'America/Fortaleza'),
('2509305','Mataraca','PB','Paraíba','mataraca',-6.59673,-35.0531,'America/Fortaleza'),
('2511905','Pitimbu','PB','Paraíba','pitimbu',-7.4664,-34.8151,'America/Fortaleza'),
('2512903','Rio Tinto','PB','Paraíba','rio-tinto',-6.80383,-35.0776,'America/Fortaleza'),
('2513703','Santa Rita','PB','Paraíba','santa-rita',-7.11724,-34.9753,'America/Fortaleza'),
('2601409','Barreiros','PE','Pernambuco','barreiros',-8.81605,-35.1832,'America/Recife'),
('2602902','Cabo de Santo Agostinho','PE','Pernambuco','cabo-de-santo-agostinho',-8.28218,-35.0253,'America/Recife'),
('2605459','Fernando de Noronha','PE','Pernambuco','fernando-de-noronha',-3.8396,-32.4107,'America/Noronha'),
('2606200','Goiana','PE','Pernambuco','goiana',-7.5606,-34.9959,'America/Recife'),
('2606804','Igarassu','PE','Pernambuco','igarassu',-7.82881,-34.9013,'America/Recife'),
('2607208','Ipojuca','PE','Pernambuco','ipojuca',-8.39303,-35.0609,'America/Recife'),
('2607604','Ilha de Itamaracá','PE','Pernambuco','ilha-de-itamaraca',-7.74766,-34.8303,'America/Recife'),
('2607901','Jaboatão dos Guararapes','PE','Pernambuco','jaboatao-dos-guararapes',-8.11298,-35.015,'America/Recife'),
('2609600','Olinda','PE','Pernambuco','olinda',-8.01017,-34.8545,'America/Recife'),
('2610707','Paulista','PE','Pernambuco','paulista',-7.93401,-34.8684,'America/Recife'),
('2611606','Recife','PE','Pernambuco','recife',-8.04666,-34.8771,'America/Recife'),
('2613404','São José da Coroa Grande','PE','Pernambuco','sao-jose-da-coroa-grande',-8.88937,-35.1515,'America/Recife'),
('2614204','Sirinhaém','PE','Pernambuco','sirinhaem',-8.58778,-35.1126,'America/Recife'),
('2614857','Tamandaré','PE','Pernambuco','tamandare',-8.75665,-35.1033,'America/Recife'),
('2700508','Barra de Santo Antônio','AL','Alagoas','barra-de-santo-antonio',-9.4023,-35.5101,'America/Maceio'),
('2700607','Barra de São Miguel','AL','Alagoas','barra-de-sao-miguel',-9.83842,-35.9057,'America/Maceio'),
('2702306','Coruripe','AL','Alagoas','coruripe',-10.1276,-36.1717,'America/Maceio'),
('2702702','Feliz Deserto','AL','Alagoas','feliz-deserto',-10.2935,-36.3028,'America/Maceio'),
('2703601','Japaratinga','AL','Alagoas','japaratinga',-9.08746,-35.2634,'America/Maceio'),
('2703759','Jequiá da Praia','AL','Alagoas','jequia-da-praia',-10.0133,-36.0142,'America/Maceio'),
('2704302','Maceió','AL','Alagoas','maceio',-9.66599,-35.735,'America/Maceio'),
('2704500','Maragogi','AL','Alagoas','maragogi',-9.00744,-35.2267,'America/Maceio'),
('2704708','Marechal Deodoro','AL','Alagoas','marechal-deodoro',-9.70971,-35.8967,'America/Maceio'),
('2706448','Paripueira','AL','Alagoas','paripueira',-9.46313,-35.552,'America/Maceio'),
('2706505','Passo de Camaragibe','AL','Alagoas','passo-de-camaragibe',-9.24511,-35.4745,'America/Maceio'),
('2706802','Piaçabuçu','AL','Alagoas','piacabucu',-10.406,-36.434,'America/Maceio'),
('2707404','Porto de Pedras','AL','Alagoas','porto-de-pedras',-9.16006,-35.3049,'America/Maceio'),
('2707800','Roteiro','AL','Alagoas','roteiro',-9.83503,-35.9782,'America/Maceio'),
('2708709','São Miguel dos Milagres','AL','Alagoas','sao-miguel-dos-milagres',-9.26493,-35.3763,'America/Maceio'),
('2800308','Aracaju','SE','Sergipe','aracaju',-10.9091,-37.0677,'America/Maceio'),
('2800605','Barra dos Coqueiros','SE','Sergipe','barra-dos-coqueiros',-10.8996,-37.0323,'America/Maceio'),
('2800704','Brejo Grande','SE','Sergipe','brejo-grande',-10.4297,-36.4611,'America/Maceio'),
('2802106','Estância','SE','Sergipe','estancia',-11.2659,-37.4484,'America/Maceio'),
('2803203','Itaporanga d''Ajuda','SE','Sergipe','itaporanga-d-ajuda',-10.99,-37.3078,'America/Maceio'),
('2804904','Pacatuba','SE','Sergipe','pacatuba',-10.4538,-36.6531,'America/Maceio'),
('2805307','Pirambu','SE','Sergipe','pirambu',-10.7215,-36.8544,'America/Maceio'),
('2900801','Alcobaça','BA','Bahia','alcobaca',-17.5195,-39.2036,'America/Bahia'),
('2903409','Belmonte','BA','Bahia','belmonte',-15.8608,-38.8758,'America/Bahia'),
('2905404','Cairu','BA','Bahia','cairu',-13.4904,-39.0465,'America/Bahia'),
('2905701','Camaçari','BA','Bahia','camacari',-12.6996,-38.3263,'America/Bahia'),
('2905800','Camamu','BA','Bahia','camamu',-13.9398,-39.1071,'America/Bahia'),
('2906303','Canavieiras','BA','Bahia','canavieiras',-15.6722,-38.9536,'America/Bahia'),
('2906907','Caravelas','BA','Bahia','caravelas',-17.7268,-39.2597,'America/Bahia'),
('2908606','Conde','BA','Bahia','conde',-11.8179,-37.6131,'America/Bahia'),
('2910503','Entre Rios','BA','Bahia','entre-rios',-11.9392,-38.0871,'America/Bahia'),
('2910602','Esplanada','BA','Bahia','esplanada',-11.7942,-37.9432,'America/Bahia'),
('2913457','Igrapiúna','BA','Bahia','igrapiuna',-13.8295,-39.1361,'America/Bahia'),
('2913606','Ilhéus','BA','Bahia','ilheus',-14.793,-39.046,'America/Bahia'),
('2914901','Itacaré','BA','Bahia','itacare',-14.2784,-38.9959,'America/Bahia'),
('2917300','Ituberá','BA','Bahia','itubera',-13.7249,-39.1481,'America/Bahia'),
('2917805','Jaguaripe','BA','Bahia','jaguaripe',-13.1109,-38.8939,'America/Bahia'),
('2917904','Jandaíra','BA','Bahia','jandaira',-11.5616,-37.7853,'America/Bahia'),
('2919207','Lauro de Freitas','BA','Bahia','lauro-de-freitas',-12.8978,-38.321,'America/Bahia'),
('2920700','Maraú','BA','Bahia','marau',-14.1035,-39.0137,'America/Bahia'),
('2921005','Mata de São João','BA','Bahia','mata-de-sao-joao',-12.5307,-38.3009,'America/Bahia'),
('2922003','Mucuri','BA','Bahia','mucuri',-18.0754,-39.5565,'America/Bahia'),
('2922607','Nilo Peçanha','BA','Bahia','nilo-pecanha',-13.604,-39.1091,'America/Bahia'),
('2923001','Nova Viçosa','BA','Bahia','nova-vicosa',-17.8926,-39.3743,'America/Bahia'),
('2925303','Porto Seguro','BA','Bahia','porto-seguro',-16.4435,-39.0643,'America/Bahia'),
('2925501','Prado','BA','Bahia','prado',-17.3364,-39.2227,'America/Bahia'),
('2927408','Salvador','BA','Bahia','salvador',-12.9718,-38.5011,'America/Bahia'),
('2927705','Santa Cruz Cabrália','BA','Bahia','santa-cruz-cabralia',-16.2825,-39.0295,'America/Bahia'),
('2932507','Una','BA','Bahia','una',-15.2791,-39.0765,'America/Bahia'),
('2932705','Uruçuca','BA','Bahia','urucuca',-14.5963,-39.2851,'America/Bahia'),
('2932903','Valença','BA','Bahia','valenca',-13.3669,-39.073,'America/Bahia'),
('2933208','Vera Cruz','BA','Bahia','vera-cruz',-12.9568,-38.6153,'America/Bahia')
 ) AS m(code,nome,uf,estado,slug_base,lat,lon,tz)
 LOOP
  PERFORM pg_advisory_xact_lock(hashtextextended('turiva-regiao:'||c.slug_base||'-'||lower(c.uf),0));
  SELECT * INTO r FROM public.regions z WHERE z.ibge_code=c.code
    OR (z.ibge_code IS NULL AND (z.slug=c.slug_base||'-'||lower(c.uf) OR
      (z.slug=c.slug_base AND (lower(coalesce(z.state,''))=lower(c.estado) OR
       (z.center_latitude BETWEEN c.lat-0.20 AND c.lat+0.20 AND z.center_longitude BETWEEN c.lon-0.20 AND c.lon+0.20)))))
  ORDER BY (z.ibge_code=c.code) DESC NULLS LAST, (z.slug=c.slug_base||'-'||lower(c.uf)) DESC LIMIT 1;
  IF FOUND THEN
    UPDATE public.regions SET ibge_code=coalesce(ibge_code,c.code),city=coalesce(city,c.nome),state=coalesce(state,c.estado) WHERE id=r.id;
  ELSE
    INSERT INTO public.regions(name,slug,city,state,country,timezone,currency,center_latitude,center_longitude,service_radius_km,is_active,sort_order,ibge_code,catalog_only)
    VALUES(c.nome,c.slug_base||'-'||lower(c.uf),c.nome,c.estado,'Brasil',c.tz,'BRL',c.lat,c.lon,50,c.tz<>'America/Noronha',
      (SELECT coalesce(max(sort_order),0)+1 FROM public.regions),c.code,true);
  END IF;
 END LOOP;
END $$;
-- Regiões legadas já verificadas no Ceará; preserva nomes, IDs e coordenadas.
UPDATE public.regions SET state='Ceará'
WHERE state IS NULL AND slug IN ('cruz','jijoca-de-jericoacoara','bela-cruz') AND center_latitude BETWEEN -3.3 AND -2.6 AND center_longitude BETWEEN -41 AND -39.8;
-- Catálogo sem prestador é invisível ao turista. Apenas a API consulta este
-- conjunto; uma região antiga permanece visível independente do catálogo.
CREATE OR REPLACE FUNCTION public.turiva_regioes_litoral_vitrine()
RETURNS TABLE(region_id uuid) LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $$
 SELECT r.id FROM public.regions r WHERE r.catalog_only AND r.is_active AND
 (
  EXISTS (SELECT 1 FROM public.tours t WHERE t.is_active AND (
   (t.owner_operator_id IS NULL AND EXISTS(SELECT 1 FROM public.categories c WHERE c.is_active AND r.id=ANY(c.region_ids) AND (c.id=t.category_id OR c.id=ANY(t.category_ids))))
   OR (t.approval_status='approved' AND (r.id=t.region_id OR r.id=ANY(t.region_ids)) AND EXISTS(SELECT 1 FROM public.users u WHERE u.id=t.owner_operator_id AND u.is_active AND u.user_type='operator' AND r.id=ANY(u.region_ids)))
  ))
  OR EXISTS (SELECT 1 FROM public.transfers t WHERE t.is_active AND (r.id=t.region_id OR r.id=ANY(t.region_ids))
   AND EXISTS (SELECT 1 FROM public.transfer_routes tr WHERE tr.transfer_id=t.id AND tr.is_active AND (
    (tr.owner_operator_id IS NULL AND t.owner_operator_id IS NULL)
    OR (tr.approval_status='approved' AND EXISTS(SELECT 1 FROM public.users u WHERE u.id=coalesce(tr.owner_operator_id,t.owner_operator_id) AND u.is_active AND u.user_type='operator' AND r.id=ANY(u.region_ids)))
   )))
 );
$$;
REVOKE ALL ON FUNCTION public.turiva_regioes_litoral_vitrine() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.turiva_regioes_litoral_vitrine() TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
