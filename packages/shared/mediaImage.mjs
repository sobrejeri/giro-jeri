// Decode the selected photo once, bound both dimensions, and always settle even
// if the browser cannot decode the original format or allocate a canvas.
export function resizeMediaImage(file, max = 1280, quality = 0.82) {
  return new Promise((resolve, reject) => {
    let url, timer, img
    const finish = (error, value) => {
      clearTimeout(timer)
      if (img) { img.onload = null; img.onerror = null }
      if (url) URL.revokeObjectURL(url)
      if (error) reject(error); else resolve(value)
    }
    try {
      if (!file?.size || (file.type && !file.type.startsWith('image/'))) {
        throw new Error('Selecione uma foto válida.')
      }
      img = new Image()
      timer = setTimeout(() => finish(new Error('Não foi possível preparar a foto. Tente outra imagem.')), 30000)
      img.onerror = () => finish(new Error('Não foi possível abrir esta foto. Tente JPEG ou PNG.'))
      img.onload = () => {
        try {
          const width = img.naturalWidth, height = img.naturalHeight
          if (!width || !height) throw new Error('Foto inválida.')
          const scale = Math.min(1, max / Math.max(width, height))
          const canvas = document.createElement('canvas')
          canvas.width = Math.max(1, Math.round(width * scale))
          canvas.height = Math.max(1, Math.round(height * scale))
          const ctx = canvas.getContext('2d')
          if (!ctx) throw new Error('Não foi possível preparar a foto.')
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
          const data = canvas.toDataURL('image/jpeg', quality)
          if (!data.startsWith('data:image/jpeg;base64,')) throw new Error('Não foi possível converter a foto.')
          finish(null, data)
        } catch (error) { finish(error) }
      }
      url = URL.createObjectURL(file)
      img.src = url
    } catch (error) { finish(error) }
  })
}
