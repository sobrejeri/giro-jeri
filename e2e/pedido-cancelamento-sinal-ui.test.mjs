import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const {outputFiles}=await build({
 stdin:{contents:`
  import React from 'react';
  import {renderToStaticMarkup} from 'react-dom/server';
  import Card from './packages/operador/src/components/PedidoCancelamentoSinalHml.jsx';
  export const render=pedido=>renderToStaticMarkup(<Card pedido={pedido}/>);
 `,loader:'jsx',resolveDir:process.cwd()},
 platform:'node',format:'cjs',target:'node22',bundle:true,write:false,
});
const exportsModule={exports:{}};
new Function('module','exports','require',outputFiles[0].text)(exportsModule,exportsModule.exports,(await import('node:module')).createRequire(import.meta.url));
const {render}=exportsModule.exports;
test('Admin vê Em revisão, sem agir nem confundir com cancelamento ou estorno',()=>{
 const html=render({estado:'em_revisao'});
 assert.match(html,/<strong>Em revisão<\/strong>/);
 assert.match(html,/ainda não foi confirmado/);
 assert.doesNotMatch(html,/<button|<form|<a\s/);
});
test('sem pedido e indisponibilidade são diferentes de em revisão',()=>{
 assert.match(render({estado:'sem_pedido'}),/Nenhum pedido registrado/);
 assert.match(render(null),/Consulta indisponível/);
 assert.doesNotMatch(render(null),/<strong>Em revisão/);
});
