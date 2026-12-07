import { z } from 'zod';

export const JIJOCA_FIRST_MATRIX_ROUTE = '850a3dfe-4e22-4281-b33e-001affa6178f';
const cents = z.number().int().min(1).max(999999999);
const request = z.object({
  expected_updated_at: z.string().datetime({ offset: true }),
  hilux_cents: cents,
  jardineira_cents: cents,
}).strict();

export function saveJijocaFirstVehicleMatrix(supabase) {
  return async (req, res, next) => {
    try {
      if (req.params.id !== JIJOCA_FIRST_MATRIX_ROUTE) return res.status(404).json({ error: 'Rota não contemplada.' });
      const body = request.safeParse(req.body);
      if (!body.success) return res.status(400).json({ error: 'Informe as duas tarifas com até duas casas decimais.' });
      const { data, error } = await supabase.rpc('save_jijoca_first_vehicle_matrix', {
        p_route: req.params.id,
        p_expected_updated_at: body.data.expected_updated_at,
        p_hilux_cents: body.data.hilux_cents,
        p_jardineira_cents: body.data.jardineira_cents,
      });
      if (error?.code === '55P03' || error?.code === '23505' ||
          ['route_changed', 'matrix_already_exists', 'vehicle_scope_changed'].includes(data)) {
        return res.status(409).json({ error: 'A rota ou a tabela mudou. Feche e reabra o formulário antes de tentar novamente.' });
      }
      if (error) throw error;
      if (data !== 'saved') return res.status(409).json({ error: 'Não foi possível gravar a tabela completa.' });
      return res.status(201).json({ saved: true });
    } catch (err) { return next(err); }
  };
}
