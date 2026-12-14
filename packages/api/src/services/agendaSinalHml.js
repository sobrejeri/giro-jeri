const MIN=60_000;
export function criarLeitorAgendaSinal({db}) {
  return async (bookingId,buyerId)=>{
    const {data,error}=await db.rpc('ler_agenda_sinal_hml',{p_booking_id:bookingId,p_buyer_id:buyerId});
    if(error) throw error;
    return data;
  };
}
export async function validarAgendaDoSinal({lerAgenda,now,bookingId,buyerId,metodo}) {
  const r=await lerAgenda(bookingId,buyerId);
  const agoraMs=now(), agendaAteMs=Date.parse(r?.protegida_ate??'');
  const minimo=(metodo==='pix'?36:2)*MIN;
  if(r?.estado!=='protegida' || r.booking_id!==bookingId || !Number.isSafeInteger(agoraMs) ||
     !Number.isFinite(agendaAteMs) || agendaAteMs-agoraMs<minimo) throw new Error('Agenda não confirmada para este pagamento');
  return {agoraMs,agendaAteMs};
}
