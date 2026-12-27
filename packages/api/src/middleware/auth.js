import { createClient } from '@supabase/supabase-js';
import { supabase } from '../supabase.js';
import { acessoVencida } from '../lib/mensalidade.js';
import { agenciaBloqueada } from '../services/mensalidade.js';
import { acessoVendedor, desativadoPode, PAUSADO, SO_DA_AGENCIA, VENDEDOR_BLOQUEADO } from '../lib/vendedores.js';
import { atendeReserva, vendedorLogado } from '../services/vendedores.js';

// ── Autentica o JWT do Supabase ────────────────────────
export async function authenticate(req, res, next) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Token de autenticação não fornecido' });
  }

  const token = header.split(' ')[1];

  try {
    const { data: { user }, error } = await supabase.auth.getUser(token);
    if (error || !user) {
      return res.status(401).json({ error: 'Token inválido ou expirado' });
    }

    // Profile lookup usa service role para não depender de RLS (auth_id pode
    // ainda não ter sido vinculado, ou a policy pode bloquear o SELECT).
    const { data: profile, error: profileError } = await supabase
      .from('users')
      .select('id, full_name, email, phone, user_type, is_active, preferred_region_id')
      .eq('auth_id', user.id)
      .single();

    if (profileError || !profile) {
      console.warn('[auth] perfil não encontrado auth_id=%s err=%s', user.id, profileError?.message);
      return res.status(401).json({ error: 'Perfil não encontrado' });
    }

    if (!profile.is_active) {
      console.warn('[auth] conta inativa id=%s type=%s', profile.id, profile.user_type);
      if (profile.user_type === 'seller') return res.status(403).json({ error: VENDEDOR_BLOQUEADO, code: 'vendedor_sem_acesso' });
      return res.status(403).json({ error: 'Conta suspensa ou inativa' });
    }

    req.user = profile;
    if (profile.user_type === 'seller' && !(await entrarComoVendedor(req, res))) return undefined;
    // Cliente com o JWT do usuário para queries que precisam de RLS
    req.supabase = createClient(
      process.env.SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY,
      { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { autoRefreshToken: false, persistSession: false } }
    );
    next();
  } catch {
    return res.status(401).json({ error: 'Erro ao validar autenticação' });
  }
}

const SOLICITACOES = /^\/api\/(transfers\/quotes|tour-quotes)\/pending/;
// Vendedor: trabalha em nome da agência (`req.user` passa a ser ela) e só nas
// rotas da lista. `req.vendedor` diz quem é a pessoa. Devolve false se já respondeu.
async function entrarComoVendedor(req, res) {
  const acesso = acessoVendedor(req.method, req.originalUrl);
  if (!acesso) { res.status(403).json({ error: SO_DA_AGENCIA, code: 'so_da_agencia' }); return false; }
  const quem = await vendedorLogado(req.user);
  if (quem.erro) { res.status(quem.status).json({ error: quem.erro, code: 'vendedor_sem_acesso' }); return false; }
  if (acesso.modo !== 'proprio' && quem.vendedor.pausado) {
    if (!desativadoPode(req.method, req.originalUrl)) { res.status(403).json({ error: PAUSADO, code: 'vendedor_desativado' }); return false; }
    if (SOLICITACOES.test(req.originalUrl)) { res.json([]); return false; }
  }
  if (acesso.reserva && !(await atendeReserva(quem.vendedor.id, acesso.reserva))) {
    res.status(404).json({ error: 'Esta reserva não está nos seus atendimentos.' }); return false;
  }
  req.vendedor = quem.vendedor; req.agencia = quem.agencia;
  if (acesso.modo !== 'proprio') req.user = quem.agencia;
  return true;
}

// ── Verifica roles ─────────────────────────────────────
export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Não autenticado' });
    if (!roles.includes(req.user.user_type)) {
      return res.status(403).json({
        error: `Acesso restrito. Requerido: ${roles.join(' ou ')}`,
      });
    }
    next();
  };
}

export const requireAdmin    = requireRole('admin');

// Painel da agência: com a mensalidade vencida, só passa o necessário para
// CONCLUIR o que já foi assumido (ver acessoVencida). O que é novo responde 402.
const soOperador = requireRole('operator', 'admin');
export function requireOperator(req, res, next) {
  soOperador(req, res, async () => {
    if (req.user.user_type !== 'operator' || !(await agenciaBloqueada(req.user.id))) return next();
    req.mensalidadeVencida = true;
    const acesso = acessoVencida(req.method, req.originalUrl);
    if (acesso === 'livre') return next();
    if (acesso === 'vazio') return res.json([]);
    return res.status(402).json({ error: 'Mensalidade vencida. Você pode concluir o que já está em aberto; para algo novo, faça o pagamento.', code: 'mensalidade_vencida' });
  });
}
export const requireAgency   = requireRole('agency', 'operator', 'admin');
export const requireAny      = requireRole('tourist', 'agency', 'operator', 'admin', 'finance');
