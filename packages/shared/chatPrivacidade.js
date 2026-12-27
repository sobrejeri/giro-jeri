// Texto de transparência do assistente; não pressupõe ativação de ZDR na conta.
// Política e link são os mesmos no chat de turistas e no painel da agência.
export const PRIVACIDADE_CHAT = {
  pt: {
    titulo:'Assistente virtual e inteligência artificial', link:'Privacidade', data:'27 de dezembro de 2026',
    aviso:'Respostas prontas ou IA via Groq. Não envie nomes, documentos, senhas ou dados de cartão.',
    avisoCurto:'A IA pode errar. Não envie dados pessoais.',
    corpo:[
      'O assistente responde a dúvidas sobre o Turiva e não executa reservas, pagamentos, cancelamentos ou despachos. A conversa fica na memória do aparelho enquanto a página é usada. O Turiva não mantém um histórico desse chat no seu banco de dados.',
      'Perguntas correspondentes à base de respostas são atendidas pelo próprio Turiva. Para dúvidas que precisem de inteligência artificial, o conteúdo necessário da conversa e informações gerais do serviço podem ser enviados à Groq, que processa dados nos Estados Unidos. A solicitação pode incluir informações do plano da agência quando pertinentes. Não enviamos registros de reservas ou de passageiros para o modelo.',
      'A Groq informa que normalmente não retém o conteúdo das consultas de inferência, mas pode mantê-lo temporariamente, por até 30 dias, para tratar falhas e investigar abusos, conforme suas configurações e obrigações legais. Metadados técnicos de uso podem ser mantidos. Consulte a documentação de dados da Groq.',
      'Não informe nome completo, CPF, passaporte, endereço, dados de passageiros, senhas, códigos de acesso ou de conclusão, dados bancários ou de cartão. O Turiva aplica filtros para reduzir dados identificáveis, mas eles não substituem esse cuidado. Para atendimento de um caso específico, utilize o canal oficial. Confira as informações do assistente na página do serviço.',
    ],
  },
  en: {
    titulo:'Virtual assistant and artificial intelligence', link:'Privacy', data:'December 27, 2026',
    aviso:'Prepared answers or AI via Groq. Do not send names, documents, passwords or card details.',
    avisoCurto:'AI can make mistakes. Do not send personal data.',
    corpo:[
      'The assistant answers questions about Turiva. It cannot make bookings, payments, cancellations or dispatches. The conversation is held in device memory while the page is in use. Turiva does not maintain a database history of this chat.',
      'Questions that match the answer library are handled by Turiva. For questions that require artificial intelligence, relevant conversation content and general service information may be sent to Groq, which processes data in the United States. Requests may include relevant agency plan information. Booking and passenger records are not sent to the model.',
      'Groq states that it does not normally retain inference content, but may temporarily retain it for up to 30 days to troubleshoot errors and investigate abuse, depending on its settings and legal obligations. Technical usage metadata may be retained. See Groq’s data documentation.',
      'Do not enter full names, ID or passport numbers, addresses, passenger details, passwords, access or completion codes, bank or card data. Turiva uses filters to reduce identifiable data, but they do not replace this precaution. For issues with a specific booking, use the official support channel. Verify assistant information on the service page.',
    ],
  },
  es: {
    titulo:'Asistente virtual e inteligencia artificial', link:'Privacidad', data:'27 de diciembre de 2026',
    aviso:'Respuestas preparadas o IA vía Groq. No envíes nombres, documentos, contraseñas ni datos de tarjeta.',
    avisoCurto:'La IA puede equivocarse. No envíes datos personales.',
    corpo:[
      'El asistente responde dudas sobre Turiva. No realiza reservas, pagos, cancelaciones ni despachos. La conversación permanece en la memoria del dispositivo mientras se usa la página. Turiva no conserva un historial de este chat en su base de datos.',
      'Las preguntas que coinciden con la base de respuestas se atienden en Turiva. Si es necesaria la inteligencia artificial, el contenido relevante de la conversación y la información general del servicio pueden enviarse a Groq, que procesa datos en Estados Unidos. La solicitud puede incluir información pertinente del plan de la agencia. No enviamos al modelo registros de reservas ni de pasajeros.',
      'Groq informa que normalmente no conserva el contenido de inferencia, pero puede conservarlo temporalmente por hasta 30 días para resolver fallos e investigar abusos, según su configuración y obligaciones legales. Puede conservar metadatos técnicos de uso. Consulta su documentación de datos.',
      'No introduzcas nombres completos, documentos, pasaportes, direcciones, datos de pasajeros, contraseñas, códigos de acceso o finalización ni datos bancarios o de tarjeta. Turiva utiliza filtros para reducir datos identificables, pero no sustituyen esta precaución. Para casos específicos, utiliza el canal oficial. Confirma los datos del asistente en la página del servicio.',
    ],
  },
};
export const privacidadeChat = (idioma) => PRIVACIDADE_CHAT[String(idioma || 'pt').slice(0,2)] || PRIVACIDADE_CHAT.pt;
