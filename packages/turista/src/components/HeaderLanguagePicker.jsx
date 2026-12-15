import { useTranslation } from 'react-i18next'
import { setLang, LANGS } from '../i18n/index.js'

// Bandeiras desenhadas (redondas). O emoji de bandeira saía de tamanhos
// diferentes em cada aparelho e, no iPhone, cortava a sigla ao lado.
const FLAGS = {
  pt: <>
    <rect width="20" height="20" fill="#009b3a"/>
    <path d="M10 3.2 18 10l-8 6.8L2 10Z" fill="#fedf00"/>
    <circle cx="10" cy="10" r="4" fill="#002776"/>
    <path d="M6.2 9.1c2.6-.6 5.3-.2 7.6 1.1" stroke="#fff" strokeWidth=".8" fill="none"/>
  </>,
  en: <>
    <rect width="20" height="20" fill="#fff"/>
    {[0, 2, 4, 6, 8, 10, 12].map((i) => <rect key={i} y={i * 20 / 13} width="20" height={20 / 13} fill="#b22234"/>)}
    <rect width="10" height="10.5" fill="#3c3b6e"/>
    {[[2.5, 2.5], [5.5, 2.5], [8, 2.5], [4, 5], [7, 5], [2.5, 7.5], [5.5, 7.5], [8, 7.5]].map(([x, y]) => <circle key={x + '-' + y} cx={x} cy={y} r=".6" fill="#fff"/>)}
  </>,
  es: <>
    <rect width="20" height="20" fill="#c60b1e"/>
    <rect y="5" width="20" height="10" fill="#ffc400"/>
  </>,
}

// Idioma à mão no cabeçalho laranja da Lojinha (Passeios, Translados, Vagas),
// logo abaixo da lupa, do sino e do carrinho: bandeira + sigla. É a mesma troca
// do cartão "Idioma" do Perfil (setLang), que guarda a escolha neste aparelho.
export default function HeaderLanguagePicker() {
  const { t, i18n } = useTranslation()
  const atual = (i18n.resolvedLanguage || i18n.language || 'pt').slice(0, 2)
  return (
    <div role="group" aria-label={t('profile.language')} className="t2026-langs">
      {LANGS.map((lang) => {
        const sigla = lang.code.toUpperCase()
        const ativo = atual === lang.code
        return (
          <button
            key={lang.code}
            type="button"
            lang={lang.code}
            aria-label={`${lang.label} (${sigla})`}
            aria-pressed={ativo}
            onClick={() => { if (!ativo) setLang(lang.code) }}
          >
            <span className="t2026-flag" aria-hidden="true">
              <svg viewBox="0 0 20 20">{FLAGS[lang.code]}</svg>
            </span>
            {sigla}
          </button>
        )
      })}
    </div>
  )
}
