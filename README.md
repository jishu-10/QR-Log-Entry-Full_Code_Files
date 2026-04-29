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

## Submission Links

| Resource | Link |
|---|---|
| **Scanner Web App** | https://jishu-10.github.io/QR-Based-Digital-ID-Entry-Logger/ |
| **Admin Console** | https://jishu-10.github.io/QR-Based-Digital-ID-Entry-Logger/admin.html |
| **User Moderation** | https://jishu-10.github.io/QR-Based-Digital-ID-Entry-Logger/users.html |
| **Reports Page** | https://jishu-10.github.io/QR-Based-Digital-ID-Entry-Logger/reports.html |
| **Google Sheet (Database + Logs)** | https://docs.google.com/spreadsheets/d/1butdc1CvNm_1ckBkrD7Y3rluOdqcG3ThOcNp6o6aH_Y/edit?usp=sharing |
| **QR Code Drive Folder** | https://drive.google.com/drive/folders/1RfoP4X3IsZ59Knlt6v7l18oZ7hJNv3Kd?usp=sharing |
| **Full Code Repository** | https://github.com/jishu-10/QR-Log-Entry-Full_Code_Files |
| **Admin Access Key** | Provided Seperately |
| **GoogleAppsScripts Link** | Entire frontend hosted at GitHub Pages and .gs Files and full code repository has been uploaded at GitHub Repository for all backend codes |

---

## 1. System Architecture

The project is built on a two-tier architecture:

- **Frontend** — A fully static site hosted on GitHub Pages. It contains four pages: the QR scanner (`index.html`), the admin console (`admin.html`), user moderation (`users.html`), and reports (`reports.html`). All pages are built with plain HTML, CSS, and JavaScript.

- **Backend** — A Google Apps Script project deployed as a web app. It handles all business logic including QR validation, attendance logging, user management, and admin session control. Google Sheets is used as the database and Google Drive stores the QR image files.

Because the frontend is on GitHub Pages and the backend is on Apps Script, a lightweight proxy (`api/proxy.js`) deployed on Vercel bridges the two by forwarding requests and adding the required CORS headers.

```
Browser (GitHub Pages)
       │
       ▼
Vercel Proxy (api/proxy.js)
       │
       ▼
Google Apps Script Web App (gas/*.gs)
       │
       ├── Google Sheets (Users, Scan_State, Entry_Log, Audit_Log)
       └── Google Drive (QR PNG images)
```

The scanner and admin pages communicate exclusively through `window.ApiClient`, a thin `fetch`-based wrapper in `assets/js/api-client.js` that sends JSON to the proxy and handles timeouts and error responses.

---

## 2. QR Generation Logic

Each user is registered by pasting a CSV list in the admin page. For every row in the CSV, the backend executes the following steps:

1. **Generate a unique User ID** — A UUID-based helper (`generateUserId_()` in `gas/Config.gs`) creates an ID in the format `ANT-XXXXXXXXXXXX`. No IDs are hardcoded or sequential.

2. **Build a signed QR payload** — A JSON object is assembled with the following fields:
   ```json
   {
     "version": 2,
     "userId": "ANT-XXXXXXXXXXXX",
     "name": "Student Name",
     "issuedAt": "2026-04-28T10:15:30.000Z",
     "nonce": "RANDOM_32_CHAR_TOKEN",
     "sig": "HMAC_SHA256_HEX_SIGNATURE"
   }
   ```
   The signature is computed using `Utilities.computeHmacSha256Signature()` against a script-stored secret (`QR_SIGNING_SECRET`). The canonical string signed is a deterministic concatenation of version, userId, name, issuedAt, and nonce fields.

3. **Generate a QR image** — The payload string is encoded and sent to an external QR provider (QuickChart or QR Server) to produce a PNG image at the configured pixel size (default 400px).

4. **Store in Google Drive** — The PNG blob is saved inside the project Drive folder and shared by link.

5. **Write the user record to Google Sheets** — The `Users` sheet receives a row containing the user ID, name, email, the exact issued QR payload string, the Drive file ID, the Drive URL, active status, and timestamps.

The stored `qr_payload` field is the ground truth. During scanning, the raw scanned string must exactly match this stored value — preventing any modified or fabricated QR codes from being accepted.

---

## 3. Scanner Workflow

The scanner page (`index.html`) uses the `html5-qrcode` browser library for real camera-based QR scanning. There is no manual or fake input path — the assignment requires real QR scanning.

**Step-by-step flow:**

1. The user opens the scanner page and grants camera permission.
2. `Html5Qrcode.getCameras()` lists available cameras. The user can switch between them via a dropdown.
3. The library continuously decodes frames at 10 FPS. When a QR code is detected, `onScanSuccess()` fires with the decoded text.
4. A client-side cooldown (1800 ms) prevents the same QR text from being sent twice in quick succession.
5. If geolocation validation is enabled, the browser requests the device's GPS coordinates. The result (or any permission error) is included in the scan request.
6. The scan payload and scanner context are posted to the backend via `window.ApiClient.post('process_scan', ...)`.
7. The backend response determines the UI outcome:
   - **Success (IN or OUT)** — Green flash, ascending or descending tone, updated info panel.
   - **Duplicate** — Yellow flash, flat two-note tone.
   - **Rejected** — Red flash, descending tone, error message.
8. The scanner immediately becomes ready for the next QR code.

---

## 4. Validation Logic

All validation happens server-side in `gas/ScanService.gs` so the attendance result is trusted regardless of what the client sends.

**Validation pipeline:**

| Step | What Is Checked | Error Code on Failure |
|---|---|---|
| 1 | Project is bootstrapped (Sheet and Drive folder exist) | `PROJECT_NOT_READY` |
| 2 | QR text is non-empty and parseable | `INVALID_QR` |
| 3 | Geolocation — if enabled, coordinates must be present and within the configured radius | `GEOLOCATION_REQUIRED` / `GEOLOCATION_OUT_OF_RANGE` |
| 4 | User record exists in the `Users` sheet and `is_active = true` | `USER_NOT_FOUND` |
| 5 | Raw scanned payload matches the stored `qr_payload` exactly | `PAYLOAD_MISMATCH` |
| 6 | For v2 payloads: nonce is present and HMAC signature is valid | `QR_NONCE_MISSING` / `QR_SIGNATURE_INVALID` |
| 7 | Per-user scan lock is acquired (prevents race conditions) | `SYSTEM_BUSY` |
| 8 | Current scan is not inside the duplicate window (default 10 seconds) | `DUPLICATE_SCAN` |
| 9 | IN/OUT status is toggled and appended to `Entry_Log` | — |

Rejected scans at any step are written to the `Audit_Log` sheet with a result code and message, keeping the `Entry_Log` clean and chronological.

**IN/OUT detection** uses a dedicated `Scan_State` sheet. Each user has exactly one row storing their last scan status and timestamp. This avoids re-reading the entire log and makes toggling fast and reliable:

- No previous record → **IN**
- Last status is **IN** → **OUT**
- Last status is **OUT** → **IN**

---

## 5. Google Sheets Database Structure

The backend creates four sheets automatically during bootstrap.

**`Users`** — Master registry of registered users and their issued QR codes.

| Column | Description |
|---|---|
| `user_id` | Unique ID (e.g., `ANT-3F9A12B84C6D`) |
| `name` | Full name |
| `email` | Email address |
| `qr_payload` | Exact JSON string encoded in the QR image |
| `qr_file_id` | Google Drive file ID |
| `qr_file_url` | Shareable Drive link |
| `is_active` | Whether the QR is enabled |
| `created_at` | Registration timestamp |
| `updated_at` | Last modification timestamp |

**`Scan_State`** — One row per user, tracking their latest scan for fast IN/OUT decisions.

| Column | Description |
|---|---|
| `user_id` | User ID |
| `last_status` | `IN` or `OUT` |
| `last_scan_time` | Native Date object |
| `last_scan_iso` | ISO 8601 string |
| `last_event_id` | Event ID of the last accepted scan |
| `last_raw_qr` | Raw QR text of the last scan |
| `updated_at` | Timestamp of last update |

**`Entry_Log`** — Append-only log of every accepted scan.

| Column | Description |
|---|---|
| `event_id` | Unique event ID (e.g., `EVT-...`) |
| `user_id` | User ID |
| `name` | User name at time of scan |
| `timestamp` | Native Date (Sheets-formatted) |
| `timestamp_iso` | ISO 8601 timestamp |
| `status` | `IN` or `OUT` |
| `raw_qr` | Decoded QR string |
| `scanner_label` | Camera label |
| `scanner_user_agent` | Browser user agent |
| `scanner_latitude` | GPS latitude (if geolocation enabled) |
| `scanner_longitude` | GPS longitude (if geolocation enabled) |
| `geolocation_distance_meters` | Computed distance from allowed centre |
| `geolocation_result` | `IN_RANGE`, `DISABLED`, etc. |

**`Audit_Log`** — All rejected or invalid scan attempts.

Same columns as `Entry_Log` except `status` is replaced by `result` (error code) and `message` (human-readable reason).

---

## 6. Frontend–Backend Communication

GitHub Pages serves only static files and cannot make server-side requests. The frontend talks to the Apps Script backend through a small Vercel proxy (`api/proxy.js`).

- `assets/js/runtime-config.js` stores the proxy URL.
- `assets/js/api-client.js` wraps `fetch` with JSON payloads, a 20-second timeout, and centralised error handling.
- `assets/js/admin-auth.js` manages the admin session token across the three admin pages using `sessionStorage`.

For admin-protected actions, the admin page logs in by POSTing `adminKey` to the `admin_login` action. Apps Script validates the key against the `ADMIN_ACCESS_KEY` script property and returns a short-lived session token (6 hours by default). All subsequent admin API calls send only this token — the raw key is never resent.

---

## 7. Admin System

The admin system is split across three pages to keep page loads lightweight. Data is fetched only when explicitly requested.

| Page | Purpose |
|---|---|
| `admin.html` | Project bootstrap, QR onboarding, geolocation rules, attendance snapshot |
| `users.html` | Filtered user search, bulk QR enable/disable, bulk user removal, bulk CSV add |
| `reports.html` | Overall, user-specific, and filter-based log reports with CSV download |

Every admin API action validates the session token or falls back to the direct key server-side. Without a valid credential, no data is returned.

---

## 8. Challenges Faced & Design Decisions

**Rapid duplicate scans**
When a QR code stays in front of a camera, it can decode dozens of times per second. The system solves this at two levels: a client-side 1800 ms cooldown prevents redundant HTTP requests, and a server-side duplicate window (default 10 seconds) blocks any second valid log write for the same user within that window.

**Safe IN/OUT toggling under concurrent load**
Reading the entire `Entry_Log` to determine the last status would be slow and unreliable. A dedicated `Scan_State` sheet stores exactly one row per user with their last known status. Combined with a per-user scan lease backed by `PropertiesService`, only simultaneous scans for the exact same user wait on each other — all other users scan in parallel.

**QR payload security**
Plain user ID QR codes are easy to spoof. This system stores the full issued JSON payload and validates the entire raw scanned string against it. New QR codes are also signed with HMAC-SHA256 using a server-stored secret and include a nonce. Old exact-match payloads without a signature are still accepted for backward compatibility, but modified signed payloads fail validation.

**Hosting the admin on a public static site**
GitHub Pages serves files publicly by default, so the HTML admin page cannot be hidden at the server level. The solution is a server-side admin login that validates `ADMIN_ACCESS_KEY` exactly once and issues a short-lived session token. A visitor who opens `admin.html` without the key can see the HTML but cannot bootstrap resources, generate QR codes, read user data, view reports, change geolocation rules, or moderate users.

**CORS across two different origins**
The scanner is on GitHub Pages and the API is on Apps Script, which does not send CORS headers to arbitrary origins. The Vercel proxy adds the required `Access-Control-Allow-Origin` headers and forwards requests transparently, keeping the frontend fully static.

**Clean attendance logs**
Only accepted scans are written to `Entry_Log`. All rejected attempts go to `Audit_Log`. This ensures the final attendance dataset is clean and chronological, with rejected scans available separately for debugging.

---

## 9. Scalability

**Concept question: How does the system handle 500 simultaneous scans safely?**

The critical attendance write path is protected with a user-level scan lease rather than a single global lock. `LockService.getScriptLock()` is used only for the brief moment needed to read and write the per-user lease token stored in `PropertiesService`. This means:

- Scans for **different users** proceed in parallel — no waiting.
- Simultaneous scans for the **same user** are serialized — only the first scan within the duplicate window writes to `Entry_Log`.

Additional design choices that reduce contention:

- `Scan_State` is a separate sheet, so the IN/OUT check never touches the full `Entry_Log`.
- `CacheScanService` wraps `CacheService` to serve user records and scan states from in-memory script cache on repeated reads, avoiding redundant Sheets API calls.
- The locked section is kept as short as possible — the lock is released before the log is written.
- Rapid duplicate rejection happens before the lock is even attempted for the second scan.

For production scale beyond Apps Script's execution limits, the same four-sheet structure could be backed by a dedicated database with proper row-level locking, but for the assignment scope this design is the correct Google Apps Script approach.

---

## 10. Repository Structure

```
.
├── README.md
├── admin.html              # Admin console (gated)
├── index.html              # QR scanner
├── reports.html            # Reports page
├── users.html              # User moderation
├── api/
│   └── proxy.js            # Vercel CORS proxy
├── assets/
│   ├── css/
│   │   └── admin-theme.css
│   └── js/
│       ├── admin-auth.js       # Shared session token helper
│       ├── admin-page.js       # Admin console logic
│       ├── api-client.js       # fetch wrapper
│       ├── reports-page.js     # Reports page logic
│       ├── runtime-config.js   # Proxy URL config
│       ├── scanner-page.js     # Camera scanner logic
│       └── user-moderation-page.js
├── docs/
│   ├── architecture.md
│   ├── assignment-mapping.md
│   └── submission-checklist.md
└── gas/
    ├── Api.gs              # HTTP entry point (doGet/doPost router)
    ├── CacheScanService.gs # CacheService wrapper for scan reads
    ├── ConcurrencyService.gs # Per-user scan lock
    ├── Config.gs           # Configuration, utilities, QR signing
    ├── Database.gs         # All Sheets read/write functions
    ├── QrService.gs        # CSV onboarding and QR image generation
    ├── ScanService.gs      # Scan validation and logging pipeline
    ├── Setup.gs            # Bootstrap, status, geolocation, dashboard
    ├── Code.gs             # Placeholder (keeps project structure stable)
    └── appsscript.json     # Manifest (V8, Asia/Kolkata, OAuth scopes)
```

---

## 11. First-Run Setup Instructions

1. Open the [Apps Script project] and go to **Project Settings → Script Properties**.
2. Add a property named `ADMIN_ACCESS_KEY` with a strong secret value.
3. Deploy the script as a **Web App** with access set to **Anyone**.
4. Open `admin.html` on GitHub Pages and enter the Admin Access Key.
5. Click **Bootstrap Project** — this creates the Google Sheet and Drive folder automatically.
6. Paste a CSV list of users in `name,email` format and click **Generate QR IDs**.
7. Download or share the QR images from the Drive folder link shown in the results.
8. Open `index.html` on any device with a camera and scan a real QR code.

---

*Time zone: Asia/Kolkata (IST). All timestamps are written server-side by Apps Script.*
