// Sessões isoladas por aplicativo. O painel legado continua usando as chaves
// que o visitante recebe ao confirmar o WhatsApp no site do turista.
import { chavesDoPwa } from './pwaPerfil.js'
export const CHAVES_SESSAO = chavesDoPwa()
