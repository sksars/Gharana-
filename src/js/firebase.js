import { initializeApp } from 'firebase/app';
import { getAnalytics, isSupported as isAnalyticsSupported } from 'firebase/analytics';
import {
  initializeAppCheck,
  ReCaptchaV3Provider,
  ReCaptchaEnterpriseProvider
} from 'firebase/app-check';
import {
  getAuth,
  initializeAuth,
  indexedDBLocalPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
  inMemoryPersistence,
  browserPopupRedirectResolver,
  GoogleAuthProvider,
  EmailAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  reauthenticateWithPopup,
  reauthenticateWithCredential,
  getIdTokenResult,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  updateProfile,
  reload,
  signOut,
  onAuthStateChanged
} from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  memoryLocalCache,
  doc,
  getDoc,
  getDocFromCache,
  getDocFromServer,
  getDocs,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  collection,
  collectionGroup,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  serverTimestamp,
  writeBatch
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

export let appCheckInstance = null;
function initFirebaseAppCheck() {
  if (typeof window === 'undefined') return null;
  const siteKey = String(import.meta.env?.VITE_FIREBASE_APP_CHECK_SITE_KEY || '').trim();
  if (!siteKey) return null;
  try {
    const providerMode = String(import.meta.env?.VITE_FIREBASE_APP_CHECK_PROVIDER || 'v3').toLowerCase();
    const provider =
      providerMode === 'enterprise'
        ? new ReCaptchaEnterpriseProvider(siteKey)
        : new ReCaptchaV3Provider(siteKey);
    appCheckInstance = initializeAppCheck(app, {
      provider,
      isTokenAutoRefreshEnabled: true
    });
    return appCheckInstance;
  } catch (err) {
    console.warn('App Check initialization skipped:', err?.code || 'unavailable');
    return null;
  }
}
initFirebaseAppCheck();

const configuredDatabaseId =
  firebaseConfig.firestoreDatabaseId && firebaseConfig.firestoreDatabaseId !== '(default)'
    ? firebaseConfig.firestoreDatabaseId
    : undefined;

function canUsePersistentFirestoreCache() {
  try {
    if (typeof window === 'undefined') return false;
    if (typeof indexedDB === 'undefined' || !indexedDB) return false;
    if (isEmbeddedWebView()) return false;
    if (typeof BroadcastChannel === 'undefined') return false;
    return true;
  } catch (_) {
    return false;
  }
}

function initFirestoreDb() {
  const baseSettings = {
    experimentalAutoDetectLongPolling: true,
    ignoreUndefinedProperties: true
  };
  if (canUsePersistentFirestoreCache()) {
    try {
      const settings = {
        ...baseSettings,
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager()
        })
      };
      return configuredDatabaseId
        ? initializeFirestore(app, settings, configuredDatabaseId)
        : initializeFirestore(app, settings);
    } catch (_) {
      // Fall through to memory cache for restricted WebViews
    }
  }
  try {
    const fallbackSettings = {
      ...baseSettings,
      localCache: memoryLocalCache()
    };
    return configuredDatabaseId
      ? initializeFirestore(app, fallbackSettings, configuredDatabaseId)
      : initializeFirestore(app, fallbackSettings);
  } catch (_) {
    return configuredDatabaseId ? getFirestore(app, configuredDatabaseId) : getFirestore(app);
  }
}

function initFirebaseAuth() {
  try {
    return initializeAuth(app, {
      persistence: [
        indexedDBLocalPersistence,
        browserLocalPersistence,
        browserSessionPersistence,
        inMemoryPersistence
      ],
      popupRedirectResolver: browserPopupRedirectResolver
    });
  } catch (_) {
    return getAuth(app);
  }
}

export let analytics = null;
if (typeof window !== 'undefined' && firebaseConfig.measurementId) {
  isAnalyticsSupported()
    .then((supported) => {
      if (supported) {
        analytics = getAnalytics(app);
      }
    })
    .catch(() => {});
}

export const db = initFirestoreDb();
export const auth = initFirebaseAuth();
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const ADMIN_EMAIL = 'sumitatariya2580@gmail.com';
export const ADMIN_EMAILS = ['sumitatariya2580@gmail.com', 'niteshatariya2580@gmail.com'];

export function isAdminEmail(email) {
  return Boolean(email && ADMIN_EMAILS.includes(String(email).toLowerCase()));
}

export async function verifyAdminServerAuthorization(user = auth.currentUser) {
  if (!user || !user.emailVerified) {
    return {
      authorized: false,
      viaCustomClaim: false,
      viaAdminsCollection: false,
      viaAllowlist: false,
      authTimeSeconds: 0
    };
  }

  let viaCustomClaim = false;
  let viaAdminsCollection = false;
  let authTimeSeconds = 0;

  try {
    const tokenResult = await getIdTokenResult(user, true);
    viaCustomClaim = Boolean(tokenResult?.claims?.admin === true || tokenResult?.claims?.role === 'admin');
    authTimeSeconds = Number(tokenResult?.claims?.auth_time || 0);
  } catch (_) {}

  try {
    const adminSnap = await getDocFromServer(doc(db, 'admins', user.uid));
    viaAdminsCollection = adminSnap.exists();
  } catch (_) {
    try {
      const cachedAdminSnap = await getDoc(doc(db, 'admins', user.uid));
      viaAdminsCollection = cachedAdminSnap.exists();
    } catch (_) {}
  }

  const viaAllowlist = isAdminEmail(user.email);
  return {
    authorized: Boolean(viaCustomClaim || viaAdminsCollection || viaAllowlist),
    viaCustomClaim,
    viaAdminsCollection,
    viaAllowlist,
    authTimeSeconds
  };
}

export async function reauthenticateAdminUser(password = '') {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Sign in with an administrator account first.');
  }
  if (!user.emailVerified) {
    throw new Error('Verify your account email address before accessing administrator tools.');
  }

  const providers = Array.isArray(user.providerData) ? user.providerData.map((p) => p.providerId) : [];
  const hasPasswordProvider = providers.includes('password');
  const trimmedPassword = String(password || '');

  if (trimmedPassword) {
    if (!hasPasswordProvider || !user.email) {
      throw new Error('This account uses Google Sign-In. Continue with Google verification instead.');
    }
    const cred = EmailAuthProvider.credential(user.email, trimmedPassword);
    await reauthenticateWithCredential(user, cred);
  } else {
    const reauthProvider = new GoogleAuthProvider();
    reauthProvider.setCustomParameters({
      prompt: 'select_account',
      ...(user.email ? { login_hint: user.email } : {})
    });
    await reauthenticateWithPopup(user, reauthProvider);
  }

  const verification = await verifyAdminServerAuthorization(auth.currentUser);
  if (!verification.authorized) {
    throw new Error('Access restricted to authorized Gharana administrators.');
  }
  return verification;
}

export function isAndroidDevice() {
  if (typeof navigator === 'undefined') return false;
  return /Android/i.test(navigator.userAgent || '');
}

export function isIOSDevice() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && Number(navigator.maxTouchPoints) > 1);
}

export function isEmbeddedAndroidWebView() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/\bwv\b|Android.*Version\/[\d.]+.*Chrome\/[\d.]+/i.test(ua)) return true;
  return /Android/i.test(ua) && /\b(FBAN|FBAV|FB_IAB|Instagram|WhatsApp|Telegram|Line\/|MicroMessenger|Snapchat|LinkedInApp|Twitter|Paytm|PhonePe|Flipkart|GSA\/)\b/i.test(ua);
}

export function isEmbeddedIOSWebView() {
  if (!isIOSDevice() || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/\b(FBAN|FBAV|FBIOS|Instagram|WhatsApp|Telegram|Line\/|MicroMessenger|Snapchat|LinkedInApp|Twitter|GSA\/|CriOS|EdgiOS|FxiOS|OPiOS|Paytm|PhonePe)\b/i.test(ua)) {
    return !/\b(CriOS|EdgiOS|FxiOS|OPiOS)\b/i.test(ua);
  }
  const hasSafari = /Safari\//i.test(ua);
  const isAppleWebKit = /AppleWebKit\//i.test(ua);
  return isAppleWebKit && !hasSafari;
}

export function isEmbeddedWebView() {
  return isEmbeddedAndroidWebView() || isEmbeddedIOSWebView();
}

export function getOpenInChromeIntentUrl(targetUrl = '') {
  if (!isAndroidDevice() || typeof window === 'undefined' || !window.location) return '';
  try {
    const raw = targetUrl || window.location.href;
    const loc = new URL(raw);
    if (loc.protocol !== 'https:' && loc.protocol !== 'http:') return '';
    const scheme = loc.protocol === 'https:' ? 'https' : 'http';
    const safeHost = String(loc.host || '').replace(/[^a-zA-Z0-9.:-]/g, '');
    const safePath = String(loc.pathname || '/').replace(/[\r\n;]/g, '');
    const safeSearch = String(loc.search || '').replace(/[\r\n;]/g, '');
    const safeHash = String(loc.hash || '').replace(/[\r\n;]/g, '');
    if (!safeHost) return '';
    const fallback = encodeURIComponent(loc.href);
    return `intent://${safeHost}${safePath}${safeSearch}${safeHash}#Intent;scheme=${scheme};package=com.android.chrome;S.browser_fallback_url=${fallback};end`;
  } catch (_) {
    return '';
  }
}

export function isOfflineFirestoreError(error) {
  const code = error?.code ? String(error.code).toLowerCase() : '';
  const msg = (error instanceof Error ? error.message : String(error || '')).toLowerCase();
  return (
    code === 'unavailable' ||
    msg.includes('the client is offline') ||
    msg.includes('client is offline') ||
    msg.includes('could not reach cloud firestore backend') ||
    msg.includes("backend didn't respond") ||
    msg.includes('failed to get document from cache')
  );
}

export const OperationType = Object.freeze({
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write'
});

export function handleFirestoreError(error, operationType, path) {
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null
    },
    operationType,
    path
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (isOfflineFirestoreError(error)) {
      const browserOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
      if (browserOnline) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        try {
          await getDocFromServer(doc(db, 'test', 'connection'));
          return;
        } catch (retryError) {
          if (isOfflineFirestoreError(retryError)) {
            console.warn('Firestore backend unreachable right now; continuing in offline cache mode until connection recovers.');
          }
          return;
        }
      }
      console.warn('Browser is offline; Firestore will sync automatically once online.');
    }
  }
}

export async function checkGoogleRedirectResult() {
  try {
    return await getRedirectResult(auth);
  } catch (error) {
    console.warn('Google redirect sign-in check:', error?.code || error);
    return null;
  }
}

export async function signInWithGoogle() {
  if (isEmbeddedWebView()) {
    const webViewErr = new Error('Google Sign-In is blocked inside this in-app WebView. Please use Email & Password above or open Gharana in Chrome/Safari.');
    webViewErr.code = 'auth/webview-blocked';
    throw webViewErr;
  }
  try {
    return await signInWithPopup(auth, googleProvider);
  } catch (err) {
    const code = err?.code || '';
    const shouldFallbackToRedirect =
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment' ||
      code === 'auth/web-storage-unsupported';

    let inIframe = false;
    try {
      inIframe = window.self !== window.top;
    } catch (_) {
      inIframe = true;
    }

    if (shouldFallbackToRedirect && !inIframe) {
      await signInWithRedirect(auth, googleProvider);
      return null;
    }
    throw err;
  }
}

export async function signUpWithEmail(displayName, email, password) {
  const cred = await createUserWithEmailAndPassword(auth, email, password);
  if (displayName && cred.user) {
    await updateProfile(cred.user, { displayName: displayName.trim().slice(0, 80) });
  }
  if (cred.user) {
    try {
      await sendEmailVerification(cred.user);
    } catch (err) {
      console.warn('Verification email could not be dispatched immediately:', err);
    }
  }
  return cred;
}

export async function signInWithEmail(email, password) {
  return signInWithEmailAndPassword(auth, email, password);
}

export async function resetPasswordEmail(email) {
  return sendPasswordResetEmail(auth, email);
}

export async function resendVerificationEmail() {
  if (!auth.currentUser) throw new Error('No signed-in user.');
  return sendEmailVerification(auth.currentUser);
}

export async function refreshCurrentUser() {
  if (!auth.currentUser) return null;
  await reload(auth.currentUser);
  return auth.currentUser;
}

export async function signOutUser() {
  return signOut(auth);
}

export {
  onAuthStateChanged,
  doc,
  getDoc,
  getDocFromCache,
  getDocs,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  collection,
  collectionGroup,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  serverTimestamp,
  writeBatch
};
