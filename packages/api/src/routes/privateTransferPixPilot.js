import {Router} from 'express'
import {supabase} from '../supabase.js'
import {authenticate} from '../middleware/auth.js'
import {createPrivateTransferPixPilotAccess} from '../services/privateTransferPixPilotAccess.js'
import {issuePrivateTransferPixPilot,confirmPrivateTransferPixPilot} from '../services/privateTransferPixPilotIssuance.js'
import {encodePrivatePixQr} from '../services/parking/pilotPixQr.js'

const router=Router()
const deps={db:supabase,env:()=>process.env,issue:issuePrivateTransferPixPilot,check:confirmPrivateTransferPixPilot,encodeQr:encodePrivatePixQr}
router.get('/:id',authenticate,createPrivateTransferPixPilotAccess(deps,'preview'))
router.post('/:id/issue',authenticate,createPrivateTransferPixPilotAccess(deps,'issue'))
router.post('/:id/check',authenticate,createPrivateTransferPixPilotAccess(deps,'check'))
export default router
