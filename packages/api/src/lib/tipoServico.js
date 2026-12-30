// O nome do tipo de serviço nos textos. Aluguel é o veículo que o próprio cliente dirige.
const NOMES = { tour: 'passeio', transfer: 'translado', rental: 'aluguel' };
export const nomeDoTipo = (t) => NOMES[t] || 'passeio';
export const NomeDoTipo = (t) => nomeDoTipo(t).replace(/^./, (c) => c.toUpperCase());
export const ehAluguel = (b) => b?.service_type === 'rental';
