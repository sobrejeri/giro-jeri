import { jsPDF } from 'jspdf'
import { format } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { papelExecutor } from './papelExecutor.js'
import { foneLegivel } from './fone.js'

// ── Paleta ─────────────────────────────────────────────
const BRAND  = [255, 106,  0]
const DARK   = [15,  15,  15]
const GRAY   = [90,  90,  90]
const LGRAY  = [200, 200, 200]
const XLGRAY = [240, 240, 240]
const WHITE  = [255, 255, 255]

const fmtMoney = (v) =>
  Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

function fmtDate(s) {
  if (!s) return '—'
  try { return format(new Date(s + 'T12:00:00'), 'dd/MM/yyyy', { locale: ptBR }) } catch { return s }
}
function fmtDateLong(s) {
  if (!s) return '—'
  try { return format(new Date(s + 'T12:00:00'), "dd 'de' MMMM 'de' yyyy", { locale: ptBR }) } catch { return s }
}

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

// ── Helpers de desenho ─────────────────────────────────
function sectionTitle(doc, text, x, y, w) {
  doc.setFillColor(...XLGRAY)
  doc.rect(x, y - 4.5, w, 8, 'F')
  doc.setDrawColor(...LGRAY)
  doc.setLineWidth(0.25)
  doc.rect(x, y - 4.5, w, 8, 'S')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8.5)
  doc.setTextColor(...GRAY)
  doc.text(text, x + 4, y)
  return y + 7
}

function hline(doc, x, y, w) {
  doc.setDrawColor(...LGRAY)
  doc.setLineWidth(0.25)
  doc.line(x, y, x + w, y)
}

function dataField(doc, label, value, x, y, maxW) {
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7.5)
  doc.setTextColor(...GRAY)
  doc.text(label, x, y)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9.5)
  doc.setTextColor(...DARK)
  const lines = doc.splitTextToSize(String(value || '—'), maxW)
  doc.text(lines, x, y + 5)
  return y + 5 + lines.length * 4.5
}

// ── Gerador principal (síncrono — logo já em base64) ───
export function generateOrderPDF(booking, form, operador = null) {
  const doc   = new jsPDF({ unit: 'mm', format: 'a4' })
  const pageW = doc.internal.pageSize.getWidth()
  const pageH = doc.internal.pageSize.getHeight()
  const M     = 18
  const CW    = pageW - M * 2
  const COL   = pageW / 2

  // Sempre no horário do Ceará: esta OS também é gerada no servidor, que roda em
  // UTC e carimbava 3 horas a mais.
  const issued   = new Date().toLocaleString('pt-BR', { timeZone: 'America/Fortaleza', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(', ', ' às ')
  const rodape = () => {
    const footY = pageH - 10
    doc.setFillColor(...BRAND)
    doc.rect(0, footY - 5, pageW, 15, 'F')
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7)
    doc.setTextColor(...WHITE)
    doc.text(
      'Turiva — Plataforma de Passeios & Transfers · Jericoacoara, CE · Documento gerado automaticamente',
      pageW / 2, footY + 2, { align: 'center' }
    )
  }
  // Grupo grande ou observação longa: continua em outra página em vez de
  // escrever por cima do rodapé.
  const cabe = (yAtual, altura) => {
    if (yAtual + altura <= pageH - 17) return yAtual
    rodape()
    doc.addPage()
    return 20
  }
  const dateStr  = fmtDate(booking.service_date)
  const dateLong = fmtDateLong(booking.service_date)
  const timeStr  = booking.service_time ? booking.service_time.slice(0, 5) : '—'
  const origin   = booking.pickup_place_name      || booking.origin_text       || '—'
  const dest     = booking.destination_place_name || booking.destination_text  || '—'
  const vehicle  = form.real_vehicle_text || booking.booking_vehicles?.[0]?.vehicle_name_snapshot || '—'
  const isTour   = booking.service_type === 'tour'
  const tipo     = isTour ? 'Passeio' : 'Transfer'
  const modo     = booking.booking_mode  === 'shared' ? 'Compartilhado' : 'Privativo'
  const colW2    = CW / 2 - 4

  // O link público da OS manda `name`/`cnpj`; o painel, `full_name`/`document_number`.
  // Conta Admin atendendo: a OS sai em nome da Turiva, não da pessoa.
  const coopName    = (operador?.user_type !== 'admin' && (operador?.full_name || operador?.name)) || 'Turiva Passeios & Transfers'
  const documento   = operador?.document_number ?? operador?.cnpj
  const coopCNPJ    = booking.dados_ordem && String(documento || '').replace(/\D/g, '').length === 11 ? null : documento
  const coopPhone   = operador?.phone
  const coopAddress = operador?.address
  const coopCEP     = operador?.cep
  const coopLogoB64 = operador?.logoBase64 || null

  let y = 0

  // ── Cabeçalho branco — Operador ────────────────────
  const HEADER_H = 30
  doc.setFillColor(...WHITE)
  doc.rect(0, 0, pageW, HEADER_H, 'F')

  // Borda laranja lateral esquerda
  doc.setFillColor(...BRAND)
  doc.rect(0, 0, 4, HEADER_H, 'F')

  const LOGO_SZ  = 22
  const LOGO_X   = 10
  const LOGO_Y   = 4
  const TEXT_X   = LOGO_X + LOGO_SZ + 4

  if (coopLogoB64) {
    // Logo carregado como base64
    try {
      // Formato vem do próprio data URI: o logo é reduzido para JPEG, mas um
      // PNG ainda pode chegar aqui (ex.: se a redução falhar).
      const fmt = /^data:image\/jpe?g/i.test(coopLogoB64) ? 'JPEG' : 'PNG'
      doc.addImage(coopLogoB64, fmt, LOGO_X, LOGO_Y, LOGO_SZ, LOGO_SZ)
    } catch {
      drawLogoPlaceholder(doc, coopName, LOGO_X, LOGO_Y, LOGO_SZ)
    }
  } else {
    drawLogoPlaceholder(doc, coopName, LOGO_X, LOGO_Y, LOGO_SZ)
  }

  // Nome do operador
  const availW = COL - TEXT_X - 4
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11)
  doc.setTextColor(...DARK)
  const nameLines = doc.splitTextToSize(coopName.toUpperCase(), availW)
  doc.text(nameLines, TEXT_X, 11)

  let infoY = 11 + nameLines.length * 5
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.5)
  doc.setTextColor(...GRAY)

  if (coopCNPJ) {
    const digitos = String(coopCNPJ).replace(/\D/g, '')
    const ehCnpj = digitos.length === 14
    doc.text(ehCnpj ? `CNPJ: ${digitos.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5')}` : `CPF: ${coopCNPJ}`, TEXT_X, infoY)
    infoY += 4.5
  }
  if (coopPhone) {
    doc.text(`Tel: ${foneLegivel(coopPhone)}`, TEXT_X, infoY)
    infoY += 4.5
  }
  if (coopAddress) {
    const addrLines = doc.splitTextToSize(coopAddress, availW)
    doc.text(addrLines, TEXT_X, infoY)
    infoY += addrLines.length * 4
  }
  const locationLine = coopCEP ? `CEP: ${coopCEP} · Jericoacoara — CE` : 'Jericoacoara — CE'
  doc.text(locationLine, TEXT_X, infoY)

  // OS info (lado direito)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8)
  doc.setTextColor(...GRAY)
  doc.text('ORDEM DE SERVIÇO', pageW - M, 9, { align: 'right' })

  doc.setFontSize(14)
  doc.setTextColor(...BRAND)
  doc.text(`Nº ${booking.booking_code}`, pageW - M, 18, { align: 'right' })

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7)
  doc.setTextColor(...GRAY)
  doc.text(`Emitida em ${issued}`, pageW - M, 25, { align: 'right' })

  // Borda inferior do cabeçalho
  doc.setDrawColor(...LGRAY)
  doc.setLineWidth(0.3)
  doc.line(0, HEADER_H, pageW, HEADER_H)

  // ── Faixa laranja — subtítulo ─────────────────────────
  doc.setFillColor(...BRAND)
  doc.rect(0, HEADER_H, pageW, 8, 'F')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8)
  doc.setTextColor(...WHITE)
  doc.text('TURIVA — PLATAFORMA DE PASSEIOS & TRANSFERS · JERICOACOARA, CE', pageW / 2, HEADER_H + 5.5, { align: 'center' })

  y = HEADER_H + 14

  // ── 1. DADOS DO VEÍCULO / MOTORISTA ───────────────────
  const papel = papelExecutor(form.executor_role)
  y = sectionTitle(doc, papel.secaoPdf, M, y, CW)
  y += 1

  dataField(doc, papel.veiculoPdf, vehicle, M, y, colW2)
  if (form.driver_name) {
    dataField(doc, `NOME DO ${papel.nome.toUpperCase()}:`, form.driver_name, COL + 2, y, colW2)
  }
  y += 11

  if (form.driver_phone) {
    dataField(doc, `WHATSAPP DO ${papel.nome.toUpperCase()}:`, foneLegivel(form.driver_phone), M, y, colW2)
    y += 9
  }

  y += 3

  // O QUE foi contratado (nome do passeio ou a rota).
  const servicoNome = booking.service_name
    || (booking.service_type !== 'tour'
        ? [booking.origin_text, booking.destination_text].filter(Boolean).join(' → ')
        : null)

  // ── 2. DADOS DO SERVIÇO ────────────────────────────────
  y = sectionTitle(doc, '2. DADOS DO SERVIÇO', M, y, CW)
  y -= servicoNome ? 2 : -1

  // O QUE foi contratado. Antes a OS dizia só "Passeio — Privativo" e o
  // motorista recebia o documento sem saber qual roteiro ia fazer.
  if (servicoNome) {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7.5)
    doc.setTextColor(...GRAY)
    doc.text('SERVIÇO CONTRATADO:', M, y + 3)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(11)
    doc.setTextColor(...DARK)
    const linhasNome = doc.splitTextToSize(String(servicoNome).replaceAll('→', ' / '), CW)
    doc.text(linhasNome, M, y + 8.5)
    y += 6 + linhasNome.length * 5

    // Roteiro resumido: o motorista precisa saber onde vai passar.
    if (booking.service_description) {
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(8)
      doc.setTextColor(...GRAY)
      const linhasDesc = doc.splitTextToSize(String(booking.service_description), CW).slice(0, 4)
      doc.text(linhasDesc, M, y + 2)
      y += linhasDesc.length * 3.8 + 2
    }
    y += 2
  }

  dataField(doc, 'TIPO DE SERVIÇO:', `${tipo} — ${modo}`, M, y, colW2)
  dataField(doc, 'DATA DO SERVIÇO:', dateLong, COL + 2, y, colW2)
  y += 9

  dataField(doc, 'Nº DE PASSAGEIROS:', `${booking.people_count || '—'} pessoa(s)`, M, y, colW2)
  if (booking.service_time) {
    dataField(doc, 'HORÁRIO DE SAÍDA:', `${timeStr}hs`, COL + 2, y, colW2)
  }
  y += 9

  // Duração prevista — evita o motorista se comprometer com outra corrida em
  // cima da hora (voo com pouso, por exemplo, ocupa o dia inteiro).
  if (booking.service_duration_hours) {
    const h = Number(booking.service_duration_hours)
    const txt = h < 1 ? `${Math.round(h * 60)} minutos`
              : Number.isInteger(h) ? `${h} hora(s)`
              : `${Math.floor(h)}h${String(Math.round((h % 1) * 60)).padStart(2, '0')}`
    dataField(doc, 'DURAÇÃO PREVISTA:', txt, M, y, colW2)
    y += 9
  }

  // Caixa SAÍDA / DATA
  doc.setFillColor(...XLGRAY)
  doc.roundedRect(M, y, CW, 10, 1.5, 1.5, 'F')
  doc.setDrawColor(...LGRAY)
  doc.setLineWidth(0.3)
  doc.roundedRect(M, y, CW, 10, 1.5, 1.5, 'S')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9.5)
  doc.setTextColor(...DARK)
  doc.text(`SAÍDA: ${timeStr}hs`, COL - 15, y + 6.5, { align: 'right' })
  doc.setTextColor(...LGRAY)
  doc.text('|', COL, y + 6.5, { align: 'center' })
  doc.setTextColor(...DARK)
  doc.text(`DATA: ${dateStr}`, COL + 15, y + 6.5, { align: 'left' })
  y += 13

  // Tabela Partida / Chegada
  const tH   = 7
  const labW = 52

  doc.setFillColor(...XLGRAY)
  doc.rect(M, y, labW, tH, 'F')
  doc.setFillColor(...WHITE)
  doc.rect(M + labW, y, CW - labW, tH, 'F')
  doc.setDrawColor(...LGRAY)
  doc.setLineWidth(0.3)
  doc.rect(M, y, CW, tH, 'S')
  doc.line(M + labW, y, M + labW, y + tH)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8)
  doc.setTextColor(...GRAY)
  // Passeio sai e volta do mesmo lugar; "Destino da Partida/Chegada" só faz
  // sentido em translado. Rótulos conforme o tipo de serviço.
  doc.text(isTour ? 'Local de embarque:' : 'Origem:', M + 3, y + 4.8)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9)
  doc.setTextColor(...DARK)
  doc.text(origin.replaceAll('→', ' / ').toUpperCase(), M + labW + 5, y + 4.8)
  y += tH

  doc.setFillColor(...XLGRAY)
  doc.rect(M, y, labW, tH, 'F')
  doc.setFillColor(...WHITE)
  doc.rect(M + labW, y, CW - labW, tH, 'F')
  doc.setDrawColor(...LGRAY)
  doc.rect(M, y, CW, tH, 'S')
  doc.line(M + labW, y, M + labW, y + tH)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8)
  doc.setTextColor(...GRAY)
  doc.text(isTour ? 'Retorno / destino:' : 'Destino:', M + 3, y + 4.8)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9)
  doc.setTextColor(...DARK)
  doc.text(dest.replaceAll('→', ' / ').toUpperCase(), M + labW + 5, y + 4.8)
  y += tH + 7

  // ── 3. DADOS DO CLIENTE ────────────────────────────────
  y = sectionTitle(doc, '3. DADOS DO CLIENTE', M, y, CW)
  y += 1

  dataField(doc, 'NOME:', booking.users?.full_name || '—', M, y, colW2)
  if (booking.users?.phone) {
    dataField(doc, 'TELEFONE / WHATSAPP:', foneLegivel(booking.users.phone), COL + 2, y, colW2)
  }
  y += 12

  const ordem = booking.dados_ordem
  if (!ordem) {
  // ── 4. LISTAGEM DE PASSAGEIROS ─────────────────────────
  y = cabe(y, 36)
  y = sectionTitle(doc, '4. LISTAGEM DE PASSAGEIROS', M, y, CW)
  y -= 2

  const pCols = [CW * 0.62, CW * 0.38]
  const pRowH = 7

  doc.setFillColor(210, 210, 210)
  doc.rect(M, y, CW, pRowH, 'F')
  doc.setDrawColor(...LGRAY)
  doc.setLineWidth(0.3)
  doc.rect(M, y, CW, pRowH, 'S')
  doc.line(M + pCols[0], y, M + pCols[0], y + pRowH)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7.5)
  doc.setTextColor(...GRAY)
  doc.text('NOME COMPLETO DO PASSAGEIRO', M + 4, y + 4.8)
  doc.text('DOCUMENTO', M + pCols[0] + 4, y + 4.8)
  y += pRowH

  const rowCount = Math.max(Number(booking.people_count || 1), 3)
  for (let i = 0; i < rowCount; i++) {
    y = cabe(y, pRowH)
    const bg = i % 2 === 0 ? WHITE : [252, 252, 252]
    doc.setFillColor(...bg)
    doc.rect(M, y, CW, pRowH, 'F')
    doc.setDrawColor(...LGRAY)
    doc.rect(M, y, CW, pRowH, 'S')
    doc.line(M + pCols[0], y, M + pCols[0], y + pRowH)
    if (i === 0 && booking.users?.full_name) {
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(8.5)
      doc.setTextColor(...DARK)
      doc.text(booking.users.full_name.toUpperCase(), M + 4, y + 4.8)
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(8)
      doc.setTextColor(40, 120, 40)
      doc.text('APRESENTAR', M + pCols[0] + 4, y + 4.8)
    }
    y += pRowH
  }
  y += booking.special_notes || form.dispatch_notes ? 7 : 4

  }

  // ── 5. OBSERVAÇÕES ─────────────────────────────────────
  const notes = [form.dispatch_notes, booking.special_notes].filter(Boolean).join(' | ')
  if (notes) {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8.5)
    const noteLines = doc.splitTextToSize(notes, CW - 8)
    const noteBoxH  = noteLines.length * 3.6 + 5
    y = cabe(y, noteBoxH + 9)
    y = sectionTitle(doc, `${ordem ? 4 : 5}. OBSERVAÇÕES`, M, y, CW)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8.5)
    doc.setTextColor(...DARK)
    doc.setFillColor(255, 253, 235)
    doc.setDrawColor(220, 190, 80)
    doc.setLineWidth(0.3)
    doc.rect(M, y - 3, CW, noteBoxH, 'F')
    doc.rect(M, y - 3, CW, noteBoxH, 'S')
    doc.text(noteLines, M + 4, y + 1.5)
    y += noteBoxH + 1
  }

  // ── 6. VALOR TOTAL ─────────────────────────────────────
  y = cabe(y, 24)
  doc.setFillColor(...BRAND)
  doc.roundedRect(M, y, CW, 11, 2, 2, 'F')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9)
  doc.setTextColor(...WHITE)
  doc.text('VALOR TOTAL:', M + 6, y + 7.5)
  doc.setFontSize(12)
  doc.text(fmtMoney(booking.total_amount), pageW - M - 4, y + 7.5, { align: 'right' })
  y += 11

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.5)
  doc.setTextColor(50, 130, 50)
  // Só o sinal foi pago: dizer "pagamento confirmado" faria o motorista não
  // cobrar o restante no embarque.
  const parcial = ordem || (booking.saldo?.saldo_centavos > 0 ? booking.saldo : null)
  if (parcial) {
    const rotuloSaldo = ordem
      ? (ordem.saldo_recebido ? 'Saldo recebido pelo prestador' : 'Saldo direto ao prestador')
      : (parcial.saldo_recebido ? 'Saldo recebido no embarque' : 'SALDO A RECEBER NO EMBARQUE')
    const detalhes = doc.splitTextToSize(
      `Sinal confirmado: ${fmtMoney(parcial.sinal_centavos / 100)}   |   ` +
      `${rotuloSaldo}: ${fmtMoney(parcial.saldo_centavos / 100)}`, CW - 8
    )
    doc.text(detalhes, M + 4, y + 4)
    y += 5 + detalhes.length * 4
  } else {
    doc.text('PAGAMENTO CONFIRMADO', M + 4, y + 4)
    y += 9
  }

  // ── Termos de Responsabilidade ─────────────────────────
  const coopRef = coopName !== 'Turiva Passeios & Transfers' ? `por "${coopName}"` : 'pelo operador parceiro credenciado'
  const termsText =
    `Este serviço será executado integralmente ${coopRef}, ` +
    `que assume plena responsabilidade pela qualidade, segurança e cumprimento do contratado. ` +
    `A plataforma TURIVA atua exclusivamente como intermediária tecnológica, não sendo responsável ` +
    `pela execução, imprevistos ou danos durante o serviço. O recebimento deste documento via WhatsApp ` +
    `confirma o conhecimento e aceite destes termos pelo cliente.`

  // Medir na letra em que o texto sai: na anterior, a linha quebrava cedo.
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(6)
  const termsLines = doc.splitTextToSize(termsText, CW - 8)
  const termsBoxH  = termsLines.length * 2.6 + 9
  y = cabe(y, termsBoxH)

  doc.setFillColor(252, 252, 255)
  doc.setDrawColor(180, 180, 210)
  doc.setLineWidth(0.3)
  doc.rect(M, y, CW, termsBoxH, 'F')
  doc.rect(M, y, CW, termsBoxH, 'S')

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(6.5)
  doc.setTextColor(60, 60, 100)
  doc.text('TERMOS DE RESPONSABILIDADE', M + 4, y + 4.5)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(6)
  doc.setTextColor(70, 70, 70)
  doc.text(termsLines, M + 4, y + 9)
  y += termsBoxH + 3

  // ── Rodapé ─────────────────────────────────────────────
  rodape()

  if (ordem) {
    const cabecalho = titulo => {
      doc.addPage()
      doc.setFont('helvetica', 'bold')
      doc.setTextColor(...DARK)
      doc.setFontSize(15)
      doc.text(titulo, M, 20)
      doc.setFontSize(10)
      doc.text(`Reserva ${booking.booking_code}`, M, 27)
      return 38
    }
    let yy = cabecalho('Dados da ordem de serviço')
    const pessoa = (rotulo, p) => {
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(10)
      const linhas = doc.splitTextToSize(`${rotulo}: ${p.nome} | CPF ${p.cpf}`, CW)
      if (yy + linhas.length * 6 > doc.internal.pageSize.getHeight() - 20) yy = cabecalho('Passageiros · continuação')
      doc.text(linhas, M, yy)
      yy += linhas.length * 6 + 2
    }
    pessoa('Responsável', ordem.responsavel)
    doc.text(`Valor total: ${fmtMoney(ordem.total_centavos / 100)}`, M, yy)
    doc.text(`Sinal confirmado: ${fmtMoney(ordem.sinal_centavos / 100)}`, M, yy+6)
    doc.text(`${ordem.saldo_recebido ? 'Saldo recebido pelo prestador' : 'Saldo direto ao prestador'}: ${fmtMoney(ordem.saldo_centavos / 100)}`, M, yy+12)
    yy += 25
    const passageiros = [...(ordem.responsavel_viaja ? [ordem.responsavel] : []), ...ordem.passageiros]
    passageiros.forEach((p,i)=>pessoa(`Passageiro ${i+1}`,p))
  }
  return doc
}

// ── Placeholder de logo (iniciais em caixa) ────────────
function drawLogoPlaceholder(doc, name, x, y, size) {
  const initials = (name || 'GJ')
    .split(/[\s-]+/).filter(Boolean).slice(0, 2)
    .map((w) => w[0].toUpperCase()).join('')

  doc.setFillColor(...BRAND)
  doc.roundedRect(x, y, size, size, 3, 3, 'F')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(size * 0.45)
  doc.setTextColor(...WHITE)
  doc.text(initials, x + size / 2, y + size * 0.62, { align: 'center' })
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
    form.driver_name  ? `👨‍✈️ *${papelExecutor(form.executor_role).nome}:* ${form.driver_name}`     : null,
    form.driver_phone ? `📞 *Tel. ${papelExecutor(form.executor_role).nome.toLowerCase()}:* ${form.driver_phone}` : null,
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
