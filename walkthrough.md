# Security Summary

A full security audit, hardening pass, and production optimization were performed across the Gharana web application (`gharana-s`), covering authentication and admin session verification, Firestore security rules, private KYC/closing document protection, XSS/injection defense, Firebase App Check readiness, build configuration, and Firebase Hosting HTTP security headers.

## Key Vulnerabilities Remediated

1. **Client-Side Hardcoded Admin PIN & Pattern Lock (`src/js/main.js`, `index.html`)**
   - **Risk**: Previously, the hidden Admin Dashboard used a hardcoded 4-digit PIN (`0852`), a default L-shape pattern (`1-4-7-8-9`) stored in `localStorage`, and client-side pattern/PIN hints that could be extracted from the frontend bundle or manipulated in browser storage.
   - **Fix**: Removed all hardcoded PINs, pattern grids, default passcodes, unlock hints, and `localStorage` authorization keys. Admin entry now enforces:
     1. Genuine server-side verification via Firebase ID token custom claims (`admin == true` / `role == 'admin'`), the server-fetched `/admins/{uid}` document (`getDocFromServer`), and verified email matching (`email_verified === true`) in `verifyAdminServerAuthorization()`.
     2. Fresh Firebase Authentication re-authentication (`reauthenticateWithPopup` for Google accounts or `reauthenticateWithCredential` for email/password accounts) inside `#admin-lock-modal`, backed by a 5-attempt lockout cooldown (60 seconds) without leaking credential hints, plus automatic console lock/exit upon sign-out.

2. **Firestore Security Rules Gaps (`firestore.rules`)**
   - **Risk**:
     - Property `amenities` and `photos` arrays only checked element `[0]`, allowing unvalidated entries at indices `[1..7]` and `[1..4]`.
     - Media/document Base64 fields only checked string length, allowing non-raster payloads (such as `image/svg+xml`) to pass rules.
     - `/properties/{propertyId}/soldRecords/closing` `allow get` permitted `(resource == null && isVerifiedEmail())`, creating an existence oracle for arbitrary signed-in users.
     - Property owners could still modify listings after status became `Sold`, and `adminVerificationStatus == 'verified'` sale closings needed stronger non-admin lock enforcement.
     - `/notifications` allowed authenticated users to create `'verification_update'` or `'admin_message'` notifications for themselves.
     - `isAdmin()` checked allowlisted emails and `/admins/{uid}`, without supporting Firebase Auth custom claims (`request.auth.token.admin == true`).
   - **Fix**:
     - Added `isNonEmptyBase64Image()` and `isSafeImageString()` enforcing strictly raster Base64 data URLs (`jpeg`, `jpg`, `png`, `webp`, `gif`), safe local asset paths, or `https://` URLs.
     - Validated all array elements (`amenities[0..7]` and `photos[0..4]`) in `isValidPropertyListing()`.
     - Updated `isAdmin()` to accept verified email + (`request.auth.token.admin == true` OR `/admins/{uid}` OR allowlisted admin email) and required `isVerifiedEmail()` on `/admins/{adminId}` reads.
     - Removed `(resource == null && isVerifiedEmail())` from `soldRecords/closing` `allow get`.
     - Locked `properties` owner edits once `existing().status == 'Sold'` and prevented non-admin edits to admin-verified `Sale` closings (preserving `Rent`/`PG` lease renewal).
     - Restricted notification types `verification_update` and `admin_message` strictly to `isAdmin()`.

3. **DOM XSS, Media URI Injection & Inline Event Handlers (`src/js/main.js`, `src/js/imageUtils.js`, `index.html`)**
   - **Risk**: Dynamic `<img src>` tags, document previews, admin viewer modals, and inline `onerror="..."` HTML attributes rendered user/stored strings without strict URI scheme allowlisting; SVG image uploads were not explicitly blocked client-side; Android `intent://` link construction in `index.html` did not strip `;` or newline characters.
   - **Fix**:
     - Implemented `sanitizeMediaUrl()` in `src/js/imageUtils.js` (allowing only safe `./src/assets/...` / `/src/assets/...` raster files without `..`, base64 raster data URLs `jpeg`/`jpg`/`png`/`webp`/`gif`, and `https:` URLs), blocking `javascript:`, `data:text/html`, `data:image/svg+xml`, `vbscript:`, and protocol-relative URIs.
     - Updated every dynamic image, avatar, upload preview, comment avatar, request thumbnail, closing proof preview, and `openAdminDocViewer()` call in `src/js/main.js` to pass through `sanitizeMediaUrl()`.
     - Blocked `.svg` / `image/svg+xml` uploads and enforced a 15 MB pre-compression file guard in `src/js/imageUtils.js`.
     - Replaced all inline `onerror="..."` attributes with `data-hide-on-error` plus a single CSP-compatible delegated `error` event listener.
     - Sanitized `safeHost`, `safePath`, `safeSearch`, and `safeHash` in `index.html` Android `intent://` fallback construction and added `<meta name="referrer" content="strict-origin-when-cross-origin" />`.

4. **Private Document State Retention & PII Logging (`src/js/main.js`, `src/js/firebase.js`)**
   - **Risk**: Error reporting serialized user `email`, `tenantId`, and `providerInfo`; draft Base64 documents stayed in memory after closing modals or logging out.
   - **Fix**: Scrubbed PII from `handleFirestoreError()` logs/errors; cleared `pendingVerificationBase64`, `state.formPhotos`, `state.soldModalState` document Base64 buffers, and `state.serverVerifiedAdmin` on modal close and sign-out (`detachUserListeners()`).

5. **Production Build, App Check & Firebase Hosting Headers (`firebase.json`, `vite.config.ts`, `src/js/firebase.js`, `.env.example`)**
   - **Risk**: Missing HTTP security headers (CSP, HSTS, `X-Content-Type-Options`, `Permissions-Policy`, COOP) in `firebase.json`; `build.sourcemap` not explicitly disabled; no Firebase App Check initialization.
   - **Fix**:
     - Added strict Content Security Policy with exact SHA-256 digests for all inline scripts (no `'unsafe-inline'` in `script-src`), `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy: same-origin-allow-popups`, and strict `Cache-Control` policies in `firebase.json`.
     - Disabled production source maps (`sourcemap: false`) in `vite.config.ts` and excluded `.md`, rule, blueprint, and config files from hosting deployment via `firebase.json` `ignore`.
     - Added optional Firebase App Check initialization (`ReCaptchaV3Provider` / `ReCaptchaEnterpriseProvider`) in `src/js/firebase.js` configured via `.env.example` (`VITE_FIREBASE_APP_CHECK_SITE_KEY`).

---

## PoC Verification

All checks below were executed non-destructively against local modules, compiled output, and static/lint validators without modifying production Firestore records in `gharana-s`:

1. **URI & Upload Sanitization Checks (Node ESM Verification)**
   - Verified `sanitizeMediaUrl()` returns `""` for:
     - `javascript:alert(1)`
     - `  JaVaScRiPt:alert(document.cookie)`
     - `data:text/html,<script>alert(1)</script>`
     - `data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+`
     - `data:image/svg+xml,<svg onload=alert(1)>`
     - `vbscript:msgbox(1)`
     - `//evil.example.com/payload.png`
     - `../etc/passwd` and `./src/assets/images/../../secret.png`
     - `http://insecure.example.com/photo.jpg`
   - Verified `sanitizeMediaUrl()` preserves valid JPEG Base64 data URLs, bundled `./src/assets/images/...jpg` paths, and `https://` profile/media URLs.
   - Verified `compressImageToBase64()` rejects `.svg` (`image/svg+xml`) and oversized (`> 15 MB`) uploads.

2. **CSP Hash Alignment Check (`index.html` & `dist/index.html` vs `firebase.json`)**
   - Computed SHA-256 digests of every inline `<script>` block in both `index.html` and production-built `dist/index.html`:
     - `sha256-h6U/dBnCUUrH8yr9zeCFUukrWf6/Wh2ZqA78qmoyZXU=` -> present in `firebase.json` CSP
     - `sha256-5XUzFuQ56k33i1lNKdhfLonKezdDWcI298A+eM3HYLA=` -> present in `firebase.json` CSP
     - `sha256-hUEidYVMLJIXrIzX6pWiLYDkAQUkjr1Pr9W3oZ+Ngwg=` -> present in `firebase.json` CSP

3. **Secret Removal, Source Map Exclusion & Static Integrity**
   - `grep -rnE "0852|1-4-7-8-9|ADMIN_PASSCODE|ADMIN_PATTERN_STORAGE_KEY|Draw L-shape|onerror=" src/ index.html dist/` returned zero matches.
   - `find dist -name "*.map"` returned zero source map files in the production bundle.
   - `npx eslint firestore.rules` passed with exit code `0` and zero security-rule lint errors.
   - `npm run build` (`vite build`) and `npm run lint` (`tsc --noEmit`) both succeeded cleanly.
