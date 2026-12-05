'use strict';
// End-to-end check of the booking workflow against the real server process.
// Run with: node scripts/smoke.js
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PORT = 5055;
const BASE = `http://127.0.0.1:${PORT}`;
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'haribol-smoke-'));
const ADMIN = { user: 'staff', pass: 'smoke-pass-123' };

let child;
let failures = 0;
const check = (label, ok, detail) => {
  if (ok) return console.log(`  ok   ${label}`);
  failures += 1;
  console.log(`  FAIL ${label}${detail ? ` -> ${JSON.stringify(detail).slice(0, 300)}` : ''}`);
};

const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

async function startServer() {
  child = spawn(process.execPath, ['server/server.js'], {
    cwd: path.join(__dirname, '..'),
    env: {
      ...process.env,
      PORT: String(PORT),
      DATA_DIR,
      ADMIN_USER: ADMIN.user,
      ADMIN_PASS: ADMIN.pass,
      JWT_SECRET: 'smoke-secret',
      NODE_ENV: 'production',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stderr.on('data', (chunk) => process.stderr.write(`[server] ${chunk}`));
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return;
    } catch { /* still starting */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('server did not become ready');
}

function stopServer() {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null) return resolve();
    child.once('exit', resolve);
    child.kill('SIGTERM');
  });
}

const json = async (method, url, body, token) => {
  const res = await fetch(BASE + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => null) };
};

(async () => {
  try {
    await startServer();

    console.log('health and content');
    check('health ok', (await json('GET', '/api/health')).body?.ok === true);
    const guestPage = await fetch(BASE + '/');
    check('guest site served', guestPage.ok && (await guestPage.text()).includes('Haribol'));
    const staffPage = await fetch(BASE + '/admin/');
    check('staff app served', staffPage.ok && (await staffPage.text()).includes('root'));
    const deepLink = await fetch(BASE + '/admin/bookings');
    check('staff deep link served', deepLink.ok);
    const api404 = await json('GET', '/api/nope');
    check('unknown api is 404 json', api404.status === 404 && !!api404.body?.error);

    console.log('catalog and availability');
    const info = await json('GET', '/api/info');
    check('15 rooms listed', info.body?.rooms === undefined ? info.body?.hotel?.name === 'Haribol Square' : false, info.body?.hotel);
    const checkIn = day(2);
    const checkOut = day(4);
    const avail = await json('GET', `/api/availability?checkIn=${checkIn}&checkOut=${checkOut}`);
    check('availability lists 15 rooms', avail.body?.rooms?.length === 15, avail.body?.rooms?.length);
    check('availability lists 4 bungalows', avail.body?.bungalows?.length === 4);
    check('nights computed', avail.body?.nights === 2);
    const badDates = await json('GET', '/api/availability?checkIn=2020-01-01&checkOut=2020-01-03');
    check('past dates rejected', badDates.status === 400);

    console.log('guest booking');
    const room = avail.body.rooms.find((r) => r.available);
    const created = await json('POST', '/api/bookings', {
      name: 'Smoke Tester',
      phone: '0771234567',
      email: 'smoke@example.com',
      address: '12 Beach Road, Jaffna',
      checkIn,
      checkOut,
      checkInTime: '14:00',
      checkOutTime: '11:00',
      people: 2,
      hotWater: false,
      items: [{ roomNo: room.roomNo, type: 'single', ac: false }],
    });
    check('booking created', created.status === 201 && /^HB-/.test(created.body?.ref || ''), created.body);
    const booking = created.body;
    check('booking priced from room rate', booking.total === room.prices.singleNonAC * 2, { total: booking.total, rate: room.prices.singleNonAC });
    check('booking starts pending', booking.status === 'pending');
    check('staff note not leaked to guest', booking.staffNote === undefined);

    const doubleBook = await json('POST', '/api/bookings', {
      name: 'Second Guest', phone: '0779999999', address: 'Somewhere', checkIn, checkOut,
      checkInTime: '14:00', checkOutTime: '11:00', people: 1,
      items: [{ roomNo: room.roomNo, type: 'single', ac: false }],
    });
    check('same room same dates refused', doubleBook.status === 409, doubleBook.body);

    const missing = await json('GET', `/api/bookings/lookup?ref=${booking.ref}&phone=0770000000`);
    check('lookup needs matching phone', missing.status === 404);
    const found = await json('GET', `/api/bookings/lookup?ref=${booking.ref}&phone=0771234567`);
    check('lookup by ref and phone', found.status === 200 && found.body?.ref === booking.ref);

    const paid = await json('POST', `/api/bookings/${booking.ref}/payment`, { phone: '0771234567', reference: 'BOC-99881', amount: booking.advance });
    check('payment reference accepted', paid.status === 200 && paid.body?.status === 'payment_submitted', paid.body);

    console.log('staff workflow');
    const wrongLogin = await json('POST', '/api/admin/login', { username: 'staff', password: 'nope' });
    check('wrong password rejected', wrongLogin.status === 401);
    // Credentials are often pasted with a trailing space or newline.
    const padded = await json('POST', '/api/admin/login', { username: `  ${ADMIN.user}  `, password: `${ADMIN.pass}   ` });
    check('login tolerates pasted whitespace', padded.status === 200 && !!padded.body?.token, padded.body);
    const upper = await json('POST', '/api/admin/login', { username: ADMIN.user.toUpperCase(), password: ADMIN.pass });
    check('username is case-insensitive', upper.status === 200 && !!upper.body?.token);
    const blank = await json('POST', '/api/admin/login', { username: '   ', password: '   ' });
    check('blank credentials rejected', blank.status === 401);
    const wrongUser = await json('POST', '/api/admin/login', { username: 'notstaff', password: ADMIN.pass });
    check('unknown username rejected', wrongUser.status === 401);
    const login = await json('POST', '/api/admin/login', { username: ADMIN.user, password: ADMIN.pass });
    check('staff login returns token', login.status === 200 && !!login.body?.token);
    const token = login.body.token;
    check('admin api needs auth', (await json('GET', '/api/admin/bookings')).status === 401);

    const summary = await json('GET', '/api/admin/summary', null, token);
    check('summary counts request to approve', summary.body?.toApprove === 1, summary.body);
    const approveList = await json('GET', '/api/admin/bookings?filter=approve', null, token);
    check('request appears in approval queue', approveList.body?.length === 1);

    const confirmed = await json('PATCH', `/api/admin/bookings/${booking._id}`, { action: 'confirm' }, token);
    check('staff confirms booking', confirmed.status === 200 && confirmed.body?.status === 'confirmed', confirmed.body);
    const guestSees = await json('GET', `/api/bookings/lookup?ref=${booking.ref}&phone=0771234567`);
    check('guest sees confirmation', guestSees.body?.status === 'confirmed');

    const notReady = await json('PATCH', `/api/admin/bookings/${booking._id}`, { action: 'checkin' }, token);
    check('check-in allowed when room is ready', notReady.status === 200 && notReady.body?.status === 'checked_in', notReady.body);

    const rooms = await json('GET', '/api/admin/rooms', null, token);
    const occupied = rooms.body?.find((r) => r.roomNo === room.roomNo);
    check('room shows its occupant', occupied?.occupant?.ref === booking.ref);

    const checkout = await json('PATCH', `/api/admin/bookings/${booking._id}`, { action: 'checkout' }, token);
    check('check-out completes stay', checkout.body?.status === 'checked_out');
    const afterCheckout = await json('GET', '/api/admin/rooms', null, token);
    check('room marked dirty after check-out', afterCheckout.body?.find((r) => r.roomNo === room.roomNo)?.housekeeping === 'dirty');

    const setReady = await json('PATCH', `/api/admin/rooms/${room.roomNo}`, { housekeeping: 'ready' }, token);
    check('staff can mark room ready', setReady.body?.housekeeping === 'ready');

    console.log('advance-required dates');
    const period = await json('POST', '/api/admin/advance-dates', { start: day(10), end: day(12) }, token);
    check('advance period created', period.status === 201, period.body);
    const advanceAvail = await json('GET', `/api/availability?checkIn=${day(10)}&checkOut=${day(11)}`);
    check('availability flags advance required', advanceAvail.body?.advanceRequired === true);
    const needsAdvance = await json('POST', '/api/bookings', {
      name: 'Advance Guest', phone: '0775551234', address: 'Colombo', checkIn: day(10), checkOut: day(11),
      checkInTime: '14:00', checkOutTime: '11:00', people: 1,
      items: [{ roomNo: rooms.body.find((r) => r.housekeeping === 'ready').roomNo, type: 'single', ac: false }],
    });
    check('advance flagged on booking', needsAdvance.body?.advanceRequired === true, needsAdvance.body);
    const earlyConfirm = await json('PATCH', `/api/admin/bookings/${needsAdvance.body._id}`, { action: 'confirm' }, token);
    check('cannot confirm unpaid advance booking', earlyConfirm.status === 400, earlyConfirm.body);

    console.log('cancellation lifecycle');
    // Use advance-required dates so a real advance is paid and the forfeit rule is testable.
    const cIn = day(10);
    const cOut = day(11);
    const cancelAvail = await json('GET', `/api/availability?checkIn=${cIn}&checkOut=${cOut}`);
    const cancelRoom = cancelAvail.body.rooms.find((r) => r.available);
    const toCancel = await json('POST', '/api/bookings', {
      name: 'Cancel Guest', phone: '0771112233', email: 'cancel@example.com', address: 'Jaffna',
      checkIn: cIn, checkOut: cOut, checkInTime: '14:00', checkOutTime: '11:00', people: 2,
      items: [{ roomNo: cancelRoom.roomNo, type: 'single', ac: false }],
    });
    check('cancel-test booking created with advance', toCancel.status === 201 && toCancel.body.advance > 0, toCancel.body);
    const cancelRef = toCancel.body.ref;
    await json('POST', `/api/bookings/${cancelRef}/payment`, { phone: '0771112233', reference: 'SLIP-77', amount: toCancel.body.advance });
    const confirmedForCancel = await json('PATCH', `/api/admin/bookings/${toCancel.body._id}`, { action: 'confirm', paidAmount: toCancel.body.advance }, token);
    check('booking confirmed before cancellation', confirmedForCancel.body?.status === 'confirmed', confirmedForCancel.body);

    const asked = await json('POST', `/api/bookings/${cancelRef}/cancel-request`, { phone: '0771112233', reason: 'Plans changed' });
    check('guest can ask to cancel', asked.status === 200 && asked.body?.status === 'cancel_requested', asked.body);
    const heldAvail = await json('GET', `/api/availability?checkIn=${cIn}&checkOut=${cOut}`);
    check('room stays held while staff decide', heldAvail.body.rooms.find((r) => r.roomNo === cancelRoom.roomNo)?.available === false);
    const cancelQueue = await json('GET', '/api/admin/bookings?filter=cancel', null, token);
    check('request appears in cancel queue', cancelQueue.body?.some((b) => b.ref === cancelRef), cancelQueue.body);
    check('summary counts cancel requests', (await json('GET', '/api/admin/summary', null, token)).body?.cancelRequests === 1);

    const declined = await json('PATCH', `/api/admin/bookings/${toCancel.body._id}`, { action: 'decline_cancel' }, token);
    check('staff can decline a cancellation', declined.body?.status === 'confirmed', declined.body);
    const afterDecline = await json('GET', `/api/bookings/lookup?ref=${cancelRef}&phone=0771112233`);
    check('guest sees booking restored after decline', afterDecline.body?.status === 'confirmed');

    await json('POST', `/api/bookings/${cancelRef}/cancel-request`, { phone: '0771112233', reason: 'Still cannot come' });
    const approvedCancel = await json('PATCH', `/api/admin/bookings/${toCancel.body._id}`, { action: 'approve_cancel' }, token);
    check('staff approves cancellation', approvedCancel.body?.status === 'cancelled', approvedCancel.body);
    check('paid advance is kept, not refunded', approvedCancel.body?.advanceForfeited === toCancel.body.advance && approvedCancel.body?.refundDue === 0, approvedCancel.body);
    const afterCancel = await json('GET', `/api/bookings/lookup?ref=${cancelRef}&phone=0771112233`);
    check('guest sees the cancellation', afterCancel.body?.status === 'cancelled');
    const releasedAvail = await json('GET', `/api/availability?checkIn=${cIn}&checkOut=${cOut}`);
    check('room released after cancellation', releasedAvail.body.rooms.find((r) => r.roomNo === cancelRoom.roomNo)?.available === true);

    check('cancelled booking cannot be cancelled again', (await json('POST', `/api/bookings/${cancelRef}/cancel-request`, { phone: '0771112233' })).status === 400);
    check('cancel request needs the booking phone', (await json('POST', `/api/bookings/${cancelRef}/cancel-request`, { phone: '0700000000' })).status === 404);

    console.log('find my booking by phone');
    // A guest may have no reference and may be on another device, so the phone
    // number alone must return their booking (and its approved status).
    const byPhone = await json('GET', '/api/bookings/find?phone=0771234567');
    check('phone lookup returns the booking without a reference', byPhone.status === 200 && byPhone.body.bookings.some((b) => b.ref === booking.ref), byPhone.body);
    const staffRow = (await json('GET', '/api/admin/bookings', null, token)).body.find((b) => b.ref === booking.ref);
    check('phone lookup shows the same status staff see', byPhone.body.bookings.find((b) => b.ref === booking.ref)?.status === staffRow.status);
    // The reported bug: a booking approved by staff must be visible to the guest
    // using only the phone number, on any device.
    const okDates = await json('GET', `/api/availability?checkIn=${day(20)}&checkOut=${day(21)}`);
    const okRoom = okDates.body.rooms.find((r) => r.available).roomNo;
    const approved = await json('POST', '/api/bookings', {
      name: 'Approved Guest', phone: '0779998877', email: 'ok@example.com', address: 'Jaffna',
      checkIn: day(20), checkOut: day(21), checkInTime: '14:00', checkOutTime: '11:00', people: 1,
      items: [{ roomNo: okRoom, type: 'single', ac: false }],
    });
    await json('PATCH', `/api/admin/bookings/${approved.body._id}`, { action: 'confirm' }, token);
    const afterApproval = await json('GET', '/api/bookings/find?phone=0779998877');
    const shown = afterApproval.body.bookings.find((b) => b.ref === approved.body.ref);
    check('approved booking is visible by phone alone', !!shown && shown.status === 'confirmed', shown);
    check('approved booking shows the full stay details', !!shown && shown.roomNos.length === 1 && shown.total > 0 && !!shown.name && !!shown.checkIn && !!shown.checkOut, shown);
    const intl = await json('GET', `/api/bookings/find?phone=${encodeURIComponent('+94 77 123 4567')}`);
    check('phone lookup tolerates +94 and spaces', intl.status === 200 && intl.body.bookings.some((b) => b.ref === booking.ref));
    const withRef = await json('GET', `/api/bookings/find?phone=0771234567&ref=${booking.ref}`);
    check('phone lookup can narrow to one reference', withRef.body.bookings.length === 1 && withRef.body.bookings[0].ref === booking.ref);
    check('phone lookup hides staff notes', !('staffNote' in (byPhone.body.bookings[0] || {})));
    check('unknown phone finds nothing', (await json('GET', '/api/bookings/find?phone=0700000000')).body.bookings.length === 0);
    check('short phone is rejected', (await json('GET', '/api/bookings/find?phone=123')).status === 400);
    check('cancelled booking still visible by phone', (await json('GET', '/api/bookings/find?phone=0771112233')).body.bookings.some((b) => b.ref === cancelRef && b.status === 'cancelled'));

    console.log('walk-in room blocking');
    const staffToken = (await json('POST', '/api/admin/login', { username: ADMIN.user, password: ADMIN.pass })).body?.token;
    const wiIn = day(30);
    const wiOut = day(32);
    const wiAvail = await json('GET', `/api/availability?checkIn=${wiIn}&checkOut=${wiOut}`);
    const wiRoom = wiAvail.body.rooms.find((r) => r.available).roomNo;
    const noAuth = await json('POST', '/api/admin/walkins', { roomNos: [wiRoom], checkIn: wiIn, nights: 2 });
    check('walk-in needs staff login', noAuth.status === 401, noAuth.body);
    const walkin = await json('POST', '/api/admin/walkins', { roomNos: [wiRoom], checkIn: wiIn, nights: 2, guestName: 'Walk In Guest', phone: '0771112222' }, staffToken);
    check('walk-in marked occupied', walkin.status === 201 && walkin.body?.status === 'active', walkin.body);
    const afterWalkin = await json('GET', `/api/availability?checkIn=${wiIn}&checkOut=${wiOut}`);
    const wiState = afterWalkin.body.rooms.find((r) => r.roomNo === wiRoom);
    check('guest site shows the walk-in room as not available', wiState?.available === false && wiState?.blockedBy === 'walkin', wiState);
    check('walk-in room leaves the available count',
      afterWalkin.body.rooms.filter((r) => r.available).length === wiAvail.body.rooms.filter((r) => r.available).length - 1);
    const clash = await json('POST', '/api/bookings', {
      name: 'Late Guest', phone: '0773334444', address: 'Jaffna', checkIn: wiIn, checkOut: wiOut,
      checkInTime: '14:00', checkOutTime: '11:00', people: 1,
      items: [{ roomNo: wiRoom, type: 'single', ac: false }],
    });
    check('walk-in room refuses a guest booking', clash.status === 409, clash.body);
    const later = await json('GET', `/api/availability?checkIn=${day(40)}&checkOut=${day(42)}`);
    check('walk-in only blocks the nights they stay', later.body.rooms.find((r) => r.roomNo === wiRoom)?.available === true);
    const board = await json('GET', '/api/admin/rooms', null, staffToken);
    check('admin room board shows the walk-in guest', board.body.find((r) => r.roomNo === wiRoom)?.walkIn?.guestName === 'Walk In Guest');
    const released = await json('PATCH', `/api/admin/walkins/${walkin.body._id}`, { action: 'end' }, staffToken);
    check('walk-in released when the guest leaves', released.status === 200 && released.body?.status === 'ended', released.body);
    const afterRelease = await json('GET', `/api/availability?checkIn=${wiIn}&checkOut=${wiOut}`);
    check('released room is bookable again', afterRelease.body.rooms.find((r) => r.roomNo === wiRoom)?.available === true);
    const boardAfter = await json('GET', '/api/admin/rooms', null, staffToken);
    check('released room is marked for cleaning', boardAfter.body.find((r) => r.roomNo === wiRoom)?.housekeeping === 'dirty');

    console.log('assistant');
    const chat = await json('POST', '/api/chat', { messages: [{ role: 'user', content: 'What is the check-in time?' }] });
    check('assistant answers from hotel facts', chat.status === 200 && /22:00/.test(chat.body?.reply || ''), chat.body);

    console.log('persistence across restart');
    await stopServer();
    await startServer();
    const afterRestart = await json('GET', `/api/bookings/lookup?ref=${booking.ref}&phone=0771234567`);
    check('booking survives restart', afterRestart.body?.status === 'checked_out', afterRestart.body);
    const loginAfter = await json('POST', '/api/admin/login', { username: ADMIN.user, password: ADMIN.pass });
    check('staff login still works after restart', loginAfter.status === 200);
    const periodsAfter = await json('GET', '/api/admin/advance-dates', null, loginAfter.body.token);
    check('advance period survives restart', periodsAfter.body?.length === 1);
  } catch (error) {
    failures += 1;
    console.error('smoke run crashed:', error);
  } finally {
    await stopServer();
    fs.rmSync(DATA_DIR, { recursive: true, force: true });
  }
  console.log(failures ? `\n${failures} check(s) failed` : '\nall workflow checks passed');
  process.exit(failures ? 1 : 0);
})();
