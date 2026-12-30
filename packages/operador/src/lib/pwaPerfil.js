// Identidades instaláveis independentes; as permissões continuam no servidor.
export const PERFIS_PWA = Object.freeze({
  agencia: { nome: 'Turiva Agência', curto: 'Turiva Agência', titulo: 'Agência', descricao: 'Gestão da empresa, reservas e atendimento.', detalhes: ['Reservas e cotações do dia', 'Caixa, catálogo e equipe', 'A sua loja com link próprio'] },
  vendas: { nome: 'Turiva Vendas', curto: 'Turiva Vendas', titulo: 'Vendas', descricao: 'Cotações, vendas, caixa e comissões.', detalhes: ['Seus pedidos e cotações', 'Seu caixa e seus clientes', 'Suas vendas e comissões'] },
  motorista: { nome: 'Turiva Motorista', curto: 'Turiva Motorista', titulo: 'Motorista', descricao: 'Fila, serviços e repasses da equipe.', detalhes: ['Sua posição na fila', 'Pedidos e disponibilidade', 'Seus serviços e repasses'] },
})
export const PWA_PERFIL = import.meta.env?.VITE_TURIVA_PWA || ''
export const identidadePwa = PERFIS_PWA[PWA_PERFIL] || null
export function perfilDaConta(user) {
  if (user?.user_type === 'operator') return 'agencia'
  if (user?.user_type === 'seller') return user.vendedor?.motorista ? 'motorista' : 'vendas'
  if (user?.user_type === 'admin') return 'admin'
  return null
}
export function aceitaPerfilPwa(user, perfil = PWA_PERFIL) {
  return !perfil || perfilDaConta(user) === perfil
}
export function chavesDoPwa(perfil = PWA_PERFIL) {
  const prefixo = PERFIS_PWA[perfil] ? `giro_coop_${perfil}` : 'giro_coop'
  return { token: `${prefixo}_token`, refresh: `${prefixo}_refresh`, user: `${prefixo}_user` }
}
export function enderecoPwa(perfil, base = import.meta.env?.BASE_URL || '/') {
  if (!PERFIS_PWA[perfil] && perfil !== 'admin' && perfil !== 'operador') return null
  const raiz = base.replace(/\/(operador|agencia|vendas|motorista|admin)\/$/, '/').replace(/\/$/, '')
  return `${raiz}/${perfil}/`
}
export const orientacaoPwa = (user) => {
  const p = perfilDaConta(user)
  return p ? `Esta conta pertence ao ${PERFIS_PWA[p]?.nome || 'Turiva Admin'}. Abra o aplicativo correspondente ou entre com outra conta.` : 'Esta conta não pertence a este painel.'
}
