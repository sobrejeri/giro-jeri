# Imagem oficial com o navegador e as bibliotecas; a versão acompanha a do package.json.
FROM mcr.microsoft.com/playwright:v1.65.0-noble
WORKDIR /app
ENV NODE_ENV=production PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY portal.mjs robo.mjs consulta.mjs ./
USER pwuser
CMD ["node","robo.mjs"]
