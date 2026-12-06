// Keep unpublished tours (including private test fixtures) out of customer flows.
// A failed lookup must not allow downstream pricing, reservation, or notifications.
export async function requireActiveTour(db, tourId) {
  const { data, error } = await db.from('tours')
    .select('id')
    .eq('id', tourId)
    .eq('is_active', true)
    .maybeSingle();
  if (error && error.code !== '22P02') throw error;
  return !error && data?.id === String(tourId).toLowerCase();
}

export function activeTourOnly(db) {
  return async (req, res, next) => {
    try {
      if (!await requireActiveTour(db, req.params.id)) {
        return res.status(404).json({ error: 'Passeio não encontrado' });
      }
      return next();
    } catch (error) {
      return next(error);
    }
  };
}
