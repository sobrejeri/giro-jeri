import { timingSafeEqual } from 'node:crypto';
import express from 'express';
import { replayDotOperatorFixtures, replaySchema } from '../services/dotOperatorShadow.js';

const path = '/replay';
function enabled(env) {
  return env.NODE_ENV === 'test' && env.TURIVA_DOT_SHADOW_ENABLED === 'true'
    && /^[A-Za-z0-9_-]{32,128}$/.test(env.TURIVA_DOT_SHADOW_TOKEN ?? '');
}
function matches(input, token) {
  const received = Buffer.from(input ?? '');
  const expected = Buffer.from('Bearer ' + token);
  return received.length === expected.length && timingSafeEqual(received, expected);
}

export function createDotOperatorShadowRouter(env = process.env) {
  const router = express.Router();
  router.post(path, (req, res, next) => {
    res.set('Cache-Control','no-store');
    if (!enabled(env)) return res.sendStatus(404);
    if (!matches(req.get('authorization'), env.TURIVA_DOT_SHADOW_TOKEN)) return res.sendStatus(401);
    if (!req.is('application/json')) return res.sendStatus(415);
    next();
  }, express.json({ limit:'32kb', strict:true }), (req, res) => {
    const body = replaySchema.safeParse(req.body);
    if (!body.success) return res.status(400).json({ code:'invalid_fixture_batch' });
    return res.json(replayDotOperatorFixtures(body.data.events));
  });
  router.use((err, _req, res, next) => {
    if (err.type === 'entity.too.large') return res.sendStatus(413);
    if (err.type === 'entity.parse.failed') return res.status(400).json({ code:'invalid_fixture_batch' });
    next(err);
  });
  return router;
}
