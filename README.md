# Bhagirathi notes

[Deployment steps for Vercel, Render and MongoDB Atlas](DEPLOY.md). Use the repository root for Vercel. The Render Blueprint selects Backend.

## Website and downloadable Android app

The React source in `frontend/src` is shared. The web build has an offline service worker. The Android project in `frontend/android` packages a separate build with Capacitor, SQLite and native file storage. The Node API stays in `Backend`.

| Deliverable | Location |
| --- | --- |
| Website to upload | `frontend/dist/` |
| Signed Android installer | `mobile/release/Bhagirathi.apk` |
| Same installer inside the website | `frontend/dist/downloads/Bhagirathi.apk` |

Vercel builds the website and serves the Android installer from the same domain. The included APK is device-only until rebuilt with the public API origin.

### Rebuild from Windows PowerShell

Install Node 24, JDK 21, Android SDK platform 36 and build tools 36.0.0. Set JAVA_HOME and ANDROID_HOME if needed. The script also checks .build-tools for a local JDK 21 and uses the default Windows SDK location.

```powershell
npm.cmd --prefix frontend ci
npm.cmd run build:all
Set-Location frontend
node e2e/download.mjs
```

Run the root build commands from the project directory. Use `npm.cmd run build:mobile` for just the APK and `npm.cmd run build:web` to refresh the website. The web build includes the installer and link only when the signed file exists at build time. The development server also shows Mobile app in the sidebar when the APK exists at startup. Test a production build with `npm.cmd --prefix frontend run preview`.

**Keep the signing key.** Securely back up both files under `%USERPROFILE%\.bhagirathi-signing` together in encrypted storage. The password file is plaintext. Never publish these files. Restore them on another build computer. Only on a brand new application with no existing key, run `npm.cmd run build:mobile -- -InitializeKey` once. Updates must reuse the original key. Increase versionCode and versionName in frontend/android/app/build.gradle before publishing updates. Distribute only Bhagirathi.apk.

## Run locally

With dependencies installed in Backend and frontend and Backend/.env configured as below, run `npm.cmd run dev` from the project root. It starts the local API, waits for database readiness, then starts Vite at http://localhost:5173. Keep the terminal open. Running Vite alone requires a separately running API on port 4000 for sign-in and sync.

Use Node 24 and npm. In `frontend`, run `npm ci` and `npm run dev`. Notes work without a backend or an account. For offline reloads build and serve the production bundle with `npm run build` and `npm run preview`. Load it once online to install its service worker. Use a consistent browser profile and origin. Ports 5173 and 4173 have separate browser databases.

### Start the backend

Run these commands from the project root for a fresh development setup.

```powershell
cd Backend
npm ci
npm run setup:local
npm run dev
```

The setup script creates a private development `.env` only if one does not already exist. Use one startup command at a time. `npm run dev` watches code changes. `node server` and `npm start` run without watching. Check [API health](http://127.0.0.1:4000/api/health) for a ready response.

Local development uses the mongodb-memory-server dev dependency with persistent WiredTiger data under `Backend/.data/mongo`, bound to loopback port 27147. It can download MongoDB on first use. This single-member replica set is for a trusted development machine only. It uses no database password. It leaves the system MongoDB service untouched. Only use test data here. Local database storage provides no off-device recovery.

For an external database set `LOCAL_REPLICA=false` in `Backend/.env` and supply the values below using `.env.example` as a template. Existing development records stay in the local database. The local dev and preview servers forward `/api` to loopback port 4000. Set APP_ORIGIN to the exact UI origin including port, e.g. `http://localhost:5173,http://localhost:4173`.

- Set MONGODB_URI to a dedicated Atlas database or a local replica set with transactions enabled. Use a dedicated database user and restrict access to the server.
- Generate JWT_SECRET with `node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"`. Keep the output server-side.
- Under **Profile → Create account**, enter your full name, username, password (at least 6 characters) and a private answer to “Who is your favourite person?” No email or SMTP is required. Existing verified accounts can use **Upgrade existing account** with their previous address and password once. Their account ID, notes and snapshots stay the same.
- When the app opens, an optional greeting asks how you feel. Choose a mood for a reflection prompt or skip it. The answer is never saved or uploaded. The app remembers dismissal for this tab session.
- Use **Forgot password?** with your username, recovery answer and new password. A reset signs out all sessions. Someone who guesses the answer can take over the account. Use a long private phrase and keep it in a safe place.
- New accounts automatically sync notes and images to their own workspace. Confirm moving any existing guest notes on sign-in or leave them in the guest workspace. **Backup & sync → Automatic backup** controls background transfers for this account on this device. Turning it off preserves pending local edits. Sync now still works and turning it on uploads the backlog. Scheduled snapshots cover data already uploaded and have separate controls.

## Deploy

Follow [DEPLOY.md](DEPLOY.md). Browser requests use the same-origin /api route through Vercel. Use npm run build:web followed by npm run test:deploy after installing both sets of dependencies.

Use provider-managed database backup and point-in-time recovery where available. Configure and test this separately in Atlas, including GridFS collections, with a restore into an isolated cluster. The app scheduler creates logical snapshots inside the same database. It cannot recover a lost cluster. No live provider settings were changed.

Android defaults to device-only notes. To enable account features create frontend/.env.mobile.local containing VITE_API_ORIGIN=https://your-real-host.example with your actual HTTPS origin, without a trailing slash or /api. Include https://localhost alongside your website in the production backend APP_ORIGIN. Rebuild both deliverables. Only public values belong in Vite variables. Test on an Android device before broad distribution.

## Data and recovery

- Views read Zustand and the account-local store. Dexie version 1 and SQLite create separate entities, syncQueue and meta tables per workspace. Web images use OPFS with an IndexedDB Blob fallback. Local saves and queue operations share one transaction. A guest workspace stays separate after sign-in. Logging out retains local data. Use separate OS/browser profiles on shared equipment because local databases are unencrypted.
- The worker runs while active on startup, edits, foreground, reconnect, manual refresh and a one-minute poll. It serializes work per account with Web Locks where supported. Pausing stops after in-flight work. Turn automatic sync back on or use Sync now to resume. Temporary failures back off with jitter. After a permanent error, fix the issue and select Sync now. Images excluded by preferences hold their entire note pending.
- A full restore replays the paginated change log from zero. Every page commits with its cursor. Unsynced rows are protected. Independent field changes can merge. Conflicts require a choice. Keep both creates a separate copy with new attachment IDs. A manual merge uses local metadata and the edited text. Unsynced changes lost with a device cannot be recovered from cloud.
- Use Trash to restore a deleted note. Guest deletions stay local. Account deletions of notes propagate to synced devices. Permanent deletion removes the active content and retains a tombstone. Prior versions, operation receipts, referenced files and tombstones are retained for the life of the account. This permits long-offline clients to catch up and costs storage. Snapshot retention controls manifests only. Delete all snapshots also stops scheduling. Account deletion removes cloud documents and sessions, with unreferenced GridFS files collected after 24 hours by hourly maintenance. Provider backups follow the provider policy. Local caches persist.
- Daily snapshots default to ten retained manifests. Schedule checks run on startup and hourly. Snapshots reference immutable change sequences and validate content digests and referenced original image hashes. Restoring copies notes including Trash, excluding purged versions. A restore across many notes is per-note and can partially succeed. Inspect results before retrying. The browser loads thumbnails as needed and retrieves originals on image click or export.
- Export produces plaintext JSON with notes, pending work and images. Protect it accordingly. If detectable malformed rows appear, sync pauses and the export includes the damaged records. Preserve the original profile if the database cannot open. There is no destructive automatic rebuild or general-purpose repair of a corrupt database file.

## Verification

In Backend run `npm test`. In frontend run `npm test`, `npm run lint`, `npm run build`, then `npm run e2e` with port 4298 free. Integration tests use a temporary MongoDB replica set. Initial installation may download the MongoDB binary. The browser test uses installed Edge by default. Set BROWSER_CHANNEL to chrome to use Chrome.

Measured on Windows, Node 24.20.0, with local processes on the same machine. These are small development samples.

| Operation | Observed latency |
| --- | --- |
| Edge IndexedDB getAll, one note with image metadata, 30 reads | 0.6 ms median, 1.6 ms p95 |
| fake-indexeddb local workspace read, 200 notes of 500 characters, 30 reads | 3.78 ms median, 8.30 ms p95 |
| First authenticated single-note API push through Supertest and a local replica set | 54.96 ms for one request |

The Edge test exercises offline reload and editing, image import, a snapshot, a separate phone-width browser context and two offline edits resolved with Keep both. API tests cover idempotency, conflicts, checksums, recovery, legacy account upgrades and recovery answers, session expiry, device removal, ownership and account deletion. Other tests cover queue persistence, quota rollback and malformed rows. Atlas latency and outages, interrupted large transfers, total storage corruption and physical device behavior have not been validated.

## Scope

See [API details](Backend/API.md). The current UI embeds labels, folder names and checklist items in notes. Images are JPEG, PNG or WebP up to 12 MiB each and 40 megapixels. Retries send the entire file. There is no resumable upload protocol, Google OAuth, end-to-end encryption or guaranteed execution while closed. Large histories, snapshot size limits, orphan cleanup, rate limits and retention need production capacity testing. The browser estimate includes other storage on the origin. The displayed cloud size counts original images.

