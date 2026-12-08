// Offline walkthrough with fictional records. Never accepts real numbers or PINs.
import { listDriverPendingCompletion } from '../packages/api/src/services/driverPendingCompletionPreview.js';
const now = 1800000000000;
const phone = '+5585999999999';
const base = { driverId:'driver-demo', operatorId:'operator-demo', bindingVersion:'fixture-v1' };
const bookings = ['DEMO-01','DEMO-02'].map((publicRef,index) => ({...base, publicRef, current:true,
  serviceType:'private_transfer', status:'in_progress', paymentConfirmed:true, pinRequired:true,
  pinConsumed:false, pickupMs:now-index*3600000 }));
export function makeFictionalDriverWalkthrough() {
  const list = () => listDriverPendingCompletion({
    verifiedSession:{...base,kind:'verified_driver_whatsapp',phone,verifiedAtMs:now-1000,expiresAtMs:now+60000},
    currentBindings:[{...base,phone,active:true,version:'fixture-v1'}], assignments:bookings.map(x=>({...x})), nowMs:now,
  }).rides;
  // Local fixture copy; the real completion must be a transactional server action.
  const done = new Set();
  return {
    list: () => list().filter(r=>!done.has(r.reference)),
    finish(reference,pin) {
      if (!list().some(r=>r.reference===reference) || done.has(reference)) return 'unavailable';
      if (pin !== (reference==='DEMO-01' ? '0123' : '0456')) return 'wrong_pin';
      done.add(reference);
      return 'completed_in_demo';
    },
  };
}
