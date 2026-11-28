import { authorize, redis, reply } from '../lib/store.js';

export default async function handler(req, res) {
  const access = authorize(req, 'CONTROL_TOKEN');
  if (!access.ok) return reply(res, access.status, { error: access.error });
  if (req.method !== 'POST') return reply(res, 405, { error: 'Use POST.' });
  if (typeof req.body?.state !== 'boolean') return reply(res, 400, { error: 'State must be true or false.' });
  try {
    const stamp = String(Date.now());
    const updates = [
      redis('SET', 'relay:desired', req.body.state ? '1' : '0'),
      redis('SET', 'relay:updatedAt', stamp),
      redis('INCR', 'relay:version'),
    ];
    if (req.body.state) {
      updates.push(redis('SET', 'relay:maxRunUntil', String(Date.now() + 3600000)));
      updates.push(redis('DEL', 'relay:timerUntil'));
    } else {
      updates.push(redis('DEL', 'relay:timerUntil'), redis('DEL', 'relay:maxRunUntil'));
    }
    await Promise.all(updates);
    return reply(res, 200, { ok: true, state: req.body.state, updatedAt: Number(stamp) });
  } catch (error) {
    return reply(res, 503, { error: error.message || 'Could not save command.' });
  }
}
