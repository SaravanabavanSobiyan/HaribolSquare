# Haribol Square - Room Booking (MERN)

Three separate projects, deploy each one to Vercel as its own project:

| Folder   | What it is                          | Vercel root directory |
|----------|-------------------------------------|-----------------------|
| `server/`| Express + MongoDB API               | `server`              |
| `guest/` | Guest website (React + Vite)        | `guest`               |
| `admin/` | Staff site (React + Vite)           | `admin`               |

## 1. Run locally
1. Create a free MongoDB Atlas database and copy its connection string.
2. `cd server && cp .env.example .env` then fill in `MONGODB_URI`, `JWT_SECRET`, `ADMIN_USER`, `ADMIN_PASS`. Run `npm install && npm start`.
   The 15 rooms are added to the database automatically the first time.
3. `cd guest && npm install && npm run dev` opens http://localhost:5173
4. `cd admin && npm install && npm run dev` opens http://localhost:5174

## 2. Deploy to Vercel
1. Deploy `server` first. Add the env variables from `.env.example` in Vercel. Note its URL.
2. Deploy `guest` and `admin`. In each, set `VITE_API_URL` to the server URL (no trailing slash).

## 3. How it works
**Guest (no login):** choose check-in/out dates (next 3 months) -> live availability (refreshes every 15 s) -> pick rooms (Single/Family, A/C or Non A/C) or a whole bungalow -> enter name, contact number, address, number of people, check-in/out time, hot water -> booking reference. Guest pays the advance to BOC 7471119 (S Thavarajah) and enters the payment reference. Guests can check status any time with reference + phone. WhatsApp and Call buttons are on every page. The AI assistant answers questions using the real rates and live booked dates.

**Admin (one fixed username/password in `.env`):**
- *To approve*: see the guest's payment reference, enter the advance received, press "Payment checked, confirm" (or Reject).
- *Arrivals / In house*: Check in (blocked if the room is not clean and ready), Check out.
- Check out marks the rooms **Needs cleaning**. In *Rooms*, press "Mark cleaned, ready" when housekeeping is done. Rooms can also be put in Maintenance (guests then cannot book them).
- Dates are blocked for a booking as soon as it is requested; Reject/Cancel frees them.

## 4. Settings you may want to change
- `ADVANCE_PERCENT` (default 50): the suggested advance shown to guests. The rate card does not state one, so set your own.
- Hot water is charged Rs 500 per room per day (Note 3).
- `ANTHROPIC_API_KEY`: turns on the AI assistant. Without it, a simple built-in FAQ replies instead.
- Rate card, notes, bungalow packages, address and phones are in `server/data.js` (copied exactly from your files). The rate card, food menu and vision/mission are shown as your original photos in `guest/public/images/`.
