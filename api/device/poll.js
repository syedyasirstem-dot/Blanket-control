import { authorize, readDevice, redis, reply } from '../../lib/store.js';

export default async function handler(req, res) {
  const access = authorize(req, 'DEVICE_TOKEN');
  if (!access.ok) return reply(res, access.status, { error: access.error });
  if (req.method !== 'GET') return reply(res, 405, { error: 'Use GET.' });
  try {
    const device = await readDevice();
    await redis('SET', 'relay:heartbeat', String(Date.now()));
    return reply(res, 200, { state: device.desired, version: Number(await redis('GET', 'relay:version') || 0), timerUntil: device.timerUntil, serverNow: Date.now() });
  } catch (error) {
    return reply(res, 503, { error: error.message || 'Could not read command.' });
  }
}
