// Núcleo puro do novo modelo. Não cria cobranças, confirma corridas nem faz estornos.
const BASE = 10_000n;
const MAX = BigInt(Number.MAX_SAFE_INTEGER);
const inteiro = (v, min, max, nome) => {
  if (!Number.isSafeInteger(v) || v < min || v > max) throw new RangeError(nome);
  return v;
};
const texto = (v, nome) => {
  if (typeof v !== 'string' || !v.trim()) throw new TypeError(nome);
  return v.trim();
};

// Recebe somente preços finais e prestadores já validados pelo servidor.
// Taxa por item; o arredondamento acontece uma vez no total, com distribuição
// determinística de centavos por maior resto (empate segue a ordem da reserva).
export function calcularSinalPresencial(itens, { taxaBps = 1500, antecedenciaMin = 1440 } = {}) {
  inteiro(taxaBps, 1, 9999, 'Percentual de sinal inválido');
  inteiro(antecedenciaMin, 0, 90 * 1440, 'Antecedência inválida');
  if (!Array.isArray(itens) || itens.length === 0 || itens.length > 100) throw new RangeError('Itens inválidos');
  const ids = new Set();
  const linhas = itens.map(item => {
    const id = texto(item.id, 'Item sem identificação');
    if (ids.has(id)) throw new RangeError('Item duplicado');
    ids.add(id);
    const prestadorId = texto(item.prestadorId, 'Prestador não definido');
    const momento = item.momento;
    if (!['embarque', 'entrada', 'saida', 'inicio'].includes(momento)) throw new RangeError('Momento do saldo inválido');
    const totalCentavos = inteiro(item.totalCentavos, 1, Number.MAX_SAFE_INTEGER, 'Preço final inválido');
    const bruto = BigInt(totalCentavos) * BigInt(taxaBps);
    return { id, prestadorId, momento, totalCentavos, sinal: bruto / BASE, resto: bruto % BASE };
  });
  const total = linhas.reduce((v, x) => v + BigInt(x.totalCentavos), 0n);
  if (total > MAX) throw new RangeError('Total excede limite seguro');
  const sinal = (total * BigInt(taxaBps) + BASE / 2n) / BASE;
  if (sinal < 1n || sinal >= total) throw new RangeError('Preço não permite dois pagamentos positivos');
  const sobra = Number(sinal - linhas.reduce((v, x) => v + x.sinal, 0n));
  const ordem = [...linhas].sort((a, b) => a.resto === b.resto ? 0 : a.resto > b.resto ? -1 : 1);
  for (let i = 0; i < sobra; i++) ordem[i].sinal++;
  return {
    modelo: 'sinal_online_saldo_presencial', taxaBps, antecedenciaMin,
    totalCentavos: Number(total), sinalOnlineCentavos: Number(sinal), saldoPresencialCentavos: Number(total - sinal),
    itens: linhas.map(({ id, prestadorId, momento, totalCentavos, sinal }) => ({
      id, prestadorId, momento, totalCentavos, sinalOnlineCentavos: Number(sinal),
      saldoPresencialCentavos: totalCentavos - Number(sinal),
    })),
  };
}

// Triage operacional, não autorização de estorno/retenção nem de pagamento ao prestador.
// Os instantes vêm da agenda no servidor, já convertidos para tempo absoluto.
// Nos combos, cada item tem seu próprio prazo de cancelamento.
export function decidirRevisaoCancelamento({
  inicioMs, solicitadoEmMs, antecedenciaMin = 1440, motivo, direitoArrependimentoConfirmado = false,
}) {
  inteiro(inicioMs, 0, 8_640_000_000_000_000, 'Início inválido');
  inteiro(solicitadoEmMs, 0, 8_640_000_000_000_000, 'Horário do pedido inválido');
  inteiro(antecedenciaMin, 0, 90 * 1440, 'Antecedência inválida');
  if (!['cliente', 'nao_comparecimento', 'falha_prestador', 'falha_turiva'].includes(motivo)) {
    throw new RangeError('Motivo inválido');
  }
  const prazoMs = inicioMs - antecedenciaMin * 60_000;
  if (direitoArrependimentoConfirmado === true || ['falha_prestador', 'falha_turiva'].includes(motivo) ||
      (motivo === 'cliente' && solicitadoEmMs <= prazoMs)) return { decisao: 'indicacao_de_estorno_integral', prazoMs };
  return { decisao: 'revisao_manual_sem_retencao_automatica', prazoMs };
}
