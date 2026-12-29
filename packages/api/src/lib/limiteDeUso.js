import { createHash } from 'node:crypto';

// Quem está usando a API, para o limite de requisições. Com login, cada sessão
// tem a sua conta: a agência e os vendedores no mesmo Wi-Fi não dividem a cota
// (cada painel aberto consulta o servidor umas 30 vezes por minuto). Sem login,
// vale o endereço. O token não é conferido aqui, por isso existe também um teto
// por endereço em index.js.
export function chaveDeUso(req) {
  const token = /^Bearer\s+(\S+)$/i.exec(req.headers?.authorization || '')?.[1];
  return token ? 'sessao:' + createHash('sha256').update(token).digest('base64url') : req.ip;
}
