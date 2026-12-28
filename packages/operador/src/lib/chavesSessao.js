// Sessão do painel no navegador. Turista, operador e admin dividem o mesmo domínio
// e o localStorage é por domínio, não por pasta: sem prefixo próprio, entrar em um
// app derrubava a sessão do outro. O site do turista usa estas chaves para abrir o
// painel já com a pessoa dentro (turista/src/lib/chegadaLogin.js).
export const CHAVES_SESSAO = { token: 'giro_coop_token', refresh: 'giro_coop_refresh', user: 'giro_coop_user' }
