// Formulários do que a agência cria (tela Serviços). O dono nunca vem do cliente.
import { z } from 'zod';
import { temContatoNaProposta } from '../services/contatoCotacao.js';
import { MAX_EMBARQUES } from './embarque.js';

export const TIPOS_VEICULO = ['buggy', 'quadricycle', 'jardineira', 'hilux_4x4', 'hilux_sw4', 'utv_2', 'utv_4', 'van', 'boat', 'minibus', 'other'];
const foto = z.string().regex(/^data:image\/(jpeg|png|webp);base64,/, 'Foto inválida').optional();
const texto = (max) => z.string().trim().max(max).transform((v) => v || null).nullable().optional();
const hora = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:\d\d)?$/, 'Horário inválido').or(z.literal('').transform(() => null)).nullable().optional();
const dinheiro = z.coerce.number().positive('O valor precisa ser maior que zero').max(99999);
const dia = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida').refine((d) => !Number.isNaN(Date.parse(d)) && new Date(d + 'T12:00:00Z').toISOString().slice(0, 10) === d, 'Data inválida');

const precos = z.array(z.object({ id: z.string().uuid(), preco: dinheiro }).strict()).max(60)
  .refine((l) => new Set(l.map((v) => v.id)).size === l.length, 'Veículo repetido').optional();
// Seleção de cidades por serviço. O servidor ainda confere o vínculo com a agência.
const regioesServico = z.array(z.string().uuid()).min(1,'Escolha pelo menos uma cidade').max(500).refine(ids => new Set(ids).size === ids.length, 'Cidade repetida').optional();
const operacao = {
  min_advance_hours: z.coerce.number().int().min(0).max(720).nullable().optional(),
  booking_cutoff_time: hora, service_window_start: hora, service_window_end: hora,
};
const janela = (v, ctx) => {
  if (v.service_window_start && v.service_window_end && v.service_window_start >= v.service_window_end) ctx.addIssue({ code: 'custom', message: 'O fim do horário precisa ser depois do início' });
};

// Onde o cliente embarca. Vazio (null) = o cliente escolhe na hora de pedir.
// O contato só é liberado depois do pagamento, então não entra aqui.
const semContato = (v) => !temContatoNaProposta(v);
const localDeEmbarque = z.object({
  nome: z.string().trim().min(2, 'Escreva o local de embarque').max(300).refine(semContato, 'Tire telefone, e-mail, @ ou link do local de embarque'),
  lat: z.number().min(-90).max(90).nullable().optional(), lon: z.number().min(-180).max(180).nullable().optional(),
  orientacao: texto(500).refine((v) => !v || semContato(v), 'Tire telefone, e-mail, @ ou link da orientação de embarque'),
}).strict().transform((e) => ({ ...e, ...(e.lat == null || e.lon == null ? { lat: null, lon: null } : {}) }));
export const embarqueSchema = localDeEmbarque.nullable().optional();
// O passeio pode sair de outros lugares além do principal: o cliente escolhe um.
export const outrosEmbarquesSchema = z.array(localDeEmbarque).max(MAX_EMBARQUES - 1, `Cadastre até ${MAX_EMBARQUES} locais de embarque`).optional();
const repetido = (v) => { const nomes = [v.embarque, ...(v.outros_embarques || [])].filter(Boolean).map((e) => e.nome.replace(/\s+/g, ' ').toLowerCase()); return new Set(nomes).size < nomes.length; };

export const passeioSchema = z.object({
  name: z.string().trim().min(3, 'Dê um nome ao passeio').max(120),
  short_description: z.string().trim().min(10, 'Escreva um resumo de pelo menos 10 letras').max(300),
  full_description: texto(3000),
  category_id: z.string({ required_error: 'Escolha a categoria' }).uuid('Escolha a categoria'),
  duration_hours: z.coerce.number().positive().max(240).nullable().optional(),
  max_people: z.coerce.number().int().min(1).max(500).nullable().optional(),
  includes_text: texto(1000), excludes_text: texto(1000), cancellation_policy_text: texto(1000),
  sob_cotacao: z.boolean().default(false), privativo: z.boolean().default(false), compartilhado: z.boolean().default(false),
  preco_pessoa: dinheiro.nullable().optional(), preco_a_partir: dinheiro.nullable().optional(),
  veiculos: precos, embarque: embarqueSchema, outros_embarques: outrosEmbarquesSchema, region_ids: regioesServico, foto, ...operacao,
}).strict().superRefine((v, ctx) => {
  janela(v, ctx);
  const erro = (message) => ctx.addIssue({ code: 'custom', message });
  if (repetido(v)) erro('Dois locais de embarque estão com o mesmo nome');
  if (v.sob_cotacao) return;
  if (!v.privativo && !v.compartilhado) erro('Escolha como o passeio é vendido');
  if (v.compartilhado && !v.preco_pessoa) erro('Informe o preço por pessoa');
  if (v.privativo && !v.veiculos?.length) erro('Informe o preço de pelo menos um veículo');
});

export const rotaSchema = z.object({
  origin_name: z.string().trim().min(2, 'Informe a origem').max(120),
  destination_name: z.string().trim().min(2, 'Informe o destino').max(120),
  description: texto(1000), sob_cotacao: z.boolean().default(false), criar_volta: z.boolean().optional(),
  veiculos: precos, region_ids: regioesServico, foto, ...operacao,
}).strict().superRefine((v, ctx) => {
  janela(v, ctx);
  if (v.origin_name.toLowerCase() === v.destination_name.toLowerCase()) ctx.addIssue({ code: 'custom', message: 'Origem e destino são iguais' });
  if (!v.sob_cotacao && !v.veiculos?.length) ctx.addIssue({ code: 'custom', message: 'Informe o preço de pelo menos um veículo' });
});

export const veiculoSchema = z.object({
  name: z.string().trim().min(2, 'Dê um nome ao veículo').max(100),
  vehicle_type: z.enum(TIPOS_VEICULO).default('other'),
  description: texto(500), opcional: z.boolean().default(false),
  seat_capacity: z.coerce.number().int().min(1, 'Informe quantas pessoas cabem').max(100).optional(),
  luggage_capacity: z.coerce.number().int().min(0).max(100).nullable().optional(),
  modal: z.string().trim().min(1).max(40).default('terrestre'),
  passeios: z.boolean().default(true), translados: z.boolean().default(true), foto,
}).strict().superRefine((v, ctx) => {
  if (!v.opcional && !v.seat_capacity) ctx.addIssue({ code: 'custom', message: 'Informe quantas pessoas cabem' });
  if (!v.passeios && !v.translados) ctx.addIssue({ code: 'custom', message: 'Escolha onde o veículo é usado' });
});

export const temporadaSchema = z.object({
  name: z.string().trim().min(2, 'Dê um nome, como "Réveillon"').max(80),
  tipo: z.enum(['temporada', 'data']), start_date: dia, end_date: dia,
  additional_type: z.enum(['percentage', 'fixed']), additional_value: z.coerce.number().min(0, 'Valor inválido').max(99999),
  is_active: z.boolean().default(true),
}).strict().superRefine((v, ctx) => {
  if (v.additional_type === 'percentage' && v.additional_value > 500) ctx.addIssue({ code: 'custom', message: 'O acréscimo vai até 500%' });
  if (v.tipo === 'data' && v.end_date < v.start_date) ctx.addIssue({ code: 'custom', message: 'O último dia precisa ser depois do primeiro' });
  if (v.tipo === 'data' && Date.parse(v.end_date) - Date.parse(v.start_date) > 60 * 864e5) ctx.addIssue({ code: 'custom', message: 'Datas exatas vão até 60 dias. Para períodos maiores, use "Todo ano".' });
});

export const cupomSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{3,20}$/, 'O código usa só letras e números, de 3 a 20').refine((c) => !c.includes('TURIVA'), 'O código não pode usar a marca Turiva'),
  discount_type: z.enum(['percentage', 'fixed']), discount_value: dinheiro,
  valid_until: dia.or(z.literal('').transform(() => null)).nullable().optional(),
  usage_limit_total: z.coerce.number().int().min(1).max(100000).nullable().optional(),
  usage_limit_per_user: z.coerce.number().int().min(1).max(100).nullable().default(1),
  min_order_amount: z.coerce.number().min(0).max(99999).nullable().optional(),
  applicable_service_type: z.enum(['tour', 'transfer']).nullable().optional(),
  so_na_loja: z.boolean().optional(),
  is_active: z.boolean().default(true),
}).strict().superRefine((v, ctx) => {
  if (v.discount_type === 'percentage' && v.discount_value > 90) ctx.addIssue({ code: 'custom', message: 'O desconto vai até 90%' });
});
export const diasSchema = z.object({ dias: z.array(dia).max(400) }).strict();

