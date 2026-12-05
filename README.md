# CIPASO website

Multi-page restaurant website with online pre-order, table reservation, bank-transfer payment with receipt upload, unforgeable confirmation codes, and a staff dashboard. Node.js + Express backend, **MySQL** database.

## What the customer does

1. Opens **Menu**, picks an arrival date and time, adds food (only dishes served at that time can be added, for example breakfast items are blocked at 1 pm).
2. **Checkout**: name, phone, eat in or take away, optional table reservation.
3. **Pay & track**: sees your bank account and the exact amount, transfers, uploads the receipt.
4. You check the receipt in the dashboard and press **Confirm payment**.
5. The customer's page now shows a confirmation code such as `CP-7K2M-X9QF`. They show it on arrival; you can verify it in the dashboard (**Verify code**). Codes are signed with a secret stored in your database, so a made-up code fails verification.

## Opening intro

When someone first opens the site, a centered panel with a plate in the middle with cutlery gently fading in and out around it (no spinning) plays for 8 seconds, says "Welcome to CIPASO", then fades away on its own. It plays once per visit (not on every page click), and visitors can press **Skip**.

- Change the length: `DURATION_MS` at the top of `public/js/intro.js` (8000 = 8 seconds).
- Watch it again while testing: add `?intro=1` to the address, e.g. `index.html?intro=1`.
- Turn it off: remove the two `intro` lines in the `<head>` of each page.

## Quick look with VS Code Live Server (no setup, no database)

1. Open the `cipaso` folder in VS Code.
2. Right-click `public/index.html` and choose **Open with Live Server**.

That's it. With no backend running, the site automatically switches to **preview mode**: the whole flow works (menu, pre-order, payment page, receipt upload, confirmation code) and the staff dashboard is at `public/admin.html` (preview password: `admin1234`). A small "Preview mode" badge shows at the bottom-left so you always know.

Preview mode limits, so you aren't surprised:
- Data is saved in **your browser only**. Another phone or browser sees a fresh, empty site, and clearing browser data wipes it. To reset it yourself, run `CP_resetPreview()` in the browser console.
- Customer and admin must use the **same browser** to see each other's actions (open the dashboard in a second tab).
- It is for looking and testing, not for real customers. There is no real security in preview mode.
- Uploaded photos are shrunk to fit browser storage.

When you are ready for real orders, use the setup below. The same pages then talk to the real backend and the badge disappears.

## Temporary Render preview (no MySQL purchase yet)

For a client-facing preview only, Render can serve the website without starting MySQL. The existing browser-side `public/js/mock-api.js` automatically switches the site to demo mode when the API is unavailable. Demo actions are stored in each visitor\'s own browser and are not shared with other visitors. This is not suitable for real orders or payments.

In your Render Web Service, open **Environment** and add:

```text
PREVIEW_MODE=true
```

Keep the service build command as `npm install` and the start command as `npm start`. Save the environment variable and redeploy. No MySQL host, username, password, or database is needed for this temporary preview.

The demo dashboard password is `admin1234` (preview only). Do not use this mode for real customers: demo data is browser-local, uploads are not stored centrally, and the demo admin is not secure. When the client approves the project, set `PREVIEW_MODE=false` (or remove it), configure a real hosted MySQL database and strong `ADMIN_PASSWORD`, then redeploy.

## Setup (real backend with MySQL)

### 1. Install Node.js 20 or newer
From nodejs.org.

### 2. Create the MySQL database
Any MySQL 5.7+, MySQL 8 or MariaDB works. Using **phpMyAdmin** (XAMPP, cPanel, etc.): create a new database called `cipaso` with collation `utf8mb4_unicode_ci`.

Or from the MySQL command line:

```sql
CREATE DATABASE cipaso CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'cipaso'@'localhost' IDENTIFIED BY 'a-strong-password';
GRANT ALL ON cipaso.* TO 'cipaso'@'localhost';
```

You do **not** need to create tables. The server creates them from `schema.sql` on first start and adds a starter menu.

### 3. Configure
Copy `.env.example` to `.env` and fill in your MySQL details and a strong `ADMIN_PASSWORD`.
(XAMPP default: `DB_USER=root`, empty `DB_PASSWORD`.)

### 4. Run
```
npm install
npm start
```
Website: http://localhost:3000  ·  Staff dashboard: http://localhost:3000/admin  (or `/admin.html`)

## Things to replace before going live

Everything below is editable from the **/admin** dashboard, no code needed.

| What | Where | Current value |
|---|---|---|
| Bank account customers pay into | Settings → Bank account | **Sample placeholder. Orders cannot be paid until you change it.** |
| Manager / Secretary / support numbers | Settings → Help page contacts | Fake numbers `0800 000 000X` |
| Menu, prices, photos | Menu tab | Sample dishes and prices |
| Gallery and slideshow photos | Photos tab | Pictures hosted on media.dineazi.com |
| Opening hours | Settings | 8:00 AM to 9:00 PM |
| About page story | `public/about.html` | Placeholder paragraph |
| Starter data used by preview mode | `seed/seed.js`, then run `node scripts/build-seed.js` | Same sample menu as above |
| Admin password | `.env` → `ADMIN_PASSWORD` | Must be set |

**About the photos:** the sample photos are linked directly from Dineazi's servers, as you asked, so the site looks complete for now. They belong to other restaurants and could disappear at any time. Replace them with CIPASO's own photos from the Photos and Menu tabs (uploads are stored in your database).

## What is stored in MySQL

| Table | Contents |
|---|---|
| `orders`, `order_items`, `order_history` | Every order, what was ordered (name and price copied at order time), and its status trail |
| `receipts` | The uploaded payment receipt files |
| `menu_items`, `categories`, `gallery`, `uploads` | Menu, categories, photos and uploaded images |
| `settings`, `meta` | Restaurant info, bank details, contacts, and the secret used to sign confirmation codes |

Because receipts and photos live in the database, a single database backup (or `mysqldump`) is a full backup of the business data. Keep the `meta` table: if the signing secret is lost, old confirmation codes stop verifying.

## Hosting
You need a host that runs **Node.js** (a VPS, Render, Railway, or cPanel with "Setup Node.js App") plus a MySQL database. Plain PHP-only shared hosting will not run this. Set the same variables from `.env.example` in the host's environment settings (or `DATABASE_URL` if the host gives you a single connection string). Put the site behind HTTPS.

## Good to know
- Staff sign-ins are kept in memory, so restarting the server signs you out.
- Only confirm an order after the money is in your bank account. A receipt screenshot can be edited, and there is no automatic bank check.
- Orders are rate-limited per IP, and receipts must be real JPG, PNG, WebP or PDF files up to 5 MB.
- Customers find their order with the reference plus their phone number; the reference alone shows nothing.
