import dayjs from 'dayjs';
import { hojeJeri } from './bookingExpiry.js';

// Começo de cada período no fuso de Jeri (UTC-3 o ano todo). Com o relógio do
// servidor (UTC), "Hoje" zerava às 21h e já contava o dia seguinte.
export function iniciosDoPeriodo(hoje = hojeJeri()) {
  const d = dayjs(hoje);
  const iso = (x) => `${x.format('YYYY-MM-DD')}T03:00:00.000Z`;
  return { day: iso(d), week: iso(d.startOf('week')), month: iso(d.startOf('month')), year: iso(d.startOf('year')) };
}

// Dia do lançamento em Jeri. `effective_date` é gravada com a data UTC: venda às
// 22h saía no gráfico do dia seguinte. Só corrige quando ela veio do created_at.
export function diaDoLancamento(row) {
  const dia = String(row?.effective_date || '').slice(0, 10);
  const criado = String(row?.created_at || '');
  if (!criado || criado.slice(0, 10) !== dia) return dia;
  return new Date(new Date(criado).getTime() - 3 * 3600e3).toISOString().slice(0, 10);
}
