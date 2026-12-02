// O upload existente limita o nome a 40 caracteres e acrescenta timestamp/extensão.
// Reserve espaço para a marca, sem modificar URLs já publicadas.
export function imageSeoName(kind, ...parts) {
  const prefix = kind === 'tours' ? 'passeio' : kind === 'routes' ? 'transfer' : 'veiculo';
  const name = parts.filter(part => typeof part === 'string').join(' ')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const brand = 'turiva';
  const remaining = 40 - prefix.length - brand.length - 2;
  const subject = name.slice(0, remaining).replace(/-+$/g, '');
  return [prefix, subject, brand].filter(Boolean).join('-');
}
