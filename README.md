# MOA DR ACCOMPLISHMENT PWA

A Google Apps Script + Google Sheets backend and installable Progressive Web App frontend.

## Included
- `Code.gs` – Apps Script backend, login, activation, doctors, records, reports, user/device monitoring.
- `Index.html`, `Styles.css`, `JavaScript.js` – responsive PWA interface.
- `manifest.webmanifest`, `sw.js` – PWA install and static asset caching.
- `icon-192.png`, `icon-512.png` – application icons.

## Important architecture and security notes
The browser UI uses a hidden cross-origin form/iframe POST bridge to Apps Script. This avoids placing passwords in query strings and avoids relying on cross-origin `fetch` response headers. Use HTTPS only. The first administrator is initialized once and must change the temporary credentials by creating a new administrator and disabling the bootstrap account. For production use, add password reset, account lockout/rate limiting, audit review, and a formal privacy/security review before storing identifiable patient information. This starter records aggregate patient counts only; do not enter patient names or sensitive clinical details.

The PWA shell is cached for offline viewing. This version requires internet access to log in, activate, submit records, and retrieve reports. It does not queue offline submissions.

## A. Prepare Google Sheets
1. Open the spreadsheet: https://docs.google.com/spreadsheets/d/1h41bO_1BEXOFnu9OUxbJJfQpcY2AkDcMSlKbueWd9Ic/edit
2. Confirm you have Editor access.
3. Existing tabs and data are preserved. The setup creates missing tabs and adds missing required header columns without clearing existing rows.
4. Open Extensions → Apps Script.
5. Replace the editor contents with `Code.gs` (or create a file named `Code.gs` and paste it).
6. Save the project.
7. In Project Settings, set time zone to `Asia/Manila`.
8. Run `setupSystem()` once and authorize it.
9. Run `setupInitialAdmin()` once. It creates:
   - Username: `admin`
   - Temporary password: `ChangeMe-2026!`
   Change this immediately after first login: create a new ADMIN user with a strong password, then disable the temporary `admin` user.
10. Deploy → New deployment → Web app:
    - Execute as: Me
    - Who has access: Anyone
    - Deploy and authorize.
11. Copy the Web app URL ending in `/exec`.

If your Google Workspace policy does not allow access by Anyone, use an approved organization deployment/access model instead. Do not publish the spreadsheet itself.

## B. Configure the PWA
1. Open `JavaScript.js`.
2. Replace `PASTE_YOUR_APPS_SCRIPT_WEB_APP_EXEC_URL_HERE` with your deployed `/exec` URL.
3. Save the file.

## C. Publish using GitHub Pages
1. Create a GitHub repository, e.g. `moa-dr-accomplishment`.
2. Upload all package files to the repository root.
3. GitHub repository → Settings → Pages.
4. Select Deploy from a branch, branch `main`, folder `/ (root)`, then Save.
5. Wait for the HTTPS Pages URL.
6. Open the Pages URL in Chrome/Edge. On Android choose Install app / Add to Home screen. On Windows Chrome/Edge choose Install this site as an app.
7. On iPhone/iPad Safari, use Share → Add to Home Screen where supported.

**Filename note:** GitHub Pages normally serves `index.html` as the home page. Rename `Index.html` to `index.html` before publishing (or keep both names). This ZIP includes `Index.html` to match the requested file list; rename it to lowercase `index.html` for GitHub Pages.

## D. First use
1. Sign in using the administrator account.
2. Open Settings → Doctors. Add each doctor and specialization.
3. Open Settings → Activation codes. Generate a code with the desired maximum activations and optional expiry.
4. Create user accounts in Settings → Create user.
5. Give each user their username/password and an activation code.
6. Users sign in first, then enter the activation code to activate their device.
7. Enter accomplishment date, select doctor, confirm the auto-filled specialization, enter patient count, and save.
8. Use Reports to monitor monthly totals by doctor and daily totals.

## E. Sheet tabs created
- `DOCTORS`
- `ACCOMPLISHMENTS`
- `USERS`
- `ACTIVATION_CODES`
- `DEVICES`
- `ACTIVITY_LOG`
- `DAILY_REPORT`
- `MONTHLY_REPORT`
- `SETTINGS`

The system does not clear existing spreadsheet rows. Existing source data is not modified. If the current workbook already has a differently structured `MOA DR ACCOMPLISHMENT` tab, inspect and back it up before deciding whether to migrate its rows into `ACCOMPLISHMENTS`.

## F. Online/offline meaning
A device is marked from its last successful request. “Last seen” is the last time it contacted the server. An offline device cannot report its current state until it reconnects. The current release does not queue accomplishment submissions offline.

## G. Troubleshooting
- **No response from server:** verify the exact deployed `/exec` URL in `JavaScript.js`; deploy a new version after Apps Script edits.
- **Authorization error:** confirm web app deployment access and account policy.
- **Missing sheet:** run `setupSystem()` from Apps Script.
- **Login fails:** check username/password and `USERS` sheet status.
- **Activation fails:** ensure code is ACTIVE, for this app ID, not expired, and has remaining uses.
- **Changes not visible:** publish the latest GitHub Pages commit and refresh the browser cache.

## H. Recommended production hardening
This is a functional starter package, not a certified hospital information system. Before operational use, have the hospital IT/security officer review access controls, account recovery, retention, audit logs, backups, data privacy, and Google Workspace sharing. Use strong unique passwords and limit administrator accounts. Do not store patient-identifying information in this aggregate accomplishment app.
