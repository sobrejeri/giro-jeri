import { Link, useLocation } from 'react-router-dom'
import { ArrowLeft, FileText, ShieldCheck, XCircle } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useTaxaJeriAdmin } from '../lib/taxaJeriFeature'
import { AnalyticsPreferences } from '../components/AnalyticsConsent'
import { privacidadeChat } from '../../../shared/chatPrivacidade.js'

function Section({ title, children }) {
  return (
    <section className="space-y-2">
      <h2 className="text-[15px] font-bold text-gray-900">{title}</h2>
      <div className="text-[13px] text-gray-600 leading-relaxed space-y-2">{children}</div>
    </section>
  )
}

function Termos() {
  const { t } = useTranslation()

  return (
    <div className="space-y-6">
      <Section title={t('legalPg.terms.section1.title')}>
        <p>{t('legalPg.terms.section1.body')}</p>
      </Section>

      <Section title={t('legalPg.terms.section2.title')}>
        <p>{t('legalPg.terms.section2.body')}</p>
      </Section>

      <Section title={t('legalPg.terms.section3.title')}>
        <p>{t('legalPg.terms.section3.body')}</p>
      </Section>

      <Section title={t('legalPg.terms.section4.title')}>
        <p>{t('legalPg.terms.section4.body')}</p>
      </Section>

      <Section title={t('legalPg.terms.section5.title')}>
        <p>{t('legalPg.terms.section5.body')}</p>
      </Section>

      <Section title={t('legalPg.terms.section6.title')}>
        <p>{t('legalPg.terms.section6.body')}</p>
      </Section>

      <Section title={t('legalPg.terms.section7.title')}>
        <p>{t('legalPg.terms.section7.body')}</p>
      </Section>
    </div>
  )
}

function Privacidade() {
  const taxaAdmin = useTaxaJeriAdmin()
  const { t, i18n } = useTranslation()
  const chat = privacidadeChat(i18n.resolvedLanguage || i18n.language)

  return (
    <div className="space-y-6">
      <Section title={t('legalPg.privacy.section1.title')}>
        <p>{t('legalPg.privacy.section1.body1')}</p>
        <p>{t('legalPg.privacy.section1.body2')}</p>
      </Section>

      <Section title={t('legalPg.privacy.section2.title')}>
        <p>{t('legalPg.privacy.section2.body')}</p>
      </Section>

      <Section title={t('legalPg.privacy.section3.title')}>
        <p>{t('legalPg.privacy.section3.body')}</p>
      </Section>

      <Section title={t('legalPg.privacy.section4.title')}>
        <p>
          {t('legalPg.privacy.section4.body')} <strong>sobrejeri@gmail.com</strong>.
        </p>
      </Section>

      <Section title={t('legalPg.privacy.section5.title')}>
        <p>{t('legalPg.privacy.section5.body')}</p>
      </Section>

      <Section title={t('legalPg.privacy.section6.title')}>
        <p>{t('legalPg.privacy.section6.body')}</p>
      </Section>
      <Section title={chat.titulo}>
        {chat.corpo.map((texto, i) => <p key={i}>{texto}</p>)}
        <a className="underline text-brand" href="https://console.groq.com/docs/your-data" target="_blank" rel="noreferrer">Groq — Your Data</a>
      </Section>
      {taxaAdmin && <Section title={t('taxaJeri.privacyTitle')}><p>{t('taxaJeri.privacyBody')}</p></Section>}
      <AnalyticsPreferences />
    </div>
  )
}

// Política de cancelamento — revisão manual depois do sinal pago.
// Sem i18n de propósito: texto legal fixo em pt-BR.
function Cancelamento() {
  return (
    <div className="space-y-6">
      <Section title="Antes de pagar">
        <p>
          Você pode cancelar a qualquer momento, <strong>sem nenhum custo</strong>.
        </p>
      </Section>

      <Section title="Depois do sinal pago">
        <p>
          O cancelamento passa por <strong>análise da nossa equipe</strong>, caso a caso,
          porque o operador já se organizou para te atender.
        </p>
        <ol className="list-decimal space-y-1.5 pl-5">
          <li>Abra a reserva em <strong>Minhas reservas</strong>, toque em <strong>Cancelar</strong> e depois em <strong>Solicitar análise</strong>.</li>
          <li>A reserva <strong>continua ativa</strong> até a nossa resposta.</li>
          <li>A devolução do sinal <strong>não é automática</strong>: quando aprovada, é feita pela nossa equipe.</li>
        </ol>
        <p>O saldo do embarque só é pago no dia do serviço, então não entra na devolução.</p>
      </Section>

      <Section title="Se o cancelamento for do operador">
        <p>
          Cancelamentos feitos pelo operador, por condições climáticas, segurança ou força
          maior dão direito a remarcação ou à devolução integral do que você pagou.
        </p>
      </Section>

      <Section title="Vagas de estacionamento">
        <p>
          As vagas têm um prazo próprio de reembolso, mostrado na tela antes de você
          confirmar o cancelamento.
        </p>
      </Section>

      <Section title="Seus direitos">
        <p>Esta política não reduz os direitos garantidos por lei ao consumidor.</p>
      </Section>
    </div>
  )
}

export default function Legal() {
  const { t, i18n } = useTranslation()
  const { pathname } = useLocation()
  const isPrivacidade  = pathname.includes('privacidade')
  const isCancelamento = pathname.includes('cancelamento')

  return (
    <div className="min-h-full pb-4 lg:pb-10">
      <header className="fundo-cheio bg-white px-4 pt-6 pb-4 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
        <div className="max-w-2xl mx-auto">
          <Link to="/perfil" className="inline-flex items-center gap-1.5 text-[13px] text-gray-400 hover:text-gray-600 mb-3">
            <ArrowLeft size={15} /> {t('legalPg.back')}
          </Link>
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-orange-50 flex items-center justify-center shrink-0">
              {isCancelamento ? <XCircle size={18} className="text-brand" />
                : isPrivacidade ? <ShieldCheck size={18} className="text-brand" />
                : <FileText size={18} className="text-brand" />}
            </div>
            <div>
              <h1 className="text-xl font-bold text-gray-900 leading-tight">
                {isCancelamento ? 'Política de Cancelamento'
                  : isPrivacidade ? t('legalPg.privacyTitle') : t('legalPg.termsTitle')}
              </h1>
              <p className="text-[12px] text-gray-400">{t('legalPg.updatedAt', { date: isPrivacidade ? privacidadeChat(i18n.resolvedLanguage || i18n.language).data : t('legalPg.updatedDate') })}</p>
            </div>
          </div>

          <div className="flex gap-2 mt-3 flex-wrap">
            <Link
              to="/termos"
              className={`px-3.5 py-1.5 rounded-full text-[12px] font-semibold ${!isPrivacidade && !isCancelamento ? 'bg-brand text-white' : 'bg-gray-100 text-gray-600'}`}
            >
              {t('legalPg.termsTitle')}
            </Link>
            <Link
              to="/privacidade"
              className={`px-3.5 py-1.5 rounded-full text-[12px] font-semibold ${isPrivacidade ? 'bg-brand text-white' : 'bg-gray-100 text-gray-600'}`}
            >
              {t('legalPg.privacyTab')}
            </Link>
            <Link
              to="/cancelamento"
              className={`px-3.5 py-1.5 rounded-full text-[12px] font-semibold ${isCancelamento ? 'bg-brand text-white' : 'bg-gray-100 text-gray-600'}`}
            >
              Cancelamento
            </Link>
          </div>
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-4 pt-4">
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5">
          {isCancelamento ? <Cancelamento /> : isPrivacidade ? <Privacidade /> : <Termos />}
        </div>
      </main>
    </div>
  )
}
