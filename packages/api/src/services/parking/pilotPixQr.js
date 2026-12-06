import QRCode from 'qrcode'

// Recover the visual QR from the exact verified Pix Copia e Cola string.
// This is an offline encoding step, not another request to the gateway.
export async function encodePrivatePixQr(code) {
  if (typeof code !== 'string' || !code.startsWith('000201') || code.length > 1024) return null
  try {
    const png = await QRCode.toBuffer(code, { type: 'png', errorCorrectionLevel: 'M', margin: 4, width: 420 })
    return png.toString('base64')
  } catch {
    // A rendering failure must never hide the existing copy-and-paste code.
    return null
  }
}
