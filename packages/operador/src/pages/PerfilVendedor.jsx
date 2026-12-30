import { useRef, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Camera, Loader2, LogOut } from 'lucide-react'
import { api } from '../lib/api'
import { useAuth } from '../contexts/AuthContext'
import { Avatar, Cartao, Linha } from '../components/vendedores/pecas'
import { pct } from '../lib/vendedores'
import { casa as qualCasa } from '../lib/cooperativa'

const telefone = (t) => { const d = String(t || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, ''); return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : t || '—' }
const lerFoto = (arquivo) => new Promise((ok, erro) => { const l = new FileReader(); l.onload = () => ok(l.result); l.onerror = () => erro(new Error('Não foi possível ler a foto.')); l.readAsDataURL(arquivo) })

// Perfil do vendedor: a foto ele troca; nome, WhatsApp e regras são da agência.
export default function PerfilVendedor() {
  const { user, token, refresh, updateTokens, logout } = useAuth(), arquivo = useRef(null), [erro, setErro] = useState(null)
  const v = user.vendedor || {}, casa = qualCasa(user), agencia = user.agencia?.nome || casa
  const foto = useMutation({
    mutationFn: async (f) => {
      if (!/^image\/(jpeg|png|webp)$/.test(f.type)) throw new Error('Use uma foto JPG, PNG ou WebP.')
      if (f.size > 2 * 1024 * 1024) throw new Error('A foto precisa ter até 2 MB.')
      return api.uploadPhoto(await lerFoto(f), f.type)
    },
    onMutate: () => setErro(null), onError: (e) => setErro(e.message),
    onSuccess: async () => { const r = await api.me(); updateTokens(token, refresh, r.user || r) },
  })
  return <div className="mx-auto max-w-xl space-y-3">
    <h1 className="sr-only">Meu perfil</h1>
    <section className="flex items-center gap-4 rounded-3xl bg-[#121214] p-5 text-white">
      <Avatar pessoa={{ id: user.id, nome: user.full_name, foto: user.profile_photo_url }} tam="h-16 w-16 text-xl"/>
      <div className="min-w-0 flex-1"><p className="truncate text-lg font-bold">{user.full_name}</p><p className="truncate text-[13px] text-white/60">{v.motorista || 'Vendas'} · {agencia}</p>
        <button type="button" disabled={foto.isPending} onClick={() => arquivo.current?.click()} className="mt-2 inline-flex h-9 items-center gap-1.5 rounded-lg bg-white/10 px-3 text-[13px] font-semibold disabled:opacity-60">{foto.isPending ? <Loader2 size={15} className="animate-spin" aria-hidden="true"/> : <Camera size={15} aria-hidden="true"/>}{user.profile_photo_url ? 'Trocar foto' : 'Colocar foto'}</button>
        <input ref={arquivo} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1} aria-label="Foto do perfil" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) foto.mutate(f) }}/></div>
    </section>
    {erro && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{erro}</p>}
    <Cartao titulo="Seus dados"><Linha rot="WhatsApp de acesso" val={telefone(user.phone)}/>{user.document_number && <Linha rot="CPF" val={'•••.•••.•••-' + String(user.document_number).replace(/\D/g, '').slice(-2)}/>}
      <p className="pt-2 text-[13px] text-gray-500">Para mudar seus dados, fale com a {casa}.</p></Cartao>
    {v.cidades !== undefined && <Cartao titulo="Cidades que você atende"><p className="py-1 text-sm text-gray-700">{!v.cidades ? `Todas as cidades da ${agencia}` : v.cidades.length ? v.cidades.join(', ') : 'Nenhuma no momento. Fale com a ' + casa + ' para voltar a receber pedidos.'}</p>
      {v.cidades?.length > 0 && <p className="pt-1 text-[13px] text-gray-500">Você recebe, responde e vende só o que é dessas cidades.</p>}</Cartao>}
    <Cartao titulo={`Combinado com a ${casa}`}><Linha rot="Comissão sobre a venda paga" val={pct(v.comissao_pct)}/><Linha rot="Desconto que você pode dar" val={v.desconto_max_pct == null ? 'Sem limite' : v.desconto_max_pct > 0 ? `Até ${pct(v.desconto_max_pct)}` : 'Nenhum'}/>
      <Linha rot="Lançar despesa" val={v.pode_despesas ? 'Sim' : 'Não'}/><Linha rot="Cancelar venda" val={v.pode_cancelar ? 'Direto' : `Com aprovação da ${casa}`}/></Cartao>
    <button type="button" onClick={logout} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white font-bold text-gray-700"><LogOut size={17} aria-hidden="true"/>Sair</button>
  </div>
}
