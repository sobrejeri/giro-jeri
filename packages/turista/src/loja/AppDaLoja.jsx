import { useEffect } from 'react'
import { Link, Navigate, NavLink, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { CalendarCheck, MessageCircle, Sparkles, Store, WifiOff } from 'lucide-react'
import { MarketingTracker, PrivateRoute } from '../App'
import OfflineBanner from '../components/OfflineBanner'
import LojaAgencia from '../pages/LojaAgencia'
import DiscoverVillage from '../pages/DiscoverVillage'
import JeriGuide from '../pages/JeriGuide'
import GuidePlace from '../pages/GuidePlace'
import PerfilPublico from '../pages/PerfilPublico'
import PerfilOperador from '../pages/PerfilOperador'
import Auth from '../pages/Auth'
import Bookings from '../pages/Bookings'
import BookingDetail from '../pages/BookingDetail'
import Legal from '../pages/Legal'
import PasseioPersonalizado from '../pages/PasseioPersonalizado'
import CheckoutLayout from '../components/layout/CheckoutLayout'
import CheckoutPayment from '../pages/checkout/CheckoutPayment'
import CheckoutProcessando from '../pages/checkout/CheckoutProcessando'
import CheckoutSucesso from '../pages/checkout/CheckoutSucesso'
import PixSinal from '../pages/checkout/PixSinal'
import { lojaAtual } from '../lib/lojaAtual.js'
import { LojaProvider, useLoja } from './LojaContext'
import { LogoDaLoja } from './pecas'
import { linkCotacao } from './cotacao'
import LojaInicio from './LojaInicio'
import LojaPasseio from './LojaPasseio'
import LojaTranslado from './LojaTranslado'
import './loja.css'

// App da loja da agência. As rotas são só estas: as telas do Turiva oficial
// (Lojinha geral, carrinho, afiliado…) não existem aqui dentro, então nenhum
// toque leva até elas. Endereço desconhecido volta para o início DA LOJA.
function Moldura() {
  const { pathname } = useLocation()
  const { nome, loja, personalizada, situacao } = useLoja()
  const aberta = situacao === 'aberta'
  const inicio = pathname === '/' || pathname === ''
  const aba = ({ isActive }) => 'flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-semibold ' + (isActive ? 'text-brand' : 'text-gray-500')
  const abaPc = ({ isActive }) => 'rounded-full px-4 py-2 text-[14px] font-semibold ' + (isActive ? 'bg-white text-brand' : 'text-white hover:bg-white/15')
  // A loja básica já tem cabeçalho e botão próprios na tela inicial.
  if (inicio && !personalizada) return <Outlet/>
  return <div className="min-h-screen pb-[72px] lg:pb-0">
    <div className={'loja-barra sticky top-0 z-[45] text-white ' + (inicio ? 'hidden lg:block' : '')}>
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4 lg:h-16 lg:px-6">
        <Link to="/" className="flex min-w-0 flex-1 items-center gap-2.5" aria-label={'Início da loja ' + nome}><LogoDaLoja tamanho="h-9 w-9 text-base"/><span className="truncate text-[16px] font-extrabold">{nome}</span></Link>
        <nav aria-label="Menu da loja" className="hidden gap-1 lg:flex"><NavLink end to="/" className={abaPc}>Loja</NavLink>{aberta && <NavLink to="/eventos" className={abaPc}>Descubra</NavLink>}<NavLink to="/minhas-reservas" className={abaPc}>Reservas</NavLink></nav>
        {aberta && <a href={linkCotacao(loja.whatsapp, nome)} target="_blank" rel="noopener noreferrer" className="hidden items-center gap-2 rounded-full bg-white/15 px-4 py-2 text-[14px] font-semibold lg:inline-flex"><MessageCircle size={16} aria-hidden="true"/>WhatsApp</a>}
      </div>
    </div>
    <OfflineBanner/>
    <div className="loja-conteudo mx-auto max-w-[430px] lg:max-w-6xl"><Outlet/></div>
    <nav aria-label="Menu da loja" className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-w-[430px] border-t border-gray-100 bg-white pb-[env(safe-area-inset-bottom)] lg:hidden">
      <NavLink end to="/" className={aba}><Store size={21} aria-hidden="true"/>Loja</NavLink>
      {aberta && <NavLink to="/eventos" className={aba}><Sparkles size={21} aria-hidden="true"/>Descubra</NavLink>}
      <NavLink to="/minhas-reservas" className={aba}><CalendarCheck size={21} aria-hidden="true"/>Reservas</NavLink>
      {aberta && <a href={linkCotacao(loja.whatsapp, nome)} target="_blank" rel="noopener noreferrer" className={aba({ isActive: false })}><MessageCircle size={21} aria-hidden="true"/>WhatsApp</a>}
    </nav>
  </div>
}

// Links antigos do guia (/passeios/?passeio=<id>) abrem o passeio NESTA loja.
function PasseioDoGuia() {
  const id = new URLSearchParams(useLocation().search).get('passeio')
  return <Navigate to={id ? '/passeio/' + encodeURIComponent(id) : '/'} replace/>
}
function Inicio() { return useLoja().personalizada ? <LojaInicio/> : <LojaAgencia/> }

// Loja fora do ar não pode esconder a reserva de quem já comprou: ela abre aqui
// mesmo, com a marca da agência.
function JaTemReserva() {
  const { nome, zap } = useLoja()
  const link = zap(`Olá, ${nome}! Já tenho um passeio marcado com vocês e quero falar sobre ele.`)
  return <div className="mt-6 border-t border-gray-100 pt-5"><h2 className="font-bold text-gray-900">Já tem uma reserva?</h2>
    <p className="mt-1 text-sm text-gray-500">Ela continua valendo.</p>
    <Link to="/minhas-reservas" className="mt-3 flex h-12 items-center justify-center rounded-xl bg-gray-900 px-6 font-bold text-white">Ver minha reserva</Link>
    {link && <a href={link} target="_blank" rel="noreferrer" className="mt-2 flex h-12 items-center justify-center rounded-xl border border-gray-200 px-6 font-bold text-gray-900">Falar com a agência</a>}</div>
}

// Reservas, pagamento e entrada: funcionam com a loja aberta ou fora do ar.
const rotasDoCliente = <>
  <Route path="minhas-reservas" element={<PrivateRoute><Bookings/></PrivateRoute>}/>
  <Route path="minhas-reservas/:id" element={<PrivateRoute><BookingDetail/></PrivateRoute>}/>
  <Route path="cancelamento" element={<Legal/>}/>
  <Route path="termos" element={<Legal/>}/>
  <Route path="privacidade" element={<Legal/>}/>
  <Route path="login" element={<Auth defaultTab="login"/>}/>
  <Route path="cadastro" element={<Auth defaultTab="register"/>}/>
</>
const rotasDePagamento = <Route path="checkout" element={<PrivateRoute><CheckoutLayout/></PrivateRoute>}>
  <Route path="sinal/:id" element={<PixSinal/>}/>
  <Route path="pagamento" element={<CheckoutPayment/>}/>
  <Route path="processando" element={<CheckoutProcessando/>}/>
  <Route path="sucesso" element={<CheckoutSucesso/>}/>
</Route>

const Aviso = ({ children }) => <main className="grid min-h-screen place-items-center bg-white px-8 text-center"><div>{children}</div></main>

function Conteudo() {
  const { situacao, nome, foto, tentarDeNovo, pedidosNoApp } = useLoja()
  if (situacao === 'carregando') return <main role="status" className="grid min-h-screen place-items-center bg-white text-center"><div>
    {nome && <><LogoDaLoja tamanho={'h-20 w-20 text-4xl mx-auto shadow ' + (foto ? '' : 'ring-1 ring-gray-100')}/><p className="mt-3 text-[17px] font-extrabold text-gray-900">{nome}</p></>}
    <div className="mx-auto mt-5 h-7 w-7 animate-spin rounded-full border-2 border-gray-300 border-t-transparent"/><span className="sr-only">Carregando a loja…</span></div></main>
  // Falha de internet NÃO manda para o Turiva: fica aqui e tenta de novo.
  if (situacao === 'falha') return <Aviso><WifiOff size={38} className="mx-auto text-gray-300" aria-hidden="true"/><h1 className="mt-3 text-lg font-bold text-gray-900">Não foi possível abrir {nome || 'a loja'}</h1>
    <p className="mt-1 text-sm text-gray-500">Confira a internet e tente de novo.</p><button type="button" onClick={tentarDeNovo} className="mt-4 h-11 rounded-xl bg-gray-900 px-5 font-bold text-white">Tentar de novo</button></Aviso>
  if (situacao === 'inexistente') return <Aviso><Store size={40} className="mx-auto text-gray-300" aria-hidden="true"/><h1 className="mt-3 text-lg font-bold text-gray-900">Loja não encontrada</h1><p className="mt-1 text-sm text-gray-500">Confira o link com a agência.</p></Aviso>
  if (situacao === 'desligada') return <Routes><Route element={<Moldura/>}>{rotasDoCliente}</Route>{rotasDePagamento}<Route path="*" element={<Aviso><Store size={40} className="mx-auto text-gray-300" aria-hidden="true"/><h1 className="mt-3 text-lg font-bold text-gray-900">{nome}</h1><p className="mt-1 text-sm text-gray-500">Esta loja está indisponível no momento.</p><JaTemReserva/></Aviso>}/></Routes>
  return <Routes>
    <Route element={<Moldura/>}>
      <Route index element={<Inicio/>}/>
      <Route path="passeio/:id" element={<LojaPasseio/>}/>
      <Route path="passeios/*" element={<PasseioDoGuia/>}/>
      <Route path="eventos" element={<DiscoverVillage/>}/>
      <Route path="jericoacoara" element={<JeriGuide key="jeri" initialDestination="jeri"/>}/>
      <Route path="prea" element={<JeriGuide key="prea" initialDestination="prea"/>}/>
      <Route path="destinos/:slug" element={<GuidePlace/>}/>
      <Route path="turiva" element={<PerfilPublico/>}/>
      <Route path="op/:id" element={<PerfilOperador/>}/>
      {pedidosNoApp && <><Route path="passeio-personalizado" element={<PasseioPersonalizado/>}/><Route path="translado" element={<LojaTranslado/>}/></>}
      {rotasDoCliente}
      <Route path="*" element={<Navigate to="/" replace/>}/>
    </Route>
    {rotasDePagamento}
  </Routes>
}

export default function AppDaLoja() {
  // "Adicionar à Tela de Início": sem o manifesto do Turiva (que abre a tela
  // oficial), o atalho guarda o endereço da loja.
  useEffect(() => { document.querySelector('link[rel="manifest"]')?.remove() }, [])
  return <LojaProvider slug={lojaAtual()}><MarketingTracker/><Conteudo/></LojaProvider>
}
