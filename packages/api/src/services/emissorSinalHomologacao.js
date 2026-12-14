import {validarAgendaDoSinal} from './agendaSinalHml.js';
// Emissor de homologação. Não é registrado nas rotas do Turiva.
// Dependências obrigatórias: tentativa persistida e cliente isolado de teste.
// O SDK de Pix legado não recebe chave de idempotência: não reaproveitá-lo aqui.
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function criarEmissorSinalHomologacao({reservarTentativa, enviarParaSandbox, registrarJanela, vincularReferencia, lerAgenda, now=Date.now}) {
  return async ({reserva, plano, titularId, tentativaId, metodo, ambiente}) => {
    if(ambiente !== 'homologacao') throw new Error('Emissão habilitada somente em homologação');
    if(!titularId || reserva?.user_id !== titularId || reserva.status_commercial !== 'awaiting_payment' ||
       reserva.order_group_id || !uuid.test(reserva.id ?? '') || !uuid.test(tentativaId ?? '')) {
      throw new Error('Reserva não disponível para emitir o sinal');
    }
    if(!['pix','credit_card'].includes(metodo) || plano?.bookingId !== reserva.id ||
       plano.modelo !== 'sinal_online_saldo_presencial' || !Number.isSafeInteger(plano.sinalOnlineCentavos) ||
       !Number.isSafeInteger(plano.saldoPresencialCentavos) || !Number.isSafeInteger(plano.totalCentavos) ||
       plano.sinalOnlineCentavos < 1 || plano.saldoPresencialCentavos < 1 ||
       plano.totalCentavos - plano.sinalOnlineCentavos !== plano.saldoPresencialCentavos) {
      throw new Error('Plano ou meio de pagamento não autorizado');
    }
    const conferirAgenda=()=>validarAgendaDoSinal({lerAgenda,now,bookingId:reserva.id,buyerId:titularId,metodo});
    await conferirAgenda();
    const registro={id:tentativaId,bookingId:reserva.id,metodo,valorCentavos:plano.sinalOnlineCentavos,
      moeda:'BRL',gateway:'mercado_pago',ambiente:'homologacao'};
    // Contrato: resolver como 'nova' apenas após INSERT único por booking_id.
    // Nenhum retry cego, inclusive se o cliente trocar Pix por cartão.
    const claim=await reservarTentativa(registro);
    if(claim === 'existente') return {estado:'consultar_tentativa'};
    if(claim !== 'nova') throw new Error('Tentativa não registrada');
    try {
      const janela=await conferirAgenda();
      const aprovadoAteMs=janela.agoraMs+(metodo==='pix'?31:2)*60_000;
      await registrarJanela({tentativaId,iniciadoEmMs:janela.agoraMs,aprovadoAteMs});
      const resposta=await enviarParaSandbox({ ...janela,
        metodo, valorCentavos:registro.valorCentavos, referencia:`sinal:${tentativaId}`,
        chaveIdempotencia:tentativaId,
      });
      if(!/^[0-9]{1,32}$/.test(String(resposta?.id??''))) return {estado:'em_revisao'};
      await vincularReferencia({tentativaId,idExterno:String(resposta.id)});
      // Nunca confirma reserva pelo retorno da emissão. Falta consulta ao provedor.
      return {estado:'aguardar_conciliacao', idExterno:String(resposta.id)};
    } catch {
      return {estado:'em_revisao'};
    }
  };
}

export function criarReservaDeTentativaSinal({db}) {
  return async registro => {
    const {error}=await db.from('booking_sinal_attempts').insert({
      id:registro.id, booking_id:registro.bookingId, metodo:registro.metodo,
      valor_centavos:registro.valorCentavos, moeda:registro.moeda,
      gateway:registro.gateway, ambiente:registro.ambiente,
    });
    if(!error) return 'nova';
    if(error.code !== '23505') throw error;
    const consulta=await db.from('booking_sinal_attempts').select('id').eq('booking_id',registro.bookingId).maybeSingle();
    if(consulta.error) throw consulta.error;
    if(consulta.data) return 'existente';
    throw error;
  };
}
