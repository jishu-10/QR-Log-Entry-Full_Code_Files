# QR-Based Digital ID & Entry Logger

This repository contains a complete QR-powered digital ID and entry logger for the AntBox assignment. The scanner and admin frontend are now hosted as a static GitHub Pages site, while Google Apps Script remains the backend API that uses Google Sheets as the database and Google Drive for QR storage.

## What Is Included

- A GitHub Pages scanner web app built with HTML, CSS, and JavaScript
- A GitHub Pages admin system gated by an Apps Script `ADMIN_ACCESS_KEY`
- Dedicated admin pages for setup/onboarding, user moderation, and reports
- A QR onboarding flow that generates unique IDs and saves QR images to Google Drive
- Validation and attendance logging in Google Sheets
- IN/OUT smart entry logic with duplicate-scan prevention
- Audit logging for invalid or rejected scans
- HMAC-signed QR payloads for new IDs, with nonce-backed issued-payload checks
- Admin session tokens so the browser does not resend the access key on every admin request
- Cached scan lookups for user records and last scan state
- Admin moderation, daily/weekly reports, and optional geolocation radius validation
- Documentation that maps every assignment requirement to the implementation

## Repository Structure

```text
.
|-- README.md
|-- admin.html
|-- index.html
|-- reports.html
|-- users.html
|-- clasp.json.example
|-- assets
|   |-- css
|   |   `-- admin-theme.css
|   `-- js
|       |-- admin-auth.js
|       |-- admin-page.js
|       |-- api-client.js
|       |-- reports-page.js
|       |-- runtime-config.js
|       |-- scanner-page.js
|       `-- user-moderation-page.js
|-- docs
|   |-- architecture.md
|   |-- assignment-mapping.md
|   `-- submission-checklist.md
`-- gas
    |-- Api.gs
    |-- CacheScanService.gs
    |-- Code.gs
    |-- ConcurrencyService.gs
    |-- Config.gs
    |-- Database.gs
    |-- QrService.gs
    |-- ScanService.gs
    |-- Setup.gs
    `-- appsscript.json
```

## Core Workflow

1. Set `ADMIN_ACCESS_KEY` in Apps Script Script Properties.
2. Open `admin.html` on GitHub Pages, unlock it with that key, and run `Bootstrap Project` to create the Google Sheet and Drive folder.
3. The admin page exchanges the key for a temporary session token.
4. Paste a CSV list of users in the main admin page or user moderation page and generate unique IDs plus signed QR images.
5. The script stores user records in the `Users` sheet and QR image files in Drive.
6. Use `users.html` for filtered user searches and bulk QR enable, disable, or removal.
7. Use `reports.html` for overall, per-user, or filter-based attendance reports with CSV export.
8. Open `index.html` on GitHub Pages on a phone or laptop and scan real QR codes using the device camera.
9. The frontend sends scanned data through the proxy endpoint configured in `assets/js/runtime-config.js`.
10. The backend validates the QR signature and stored payload, optional geolocation, toggles `IN`/`OUT`, prevents rapid duplicate scans, and appends clean logs to Google Sheets.

## Google Sheet Design

The project creates four sheets automatically:

- `Users`: master user database and issued QR payloads
- `Scan_State`: last known status per user for fast IN/OUT detection
- `Entry_Log`: valid chronological attendance log
- `Audit_Log`: invalid, duplicate, or rejected scan attempts

## Backend Deployment

### Option 1: Use `clasp`

1. Create a standalone Google Apps Script project.
2. Copy `clasp.json.example` to `.clasp.json`.
3. Replace `PASTE_YOUR_SCRIPT_ID` with your Apps Script project ID.
4. Run `clasp push`.
5. Deploy as a web app with access set to `Anyone`.
6. In `Project Settings -> Script Properties`, add `ADMIN_ACCESS_KEY` with a strong private value.

### Option 2: Manual Copy

1. Create a standalone Apps Script project.
2. Copy every file from the `gas/` folder into Apps Script.
3. Save the project and deploy it as a web app with access set to `Anyone`.
4. In `Project Settings -> Script Properties`, add `ADMIN_ACCESS_KEY` with a strong private value.

## Frontend Hosting

The frontend is wired to the proxy URL in [assets/js/runtime-config.js](assets/js/runtime-config.js):

```text
https://project-ya9xq.vercel.app/api/proxy
```

The proxy forwards requests to the Apps Script web app and adds browser-safe CORS headers for GitHub Pages.

To publish the frontend:

1. Push this repo to GitHub.
2. In GitHub, open `Settings -> Pages`.
3. Set the source to `Deploy from a branch`.
4. Choose your main branch and the `/ (root)` folder.
5. Save.

Your GitHub Pages URLs will be:

- Scanner: `https://<username>.github.io/<repo>/`
- Admin: `https://<username>.github.io/<repo>/admin.html`
- User moderation: `https://<username>.github.io/<repo>/users.html`
- Reports: `https://<username>.github.io/<repo>/reports.html`

## First Run

1. Set `ADMIN_ACCESS_KEY` in Apps Script Script Properties.
2. Open `admin.html` on GitHub Pages.
3. Enter the Admin Access Key.
4. Click `Bootstrap Project`.
5. Paste users as CSV:

```text
name,email
Alice Johnson,alice@example.com
Bob Shah,bob@example.com
```

6. Click `Generate QR IDs`.
7. Open `index.html` on GitHub Pages to use the scanner.

## Admin Protection

GitHub Pages serves static files publicly, so the HTML file itself cannot be server-side hidden there. This project protects the admin system by gating the admin UI, requiring `ADMIN_ACCESS_KEY` at login, and then using a short-lived admin session token for setup, user generation, moderation, reports, and geolocation settings.

1. In Apps Script, open `Project Settings -> Script Properties`.
2. Add `ADMIN_ACCESS_KEY` with a strong secret value.
3. Open `admin.html` and enter the same value in the `Admin Access Key` field.

## Documentation

- Requirement-by-requirement mapping: [docs/assignment-mapping.md](docs/assignment-mapping.md)
- Architecture and logic notes: [docs/architecture.md](docs/architecture.md)
- Submission checklist: [docs/submission-checklist.md](docs/submission-checklist.md)

## Important Notes

- User IDs are generated dynamically with UUID-based values. No user IDs are hardcoded.
- Real camera scanning is required. The scanner page does not include a fake/manual scan field.
- Duplicate scans are blocked by time-window logic plus a user-level scan lock to avoid race conditions without serializing all users.
- New QR payloads are signed with an Apps Script `QR_SIGNING_SECRET`; old exact-match payloads remain readable for backward compatibility.
- The scanner gives distinct success, exit, duplicate, and failure sounds plus a visual scan flash.
- QR generation is also lock-protected so two admin generation jobs cannot write conflicting rows at the same time.
- QR images are stored in Google Drive and can be shared by link.
- The admin system includes a main setup page, a dedicated user moderation page, and a dedicated reports page.
- User details and reports are fetched only after explicit search or report generation requests.
- User moderation supports filtered searches plus bulk QR enable, disable, remove, and CSV onboarding.
- Reports support overall summary, user-specific aggregates, filtered logs, and CSV download.
- The Apps Script project now acts as the backend API, while GitHub Pages hosts the scanner and admin frontend.

## Concept Question

The assignment asks how to handle 500 concurrent scans safely. This project answers that by:

- using a short script lock only to acquire/release a per-user scan lease
- keeping attendance logs append-only
- separating `Users`, `Scan_State`, and `Entry_Log` to reduce write contention
- rejecting rapid duplicate scans before writing a second entry
- caching user and scan-state reads with `CacheScanService`
- keeping the critical section small so only the same user's scans wait on each other

The fuller explanation is documented in [docs/architecture.md](docs/architecture.md).
