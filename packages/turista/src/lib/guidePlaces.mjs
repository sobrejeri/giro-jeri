// A região agrupa a navegação. O município identifica o local do atrativo.
const prefeituraJijoca = 'Prefeitura de Jijoca de Jericoacoara';
const cadastroJijoca = 'https://www.jijocadejericoacoara.ce.gov.br/pontosturisticos.php?id=';
const atrativosJijoca = 'https://www.jijocadejericoacoara.ce.gov.br/informa/1973/atrativos-tur-sticos';
const relatorioParque = 'https://www.gov.br/icmbio/pt-br/assuntos/biodiversidade/unidade-de-conservacao/unidades-de-biomas/marinho/lista-de-ucs/parna-de-jericoacoara/arquivos/relatorio_pesquisadores.pdf';
const apuracaoBuracos = 'https://www.opovo.com.br/noticias/ceara/2019/10/05/entenda-por-que-a-cor-azul-turquesa-se-formou-em-duas-lagoas-proximas-de-jericoacoara.html';

export const guidePlaces = [
  {
    slug: 'pedra-furada',
    name: 'Pedra Furada',
    municipality: 'Jijoca de Jericoacoara',
    region: 'jeri',
    type: 'Formação rochosa',
    summary: 'Depois da Praia da Malhada, a costa da vila dá lugar a um trecho de rochas. Ali fica o arco da Pedra Furada.',
    sections: [
      {
        title: 'O que abriu o arco?',
        text: 'As ondas desgastaram a rocha ao longo do tempo, abrindo a passagem que dá nome à Pedra Furada.'
      },
      {
        title: 'Como é a caminhada?',
        text: 'Há uma trilha pelo Serrote e um caminho pela praia que depende da maré baixa. Confira a maré para a ida e a volta antes de escolher o percurso.',
        source: atrativosJijoca,
        sourceLabel: prefeituraJijoca
      }
    ],
    source: cadastroJijoca + '10',
    sourceLabel: prefeituraJijoca,
    keywords: 'arco rocha trilha caminhada maré erosão ondas serrote',
    related: ['praia-da-malhada', 'serrote']
  },
  {
    slug: 'lagoa-do-paraiso',
    name: 'Lagoa do Paraíso',
    municipality: 'Jijoca de Jericoacoara',
    region: 'jeri',
    type: 'Lagoa de água doce',
    summary: 'Lagoa do Paraíso é o nome da porção norte da Lagoa de Jijoca. A areia clara aparece sob a água doce junto às margens.',
    sections: [
      {
        title: 'Como surgiu a lagoa?',
        text: 'Na planície costeira, as dunas se deslocaram e represaram os córregos Paraguai e Mourão. A água acumulada faz parte da paisagem que se vê hoje.'
      },
      {
        title: 'Onde ficam as redes na água?',
        text: 'As redes e os restaurantes ficam em áreas de apoio à beira da lagoa. Para combinar o encontro com um motorista, informe a margem ou o estabelecimento que pretende visitar.',
        source: 'https://www.jijocadejericoacoara.ce.gov.br/informa/1974/d-vidas-frequentes',
        sourceLabel: prefeituraJijoca
      }
    ],
    source: cadastroJijoca + '6',
    sourceLabel: prefeituraJijoca,
    keywords: 'lagoa paraíso jijoca água doce redes banho córregos lagoa de jijoca',
    related: ['lagoa-azul', 'buraco-azul-caicara']
  },
  {
    slug: 'lagoa-azul',
    name: 'Lagoa Azul',
    municipality: 'Cruz',
    region: 'regiao',
    type: 'Lagoa de água doce',
    summary: 'A Lagoa Azul é um braço da Lagoa de Jijoca no município de Cruz. Integra a área de proteção ambiental que abrange Cruz e Jijoca de Jericoacoara.',
    sections: [
      {
        title: 'Qual é a relação com a Lagoa do Paraíso?',
        text: 'O levantamento do parque identifica Lagoa Azul e Lagoa do Paraíso como partes da Lagoa de Jijoca. A Lagoa Azul fica do lado de Cruz.',
        source: relatorioParque + '#page=87',
        sourceLabel: 'ICMBio · levantamento dos atrativos'
      },
      {
        title: 'O que se pode fazer na área de proteção?',
        text: 'A secretaria estadual lista a canoagem e o stand up paddle entre as atividades da APA. Consulte o ponto de acesso e a oferta no dia da visita.'
      }
    ],
    source: 'https://www.ce.gov.br/sema/gestao-de-ucs/unidades-de-conservacao-uso-sustentavel/areas-de-protecao-ambiental/apa-da-lagoa-da-jijoca/',
    sourceLabel: 'Secretaria do Meio Ambiente e Mudança do Clima do Ceará',
    keywords: 'lagoa azul água doce canoagem sup stand up paddle braço lagoa de jijoca',
    related: ['lagoa-do-paraiso', 'buraco-azul-caicara']
  },
  {
    slug: 'praia-da-malhada',
    name: 'Praia da Malhada',
    municipality: 'Jijoca de Jericoacoara',
    region: 'jeri',
    type: 'Praia',
    summary: 'A leste da enseada de Jericoacoara, a Praia da Malhada reúne mar aberto e trechos de rocha. Também é procurada para o surfe.',
    sections: [
      {
        title: 'O que muda com a maré?',
        text: 'Quando a água recua, podem aparecer piscinas entre as rochas. Consulte a maré local ao planejar a caminhada.',
        source: atrativosJijoca,
        sourceLabel: prefeituraJijoca
      },
      {
        title: 'Onde ela fica em relação à vila?',
        text: 'A Malhada fica além da enseada, no lado leste da vila. Seguindo pela costa nessa direção, o trecho rochoso leva à região da Pedra Furada.',
        source: cadastroJijoca + '10',
        sourceLabel: prefeituraJijoca
      }
    ],
    source: cadastroJijoca + '14',
    sourceLabel: prefeituraJijoca,
    keywords: 'praia malhada pedras maré piscinas naturais surfe surf mar aberto',
    related: ['pedra-furada', 'serrote']
  },
  {
    slug: 'serrote',
    name: 'Serrote',
    municipality: 'Jijoca de Jericoacoara',
    region: 'jeri',
    type: 'Mirante natural',
    summary: 'Dois morros de rocha formam o Serrote, junto à Vila de Jericoacoara. Da trilha se veem a vila, o mar e os campos de dunas.',
    sections: [
      {
        title: 'O que diferencia o Serrote das dunas?',
        text: 'Os morros têm uma base rochosa e trechos com arbustos. A elevação serve de abrigo para a vila diante do vento e da areia que se desloca.'
      },
      {
        title: 'O que se encontra no caminho?',
        text: 'O farol fica no alto do Serrote. A trilha pelo morro também é um dos caminhos para a Pedra Furada.',
        source: atrativosJijoca,
        sourceLabel: prefeituraJijoca
      }
    ],
    source: cadastroJijoca + '17',
    sourceLabel: prefeituraJijoca,
    keywords: 'serrote morro mirante caminhada trilha farol vista dunas',
    related: ['pedra-furada', 'praia-da-malhada', 'igreja-nossa-senhora-de-fatima']
  },
  {
    slug: 'igreja-nossa-senhora-de-fatima',
    name: 'Igreja de Nossa Senhora de Fátima',
    municipality: 'Jijoca de Jericoacoara',
    region: 'jeri',
    type: 'Igreja',
    summary: 'Na Vila de Jericoacoara, a Igreja de Nossa Senhora de Fátima guarda uma ligação com a paisagem local. Suas paredes foram erguidas com pedras do Serrote.',
    sections: [
      {
        title: 'Quando a igreja foi construída?',
        text: 'O cadastro municipal registra a construção em 1945 e relata que os padres da Paróquia de Santa Luzia de Jijoca de Jericoacoara celebram missas na vila.'
      },
      {
        title: 'Que celebrações acontecem aqui?',
        text: 'A comunidade celebra a Coroação de Maria, os festejos da padroeira e a Missa do Galo. Para participar, consulte a programação divulgada pela paróquia.'
      }
    ],
    source: cadastroJijoca + '4',
    sourceLabel: prefeituraJijoca,
    keywords: 'igreja capela história 1945 fátima religião arquitetura missa pedras tradição',
    related: ['serrote']
  },
  {
    slug: 'lagoa-do-amancio',
    name: 'Lagoa do Amâncio',
    municipality: 'Jijoca de Jericoacoara',
    region: 'jeri',
    type: 'Lagoa interdunar',
    summary: 'O Amâncio fica entre as dunas do Parque Nacional de Jericoacoara. A paisagem acompanha o regime de chuvas.',
    sections: [
      {
        title: 'O que significa “interdunar”?',
        text: 'A água ocupa as depressões entre as dunas, sobretudo no período chuvoso. A Lagoa do Amâncio é um dos exemplos registrados pela prefeitura.'
      },
      {
        title: 'Há água para banho na data da viagem?',
        text: 'O nível depende das chuvas. Antes de incluir a parada no roteiro, pergunte ao condutor como está a lagoa e qual percurso está liberado.'
      }
    ],
    source: atrativosJijoca,
    sourceLabel: prefeituraJijoca,
    keywords: 'amâncio lagoa parque nacional dunas chuva sazonal lagoa interdunar',
    related: ['serrote', 'lagoa-do-paraiso']
  },
  {
    slug: 'mangue-seco',
    name: 'Mangue Seco',
    municipality: 'Jijoca de Jericoacoara',
    region: 'jeri',
    type: 'Manguezal',
    summary: 'No Mangue Seco, as canoas percorrem os canais do manguezal. Raízes expostas, caranguejos e cavalos-marinhos fazem parte desse ambiente.',
    sections: [
      {
        title: 'O que observar no mangue?',
        text: 'Há raízes que sustentam os troncos e outras que ajudam as plantas a respirar. Na lama entre elas vivem caranguejos e marias-farinhas. Observe os animais em seu ambiente.'
      },
      {
        title: 'O que se come na região?',
        text: 'O caranguejo também faz parte da cozinha de Mangue Seco. Barracas e restaurantes locais preparam pratos com o crustáceo. Confira o cardápio do dia.',
        source: 'https://www.jijocadejericoacoara.ce.gov.br/informa/1974/d-vidas-frequentes',
        sourceLabel: prefeituraJijoca
      }
    ],
    source: cadastroJijoca + '8',
    sourceLabel: prefeituraJijoca,
    keywords: 'mangue seco manguezal cavalo marinho fauna canoa gastronomia caranguejo',
    related: ['guriu']
  },
  {
    slug: 'guriu',
    name: 'Praia do Guriú',
    municipality: 'Camocim',
    region: 'regiao',
    type: 'Praia e manguezal',
    summary: 'A praia fica junto ao Rio Guriú, em Camocim. A travessia do rio e a trilha do mangue são referências para quem monta o roteiro.',
    sections: [
      {
        title: 'O que se vê na trilha do mangue?',
        text: 'As raízes secas expostas formam a paisagem da Trilha do Mangue do Guriú. A prefeitura também registra a observação de cavalos-marinhos na região.'
      },
      {
        title: 'Como é a travessia do rio?',
        text: 'Balsas e canoas fazem a passagem. Pergunte ao operador por qual margem o passeio chega e se inclui travessia ou visita ao mangue.'
      }
    ],
    source: 'https://camocim.ce.gov.br/pontos-turisticos/praia-do-guriu/',
    sourceLabel: 'Prefeitura de Camocim',
    keywords: 'guriú rio mangue praia travessia balsa canoa raízes trilha',
    related: ['mangue-seco', 'tatajuba']
  },
  {
    slug: 'tatajuba',
    name: 'Tatajuba',
    municipality: 'Camocim',
    region: 'regiao',
    type: 'Praia e comunidade',
    summary: 'A leste da sede de Camocim, no caminho de Jericoacoara, a paisagem de Tatajuba reúne praia e dunas. O vento também atrai praticantes de kitesurf.',
    sections: [
      {
        title: 'Por que se fala em Velha e Nova Tatajuba?',
        text: 'O avanço das dunas cobriu a antiga vila e levou moradores a se deslocar. A Nova Tatajuba conserva no nome a memória dessa mudança.',
        source: relatorioParque + '#page=91',
        sourceLabel: 'ICMBio · levantamento das comunidades'
      },
      {
        title: 'Que duna aparece nos roteiros?',
        text: 'A prefeitura destaca a Duna do Funil, também chamada de Morro Branco. Consulte as paradas descritas no passeio para saber se ele passa por lá.'
      }
    ],
    source: 'https://camocim.ce.gov.br/pontos-turisticos/praia-da-tatajuba/',
    sourceLabel: 'Prefeitura de Camocim',
    keywords: 'tatajuba praia dunas kitesurf litoral oeste velha nova tatajuba morro branco funil',
    related: ['guriu']
  },
  {
    slug: 'barrinha',
    name: 'Praia da Barrinha',
    municipality: 'Acaraú',
    region: 'regiao',
    type: 'Praia',
    summary: 'Na Praia da Barrinha, em Acaraú, a areia forma dunas à beira do litoral. Durante as chuvas, pode haver acúmulo de água nos espaços entre elas.',
    sections: [
      {
        title: 'O que a paisagem tem além do mar?',
        text: 'Na estação chuvosa podem se formar piscinas entre as dunas. Se essa for a razão da visita, confirme as condições na comunidade antes de sair.'
      },
      {
        title: 'Quais são os sabores da Barrinha?',
        text: 'Peixes e crustáceos fazem parte dos pratos que a prefeitura descreve para a praia. Pergunte aos restaurantes o que há no cardápio do dia.'
      }
    ],
    source: 'https://www.acarau.ce.gov.br/pontosturisticos.php?id=2',
    sourceLabel: 'Prefeitura de Acaraú',
    keywords: 'barrinha acaraú praia dunas sazonal peixes crustáceos frutos do mar',
    related: ['buraco-azul-castelhano']
  },
  {
    slug: 'buraco-azul-caicara',
    name: 'Buraco Azul de Caiçara',
    municipality: 'Cruz',
    region: 'prea',
    type: 'Lagoa artificial',
    summary: 'Em Caiçara, distrito de Cruz, a água das chuvas ocupou uma área escavada para a retirada de material usado na rodovia CE-182.',
    sections: [
      {
        title: 'Como a lagoa ganhou notoriedade?',
        text: 'Em entrevista em 2019, um morador de Caiçara contou que a área já havia acumulado água em anos anteriores. Com as chuvas daquele ano, a cheia atraiu visitantes.',
        source: apuracaoBuracos,
        sourceLabel: 'O POVO · entrevista com morador de Caiçara'
      },
      {
        title: 'Qual nome devo confirmar no passeio?',
        text: 'Peça ao operador que confirme “Buraco Azul de Caiçara, em Cruz”. Castelhano, no município de Acaraú, tem outro local conhecido como Buraco Azul.'
      }
    ],
    source: 'https://repositorio.ufc.br/bitstream/riufc/71004/3/2022_dis_fffarias.pdf#page=76',
    sourceLabel: 'Universidade Federal do Ceará · pesquisa sobre o município de Cruz',
    keywords: 'buraco azul caiçara cruz lago artificial chuva escavação rodovia',
    related: ['buraco-azul-castelhano', 'lagoa-azul']
  },
  {
    slug: 'buraco-azul-castelhano',
    name: 'Buraco Azul de Castelhano',
    municipality: 'Acaraú',
    region: 'regiao',
    type: 'Lagoa artificial',
    summary: 'Castelhano é a localidade de Acaraú onde uma escavação alagada pelas chuvas ficou conhecida como Buraco Azul.',
    sections: [
      {
        title: 'O que se sabe sobre sua origem?',
        text: 'Em 2019, a imprensa cearense registrou o acúmulo de água em áreas de retirada de material para uma estrada. Castelhano e Caiçara ganharam notoriedade na mesma época.',
        source: apuracaoBuracos,
        sourceLabel: 'O POVO · reportagem sobre a formação das lagoas'
      },
      {
        title: 'Como planejar uma visita a Castelhano?',
        text: 'Informe ao operador que o destino é Castelhano, em Acaraú, e confirme se o acesso está permitido na data pretendida. Horários e serviços de Caiçara se referem ao outro local.'
      }
    ],
    source: 'https://www.opovo.com.br/noticias/ceara/2019/09/30/buraco-azul--se-torna-ponto-turistico-em-acarau.html',
    sourceLabel: 'O POVO · registro dos locais em Castelhano e Caiçara',
    keywords: 'buraco azul castelhano acaraú lago artificial localização chuvas',
    related: ['buraco-azul-caicara', 'barrinha']
  }
];

export const placePath = slug => '/destinos/' + slug + '/';
export const findPlace = slug => guidePlaces.find(place => place.slug === slug);
