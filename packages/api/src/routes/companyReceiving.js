import { Router } from 'express';
import { z } from 'zod';
import { supabase } from '../supabase.js';
import { isMarketplaceConfigured } from '../services/mercadoPago.js';
import { codigoDoBanco, createRecipient, getRecipient, kycLink } from '../payments/pagarme.js';

const kycAddressSchema = z.object({
  street:       z.string().max(200).optional().nullable(),
  number:       z.string().max(20).optional().nullable(),
  complement:   z.string().max(100).optional().nullable(),
  neighborhood: z.string().max(120).optional().nullable(),
  city:         z.string().max(120).optional().nullable(),
  state:        z.string().max(2).optional().nullable(),
  zip:          z.string().max(9).optional().nullable(),
  reference:    z.string().max(200).optional().nullable(),
}).partial();
const kycPhoneSchema = z.object({
  ddd:    z.string().max(3).optional().nullable(),
  number: z.string().max(12).optional().nullable(),
}).partial();
const kycPersonSchema = z.object({
  name:                    z.string().max(200).optional().nullable(),
  document:                z.string().max(20).optional().nullable(),
  email:                   z.string().max(200).optional().nullable(),
  birthdate:               z.string().max(10).optional().nullable(),
  mother_name:             z.string().max(200).optional().nullable(),
  monthly_income:          z.union([z.number(), z.string()]).optional().nullable(),
  professional_occupation: z.string().max(120).optional().nullable(),
  phone:                   kycPhoneSchema.optional().nullable(),
  address:                 kycAddressSchema.optional().nullable(),
}).partial();
const recipientKycSchema = z.object({
  kind:                    z.enum(['individual', 'company']).optional().nullable(),
  mother_name:             z.string().max(200).optional().nullable(),
  monthly_income:          z.union([z.number(), z.string()]).optional().nullable(),
  professional_occupation: z.string().max(120).optional().nullable(),
  birthdate:               z.string().max(10).optional().nullable(),
  phone:                   kycPhoneSchema.optional().nullable(),
  address:                 kycAddressSchema.optional().nullable(),
  company_name:            z.string().max(200).optional().nullable(),
  trading_name:            z.string().max(200).optional().nullable(),
  annual_revenue:          z.union([z.number(), z.string()]).optional().nullable(),
  founding_date:           z.string().max(10).optional().nullable(),
  partner:                 kycPersonSchema.optional().nullable(),
}).partial();


const fields = 'id, full_name, email, document_type, document_number, birth_date, pix_key_type, pix_key, bank_name, bank_agency, bank_account_number, bank_account_type, bank_document, recipient_kyc, gateway_recipient_id, mp_user_id, mp_connected_at';
const nullableText = (n) => z.string().trim().max(n).nullable();
const schema = z.object({
  document_type: z.enum(['cpf','cnpj']),
  document_number: nullableText(30),
  birth_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  pix_key_type: z.enum(['cpf','cnpj','email','phone','random_key']).nullable(),
  pix_key: nullableText(200),
  bank_name: nullableText(100),
  bank_agency: nullableText(20),
  bank_account_number: nullableText(30),
  bank_account_type: z.enum(['corrente','poupanca']).nullable(),
  bank_document: nullableText(30),
  recipient_kyc: recipientKycSchema,
}).strict().superRefine((v, ctx) => {
  const digits = String(v.document_number || '').replace(/\D/g, '');
  if (digits && digits.length !== (v.document_type === 'cnpj' ? 14 : 11)) ctx.addIssue({ code: 'custom', path: ['document_number'], message: 'CPF/CNPJ inválido.' });
  if (Boolean(v.pix_key) !== Boolean(v.pix_key_type)) ctx.addIssue({ code: 'custom', path: ['pix_key'], message: 'Informe a chave PIX e seu tipo juntos.' });
  if (v.recipient_kyc.kind !== (v.document_type === 'cnpj' ? 'company' : 'individual')) ctx.addIssue({ code: 'custom', path: ['recipient_kyc'], message: 'Tipo de recebedor incompatível.' });
});
const router = Router();
const registering = new Set();
async function readCompany(id) {
  const { data, error } = await supabase.from('users').select(fields).eq('id', id).eq('user_type', 'company').eq('is_active', true).maybeSingle();
  if (error) throw error;
  return data;
}
async function config() {
  const { data, error } = await supabase.from('system_settings').select('setting_key, setting_value').like('setting_key', 'payment_%');
  if (error) throw error;
  const cfg = Object.fromEntries((data || []).map(s => [s.setting_key, s.setting_value]));
  const { chaveDoPagarme } = await import('./payments.js');
  return { apiKey: chaveDoPagarme(cfg), env: cfg.payment_gateway_env || 'sandbox' };
}
function companyOnly(req, res, next) {
  if (req.actorId) return res.status(403).json({ error: 'Entre com a conta da empresa para autorizar o gateway.' });
  next();
}
router.use('/receiving', (_req,res,next) => { res.set('Cache-Control','no-store'); next(); });
router.get('/receiving/profile', async (req,res,next) => {
  try {
    const user = await readCompany(req.user.id);
    if (!user) return res.status(404).json({error:'Empresa ativa não encontrada.'});
    const { gateway_recipient_id, mp_user_id, mp_connected_at, ...profile } = user;
    res.json({...profile, mp: {configured:isMarketplaceConfigured(),connected:!!mp_user_id,connected_at:mp_connected_at}});
  } catch(e) { next(e); }
});
router.put('/receiving/profile', async (req,res,next) => {
  try {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({error:'Confira os dados de recebimento.',details:parsed.error.issues.map(({path,message})=>({path,message}))});
    const updates = {...parsed.data, document_number: parsed.data.document_number?.replace(/\D/g,'') || null, bank_document: parsed.data.bank_document?.replace(/\D/g,'') || null};
    const current = await readCompany(req.user.id);
    if (!current) return res.status(404).json({error:'Empresa ativa não encontrada.'});
    if (registering.has(req.user.id)) return res.status(409).json({error:'Cadastro em andamento. Tente novamente depois.'});
    // Não permitir divergência entre o recebedor já vinculado e os dados bancários/KYC do sistema.
    if (current.gateway_recipient_id && ['document_type','document_number','bank_name','bank_agency','bank_account_number','bank_account_type','bank_document','birth_date','pix_key_type','pix_key'].some(k => (current[k] || null) !== (updates[k] || null))) return res.status(409).json({error:'Recebedor já cadastrado. Solicite a alteração dos dados financeiros pelo suporte para sincronizar com o gateway.'});
    const {data,error} = await supabase.from('users').update(updates).eq('id',req.user.id).eq('user_type','company').eq('is_active',true).select('id').maybeSingle();
    if(error) throw error;
    if(!data) return res.status(404).json({error:'Empresa ativa não encontrada.'});
    await supabase.from('audit_logs').insert({user_id:req.actorId || req.user.id,entity_type:'users',entity_id:req.user.id,action_type:'update',new_values_json:{company_receiving_account_updated:true}});
    res.json({ok:true});
  } catch(e) { next(e); }
});
router.get('/receiving/status', async (req,res,next) => {
  try {
    const user=await readCompany(req.user.id);
    if(!user) return res.status(404).json({error:'Empresa ativa não encontrada.'});
    const {apiKey}=await config();
    const rid=user.gateway_recipient_id;
    let situacao=null;
    if(apiKey && rid) {
      try {
        const {status}=await getRecipient(apiKey,rid);
        situacao=status==='active'?'apto':status==='refused'?'recusado':['suspended','blocked','inactive'].includes(status)?'suspenso':'analise';
      } catch { situacao='desconhecido'; }
    }
    res.json({configured:!!apiKey,registered:!!rid,situacao,apto:situacao==='apto'});
  } catch(e){next(e);}
});
router.post('/receiving/register', companyOnly, async (req,res,next) => {
  const id=req.user.id;
  if(registering.has(id)) return res.status(409).json({error:'Cadastro já em andamento.'});
  registering.add(id);
  try {
    const user=await readCompany(id);
    if(!user) return res.status(404).json({error:'Empresa ativa não encontrada.'});
    if(user.gateway_recipient_id) return res.json({already:true});
    const {apiKey,env}=await config();
    if(!apiKey) return res.status(409).json({error:'Pagar.me não configurado.'});
    if(!user.recipient_kyc?.kind || !codigoDoBanco(user) || !user.bank_document || !user.document_number || String(user.bank_document).replace(/\D/g,'') !== String(user.document_number).replace(/\D/g,'')) return res.status(400).json({error:'Preencha o cadastro e uma conta bancária do mesmo titular do CPF/CNPJ.'});
    let rid;
    try { rid=await createRecipient(user,apiKey,env,{automations:false}); }
    catch(e){return res.status(422).json({error:e.message || 'Não foi possível cadastrar o recebedor.'});}
    if(!rid) return res.status(502).json({error:'Recebedor sem identificador. Contate o suporte.'});
    const {data,error}=await supabase.from('users').update({gateway_recipient_id:rid}).eq('id',id).eq('user_type','company').eq('is_active',true).is('gateway_recipient_id',null).select('id').maybeSingle();
    if(error || !data) return res.status(409).json({error:'Cadastro enviado, mas não foi possível confirmar o vínculo. Contate o suporte antes de tentar novamente.'});
    await supabase.from('audit_logs').insert({user_id:id,entity_type:'users',entity_id:id,action_type:'register_recipient_self',new_values_json:{gateway:'pagarme',company:true}});
    res.json({ok:true});
  }catch(e){next(e);}finally{registering.delete(id);}
});
router.post('/receiving/kyc-link', companyOnly, async (req,res,next) => {
  try {
    const user=await readCompany(req.user.id);
    const {apiKey}=await config();
    if(!user?.gateway_recipient_id || !apiKey) return res.status(409).json({error:'Cadastre o recebedor primeiro.'});
    res.json(await kycLink(apiKey,user.gateway_recipient_id));
  } catch(e){next(e);}
});
export default router;
