const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export function criarEmbarqueSinalHml({getConfig,registrar}) {
  return async(req,res,next)=>{
    res.set('Cache-Control','no-store');
    const cfg=getConfig();
    if(!cfg || req.user?.user_type!=='admin' || !uuid.test(req.user.id??'') || req.params.id!==cfg.bookingId)
      return res.status(404).json({error:'Registro de embarque de teste indisponível'});
    if(req.body?.embarqueConferido!==true)
      return res.status(422).json({error:'Confirme que o embarque da reserva fictícia aconteceu'});
    try {
      const data=await registrar({p_booking_id:cfg.bookingId,p_admin_id:req.user.id,p_conferido:true});
      const evento=Array.isArray(data)&&data.length===1?data[0]:data;
      if(evento?.booking_id!==cfg.bookingId || !Number.isFinite(Date.parse(evento?.registrado_em??'')))
        throw new Error('Registro de teste inconsistente');
      return res.json({simulacao:true,embarqueRegistrado:true,registradoEm:evento.registrado_em});
    } catch(e) {
      if(e?.code==='22023') return res.status(409).json({error:'A reserva de teste não está elegível ou o sinal ainda não foi confirmado.'});
      return next(e);
    }
  };
}
