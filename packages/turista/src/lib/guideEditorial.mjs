import { findPlace, placePath } from './guidePlaces.mjs';

const atrativosJijoca = 'https://www.jijocadejericoacoara.ce.gov.br/informa/1973/atrativos-tur-sticos';
const planoDaOrlaCruz = 'https://prefeitura.cruz.ce.gov.br/wp-content/uploads/2024/02/PGI-CRUZ-VERSAO-FINAL.pdf';
const noticias = { link: '/eventos/', action: 'Ver novidades da região' };
const transfers = { link: '/transfers', action: 'Consultar transfers' };

function sobreDestino(placeSlug) {
  const place = findPlace(placeSlug);
  return {
    placeSlug,
    destination: place.region,
    source: place.source,
    link: placePath(placeSlug),
    action: 'Conhecer destino'
  };
}

export const editorial = [
  {
    ...sobreDestino('pedra-furada'),
    id: 'pedra-furada',
    kind: 'local',
    title: 'Como surgiu a Pedra Furada?',
    text: 'O arco surgiu do desgaste da rocha pelas ondas. Quem sai da vila encontra esse trecho da costa depois da Praia da Malhada.',
    keywords: 'pedra furada arco erosão rocha origem trilha caminhada'
  },
  {
    ...sobreDestino('lagoa-do-paraiso'),
    id: 'lagoa-paraiso',
    kind: 'local',
    title: 'Onde fica a Lagoa do Paraíso?',
    text: 'Paraíso é o nome dado à parte norte da Lagoa de Jijoca. A lagoa é de água doce e recebe água dos córregos Paraguai e Mourão.',
    keywords: 'lagoa paraíso jijoca localização água doce'
  },
  {
    ...sobreDestino('lagoa-do-amancio'),
    id: 'lagoas-dunas',
    kind: 'natureza',
    title: 'Como surgem as lagoas entre as dunas?',
    text: 'As chuvas enchem as depressões entre as dunas do Parque Nacional de Jericoacoara. A Lagoa do Amâncio é um exemplo. O nível da água muda conforme a estação.',
    keywords: 'lagoa interdunar chuva dunas amâncio formação água curiosidade'
  },
  {
    ...sobreDestino('praia-da-malhada'),
    id: 'malhada',
    kind: 'local',
    title: 'O que ver na Praia da Malhada?',
    text: 'Quando a maré baixa, a água retida entre as rochas pode formar piscinas naturais. No mar aberto, a praia também atrai surfistas.',
    keywords: 'praia malhada piscina natural surfe surf maré baixa',
    source: atrativosJijoca
  },
  {
    ...sobreDestino('igreja-nossa-senhora-de-fatima'),
    id: 'igreja',
    kind: 'historia',
    title: 'De onde vieram as pedras da igreja de Jeri?',
    text: 'A igreja da vila foi construída em 1945 com pedras do Serrote. A comunidade mantém a devoção a Nossa Senhora de Fátima.',
    keywords: 'igreja história capela arquitetura 1945 fátima religião curiosidade'
  },
  {
    ...noticias,
    id: 'croche',
    kind: 'cultura',
    destination: 'jeri',
    title: 'O que o crochê tem a ver com a história de Jijoca?',
    text: 'O crochê atravessa gerações de artesãs no município. Ao conhecer uma peça, pergunte quem a fez e com quem aprendeu os pontos. Essa conversa ajuda a conhecer a história do artesanato local.',
    keywords: 'crochê artesanato cultura tradição lembrança artesãs trabalhos manuais',
    source: atrativosJijoca
  },
  {
    ...sobreDestino('mangue-seco'),
    id: 'mangue',
    kind: 'natureza',
    title: 'Que animais vivem no Mangue Seco?',
    text: 'Os canais do manguezal abrigam cavalos-marinhos. Nas áreas de lama, entre as raízes, vivem caranguejos e marias-farinhas.',
    keywords: 'mangue seco manguezal natureza fauna cavalo marinho caranguejo'
  },
  {
    ...transfers,
    id: 'prea-onde',
    kind: 'local',
    destination: 'prea',
    title: 'Onde fica a Praia do Preá?',
    text: 'O Preá é uma vila de pescadores do município de Cruz, no litoral cearense. A Vila de Jericoacoara fica no município vizinho de Jijoca de Jericoacoara.',
    keywords: 'preá praia cruz ceará localização onde município vila pescadores vizinha',
    source: planoDaOrlaCruz + '#page=77'
  },
  {
    ...noticias,
    id: 'prea-kite',
    kind: 'natureza',
    destination: 'prea',
    title: 'Por que o Preá é conhecido pelo kitesurf?',
    text: 'Os ventos da Praia do Preá atraem praticantes de kitesurf, e há escolas na vila. Para uma aula, consulte as condições do dia e a orientação do instrutor.',
    keywords: 'preá kite kitesurf kitesurfe vento esporte aula escola velejo',
    source: 'https://prefeitura.cruz.ce.gov.br/wp-content/uploads/2025/11/Lei-906-2025-PPA.pdf#page=26'
  },
  {
    ...noticias,
    id: 'prea-mundial',
    kind: 'curiosidade',
    destination: 'prea',
    title: 'O Preá já sediou um mundial de kitesurf?',
    text: 'Em novembro de 2018, a praia recebeu o Ceará Kite Pro, sexta etapa do circuito GKA Kite-Surf World Tour. A competição reuniu atletas do freestyle strapless, modalidade em que os pés ficam livres sobre a prancha.',
    keywords: 'preá mundial campeonato kitesurf 2018 gka história curiosidade esportes',
    source: 'https://www.gkakiteworldtour.com/kswt-brazil-single-eliminations/'
  },
  {
    ...noticias,
    id: 'prea-regras',
    kind: 'guia',
    destination: 'prea',
    title: 'Onde praticar kitesurf no Preá?',
    text: 'A Lei Municipal 690/2020 de Cruz identifica na Praia do Preá os trechos reservados aos banhistas, onde o kite é proibido. Consulte o texto da prefeitura e a sinalização na praia ao combinar o ponto de encontro com a escola.',
    keywords: 'preá regras área kite kitesurf região aula escola praia',
    source: 'https://prefeitura.cruz.ce.gov.br/consultar-legislacao/legislacao-municipal/lei-6902020/'
  },
  {
    ...transfers,
    id: 'prea-jeri',
    kind: 'transporte',
    destination: 'ambos',
    title: 'Como organizar um roteiro entre Preá e Jericoacoara?',
    text: 'O mapa de acessos do ICMBio identifica o trajeto do Preá à Vila de Jericoacoara pelo parque. Ao pedir o transfer, indique em que vila será o embarque e o endereço de chegada. Confirme o percurso com o operador.',
    keywords: 'preá jericoacoara roteiro transfer transporte viagem chegar deslocamento acesso parque',
    source: 'https://www.gov.br/icmbio/pt-br/acesso-a-informacao/concessao-de-servicos-de-apoio-a-visitacao/Jericoacoara%201/contrato-e-anexos_Jeri/anexo-i-a-area-da-concessao.pdf#page=14'
  },
  {
    ...sobreDestino('mangue-seco'),
    id: 'mangue-cozinha',
    kind: 'gastronomia',
    title: 'O que provar em Mangue Seco?',
    text: 'O caranguejo aparece em pratos das barracas e dos restaurantes de Mangue Seco. Pergunte pela forma de preparo e pelo pescado disponível no dia.',
    keywords: 'gastronomia comida comer cozinha prato restaurante barraca caranguejo',
    source: 'https://www.jijocadejericoacoara.ce.gov.br/informa/1974/d-vidas-frequentes'
  },
  {
    ...noticias,
    id: 'prea-cozinha',
    kind: 'gastronomia',
    destination: 'prea',
    title: 'Quais sabores fazem parte da cozinha do Preá?',
    text: 'No Preá, a tradição pesqueira chega à mesa em pratos de frutos do mar. O plano municipal da orla também registra a cajuína, feita do suco de caju, entre os sabores encontrados na vila.',
    keywords: 'preá comida restaurante gastronomia cozinha prato peixe frutos do mar caju cajuína',
    source: planoDaOrlaCruz + '#page=79'
  },
  {
    ...noticias,
    id: 'prea-sao-jose',
    kind: 'evento',
    destination: 'prea',
    title: 'Que festejo faz parte da tradição do Preá?',
    text: 'Os Festejos de São José fazem parte do calendário cultural de Cruz. A Praia do Preá já recebeu encontros da comunidade e apresentações musicais nessas celebrações. Para uma próxima edição, consulte a programação publicada.',
    keywords: 'preá evento eventos festa festejos são josé tradição cultura música calendário',
    source: 'https://prefeitura.cruz.ce.gov.br/noite-de-show-marca-festejos-de-sao-jose-na-praia-do-prea/'
  },
  {
    ...sobreDestino('barrinha'),
    id: 'barrinha-cozinha',
    kind: 'gastronomia',
    title: 'O que se come na Praia da Barrinha?',
    text: 'O cadastro de Acaraú destaca o uso de peixes e crustáceos nos pratos servidos na praia. Vale pedir o cardápio ao estabelecimento escolhido para a parada.',
    keywords: 'barrinha frutos do mar peixe crustáceos restaurante almoço gastronomia prato'
  },
  {
    ...sobreDestino('tatajuba'),
    id: 'tatajuba-historia',
    kind: 'historia',
    title: 'Por que há uma Velha e uma Nova Tatajuba?',
    text: 'Na antiga vila de pescadores, o deslocamento das dunas cobriu as casas. Os moradores se mudaram e formaram novos núcleos, entre eles a Nova Tatajuba.',
    keywords: 'tatajuba história comunidade pescadores vila soterrada areia vila velha',
    source: 'https://www.gov.br/icmbio/pt-br/assuntos/biodiversidade/unidade-de-conservacao/unidades-de-biomas/marinho/lista-de-ucs/parna-de-jericoacoara/arquivos/relatorio_pesquisadores.pdf#page=91'
  },
  {
    ...sobreDestino('guriu'),
    id: 'guriu-travessia',
    kind: 'transporte',
    title: 'Como se atravessa o Rio Guriú?',
    text: 'Em Camocim, a travessia do Rio Guriú pode ser feita de balsa ou canoa. Se o seu passeio inclui a passagem, confirme com o operador a margem de embarque e o que está incluído.',
    keywords: 'guriú rio travessia balsa canoa transporte litoral oeste'
  }
];
