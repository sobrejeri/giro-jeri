const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export function criarLeituraPilotoSinalPrivado({ligado,consultar}) {
  return async(req,res,next)=>{
    res.set('Cache-Control','no-store');
    if(!ligado(req.params.id) || !uuid.test(req.params.id??'') || !uuid.test(req.user?.id??''))
      return res.status(404).json({error:'Piloto indisponível'});
    try{
      const r=await consultar(req.params.id,req.user.id);
      if(r?.estado!=='previa_privada' || r.emissao_habilitada!==false) return res.status(404).json({error:'Piloto indisponível'});
      return res.json({modo:'piloto_privado',emissaoHabilitada:false});
    }catch(e){return next(e)}
  };
}
