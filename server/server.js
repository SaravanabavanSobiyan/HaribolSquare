require('dotenv').config();
const path = require('path');
const express = require('express');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const webpush = require('web-push');
const store = require('./store');
const { ROOMS, BUNGALOWS, NOTES, HOTEL } = require('./data');

store.load();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(cors());
app.use(express.json({ limit: '200kb' }));

// Trimmed so a trailing space/newline pasted into Settings cannot break sign-in.
const ADMIN_USER = (process.env.ADMIN_USER || 'haribol').trim();
const ADMIN_PASS = (process.env.ADMIN_PASS || 'Haribol@Square2026').trim();
if (!process.env.ADMIN_PASS) console.warn('ADMIN_PASS is not set: using the documented default staff password. Set ADMIN_PASS in Settings for a real password.');
const JWT_SECRET = process.env.JWT_SECRET || store.generatedSecret();
const WHATSAPP_ACCESS_TOKEN = process.env.WHATSAPP_ACCESS_TOKEN || '';
const WHATSAPP_PHONE_NUMBER_ID = process.env.WHATSAPP_PHONE_NUMBER_ID || '';
// Every booking alert goes to the hotel WhatsApp number 076 666 7484 (+94 76 666 7484).
// WHATSAPP_ALERT_TO only overrides that default.
const WHATSAPP_ALERT_TO = String(process.env.WHATSAPP_ALERT_TO || '94766667484').replace(/\D/g, '');
const WHATSAPP_BOOKING_TEMPLATE = process.env.WHATSAPP_BOOKING_TEMPLATE || '';
const WHATSAPP_TEMPLATE_LANGUAGE = process.env.WHATSAPP_TEMPLATE_LANGUAGE || 'en_US';
const WHATSAPP_GRAPH_API_VERSION = process.env.WHATSAPP_GRAPH_API_VERSION || 'v23.0';
// Names only: the alert number is already set, so sending needs just these three.
const WHATSAPP_REQUIRED = ['WHATSAPP_ACCESS_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_BOOKING_TEMPLATE'];
const whatsappMissing = WHATSAPP_REQUIRED.filter((name) => !String(process.env[name] || '').trim());
const whatsappConfigured = whatsappMissing.length === 0 && WHATSAPP_ALERT_TO.length >= 8;

// Phone alerts need no manual setup: the app keeps its own VAPID key pair with the
// data and only uses VAPID_* when it is explicitly provided.
const VAPID_SUBJECT = (process.env.VAPID_SUBJECT || 'mailto:staff@haribolsquare.lk').trim();
let vapid;
if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
  vapid = { publicKey: process.env.VAPID_PUBLIC_KEY.trim(), privateKey: process.env.VAPID_PRIVATE_KEY.trim(), source: 'environment' };
} else {
  const saved = store.vapidKeys();
  if (saved) vapid = { publicKey: saved.publicKey, privateKey: saved.privateKey, source: 'generated' };
  else {
    const created = store.rememberVapidKeys(webpush.generateVAPIDKeys());
    vapid = { publicKey: created.publicKey, privateKey: created.privateKey, source: 'generated' };
    console.log('Generated staff phone alert keys and saved them with the data.');
  }
}
const pushConfigured = Boolean(vapid && vapid.publicKey && vapid.privateKey);
if (pushConfigured) webpush.setVapidDetails(VAPID_SUBJECT, vapid.publicKey, vapid.privateKey);

// ---------- helpers ----------
const HOT_WATER_PER_DAY = 500; // Note 3
const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10); // Sri Lanka date
const addDays = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
const nightsBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const fail = (code, error) => Object.assign(new Error(error), { code });
const wrap = (fn) => (req, res) => fn(req, res).catch((e) => {
  if (e.code && e.code < 600) return res.status(e.code).json({ error: e.message });
  console.error(e);
  res.status(500).json({ error: 'Server error' });
});

function checkDates(ci, co) {
  const re = /^\d{4}-\d{2}-\d{2}$/;
  if (!re.test(ci || '') || !re.test(co || '')) throw fail(400, 'Please choose valid dates');
  if (ci < today()) throw fail(400, 'Check-in cannot be in the past');
  if (co <= ci) throw fail(400, 'Check-out must be after check-in');
  if (co > addDays(today(), 92)) throw fail(400, 'Booking is open for the next 3 months only');
}
const priceKey = (type, ac) => (type === 'family' ? 'family' : 'single') + (ac ? 'AC' : 'NonAC');
const publicBooking = (booking) => {
  const out = { ...booking };
  delete out.staffNote;
  return out;
};

function bookingStayText(booking) {
  if (booking.bungalow) return `Bungalow ${booking.bungalow.code} (${booking.bungalow.ac ? 'A/C' : 'Non A/C'}), rooms ${booking.roomNos.join(', ')}`;
  return booking.items.map((item) => `Room ${item.roomNo} (${item.type}, ${item.ac ? 'A/C' : 'Non A/C'})`).join('; ');
}

async function sendWhatsAppBookingAlert(booking) {
  const paymentText = booking.advanceRequired ? `Advance required: Rs ${booking.advance}` : 'No advance required; staff approval needed';
  const parameters = [
    booking.ref,
    booking.name,
    booking.phone,
    booking.email || 'Not provided',
    booking.address || 'Not provided',
    bookingStayText(booking),
    `${booking.checkIn} ${booking.checkInTime}`,
    `${booking.checkOut} ${booking.checkOutTime}`,
    String(booking.people),
    `Rs ${Number(booking.total).toLocaleString('en-LK')}`,
    paymentText,
  ].map((text) => ({ type: 'text', text: String(text) }));
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(`https://graph.facebook.com/${WHATSAPP_GRAPH_API_VERSION}/${WHATSAPP_PHONE_NUMBER_ID}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${WHATSAPP_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: WHATSAPP_ALERT_TO,
        type: 'template',
        template: {
          name: WHATSAPP_BOOKING_TEMPLATE,
          language: { code: WHATSAPP_TEMPLATE_LANGUAGE },
          components: [{ type: 'body', parameters }],
        },
      }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(`WhatsApp Cloud API returned ${response.status}: ${JSON.stringify(result)}`);
  } finally {
    clearTimeout(timeout);
  }
}

async function pushToStaff(payload, label) {
  const subscriptions = store.listPushSubscriptions();
  if (!subscriptions.length) return { sent: 0, failed: 0, reason: 'no-subscriptions' };
  const results = await Promise.allSettled(subscriptions.map((subscription) => webpush.sendNotification({
    endpoint: subscription.endpoint,
    expirationTime: subscription.expirationTime,
    keys: subscription.keys,
  }, JSON.stringify(payload), { TTL: 60, timeout: 5000 })));
  let sent = 0;
  let failed = 0;
  for (let index = 0; index < results.length; index += 1) {
    const result = results[index];
    if (result.status === 'fulfilled') { sent += 1; continue; }
    failed += 1;
    if ([404, 410].includes(result.reason && result.reason.statusCode)) store.removePushSubscription(subscriptions[index].endpoint);
    else console.error(`${label} push alert failed:`, (result.reason && result.reason.message) || result.reason);
  }
  return { sent, failed, reason: sent ? 'sent' : 'failed' };
}

async function sendStaffPushAlert(booking) {
  const result = await pushToStaff({
    title: 'New booking request',
    body: `${booking.ref} · ${bookingStayText(booking)} · ${booking.checkIn} · Rs ${Number(booking.total).toLocaleString('en-LK')}`,
    tag: `booking-${booking.ref}`,
    url: '/admin/',
  }, `Booking ${booking.ref}`);
  if (result.reason === 'no-subscriptions') console.warn(`Staff push alert not sent for ${booking.ref}: no staff phones are subscribed yet.`);
  else if (!result.sent) console.warn(`Staff push alert not delivered for ${booking.ref}: ${result.failed} phone(s) failed.`);
  return result;
}

async function notifyStaffOfBooking(booking) {
  const deliveries = [];
  if (whatsappConfigured) deliveries.push(['WhatsApp', sendWhatsAppBookingAlert(booking)]);
  else console.warn(`WhatsApp booking alert not sent for ${booking.ref}: missing ${whatsappMissing.join(', ')}.`);
  if (pushConfigured) deliveries.push(['staff push', sendStaffPushAlert(booking)]);
  await Promise.all(deliveries.map(async ([channel, delivery]) => {
    try { await delivery; }
    catch (error) { console.error(`${channel} booking alert failed for ${booking.ref}:`, error); }
  }));
}

// Login must stay available even before any data exists.
app.post('/api/admin/login', (req, res) => {
  const body = req.body || {};
  // Credentials are commonly pasted with a trailing space or newline (and mobile
  // keyboards/autofill add one), so compare trimmed values; usernames are also
  // matched case-insensitively. The password itself stays case-sensitive.
  const username = typeof body.username === 'string' ? body.username.trim() : '';
  const password = typeof body.password === 'string' ? body.password.trim() : '';
  if (!username || !password)
    return res.status(401).json({ error: 'Enter your staff username and password.' });
  const userOk = username.toLowerCase() === ADMIN_USER.toLowerCase();
  if (userOk && password === ADMIN_PASS)
    return res.json({ token: jwt.sign({ role: 'admin' }, JWT_SECRET, { expiresIn: '12h' }) });
  // Username only, never the password, so a rejected attempt can be diagnosed from logs.
  console.warn(`Staff sign-in rejected: ${userOk ? 'password mismatch' : `unknown username "${username.slice(0, 40)}"`}`);
  res.status(401).json({ error: 'Wrong username or password' });
});

// ---------- public API ----------
app.get('/api/health', (req, res) => res.json({ ok: true, service: 'Haribol Square', dataFile: store.dataFile }));

app.get('/api/info', (req, res) => res.json({
  hotel: HOTEL, notes: NOTES, bungalows: BUNGALOWS,
  advancePercent: Number(process.env.ADVANCE_PERCENT || 50),
  today: today(), lastDate: addDays(today(), 92),
}));

app.get('/api/availability', wrap(async (req, res) => {
  const { checkIn, checkOut } = req.query;
  checkDates(checkIn, checkOut);
  const rooms = store.listRooms();
  const busy = store.busyRoomNos(checkIn, checkOut);
  const occupied = new Set();
  for (const walkin of store.walkinsBetween(checkIn, checkOut)) for (const roomNo of walkin.roomNos) occupied.add(roomNo);
  const advancePeriods = store.advancePeriodsBetween(checkIn, checkOut);
  const out = rooms.map(({ housekeeping, _id, ...r }) => ({
    ...r,
    // A walk-in guest is already staying in the room, so the guest site must not offer it.
    blockedBy: occupied.has(r.roomNo) ? 'walkin' : busy.has(r.roomNo) ? 'booking' : housekeeping === 'maintenance' ? 'maintenance' : null,
    available: !busy.has(r.roomNo) && housekeeping !== 'maintenance',
  }));
  const bungalows = BUNGALOWS.map((b) => ({ ...b, available: b.rooms.every((n) => out.find((r) => r.roomNo === n)?.available) }));
  res.json({
    rooms: out, bungalows, nights: nightsBetween(checkIn, checkOut),
    advanceRequired: advancePeriods.length > 0,
    advancePeriods: advancePeriods.map(({ _id, start, end }) => ({ _id, start, end })),
  });
}));

app.post('/api/bookings', wrap(async (req, res) => {
  const b = req.body || {};
  const need = ['name', 'phone', 'address', 'checkIn', 'checkOut', 'checkInTime', 'checkOutTime'];
  for (const k of need) if (!String(b[k] || '').trim()) throw fail(400, `Please fill in ${k}`);
  if (!/^[+\d][\d\s-]{6,}$/.test(b.phone.trim())) throw fail(400, 'Please enter a valid contact number');
  const people = Number(b.people);
  if (!(people >= 1 && people <= 200)) throw fail(400, 'Please enter how many people will stay');
  checkDates(b.checkIn, b.checkOut);
  const nights = nightsBetween(b.checkIn, b.checkOut);

  let roomNos = [];
  const items = [];
  let bungalow;
  let perNight = 0;
  if (b.bungalow?.code) {
    const bg = BUNGALOWS.find((x) => x.code === b.bungalow.code);
    if (!bg) throw fail(400, 'Unknown bungalow');
    const ac = !!b.bungalow.ac;
    roomNos = bg.rooms;
    perNight = ac ? bg.ac : bg.nonAc;
    bungalow = { code: bg.code, ac, price: perNight };
  } else {
    if (!Array.isArray(b.items) || !b.items.length) throw fail(400, 'Please select at least one room');
    const rooms = store.roomsFor(b.items.map((i) => i.roomNo));
    for (const it of b.items) {
      const room = rooms.find((r) => r.roomNo === it.roomNo);
      const price = room?.prices?.[priceKey(it.type, it.ac)];
      if (!room || !price) throw fail(400, `Room ${it.roomNo} option is not available`);
      if (roomNos.includes(it.roomNo)) throw fail(400, `Room ${it.roomNo} selected twice`);
      roomNos.push(it.roomNo);
      perNight += price;
      items.push({ roomNo: it.roomNo, type: it.type === 'family' ? 'family' : 'single', ac: !!it.ac, price });
    }
  }
  const busy = store.busyRoomNos(b.checkIn, b.checkOut);
  const advancePeriods = store.advancePeriodsBetween(b.checkIn, b.checkOut);
  const blocked = store.roomsFor(roomNos).filter((r) => r.housekeeping === 'maintenance').map((r) => r.roomNo);
  const taken = roomNos.filter((n) => busy.has(n) || blocked.includes(n));
  if (taken.length) throw fail(409, `Sorry, room ${taken.join(', ')} is not available for these dates. Please choose again.`);

  const hotWater = !!b.hotWater;
  const total = perNight * nights + (hotWater ? HOT_WATER_PER_DAY * nights * roomNos.length : 0);
  const pct = Number(process.env.ADVANCE_PERCENT || 50);
  const advance = Math.ceil((total * pct) / 100 / 100) * 100;
  const ref = 'HB-' + Math.random().toString(36).slice(2, 8).toUpperCase();
  const doc = store.createBooking({
    ref, name: b.name.trim(), phone: b.phone.trim(), email: (b.email || '').trim(), address: b.address.trim(),
    checkIn: b.checkIn, checkOut: b.checkOut, checkInTime: b.checkInTime, checkOutTime: b.checkOutTime,
    people, hotWater, notes: String(b.notes || '').slice(0, 500), roomNos, items, bungalow, nights, total, advance,
    advanceRequired: advancePeriods.length > 0,
  });
  await notifyStaffOfBooking(doc);
  res.status(201).json(publicBooking(doc));
}));

const digits = (s) => String(s || '').replace(/\D/g, '');
function findOwn(ref, phone) {
  const booking = store.findBookingByRef(ref);
  if (!booking || digits(booking.phone).slice(-9) !== digits(phone).slice(-9) || digits(phone).length < 7)
    throw fail(404, 'No booking found for that reference and phone number');
  return booking;
}
app.get('/api/bookings/lookup', wrap(async (req, res) => res.json(publicBooking(findOwn(req.query.ref, req.query.phone)))));

// Real-world lookup: a guest often has no reference and may be on a different
// phone or browser than the one they booked with, so they can find every booking
// made with their phone number. Only the last 9 digits are compared, so
// 0771234567, 077 123 4567 and +94 77 123 4567 all match.
const lookupHits = new Map();
function throttleLookup(ip) {
  const now = Date.now();
  const hits = (lookupHits.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  if (hits.length >= 40) throw fail(429, 'Too many lookups from this connection. Please wait a few minutes or call us.');
  hits.push(now);
  lookupHits.set(ip, hits);
  if (lookupHits.size > 5000) lookupHits.clear();
}
app.get('/api/bookings/find', wrap(async (req, res) => {
  const phone = digits(req.query.phone);
  if (phone.length < 7) throw fail(400, 'Enter the phone number you booked with, e.g. 0771234567');
  throttleLookup(req.ip || 'unknown');
  const tail = phone.slice(-9);
  const ref = String(req.query.ref || '').trim().toUpperCase();
  const found = store.listBookings()
    .filter((b) => digits(b.phone).slice(-9) === tail && (!ref || String(b.ref).toUpperCase() === ref))
    .sort((a, b) => String(b.createdAt || b.checkIn || '').localeCompare(String(a.createdAt || a.checkIn || '')))
    .slice(0, 20)
    .map(publicBooking);
  res.json({ bookings: found });
}));
app.post('/api/bookings/:ref/payment', wrap(async (req, res) => {
  const booking = findOwn(req.params.ref, req.body.phone);
  if (!['pending', 'payment_submitted'].includes(booking.status)) throw fail(400, 'This booking is not waiting for payment');
  const amount = Number(req.body.amount);
  if (!String(req.body.reference || '').trim() || !(amount > 0)) throw fail(400, 'Enter the payment reference and amount');
  if (booking.advanceRequired && amount < booking.advance) throw fail(400, `The required advance is Rs ${booking.advance}`);
  booking.payment = { reference: String(req.body.reference).trim().slice(0, 100), amount, at: new Date().toISOString() };
  booking.status = 'payment_submitted';
  store.touchBooking(booking);
  res.json(publicBooking(booking));
}));

// Guests ask to cancel from the guest site; staff decide in the staff app. A
// cancellation never blocks the request, but an advance that was already paid is
// not refunded, so the guest is warned before the request is sent.
app.post('/api/bookings/:ref/cancel-request', wrap(async (req, res) => {
  const booking = findOwn(req.params.ref, req.body.phone);
  if (booking.status === 'cancel_requested') return res.json(publicBooking(booking));
  if (!['pending', 'payment_submitted', 'confirmed'].includes(booking.status))
    throw fail(400, booking.status === 'cancelled'
      ? 'This booking is already cancelled'
      : 'This booking can no longer be cancelled online. Please call us.');
  booking.previousStatus = booking.status;
  booking.status = 'cancel_requested';
  booking.cancelRequest = {
    reason: String(req.body.reason || '').slice(0, 300),
    at: new Date().toISOString(),
    advanceForfeited: Number(booking.paidAmount || booking.payment?.amount || 0),
  };
  store.touchBooking(booking);
  res.json(publicBooking(booking));
}));

// ---------- AI assistant ----------
function knowledge() {
  const from = today();
  const to = addDays(from, 92);
  const bs = store.listBookings().filter((b) => store.BLOCKING.includes(b.status) && b.checkOut > from && b.checkIn < to);
  const rooms = ROOMS.map((r) => `Room ${r.roomNo} (${r.bungalow || 'no bungalow'}): ${r.beds} Prices per night - Single Non A/C ${r.prices.singleNonAC}, Family Non A/C ${r.prices.familyNonAC}, Single A/C ${r.prices.singleAC ?? 'n/a'}, Family A/C ${r.prices.familyAC ?? 'n/a'}`).join('\n');
  const bung = BUNGALOWS.map((b) => `${b.code}: rooms ${b.rooms.join(',')}; Non A/C ${b.nonAc}, A/C ${b.ac} ${b.acNote}`).join('\n');
  const booked = bs.map((b) => `Rooms ${b.roomNos.join(',')} booked ${b.checkIn} to ${b.checkOut}`).join('\n') || 'No bookings yet.';
  return `You are the friendly assistant of ${HOTEL.name}, a hotel in Jaffna, Sri Lanka. Answer briefly and politely using ONLY the facts below. Today is ${from}. If you do not know, ask the guest to call or WhatsApp. Never invent prices. Bookings are requests made on this website (Book section). Staff approve requests after checking availability. An advance is required only for busy dates marked by staff; when required, guests pay it to BOC account ${HOTEL.bank.accountNo} (${HOTEL.bank.name}) and staff confirm after checking payment.
Address: ${HOTEL.address}
Phones: ${HOTEL.phones.join(', ')}
Services: ${HOTEL.services.join(', ')}
Vision: ${HOTEL.vision}
Mission: ${HOTEL.mission}
ROOMS:\n${rooms}\nBUNGALOWS (whole bungalow per night):\n${bung}
NOTES:\n${NOTES.map((n) => `Note ${n.no}: ${n.text}`).join('\n')}
BOOKED DATES (rooms not free on these nights; check-out day is free):\n${booked}
Food menu: guests can view the full menu photos in the Food Menu section (biryani, nasi goreng, kottu, noodles, fried rice, rice & curry, chips, dolphin kottu, curries, devilled & fry, cheese kottu, soups, desserts).`;
}
function faq(q) {
  const t = q.toLowerCase();
  const call = `You can call ${HOTEL.phones[0]} or WhatsApp us.`;
  if (/price|rate|cost|charge|how much/.test(t)) return 'Room rates are in the Room Rates section (Single/Family, A/C or Non A/C, and whole bungalows). Pick your dates in Book a Room to see the price for your stay. ' + call;
  if (/avail|free|vacan/.test(t)) return 'Choose your check-in and check-out dates in Book a Room and the page shows which rooms are free for the next 3 months, updated live.';
  if (/check.?in|check.?out|time/.test(t)) return 'Check-In Out Time: 22:00 Hours. Valid ID must be shown at check-in for all guests.';
  if (/pay|advance|bank|account/.test(t)) return `An advance is required only for busy dates. The booking page will tell you if your dates need one; if so, pay to ${HOTEL.bank.bank} account ${HOTEL.bank.accountNo} (${HOTEL.bank.name}) and enter the payment reference. Staff approve bookings after checking availability and any required payment.`;
  if (/where|address|location/.test(t)) return HOTEL.address;
  if (/food|menu|restaurant|eat/.test(t)) return 'See the Food Menu section for the full menu photos. We also have a restaurant, roof top restaurant and Jaffna Sky Lounge.';
  if (/hall|banquet|event/.test(t)) return 'We have a banquet hall, roof top and outdoor events. Hall: Basic 5000Rs to 25000Rs, additional AC per hour 5000Rs. ' + call;
  return `I can help with rooms, availability, rates and booking. For anything else ${call}`;
}
app.post('/api/chat', wrap(async (req, res) => {
  const msgs = (Array.isArray(req.body.messages) ? req.body.messages : []).slice(-10)
    .map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '').slice(0, 500) }));
  if (!msgs.length || msgs[msgs.length - 1].role !== 'user') throw fail(400, 'No question');
  if (process.env.ANTHROPIC_API_KEY) {
    try {
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model: process.env.CLAUDE_MODEL || 'claude-sonnet-4-6', max_tokens: 500, system: knowledge(), messages: msgs }),
      });
      const d = await r.json();
      const text = d.content?.map((c) => c.text || '').join('').trim();
      if (text) return res.json({ reply: text });
    } catch (e) { console.error('AI error', e.message); }
  }
  res.json({ reply: faq(msgs[msgs.length - 1].content) });
}));

// ---------- admin API (one fixed staff login) ----------
const auth = (req, res, next) => {
  try { jwt.verify((req.headers.authorization || '').replace('Bearer ', ''), JWT_SECRET); next(); }
  catch { res.status(401).json({ error: 'Please sign in again' }); }
};

app.get('/api/admin/notifications/config', auth, (req, res) => res.json({
  whatsappConfigured,
  whatsappMissing,
  whatsappAlertTo: WHATSAPP_ALERT_TO ? `+${WHATSAPP_ALERT_TO}` : null,
  pushConfigured,
  pushPublicKey: pushConfigured ? vapid.publicKey : null,
  pushSource: vapid ? vapid.source : null,
  subscribedPhones: store.listPushSubscriptions().length,
}));
// Lets staff confirm the alert channels without waiting for a real booking.
app.post('/api/admin/notifications/test', auth, wrap(async (req, res) => {
  const out = { push: { ok: false, message: '' }, whatsapp: { ok: false, message: '' } };
  const subscriptions = store.listPushSubscriptions();
  if (!subscriptions.length) {
    out.push.message = 'Enable phone alerts on this phone first, then send a test again.';
  } else {
    try {
      const result = await pushToStaff({ title: 'Test alert', body: 'Staff phone alerts are working.', tag: 'haribol-test', url: '/admin/' }, 'Test');
      out.push = result.sent
        ? { ok: true, message: `Test alert sent to ${result.sent} phone(s).` }
        : { ok: false, message: 'The push service rejected the test alert. Turn phone alerts off and on again on this phone.' };
    } catch (error) {
      out.push.message = `Could not send the test alert: ${error.message}`;
    }
  }
  if (!whatsappConfigured) {
    out.whatsapp.message = whatsappMissing.length
      ? `Add ${whatsappMissing.join(', ')} in Settings → Environment variables, then redeploy to send WhatsApp alerts to +${WHATSAPP_ALERT_TO} automatically.`
      : 'WhatsApp sending could not start on the API.';
  } else {
    try {
      await sendWhatsAppBookingAlert({
        ref: 'TEST-ALERT', name: 'Haribol Square test', phone: 'Not provided', email: '', address: 'Test message from the staff app',
        items: [{ roomNo: '1', type: 'single', ac: false }], roomNos: ['1'], bungalow: null,
        checkIn: today(), checkInTime: '2:00 PM', checkOut: addDays(today(), 1), checkOutTime: '11:00 AM',
        people: 1, total: 1000, advance: 0, advanceRequired: false,
      });
      out.whatsapp = { ok: true, message: 'Test WhatsApp message sent.' };
    } catch (error) {
      out.whatsapp.message = error.message;
    }
  }
  res.json(out);
}));
app.post('/api/admin/notifications/subscribe', auth, wrap(async (req, res) => {
  if (!pushConfigured) throw fail(503, 'Staff phone notifications are not configured on the API');
  const subscription = req.body || {};
  const endpoint = String(subscription.endpoint || '');
  const p256dh = String(subscription.keys?.p256dh || '');
  const keyAuth = String(subscription.keys?.auth || '');
  if (!endpoint.startsWith('https://') || endpoint.length > 2048 || !p256dh || p256dh.length > 256 || !keyAuth || keyAuth.length > 256)
    throw fail(400, 'Invalid phone notification subscription');
  store.upsertPushSubscription({
    endpoint,
    expirationTime: Number.isFinite(subscription.expirationTime) ? subscription.expirationTime : null,
    keys: { p256dh, auth: keyAuth },
  });
  res.status(201).json({ ok: true });
}));
app.delete('/api/admin/notifications/subscribe', auth, wrap(async (req, res) => {
  const endpoint = String(req.body?.endpoint || '');
  if (!endpoint.startsWith('https://') || endpoint.length > 2048) throw fail(400, 'Invalid phone notification subscription');
  store.removePushSubscription(endpoint);
  res.json({ ok: true });
}));

app.get('/api/admin/advance-dates', auth, wrap(async (req, res) => res.json(store.listAdvancePeriods())));
app.post('/api/admin/advance-dates', auth, wrap(async (req, res) => {
  const { start, end } = req.body || {};
  const isDate = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(d)) && new Date(`${d}T00:00:00.000Z`).toISOString().slice(0, 10) === d;
  if (!isDate(start) || !isDate(end) || start < today() || end < start || end > addDays(today(), 92))
    throw fail(400, 'Choose a valid future date range within the next 3 months');
  const overlap = store.listAdvancePeriods().find((period) => period.start <= end && period.end >= start);
  if (overlap) throw fail(409, 'This range overlaps an existing advance-required period');
  res.status(201).json(store.createAdvancePeriod(start, end));
}));
app.delete('/api/admin/advance-dates/:id', auth, wrap(async (req, res) => {
  const period = store.removeAdvancePeriod(req.params.id);
  if (!period) throw fail(404, 'Date range not found');
  res.json({ ok: true });
}));

app.get('/api/admin/summary', auth, wrap(async (req, res) => {
  const t = today();
  const bookings = store.listBookings();
  const count = (fn) => bookings.filter(fn).length;
  res.json({
    today: t,
    arrivals: count((b) => b.status === 'confirmed' && b.checkIn === t),
    departures: count((b) => b.status === 'checked_in' && b.checkOut <= t),
    inHouse: count((b) => b.status === 'checked_in'),
    toApprove: count((b) => ['pending', 'payment_submitted'].includes(b.status)),
    cancelRequests: count((b) => b.status === 'cancel_requested'),
    dirty: store.listRooms().filter((r) => r.housekeeping === 'dirty').length,
  });
}));

app.get('/api/admin/bookings', auth, wrap(async (req, res) => {
  const { filter } = req.query;
  const t = today();
  const bookings = store.listBookings();
  let list;
  if (filter === 'approve') list = bookings.filter((b) => ['pending', 'payment_submitted'].includes(b.status));
  else if (filter === 'cancel') list = bookings.filter((b) => b.status === 'cancel_requested');
  else if (filter === 'arrivals') list = bookings.filter((b) => b.status === 'confirmed' && b.checkIn <= t);
  else if (filter === 'inhouse') list = bookings.filter((b) => b.status === 'checked_in');
  else if (filter === 'upcoming') list = bookings.filter((b) => b.status === 'confirmed');
  else if (filter === 'past') list = bookings.filter((b) => ['checked_out', 'rejected', 'cancelled'].includes(b.status));
  else list = bookings;
  const key = (b) => (filter === 'past' ? b.updatedAt || '' : `${b.checkIn || ''}|${b.createdAt || ''}`);
  list = [...list].sort((a, b) => (filter === 'past' ? (key(a) < key(b) ? 1 : -1) : (key(a) < key(b) ? -1 : 1)));
  res.json(list.slice(0, 200));
}));

app.patch('/api/admin/bookings/:id', auth, wrap(async (req, res) => {
  const booking = store.findBookingById(req.params.id);
  if (!booking) throw fail(404, 'Booking not found');
  const { action, paidAmount, staffNote } = req.body || {};
  if (typeof staffNote === 'string') booking.staffNote = staffNote.slice(0, 500);
  const need = (...s) => { if (!s.includes(booking.status)) throw fail(400, `Not allowed while status is "${booking.status}"`); };
  if (action === 'confirm') {
    need('pending', 'payment_submitted');
    const confirmedPaid = Number(paidAmount ?? booking.payment?.amount ?? 0);
    if (booking.advanceRequired && (!booking.payment?.reference || Number(booking.payment.amount) < booking.advance || confirmedPaid < booking.advance))
      throw fail(400, `A verified advance of at least Rs ${booking.advance} is required before confirmation`);
    const busy = store.listBookings().find((other) => other._id !== booking._id
      && ['confirmed', 'checked_in'].includes(other.status)
      && other.roomNos.some((roomNo) => booking.roomNos.includes(roomNo))
      && other.checkIn < booking.checkOut && other.checkOut > booking.checkIn);
    if (busy) throw fail(409, 'These rooms overlap another confirmed booking');
    const walkinBusy = store.walkinsBetween(booking.checkIn, booking.checkOut)
      .find((stay) => stay.roomNos.some((roomNo) => booking.roomNos.includes(roomNo)));
    if (walkinBusy) throw fail(409, `Room ${walkinBusy.roomNos.join(', ')} is marked occupied by a walk-in guest for these dates`);
    booking.status = 'confirmed';
    booking.paidAmount = confirmedPaid;
  } else if (action === 'reject') { need('pending', 'payment_submitted'); booking.status = 'rejected'; }
  else if (action === 'cancel' || action === 'approve_cancel') {
    need(...(action === 'approve_cancel' ? ['cancel_requested'] : ['pending', 'payment_submitted', 'confirmed', 'cancel_requested']));
    // Advance payments are not refunded, so keep a record of what is kept.
    booking.advanceForfeited = Number(booking.paidAmount || booking.payment?.amount || 0);
    booking.refundDue = 0;
    booking.status = 'cancelled';
    booking.cancelledAt = new Date().toISOString();
    booking.cancelledBy = action === 'approve_cancel' ? 'guest request approved' : 'staff';
    booking.previousStatus = undefined;
  } else if (action === 'decline_cancel') {
    need('cancel_requested');
    // Put the booking back exactly where it was so the stay is not lost.
    booking.status = ['pending', 'payment_submitted', 'confirmed'].includes(booking.previousStatus) ? booking.previousStatus : 'confirmed';
    booking.cancelDeclinedAt = new Date().toISOString();
    booking.previousStatus = undefined;
    booking.cancelRequest = undefined;
  }
  else if (action === 'checkin') {
    need('confirmed');
    const notReady = store.roomsFor(booking.roomNos).filter((r) => r.housekeeping !== 'ready');
    if (notReady.length) throw fail(400, `Room ${notReady.map((r) => r.roomNo).join(', ')} is not ready yet (cleaning/maintenance)`);
    booking.status = 'checked_in';
    booking.checkedInAt = new Date().toISOString();
  } else if (action === 'checkout') {
    need('checked_in');
    booking.status = 'checked_out';
    booking.checkedOutAt = new Date().toISOString();
    store.setRoomsStatus(booking.roomNos, 'dirty');
  } else if (action === 'payment') { booking.paidAmount = Number(paidAmount) || 0; }
  else if (action) throw fail(400, 'Unknown action');
  store.touchBooking(booking);
  res.json(booking);
}));

app.get('/api/admin/rooms', auth, wrap(async (req, res) => {
  const inHouse = store.listBookings().filter((b) => b.status === 'checked_in');
  const now = today();
  res.json(store.listRooms().map((room) => ({
    ...room,
    occupant: inHouse.find((b) => b.roomNos.includes(room.roomNo)) || null,
    walkIn: store.walkinForRoom(room.roomNo, now),
  })));
}));

// Walk-in guests pay at the desk with no booking, so staff mark the room taken for
// the nights they stay and the guest site stops offering it.
app.get('/api/admin/walkins', auth, wrap(async (req, res) => {
  const stays = store.activeWalkins().sort((a, b) => (a.checkIn < b.checkIn ? -1 : a.checkIn > b.checkIn ? 1 : 0));
  res.json(stays);
}));

app.post('/api/admin/walkins', auth, wrap(async (req, res) => {
  const b = req.body || {};
  const roomNos = (Array.isArray(b.roomNos) ? b.roomNos : [b.roomNo])
    .map((roomNo) => String(roomNo || '').trim()).filter(Boolean);
  if (!roomNos.length) throw fail(400, 'Choose the room the guest is taking');
  const unknown = roomNos.filter((roomNo) => !store.roomsFor([roomNo]).length);
  if (unknown.length) throw fail(400, `Unknown room ${unknown.join(', ')}`);
  const checkIn = String(b.checkIn || today());
  const nights = Number(b.nights);
  const checkOut = b.checkOut ? String(b.checkOut) : addDays(checkIn, nights >= 1 && nights <= 92 ? nights : 1);
  checkDates(checkIn, checkOut);
  const busy = store.busyRoomNos(checkIn, checkOut);
  const otherStays = store.walkinsBetween(checkIn, checkOut);
  const taken = roomNos.filter((roomNo) => busy.has(roomNo) || otherStays.some((stay) => stay.roomNos.includes(roomNo)));
  if (taken.length) throw fail(409, `Room ${taken.join(', ')} already has a guest for these dates`);
  const walkin = store.createWalkin({
    roomNos, checkIn, checkOut,
    guestName: String(b.guestName || '').trim().slice(0, 80),
    phone: String(b.phone || '').trim().slice(0, 30),
    note: String(b.note || '').slice(0, 200),
    createdBy: 'staff',
  });
  res.status(201).json(walkin);
}));

app.patch('/api/admin/walkins/:id', auth, wrap(async (req, res) => {
  const walkin = store.findWalkinById(req.params.id);
  if (!walkin) throw fail(404, 'Walk-in not found');
  if (walkin.status !== 'active') throw fail(400, 'This walk-in stay is already finished');
  const { action, checkOut, guestName, phone, note } = req.body || {};
  if (action === 'end') {
    const ended = store.endWalkin(walkin._id);
    // The guest has left, so the room needs cleaning before it can be sold again.
    store.setRoomsStatus(walkin.roomNos, 'dirty');
    return res.json(ended);
  }
  if (action !== 'extend') throw fail(400, 'Unknown action');
  const nextOut = checkOut ? String(checkOut) : walkin.checkOut;
  checkDates(walkin.checkIn, nextOut);
  const busy = store.busyRoomNos(walkin.checkIn, nextOut);
  const clash = walkin.roomNos.filter((roomNo) => busy.has(roomNo));
  if (clash.length) throw fail(409, `Room ${clash.join(', ')} is already booked for those dates`);
  walkin.checkOut = nextOut;
  if (typeof guestName === 'string') walkin.guestName = guestName.trim().slice(0, 80);
  if (typeof phone === 'string') walkin.phone = phone.trim().slice(0, 30);
  if (typeof note === 'string') walkin.note = note.slice(0, 200);
  walkin.updatedAt = new Date().toISOString();
  store.save();
  res.json(walkin);
}));
app.patch('/api/admin/rooms/:roomNo', auth, wrap(async (req, res) => {
  if (!['ready', 'dirty', 'maintenance'].includes(req.body.housekeeping)) throw fail(400, 'Invalid status');
  const room = store.setRoomStatus(req.params.roomNo, req.body.housekeeping);
  if (!room) throw fail(404, 'Room not found');
  res.json(room);
}));

// ---------- static sites: guest at /, staff app at /admin ----------
const PUBLIC = path.join(__dirname, 'public');
const adminIndex = path.join(PUBLIC, 'admin', 'index.html');
const guestIndex = path.join(PUBLIC, 'index.html');

// The alert worker must never be cached and needs an explicit scope header, or a
// phone keeps an old worker and push subscribe fails with "no active Service Worker".
app.get('/admin/service-worker.js', (req, res) => {
  res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.set('Service-Worker-Allowed', '/admin/');
  res.type('application/javascript');
  res.sendFile(path.join(PUBLIC, 'admin', 'service-worker.js'));
});
app.use('/admin', express.static(path.join(PUBLIC, 'admin'), { index: false, maxAge: '1h' }));
app.use(express.static(PUBLIC, { index: false, maxAge: '1h' }));
app.get('/admin', (req, res) => res.sendFile(adminIndex));
app.get(/^\/admin\/.+/, (req, res) => res.sendFile(adminIndex));
app.use((req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'Not found' });
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(405).json({ error: 'Method not allowed' });
  res.sendFile(guestIndex);
});

const port = Number(process.env.PORT) || 5000;
app.listen(port, '0.0.0.0', () => {
  console.log(`Haribol Square on http://0.0.0.0:${port}`);
  console.log(`Data file: ${store.dataFile}`);
});

module.exports = app;
