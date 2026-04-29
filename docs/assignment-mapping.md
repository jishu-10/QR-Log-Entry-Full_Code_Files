# Assignment Requirement Mapping

This file maps the assignment brief directly to the implementation so nothing is missed.

## Objective Mapping

| Assignment Requirement | Implementation |
| --- | --- |
| Generate a unique QR code for each user | `registerUsers()` in `gas/QrService.gs` creates a UUID-based `user_id`, builds a JSON QR payload, generates a PNG QR image, and stores it in Drive. |
| Allow scanning via a web app using the device camera | `index.html` with `assets/js/scanner-page.js` uses `html5-qrcode` with live camera access. |
| Validate the scanned QR against a database | `processScan()` in `gas/ScanService.gs` looks up the user in `Users`, compares the raw scanned payload to the stored `qr_payload`, and verifies the v2 HMAC signature. |
| Log entry and exit automatically in Google Sheets | Valid scans append rows to `Entry_Log` through `appendEntryLog_()` in `gas/Database.gs`. |
| Prevent duplicate or invalid entries | Rapid scan blocking, payload validation, and audit logging are handled in `processScan()`. |
| Maintain a clean and reliable attendance system | Sheets are normalized into `Users`, `Scan_State`, `Entry_Log`, and `Audit_Log`, with setup handled by `ensureDatabaseStructure_()`. |

## 1. QR Code Generation System

| Requirement | Coverage |
| --- | --- |
| Generate a unique ID for each user | `generateUserId_()` in `gas/Config.gs` |
| Create a QR code containing encoded user data | `buildQrPayloadString_()` in `gas/Config.gs` stores JSON containing `version`, `userId`, `name`, `issuedAt`, `nonce`, and `sig` |
| Store QR images in Google Drive | `saveQrFile_()` in `gas/QrService.gs` |
| Share QR codes via link or downloadable file | Drive URLs are returned from `registerUsers()` and stored in `Users.qr_file_url` |

## 2. Web App Scanner (Frontend)

| Requirement | Coverage |
| --- | --- |
| Access the device camera | `startScanner()` in `assets/js/scanner-page.js` |
| Scan QR codes in real time | `Html5Qrcode` integration in `index.html` |
| Extract encoded data from QR | `onScanSuccess()` forwards the real decoded QR string to the Apps Script API |
| Send scanned data to backend | `window.ApiClient.post('process_scan', ...)` in `assets/js/scanner-page.js` sends the scan through the configured proxy to Apps Script |
| Minimal UI | Single-screen scanner layout with focused controls |
| Fast UI | Live scanning with lightweight DOM updates |
| Error-aware UI | Clear states for invalid QR, busy system, duplicate scans, and camera access issues |
| Sound and visual feedback | `scanner-page.js` plays distinct tones and flashes the scanner frame for success, duplicate, busy, and failure states |

## 3. Validation & Entry Logging System

| Requirement | Coverage |
| --- | --- |
| Verify if scanned ID exists in Google Sheets | `getUserRecordById_()` in `gas/Database.gs` |
| If valid, log entry | `appendEntryLog_()` in `gas/Database.gs` |
| If invalid, return error | `buildScanFailureResponse_()` in `gas/ScanService.gs` |
| Log user ID, name, timestamp, status | Stored in `Entry_Log` with additional metadata |

## 4. Smart Entry Logic (IN/OUT Detection)

| Requirement | Coverage |
| --- | --- |
| Detect repeated scans by the same user | `getScanStateByUserId_()` in `gas/Database.gs` |
| First scan -> IN | `determineNextStatus_()` in `gas/ScanService.gs` |
| Next scan -> OUT | Same logic toggles from `IN` to `OUT` |
| Prevent duplicate rapid scans | `isRapidDuplicate_()` in `gas/ScanService.gs` |
| Maintain clean chronological logs | Only accepted scans are appended to `Entry_Log` in time order |

## 5. Data Integrity & Error Handling

| Requirement | Coverage |
| --- | --- |
| Handle invalid QR codes | Invalid JSON or missing `userId` is rejected in `parseQrPayload_()` |
| Handle duplicate scans | Rejected with `DUPLICATE_SCAN` result |
| Handle missing user records | Rejected with `USER_NOT_FOUND` result |
| Handle geolocation failures | If enabled, missing or out-of-radius coordinates are rejected and written to `Audit_Log` |
| Handle camera access issues | Browser-side errors shown in `index.html` and `assets/js/scanner-page.js` |

## Ensure / Must Follow

| Required Instruction | Coverage |
| --- | --- |
| No hardcoded IDs | User IDs are generated dynamically; spreadsheet/folder IDs are stored in Script Properties after bootstrap |
| Clean database structure | Four-sheet design with a dedicated state table and audit log |
| Reliable logging | Server-side timestamping, append-only logs, per-user lock-protected writes |
| Use Google Apps Script | Entire backend is in `gas/*.gs` |
| Use HTML, CSS, JavaScript | GitHub Pages frontend in `index.html`, `admin.html`, and `assets/js/*.js` |
| Use Google Sheets as database | `Users`, `Scan_State`, `Entry_Log`, `Audit_Log` |
| Use Google Drive for QR storage | QR PNGs saved by `saveQrFile_()` |
| Work with real QR scanning | Camera-only scanner page, no fake input path |
| Validate data securely | Raw scanned QR payload must match the issued payload stored in `Users`; new payloads are also signed with HMAC-SHA256 |
| Log accurate timestamps | Server-side timestamp is written during scan processing |
| Prevent duplicate entries | Duplicate window plus state-based validation |
| Admin page not publicly usable | `admin.html` has a lock screen, exchanges `ADMIN_ACCESS_KEY` for a temporary session token, and every admin API action is checked server-side |
| Maintain structured and readable code | Service-based backend split across setup, cache, concurrency, data, QR, scan, and API files, plus a clean static frontend |
| Fetch details only on request | User detail search and report generation live on `users.html` and `reports.html`; neither page loads details until the admin searches or generates |

## Submission Requirements Mapping

| Submit Item | Where It Comes From |
| --- | --- |
| Apps Script Project Link | The deployed standalone Apps Script project |
| Deployed Web App Link | GitHub Pages scanner URL |
| Google Sheet (User Database + Logs) | Created by `bootstrapProject()` |
| Drive Folder (QR Codes) | Created by `bootstrapProject()` |
| Documentation PDF | Convert `docs/architecture.md` plus `docs/assignment-mapping.md` into the required PDF |

## Evaluation Criteria Coverage

| Evaluation Area | Coverage |
| --- | --- |
| Documentation Quality | `README.md`, `docs/architecture.md`, `docs/assignment-mapping.md`, `docs/submission-checklist.md` |
| UI/UX | Responsive GitHub Pages scanner UI, clear feedback, clean admin view |
| Scalability | User-level scan locking, cached scan lookups, dedicated state sheet, short critical section, dashboard-ready structure |
| Upgradation | Lightweight admin dashboard metrics included; code is ready for reports and further extensions |

## Upgrade Examples

The brief lists upgrade examples. This project now includes:

- Admin dashboard for attendance: project status, attendance summary metrics, and current inside count
- Add/remove/basic moderation: CSV onboarding, filtered user search, bulk QR enable/disable, and bulk user removal from `users.html`
- Reports: overall summary reports, user-specific reports, filter-based logs, and CSV export from `reports.html`
- Geolocation tagging/validation: admin-configurable enable/disable, latitude, longitude, and radius; enabled scans outside the radius are rejected

The current structure is also ready for hybrid verification flows using an added verification step before `processScan()`.
