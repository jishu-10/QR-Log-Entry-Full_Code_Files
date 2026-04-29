# System Architecture & Documentation

This document is written so it can be converted directly into the required README PDF documentation.

## 1. System Architecture

The solution is built with a static GitHub Pages frontend plus a Google Apps Script backend API with four main layers:

1. GitHub Pages frontend
   `admin.html` is access-key gated and is used to bootstrap the project, register users, generate QR codes, review summary metrics on request, and manage geolocation rules.
   `users.html` is a dedicated authenticated user moderation page for filtered user search, bulk QR enable/disable, bulk user removal, and CSV onboarding.
   `reports.html` is a dedicated authenticated reporting page for overall, user-specific, and filter-based log reports with CSV export.
   `index.html` is the mobile-friendly scanner UI that uses the device camera and scans real QR codes in real time.
2. Apps Script API layer
   `gas/Api.gs` exposes browser-callable API actions such as status, setup, user generation, reports, moderation, geolocation settings, and scan processing.
3. Apps Script backend services
   Business logic is split into setup, data access, QR generation, and scan validation services.
4. Google Workspace storage
   Google Sheets stores user records and logs, while Google Drive stores QR image files.

## 2. QR Generation Logic

Each user is registered from a CSV list in the GitHub Pages admin page.

For every user:

1. A unique `user_id` is generated with a UUID-based helper.
2. A QR payload is created as signed JSON:

```json
{
  "version": 2,
  "userId": "ANT-XXXXXXXXXXXX",
  "name": "Student Name",
  "issuedAt": "2026-04-28T10:15:30.000Z",
  "nonce": "RANDOM_NONCE",
  "sig": "HMAC_SHA256_SIGNATURE"
}
```

3. The signature is produced with the script property `QR_SIGNING_SECRET`.
4. A QR PNG image is generated.
5. The image is saved inside the project Drive folder.
6. The user record is stored in the `Users` sheet with the exact issued payload and the Drive file URL.

This avoids hardcoded IDs, prevents QR tampering, and makes old copied payloads invalid if a different payload is later issued for that user.

## 3. Scanner Workflow

The scanner page uses the `html5-qrcode` browser library on GitHub Pages.

Workflow:

1. The user opens the GitHub Pages scanner web app.
2. The page asks for camera permission.
3. The QR code is scanned through the real device camera.
4. The decoded QR text is sent through the configured proxy endpoint to the Apps Script backend API.
5. If geolocation validation is enabled, the scanner sends browser-provided device coordinates with the scan request.
6. The backend validates the QR and returns a success or error response.
7. The UI immediately displays `IN`, `OUT`, duplicate warning, location rejection, or error feedback.

The scanner intentionally does not provide a fake/manual scan text field, because the assignment requires real QR scanning rather than simulated input.

## 4. Validation Logic

Validation is handled server-side so the final attendance result is trusted.

### Steps

1. Parse the scanned QR text.
2. Extract `userId` from the QR payload.
3. Look up the user in `Users`.
4. Compare the exact raw scanned payload against the stored issued payload.
5. Validate the HMAC signature for v2 QR payloads.
6. If geolocation is enabled, verify that the scanner coordinates are inside the configured radius.
7. Acquire a per-user scan lock.
8. Read the user's last scan state from `Scan_State`, using `CacheScanService` when possible.
9. Reject the scan if it arrives inside the duplicate window.
10. Toggle status:
   `no previous scan` or `last status = OUT` -> `IN`
   `last status = IN` -> `OUT`
11. Append the accepted event to `Entry_Log`.
12. Update `Scan_State` and refresh the scan-state cache.

Rejected scans are written to `Audit_Log` for troubleshooting and cleaner data handling.

## 5. Frontend-to-Backend Communication

Because the frontend is hosted on GitHub Pages instead of Apps Script HTML Service, the browser talks to a small proxy endpoint. The proxy forwards the request to the deployed Apps Script web app and adds CORS headers for the static GitHub Pages origin.

Implementation notes:

- `assets/js/runtime-config.js` stores the proxy URL
- `assets/js/api-client.js` uses `fetch` with JSON payloads
- `assets/js/admin-auth.js` shares the admin session token between admin subpages
- `api/proxy.js` handles `OPTIONS` preflight requests and forwards `GET`/`POST` requests to Apps Script
- admin login exchanges `ADMIN_ACCESS_KEY` for a temporary session token
- admin API actions accept only a valid session token or the direct key fallback
- detail-heavy user and report reads happen only when the admin searches or generates a report
- this avoids CORS errors while keeping the frontend fully static on GitHub Pages

This keeps the frontend static while still using the required Google Apps Script backend.

## 6. Google Sheets Structure

### `Users`

- `user_id`
- `name`
- `email`
- `qr_payload`
- `qr_file_id`
- `qr_file_url`
- `is_active`
- `created_at`
- `updated_at`

### `Scan_State`

- `user_id`
- `last_status`
- `last_scan_time`
- `last_scan_iso`
- `last_event_id`
- `last_raw_qr`
- `updated_at`

### `Entry_Log`

- `event_id`
- `user_id`
- `name`
- `timestamp`
- `timestamp_iso`
- `status`
- `raw_qr`
- `scanner_label`
- `scanner_user_agent`
- `scanner_latitude`
- `scanner_longitude`
- `geolocation_distance_meters`
- `geolocation_result`

### `Audit_Log`

- `event_id`
- `user_id`
- `timestamp`
- `timestamp_iso`
- `result`
- `message`
- `raw_qr`
- `scanner_label`
- `scanner_user_agent`
- `scanner_latitude`
- `scanner_longitude`
- `geolocation_distance_meters`
- `geolocation_result`

This structure keeps the database clean, readable, and easy to extend.

## 7. Challenges Faced & Design Decisions

### Real-time duplicate scans

When a QR stays in front of a camera, scanners can decode it several times quickly. The project solves this in two places:

- client-side cooldown to stop immediate duplicate requests
- server-side duplicate window to block actual duplicate log creation

### Reliable IN/OUT toggling

Reading the full log every time is slower and less reliable under load. This project uses a dedicated `Scan_State` sheet so each user has one latest-state record that can be updated quickly.

### Secure validation

Using only a plain ID in the QR code makes spoofing easier. This system stores the full issued QR payload, signs new QR data with HMAC-SHA256, checks the nonce-backed exact raw scanned string against the stored value, and rejects modified signed payloads. Older exact-match payloads are still accepted so existing issued QR codes do not suddenly stop working.

### Public static admin hosting

GitHub Pages is public by default, so the HTML file itself cannot be hidden server-side. The admin system is protected by a lock screen and, more importantly, by a server-side login that validates `ADMIN_ACCESS_KEY` once and returns a short-lived session token. Without a valid token or key fallback, a visitor cannot bootstrap resources, generate QR IDs, read users, see reports, change geolocation rules, or moderate users.

### Geolocation validation

Geolocation is configurable from the admin console. When disabled, scans are validated only by QR and user state. When enabled, the scanner asks the browser for coordinates and the backend accepts the scan only when the device is inside the configured radius. Missing coordinates or out-of-radius coordinates are rejected and written to `Audit_Log`.

### Clean logs

Accepted scans go only to `Entry_Log`. Rejected scans go to `Audit_Log`. This keeps final attendance records clean and chronological.

## 8. UI/UX Notes

The scanner is designed to be:

- minimal
- fast
- mobile-friendly
- clear about success, error, and duplicate states
- expressive with different audio tones and a visual scan flash for accepted, duplicate, busy, and rejected scans

The admin page adds a simple attendance dashboard so the project is easier to demo and evaluate.

The admin upgrade also includes active/inactive moderation, user removal, daily/weekly per-user reports, and configurable geolocation validation.

The admin system is split into three pages so heavier views stay request-driven:

- `admin.html`: setup, QR onboarding, geolocation, and dashboard snapshot loading
- `users.html`: filtered user detail moderation and bulk user actions
- `reports.html`: overall reports, user-specific reports, filtered log reports, and CSV download

## 9. Scalability Answer

### Concept Question

If 500 students scan at the same time, how does the system avoid conflicts or delays?

### Answer

The critical attendance section is protected with a user-level scan lease. `LockService.getScriptLock()` is used only briefly to acquire or release the lease for a specific `user_id`, so scans for different users can continue in parallel while simultaneous scans for the same user are serialized.

The design also reduces contention by:

- separating user data from log data
- using a dedicated `Scan_State` sheet instead of recalculating status from the entire log
- using `CacheScanService` for user and scan-state reads
- keeping the locked section very short
- rejecting rapid duplicates before a second valid log is written
- locking QR generation jobs so two admin requests cannot register the same batch concurrently

For the assignment scope, this is the correct Google Apps Script approach. For much larger production scale, the same structure could be extended with queue-based writes, caching, or a dedicated backend database.

## 10. How To Submit

Submit the following:

1. Apps Script project link
2. GitHub Pages scanner link
3. Google Sheet link
4. Google Drive folder link
5. PDF generated from this document and the requirement mapping document
