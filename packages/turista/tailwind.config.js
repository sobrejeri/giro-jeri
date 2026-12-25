const tons = (nome, passos) => Object.fromEntries(passos.map(p => [p, `rgb(var(--${nome}-${p}) / <alpha-value>)`]))

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}', '../shared/*.jsx'],
  theme: {
    extend: {
      colors: {
        // Cores por variável: na loja de uma agência (loja/tema.js) viram a cor
        // dela. O padrão, em index.css, é o laranja do Turiva.
        brand:  { DEFAULT: 'rgb(var(--brand) / <alpha-value>)', ...tons('brand', [50, 100, 200, 300, 400, 500, 600, 700]) },
        orange: tons('orange', [50, 100, 200, 300, 400, 500, 600, 700, 800, 900]),
        ocean: {
          DEFAULT: '#0EA5E9',
          50:  '#F0F9FF',
          100: '#E0F2FE',
          500: '#0EA5E9',
          600: '#0284C7',
        },
        sand: {
          DEFAULT: '#F59E0B',
          50:  '#FFFBEB',
          100: '#FEF3C7',
          500: '#F59E0B',
        },
        // Fundo do app. Antes cada tela escolhia o seu (#F8F8F8, #EBEBEB,
        // #F7F8FA, gray-50) e o resultado era um cinza sem intenção; agora sai
        // tudo daqui. Tom de areia, para as fotos de praia e o laranja da marca
        // caírem sobre algo quente em vez de branco de escritório.
        fundo: {
          DEFAULT: '#F4EDE4',   // corpo do app
          moldura: '#E9E0D4',   // moldura ao redor do celular, no desktop
          linha:   '#E7DDCE',   // divisórias sobre o fundo de areia
        },
      },
      fontFamily: {
        sans:    ['Plus Jakarta Sans', 'ui-sans-serif', 'system-ui'],
        display: ['Syne', 'ui-sans-serif', 'system-ui'],
        giro:    ['Fredoka', 'ui-sans-serif', 'system-ui'],
        script:  ['Caveat', 'ui-serif', 'cursive'],
      },
    },
  },
  plugins: [
    function ({ addUtilities }) {
      addUtilities({
        '.scrollbar-hide': {
          '-ms-overflow-style': 'none',
          'scrollbar-width': 'none',
          '&::-webkit-scrollbar': { display: 'none' },
        },
        '.touch-callout-none': { '-webkit-touch-callout': 'none' },
        '.tap-highlight-none': { '-webkit-tap-highlight-color': 'transparent' },
      })
    },
  ],
}
