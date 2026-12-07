// Internal tool: feed an authorized DB snapshot and the verified operator
// evidence from stdin; print only result and reason, never the source record.
// No API credential, network access, or side effect.
import { makeFirstTransferReviewPacket } from '../packages/api/src/services/firstTransferReviewPacket.js';
let raw='';
try {
  for await (const chunk of process.stdin) {
    raw+=chunk.toString('utf8');
    if (raw.length>100_000) throw new Error('input too large');
  }
  const data=JSON.parse(raw);
  process.stdout.write(JSON.stringify(makeFirstTransferReviewPacket({
    agenda:data?.agenda,evidence:data?.evidence,nowMs:Date.now()
  }))+'\n');
} catch {
  process.stdout.write(JSON.stringify({state:'manual_review',reason:'invalid_review_packet',effect:'none'})+'\n');
  process.exitCode=1;
}
