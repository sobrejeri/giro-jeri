const CAMPOS = ['driver_document','driver_pix_key','driver_pix_key_type','driver_payout_amount'];

export async function reservasComSaldoPresencial(db, ids) {
  const direto = new Set();
  const unicos = [...new Set(ids)];
  for (let i=0; i<unicos.length; i+=100) {
    const {data,error} = await db.from('turiva_pix_sinal')
      .select('booking_id').in('booking_id',unicos.slice(i,i+100))
      .eq('teste',false).eq('revisao',false).not('aprovado','is',null);
    if (error) throw error;
    for (const row of data || []) direto.add(row.booking_id);
  }
  return direto;
}

export function semDadosDeRepasse(payload) {
  const limpo = {...payload};
  for (const key of CAMPOS) delete limpo[key];
  return limpo;
}
