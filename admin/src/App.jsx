import { useCallback, useEffect, useRef, useState } from 'react';

const API = import.meta.env.VITE_API_URL || '';
const BASE = import.meta.env.BASE_URL || '/';
const rs = (n) => 'Rs ' + Number(n || 0).toLocaleString('en-LK');
const fmt = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const fmtFull = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const addDays = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
const LABEL = { pending: 'Pending approval', payment_submitted: 'Payment to check', confirmed: 'Confirmed', checked_in: 'Checked in', checked_out: 'Checked out', rejected: 'Rejected', cancelled: 'Cancelled', cancel_requested: 'Cancel requested' };
function beep() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 880;
    gain.gain.value = 0.06;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    setTimeout(() => { osc.stop(); ctx.close(); }, 220);
  } catch { /* sound is optional */ }
}

// Credential-free fallback: open WhatsApp with the full alert ready to forward.
function waSummary(b) {
  const stay = b.bungalow
    ? `Bungalow ${b.bungalow.code}, rooms ${b.roomNos.join(', ')}`
    : b.items.map((i) => `Room ${i.roomNo}`).join(', ');
  const advance = b.advanceRequired ? `\nAdvance required ${rs(b.advance)}` : '';
  return `New booking request ${b.ref}\n${b.name}, ${b.phone}\n${stay}\n${b.checkIn} ${b.checkInTime} to ${b.checkOut} ${b.checkOutTime}\n${b.nights} night(s), ${b.people} people\nTotal ${rs(b.total)}${advance}`;
}

// Every alert goes to the hotel WhatsApp number 076 666 7484 (+94 76 666 7484).
const ALERT_WA_NUMBER = '94766667484';
const ALERT_WA_LABEL = '076 666 7484';
const alertWaLink = (b) => `https://wa.me/${ALERT_WA_NUMBER}?text=${encodeURIComponent(waSummary(b))}`;

const vapidKeyBytes = (key) => {
  const padding = '='.repeat((4 - (key.length % 4)) % 4);
  const base64 = (key + padding).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(window.atob(base64), (char) => char.charCodeAt(0));
};

const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

// pushManager.subscribe() throws "Subscription failed - no active Service Worker"
// when it runs before the worker has finished activating, so always wait for
// the worker state to become "activated" first.
function waitForActivation(registration, timeoutMs = 20000) {
  if (registration.active) return Promise.resolve(registration);
  const worker = registration.installing || registration.waiting;
  if (!worker) return Promise.resolve(registration);
  return new Promise((resolve, reject) => {
    const finish = (fn, value) => { clearTimeout(timer); worker.removeEventListener('statechange', onState); fn(value); };
    const timer = setTimeout(() => finish(reject, new Error('The alert worker is still starting. Close other staff app tabs, then tap retry.')), timeoutMs);
    function onState() {
      if (worker.state === 'activated') finish(resolve, registration);
      else if (worker.state === 'redundant') finish(reject, new Error('The alert worker could not start on this phone. Reload the staff app and tap retry.'));
    }
    worker.addEventListener('statechange', onState);
    onState();
  });
}

async function ensureAlertWorker() {
  if (!window.isSecureContext || !('serviceWorker' in navigator)) {
    throw new Error('This browser cannot run the alert worker. Open the staff app over HTTPS in Chrome, Edge or Safari.');
  }
  let registration = await navigator.serviceWorker.getRegistration(BASE);
  if (!registration) registration = await navigator.serviceWorker.register(BASE + 'service-worker.js', { scope: BASE });
  registration = await waitForActivation(registration);
  if (!registration.active) registration = await navigator.serviceWorker.ready;
  if (!registration.active) throw new Error('The alert worker is not active yet. Close other staff app tabs, then tap retry.');
  return registration;
}

function useApi(token, onAuthFail) {
  return useCallback(async (path, method = 'GET', body) => {
    const r = await fetch(API + path, { method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: body ? JSON.stringify(body) : undefined });
    const d = await r.json().catch(() => ({}));
    if (r.status === 401) onAuthFail();
    if (!r.ok) throw new Error(d.error || 'Request failed');
    return d;
  }, [token, onAuthFail]);
}

export default function App() {
  const [token, setToken] = useState(() => sessionStorage.getItem('hb_token') || '');
  const [installPrompt, setInstallPrompt] = useState(null);
  const [installed, setInstalled] = useState(() => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true);
  const logout = useCallback(() => { sessionStorage.removeItem('hb_token'); setToken(''); }, []);
  useEffect(() => {
    const beforeInstall = (event) => { event.preventDefault(); setInstallPrompt(event); };
    const onInstalled = () => { setInstalled(true); setInstallPrompt(null); };
    window.addEventListener('beforeinstallprompt', beforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', beforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);
  async function installApp() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  }
  return token
    ? <Dashboard token={token} logout={logout} canInstall={!!installPrompt && !installed} installApp={installApp} />
    : <Login onLogin={(t) => { sessionStorage.setItem('hb_token', t); setToken(t); }} canInstall={!!installPrompt && !installed} installApp={installApp} />;
}

function Login({ onLogin, canInstall, installApp }) {
  const [f, setF] = useState({ username: '', password: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [showPass, setShowPass] = useState(false);
  async function go(e) {
    e.preventDefault(); setErr(''); setBusy(true);
    // Trim both fields: pasted credentials often carry a trailing space.
    const body = { username: f.username.trim(), password: f.password.trim() };
    try {
      const r = await fetch(API + '/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Could not sign in');
      onLogin(d.token);
    } catch (e2) {
      setErr(e2.message || 'Could not reach the server. Check your connection and try again.');
    } finally { setBusy(false); }
  }
  return (
    <div className="login">
      <form onSubmit={go}>
        <img className="login-logo" src={BASE + 'logo.png'} alt="Haribol Square" />
        <p className="login-subtitle">Staff sign in</p>
        <input required placeholder="Username" autoComplete="username" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} />
        <div style={{ position: 'relative' }}>
          <input
            required
            type={showPass ? 'text' : 'password'}
            placeholder="Password"
            autoComplete="current-password"
            value={f.password}
            onChange={(e) => setF({ ...f, password: e.target.value })}
            style={{ paddingRight: 64 }}
          />
          <button
            type="button"
            onClick={() => setShowPass((v) => !v)}
            aria-label={showPass ? 'Hide password' : 'Show password'}
            style={{ position: 'absolute', right: 6, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 0, padding: '4px 6px', fontSize: 12, fontWeight: 600, letterSpacing: '.02em', color: '#7a6a55', cursor: 'pointer' }}
          >{showPass ? 'HIDE' : 'SHOW'}</button>
        </div>
        {err && <p className="err" role="alert">{err}</p>}
        <button className="b red" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        {canInstall && <button type="button" className="b install-btn" onClick={installApp}>Install staff app</button>}
        <p className="install-hint">Install on Android: open this link in Chrome and choose Install app. On iPhone: tap Share, then Add to Home Screen.</p>
      </form>
    </div>
  );
}

function Dashboard({ token, logout, canInstall, installApp }) {
  const api = useApi(token, logout);
  const [tab, setTab] = useState('approve');
  const [sum, setSum] = useState(null);
  const [list, setList] = useState([]);
  const [rooms, setRooms] = useState([]);
  const [advanceDates, setAdvanceDates] = useState([]);
  const [occupy, setOccupy] = useState(null);
  const [occupyForm, setOccupyForm] = useState({ nights: '1', name: '', phone: '' });
  const [msg, setMsg] = useState('');
  const [lastUpdated, setLastUpdated] = useState(null);
  const [notificationConfig, setNotificationConfig] = useState(null);
  const [pushStatus, setPushStatus] = useState('checking');
  const [pushBusy, setPushBusy] = useState(false);
  const [pushMessage, setPushMessage] = useState('');
  const [newBooking, setNewBooking] = useState(null);
  const [testBusy, setTestBusy] = useState(false);
  const [testMessage, setTestMessage] = useState('');
  const [liveAlert, setLiveAlert] = useState('');
  const prevToApprove = useRef(null);
  const seenRefs = useRef(null);

  const load = useCallback(async () => {
    try {
      const [s, r] = await Promise.all([api('/api/admin/summary'), api('/api/admin/rooms')]);
      const bookings = !['rooms', 'busyDates'].includes(tab) ? await api('/api/admin/bookings?filter=' + tab) : null;
      const dates = tab === 'busyDates' ? await api('/api/admin/advance-dates') : null;
      if (prevToApprove.current !== null && s.toApprove > prevToApprove.current) {
        const added = s.toApprove - prevToApprove.current;
        setLiveAlert(added === 1 ? 'A new booking request just arrived — open “To approve”.' : `${added} new booking requests just arrived — open “To approve”.`);
        beep();
      }
      prevToApprove.current = s.toApprove;
      setSum(s); setRooms(r);
      if (bookings) {
        if (tab === 'approve' && bookings[0]) {
          if (!seenRefs.current) setNewBooking(bookings[0]);
          else {
            const fresh = bookings.find((b) => !seenRefs.current.has(b.ref));
            if (fresh) setNewBooking(fresh);
          }
        }
        seenRefs.current = new Set(bookings.map((b) => b.ref));
        setList(bookings);
      }
      if (dates) setAdvanceDates(dates);
      setMsg('');
      setLastUpdated(new Date());
    } catch (e) { setMsg(e.message); }
  }, [api, tab]);
  useEffect(() => { load(); const t = setInterval(load, 10000); return () => clearInterval(t); }, [load]);

  useEffect(() => {
    let active = true;
    async function checkNotifications() {
      try {
        const config = await api('/api/admin/notifications/config');
        if (!active) return;
        setNotificationConfig(config);
        if (!window.isSecureContext || !('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
          setPushStatus('unsupported');
          return;
        }
        if (Notification.permission === 'denied') { setPushStatus('denied'); return; }
        // Register early so the worker is already active when staff tap the button.
        let registration = null;
        try { registration = await ensureAlertWorker(); } catch { registration = await navigator.serviceWorker.getRegistration(BASE); }
        const subscription = registration && registration.active ? await registration.pushManager.getSubscription() : null;
        if (active) setPushStatus(subscription ? 'enabled' : config.pushConfigured ? 'off' : 'not-configured');
      } catch (e) {
        if (active) {
          setPushStatus('error');
          setPushMessage(e.message);
        }
      }
    }
    checkNotifications();
    return () => { active = false; };
  }, [api]);

  async function enablePhoneAlerts() {
    setPushBusy(true);
    setPushMessage('');
    try {
      const config = notificationConfig || await api('/api/admin/notifications/config');
      if (!config.pushConfigured || !config.pushPublicKey) throw new Error('Phone alerts are not available on this server yet. Reload after the next deployment.');
      if (isIos() && !isStandalone()) throw new Error('On iPhone, first add the staff app to your Home Screen (Share → Add to Home Screen), then open it from there and enable phone alerts.');
      const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
      if (permission !== 'granted') {
        setPushStatus(permission === 'denied' ? 'denied' : 'off');
        throw new Error(permission === 'denied' ? 'Notifications are blocked. Allow them in this phone’s browser settings.' : 'Allow notifications to receive new booking alerts.');
      }
      const registration = await ensureAlertWorker();
      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: vapidKeyBytes(config.pushPublicKey),
        });
      }
      await api('/api/admin/notifications/subscribe', 'POST', subscription.toJSON());
      setPushStatus('enabled');
      setPushMessage('Booking alerts are enabled on this phone.');
    } catch (e) {
      if (Notification.permission === 'denied') setPushStatus('denied');
      else if (pushStatus !== 'not-configured') setPushStatus('error');
      setPushMessage(e.message);
    } finally { setPushBusy(false); }
  }

  async function disablePhoneAlerts() {
    setPushBusy(true);
    setPushMessage('');
    try {
      const registration = await navigator.serviceWorker.getRegistration(BASE);
      const subscription = registration && registration.active ? await registration.pushManager.getSubscription() : null;
      if (subscription) {
        await api('/api/admin/notifications/subscribe', 'DELETE', { endpoint: subscription.endpoint });
        await subscription.unsubscribe();
      }
      setPushStatus('off');
      setPushMessage('Booking alerts are off on this phone.');
    } catch (e) {
      setPushMessage(e.message);
    } finally { setPushBusy(false); }
  }

  async function sendTestAlert() {
    setTestBusy(true);
    setTestMessage('');
    try {
      const result = await api('/api/admin/notifications/test', 'POST', {});
      const parts = [];
      if (result.push) parts.push(`Phone: ${result.push.ok ? 'test sent' : result.push.message}`);
      // Only mention WhatsApp when it is actually connected; otherwise it is an
      // optional extra and must not read like a failed setup step.
      if (result.whatsapp && notificationConfig?.whatsappConfigured) parts.push(`WhatsApp: ${result.whatsapp.ok ? 'test sent' : result.whatsapp.message}`);
      setTestMessage(parts.join(' · '));
    } catch (e) { setTestMessage(e.message); } finally { setTestBusy(false); }
  }

  async function act(b, action, extra = {}) {
    // An advance that was already paid is never refunded, so say so before cancelling.
    const paid = Number(b.paidAmount || b.payment?.amount || 0);
    const kept = paid > 0 ? ` The advance of ${rs(paid)} is not refundable.` : '';
    if (action === 'reject' && !confirm(`Reject booking ${b.ref}?`)) return;
    if (action === 'cancel' && !confirm(`Cancel booking ${b.ref}?${kept}`)) return;
    if (action === 'approve_cancel' && !confirm(`Approve the cancellation of ${b.ref}?${kept || ' No advance was paid.'}`)) return;
    if (action === 'decline_cancel' && !confirm(`Keep booking ${b.ref}? The guest stays booked and is not cancelled.`)) return;
    try { await api('/api/admin/bookings/' + b._id, 'PATCH', { action, ...extra }); setMsg(''); load(); } catch (e) { setMsg(e.message); }
  }
  async function hk(roomNo, housekeeping) { try { await api('/api/admin/rooms/' + roomNo, 'PATCH', { housekeeping }); load(); } catch (e) { setMsg(e.message); } }

  // A guest who turns up and takes the room without booking: hold it for those nights.
  async function occupyRoom(roomNo) {
    try {
      await api('/api/admin/walkins', 'POST', {
        roomNos: [roomNo],
        checkIn: sum?.today,
        nights: Number(occupyForm.nights) || 1,
        guestName: occupyForm.name,
        phone: occupyForm.phone,
      });
      setOccupy(null);
      setOccupyForm({ nights: '1', name: '', phone: '' });
      setMsg('');
      load();
    } catch (e) { setMsg(e.message); }
  }
  async function releaseRoom(walkIn) {
    if (!confirm(`Mark room ${walkIn.roomNos.join(', ')} free? The walk-in guest has left.`)) return;
    try { await api('/api/admin/walkins/' + walkIn._id, 'PATCH', { action: 'end' }); setMsg(''); load(); } catch (e) { setMsg(e.message); }
  }

  const TABS = [['approve', 'To approve', sum?.toApprove], ['cancel', 'Cancel requests', sum?.cancelRequests], ['arrivals', 'Arrivals', sum?.arrivals], ['inhouse', 'In house', sum?.inHouse], ['upcoming', 'Confirmed'], ['past', 'History'], ['rooms', 'Rooms', sum?.dirty], ['busyDates', 'Advance dates']];
  const pushLabels = {
    checking: 'Checking alerts…',
    off: 'Enable phone alerts',
    enabled: 'Turn off phone alerts',
    'not-configured': 'Phone alerts need setup',
    denied: 'Notifications blocked',
    unsupported: 'Phone alerts unavailable',
    error: 'Retry phone alerts',
  };
  const pushUnavailable = ['checking', 'denied', 'unsupported'].includes(pushStatus);
  const notificationHelp = pushStatus === 'not-configured'
    ? 'Phone alerts are not available on this server yet. They switch on after the next deployment.'
    : pushStatus === 'denied'
      ? 'Allow notifications for this site in the phone’s browser settings, then tap retry.'
      : pushStatus === 'unsupported'
        ? 'Open the staff app in Chrome, Edge or Safari over HTTPS to get phone alerts.'
      : pushStatus === 'error'
        ? 'Phone alerts could not start on this phone. Tap retry; if it fails again, close other staff tabs and reload.'
      : isIos() && !isStandalone()
        ? 'On iPhone: add this page to your Home Screen first (Share → Add to Home Screen), then open it from there and enable phone alerts.'
        : '';
  return (
    <div className="app">
      <header>
        <img className="staff-logo" src={BASE + 'logo.png'} alt="Haribol Square" />
        <span className="live-state" aria-live="polite">{lastUpdated ? `Live · updated ${lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Connecting…'}</span>
        {canInstall && <button className="b install-btn" onClick={installApp}>Install app</button>}
        <button className="b line" onClick={logout}>Sign out</button>
      </header>
      <section className="notification-tools" aria-label="Booking notifications">
        <div>
          <b>New booking alerts</b>
          <span>This phone: {pushStatus === 'enabled' ? 'on' : pushStatus === 'off' ? 'off' : pushStatus.replace('-', ' ')}</span>
          {notificationHelp && <small>{notificationHelp}</small>}
        </div>
        <div className="notif-actions">
          <button className={'b ' + (pushStatus === 'enabled' ? 'green' : 'line')} onClick={pushStatus === 'enabled' ? disablePhoneAlerts : enablePhoneAlerts} disabled={pushBusy || pushUnavailable}>
            {pushBusy ? 'Saving…' : pushLabels[pushStatus] || 'Enable phone alerts'}
          </button>
          <button className="b line" onClick={sendTestAlert} disabled={testBusy || pushStatus === 'checking'}>
            {testBusy ? 'Sending…' : 'Send test alert'}
          </button>
        </div>
      </section>
      {pushMessage && <p className={pushStatus === 'enabled' || pushStatus === 'off' ? 'notification-message' : 'err'} role="status">{pushMessage}</p>}
      {testMessage && <p className="notification-message" role="status">{testMessage}</p>}
      {liveAlert && (
        <p className="notification-message live-alert" role="status">
          {liveAlert}
          <button type="button" className="b line" onClick={() => setLiveAlert('')}>Dismiss</button>
        </p>
      )}
      {newBooking && (
        <div className="new-booking-alert" role="alert">
          <div>
            <b>New booking request {newBooking.ref}</b>
            <span>{newBooking.name} · {newBooking.phone} · {newBooking.checkIn} · {rs(newBooking.total)}</span>
          </div>
          <a className="b green" href={alertWaLink(newBooking)} target="_blank" rel="noreferrer">WhatsApp alert to {ALERT_WA_LABEL}</a>
          <button type="button" className="b line" onClick={() => setNewBooking(null)}>Dismiss</button>
        </div>
      )}
      <div className="stats">
        <div><b>{sum?.toApprove ?? '-'}</b>to approve</div><div><b>{sum?.arrivals ?? '-'}</b>arriving today</div>
        <div><b>{sum?.departures ?? '-'}</b>due to leave</div><div><b>{sum?.inHouse ?? '-'}</b>in house</div><div><b>{sum?.dirty ?? '-'}</b>to clean</div>
      </div>
      <nav>{TABS.map(([k, l, n]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}{n ? <i>{n}</i> : null}</button>)}</nav>
      {msg && <p className="err" role="alert">{msg}</p>}

      {tab === 'rooms' ? (
        <>
          <p className="walkin-intro">
            Guest taking a room at the desk without a booking? Mark the room occupied here — the guest site
            stops offering it for those nights straight away.
          </p>
          <div className="rgrid">
            {rooms.map((r) => {
              const walkIn = r.walkIn;
              const busyWith = r.occupant || walkIn;
              return (
                <div key={r.roomNo} className={'rc ' + r.housekeeping + (busyWith ? ' taken' : '')}>
                  <h3>{r.roomNo}<small>{r.bungalow}</small></h3>
                  <p>{r.occupant
                    ? `Guest: ${r.occupant.name} (out ${fmt(r.occupant.checkOut)})`
                    : walkIn
                      ? `Walk-in: ${walkIn.guestName || 'direct guest'} (out ${fmt(walkIn.checkOut)})`
                      : 'Empty'}</p>
                  <p className="st">{r.housekeeping === 'ready' ? 'Clean and ready' : r.housekeeping === 'dirty' ? 'Needs cleaning' : 'Maintenance'}</p>
                  {occupy === r.roomNo && (
                    <div className="occ">
                      <label>Nights
                        <select value={occupyForm.nights} onChange={(e) => setOccupyForm({ ...occupyForm, nights: e.target.value })}>
                          {[1, 2, 3, 4, 5, 6, 7, 10, 14].map((n) => <option key={n} value={n}>{n}</option>)}
                        </select>
                      </label>
                      <label>Guest name<input value={occupyForm.name} onChange={(e) => setOccupyForm({ ...occupyForm, name: e.target.value })} placeholder="Optional" /></label>
                      <label>Phone<input value={occupyForm.phone} onChange={(e) => setOccupyForm({ ...occupyForm, phone: e.target.value })} placeholder="Optional" /></label>
                      <div className="acts">
                        <button className="b green" onClick={() => occupyRoom(r.roomNo)}>Mark occupied</button>
                        <button className="b line" onClick={() => setOccupy(null)}>Cancel</button>
                      </div>
                    </div>
                  )}
                  <div className="acts">
                    {r.housekeeping !== 'ready' && <button className="b green" onClick={() => hk(r.roomNo, 'ready')}>Mark cleaned, ready</button>}
                    {walkIn && !r.occupant && <button className="b green" onClick={() => releaseRoom(walkIn)}>Guest left, room free</button>}
                    {!busyWith && r.housekeeping !== 'maintenance' && occupy !== r.roomNo && (
                      <button className="b line" onClick={() => { setOccupy(r.roomNo); setOccupyForm({ nights: '1', name: '', phone: '' }); }}>Walk-in guest</button>
                    )}
                    {r.housekeeping === 'ready' && !busyWith && <button className="b line" onClick={() => hk(r.roomNo, 'dirty')}>Needs cleaning</button>}
                    {r.housekeeping !== 'maintenance' && !busyWith && <button className="b line" onClick={() => hk(r.roomNo, 'maintenance')}>Maintenance</button>}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      ) : tab === 'busyDates' ? (
        <AdvanceDates dates={advanceDates} api={api} refresh={load} onError={setMsg} today={sum?.today} />
      ) : (
        <div className="list">
          {!list.length && <p className="empty">Nothing here right now.</p>}
          {list.map((b) => <Card key={b._id} b={b} act={act} />)}
        </div>
      )}
    </div>
  );
}

function AdvanceDates({ dates, api, refresh, onError, today }) {
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [busy, setBusy] = useState(false);
  const maxDate = today ? addDays(today, 92) : undefined;

  async function addPeriod(e) {
    e.preventDefault(); setBusy(true); onError('');
    try {
      await api('/api/admin/advance-dates', 'POST', { start, end });
      setStart(''); setEnd('');
      await refresh();
    } catch (e2) { onError(e2.message); }
    finally { setBusy(false); }
  }
  async function removePeriod(period) {
    if (!confirm(`Remove the advance requirement for ${fmtFull(period.start)}${period.start === period.end ? '' : ` to ${fmtFull(period.end)}`}?`)) return;
    setBusy(true); onError('');
    try { await api('/api/admin/advance-dates/' + period._id, 'DELETE'); await refresh(); }
    catch (e) { onError(e.message); }
    finally { setBusy(false); }
  }

  return (
    <section className="advance-dates">
      <h2>Busy dates requiring an advance</h2>
      <p>Guests must submit the required advance before staff can confirm requests that include any night in these periods. Requests for other dates can be approved without an upfront payment.</p>
      <form className="advance-form" onSubmit={addPeriod}>
        <label>First night<input type="date" required min={today} max={maxDate} value={start} onChange={(e) => { setStart(e.target.value); if (end && end < e.target.value) setEnd(''); }} /></label>
        <label>Last night<input type="date" required min={start || today} max={maxDate} value={end} onChange={(e) => setEnd(e.target.value)} disabled={!start} /></label>
        <button className="b red" disabled={busy || !start || !end}>{busy ? 'Saving…' : 'Require advance on these dates'}</button>
      </form>
      <div className="advance-list">
        {!dates.length && <p className="empty">No busy dates set. New requests can be submitted without an advance.</p>}
        {dates.map((period) => (
          <article key={period._id} className="advance-period">
            <div><b>{fmtFull(period.start)}{period.start === period.end ? '' : ` – ${fmtFull(period.end)}`}</b><span>Advance required before confirmation</span></div>
            <button className="b line" disabled={busy} onClick={() => removePeriod(period)}>Remove</button>
          </article>
        ))}
      </div>
    </section>
  );
}

function Card({ b, act }) {
  const [paid, setPaid] = useState(b.payment?.amount || b.paidAmount || 0);
  const [note, setNote] = useState(b.staffNote || '');
  useEffect(() => { setPaid(b.payment?.amount || b.paidAmount || 0); }, [b.payment?.amount, b.paidAmount]);
  const paymentMeetsAdvance = !!b.payment?.reference && Number(b.payment.amount) >= Number(b.advance);
  const pending = ['pending', 'payment_submitted'].includes(b.status);
  return (
    <article className="bk">
      <div className="bk-h">
        <b>{b.ref}</b><span className={'pill ' + b.status}>{b.status === 'pending' ? b.advanceRequired ? 'Awaiting advance' : 'Awaiting approval' : LABEL[b.status]}</span>
        <span className="tot">{rs(b.total)}{b.paidAmount ? `, paid ${rs(b.paidAmount)}` : ''}</span>
      </div>
      <p><b>{b.name}</b>, <a href={`tel:${b.phone}`}>{b.phone}</a> {b.email && `, ${b.email}`}<br />{b.address}</p>
      <p>{fmt(b.checkIn)} {b.checkInTime} to {fmt(b.checkOut)} {b.checkOutTime}, {b.nights} night(s), {b.people} people<br />
        {b.bungalow ? `Bungalow ${b.bungalow.code} ${b.bungalow.ac ? 'A/C' : 'Non A/C'}: ` : 'Rooms: '}
        {b.bungalow ? b.roomNos.join(', ') : b.items.map((i) => `${i.roomNo} (${i.type} ${i.ac ? 'A/C' : 'Non A/C'})`).join(', ')}
        {b.hotWater ? ', hot water' : ''}</p>
      {b.notes && <p className="gn">Guest note: {b.notes}</p>}
      {b.payment?.reference && <p className="payinfo">Guest says paid {rs(b.payment.amount)}, reference <b>{b.payment.reference}</b>. Suggested advance {rs(b.advance)}.</p>}
      {pending && !b.payment?.reference && <p className="payinfo">{b.advanceRequired ? `Advance of at least ${rs(b.advance)} is required before confirmation.` : 'No advance required for these dates. Review availability and approve or reject this request.'}</p>}
      {b.advanceRequired && b.payment?.reference && !paymentMeetsAdvance && <p className="err">Payment is below the required advance of {rs(b.advance)}. Do not confirm yet.</p>}
      {b.status === 'cancel_requested' && <p className="payinfo">Guest asked to cancel{b.cancelRequest?.reason ? `: “${b.cancelRequest.reason}”` : '.'} {b.paidAmount > 0 ? `Advance ${rs(b.paidAmount)} is not refundable.` : 'No advance was paid.'}</p>}
      {b.status === 'cancelled' && <p className="payinfo">Cancelled{b.cancelledBy ? ` (${b.cancelledBy})` : ''}{b.advanceForfeited > 0 ? `. Advance ${rs(b.advanceForfeited)} kept, not refundable.` : '.'}</p>}
      <div className="acts">
        {b.status === 'cancel_requested' && <>
          <button className="b red" onClick={() => act(b, 'approve_cancel')}>Approve cancellation</button>
          <button className="b line" onClick={() => act(b, 'decline_cancel')}>Keep booking</button>
        </>}
        {pending && <>
          {b.payment?.reference && <input type="number" min={b.advanceRequired ? b.advance : 0} value={paid} onChange={(e) => setPaid(e.target.value)} aria-label="Advance received" />}
          <button className="b green" disabled={b.advanceRequired && !paymentMeetsAdvance} onClick={() => act(b, 'confirm', { paidAmount: Number(paid) })}>
            {b.advanceRequired ? paymentMeetsAdvance ? 'Payment checked, confirm' : 'Advance required to confirm' : b.payment?.reference ? 'Payment checked, confirm' : 'Approve booking'}
          </button>
          <button className="b line" onClick={() => act(b, 'reject')}>Reject</button>
        </>}
        {b.status === 'confirmed' && <>
          <button className="b green" onClick={() => act(b, 'checkin')}>Check in</button>
          <button className="b line" onClick={() => act(b, 'cancel')}>Cancel</button>
        </>}
        {['pending', 'payment_submitted'].includes(b.status) && <button className="b line" onClick={() => act(b, 'cancel')}>Cancel</button>}
        {b.status === 'checked_in' && <button className="b red" onClick={() => act(b, 'checkout')}>Check out</button>}
        {['confirmed', 'checked_in'].includes(b.status) && <>
          <input type="number" value={paid} onChange={(e) => setPaid(e.target.value)} aria-label="Total paid" />
          <button className="b line" onClick={() => act(b, 'payment', { paidAmount: Number(paid) })}>Update paid amount</button>
        </>}
        <a className="b line" href={alertWaLink(b)} target="_blank" rel="noreferrer">WhatsApp {ALERT_WA_LABEL}</a>
        <input className="noteinp" placeholder="Staff note" value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => note !== (b.staffNote || '') && act(b, null, { staffNote: note })} />
      </div>
    </article>
  );
}
