// Portal simulado: mesmos ids, eventos e formato de envio do portal oficial (GeneXus),
// sem copiar a página da Prefeitura. Conta o que recebeu para os testes conferirem.
import { createServer } from 'node:http'
const PDF = (t) => Buffer.from('%PDF-1.4\n% ' + t + ' SIMULADO SEM VALOR\n' + '1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF')
const base = '/satjij/servlet/com.satweb.'
const topo = '<style>body{font:14px sans-serif;margin:0}header{background:#024761;color:#fff;padding:18px 30px;font-size:22px}main{padding:16px 30px;max-width:900px}label{display:inline-block;margin:6px 12px 6px 0;font-size:12px;color:#666}label *{display:block;font-size:14px;padding:4px}td,th{border:1px solid #ccc;padding:4px 8px}</style><header>PORTAL SIMULADO, SEM VALOR</header><main>'
// Mesmo formato do oficial: cada botão manda o nome do evento e só depois troca de página.
const vai = `<p id=erro></p><script>async function vai(ev,p){try{await fetch('',{method:'POST',body:new URLSearchParams({GXState:JSON.stringify({_EventName:ev})})});location.href='${base}'+p}catch{erro.textContent='Um erro ocorreu na rede durante tentativa de acessar o servidor (0).'}}</script>`
const menu = `<p><input type=button id=BUTTON2_MPAGE value="Gerar Taxa" onclick="vai('EGERAR TAXA_MPAGE.','formtaxatur')"> <input type=button id=BUTTON3_MPAGE value="Reimprimir Taxa" onclick="vai('EREIMPRIMIR TAXA_MPAGE.','consultataxa')"></p>${vai}`
const campo = (id, r, x = '') => `<label ${x}>${r}<input id=${id} ${/DATA/.test(id) ? 'value="  /  /    "' : ''}></label>`
const sel = (id, r, ops, x = '') => `<label ${x}>${r}<select id=${id}>${ops.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></label>`

export async function portalSimulado(modo = {}) {
  const e = { envios: [], cadastros: 0, geradas: 0, titulos: [...(modo.titulos || [])], modo }
  const srv = createServer(async (q, r) => {
    const u = new URL(q.url, 'http://x'), pag = u.pathname.replace(base, ''); let corpo = ''; for await (const c of q) corpo += c
    const html = (t) => { r.setHeader('content-type', 'text/html; charset=utf-8'); r.end('<!doctype html><meta charset=utf-8>' + topo + t) }, json = (o) => { r.setHeader('content-type', 'application/json'); r.end(JSON.stringify(o)) }
    if (/^\/pdf/.test(u.pathname)) { r.setHeader('content-type', 'application/pdf'); return r.end(PDF(u.searchParams.get('t'))) }
    if (q.method === 'POST') {
      let ev, f = {}
      try { ev = JSON.parse(corpo).events[0]; f = JSON.parse(corpo) } catch { const p = new URLSearchParams(corpo); ev = JSON.parse(p.get('GXState'))._EventName; f = Object.fromEntries(p) }
      e.envios.push(ev)
      for (const [nome, vezes] of Object.entries(modo.cai || {})) if (vezes > 0 && ev.includes(nome)) { modo.cai[nome]--; e.quedas = (e.quedas || 0) + 1; return q.socket.destroy() }
      if (ev === 'VALIDV_VISITANTEUF') return json({ cidades: f.uf === 'CE' ? ['Acaraú', 'Fortaleza', 'Jijoca de Jericoacoara'] : ['Outra Cidade'] })
      if (/CONFIRMAR DADOS/.test(ev)) { if (modo.recusa) return json({ erro: modo.recusa }); e.cadastros++; e.dados = f; return json({ qtde: modo.qtde ?? ((Date.parse(f.vTAXATURDATAFIN.split('/').reverse().join('-')) - Date.parse(f.vTAXATURDATAINI.split('/').reverse().join('-'))) / 86400000), valor: modo.valor ?? '41,50' }) }
      if (/GERAR O BOLETO/.test(ev)) {
        if (modo.naoGera) return json({})
        e.geradas++; const ref = String(900100 + e.geradas); e.titulos.push({ doc: f.vVISITANTEDOCNUM, nome: f.vTAXATURNOME, ref, valor: '41,50', situacao: 'Aberto' })
        if (modo.caiAoGerar) return q.socket.destroy()
        return json({ ref })
      }
      return json({})
    }
    if (pag === 'gerataxaturs') return html(`<a id=IMAGE1 href="javascript:void 0" onclick="vai(&quot;${modo.bandeira || "E'PORTUGUêS'."}&quot;,'gerataxatur2')">Versão em Português</a>${vai}`)
    if (pag === 'gerataxatur2') return html(menu + '<p>VAI VISITAR JERICOACOARA?</p>')
    if (pag === 'consultataxa') {
      if (u.searchParams.has('doc')) { const d = u.searchParams.get('doc'), daqui = e.titulos.filter((t) => t.doc === d), linha = (t) => String(daqui.indexOf(t) + 1).padStart(4, '0'); return html(daqui.map((t) => `<!--l--><tr><td style="display:none">1</td><td style="display:none">2</td><td>${t.nome}</td><td>${t.doc}</td><td>${t.ref}</td><td>${t.valor}</td><td>${t.situacao}</td><td><img id="vIMP_${linha(t)}" width=16 height=16 alt=Boleto onclick="abre('BOLETO','${t.ref}','${linha(t)}')"></td><td>-</td><td>${t.situacao === 'Pago' && !modo.semVoucher ? `<img id="vVOUCHER_${linha(t)}" width=16 height=16 alt=Voucher onclick="abre('VOUCHER','${t.ref}','${linha(t)}')">` : ''}</td></tr>`).join('')) }
      return html(menu + sel('vTAXATURTIPODOC', 'Tipo', [['1', 'CPF'], ['4', 'PASSAPORTE']]) + campo('vTAXATURDOCNUM', 'Nº do documento') + `<table id=Grid1ContainerTbl><thead><tr><th style="display:none">Taxa Tur Id</th><th style="display:none">Cod. Contribuinte</th><th>Nome</th><th>Nº Documento</th><th>Titulo</th><th>Valor da Taxa</th><th>Status</th>${modo.cabecalhoDesalinhado ? '<th></th>' : ''}<th>Boleto</th><th>Cartão de Crédito</th><th>Voucher</th></tr></thead><tbody></tbody></table>
<script>vTAXATURDOCNUM.onchange=async()=>{const t=await(await fetch('?doc='+encodeURIComponent(vTAXATURDOCNUM.value))).text();document.querySelector('tbody').innerHTML=t.split('<!--l-->').slice(1).join('')}
async function abre(q,ref,n){await fetch('',{method:'POST',body:new URLSearchParams({GXState:JSON.stringify({_EventName:"E'IMPRIMIR "+q+"'."+n})})});const u='/pdf?t='+q+'-'+ref,m='${modo.entrega || 'quadro'}';if(m==='quadro'){const f=document.createElement('iframe');f.src=u;document.body.append(f)}else if(m==='mesma')location.href=u;else window.open(m==='externo'?'https://exemplo.invalid/boleto.pdf':u)}</script>`)
    }
    if (pag === 'formtaxatur') return html(menu + `<p>1º PASSO</p>${campo('vTAXATURDATAINI', 'Chegada')}${campo('vTAXATURDATAFIN', 'Saída')}${sel('vTAXATURMOTIVO', 'Motivo', ['Turismo e Lazer', 'Negócios', 'Pesquisa', 'Outros'].map((x) => [x, x]))}<p>2º PASSO</p>
${sel('vVISITANTEDOCTIPO', 'Tipo', [['1', 'CPF'], ['4', 'PASSAPORTE']])}${campo('vVISITANTEDOCNUM', 'Documento')}${sel('vTAXATURSEXO', 'Gênero', [['Masculino', 'Masculino'], ['Feminino', 'Feminino'], ['NaoInfo', 'Não desejo informar']])}${campo('vTAXATURNOME', 'Nome')}${campo('vTAXATURDATANASC', 'Nascimento')}${sel('vVISITANTESIT1', 'Condição', [['1', 'Pessoa Sem Deficiência'], ['2', 'Pessoa Com Deficiência']])}
${sel('vPAISID', 'País', [['76', 'Brasil'], ['620', 'Portugal']])}<span id=br>${sel('vVISITANTEUF', 'Estado', [['', 'Selecione'], ['CE', 'CEARÁ'], ['SP', 'SÃO PAULO']])}${sel('vVISITANTECIDADE', 'Cidade', [])}</span><span id=ex hidden>${campo('vVISITANTEUF1', 'Estado')}${campo('vVISITANTECIDADE1', 'Cidade')}</span>
${campo('vPRPLGRTIP', 'Tipo de rua')}${campo('vPRPLGRNOM', 'Rua')}${campo('vPRPLGRNUM', 'Número')}${campo('vPRPFONERES', 'Telefone')}${campo('vPRPEMAIL', 'E-mail')}${sel('vHOTELID1', 'Hospedagem', [['0', 'Selecione'], ...(modo.hoteis || [])])}${campo('vVISITANTEHOTELOUT', 'Outra hospedagem')}
<input type=button id=BUTTON1 value="Confirmar Dados"><div id=p4 hidden><p>4º PASSO</p>Dias de permanência <input id=vTOTALDIAS value=0> Total <input id=vVALORTOTAL value="0,00"> <input type=button id=BUTTON4 value="Gerar Taxa com esses dados"></div><p id=fim hidden>Seu Boleto foi gerado. Agora Imprima.</p><input id=vTITNUM value=0 style="display:none">
<script>
const tudo=()=>Object.fromEntries([...document.querySelectorAll('input[id^=v],select[id^=v]')].map(x=>[x.id,x.value]))
const antigo=async(ev)=>{const p=new URLSearchParams(tudo());p.set('GXState',JSON.stringify({BUTTON4_Jsonclick:"confirm('AO GERAR O BOLETO A OBRIGAÇÃO TRIBUTÁRIA FICARÁ EM ABERTO')",_EventName:ev}));return (await fetch('',{method:'POST',body:p})).json()}
for(const id of ['vTAXATURDATAINI','vTAXATURDATAFIN','vTAXATURDATANASC'])document.getElementById(id).oninput=(e)=>{const d=e.target.value.replace(/\\D/g,'').slice(0,8);e.target.value=[d.slice(0,2),d.slice(2,4),d.slice(4)].filter(Boolean).join('/')}
for(const id of ['vTAXATURDATAINI','vTAXATURDATAFIN','vVISITANTEDOCNUM','vTAXATURDATANASC'])document.getElementById(id).onchange=()=>antigo('E'+id.toUpperCase()+'.ISVALID.').then(()=>{${modo.cadastroAntigo ? "if(id==='vVISITANTEDOCNUM'){vTAXATURNOME.value='OUTRO NOME';vTAXATURNOME.readOnly=true}" : ''}})
vPAISID.onchange=()=>{br.hidden=vPAISID.value!=='76';ex.hidden=!br.hidden}
vVISITANTEUF.onchange=async()=>{const r=await(await fetch('',{method:'POST',body:JSON.stringify({events:['VALIDV_VISITANTEUF'],uf:vVISITANTEUF.value})})).json();vVISITANTECIDADE.innerHTML=r.cidades.map(c=>'<option value="'+c.toUpperCase()+'">'+c+'</option>').join('')}
BUTTON1.onclick=async()=>{const r=await antigo("E'CONFIRMAR DADOS'.");if(r.erro)return alert(r.erro);vTOTALDIAS.value=r.qtde;vVALORTOTAL.value=r.valor;p4.hidden=false}
BUTTON4.onclick=async()=>{if(!confirm('AO GERAR O BOLETO A OBRIGAÇÃO TRIBUTÁRIA FICARÁ EM ABERTO ATÉ QUE HAJA PAGAMENTO. DESEJA GERAR MESMO ASSIM?'))return;const r=await antigo("E'GERAR O BOLETO'.");if(r.ref){vTITNUM.value=r.ref;fim.hidden=false}}
</script>`)
    r.statusCode = 404; r.end()
  })
  await new Promise((ok) => srv.listen(modo.porta || 0, '127.0.0.1', ok))
  return { estado: e, url: `http://127.0.0.1:${srv.address().port}${base}gerataxaturs`, fechar: () => { srv.closeAllConnections(); srv.close() } }
}
