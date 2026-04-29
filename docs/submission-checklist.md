# Submission Checklist

Use this checklist before submitting the assignment.

## Required Links

- Apps Script project link with view access
- GitHub Pages scanner link
- GitHub Pages admin link plus private `ADMIN_ACCESS_KEY` for evaluator access if required
- GitHub Pages user moderation link
- GitHub Pages reports link
- Google Sheet link for `Users`, `Scan_State`, `Entry_Log`, and `Audit_Log`
- Google Drive folder link containing QR PNG files

## Required Documentation

Convert these into the final PDF:

- `docs/architecture.md`
- `docs/assignment-mapping.md`

Make sure the PDF includes:

- system architecture
- QR generation logic
- scanner workflow
- validation logic
- challenges faced

## Demo Readiness

- Open `admin.html` on GitHub Pages
- Confirm `ADMIN_ACCESS_KEY` is configured in Apps Script Script Properties
- Unlock the admin page with the key
- Confirm admin actions continue with the session token after the key field clears
- Run project bootstrap
- Add at least a few users
- Confirm QR files are created in Drive
- Confirm new QR payloads include `version`, `nonce`, and `sig`
- Confirm QR URLs are visible
- Open `users.html`, search users with ID/name/email/date/time/status filters, and confirm details load only after search
- Select multiple users and test QR disable/enable on a small safe set
- Test bulk removal only on disposable demo users
- Open `reports.html` and generate an overall report
- Generate a user-specific report using a user ID or name filter
- Generate a filter-based log report with date/time/status filters
- Confirm CSV preview is populated and CSV download opens in Sheets or Excel
- Open `index.html` on GitHub Pages on a phone or laptop
- Grant camera permission
- Scan a real QR code
- Verify an `IN` log is created
- Confirm the scanner plays a success sound and flashes the frame
- Scan the same user again after the duplicate window
- Verify an `OUT` log is created
- Attempt a rapid re-scan
- Verify the duplicate is blocked and uses different feedback
- If geolocation is enabled, test one in-radius scan and one out-of-radius or denied-location scan
- Confirm daily/weekly reports and user moderation actions load in the admin console

## Final Review

- No hardcoded user IDs
- Real QR scanning only
- Admin API actions reject requests without an admin session token or valid `ADMIN_ACCESS_KEY`
- GitHub Pages frontend points to the correct proxy URL for the Apps Script backend
- New QR codes use HMAC signatures and stored-payload matching
- Scan flow uses per-user locking and cached user/state reads
- User and report detail pages do not auto-load heavy Sheets data on page unlock
- Clean and readable code structure
- Timestamps are written server-side
- Logs are clean and chronological
- Invalid scans are handled clearly
