import { readFileSync } from 'node:fs';
import { previewJijocaSupervisedWindow } from '../packages/api/src/services/jijocaSupervisedWindow.js';

try {
  const raw=readFileSync(0);
  if (raw.byteLength>8192) throw Error('input too large');
  const input=JSON.parse(raw.toString('utf8'));
  console.log(JSON.stringify(previewJijocaSupervisedWindow(input)));
} catch {
  console.error('Entrada inválida: envie somente o JSON interno de evidências, sem identificadores pessoais.');
  process.exitCode=1;
}
