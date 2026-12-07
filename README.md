# Gharana — Verified Housing & Property Listings

Real-time housing marketplace built with Vite, Tailwind CSS, and Firebase (Authentication & Firestore).

## Local Development

```bash
npm install
npm run dev
```

Build and verify locally:

```bash
npm run lint
npx eslint firestore.rules
npm run build
npm run preview
```

---

## Deploying from GitHub

This repository includes workflows for **both** GitHub Pages and Firebase Hosting.

### Option 1: GitHub Pages (Recommended for instant GitHub hosting)

1. Push this project to your GitHub repository's `main` branch.
2. Open your repository on GitHub and go to **Settings → Pages**.
3. Under **Build and deployment → Source**, select **GitHub Actions**.
4. The workflow in `.github/workflows/deploy-pages.yml` will automatically build `dist/` and publish your site to `https://<your-username>.github.io/<your-repo>/`.
5. **Authorize your GitHub Pages domain in Firebase Auth**:
   - Open [Firebase Console → Authentication → Settings → Authorized domains](https://console.firebase.google.com/project/seraphic-fort-r4cnq/authentication/settings).
   - Click **Add domain** and add `<your-username>.github.io`.

### Option 2: Firebase Hosting via GitHub Actions

1. Generate a Firebase service account JSON key from [Firebase Console → Project Settings → Service accounts](https://console.firebase.google.com/project/seraphic-fort-r4cnq/settings/serviceaccounts/adminsdk) (or run `firebase init hosting:github`).
2. In your GitHub repository, go to **Settings → Secrets and variables → Actions** and create a repository secret named:
   - `FIREBASE_SERVICE_ACCOUNT`
3. Push to `main` (or trigger **Build and Deploy to Firebase Hosting** manually from the **Actions** tab).

### Firebase Auth & Rules Checklist

- To enable **Email/Password Sign-In**, turn on **Email/Password** in [Firebase Console → Authentication → Sign-in method](https://console.firebase.google.com/project/seraphic-fort-r4cnq/authentication/providers).
- Before sharing publicly, review `firestore.rules` to ensure all access permissions match your production requirements.
