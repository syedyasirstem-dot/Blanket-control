import { authorize, readDevice, redis, reply } from '../lib/store.js';

export default async function handler(req, res) {
  const access = authorize(req, 'CONTROL_TOKEN');
  if (!access.ok) return reply(res, access.status, { error: access.error });
  if (req.method !== 'POST') return reply(res, 405, { error: 'Use POST.' });
  const minutes = Number(req.body?.minutes);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 60) return reply(res, 400, { error: 'Timer must be between 1 and 60 minutes.' });
  try {
    const device = await readDevice();
    if (!device.online) return reply(res, 409, { error: 'Your blanket is offline, so it cannot be turned on or timed.' });
    const now = Date.now();
    const timerUntil = now + minutes * 60000;
    const currentMaxRun = Number(await redis('GET', 'relay:maxRunUntil') || 0);
    const maxRunUntil = currentMaxRun > now ? currentMaxRun : now + 3600000;
    await Promise.all([
      redis('SET', 'relay:desired', '1'),
      redis('SET', 'relay:timerUntil', String(timerUntil)),
      redis('SET', 'relay:maxRunUntil', String(maxRunUntil)),
      redis('SET', 'relay:updatedAt', String(now)),
      redis('INCR', 'relay:version'),
    ]);
    return reply(res, 200, { state: device.state, online: device.online, updatedAt: now, onSince: device.onSince, timerUntil, starting: !device.state });
  } catch (error) {
    return reply(res, 503, { error: error.message || 'Could not set timer.' });
  }
}
