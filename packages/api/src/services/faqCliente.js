import { encontrarFAQ, normalizarPergunta, responderFAQ } from '../lib/faqTuriva.js';

const norm = normalizarPergunta;
const aereo = (s) => /\b(?:voo|voos|helicoptero|panoramico)\b/.test(s);
const porNome = (palavras, incluirAereo = false) => (c) => c.tipo === 'passeio' && (incluirAereo || !aereo(norm(c.nome))) && palavras.some(x => new RegExp('(?:^| )'+x+'(?: |$)').test(norm(c.nome)));
const jeri = (s) => /\b(?:vila de )?(?:jericoacoara|jeri)\b/.test(s) && !/\baeroporto\b|\bjjd\b/.test(s);
const fortaleza = (s) => /\bfortaleza\b|\bfor\b/.test(s);
const aeroportoJeri = (s) => /\bjjd\b/.test(s) || (/\baeroporto\b/.test(s) && /\b(?:jeri|jericoacoara|cruz)\b/.test(s));
const prea = (s) => /\bprea\b/.test(s);
const rota = (origem, destino) => (c) => {
  if (c.tipo !== 'translado') return false;
  const [a,b] = c.nome.split('→').map(norm);
  return !!b && origem(a) && destino(b);
};
const destinosRota = (s) => /\b(?:parnaiba|barra grande|barreirinhas)\b/.test(s);
const selecao = {
  T025: porNome(['litoral leste','lado leste']), T026: porNome(['litoral oeste','lado oeste']),
  T027: porNome(['tatajuba']), T028: porNome(['barrinha']), T029: porNome(['lagoa do paraiso','buraco azul']),
  T030: porNome(['voo','helicoptero','voos'], true),
  T041: rota(fortaleza,jeri), T042: rota(aeroportoJeri,jeri), T043: rota(fortaleza,prea),
  T047: (c) => rota(destinosRota,()=>true)(c) || rota(()=>true,destinosRota)(c), 
};
const SUGESTOES = [
  ['passeio','pt','É a minha primeira vez em Jericoacoara. Que passeio vocês indicam?'],
  ['translado','pt','Como chego a Jericoacoara? Que translados vocês têm?'],
  ['reserva','pt','Como funciona a reserva e o pagamento do sinal?'],
  ['guia','pt','O que vale a pena conhecer em Jericoacoara e na região?'],
  ['passeio','en',"It's my first time in Jericoacoara. Which tour do you recommend?"],
  ['translado','en','How do I get to Jericoacoara? Which transfers do you offer?'],
  ['reserva','en','How do booking and the deposit work?'],
  ['guia','en','What is worth seeing in Jericoacoara and the surrounding area?'],
  ['passeio','es','Es mi primera vez en Jericoacoara. ¿Qué paseo recomiendan?'],
  ['translado','es','¿Cómo llego a Jericoacoara? ¿Qué traslados tienen?'],
  ['reserva','es','¿Cómo funcionan la reserva y el pago de la seña?'],
  ['guia','es','¿Qué vale la pena conocer en Jericoacoara y alrededores?'],
];
const atalhos = new Map(SUGESTOES.map(([tipo,idioma,pergunta])=>[norm(pergunta), {tipo,idioma}]));
const TEXTOS = {
  pt: {
    reserva:'1. Selecione uma cidade liberada, escolha um passeio ou translado e adicione ao **Carrinho**.\n2. Revise data, horário, passageiros, veículo e embarque. Entre com WhatsApp e código para enviar o pedido (nome só para número novo).\n3. Aguarde o aceite ou uma proposta, se estiver sob cotação. Enviar o pedido não custa nada.\n4. Após o aceite, pague a **Taxa de Reserva** exibida (uma porcentagem do total, que depende do serviço e da agência). Pague o saldo indicado diretamente ao prestador no embarque.\n\n[Minhas reservas](/minhas-reservas)',
    passeio:'Confira estas opções do catálogo para começar. Os roteiros, horários e inclusões variam; abra a oferta para conferir e pedir a cotação.\n\n[Ver passeios](/passeios)',
    translado:'Confira os translados disponíveis no catálogo. Informe aeroporto ou origem, hospedagem, data, horário, passageiros e bagagens.\n\n[Ver translados](/transfers)',
    guia:'Explore os guias de Jericoacoara e Preá para escolher os pontos turísticos e organizar seu roteiro.\n\n[Guia de Jericoacoara](/jericoacoara)\n[Guia do Preá](/prea)',
  },
  en:{
    reserva:'1. Select an available city, choose a tour or transfer and add it to the **Cart**.\n2. Review the date, time, guests, vehicle and pickup. Sign in using your WhatsApp number and code (name only for a new number).\n3. Wait for acceptance or a quote. Sending a request is free.\n4. After acceptance, pay the displayed **Booking deposit** (a percentage of the total that depends on the service and the agency). Pay the remaining balance directly to the provider at pickup.\n\n[My bookings](/minhas-reservas)',
    passeio:'Explore these options from our catalog. Check the itinerary, times and inclusions before requesting a quote.\n\n[See tours](/passeios)',
    translado:'Explore the available transfers. Enter the airport or pickup location, accommodation, date, time, passengers and luggage.\n\n[See transfers](/transfers)',
    guia:'Explore the Jericoacoara and Preá guides to plan your trip.\n\n[Jericoacoara guide](/jericoacoara)\n[Preá guide](/prea)',
  },
  es:{
    reserva:'1. Elige una ciudad disponible, un paseo o traslado y agrégalo al **Carrito**.\n2. Revisa fecha, hora, viajeros, vehículo y recogida. Accede con WhatsApp y código (el nombre solo se pide para números nuevos).\n3. Espera la aceptación o una cotización. Enviar la solicitud no tiene costo.\n4. Tras la aceptación, paga el **anticipo de reserva** indicado (un porcentaje del total que depende del servicio y de la agencia). Paga el saldo indicado al prestador al embarcar.\n\n[Mis reservas](/minhas-reservas)',
    passeio:'Explora estas opciones del catálogo. Comprueba el itinerario, horarios e inclusiones antes de solicitar una cotización.\n\n[Ver paseos](/passeios)',
    translado:'Consulta los traslados del catálogo. Indica aeropuerto u origen, alojamiento, fecha, hora, pasajeros y equipaje.\n\n[Ver traslados](/transfers)',
    guia:'Explora las guías de Jericoacoara y Preá para organizar tu viaje.\n\n[Guía de Jericoacoara](/jericoacoara)\n[Guía de Preá](/prea)',
  }
};

/** Só consulta o catálogo público nos assuntos de serviço identificados sem ambiguidade.
 * Nenhuma chamada ao modelo: cards contêm o preço da vitrine, não texto gerado.
 * Em falha, devolve o FAQ com link de consulta, sem afirmar disponibilidade. */
export async function responderFAQCliente(pergunta, catalogo) {
  const atalho = atalhos.get(norm(pergunta));
  const item = encontrarFAQ('turista', pergunta);
  if (!atalho && !item) return null;
  const tipo = atalho?.tipo || (item?.id === 'T071' ? 'reserva' : null);
  const idioma = atalho?.idioma || 'pt';
  const texto = tipo ? TEXTOS[idioma][tipo] : responderFAQ('turista', pergunta);
  const filtro = tipo === 'passeio' ? porNome(['litoral leste','lado leste','litoral oeste','lado oeste','lagoa do paraiso']) :
    tipo === 'translado' ? rota(s=>fortaleza(s)||aeroportoJeri(s),jeri) :
    selecao[item?.id];
  let cartoes = [];
  if (filtro) {
    try {
      const c = await catalogo();
      cartoes = [...(c?.cartoes?.values() || [])].filter(filtro).slice(0,3);
    } catch { /* Banco indisponível: ainda entrega texto e link, sem preço inventado. */ }
  }
  return { texto, extras: {cartoes, conferir:false} };
}
