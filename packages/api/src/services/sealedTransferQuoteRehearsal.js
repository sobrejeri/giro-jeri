// Homologation only. Inputs are trusted snapshots read by the server.
// Production must persist the close and the winning quote atomically.
const positive = (n) => Number.isSafeInteger(n) && n > 0;
const count = (n) => Number.isSafeInteger(n) && n >= 0;
const text = (value) => typeof value === 'string' && value.length > 0;
const review = (reason) => ({ state:'human_review', reason });

export function selectSealedTransferQuote({round, proposals, completedByOperator, nowMs}={}) {
  if (!text(round?.id) || !text(round?.version) || !positive(round?.closesAtMs)
    || !positive(nowMs) || !Array.isArray(proposals)) return review('round_unverified');
  if (nowMs < round.closesAtMs) return {state:'collecting'};
  if (round.status !== 'open') return review('round_not_open');
  const eligible=proposals.filter(p=>p?.roundId===round.id && p.roundVersion===round.version
    && text(p.id) && text(p.operatorId) && p.eligible===true && p.available===true
    && p.matchesTerms===true && p.currency==='BRL' && positive(p.totalCents)
    && positive(p.serverReceivedAtMs) && p.serverReceivedAtMs < round.closesAtMs);
  if (!eligible.length) return review('no_valid_offer');
  if (new Set(eligible.map(p=>p.operatorId)).size!==eligible.length
    || new Set(eligible.map(p=>p.id)).size!==eligible.length) return review('duplicate_current_offer');
  const lowest=eligible.reduce((best,p)=>Math.min(best,p.totalCents),Infinity);
  const tied=eligible.filter(p=>p.totalCents===lowest);
  let winner=tied[0];
  if (tied.length>1) {
    const done=completedByOperator;
    if (!(done instanceof Map) || tied.some(p=>!count(done.get(p.operatorId)))) return review('completed_counts_unverified');
    const fewest=tied.reduce((best,p)=>Math.min(best,done.get(p.operatorId)),Infinity);
    const final=tied.filter(p=>done.get(p.operatorId)===fewest);
    if (final.length!==1) return review('unresolved_tie');
    winner=final[0];
  }
  return {state:'selected', proposalId:winner.id, operatorId:winner.operatorId, totalCents:winner.totalCents};
}

export function getOwnQuotePreview({roundId, authenticatedOperatorId, proposal}={}) {
  if (!text(roundId) || !text(authenticatedOperatorId) || proposal?.roundId!==roundId ||
    proposal?.operatorId!==authenticatedOperatorId || !positive(proposal.totalCents)) return null;
  return {proposalId:proposal.id, totalCents:proposal.totalCents};
}
