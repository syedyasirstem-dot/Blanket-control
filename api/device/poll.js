import { authorize, readDevice, redis, reply } from '../../lib/store.js';

export default async function handler(req, res) {
  const access = authorize(req, 'DEVICE_TOKEN');
  if (!access.ok) return reply(res, access.status, { error: access.error });
  if (req.method !== 'GET') return reply(res, 405, { error: 'Use GET.' });
  try {
    const device = await readDevice();
    const now = Date.now();
    const [, version] = await Promise.all([
      redis('SET', 'relay:heartbeat', String(now)),
      redis('GET', 'relay:version'),
    ]);
    return reply(res, 200, { state: device.desired, version: Number(version || 0), timerUntil: device.timerUntil, serverNow: now });
  } catch (error) {
    return reply(res, 503, { error: error.message || 'Could not read command.' });
  }
}
