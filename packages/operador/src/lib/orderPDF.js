import { jsPDF } from 'jspdf'
import { format } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { papelExecutor } from './papelExecutor.js'
import { foneLegivel } from './fone.js'
import { LOGO_TURIVA } from './logoTuriva.js'

// ── Paleta ─────────────────────────────────────────────
const BRAND = [255, 106, 0]
const INK   = [17, 24, 39]
const MUTED = [107, 114, 128]
const LINE  = [226, 229, 234]
const SOFT  = [248, 249, 251]
const WHITE = [255, 255, 255]
const GREEN = [4, 120, 87],  GREEN_BG = [236, 253, 245]
const AMBER = [146, 64, 14], AMBER_BG = [255, 247, 224]
const RED   = [185, 28, 28], RED_BG   = [254, 242, 242]
const TURIVA = 'Turiva Passeios & Transfers'

const fmtMoney = (v) =>
  Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

const dataEm = (s, formato) => {
  if (!s) return '—'
  try { return format(new Date(s + 'T12:00:00'), formato, { locale: ptBR }) } catch { return s }
}

function fmtDuracao(horas) {
  const h = Number(horas)
  if (!h) return null
  if (h < 1) return `${Math.round(h * 60)} minutos`
  if (Number.isInteger(h)) return `${h} hora${h > 1 ? 's' : ''}`
  return `${Math.floor(h)}h${String(Math.round((h % 1) * 60)).padStart(2, '0')}`
}

// A letra do PDF não tem seta nem emoji: a seta vira "›" e o resto sai, em vez
// de imprimir símbolos trocados.
const limpo = (v) => String(v ?? '').replaceAll('→', '›').replace(/[^\n\x20-\x7E\u00A0-\u00FF–—‘’“”•…€›‹™]/gu, '').replace(/ {2,}/g, ' ').trim()

// ── Carrega imagem remota como base64 ──────────────────
// Reduz a imagem antes de embutir no PDF. O logo é desenhado com 22mm de lado;
// embutir a foto original (o perfil aceita até 2 MB) inflava o PDF em vários MB
// e a API recusava o envio com "request entity too large". 256px cobre 22mm com
// folga até em impressão. JPEG sobre fundo branco (JPEG não tem transparência).
async function downscaleDataUrl(dataUrl, maxPx = 256) {
  return new Promise((resolve) => {
    try {
      const img = new Image()
      img.onload = () => {
        try {
          const scale = Math.min(1, maxPx / Math.max(img.width, img.height))
          const w = Math.max(1, Math.round(img.width  * scale))
          const h = Math.max(1, Math.round(img.height * scale))
          const canvas = document.createElement('canvas')
          canvas.width = w; canvas.height = h
          const ctx = canvas.getContext('2d')
          ctx.fillStyle = '#ffffff'
          ctx.fillRect(0, 0, w, h)
          ctx.drawImage(img, 0, 0, w, h)
          resolve(canvas.toDataURL('image/jpeg', 0.82))
        } catch { resolve(null) }
      }
      img.onerror = () => resolve(null)
      img.src = dataUrl
    } catch { resolve(null) }
  })
}

async function fetchBase64(url, timeoutMs = 3000) {
  if (!url) return null
  // TIMEOUT OBRIGATÓRIO: sem ele, um storage lento deixa o fetch pendurado para
  // sempre. Como o despacho passou a esperar o PDF, isso travava o botão
  // "Confirmar Despacho" — o clique simplesmente não fazia nada.
  const ctrl  = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const resp = await fetch(url, { signal: ctrl.signal })
    if (!resp.ok) return null
    const blob = await resp.blob()
    return new Promise((resolve) => {
      const reader = new FileReader()
      reader.onload  = () => resolve(reader.result)
      reader.onerror = () => resolve(null)
      reader.readAsDataURL(blob)
    })
  } catch { return null }
  finally { clearTimeout(timer) }
}

// ── Gerador principal (síncrono — logo já em base64) ───
// Uma folha só para cliente, motorista e agência. De cima para baixo: quem
// atende, o que foi contratado (serviço, trajeto, data), com quem, valores e
// passageiros. Cada bloco mede a própria altura antes de desenhar.
export function generateOrderPDF(booking, form, operador = null) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const W = doc.internal.pageSize.getWidth()
  const H = doc.internal.pageSize.getHeight()
  const M = 16, CW = W - M * 2, FIM = H - 20
  const LH = 0.3528 * 1.22   // altura da linha (mm) por ponto da letra
  let y = 0

  // ── Desenho ──────────────────────────────────────────
  const letra = (tam, cor = INK, peso = 'normal') => { doc.setFont('helvetica', peso); doc.setFontSize(tam); doc.setTextColor(...cor) }
  const quebrar = (texto, larg, tam, peso = 'normal', max = 99) => {
    doc.setFont('helvetica', peso); doc.setFontSize(tam)
    const linhas = doc.splitTextToSize(limpo(texto) || '—', larg)
    return linhas.length > max ? [...linhas.slice(0, max - 1), `${linhas[max - 1].replace(/.{0,3}$/, '')}…`] : linhas
  }
  // Escreve a partir do TOPO `ty` e devolve onde terminou.
  const escrever = (linhas, x, ty, tam, cor = INK, peso = 'normal', opc) => {
    letra(tam, cor, peso)
    const l = [].concat(linhas)
    l.forEach((t, i) => doc.text(t, x, ty + tam * 0.26 + i * tam * LH, opc))
    return ty + l.length * tam * LH
  }
  const caixa = (x, ty, w, h, fundo = WHITE, borda = LINE, r = 2.5) => {
    doc.setFillColor(...fundo); doc.setDrawColor(...borda); doc.setLineWidth(0.25)
    doc.roundedRect(x, ty, w, h, r, r, 'FD')
  }
  const rotulo = (t, x, ty, cor = MUTED, opc) => escrever(limpo(t).toUpperCase(), x, ty, 7.4, cor, 'bold', opc)
  const etiqueta = (t, direita, ty, cor, fundo) => {
    letra(7.2, cor, 'bold')
    const w = doc.getTextWidth(t) + 6
    doc.setFillColor(...fundo); doc.roundedRect(direita - w, ty, w, 5.4, 2.7, 2.7, 'F')
    doc.text(t, direita - w / 2, ty + 3.65, { align: 'center' })
  }
  // Grupo grande ou observação longa: continua em outra folha em vez de
  // escrever por cima do rodapé.
  const cabe = (altura) => {
    if (y + altura <= FIM) return false
    doc.addPage()
    escrever(`Ordem de serviço · ${booking.booking_code}`, M, 12, 8, MUTED, 'bold')
    doc.setDrawColor(...LINE); doc.line(M, 18, W - M, 18)
    y = 24
    return true
  }

  // ── Dados ────────────────────────────────────────────
  const ordem   = booking.dados_ordem
  const papel   = papelExecutor(form.executor_role, form.executor_titulo)
  const isTour  = booking.service_type === 'tour'
  const hora    = booking.service_time ? booking.service_time.slice(0, 5) : '—'
  const origem  = booking.pickup_place_name || booking.origin_text
  const destino = booking.destination_place_name || booking.destination_text
  const contratado = (booking.booking_vehicles || [])
    .map((v) => `${v.quantity > 1 ? `${v.quantity}x ` : ''}${v.vehicle_name_snapshot || ''}`.trim()).filter(Boolean).join(' + ')
  // O QUE foi contratado: sem isto o motorista recebia só "Passeio — Privativo".
  const servico = booking.service_name
    || (!isTour && [booking.origin_text, booking.destination_text].filter(Boolean).join(' → '))
    || (isTour ? 'Passeio' : 'Translado')
  // Ida e volta: cada trecho tem a sua OS; esta diz qual é e cita o outro.
  const { trecho } = booking, outro = trecho?.outro
  const nomeTrecho = { ida: 'Ida', volta: 'Volta' }
  const cancelada  = booking.status_commercial === 'cancelled' || booking.status_operational === 'cancelled'
  const finalizada = !cancelada && booking.status_operational === 'completed'

  // O link público da OS manda `name`/`cnpj`; o painel, `full_name`/`document_number`.
  // Conta Admin atendendo: a OS sai em nome da Turiva, não da pessoa.
  const agencia   = (operador?.user_type !== 'admin' && (operador?.full_name || operador?.name)) || TURIVA
  const digitos   = String(operador?.document_number ?? operador?.cnpj ?? '').replace(/\D/g, '')
  const documento = digitos.length === 14 ? `CNPJ: ${digitos.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5')}`
    : digitos && !(ordem && digitos.length === 11) ? `CPF: ${operador.document_number ?? operador.cnpj}` : null
  // Sempre no horário do Ceará: esta OS também é gerada no servidor, que roda em
  // UTC e carimbava 3 horas a mais.
  const emitida = new Date().toLocaleString('pt-BR', { timeZone: 'America/Fortaleza', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(', ', ' às ')

  // ── Cabeçalho ────────────────────────────────────────
  doc.setFillColor(...BRAND); doc.rect(0, 0, W, 2.6, 'F')
  desenharLogo(doc, operador?.logoBase64 || (agencia === TURIVA ? LOGO_TURIVA : null), agencia, M, 11, 17)
  const xNome = M + 22
  let yc = escrever(quebrar(agencia, 92, 13, 'bold', 2), xNome, 12, 13, INK, 'bold') + 1
  const contato = [documento, operador?.phone && `Tel: ${foneLegivel(operador.phone)}`].filter(Boolean).join('  ·  ')
  if (contato) yc = escrever(quebrar(contato, 98, 8), xNome, yc, 8, MUTED) + 0.6
  yc = escrever(quebrar([operador?.address, operador?.cep && `CEP: ${operador.cep}`, 'Jericoacoara — CE'].filter(Boolean).join(' · '), 98, 8), xNome, yc, 8, MUTED)
  if (booking.vendedor?.nome && booking.vendedor.nome !== form?.driver_name) yc = escrever(quebrar(`${booking.vendedor.cargo || 'Vendedor'}: ${booking.vendedor.nome}${booking.vendedor.phone ? `  ·  Tel: ${foneLegivel(booking.vendedor.phone)}` : ''}`, 98, 8), xNome, yc + 0.6, 8, INK, 'bold')
  rotulo('Ordem de serviço', W - M, 12, MUTED, { align: 'right' })
  escrever(limpo(booking.booking_code), W - M, 16, 15, INK, 'bold', { align: 'right' })
  escrever(`Emitida em ${emitida}`, W - M, 23.4, 7.5, MUTED, 'normal', { align: 'right' })
  y = Math.max(yc, 28) + 5

  // ── Serviço: o que, de onde para onde e quando ───────
  const dentro = CW - 14
  const nome = quebrar(servico, dentro, 17, 'bold', 3)
  const desc = booking.service_description ? quebrar(booking.service_description, dentro, 9.5, 'normal', 4) : []
  const pontos = [origem && { r: 'Embarque', t: quebrar(origem, dentro - 8, 11, 'bold', 2) },
    destino && destino !== origem && { r: isTour ? 'Retorno / destino' : 'Destino', t: quebrar(destino, dentro - 8, 11, 'bold', 2) }].filter(Boolean)
  const altPonto = (p) => 3.8 + p.t.length * 11 * LH + 3.4
  const quadro = [
    ['Data', dataEm(booking.service_date, 'dd/MM/yyyy'), dataEm(booking.service_date, 'EEE')],
    ['Saída', hora === '—' ? 'A combinar' : `${hora}h`, null],
    ['Passageiros', String(booking.people_count || '—'), null],
    fmtDuracao(booking.service_duration_hours) && ['Duração prevista', fmtDuracao(booking.service_duration_hours), null],
  ].filter(Boolean)
  const altServico = 12 + nome.length * 17 * LH + (desc.length ? desc.length * 9.5 * LH + 1.5 : 0)
    + (pontos.length ? 3 + pontos.reduce((s, p) => s + altPonto(p), 0) : 2) + 19
  caixa(M, y, CW, altServico, SOFT)
  let ys = y + 6
  rotulo(`${isTour ? 'Passeio' : 'Translado'} · ${booking.booking_mode === 'shared' ? 'Compartilhado' : 'Privativo'}${trecho ? ` · ${nomeTrecho[trecho.direcao]}` : ''}`, M + 7, ys, BRAND)
  if (finalizada) etiqueta('SERVIÇO FINALIZADO', W - M - 7, ys - 1.6, GREEN, [209, 250, 229])
  if (cancelada)  etiqueta('RESERVA CANCELADA', W - M - 7, ys - 1.6, RED, RED_BG)
  ys = escrever(nome, M + 7, ys + 4.8, 17, INK, 'bold')
  if (desc.length) ys = escrever(desc, M + 7, ys + 0.8, 9.5, MUTED) + 0.7
  if (pontos.length) ys += 3
  pontos.forEach((p, i) => {
    const cy = ys + 5.3, x = M + 9
    if (i < pontos.length - 1) { doc.setDrawColor(...LINE); doc.setLineWidth(0.6); doc.line(x, cy + 2, x, cy + altPonto(p) - 2) }
    doc.setDrawColor(...BRAND); doc.setLineWidth(0.7); doc.setFillColor(...(i ? BRAND : WHITE)); doc.circle(x, cy, 1.3, 'FD')
    rotulo(p.r, M + 15, ys)
    escrever(p.t, M + 15, ys + 3.8, 11, INK, 'bold')
    ys += altPonto(p)
  })
  const yq = y + altServico - 17
  doc.setDrawColor(...LINE); doc.setLineWidth(0.25); doc.line(M, yq, W - M, yq)
  const larg = CW / quadro.length
  quadro.forEach(([r, v, extra], i) => {
    const x = M + i * larg + 7
    if (i) { doc.setDrawColor(...LINE); doc.line(M + i * larg, yq + 3.5, M + i * larg, yq + 13.5) }
    rotulo(r, x, yq + 4)
    escrever(v, x, yq + 8.2, 13, INK, 'bold')
    if (extra && extra !== '—') { const w = doc.getTextWidth(v); escrever(extra, x + w + 2, yq + 9.5, 8.5, MUTED) }
  })
  y += altServico + 5

  // ── O outro trecho da ida e volta ────────────────────
  if (outro) {
    const [texto, cor, fundo] = outro.situacao === 'pendente' ? ['AINDA NÃO CONFIRMADA', AMBER, AMBER_BG] : [outro.situacao.toUpperCase(), GREEN, [209, 250, 229]]
    const linhas = quebrar(`${outro.origem || '—'} → ${outro.destino || '—'}`, CW - 14, 10.5, 'bold', 2)
    const alt = 16.4 + linhas.length * 10.5 * LH
    caixa(M, y, CW, alt)
    rotulo(`${nomeTrecho[outro.direcao]} deste translado`, M + 7, y + 5)
    etiqueta(texto, W - M - 7, y + 3.4, cor, fundo)
    const fim = escrever(linhas, M + 7, y + 9.4, 10.5, INK, 'bold')
    escrever([dataEm(outro.data, 'dd/MM/yyyy') + (outro.hora ? ` às ${outro.hora}h` : ''), outro.codigo ? `OS ${outro.codigo}` : 'Tem OS própria quando for confirmada'].join('  ·  '), M + 7, fim + 0.6, 9, MUTED)
    y += alt + 5
  }

  // ── Quem atende e quem viaja, lado a lado ────────────
  const meia = (CW - 5) / 2
  const cartoes = [
    { r: papel.nome, nome: form.driver_name || 'A definir', linhas: [
      form.driver_phone && ['WhatsApp', foneLegivel(form.driver_phone)],
      form.real_vehicle_text && [papel.veiculo, form.real_vehicle_text],
      contratado && ['Contratado', contratado],
    ] },
    { r: 'Cliente', nome: ordem?.responsavel?.nome || booking.users?.full_name || '—', linhas: [
      booking.users?.phone && ['WhatsApp', foneLegivel(booking.users.phone)],
      ordem?.responsavel?.cpf && ['CPF', ordem.responsavel.cpf],
    ] },
  ].map((c) => {
    const n = quebrar(c.nome, meia - 14, 12.5, 'bold', 2)
    const l = c.linhas.filter(Boolean).map(([r, v]) => ({ r, v: quebrar(v, meia - 14 - 24, 10, 'normal', 2) }))
    return { ...c, n, l, alt: 11.5 + n.length * 12.5 * LH + l.reduce((s, x) => s + x.v.length * 10 * LH + 1.2, 0) + 3.5 }
  })
  const altCartao = Math.max(...cartoes.map((c) => c.alt))
  cabe(altCartao)
  cartoes.forEach((c, i) => {
    const x = M + i * (meia + 5)
    caixa(x, y, meia, altCartao)
    rotulo(c.r, x + 7, y + 5.5)
    let yy = escrever(c.n, x + 7, y + 9.8, 12.5, INK, 'bold') + 1.4
    c.l.forEach(({ r, v }) => {
      escrever(r, x + 7, yy, 10, MUTED)
      yy = escrever(v, x + 31, yy, 10) + 1.2
    })
  })
  y += altCartao + 5

  // ── Valores ──────────────────────────────────────────
  // Só o sinal foi pago: dizer "pagamento confirmado" faria o motorista não
  // cobrar o restante no embarque.
  const parcial = ordem || (booking.saldo?.saldo_centavos > 0 ? booking.saldo : null)
  const recebido = !!parcial?.saldo_recebido
  const valores = [{ r: 'Valor total', v: fmtMoney(ordem ? ordem.total_centavos / 100 : booking.total_amount), cor: INK, fundo: SOFT, borda: LINE }]
  if (parcial) valores.push(
    { r: 'Sinal confirmado', v: fmtMoney(parcial.sinal_centavos / 100), cor: GREEN, fundo: GREEN_BG, borda: [167, 243, 208] },
    { r: recebido ? (ordem ? 'Saldo recebido pelo prestador' : 'Saldo recebido no embarque') : (ordem ? 'Saldo direto ao prestador' : 'Saldo a receber no embarque'),
      v: fmtMoney(parcial.saldo_centavos / 100), ...(recebido ? { cor: GREEN, fundo: GREEN_BG, borda: [167, 243, 208] } : { cor: AMBER, fundo: AMBER_BG, borda: [252, 211, 77] }) })
  else if (!cancelada) valores.push({ r: 'Situação', v: 'PAGAMENTO CONFIRMADO', cor: GREEN, fundo: GREEN_BG, borda: [167, 243, 208] })
  cabe(18)
  const lv = (CW - 4 * (valores.length - 1)) / valores.length
  valores.forEach((c, i) => {
    const x = M + i * (lv + 4)
    caixa(x, y, lv, 18, c.fundo, c.borda)
    rotulo(c.r, x + 5, y + 4.4, c.cor === INK ? MUTED : c.cor)
    escrever(limpo(c.v), x + 5, y + 8.6, /^R/.test(c.v) ? 14 : 12, c.cor, 'bold')
  })
  y += 18 + 6

  // ── Observações ──────────────────────────────────────
  // Antes da lista: num grupo grande elas iriam parar na última folha.
  const pedido = trecho // o quadro do outro trecho já diz isto
    ? String(booking.special_notes || '').replace(/^(Também pediu a volta: |Volta do translado de ).*$/gm, '') : booking.special_notes
  const notas = [form.dispatch_notes, pedido].map(limpo).filter(Boolean).join('\n')
  if (notas) {
    let linhas = quebrar(notas, CW - 14, 10)
    while (linhas.length) {
      cabe(9.5 + Math.min(linhas.length, 4) * 10 * LH + 3)
      const parte = linhas.slice(0, Math.max(1, Math.floor((FIM - y - 12.5) / (10 * LH))))
      const alt = 9.5 + parte.length * 10 * LH + 3
      caixa(M, y, CW, alt, [255, 252, 240], [253, 230, 138])
      rotulo('Observações', M + 7, y + 4.6, AMBER)
      escrever(parte, M + 7, y + 9, 10)
      y += alt + 5
      linhas = linhas.slice(parte.length)
    }
  }

  // ── Passageiros ──────────────────────────────────────
  const pessoas = ordem
    ? [...(ordem.responsavel_viaja ? [ordem.responsavel] : []), ...(ordem.passageiros || [])].map((p) => [p.nome, p.cpf])
    : finalizada ? [] // linhas em branco só servem para preencher antes da viagem
    : Array.from({ length: Math.max(1, Number(booking.people_count) || 1) }, (_, i) => (i ? ['', ''] : [booking.users?.full_name || '', 'Apresentar documento']))
  const cabecalhoPessoas = (continua) => {
    rotulo(`Passageiros${continua ? ' (continuação)' : ''}`, M, y)
    rotulo(ordem ? 'CPF' : 'Documento', W - M - 52, y)
    y += 4.4
    doc.setDrawColor(...LINE); doc.setLineWidth(0.25); doc.line(M, y, W - M, y)
  }
  if (pessoas.length) {
    cabe(4.4 + Math.min(pessoas.length, 3) * 8)
    cabecalhoPessoas(false)
    pessoas.forEach(([n, d], i) => {
      const linhas = n ? quebrar(n, CW - 66, 10.5) : ['']
      const alt = Math.max(8, linhas.length * 10.5 * LH + 3.4)
      if (cabe(alt)) cabecalhoPessoas(true)
      escrever(String(i + 1), M + 1, y + 2.6, 8.5, MUTED, 'bold')
      escrever(linhas, M + 8, y + 2.1, 10.5)
      if (d) escrever(limpo(d), W - M - 52, y + 2.3, 10, ordem ? INK : MUTED)
      y += alt
      doc.setDrawColor(...LINE); doc.line(M, y, W - M, y)
    })
    y += 5
  }

  // ── Termos de responsabilidade ───────────────────────
  const quem = agencia !== TURIVA ? `por "${agencia}"` : 'pelo operador parceiro credenciado'
  const termos = quebrar(
    `Este serviço será executado integralmente ${quem}, ` +
    `que assume plena responsabilidade pela qualidade, segurança e cumprimento do contratado. ` +
    `A plataforma TURIVA atua exclusivamente como intermediária tecnológica, não sendo responsável ` +
    `pela execução, imprevistos ou danos durante o serviço. O recebimento deste documento via WhatsApp ` +
    `confirma o conhecimento e aceite destes termos pelo cliente.`, CW, 7.8)
  const altTermos = 4.4 + termos.length * 7.8 * LH
  cabe(altTermos)
  rotulo('Termos de responsabilidade', M, y)
  escrever(termos, M, y + 4.4, 7.8, MUTED)

  // ── Rodapé em todas as folhas ────────────────────────
  const folhas = doc.getNumberOfPages()
  for (let n = 1; n <= folhas; n++) {
    doc.setPage(n)
    doc.setDrawColor(...LINE); doc.setLineWidth(0.25); doc.line(M, H - 14, W - M, H - 14)
    escrever('Turiva — Plataforma de Passeios & Transfers · Jericoacoara, CE · Documento gerado automaticamente', M, H - 11, 7, MUTED)
    escrever(`Folha ${n} de ${folhas}`, W - M, H - 11, 7, MUTED, 'bold', { align: 'right' })
  }
  return doc
}

// Logo com os cantos arredondados; sem logo (ou com arquivo inválido), as iniciais.
function desenharLogo(doc, imagem, nome, x, y, lado) {
  if (imagem) {
    try {
      doc.saveGraphicsState()
      doc.roundedRect(x, y, lado, lado, 3.2, 3.2, null)
      doc.clip(); doc.discardPath()
      // Formato vem do próprio data URI: o logo é reduzido para JPEG, mas um
      // PNG ainda pode chegar aqui (ex.: se a redução falhar).
      doc.addImage(imagem, /^data:image\/jpe?g/i.test(imagem) ? 'JPEG' : 'PNG', x, y, lado, lado)
      doc.restoreGraphicsState()
      return
    } catch { doc.restoreGraphicsState() }
  }
  const iniciais = limpo(nome).split(/[\s-]+/).filter((p) => /^[\p{L}\d]/u.test(p)).slice(0, 2).map((p) => p[0].toUpperCase()).join('') || 'OS'
  doc.setFillColor(...BRAND)
  doc.roundedRect(x, y, lado, lado, 3.2, 3.2, 'F')
  doc.setFont('helvetica', 'bold'); doc.setFontSize(lado * 1.05); doc.setTextColor(...WHITE)
  doc.text(iniciais, x + lado / 2, y + lado * 0.62, { align: 'center' })
}

// A OS sai em nome de quem ATENDE a reserva. O Admin baixa a OS de qualquer
// agência: antes o cabeçalho trazia o nome dele no lugar do da agência.
function donoDaOs(booking, perfil) {
  const dono = perfil?.user_type === 'admin' && booking?.operator ? booking.operator : perfil
  return dono?.user_type === 'admin' ? { ...dono, profile_photo_url: null } : dono
}

// PDF da OS em base64 (sem o prefixo data:) para o backend anexar no WhatsApp
// do cliente e do motorista ao despachar. Usa exatamente o mesmo layout do PDF
// que o operador baixa/compartilha — uma única fonte de verdade.
// opts.noLogo → gera sem o logo (bem menor). Usado como segunda tentativa
// quando a API recusa o corpo por tamanho.
export async function orderPDFBase64(booking, form, perfil = null, opts = {}) {
  const operador = donoDaOs(booking, perfil)
  const { noLogo = false, timeoutMs = 6000 } = opts
  // O anexo é um EXTRA: o despacho é a operação que não pode falhar. Por isso,
  // além do try/catch, há um teto de tempo — se o PDF não ficar pronto a tempo,
  // devolve null e o despacho segue sem anexo, em vez de travar o botão.
  // Teto de segurança: a API recusa corpo grande demais ("request entity too
  // large"). Se mesmo com o logo reduzido o PDF passar disso, refaz SEM logo —
  // melhor a OS chegar sem a marca do que não chegar.
  const MAX_B64 = 3 * 1024 * 1024   // ~3 MB de base64 (~2,2 MB de PDF)

  const build = (async () => {
    const enriched = noLogo ? { ...(operador || {}), logoBase64: null }
                            : await _enrichWithLogo(operador)
    const toB64 = (coop) => {
      const out = generateOrderPDF(booking, form, coop).output('datauristring')
      return out.slice(out.indexOf(',') + 1)
    }
    let b64 = toB64(enriched)
    if (b64.length > MAX_B64 && enriched?.logoBase64) {
      console.warn('[orderPDF] PDF grande demais com o logo — refazendo sem ele.')
      b64 = toB64({ ...enriched, logoBase64: null })
    }
    return b64
  })()

  try {
    return await Promise.race([
      build,
      new Promise((resolve) => setTimeout(() => resolve(null), timeoutMs)),
    ])
  } catch (e) {
    console.warn('[orderPDF] não foi possível gerar o PDF da OS:', e?.message)
    return null
  }
}

// ── Exportações públicas (assíncronas — carregam logo) ──
export async function downloadOrderPDF(booking, form, perfil = null) {
  const operador = donoDaOs(booking, perfil)
  if (booking.fechamento_whatsapp && booking.id) {
    try {
      const { api } = await import('./api.js')
      const pdf = await api.baixarOsPdf(booking.id)
      if (!pdf) return
      const url = URL.createObjectURL(pdf)
      const link = document.createElement('a')
      link.href = url
      link.download = `OS-${booking.booking_code}.pdf`
      document.body.appendChild(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (err) {
      window.alert(err.message || 'Não foi possível baixar a OS.')
    }
    return
  }
  const enriched = await _enrichWithLogo(operador)
  generateOrderPDF(booking, form, enriched).save(`OS-${booking.booking_code}.pdf`)
}

export async function shareOrderPDF(booking, form, target = 'driver', perfil = null) {
  const operador = donoDaOs(booking, perfil)
  const enriched = await _enrichWithLogo(operador)
  const doc      = generateOrderPDF(booking, form, enriched)
  const blob     = doc.output('blob')
  const file     = new File([blob], `OS-${booking.booking_code}.pdf`, { type: 'application/pdf' })

  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: `OS — ${booking.booking_code}`, text: `OS Turiva — ${booking.booking_code}` })
      return 'shared'
    } catch (e) {
      if (e.name !== 'AbortError') console.warn('share error', e)
      return 'aborted'
    }
  }

  doc.save(`OS-${booking.booking_code}.pdf`)

  const phone = target === 'driver'
    ? (form.driver_phone || '').replace(/\D/g, '')
    : (booking.users?.phone || '').replace(/\D/g, '')

  if (!phone) return 'no_phone'

  // ≤11 dígitos = número local (DDD+número) sem código do país → prefixa 55.
  // Checar por comprimento (não por startsWith) evita confundir DDD 55.
  const intl = phone.length <= 11 ? `55${phone}` : phone
  const msg  = target === 'driver' ? buildDriverMessage(booking, form) : buildClientMessage(booking, form)
  window.open(`https://wa.me/${intl}?text=${encodeURIComponent(msg)}`, '_blank')
  return 'downloaded'
}

async function _enrichWithLogo(operador) {
  if (!operador) return null
  const original   = await fetchBase64(operador.profile_photo_url)
  // Reduz antes de embutir; se a redução falhar, prefere ficar SEM logo a
  // inflar o PDF (o placeholder com as iniciais é desenhado no lugar).
  const logoBase64 = original ? await downscaleDataUrl(original) : null
  return { ...operador, logoBase64 }
}

function buildDriverMessage(booking, form) {
  const vehicle = form.real_vehicle_text || booking.booking_vehicles?.[0]?.vehicle_name_snapshot || '—'
  const dateStr = booking.service_date
    ? format(new Date(booking.service_date + 'T12:00:00'), 'dd/MM/yyyy', { locale: ptBR }) : '—'
  const timeStr = booking.service_time ? booking.service_time.slice(0, 5) : '—'
  const origin  = booking.pickup_place_name      || booking.origin_text       || '—'
  const dest    = booking.destination_place_name || booking.destination_text  || '—'

  return [
    `🚗 *ORDEM DE SERVIÇO — TURIVA*`,
    `📋 *OS Nº:* ${booking.booking_code}`,
    ``,
    `👤 *Cliente:* ${booking.users?.full_name || '—'}`,
    booking.users?.phone ? `📞 *Tel. cliente:* ${booking.users.phone}` : null,
    ``,
    `📅 *Data:* ${dateStr} às ${timeStr}hs`,
    `👥 *Passageiros:* ${booking.people_count || '—'}`,
    `🚙 *Veículo:* ${vehicle}`,
    `📍 *Partida:* ${origin}`,
    dest !== '—' ? `🏁 *Chegada:* ${dest}` : null,
    ``,
    `💰 *Valor:* ${fmtMoney(booking.total_amount)} ✅`,
    form.dispatch_notes ? `\n📝 *Obs:* ${form.dispatch_notes}` : null,
    ``,
    `_A Ordem de Serviço em PDF foi enviada em anexo._`,
  ].filter(Boolean).join('\n')
}

function buildClientMessage(booking, form) {
  const vehicle = form.real_vehicle_text || booking.booking_vehicles?.[0]?.vehicle_name_snapshot || '—'
  const dateStr = booking.service_date
    ? format(new Date(booking.service_date + 'T12:00:00'), "dd 'de' MMMM", { locale: ptBR }) : '—'
  const timeStr = booking.service_time ? booking.service_time.slice(0, 5) : '—'
  const origin  = booking.pickup_place_name || booking.origin_text || '—'

  return [
    `🌴 *Olá, ${booking.users?.full_name?.split(' ')[0] || ''}! Sua reserva está confirmada!*`,
    ``,
    `📋 *Código:* ${booking.booking_code}`,
    `📅 *Data:* ${dateStr} às ${timeStr}hs`,
    `👥 *Pessoas:* ${booking.people_count || '—'}`,
    `🚙 *Veículo:* ${vehicle}`,
    form.driver_name  ? `👨‍✈️ *${papelExecutor(form.executor_role, form.executor_titulo).nome}:* ${form.driver_name}`     : null,
    form.driver_phone ? `📞 *Tel. ${papelExecutor(form.executor_role, form.executor_titulo).nome.toLowerCase()}:* ${form.driver_phone}` : null,
    `📍 *Local de embarque:* ${origin}`,
    ``,
    `💰 *Valor:* ${fmtMoney(booking.total_amount)} ✅ PAGO`,
    ``,
    `_Obrigado por escolher a Turiva! Qualquer dúvida estamos à disposição._`,
    `_Sua Ordem de Serviço está em anexo._`,
    ``,
    `⚠️ *AVISO DE RESPONSABILIDADE:* O serviço contratado será executado integralmente pelo operador parceiro credenciado responsável por este atendimento. A plataforma TURIVA atua exclusivamente como intermediária tecnológica e não se responsabiliza pela execução do serviço, por imprevistos, danos ou ocorrências durante a sua realização.`,
  ].filter(Boolean).join('\n')
}
