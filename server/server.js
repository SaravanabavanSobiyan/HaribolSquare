require('dotenv').config();
const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const webpush = require('web-push');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { Room, Booking, AdvancePeriod, StaffPushSubscription } = require('./models');
const { ROOMS, BUNGALOWS, NOTES, HOTEL } = require('./data');

const app = express();
app.use(cors());
app.use(express.json({ limit: '200kb' }));

const production = process.env.NODE_ENV === 'production' || !!process.env.VERCEL;
const missingConfig = ['MONGODB_URI', 'ADMIN_USER', 'ADMIN_PASS', 'JWT_SECRET'].filter((key) => !process.env[key]);
if (production && missingConfig.length) {
  throw new Error(`Missing required production environment variables: ${missingConfig.join(', ')}`);
}
const ADMIN_USER = process.env.ADMIN_USER || 'haribol';
const ADMIN_PASS = process.env.ADMIN_PASS || 'change-this-password';
const JWT_SECRET = process.env.JWT_SECRET || 'local-development-only-change-this-secret';
const WHATSAPP_ACCESS_TOKEN = process.env.WHATSAPP_ACCESS_TOKEN || '';
const WHATSAPP_PHONE_NUMBER_ID = process.env.WHATSAPP_PHONE_NUMBER_ID || '';
const WHATSAPP_ALERT_TO = String(process.env.WHATSAPP_ALERT_TO || '').replace(/\D/g, '');
const WHATSAPP_BOOKING_TEMPLATE = process.env.WHATSAPP_BOOKING_TEMPLATE || '';
const WHATSAPP_TEMPLATE_LANGUAGE = process.env.WHATSAPP_TEMPLATE_LANGUAGE || 'en_US';
const WHATSAPP_GRAPH_API_VERSION = process.env.WHATSAPP_GRAPH_API_VERSION || 'v23.0';
const whatsappConfigured = Boolean(WHATSAPP_ACCESS_TOKEN && WHATSAPP_PHONE_NUMBER_ID && WHATSAPP_ALERT_TO && WHATSAPP_BOOKING_TEMPLATE);
const VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY || '';
const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY || '';
const VAPID_SUBJECT = process.env.VAPID_SUBJECT || '';
const pushConfigured = Boolean(VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY && VAPID_SUBJECT);
if (pushConfigured) webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);

// Login must remain available even if the database is not configured yet.
app.post('/api/admin/login', (req, res) => {
  const { username, password } = req.body || {};
  if (username === ADMIN_USER && password === ADMIN_PASS && password)
    return res.json({ token: jwt.sign({ role: 'admin' }, JWT_SECRET, { expiresIn: '12h' }) });
  res.status(401).json({ error: 'Wrong username or password' });
});

// ---------- DB (serverless-friendly, auto-seeds rooms on first run) ----------
let conn;
let memoryServerPromise;
function db() {
  if (!conn) {
    conn = (async () => {
      let uri = process.env.MONGODB_URI;
      if (!uri) {
        if (production) throw new Error('MONGODB_URI is required in production');
        const memoryServer = await (memoryServerPromise ||= MongoMemoryServer.create());
        uri = memoryServer.getUri();
        console.log('Using in-memory MongoDB for local development');
      }
      await mongoose.connect(uri);
      if (!(await Room.countDocuments())) await Room.insertMany(ROOMS);
    })().catch((e) => { conn = null; throw e; });
  }
  return conn;
}
app.use(async (req, res, next) => {
  try { await db(); next(); } catch (e) { conn = null; console.error(e); res.status(500).json({ error: 'Database unavailable' }); }
});

// ---------- helpers ----------
const BLOCKING = ['pending', 'payment_submitted', 'confirmed', 'checked_in'];
const HOT_WATER_PER_DAY = 500; // Note 3
const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10); // Sri Lanka date
const addDays = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
const nightsBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const fail = (code, error) => Object.assign(new Error(error), { code });
const wrap = (fn) => (req, res) => fn(req, res).catch((e) => {
  if (e.code && e.code < 600) return res.status(e.code).json({ error: e.message });
  console.error(e); res.status(500).json({ error: 'Server error' });
});

function checkDates(ci, co) {
  const re = /^\d{4}-\d{2}-\d{2}$/;
  if (!re.test(ci || '') || !re.test(co || '')) throw fail(400, 'Please choose valid dates');
  if (ci < today()) throw fail(400, 'Check-in cannot be in the past');
  if (co <= ci) throw fail(400, 'Check-out must be after check-in');
  if (co > addDays(today(), 92)) throw fail(400, 'Booking is open for the next 3 months only');
}
async function busyRooms(ci, co) {
  const bs = await Booking.find({ status: { $in: BLOCKING }, checkIn: { $lt: co }, checkOut: { $gt: ci } }).select('roomNos');
  return new Set(bs.flatMap((b) => b.roomNos));
}
function advancePeriodsFor(ci, co) {
  return AdvancePeriod.find({ start: { $lt: co }, end: { $gte: ci } }).sort('start').lean();
}
const priceKey = (type, ac) => (type === 'family' ? 'family' : 'single') + (ac ? 'AC' : 'NonAC');
const publicBooking = (b) => {
  const o = b.toObject ? b.toObject() : b;
  delete o.staffNote; delete o.__v;
  return o;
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

async function sendStaffPushAlert(booking) {
  const subscriptions = await StaffPushSubscription.find().lean();
  if (!subscriptions.length) {
    console.warn(`Staff push alert not sent for ${booking.ref}: no staff phones are subscribed.`);
    return;
  }
  const payload = JSON.stringify({
    title: 'New booking request',
    body: `${booking.ref} · ${bookingStayText(booking)} · ${booking.checkIn} · Rs ${Number(booking.total).toLocaleString('en-LK')}`,
    tag: `booking-${booking.ref}`,
    url: '/',
  });
  const results = await Promise.allSettled(subscriptions.map((subscription) => webpush.sendNotification({
    endpoint: subscription.endpoint,
    expirationTime: subscription.expirationTime,
    keys: subscription.keys,
  }, payload, { TTL: 60, timeout: 5000 })));
  for (let index = 0; index < results.length; index += 1) {
    const result = results[index];
    if (result.status === 'fulfilled') continue;
    if ([404, 410].includes(result.reason.statusCode)) {
      await StaffPushSubscription.deleteOne({ endpoint: subscriptions[index].endpoint });
    } else {
      console.error(`Staff push alert failed for ${booking.ref}:`, result.reason);
    }
  }
}

async function notifyStaffOfBooking(booking) {
  const deliveries = [];
  if (whatsappConfigured) deliveries.push(['WhatsApp', sendWhatsAppBookingAlert(booking)]);
  else console.warn(`WhatsApp booking alert not sent for ${booking.ref}: Cloud API and approved template settings are missing.`);
  if (pushConfigured) deliveries.push(['staff push', sendStaffPushAlert(booking)]);
  else console.warn(`Staff push alert not sent for ${booking.ref}: VAPID settings are missing.`);
  await Promise.all(deliveries.map(async ([channel, delivery]) => {
    try { await delivery; }
    catch (error) { console.error(`${channel} booking alert failed for ${booking.ref}:`, error); }
  }));
}

// ---------- public API ----------
app.get('/api/info', (req, res) => res.json({
  hotel: HOTEL, notes: NOTES, bungalows: BUNGALOWS,
  advancePercent: Number(process.env.ADVANCE_PERCENT || 50),
  today: today(), lastDate: addDays(today(), 92),
}));

app.get('/api/availability', wrap(async (req, res) => {
  const { checkIn, checkOut } = req.query;
  checkDates(checkIn, checkOut);
  const [rooms, busy, advancePeriods] = await Promise.all([
    Room.find().sort('roomNo').lean(),
    busyRooms(checkIn, checkOut),
    advancePeriodsFor(checkIn, checkOut),
  ]);
  const out = rooms.map(({ housekeeping, _id, __v, ...r }) => ({ ...r, available: !busy.has(r.roomNo) && housekeeping !== 'maintenance' }));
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

  let roomNos = [], items = [], bungalow, perNight = 0;
  if (b.bungalow?.code) {
    const bg = BUNGALOWS.find((x) => x.code === b.bungalow.code);
    if (!bg) throw fail(400, 'Unknown bungalow');
    const ac = !!b.bungalow.ac;
    roomNos = bg.rooms; perNight = ac ? bg.ac : bg.nonAc;
    bungalow = { code: bg.code, ac, price: perNight };
  } else {
    if (!Array.isArray(b.items) || !b.items.length) throw fail(400, 'Please select at least one room');
    const rooms = await Room.find({ roomNo: { $in: b.items.map((i) => i.roomNo) } });
    for (const it of b.items) {
      const room = rooms.find((r) => r.roomNo === it.roomNo);
      const price = room?.prices?.[priceKey(it.type, it.ac)];
      if (!room || !price) throw fail(400, `Room ${it.roomNo} option is not available`);
      if (roomNos.includes(it.roomNo)) throw fail(400, `Room ${it.roomNo} selected twice`);
      roomNos.push(it.roomNo); perNight += price;
      items.push({ roomNo: it.roomNo, type: it.type === 'family' ? 'family' : 'single', ac: !!it.ac, price });
    }
  }
  const [busy, advancePeriods] = await Promise.all([
    busyRooms(b.checkIn, b.checkOut),
    advancePeriodsFor(b.checkIn, b.checkOut),
  ]);
  const blocked = (await Room.find({ roomNo: { $in: roomNos }, housekeeping: 'maintenance' })).map((r) => r.roomNo);
  const taken = roomNos.filter((n) => busy.has(n) || blocked.includes(n));
  if (taken.length) throw fail(409, `Sorry, room ${taken.join(', ')} was just booked for these dates. Please choose again.`);

  const hotWater = !!b.hotWater;
  const total = perNight * nights + (hotWater ? HOT_WATER_PER_DAY * nights * roomNos.length : 0);
  const pct = Number(process.env.ADVANCE_PERCENT || 50);
  const advance = Math.ceil((total * pct) / 100 / 100) * 100;
  const ref = 'HB-' + Math.random().toString(36).slice(2, 8).toUpperCase();
  const doc = await Booking.create({
    ref, name: b.name.trim(), phone: b.phone.trim(), email: (b.email || '').trim(), address: b.address.trim(),
    checkIn: b.checkIn, checkOut: b.checkOut, checkInTime: b.checkInTime, checkOutTime: b.checkOutTime,
    people, hotWater, notes: String(b.notes || '').slice(0, 500), roomNos, items, bungalow, nights, total, advance,
    advanceRequired: advancePeriods.length > 0,
  });
  await notifyStaffOfBooking(doc);
  res.status(201).json(publicBooking(doc));
}));

const digits = (s) => String(s || '').replace(/\D/g, '');
async function findOwn(ref, phone) {
  const b = await Booking.findOne({ ref: String(ref || '').toUpperCase().trim() });
  if (!b || digits(b.phone).slice(-9) !== digits(phone).slice(-9) || digits(phone).length < 7) throw fail(404, 'No booking found for that reference and phone number');
  return b;
}
app.get('/api/bookings/lookup', wrap(async (req, res) => res.json(publicBooking(await findOwn(req.query.ref, req.query.phone)))));
app.post('/api/bookings/:ref/payment', wrap(async (req, res) => {
  const b = await findOwn(req.params.ref, req.body.phone);
  if (!['pending', 'payment_submitted'].includes(b.status)) throw fail(400, 'This booking is not waiting for payment');
  const amount = Number(req.body.amount);
  if (!String(req.body.reference || '').trim() || !(amount > 0)) throw fail(400, 'Enter the payment reference and amount');
  if (b.advanceRequired && amount < b.advance) throw fail(400, `The required advance is Rs ${b.advance}`);
  b.payment = { reference: String(req.body.reference).trim().slice(0, 100), amount, at: new Date() };
  b.status = 'payment_submitted';
  await b.save();
  res.json(publicBooking(b));
}));

// ---------- AI assistant ----------
async function knowledge() {
  const from = today(), to = addDays(from, 92);
  const bs = await Booking.find({ status: { $in: BLOCKING }, checkOut: { $gt: from }, checkIn: { $lt: to } }).select('roomNos checkIn checkOut');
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
        body: JSON.stringify({ model: process.env.CLAUDE_MODEL || 'claude-sonnet-4-6', max_tokens: 500, system: await knowledge(), messages: msgs }),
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
  pushConfigured,
  pushPublicKey: pushConfigured ? VAPID_PUBLIC_KEY : null,
}));
app.post('/api/admin/notifications/subscribe', auth, wrap(async (req, res) => {
  if (!pushConfigured) throw fail(503, 'Staff phone notifications are not configured on the API');
  const subscription = req.body || {};
  const endpoint = String(subscription.endpoint || '');
  const p256dh = String(subscription.keys?.p256dh || '');
  const keyAuth = String(subscription.keys?.auth || '');
  if (!endpoint.startsWith('https://') || endpoint.length > 2048 || !p256dh || p256dh.length > 256 || !keyAuth || keyAuth.length > 256)
    throw fail(400, 'Invalid phone notification subscription');
  await StaffPushSubscription.updateOne({ endpoint }, {
    $set: {
      endpoint,
      expirationTime: Number.isFinite(subscription.expirationTime) ? subscription.expirationTime : null,
      keys: { p256dh, auth: keyAuth },
    },
  }, { upsert: true });
  res.status(201).json({ ok: true });
}));
app.delete('/api/admin/notifications/subscribe', auth, wrap(async (req, res) => {
  const endpoint = String(req.body?.endpoint || '');
  if (!endpoint.startsWith('https://') || endpoint.length > 2048) throw fail(400, 'Invalid phone notification subscription');
  await StaffPushSubscription.deleteOne({ endpoint });
  res.json({ ok: true });
}));

app.get('/api/admin/advance-dates', auth, wrap(async (req, res) => {
  res.json(await AdvancePeriod.find().sort('start').lean());
}));
app.post('/api/admin/advance-dates', auth, wrap(async (req, res) => {
  const { start, end } = req.body || {};
  const isDate = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(d)) && new Date(`${d}T00:00:00.000Z`).toISOString().slice(0, 10) === d;
  if (!isDate(start) || !isDate(end) || start < today() || end < start || end > addDays(today(), 92))
    throw fail(400, 'Choose a valid future date range within the next 3 months');
  const overlap = await AdvancePeriod.findOne({ start: { $lte: end }, end: { $gte: start } });
  if (overlap) throw fail(409, 'This range overlaps an existing advance-required period');
  res.status(201).json(await AdvancePeriod.create({ start, end }));
}));
app.delete('/api/admin/advance-dates/:id', auth, wrap(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw fail(400, 'Invalid date range');
  const period = await AdvancePeriod.findByIdAndDelete(req.params.id);
  if (!period) throw fail(404, 'Date range not found');
  res.json({ ok: true });
}));

app.get('/api/admin/summary', auth, wrap(async (req, res) => {
  const t = today();
  const [arrivals, departures, inHouse, toApprove, dirty] = await Promise.all([
    Booking.countDocuments({ status: 'confirmed', checkIn: t }),
    Booking.countDocuments({ status: 'checked_in', checkOut: { $lte: t } }),
    Booking.countDocuments({ status: 'checked_in' }),
    Booking.countDocuments({ status: { $in: ['pending', 'payment_submitted'] } }),
    Room.countDocuments({ housekeeping: 'dirty' }),
  ]);
  res.json({ today: t, arrivals, departures, inHouse, toApprove, dirty });
}));

app.get('/api/admin/bookings', auth, wrap(async (req, res) => {
  const q = {};
  const { filter } = req.query;
  const t = today();
  if (filter === 'approve') q.status = { $in: ['pending', 'payment_submitted'] };
  else if (filter === 'arrivals') Object.assign(q, { status: 'confirmed', checkIn: { $lte: t } });
  else if (filter === 'inhouse') q.status = 'checked_in';
  else if (filter === 'upcoming') q.status = 'confirmed';
  else if (filter === 'past') q.status = { $in: ['checked_out', 'rejected', 'cancelled'] };
  res.json(await Booking.find(q).sort(filter === 'past' ? '-updatedAt' : 'checkIn createdAt').limit(200));
}));

app.patch('/api/admin/bookings/:id', auth, wrap(async (req, res) => {
  const b = await Booking.findById(req.params.id);
  if (!b) throw fail(404, 'Booking not found');
  const { action, paidAmount, staffNote } = req.body;
  if (typeof staffNote === 'string') b.staffNote = staffNote.slice(0, 500);
  const need = (...s) => { if (!s.includes(b.status)) throw fail(400, `Not allowed while status is "${b.status}"`); };
  if (action === 'confirm') {
    need('pending', 'payment_submitted');
    const confirmedPaid = Number(paidAmount ?? b.payment?.amount ?? 0);
    if (b.advanceRequired && (!b.payment?.reference || Number(b.payment.amount) < b.advance || confirmedPaid < b.advance))
      throw fail(400, `A verified advance of at least Rs ${b.advance} is required before confirmation`);
    const busy = await Booking.find({ _id: { $ne: b._id }, status: { $in: ['confirmed', 'checked_in'] }, roomNos: { $in: b.roomNos }, checkIn: { $lt: b.checkOut }, checkOut: { $gt: b.checkIn } });
    if (busy.length) throw fail(409, 'These rooms overlap another confirmed booking');
    b.status = 'confirmed';
    b.paidAmount = confirmedPaid;
  } else if (action === 'reject') { need('pending', 'payment_submitted'); b.status = 'rejected'; }
  else if (action === 'cancel') { need('pending', 'payment_submitted', 'confirmed'); b.status = 'cancelled'; }
  else if (action === 'checkin') {
    need('confirmed');
    const notReady = await Room.find({ roomNo: { $in: b.roomNos }, housekeeping: { $ne: 'ready' } });
    if (notReady.length) throw fail(400, `Room ${notReady.map((r) => r.roomNo).join(', ')} is not ready yet (cleaning/maintenance)`);
    b.status = 'checked_in'; b.checkedInAt = new Date();
  } else if (action === 'checkout') {
    need('checked_in');
    b.status = 'checked_out'; b.checkedOutAt = new Date();
    await Room.updateMany({ roomNo: { $in: b.roomNos } }, { housekeeping: 'dirty' });
  } else if (action === 'payment') { b.paidAmount = Number(paidAmount) || 0; }
  else if (action) throw fail(400, 'Unknown action');
  await b.save();
  res.json(b);
}));

app.get('/api/admin/rooms', auth, wrap(async (req, res) => {
  const [rooms, occ] = await Promise.all([Room.find().sort('roomNo').lean(), Booking.find({ status: 'checked_in' }).select('ref name roomNos checkOut')]);
  res.json(rooms.map((r) => ({ ...r, occupant: occ.find((b) => b.roomNos.includes(r.roomNo)) || null })));
}));
app.patch('/api/admin/rooms/:roomNo', auth, wrap(async (req, res) => {
  if (!['ready', 'dirty', 'maintenance'].includes(req.body.housekeeping)) throw fail(400, 'Invalid status');
  const r = await Room.findOneAndUpdate({ roomNo: req.params.roomNo }, { housekeeping: req.body.housekeeping }, { new: true });
  res.json(r);
}));

app.get('/', (req, res) => res.json({ ok: true, service: 'Haribol Square API' }));
module.exports = app;
if (!process.env.VERCEL) app.listen(process.env.PORT || 5000, () => console.log('API on :' + (process.env.PORT || 5000)));
