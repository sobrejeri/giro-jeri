import { Router } from 'express';
import { supabase } from '../supabase.js';
import { authenticate, requireOperator, requireAdmin } from '../middleware/auth.js';
import { filterByRadius } from '../services/geo.js';
import { filtrosDaTuriva } from '../services/catalogoAgencia.js';
import { agenciaDaLoja } from '../services/lojaPedidos.js';
import { comQuemCote } from '../services/pedidoDividido.js';

const router = Router();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Monta o payload apenas com colunas reais da tabela `vehicles`.
// O frontend reaproveita o objeto vindo do GET (que traz o join `regions` e
// campos read-only); enviar esses campos no UPDATE faz o PostgREST rejeitar a
// operação — e a rota mascarava isso como 404 "não encontrado".
function buildVehiclePayload(body = {}) {
  const out = {};
  const str  = (k) => { if (body[k] !== undefined) out[k] = body[k]; };
  const num  = (k) => {
    if (body[k] === undefined) return;
    out[k] = body[k] === '' || body[k] === null ? null : Number(body[k]);
  };
  const bool = (k) => { if (body[k] !== undefined) out[k] = !!body[k]; };

  str('region_id'); str('name'); str('slug'); str('vehicle_type');
  str('category'); str('description'); str('image_url');
  // `modal` (073): terrestre ou aéreo. Sem estar aqui, o `pick` do payload
  // descartava o campo e a escolha do admin não virava nada, em silêncio —
  // exatamente o que já aconteceu com `is_exclusive` nos transfers.
  str('modal');
  num('seat_capacity'); num('luggage_capacity'); num('display_order');
  num('latitude'); num('longitude'); num('service_radius_km');
  bool('is_private_allowed'); bool('is_shared_allowed');
  bool('is_transfer_allowed'); bool('is_tour_allowed'); bool('is_active');
  // `is_transport` (089): false = serviço adicional (guia, ingresso), que não
  // leva gente e acompanha qualquer passeio. Fora daqui, o switch do admin
  // seria descartado em silêncio, como já aconteceu com `modal`.
  bool('is_transport');
  if (Array.isArray(body.region_ids)) out.region_ids = body.region_ids;

  return out;
}

// Banco sem a 089: a coluna não existe e o PostgREST recusa o corpo inteiro.
// Salva o resto em vez de travar o cadastro por causa de um campo novo.
const semColuna = (error, coluna) =>
  !!error && (error.code === '42703' || error.code === 'PGRST204')
  && String(error.message || '').includes(coluna);

async function gravarVeiculo(executar, payload) {
  let r = await executar(payload);
  if (semColuna(r.error, 'is_transport')) {
    console.warn('[vehicles] is_transport ausente (migration 089 pendente); salvando sem ela');
    const { is_transport: _t, ...resto } = payload;
    r = await executar(resto);
  }
  return r;
}

// GET /api/vehicles — lista veículos (público)
router.get('/', async (req, res, next) => {
  try {
    const { region_id, vehicle_type, is_active, lat, lon, radius, loja, cotar_em } = req.query;
    const montar = () => supabase
      .from('vehicles')
      .select('*, regions ( id, name, center_latitude, center_longitude, service_radius_km )')
      .order('name');
    // Veículo criado por agência só aparece na loja dela.
    const { soDaTuriva } = await filtrosDaTuriva();
    let query = soDaTuriva(montar());
    // O veículo pode atender mais de uma cidade (region_ids, migration 028).
    if (region_id)   query = query.or(`region_ids.cs.{${region_id}},region_id.eq.${region_id}`);
    if (vehicle_type) query = query.eq('vehicle_type', vehicle_type);
    if (is_active !== undefined) query = query.eq('is_active', is_active === 'true');
    let { data, error } = await query;
    if (error) throw error;
    const agencia = loja ? await agenciaDaLoja(loja) : null;
    // Pedido sob medida no site oficial: só o que alguma agência daquela cidade tem.
    if (!loja && UUID.test(cotar_em || '')) data = await comQuemCote(data || [], cotar_em);
    if (agencia) {
      const proprios = await montar().eq('owner_operator_id', agencia.id).eq('approval_status', 'approved').eq('is_active', true);
      if (proprios.error && proprios.error.code !== '42703') throw proprios.error;
      data = [...(data || []), ...(proprios.data || []).filter((v) => !vehicle_type || v.vehicle_type === vehicle_type)];
    }

    const filtered = lat && lon ? filterByRadius(data, lat, lon, radius) : data;
    res.json(filtered);
  } catch (err) { next(err); }
});

// POST /api/vehicles — cria veículo (operador/admin)
router.post('/', authenticate, requireAdmin, async (req, res, next) => {
  try {
    const { data, error } = await gravarVeiculo(
      (payload) => req.supabase.from('vehicles').insert(payload).select().single(),
      buildVehiclePayload(req.body),
    );
    if (error) throw error;
    res.status(201).json(data);
  } catch (err) { next(err); }
});

// PUT /api/vehicles/:id — atualiza veículo (operador/admin)
router.put('/:id', authenticate, requireAdmin, async (req, res, next) => {
  try {
    const { data, error } = await gravarVeiculo(
      (payload) => req.supabase.from('vehicles').update(payload)
        .eq('id', req.params.id).select().maybeSingle(),
      buildVehiclePayload(req.body),
    );
    if (error) throw error; // erro real do banco → mensagem clara via errorHandler
    if (!data) return res.status(404).json({ error: 'Veículo não encontrado' });
    res.json(data);
  } catch (err) { next(err); }
});

// DELETE /api/vehicles/:id — apaga o veículo (operador/admin)
//
// Antes isto gravava `is_active = false` e devolvia 204: a tela dizia
// "removido" e o veículo continuava no cadastro, inativo.
//
// Aqui o banco protege sozinho — `booking_vehicles.vehicle_id` tem ON DELETE
// RESTRICT, então veículo já usado em reserva recusa a exclusão. Basta traduzir
// o erro de chave estrangeira, que sem isso chegaria como "500".
router.delete('/:id', authenticate, requireAdmin, async (req, res, next) => {
  try {
    const id = req.params.id;
    const { data: veiculo } = await req.supabase
      .from('vehicles').select('id, name').eq('id', id).maybeSingle();
    if (!veiculo) return res.status(404).json({ error: 'Veículo não encontrado' });

    // Preferências de operação guardam o id sem chave estrangeira (a coluna
    // serve para veículo, modal e categoria). Ficariam apontando para o nada.
    await req.supabase.from('operator_service_preferences')
      .delete().eq('entity_type', 'vehicle').eq('entity_id', id);

    const { error } = await req.supabase.from('vehicles').delete().eq('id', id);
    if (error) {
      if (error.code === '23503') {
        return res.status(409).json({
          error: `"${veiculo.name}" já foi usado em reservas e não pode ser apagado — o histórico `
               + 'ficaria sem referência. Desative-o: some das opções e os registros continuam válidos.',
        });
      }
      throw error;
    }
    res.json({ ok: true, apagado: veiculo.name });
  } catch (err) { next(err); }
});

export default router;
