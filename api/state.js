import { authorize, readDevice, reply } from '../lib/store.js';

export default async function handler(req, res) {
  const access = authorize(req, 'CONTROL_TOKEN');
  if (!access.ok) return reply(res, access.status, { error: access.error });
  if (req.method !== 'GET') return reply(res, 405, { error: 'Use GET.' });
  try {
    const device = await readDevice();
    return reply(res, 200, { state: device.state, online: device.online, updatedAt: device.updatedAt, lastOnlineAt: device.lastOnlineAt, onSince: device.onSince, timerUntil: device.timerUntil });
  } catch (error) {
    return reply(res, 503, { error: error.message || 'Could not read device state.' });
  }
}
