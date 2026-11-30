export async function redis(command, ...args) {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new Error('Storage is not configured. Add the Upstash Redis URL and token in Vercel.');
  const response = await fetch(`${url}/${command}/${args.map((part) => encodeURIComponent(part)).join('/')}`, {
    headers: { Authorization: `Bearer ${token}` }, cache: 'no-store',
  });
  const body = await response.json();
  if (!response.ok || body.error) throw new Error('Storage request failed.');
  return body.result;
}

export function bearer(req) {
  const value = req.headers.authorization || '';
  return value.startsWith('Bearer ') ? value.slice(7) : '';
}

export function authorize(req, secretName) {
  const expected = process.env[secretName];
  if (!expected) return { ok: false, status: 503, error: `${secretName} is not configured.` };
  if (!bearer(req) || bearer(req) !== expected) return { ok: false, status: 401, error: 'Invalid access token.' };
  return { ok: true };
}

export function reply(res, status, body) {
  res.setHeader('Cache-Control', 'no-store');
  res.status(status).json(body);
}

export async function readDevice() {
  const [desiredValue, actual, heartbeat, updatedAt, onSinceValue, timerValue, maxRunValue] = await redis(
    'MGET', 'relay:desired', 'relay:actual', 'relay:heartbeat', 'relay:updatedAt',
    'relay:onSince', 'relay:timerUntil', 'relay:maxRunUntil',
  );
  let desired = desiredValue === '1';
  const timerUntil = timerValue ? Number(timerValue) : null;
  const maxRunUntil = maxRunValue ? Number(maxRunValue) : null;
  const now = Date.now();
  const expired = desired && ((timerUntil && now >= timerUntil) || (maxRunUntil && now >= maxRunUntil));
  if (expired) {
    desired = false;
    await Promise.all([
      redis('SET', 'relay:desired', '0'), redis('INCR', 'relay:version'), redis('SET', 'relay:updatedAt', String(now)),
      redis('DEL', 'relay:timerUntil'), redis('DEL', 'relay:maxRunUntil'),
    ]);
  }
  const alive = heartbeat && now - Number(heartbeat) < 15000;
  return {
    desired, state: actual === '1', online: Boolean(alive), updatedAt: expired ? now : (updatedAt ? Number(updatedAt) : null),
    lastOnlineAt: heartbeat ? Number(heartbeat) : null,
    onSince: actual === '1' && onSinceValue ? Number(onSinceValue) : null,
    timerUntil: desired && timerUntil && now < timerUntil ? timerUntil : null,
    maxRunUntil: maxRunUntil ? Number(maxRunUntil) : null,
  };
}
