// Contas puras da divisão de um pedido entre agências (servidor e site usam as mesmas).
export const DIVIDIR = 'dividir_pedido';

/**
 * No menor número de partes: [[índice]]. `quem`: as agências que fazem cada item.
 * `junto(agência, índices)`: ela faz todos no mesmo pedido? O que ninguém faz fica sozinho.
 */
export function repartir(quem, junto = () => true) {
  const faltam = new Set(quem.keys()), partes = [], agencias = [...new Set(quem.flat())].sort();
  while (faltam.size) {
    let parte = [];
    for (const a of agencias) {
      const dela = [...faltam].reduce((l, i) => (quem[i].includes(a) && junto(a, [...l, i]) ? [...l, i] : l), []);
      if (dela.length > parte.length) parte = dela;
    }
    if (!parte.length) parte = [[...faltam][0]];
    for (const i of parte) faltam.delete(i);
    partes.push(parte);
  }
  return partes.sort((a, b) => a[0] - b[0]); // na ordem em que o cliente escolheu
}

/** O grupo dividido pelos lugares de cada parte. Parte só de serviço (guia): o grupo todo. */
export function pessoasPorParte(total, lugares) {
  const com = lugares.flatMap((l, i) => (l > 0 ? [i] : [])), saida = lugares.map(() => total);
  if (com.length < 2) return saida;
  const sobra = Math.max(0, total - com.length), soma = com.reduce((t, i) => t + lugares[i] - 1, 0);
  let ate = 0, dadas = 0;
  com.forEach((i, k) => {
    ate += lugares[i] - 1;
    const alvo = k === com.length - 1 ? sobra : soma ? Math.round(sobra * ate / soma) : 0;
    saida[i] = 1 + alvo - dadas; dadas = alvo;
  });
  return saida;
}
