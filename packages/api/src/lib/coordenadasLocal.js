// Google Maps copia latitude, longitude com ponto decimal; também aceitamos
// vírgula decimal com ponto e vírgula, ou valores separados por espaço.
export function interpretarCoordenadas(value) {
  const texto = String(value ?? '').trim();
  const match = texto.match(/^\s*([+-]?\d+(?:\.\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?)\s*$/) ||
    texto.match(/^\s*([+-]?\d+(?:[.,]\d+)?)\s*;\s*([+-]?\d+(?:[.,]\d+)?)\s*$/) ||
    texto.match(/^\s*([+-]?\d+(?:\.\d+)?)\s+([+-]?\d+(?:\.\d+)?)\s*$/);
  if (!match) return null;
  const lat=Number(match[1].replace(',','.')), lon=Number(match[2].replace(',','.'));
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat)<=90 && Math.abs(lon)<=180
    ? {lat,lon} : {invalid:true};
}
