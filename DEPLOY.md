# Publish Bhagirathi on Vercel, Render and MongoDB Atlas

Use the repository root for Vercel and the Backend folder for Render. No VPS, Docker, custom domain or local MongoDB server is required for hosting.

| Platform | Set here | Example value |
| --- | --- | --- |
| Render | MONGODB_URI | Atlas driver URI with /bhagirathi before the query string |
| Render | APP_ORIGIN | `https://your-project.vercel.app,https://localhost` |
| Vercel, optional override | RENDER_API_ORIGIN | `https://bhagirathi-api.onrender.com` |
| Windows, optional Android override | VITE_API_ORIGIN in frontend/.env.mobile.local | Same HTTPS Render origin |

Replace example hosts with your real hostnames. No trailing slash, paths or /api in origins. The Blueprint generates JWT_SECRET privately on Render. Copy no secrets to Vercel or Android. Keep the same JWT_SECRET across deployments.

## 1. Put the clean project on GitHub

Extract Bhagirathi-cloud.zip to a fresh folder. Open PowerShell in the folder containing render.yaml, vercel.ts, frontend and Backend. Create an empty private repository on [GitHub](https://github.com/new) without a README or license. Replace YOUR_ACCOUNT and the repository name. If you already use Git, use your normal commit and push workflow.

~~~powershell
git init -b main
git add .
git status --short
~~~

Verify mobile/release/Bhagirathi.apk, render.yaml, vercel.ts and both package locks are included. Only .env.example templates should appear. Do not commit .env, Backend/.data, node_modules or signing files. Then run

~~~powershell
git commit -m "Prepare Bhagirathi for Vercel and Render"
git remote add origin https://github.com/YOUR_ACCOUNT/Bhagirathi.git
git push -u origin main
~~~

## 2. Prepare Atlas

1. Create a project and [cluster](https://www.mongodb.com/docs/atlas/tutorial/create-new-cluster/) in MongoDB Atlas. Choose a replica set with transaction support close to the Render region.
2. Under [Database Access](https://www.mongodb.com/docs/atlas/security-add-mongodb-users/) create a dedicated user with readWrite on the bhagirathi database. Store its password privately.
3. Select [Connect -> Drivers -> Node.js](https://www.mongodb.com/docs/atlas/driver-connection/). Copy the driver URI. Insert the user and percent-encoded password and set the database name before the query string. Keep the real cluster hostname and supplied options.
   
   `mongodb+srv://USER:ENCODED_PASSWORD@CLUSTER.mongodb.net/bhagirathi?retryWrites=true&w=majority`
4. Add the Render outbound ranges in step 3 as soon as the Render service exists. No need to open access to all IPs.

Atlas starts empty. Existing accounts and local MongoDB data are not automatically transferred. Browser guest notes remain on their original device and origin. Keep your originals and export important notes before switching. The existing JSON export has no automatic import workflow.

## 3. Create the API on Render

1. Open the [Render Dashboard](https://dashboard.render.com/), select New -> Blueprint and connect the repository using the main branch. Approve access only for the intended repository. Review [render.yaml](render.yaml). The service uses Node 24, Backend, npm ci --omit=dev, npm start, a free instance and /api/health.
2. Enter MONGODB_URI from Atlas. For APP_ORIGIN enter your intended Vercel production domain and the Android WebView origin, for example `https://your-project.vercel.app,https://localhost`. If the final domain is unknown, start with `https://localhost` and update it in step 4. Apply the Blueprint. Do not set PORT, RENDER or LOCAL_REPLICA manually.
3. Open the new Render service -> Connect -> Outbound and copy **all** [outbound IP ranges](https://render.com/docs/outbound-ip-addresses). Add each CIDR in the Atlas project's [IP access list](https://www.mongodb.com/docs/atlas/security/ip-access-list/). If the first deploy timed out before the entries became active, redeploy the latest commit.
4. Copy the actual https://YOUR-API.onrender.com service address. Open its /api/health path. Expect `{"status":"ready"}`. The bare API root is not a web page.
5. If using a manual Web Service instead of a Blueprint, select **Node**, set root Backend, build `npm ci --omit=dev`, start `npm start`, health path /api/health. Add NODE_ENV=production, NODE_VERSION=24, LOCAL_REPLICA=false, APP_ORIGIN, MONGODB_URI and a random JWT_SECRET. Generate it locally with `node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"`. Never post the output.

## 4. Create the website on Vercel

1. [Import the same repository](https://vercel.com/new). Choose **Other**, Node 24 and root **./**. Do not select frontend as the root. The website needs access to mobile/release and the root [vercel.ts](vercel.ts).
2. The website and Android updates default to `https://bhagirathi-api.onrender.com`. To use a different Render service, set **RENDER_API_ORIGIN** in each applicable Vercel environment. A missing or blank value uses the default. A trailing /api is removed automatically. Leave VITE_API_ORIGIN unset on Vercel.
3. Keep build overrides off. The config installs frontend dependencies, builds the web app, publishes frontend/dist, and [rewrites /api requests](https://vercel.com/docs/routing/rewrites) to Render. Browser requests and refresh cookies stay on the website domain.
4. Click Deploy. Copy the stable production URL from Domains. In Render -> Environment change APP_ORIGIN to the **exact** production origin followed by `,https://localhost`. Save and redeploy Render. Do not use a wildcard for preview domains. Add only trusted extra origins if needed.
5. Open https://YOUR-PROJECT.vercel.app/api/health. It must return the same readiness response as Render. After changing Vercel variables, redeploy Vercel to rebuild the rewrite.

## 5. Publish the Android app

For phones with Advanced Protection, open the production site in Android Chrome and choose **Add to Home screen** from the browser menu. Select **Install** or **Create shortcut**. The web app uses the website's account and storage. Guest notes in the native app stay in that app.

The signed v1.4.1 installer is available from **Mobile app -> Download Android APK** and /downloads/Bhagirathi.apk. It uses https://bhagirathi-api.onrender.com by default. Sign in with your website account from the sidebar or Profile. You can move guest notes into the account when prompted or keep them local. Check Backup & sync for the last sync time.

### Automatic updates

If Android shows CapacitorSQLitePlugin or cannot open local notes, install v1.4.1 over the existing app and choose Update. Keep the app data intact. This release skips the SQLite plugin passphrase store because the existing databases use no-encryption. It leaves database names, schema and the separate sign-in credential store unchanged.

Users on earlier versions need to install v1.4.1 once to receive Android reminders while the app is closed. Open Reminders, select Enable device alerts and allow notifications. Use Notification settings for sound and vibration. If shown, Allow precise alarms opens the optional Android timing permission. Without it Android may delay delivery. After force-stopping the app, reopen it to restore scheduling. Keep the app installed to preserve local data. Export important guest notes before upgrading.

Edit shared screens, styles and operations in `frontend/src`. Run `npm.cmd run build` and `npm.cmd run test:deploy` from the repository root. Push to main. Vercel compiles the frontend once and packages the same HTML, CSS and JavaScript for Android. Check https://bahgirathi-notes-4fc9-chi.vercel.app/mobile-updates/latest.json for the native version and ZIP checksum. Only production deployments update this address.

The Android app checks on startup, when it returns to the foreground, when connectivity returns, and every five minutes while visible. After download and verification, an in-app notice offers **Update now** and **Later**. The notice waits until the editor closes. **Later** leaves an **Update available** button in the sidebar. Android still activates the pending update on the next launch. The app confirms startup after local storage loads. The updater can roll back a failed startup. Offline users can continue on the installed version. Installed web apps show the same notice when the browser has a waiting service worker. There are no system notifications while the app is closed.

The production HTTPS domain controls what runs in the app. Keep ownership of that domain and restrict production deployments. The ZIP checksum verifies integrity, not publisher identity. Changing the update host requires a migration before giving up the old domain. The Render service bhagirathi-api.onrender.com explicitly trusts this website in Backend/src/app.js. Update that origin when moving the website.

Changes to Android permissions, plugins, native code or the runtime need a new signed APK. Bump nativeVersion in frontend/src/update-version.js together with versionName in frontend/android/app/build.gradle and increment versionCode. Test with npm run build:web and npm run test:deploy. Only clients on the matching native version receive that bundle.

Use the original Windows build machine with JDK 21, Android SDK 36, build tools 36.0.0, Node 24 and the original %USERPROFILE%\.bhagirathi-signing files. Keep those files private with an encrypted backup. Never generate a replacement key for an existing app. In a fresh checkout install frontend dependencies with `npm.cmd --prefix frontend ci`. Run from the project root in PowerShell

When building from the extracted ZIP on the original computer, point PowerShell at the existing JDK before starting the build. The ZIP excludes the JDK and signing keys.

~~~powershell
$env:JAVA_HOME = 'C:\Users\thaku\Desktop\Bhagirathi\.build-tools\jdk-21.0.13.1+2'
# Only for a different API host, set VITE_API_ORIGIN in frontend/.env.mobile.local.
npm.cmd run build:all
if ($LASTEXITCODE) { throw 'Android build failed' }
npm.cmd run test:deploy
if ($LASTEXITCODE) { throw 'Deployment tests failed' }
Get-FileHash mobile/release/Bhagirathi.apk
~~~

Install and test on a phone before publishing. Commit the signed release and version change from the same checkout you pushed to GitHub.

~~~powershell
git add mobile/release/Bhagirathi.apk frontend/android/app/build.gradle frontend/src/update-version.js
git commit -m "Connect Android release to production API"
git push
~~~

Vercel will rebuild the website with the new download. Keep the same package ID and signing key. Check [Android developer verification](https://developer.android.com/developer-verification) before public distribution. iPhone users can use the website.

## 6. Verify and operate

- In a private browser create a test account. Confirm the full name, greeting, note creation, sync, refresh after reload, image upload and recovery. Test a second device. Confirm the Android download matches your signed installer. Test a representative large image on the actual hosting plans.
- Keep one Render instance for the in-process scheduler. [Free instances sleep after 15 idle minutes](https://render.com/docs/free). First requests may need a retry. Scheduled tasks run only while awake and check for due work at startup. Use always-on hosting if timing matters.
- Configure separate database backups including GridFS and test restoring into an isolated cluster. App snapshots cannot recover a lost cluster. Before broad public use review the six-character password minimum, recovery question, retention, upload quotas, privacy notices and rate limits. Requests through shared proxies may share a rate-limit bucket.
- 502 or unavailable -> check Render logs, Atlas network entries, credentials and the database path. 403 -> compare APP_ORIGIN to the exact browser origin. 401 without a session -> sign in again. Missing APK -> check repository root and the signed file. A local-only Android message means you need to update to v1.2 or later.
- For further updates test changes and push to main. Check both deploy logs and health endpoints. To roll back code, revert the relevant commit in Git and redeploy. Preserve production data. Android corrections need a higher version code.
