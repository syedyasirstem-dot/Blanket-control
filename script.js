const $ = (selector) => document.querySelector(selector);
const button = $('#power-button');
const dialog = $('#settings-dialog');
const tokenInput = $('#api-token');
const TOKEN_KEY = 'relay-control-token';
const API_REFRESH_INTERVAL_MS = 2000;
let token = sessionStorage.getItem(TOKEN_KEY) || '';
let actualState = false;
let isDemo = !token;
let online = false;
let onSince = null;
let timerUntil = null;
let lastUpdate = null;
let lastOnlineAt = null;
let pollTimer;
let refreshInFlight = false;
let pendingState = null;
let pendingStateAt = 0;

function showToast(message) {
  const toast = $('#toast');
  toast.textContent = message;
  toast.classList.add('show');
  window.setTimeout(() => toast.classList.remove('show'), 2600);
}

function formatDuration(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60].map((n) => String(n).padStart(2, '0')).join(':');
}

function formatClock(timestamp) {
  return timestamp ? new Date(timestamp).toLocaleTimeString([], {hour:'numeric',minute:'2-digit',hour12:true}) : '—';
}

function updateRuntime() {
  if (isDemo && actualState && timerUntil && Date.now() >= timerUntil) {
    actualState = false;
    onSince = null;
    timerUntil = null;
    render();
    showToast('Auto-off timer finished. Your blanket is off.');
    return;
  }
  const elapsed = actualState && onSince ? Math.floor((Date.now() - onSince) / 1000) : 0;
  $('#runtime').textContent = formatDuration(elapsed);
  $('#auto-off').textContent = timerUntil && actualState
    ? `In ${formatDuration(Math.max(0, Math.ceil((timerUntil - Date.now()) / 1000)))}`
    : `After ${formatDuration(Math.max(0, 3600 - elapsed))}`;
}

function render(data = {}) {
  if (typeof data.online === 'boolean') online = data.online;
  document.documentElement.classList.toggle('device-offline', !isDemo && !online);
  let keepOptimisticState = false;
  if (!isDemo && !online) {
    actualState = false;
    onSince = null;
    timerUntil = null;
    pendingState = null;
  } else {
    if (typeof data.state === 'boolean') {
      keepOptimisticState = pendingState !== null && Date.now() - pendingStateAt < 12000 && data.state !== pendingState;
      if (keepOptimisticState) actualState = pendingState;
      else {
        actualState = data.state;
        pendingState = null;
      }
    }
    if ('onSince' in data && !keepOptimisticState) onSince = data.onSince;
    if ('timerUntil' in data && !keepOptimisticState) timerUntil = data.timerUntil;
  }
  if ('updatedAt' in data) lastUpdate = data.updatedAt;
  if ('lastOnlineAt' in data) lastOnlineAt = data.lastOnlineAt;
  $('#power-visual').classList.toggle('is-on', actualState);
  $('#run-panel').hidden = !actualState;
  $('#state-label').innerHTML = !online && !isDemo
    ? 'Device offline · showing <strong>off</strong>'
    : `Blanket is <strong>${actualState ? 'on' : 'off'}</strong>`;
  $('#blanket-logo').classList.toggle('is-on', actualState);
  $('#blanket-device-icon').classList.toggle('is-on', actualState);
  $('#power-button-text').textContent = actualState ? 'Turn off' : 'Turn on';
  $('#power-button').classList.toggle('is-on', actualState);
  $('#power-button').setAttribute('aria-pressed', String(actualState));
  $('#power-button').setAttribute('aria-label', actualState ? 'Turn blanket off' : 'Turn blanket on');
  const controlsAvailable = isDemo || online;
  $('#power-button').hidden = !controlsAvailable;
  $('.timer-panel').hidden = !controlsAvailable;
  $('#status-text').textContent = online ? 'Online' : (isDemo ? 'Preview' : 'Offline');
  $('.status-pill .pill-dot').classList.toggle('connected', online);
  $('#connection-dot').classList.toggle('connected', online);
  $('#connection-label').textContent = online ? 'Blanket online' : (isDemo ? 'Preview mode' : 'Blanket offline');
  $('#state-detail').textContent = online
    ? 'Your blanket is ready when you are.'
    : (isDemo ? 'Connect your blanket controller to use the real switch.' : (lastOnlineAt ? `Last online at ${formatClock(lastOnlineAt)}.` : 'The blanket has not connected yet.'));
  $('#demo-note').hidden = !isDemo;
  $('#network-label').textContent = online ? 'Online' : (isDemo ? 'Preview' : 'Offline');
  $('#last-update').textContent = formatClock(lastUpdate);
  $('#timer-button').textContent = timerUntil ? 'Update timer' : 'Set timer';
  updateRuntime();
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(options.headers || {}) },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}

async function refresh() {
  if (isDemo || refreshInFlight) return;
  refreshInFlight = true;
  try { render(await api('/api/state')); }
  catch (error) { online = false; render(); $('#state-detail').textContent = error.message || 'Could not reach blanket controls.'; }
  finally { refreshInFlight = false; }
}

function startPolling() {
  if (isDemo) return;
  clearInterval(pollTimer);
  refresh();
  pollTimer = setInterval(refresh, API_REFRESH_INTERVAL_MS);
}

function stopPolling() {
  clearInterval(pollTimer);
  pollTimer = undefined;
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopPolling();
  else startPolling();
});
window.addEventListener('online', () => { if (!isDemo) refresh(); });

button.addEventListener('click', async () => {
  if (isDemo) { actualState = !actualState; onSince = actualState ? Date.now() : null; if (!actualState) timerUntil = null; render(); showToast('Preview only — this does not switch your blanket.'); return; }
  if (!online) return;
  const previousState = actualState;
  const previousOnSince = onSince;
  const previousTimerUntil = timerUntil;
  const requestedState = !actualState;
  pendingState = requestedState;
  pendingStateAt = Date.now();
  actualState = requestedState;
  onSince = requestedState ? Date.now() : null;
  timerUntil = null;
  render();
  button.disabled = true;
  try {
    const data = await api('/api/control', { method: 'POST', body: JSON.stringify({ state: requestedState }) });
    showToast(`Turn ${data.state ? 'on' : 'off'} command sent.`);
    await refresh();
  } catch (error) {
    if (pendingState === requestedState) {
      pendingState = null;
      actualState = previousState;
      onSince = previousOnSince;
      timerUntil = previousTimerUntil;
      render();
    }
    showToast(error.message || 'Could not send command.');
  }
  finally { button.disabled = false; }
});

$('#timer-button').addEventListener('click', async () => {
  const minutes = Number($('#timer-duration').value);
  if (isDemo) {
    actualState = true;
    onSince = onSince || Date.now();
    timerUntil = Date.now() + minutes * 60000;
    render();
    showToast(`Preview: blanket on, auto-off in ${minutes} minutes.`);
    return;
  }
  if (!online) { showToast('Your blanket is offline, so it cannot receive a timer.'); return; }
  $('#timer-button').disabled = true;
  try {
    const data = await api('/api/timer', { method: 'POST', body: JSON.stringify({ minutes }) });
    render(data);
    showToast(data.starting ? `Turning blanket on. Auto-off set for ${minutes} minutes.` : `Auto-off set for ${minutes} minutes.`);
  } catch (error) { showToast(error.message || 'Could not set timer.'); }
  finally { $('#timer-button').disabled = false; }
});

$('#settings-button').addEventListener('click', () => { tokenInput.value = token; dialog.showModal(); });
$('#save-token').addEventListener('click', async (event) => {
  event.preventDefault();
  token = tokenInput.value.trim();
  if (!token) {
    sessionStorage.removeItem(TOKEN_KEY); isDemo = true; clearInterval(pollTimer);
    actualState = false; onSince = null; timerUntil = null; online = false; render(); dialog.close(); return;
  }
  try {
    const response = await fetch('/api/state', { headers: { Authorization: `Bearer ${token}` } });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'That token did not work.');
    sessionStorage.setItem(TOKEN_KEY, token); isDemo = false; render(data); dialog.close();
    startPolling(); showToast('Blanket connected.');
  } catch (error) { showToast(error.message || 'Could not connect. Check the token and setup.'); }
});

render();
setInterval(updateRuntime, 1000);
if (token) { isDemo = false; startPolling(); }
