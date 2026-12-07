import { test, expect, devices } from '@playwright/test'
import { startSharedAgendaFixture } from './helpers/shared-tour-agenda-http.mjs'

const local = new Set(['127.0.0.1', 'localhost'])
const tourId = '47000000-0000-4000-8000-000000000011'
const region = { id: '47000000-0000-4000-8000-000000000012', name: 'Região sintética' }
const tour = {
  id: tourId, name: 'Passeio navegador compartilhado fixture', region_id: region.id,
  regions: region, is_shared_enabled: true, is_private_enabled: false,
  shared_price_per_person: 80, max_people: 4, booking_cutoff_time: null, min_advance_hours: 0,
  meeting_point_name: 'Embarque de teste', meeting_latitude: -2.8, meeting_longitude: -40.5,
  fixed_boarding: true,
}
const user = (role, id) => ({ id, full_name: 'Conta de teste', is_active: true, user_type: role, operator_segment: 'tours' })

test.use({ launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } })

for (const [label, profile] of [['PC', devices['Desktop Chrome']], ['celular', devices['Pixel 5']]]) {
  for (const entry of ['resumo', 'carrinho']) {
  test(`passeio compartilhado: ${entry} e fila do operador (${label}, sem cobrança)`, async ({ browser }) => {
    test.skip(process.env.PLAYWRIGHT_TRANSFER_OPERATOR !== 'true', 'Requer os dois aplicativos locais')
    test.setTimeout(55_000)
    const rig = process.env.PGLITE_FIXTURE_DIR
      ? await startSharedAgendaFixture(process.env.PGLITE_FIXTURE_DIR) : null
    const bookings = []
    const forbidden = []
    const contexts = []
    const queueCalls = []
    const submittedVia = []
    let stopping = false
    const { defaultBrowserType, ...device } = profile
    const accounts = {
      buyer: user('tourist','47000000-0000-4000-8000-000000000021'),
      local: user('operator','47000000-0000-4000-8000-000000000022'),
      other: user('operator','47000000-0000-4000-8000-000000000023'),
    }

    async function open(identity, port) {
      const context = await browser.newContext({ ...device, locale: 'pt-BR', timezoneId: 'America/Fortaleza', serviceWorkers: 'block' })
      contexts.push(context)
      await context.addInitScript(({account, identity, region, cart}) => {
        const prefix = identity === 'buyer' ? 'giro_' : 'giro_coop_'
        localStorage.setItem(prefix + 'user', JSON.stringify(account))
        localStorage.setItem(prefix + 'token', 'fixture-' + identity)
        localStorage.setItem('giro_lang', 'pt')
        localStorage.setItem('giro_region', JSON.stringify(region))
        localStorage.setItem('giro_region_manual', 'true')
        if (cart) localStorage.setItem('turiva_cart_v1', JSON.stringify([cart]))
      }, { account: accounts[identity], identity, region, cart: identity === 'buyer' && entry === 'carrinho' ? {
        id:tourId,kind:'tour',mode:'shared',name:tour.name,region_id:region.id,people:100,shared_price_per_person:80,
        dateIso:'2090-01-06',time:'09:30',origin_text:'Embarque de teste',vehicles:[],pricePerPerson:80,total:8000,
      } : null })
      await context.route('**/*', async route => {
        if (stopping) return route.abort('blockedbyclient')
        const request = route.request()
        const url = new URL(request.url())
        if (!local.has(url.hostname) || url.port !== String(port)) return route.abort('blockedbyclient')
        if (!url.pathname.startsWith('/api/')) return route.continue()
        const method = request.method()
        const json = (value, status = 200) => route.fulfill({ status, json: value })
        const isActor = request.headers().authorization === 'Bearer fixture-' + identity
        if (url.pathname === '/api/auth/me' || url.pathname === '/api/operator/profile')
          return isActor ? json({ ...accounts[identity], user: accounts[identity] }) : json({},401)
        if (url.pathname === '/api/regions') return json([region])
        if (url.pathname === '/api/tours/' + tourId) return json(tour)
        if (url.pathname === '/api/tours/' + tourId + '/calculate' && method === 'POST' && identity === 'buyer')
          return json({ totalAmount: 80 * request.postDataJSON().people_count })
        const isRequest = ['/api/payments/request','/api/payments/cart-request'].includes(url.pathname)
        if (rig && (isRequest ||
          url.pathname === '/api/operator/bookings' || /^\/api\/operator\/bookings\/[^/]+\/accept$/.test(url.pathname))) {
          if (isRequest) submittedVia.push(url.pathname)
          if (url.pathname === '/api/operator/bookings') queueCalls.push(identity)
          const response = await fetch(rig.origin+url.pathname,{
            method, body:request.postData() ?? undefined,
            headers:{authorization:request.headers().authorization??'', 'content-type':'application/json'},
          })
          const body = await response.json()
          if (isRequest && response.ok) {
            const id = body.booking_id || body.bookings?.[0]?.booking_id
            const record = (await rig.db.query('SELECT * FROM bookings WHERE id=$1',[id])).rows[0]
            bookings.push({...record,total_amount:Number(record.total_amount)})
          }
          return json(body,response.status)
        }
        if (url.pathname === '/api/bookings/cart-snapshot' && method === 'POST' && identity === 'buyer' && isActor)
          return json({ok:true})
        if (['/api/payments/request','/api/payments/cart-request'].includes(url.pathname) && method === 'POST' && identity === 'buyer' && isActor) {
          const isCart = url.pathname.endsWith('/cart-request')
          const input = isCart ? request.postDataJSON().items[0] : request.postDataJSON()
          if (isCart) expect(request.postDataJSON().items).toHaveLength(1)
          submittedVia.push(url.pathname)
          bookings.push({ ...input, id:'47000000-0000-4000-8000-000000000031', booking_code:'FIX-SHARED-201',
            service_name:tour.name, service_date:input.service_date_iso, total_amount:80 * input.people_count,
            status_commercial:'awaiting_acceptance',status_operational:'new',payment_status:'pending',
            created_at:new Date().toISOString(),user_id:accounts.buyer.id,
          })
          const record = bookings.at(-1)
          const reply = { booking_id:record.id, booking_code:record.booking_code, service_id:tourId,
            amount:record.total_amount,status_commercial:record.status_commercial }
          return json(isCart ? {order_group_id:'fixture-group',bookings:[reply]} : reply)
        }
        if (url.pathname === '/api/operator/bookings' && method === 'GET' && identity !== 'buyer' && isActor) {
          queueCalls.push(identity)
          return json({pending:identity === 'local' ? bookings : [], mine:[]})
        }
        if (url.pathname === '/api/admin/operational' && method === 'GET') return json({columns:{},cancelled:[]})
        if (method === 'GET') return json([])
        forbidden.push([identity, method, url.pathname])
        return json({error:'Mutação bloqueada na homologação'},405)
      })
      return context.newPage()
    }

    try {
      const buyer = await open('buyer', 5173)
      buyer.setDefaultTimeout(6500)
      await buyer.clock.install({ time: new Date('2090-01-05T12:00:00.000Z') })
      if (entry === 'resumo') {
      await buyer.goto('http://127.0.0.1:5173/passeios/' + tourId)
      await expect(buyer.getByRole('heading',{name:tour.name})).toBeVisible()
      await buyer.getByRole('button',{name:'Continuar',exact:true}).click()
      await expect(buyer).toHaveURL(/\/checkout\/resumo/)
      await buyer.getByRole('textbox',{name:'Passageiros'}).fill('201')
      await buyer.getByRole('button',{name:'Salvar alterações',exact:true}).click()
      await buyer.getByRole('button',{name:'Solicitar reserva',exact:true}).click()
      } else {
        await buyer.goto('http://127.0.0.1:5173/carrinho')
        await expect(buyer.getByText(tour.name,{exact:true}).first()).toBeVisible()
        await buyer.getByRole('button',{name:'Editar',exact:true}).click()
        await buyer.getByRole('textbox',{name:/pessoas/i}).fill('201')
        await buyer.getByRole('button',{name:'Salvar',exact:true}).click()
        await buyer.getByRole('button',{name:/solicitar tudo/i}).click()
      }
      await expect(buyer).toHaveURL(/\/checkout\/solicitado/)
      expect(submittedVia).toEqual([entry === 'carrinho' ? '/api/payments/cart-request' : '/api/payments/request'])
      expect(bookings).toHaveLength(1)
      expect(bookings[0]).toMatchObject({people_count:201, booking_mode:'shared', total_amount:16080,
        payment_status:'pending',status_commercial:'awaiting_acceptance'})
      expect(bookings[0].vehicles ?? []).toHaveLength(0)
      const operator = await open('local', 5174)
      operator.setDefaultTimeout(6500)
      await operator.goto('http://127.0.0.1:5174/dashboard?tab=novas')
      await expect(operator.getByText('201 pessoas',{exact:true}).first()).toBeVisible()
      const outsider = await open('other', 5174)
      await outsider.goto('http://127.0.0.1:5174/dashboard?tab=novas')
      await expect.poll(() => queueCalls.includes('other')).toBe(true)
      await expect(outsider.getByText('201 pessoas',{exact:true})).toHaveCount(0)
      if (rig) expect(bookings[0].shared_tour_agenda_only).toBe(entry === 'resumo')
      if (rig && entry === 'resumo') {
        const popup = operator.getByRole('alert').filter({has:operator.getByRole('button',{name:'Recusar',exact:true})})
        await popup.getByRole('button',{name:'Aceitar',exact:true}).click()
        await expect.poll(async()=> (await rig.db.query(
          'SELECT status_commercial FROM bookings WHERE id=$1',[bookings[0].id])).rows[0].status_commercial).toBe('awaiting_payment')
        expect((await rig.db.query('SELECT count(*)::int AS n FROM payments')).rows[0].n).toBe(0)
        expect((await rig.db.query('SELECT used_capacity FROM services_availability')).rows[0].used_capacity).toBe(3)
      }
      expect(forbidden).toEqual([])
    } finally {
      stopping = true
      if (rig) await rig.close()
      await Promise.allSettled(contexts.map(context => context.close()))
    }
  })
  }
}

