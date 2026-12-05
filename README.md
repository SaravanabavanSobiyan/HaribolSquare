# Haribol Square - Room Booking

One Node app that serves the guest website, the staff app and the API:

| URL      | What it is                                        |
|----------|---------------------------------------------------|
| `/`      | Guest website (React + Vite) - browse, book, pay   |
| `/admin` | Staff app (React + Vite, installable on a phone)   |
| `/api`   | Express API                                        |

Source layout: `server/` (API + data store), `guest/`, `admin/` (the two frontends).
The frontends are built into `server/public`, so a single process serves everything.

## Run locally
```bash
npm install      # also installs guest/ and admin/ dependencies
npm run build    # builds both frontends into server/public
npm start        # http://localhost:3000  (staff app at /admin)
```

## Data
Bookings, rooms and busy-date settings are stored in one JSON file written atomically to
`DATA_DIR` (defaults to `/data` when a disk is mounted, otherwise the system temp folder).
Staff login defaults to `haribol` / `Haribol@Square2026` - set `ADMIN_USER`, `ADMIN_PASS`
and `JWT_SECRET` in the environment for a real deployment.

See `server/.env.example` for every optional setting (WhatsApp alerts, staff push
notifications, AI assistant).

## Guest flow
1. Pick dates - availability, nights and the advance rule come from the API.
2. Choose single/family, A/C or Non A/C rooms, or a whole bungalow.
3. Submit the request and get a booking reference (`HB-XXXXXX`).
4. If staff marked those dates as advance-required, pay to the BOC account shown and submit
   the payment reference.
5. Track the request under "My booking" with the reference and phone number.

## Staff flow
Sign in at `/admin` to approve or reject requests (advance-required dates cannot be
confirmed without a verified advance), check guests in and out, set rooms to
ready/dirty/maintenance, and mark date ranges that need an advance.

## Notes
- Bookings are accepted for the next 3 months, minimum one night, check-in from 22:00.
- Overlapping bookings for the same room are refused, and confirmed bookings are
  re-checked for clashes before approval.
