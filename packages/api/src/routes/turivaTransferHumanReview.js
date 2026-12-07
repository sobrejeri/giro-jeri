import { Router } from 'express';
import rateLimit from 'express-rate-limit';

const CLOSED = 'private_review_unavailable';
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const rev = /^[a-f0-9]{64}$/;

export function createTurivaTransferHumanReviewRouter({ authenticate, env = () => process.env }) {
  const router = Router();
  router.use((_req, res, next) => {
    res.set('Cache-Control','private, no-store');
    if (env().TURIVA_TRANSFER_HUMAN_REVIEW_ENABLED !== 'true') return res.status(404).json({error:CLOSED});
    next();
  });
  router.use(rateLimit({windowMs:60_000,limit:24,standardHeaders:'draft-7',legacyHeaders:false}),authenticate);
  router.use((req,res,next) => req.user?.user_type==='admin'
    ? next() : res.status(404).json({error:CLOSED}));

  const path='/v1/transfers/:bookingId/review';
  async function run(req,res,decision=null,revision=null) {
    if (!uuid.test(req.params.bookingId) || Object.keys(req.query).length) return res.status(400).json({error:'invalid_request'});
    let data;
    try {
      const response=await req.supabase.rpc('turiva_private_transfer_human_review_v1',{
        p_booking_id:req.params.bookingId,p_decision:decision,p_revision:revision
      });
      if (response.error) throw new Error('review unavailable');
      data=response.data;
    } catch {
      return res.status(503).json({error:'review_uncertain'});
    }
    if (!data) return res.status(404).json({error:CLOSED});
    if (data.effect!=='none') return res.status(503).json({error:'review_uncertain'});
    if (decision && ['duplicate','stale'].includes(data.state)) return res.status(409).json({state:data.state,effect:'none'});
    if (decision && data.state==='recorded') return res.status(201).json({state:'recorded',effect:'none'});
    if (!decision && data.state==='ready' && rev.test(data.revision) && Number.isSafeInteger(data.peopleCount)
      && data.peopleCount>0 && /^\d{4}-\d\d-\d\d$/.test(data.serviceDate)
      && /^\d\d:\d\d:\d\d(?:\.\d+)?$/.test(data.serviceTime)
      && [null,'approve','reject'].includes(data.decision) && data.commercialStatus==='awaiting_acceptance') {
      const {serviceDate,serviceTime,peopleCount,commercialStatus}=data;
      return res.json({state:'ready',effect:'none',revision:data.revision,decision:data.decision,
        serviceDate,serviceTime,peopleCount,commercialStatus});
    }
    return res.status(503).json({error:'review_uncertain'});
  }
  router.get(path,(req,res) => req.method==='GET' ? run(req,res) : res.sendStatus(405));
  router.post(path,(req,res)=>{
    if (!req.is('application/json') || !req.body || Array.isArray(req.body)
        || Object.keys(req.body).sort().join(',')!=='decision,revision' || !['approve','reject'].includes(req.body.decision)
        || typeof req.body.revision!=='string' || !rev.test(req.body.revision)) return res.status(400).json({error:'invalid_request'});
    return run(req,res,req.body.decision,req.body.revision);
  });
  router.all(path,(_req,res)=>res.set('Allow','GET, POST').sendStatus(405));
  return router;
}
