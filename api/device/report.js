import { authorize, redis, reply } from '../../lib/store.js';

export default async function handler(req, res) {
  const access = authorize(req, 'DEVICE_TOKEN');
  if (!access.ok) return reply(res, access.status, { error: access.error });
  if (req.method !== 'POST') return reply(res, 405, { error: 'Use POST.' });
  if (typeof req.body?.state !== 'boolean') return reply(res, 400, { error: 'State must be true or false.' });
  try {
    const stamp = String(Date.now());
    const previous = await redis('GET', 'relay:actual');
    const updates = [
      redis('SET', 'relay:actual', req.body.state ? '1' : '0'),
      redis('SET', 'relay:heartbeat', stamp),
      redis('SET', 'relay:updatedAt', stamp),
    ];
    if (req.body.state && previous !== '1') updates.push(redis('SET', 'relay:onSince', stamp));
    if (!req.body.state) updates.push(redis('DEL', 'relay:onSince'));
    await Promise.all(updates);
    return reply(res, 200, { ok: true });
  } catch (error) {
    return reply(res, 503, { error: error.message || 'Could not report state.' });
  }
}
