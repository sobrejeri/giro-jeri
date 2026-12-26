// Base de validação reaproveitada do Taxa Jeri (PR #18); integração em homologação.
export const DAY=86400000;
export const MAX_DAYS=10;
export const EXTRA_DAY_CENTS=415; // FAQ municipal de 12/03/2026: renovação por dia, não outra taxa integral.
export const RENEWAL_REVIEW='Estadias acima de 10 dias exigem renovação no portal oficial. A emissão automática está indisponível para esse período.';
export const stayDays=(arrival,departure)=>Math.round((Date.parse(departure)-Date.parse(arrival))/DAY)+1;
export const officialPrices=lists=>({base:lists.fee,included:MAX_DAYS,extra:EXTRA_DAY_CENTS,service:0,commission:0});
export const municipalEstimate=(arrival,departure,lists)=>{
  const days=stayDays(arrival,departure);
  return {days,extraDays:Math.max(0,days-MAX_DAYS),cents:lists.fee+Math.max(0,days-MAX_DAYS)*EXTRA_DAY_CENTS,requiresReview:days>MAX_DAYS};
};


export function validCPF(value){
  const d=String(value||'').replace(/\D/g,'');
  if(d.length!==11||/^(\d)\1+$/.test(d))return false;
  const check=n=>{let s=0;for(let i=0;i<n;i++)s+=Number(d[i])*(n+1-i);const r=(s*10)%11;return r===10?0:r;};
  return check(9)===Number(d[9])&&check(10)===Number(d[10]);
}
const isoDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
export const brDate=iso=>iso.split('-').reverse().join('/');

// Contagem inclusiva conservadora até confirmação municipal da renovação.
// Nunca transforma uma renovação em segunda emissão de taxa integral.
export function periodsFor(arrival,departure){
  const days=stayDays(arrival,departure);
  return days>=1&&days<=MAX_DAYS?[{start:arrival,end:departure}]:[];
}
export function ageOn(birth,day){
  const b=new Date(birth+'T00:00:00Z'),d=new Date(day+'T00:00:00Z');
  let age=d.getUTCFullYear()-b.getUTCFullYear();
  if(d.getUTCMonth()<b.getUTCMonth()||(d.getUTCMonth()===b.getUTCMonth()&&d.getUTCDate()<b.getUTCDate()))age--;
  return age;
}
const clean=(value,max)=>String(value??'').normalize('NFC').replace(/\s+/g,' ').trim().slice(0,max);

// Dados do visitante no formato do formulário oficial (campos e limites do portal).
export function buildVisitor(shared,traveler,lists){
  const fail=message=>({error:message});
  const name=clean(traveler.name,50);
  if(name.length<3||!/^[\p{L}][\p{L}' .-]+$/u.test(name))return fail('Confira o nome de '+(name||'um viajante')+'.');
  const docType=traveler.docType==='PASSAPORTE'?'PASSAPORTE':'CPF';
  const docNumber=docType==='CPF'?String(traveler.docNumber||'').replace(/\D/g,''):clean(traveler.docNumber,30).toUpperCase().replace(/[^A-Z0-9]/g,'');
  if(docType==='CPF'&&!validCPF(docNumber))return fail('CPF inválido para '+name+'.');
  if(docType==='PASSAPORTE'&&!/^[A-Z0-9]{5,20}$/.test(docNumber))return fail('Passaporte inválido para '+name+'.');
  if(!isoDate(traveler.birth))return fail('Confira a data de nascimento de '+name+'.');
  const gender=['Masculino','Feminino','NaoInfo'].includes(traveler.gender)?traveler.gender:'NaoInfo';
  const condition=traveler.condition==='2'?'2':'1';
  const countryId=String(shared.countryId||'');
  if(!lists.countries.some(c=>c.v===countryId))return fail('Escolha o país de residência.');
  let state='',city='';
  if(countryId==='76'){
    state=String(shared.state||'');city=String(shared.city||'');
    if(!lists.states.some(s=>s.v===state))return fail('Escolha o estado.');
    if(!(lists.cities[state]||[]).includes(city))return fail('Escolha a cidade na lista.');
  }else{
    state=clean(shared.state,30);city=clean(shared.city,25);
    if(!city)return fail('Informe a cidade de residência.');
  }
  const streetType=clean(shared.streetType,3).toUpperCase();
  const street=clean(shared.street,40);
  const number=clean(shared.number,5).toUpperCase()||'SN';
  if(!streetType||street.length<2)return fail('Informe o endereço de residência.');
  const phone=String(shared.phone||'').replace(/\D/g,'').slice(0,15);
  if(phone.length<10)return fail('Informe um telefone com DDD.');
  const email=clean(shared.email,60).toLowerCase();
  if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return fail('Confira o e-mail.');
  const hotelId=String(shared.hotelId||'0');
  const hotelOther=clean(shared.hotelOther,50).toUpperCase();
  if(hotelId!=='0'&&!lists.hotels.some(h=>h.v===hotelId))return fail('Escolha a hospedagem na lista.');
  if(hotelId==='0'&&hotelOther.length<3)return fail('Informe o nome da hospedagem.');
  const motive=lists.motives.includes(shared.motive)?shared.motive:'Turismo e Lazer';
  return {visitor:{name:name.toUpperCase(),docType,docNumber,gender,birth:traveler.birth,condition,countryId,state,city,streetType,street:street.toUpperCase(),number,phone,email,hotelId,hotelOther,motive}};
}


// Turiva: o servidor decide a elegibilidade e usa o WhatsApp verificado do
// usuário autenticado. O cliente nunca controla a identidade, preço ou fila.
export function prepararPedidoTaxa(data, lists, verifiedPhone, now=Date.now()) {
  const fail=error=>({error})
  if (!data || typeof data!=='object'||data.consent!==true) return fail('Confirme a autorização dos viajantes.')
  const {arrival,departure}=data
  const today=new Date(now-3*3600000).toISOString().slice(0,10)
  if(!isoDate(arrival)||!isoDate(departure)||arrival<today||departure<arrival) return fail('Confira as datas da viagem.')
  const estimate=municipalEstimate(arrival,departure,lists)
  if(estimate.requiresReview) return fail(RENEWAL_REVIEW)
  if(!Array.isArray(data.travelers)||data.travelers.length<1||data.travelers.length>12) return fail('Informe de 1 a 12 viajantes.')
  if(!/^\d{10,15}$/.test(verifiedPhone||'')) return fail('Confirme o WhatsApp na sua conta Turiva.')
  const shared={...(data.shared||{}),phone:verifiedPhone}
  const visitors=[]; let excluded=0
  for(const traveler of data.travelers){
    if(!traveler||typeof traveler!=='object'||!isoDate(traveler.birth)||traveler.birth>today) return fail('Confira a data de nascimento dos viajantes.')
    const age=ageOn(traveler.birth,arrival)
    if(age<0||age>120) return fail('Confira a data de nascimento dos viajantes.')
    const possible=age<=12||age>60||traveler.condition==='2'
    // A isenção deve ser comprovada no portal/na chegada; não cria guia indevida.
    if(possible&&traveler.include!==true){excluded++;continue}
    const built=buildVisitor(shared,traveler,lists)
    if(built.error) return fail(built.error)
    visitors.push(built.visitor)
  }
  const docs=visitors.map(v=>v.docType+v.docNumber)
  if(new Set(docs).size!==docs.length) return fail('Há documentos repetidos entre os viajantes.')
  if(!visitors.length) return {arrival,departure,visitors,excluded,count:data.travelers.length,total:0,exemptOnly:true}
  return {arrival,departure,visitors,excluded,count:data.travelers.length,total:visitors.length*lists.fee}
}
