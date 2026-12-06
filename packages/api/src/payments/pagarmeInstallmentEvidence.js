const orderPattern=/^or_[A-Za-z0-9]{8,64}$/
const readCents=(value)=>{
  const text=String(value??'')
  if(!/^\d{1,10}(\.\d{1,2})?$/.test(text))return null
  const [whole,decimal='']=text.split('.')
  const amount=Number(whole)*100+Number(decimal.padEnd(2,'0'))
  return Number.isSafeInteger(amount)&&amount>0?amount:null
}
const review=reason=>({state:'review',reason})
const normalized=value=>typeof value==='string'?value.toLowerCase():''

// A record must already be linked to the exact Turiva checkout and selected
// by trusted code. The customer's receipt identifier is not a substitute for
// this record. getOrder is the read-only provider lookup; no writes/live mount.
export async function checkPagarmeInstallmentEvidence({checkout,expectedInstallments,getOrder}={}) {
  if(!checkout || checkout.gateway!=='pagarme' || checkout.method!=='credit_card'
    || !orderPattern.test(checkout.orderId||'') || typeof checkout.reference!=='string'
    || !checkout.reference.length || checkout.reference.length>52
    || checkout.currency!=='BRL' || !Number.isInteger(expectedInstallments)
    || expectedInstallments<1 || expectedInstallments>12 || typeof getOrder!=='function')
    return review('checkout_not_linked')
  const amountCents=readCents(checkout.amountReais)
  if(amountCents==null)return review('checkout_not_linked')
  let order
  try { order=await getOrder(checkout.orderId) } catch { return review('gateway_unavailable') }
  if(!order)return review('gateway_unavailable')
  if(order.id!==checkout.orderId || order.code!==checkout.reference || order.currency!=='BRL')
    return review('order_mismatch')
  if(normalized(order.status)!=='paid')return review('not_paid')
  if(!Array.isArray(order.charges)||order.charges.length!==1)return review('ambiguous_charges')
  const charge=order.charges[0]
  const transaction=charge?.last_transaction
  if(normalized(charge?.status)!=='paid' || charge?.payment_method!=='credit_card'
    || normalized(transaction?.status)!=='captured' || transaction?.success===false)
    return review('not_captured_card')
  if(charge.amount!==amountCents || (order.amount!=null&&order.amount!==amountCents)
    || (charge.paid_amount!=null&&charge.paid_amount!==amountCents)
    || (transaction.amount!=null&&transaction.amount!==amountCents))
    return review('amount_mismatch')
  const observed=transaction.installments
  if(!Number.isInteger(observed)||observed<1||observed>12)return review('installments_not_reported')
  if(observed!==expectedInstallments || checkout.requestedInstallments!==observed)
    return review('installments_mismatch')
  return {state:'verified',amountCents,installments:observed}
}
