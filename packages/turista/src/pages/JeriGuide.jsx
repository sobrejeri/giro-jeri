import { Link } from 'react-router-dom'

const sections = [
  { title: 'O que fazer em Jericoacoara', text: 'Organize seus passeios por região e pelo tempo que deseja passar em cada lugar. Compare roteiros pelo Litoral Leste, Litoral Oeste e Barrinha, quando disponíveis, e confira quais atrações, paradas e serviços estão incluídos antes de reservar.', link: '/passeios', action: 'Comparar passeios em Jericoacoara' },
  { title: 'Como escolher um passeio de buggy ou 4x4', text: 'Considere a quantidade de passageiros, o tipo de veículo, a duração do roteiro e se o passeio é privativo ou compartilhado. Para comparar valores, confira se o preço é por pessoa ou por veículo e se há ingressos ou refeições cobrados à parte.', link: '/passeios', action: 'Consultar roteiros e veículos' },
  { title: 'Transfer para Jericoacoara', text: 'Informe a origem, o destino, o dia, o horário, o número de passageiros e a bagagem. Se você estiver chegando de avião, considere o horário do voo e confirme o ponto de encontro. O preço pode variar conforme a rota e o veículo; consulte a cotação atual no Turiva.', link: '/transfers', action: 'Consultar transfers para Jeri' },
  { title: 'Estacionamento e chegada de carro', text: 'Antes de viajar, confira as regras de acesso de veículos ao destino, o local onde pretende estacionar e os horários de funcionamento. Na plataforma, consulte os estacionamentos disponíveis, a tarifa e as condições da reserva para o período desejado.', link: '/estacionamento', action: 'Consultar estacionamentos' },
  { title: 'O que fazer à noite e novidades da vila', text: 'Acompanhe as publicações sobre gastronomia, bares, eventos e experiências no Descubra a Vila. Confirme datas, horários e condições com o estabelecimento ou organizador, especialmente em feriados e datas comemorativas.', link: '/eventos', action: 'Descobrir novidades de Jericoacoara' },
]
export default function JeriGuide() {
  return (
    <main className="max-w-4xl mx-auto px-4 py-6 lg:py-12 space-y-5">
      <nav aria-label="Localização" className="text-sm text-gray-500"><Link to="/" className="text-brand">Início</Link> / Jericoacoara</nav>
      <header className="rounded-2xl bg-white border border-gray-100 p-5 lg:p-8">
        <p className="text-sm font-bold text-brand">Guia Turiva</p>
        <h1 className="text-2xl lg:text-4xl font-extrabold text-gray-900 mt-2">Jericoacoara: o que fazer, passeios e transfers</h1>
        <p className="text-gray-600 mt-4 leading-relaxed">Planeje sua viagem a Jeri: escolha os passeios, organize o transporte, consulte o estacionamento e descubra as novidades da vila. Use este guia para comparar opções e preparar suas reservas com antecedência.</p>
      </header>
      {sections.map(section => (
        <section key={section.title} className="rounded-2xl bg-white border border-gray-100 p-5 lg:p-7">
          <h2 className="text-xl font-bold text-gray-900">{section.title}</h2>
          <p className="text-gray-600 leading-relaxed mt-3">{section.text}</p>
          <Link to={section.link} className="inline-block font-bold text-brand mt-4 hover:underline">{section.action} →</Link>
        </section>
      ))}
      <section className="rounded-2xl bg-white border border-gray-100 p-5 lg:p-7">
        <h2 className="text-xl font-bold text-gray-900">Antes de confirmar a reserva</h2>
        <p className="text-gray-600 leading-relaxed mt-3">Confira data, horário, capacidade do veículo, ponto de embarque, itens incluídos, condições de alteração e cancelamento. Não utilize preços de publicações antigas como cotação: consulte os valores atuais na plataforma.</p>
        <Link to="/cancelamento" className="inline-block font-bold text-brand mt-4 hover:underline">Consultar política de cancelamento</Link>
      </section>
    </main>
  )
}
