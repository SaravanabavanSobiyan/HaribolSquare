# Deploying Haribol Square

Deploy the guest site, staff app, and API as three projects from the same GitHub repository. The guest and staff sites must use the same API URL and the API must use persistent MongoDB so staff updates are visible to guests.

## Before using this for live bookings

The local in-memory database is only for development: bookings and staff changes disappear when the API process restarts. A live booking site needs a reachable MongoDB connection string and production credentials configured privately in the hosting dashboard; none belong in GitHub or the frontend.

Free hosting and database plans have changing quotas, sleep/cold-start behavior, storage limits, and may be intended only for prototypes or learning. Confirm the providers' current terms permit a hotel booking business and do not rely on a free plan as the only record of customer bookings. Set up verified backups before accepting real customer data. A code push by itself cannot create the database or safely invent the hotel's credentials.

## Vercel projects

Create three Vercel projects and set each project's **Root Directory**:

| Project | Root directory | Public link |
| --- | --- | --- |
| Guest booking site | `guest` | Send this link to customers |
| Staff app | `admin` | Send this link to staff to install |
| API | `server` | Set this as `VITE_API_URL` in both frontend projects |

Use the API project's deployed HTTPS URL without a trailing slash for `VITE_API_URL` in both the guest and staff projects. The frontends call the same API, so they share bookings and room status.

## Required API environment variables

Set these in the API project's Vercel environment settings before deploying:

- `MONGODB_URI`: connection string for a persistent MongoDB database
- `ADMIN_USER`: staff login username
- `ADMIN_PASS`: a strong, unique staff password
- `JWT_SECRET`: a long, random signing secret

Optional API variables include `ADVANCE_PERCENT`, `ANTHROPIC_API_KEY`, and `CLAUDE_MODEL`. Do not use the example credentials in production. The API intentionally refuses to start in production if any required setting is missing; the in-memory local database is only for local development and does not preserve bookings across restarts.

## Booking alerts

Booking alerts are sent after the booking has been saved. A WhatsApp or push delivery error is logged by the API and does not cancel the guest's booking.

### WhatsApp Cloud API

Create and get approval for a WhatsApp Business message template, then set these API environment variables:

- `WHATSAPP_ACCESS_TOKEN`: a server-only Meta Cloud API access token
- `WHATSAPP_PHONE_NUMBER_ID`: the sending WhatsApp Business phone-number ID
- `WHATSAPP_ALERT_TO`: the staff recipient's phone number, including country code
- `WHATSAPP_BOOKING_TEMPLATE`: the approved template name
- `WHATSAPP_TEMPLATE_LANGUAGE`: the approved template language code (defaults to `en_US`)
- `WHATSAPP_GRAPH_API_VERSION`: the supported Graph API version (defaults to `v23.0`)

The template must contain exactly 11 text placeholders in this order: booking reference, guest name, phone, email, address, room/bungalow details, check-in date/time, check-out date/time, guest count, total price, and advance/payment status. For example, the body can use `Booking {{1}}`, `Guest: {{2}}`, `Phone: {{3}}`, `Email: {{4}}`, `Address: {{5}}`, `Stay: {{6}}`, `Check-in: {{7}}`, `Check-out: {{8}}`, `Guests: {{9}}`, `Total: {{10}}`, and `Payment: {{11}}`. Set `WHATSAPP_ALERT_TO` to the staff phone that should receive alerts; it is not inferred from the public hotel contact number. Keep the token secret and never add it to either frontend project.

### Staff phone push notifications

Generate a VAPID key pair in the `server` directory with `npx web-push generate-vapid-keys`. Set the output values as `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` in the API environment, and set `VAPID_SUBJECT` to a contact URI such as `mailto:admin@example.com`. Keep the private key only in the API environment. The staff app reads the public key from an authenticated API endpoint.

After deploying the API and staff app over HTTPS, sign in on each office phone, then choose **Enable phone alerts** and allow notifications. On iPhone, install the staff app to the Home Screen first, then open it and enable alerts. Each phone must opt in separately; the dashboard indicates whether the required WhatsApp and push settings are configured. Push delivery requires the phone to remain subscribed and its browser/OS to permit notifications.

## Installing the staff app

Open the deployed **staff app** link on the office phone over HTTPS and sign in:

- **Android:** open the link in Chrome, then choose **Install app** (or **Add to Home screen**) in the browser menu. The staff dashboard also shows an **Install app** button when Chrome offers installation.
- **iPhone:** open the link in Safari, tap **Share**, then **Add to Home Screen**.

Staff actions and room-status changes appear in the guest availability results on the next refresh (up to about 15 seconds). The staff dashboard refreshes its booking and room data about every 10 seconds.

In the staff app, use **Advance dates** to mark inclusive date ranges when an advance must be paid before confirmation. Booking requests for other dates can be approved without upfront payment, but still remain pending until staff approve them.
