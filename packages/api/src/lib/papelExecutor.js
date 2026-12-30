// Papel de quem executa o serviço (operational_assignments.executor_role, 132).
// Uma fonte só para os textos que o cliente e o executor leem.
export const PAPEIS = {
  driver: { nome: 'Motorista', veiculo: 'Veículo',  emoji: '🚗' },
  guide:  { nome: 'Guia',      veiculo: null,       emoji: '🧭' },
  pilot:  { nome: 'Piloto',    veiculo: 'Aeronave', emoji: '🚁' },
};
export const papelValido = (v) => Object.prototype.hasOwnProperty.call(PAPEIS, v);
// `executor_titulo`: a categoria que a cooperativa escreveu (Fotógrafo, Condutor...).
export const papelDe = (assignment) => { const p = PAPEIS[assignment?.executor_role] || PAPEIS.driver; return assignment?.executor_titulo ? { ...p, nome: assignment.executor_titulo } : p; };
