'use strict';
// Small dependency-free persistent store.
// Everything lives in memory and is written atomically to a JSON file, so the app
// runs on any host (including musl/Alpine) with no external database service.
// Point DATA_DIR at a mounted disk to keep data across redeploys.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { ROOMS } = require('./data');

// A cancellation the guest has asked for keeps the rooms held until staff decide,
// so the room cannot be sold twice in the meantime.
const BLOCKING = ['pending', 'payment_submitted', 'confirmed', 'checked_in', 'cancel_requested'];

function resolveDir() {
  if (process.env.DATA_DIR) return process.env.DATA_DIR;
  try {
    fs.accessSync('/data', fs.constants.W_OK);
    return '/data';
  } catch {
    // no mounted disk available
  }
  return path.join(os.tmpdir(), 'haribol-square');
}

const dataDir = resolveDir();
const dataFile = path.join(dataDir, 'haribol.json');
const state = { rooms: [], bookings: [], walkins: [], advancePeriods: [], pushSubscriptions: [], meta: {} };
let loaded = false;

const newId = () => crypto.randomBytes(12).toString('hex');

function save() {
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    const tmp = `${dataFile}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state));
    fs.renameSync(tmp, dataFile);
  } catch (error) {
    console.error('Could not save data:', error.message);
  }
}

function load() {
  if (loaded) return state;
  loaded = true;
  let stored = null;
  try {
    stored = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('Saved data was unreadable, starting fresh:', error.message);
  }
  if (stored && Array.isArray(stored.rooms) && stored.rooms.length) {
    state.rooms = stored.rooms;
    state.bookings = Array.isArray(stored.bookings) ? stored.bookings : [];
    state.walkins = Array.isArray(stored.walkins) ? stored.walkins : [];
    state.advancePeriods = Array.isArray(stored.advancePeriods) ? stored.advancePeriods : [];
    state.pushSubscriptions = Array.isArray(stored.pushSubscriptions) ? stored.pushSubscriptions : [];
    state.meta = stored.meta && typeof stored.meta === 'object' ? stored.meta : {};
  } else {
    state.rooms = ROOMS.map((room) => ({ _id: newId(), housekeeping: 'ready', ...room }));
    save();
  }
  return state;
}

// Secrets generated once and kept with the data so restarts do not break sessions.
function generatedSecret() {
  if (!state.meta.jwtSecret) {
    state.meta.jwtSecret = crypto.randomBytes(32).toString('hex');
    save();
  }
  return state.meta.jwtSecret;
}

// VAPID keys for staff phone alerts. They are generated once and kept with the
// data, so phone alerts work without any manual environment setup.
function vapidKeys() {
  const saved = state.meta.vapid;
  return saved && saved.publicKey && saved.privateKey ? saved : null;
}

function rememberVapidKeys(keys) {
  state.meta.vapid = { publicKey: keys.publicKey, privateKey: keys.privateKey, createdAt: new Date().toISOString() };
  save();
  return state.meta.vapid;
}

function generatedAdminPassword() {
  if (!state.meta.adminPassword) {
    state.meta.adminPassword = crypto.randomBytes(9).toString('base64url');
    save();
    console.log(`No ADMIN_PASS configured. Generated staff password: ${state.meta.adminPassword}`);
  }
  return state.meta.adminPassword;
}

const roomSort = (a, b) => String(a.roomNo).localeCompare(String(b.roomNo), 'en', { numeric: true });
const listRooms = () => [...state.rooms].sort(roomSort);
const roomsFor = (roomNos) => state.rooms.filter((room) => roomNos.includes(room.roomNo));

function busyRoomNos(checkIn, checkOut) {
  const busy = new Set();
  for (const booking of state.bookings) {
    if (!BLOCKING.includes(booking.status)) continue;
    if (booking.checkIn < checkOut && booking.checkOut > checkIn) {
      for (const roomNo of booking.roomNos) busy.add(roomNo);
    }
  }
  // Walk-in guests pay at the desk and never make a booking, so staff mark the room
  // taken instead. Those stays hold the room exactly like a confirmed booking.
  for (const walkin of state.walkins) {
    if (walkin.status !== 'active') continue;
    if (walkin.checkIn < checkOut && walkin.checkOut > checkIn) {
      for (const roomNo of walkin.roomNos) busy.add(roomNo);
    }
  }
  return busy;
}

function advancePeriodsBetween(checkIn, checkOut) {
  return state.advancePeriods
    .filter((period) => period.start < checkOut && period.end >= checkIn)
    .sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
}

const findBookingById = (id) => state.bookings.find((booking) => booking._id === id) || null;
const findBookingByRef = (ref) => state.bookings.find((booking) => booking.ref === String(ref || '').toUpperCase().trim()) || null;

function createBooking(fields) {
  const now = new Date().toISOString();
  const booking = { _id: newId(), status: 'pending', paidAmount: 0, ...fields, createdAt: now, updatedAt: now };
  state.bookings.push(booking);
  save();
  return booking;
}

function touchBooking(booking) {
  booking.updatedAt = new Date().toISOString();
  save();
  return booking;
}

const listWalkins = () => [...state.walkins];
const activeWalkins = () => state.walkins.filter((walkin) => walkin.status === 'active');
function walkinsBetween(checkIn, checkOut) {
  return activeWalkins().filter((walkin) => walkin.checkIn < checkOut && walkin.checkOut > checkIn);
}
const findWalkinById = (id) => state.walkins.find((walkin) => walkin._id === id) || null;

function createWalkin(fields) {
  const now = new Date().toISOString();
  const walkin = { _id: newId(), status: 'active', guestName: '', phone: '', note: '', ...fields, createdAt: now, updatedAt: now };
  state.walkins.push(walkin);
  save();
  return walkin;
}

function endWalkin(id) {
  const walkin = findWalkinById(id);
  if (!walkin) return null;
  walkin.status = 'ended';
  walkin.endedAt = new Date().toISOString();
  walkin.updatedAt = walkin.endedAt;
  save();
  return walkin;
}

// The walk-in stay covering a room right now, for the staff room board.
function walkinForRoom(roomNo, date) {
  const stays = activeWalkins().filter((walkin) => walkin.roomNos.includes(roomNo));
  return stays.find((walkin) => walkin.checkIn <= date && walkin.checkOut > date)
    || [...stays].sort((a, b) => (a.checkIn < b.checkIn ? -1 : 1))[0]
    || null;
}

function setRoomStatus(roomNo, housekeeping) {
  const room = state.rooms.find((item) => item.roomNo === roomNo);
  if (!room) return null;
  room.housekeeping = housekeeping;
  save();
  return room;
}

function setRoomsStatus(roomNos, housekeeping) {
  for (const room of state.rooms) if (roomNos.includes(room.roomNo)) room.housekeeping = housekeeping;
  save();
}

function createAdvancePeriod(start, end) {
  const period = { _id: newId(), start, end, createdAt: new Date().toISOString() };
  state.advancePeriods.push(period);
  save();
  return period;
}

function findAdvancePeriod(id) {
  return state.advancePeriods.find((period) => period._id === id) || null;
}

function removeAdvancePeriod(id) {
  const index = state.advancePeriods.findIndex((period) => period._id === id);
  if (index === -1) return null;
  const [removed] = state.advancePeriods.splice(index, 1);
  save();
  return removed;
}

const listAdvancePeriods = () =>
  [...state.advancePeriods].sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));

function upsertPushSubscription(subscription) {
  const existing = state.pushSubscriptions.find((item) => item.endpoint === subscription.endpoint);
  if (existing) Object.assign(existing, subscription);
  else state.pushSubscriptions.push({ ...subscription, createdAt: new Date().toISOString() });
  save();
}

function removePushSubscription(endpoint) {
  const index = state.pushSubscriptions.findIndex((item) => item.endpoint === endpoint);
  if (index === -1) return;
  state.pushSubscriptions.splice(index, 1);
  save();
}

const listPushSubscriptions = () => [...state.pushSubscriptions];
const listBookings = () => [...state.bookings];

module.exports = {
  BLOCKING,
  dataFile,
  load,
  save,
  generatedSecret,
  generatedAdminPassword,
  vapidKeys,
  rememberVapidKeys,
  listRooms,
  roomsFor,
  busyRoomNos,
  listWalkins,
  activeWalkins,
  walkinsBetween,
  findWalkinById,
  createWalkin,
  endWalkin,
  walkinForRoom,
  advancePeriodsBetween,
  findBookingById,
  findBookingByRef,
  createBooking,
  touchBooking,
  setRoomStatus,
  setRoomsStatus,
  createAdvancePeriod,
  findAdvancePeriod,
  removeAdvancePeriod,
  listAdvancePeriods,
  upsertPushSubscription,
  removePushSubscription,
  listPushSubscriptions,
  listBookings,
};
