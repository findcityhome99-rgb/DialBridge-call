# DialBridge

Full-stack SIM-based dialer, bulk call queue with keypad IVR, Gemini-powered AI voice agent, SMS gateway, REST API & webhooks, Firebase Google Sign-In, and Android companion project.

## Repository Structure
- `src/` — React + Vite + Tailwind CSS dashboard console
- `server.ts` — Express server with Firebase ID token verification, per-user isolated phone rooms, SSE live sync, rate-limited `/api/v1/*` endpoints, SSRF-safe webhooks, and server-side Gemini AI Voice Agent route
- `server/` — Pure TypeScript Android Companion project generator and ZIP archive builder
- `android-companion/` — Ready-to-build Kotlin Android Studio companion app
- `.github/workflows/build-apk.yml` — Automated GitHub Actions workflow that compiles `app-debug.apk`

## Build the Android APK via GitHub Actions
1. Push/sync this repository to GitHub.
2. Open the **Actions** tab on GitHub.
3. Select **Build DialBridge Android APK** and click **Run workflow** (it also runs automatically whenever files in `android-companion/` change).
4. Once finished, download **dialbridge-debug-apk** from the run **Artifacts** section.
5. Install `app-debug.apk` on your Android phone, grant Phone & SMS permissions, paste your DialBridge API key from **API & Webhooks**, and tap **Start Bridge Service**.

## Local Web Development
```bash
npm install
npm run dev
```
Configure `GEMINI_API_KEY` (and optional `APP_URL`) in `.env` from `.env.example`.
