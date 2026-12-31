import QRCode from 'qrcode';

export const LISTING_FEE_AMOUNT = 9;
export const LISTING_FEE_AMOUNT_FIXED = '9.00';
export const LISTING_FEE_CURRENCY = 'INR';

const UPI_ID_REGEX = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,63}$/;
const UTR_REGEX = /^\d{12}$/;
const TXN_REF_REGEX = /^GHR-[A-Z0-9]{6,20}$/;

export function getMerchantUpiConfig() {
  const rawUpiId = String(import.meta.env?.VITE_UPI_ID || '').trim();
  const rawPayeeName = String(import.meta.env?.VITE_UPI_PAYEE_NAME || 'Gharana').trim();
  const payeeName = rawPayeeName.slice(0, 60) || 'Gharana';
  const configured = UPI_ID_REGEX.test(rawUpiId);
  return {
    configured,
    upiId: configured ? rawUpiId : '',
    payeeName
  };
}

export function isValidUpiId(val) {
  return UPI_ID_REGEX.test(String(val || '').trim());
}

export function normalizeUtrInput(val) {
  return String(val || '').replace(/\D/g, '').slice(0, 12);
}

export function isValidUtr(val) {
  return UTR_REGEX.test(String(val || '').trim());
}

export function isValidTransactionRef(val) {
  return TXN_REF_REGEX.test(String(val || '').trim());
}

export function generateListingTxnRef() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(10);
    crypto.getRandomValues(bytes);
    for (let i = 0; i < bytes.length; i += 1) {
      suffix += alphabet[bytes[i] % alphabet.length];
    }
  } else {
    suffix = `${Date.now().toString(36).toUpperCase()}ABCDEF`.slice(-10);
  }
  return `GHR-${suffix}`;
}

export function isAndroidBrowser() {
  if (typeof navigator === 'undefined') return false;
  return /Android/i.test(navigator.userAgent || '');
}

export function isIOSBrowser() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && Number(navigator.maxTouchPoints) > 1);
}

export function buildUpiQueryString({ upiId, payeeName, txnRef, note }) {
  const entries = [
    ['pa', String(upiId || '').trim()],
    ['pn', String(payeeName || 'Gharana').trim().slice(0, 60)],
    ['am', LISTING_FEE_AMOUNT_FIXED],
    ['cu', LISTING_FEE_CURRENCY],
    ['tr', String(txnRef || '').trim().slice(0, 35)],
    ['tn', String(note || 'Gharana Property Listing Fee').trim().slice(0, 50)]
  ];
  if (typeof URLSearchParams === 'function') {
    const params = new URLSearchParams();
    entries.forEach(([k, v]) => params.set(k, v));
    return params.toString();
  }
  return entries.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
}

export function buildUpiIntentUrl({ upiId, payeeName, txnRef, note, app = 'any' }) {
  if (!isValidUpiId(upiId) || !isValidTransactionRef(txnRef)) return '';
  const query = buildUpiQueryString({ upiId, payeeName, txnRef, note });
  const baseUrl = `upi://pay?${query}`;

  if (app === 'any') {
    return baseUrl;
  }

  if (isIOSBrowser()) {
    const iosSchemeMap = {
      gpay: `tez://upi/pay?${query}`,
      phonepe: `phonepe://pay?${query}`,
      paytm: `paytmmp://pay?${query}`
    };
    return iosSchemeMap[app] || baseUrl;
  }

  if (!isAndroidBrowser()) {
    return baseUrl;
  }

  const packageMap = {
    gpay: 'com.google.android.apps.nbu.paisa.user',
    phonepe: 'com.phonepe.app',
    paytm: 'net.one97.paytm'
  };
  const pkg = packageMap[app];
  if (!pkg) return baseUrl;

  let fallbackParam = '';
  try {
    if (typeof window !== 'undefined' && window.location && /^https?:\/\//i.test(window.location.href)) {
      fallbackParam = `S.browser_fallback_url=${encodeURIComponent(window.location.href)};`;
    }
  } catch (_) {}
  return `intent://pay?${query}#Intent;scheme=upi;package=${pkg};${fallbackParam}end`;
}

export async function generateUpiQrDataUrl(upiUrl) {
  const safeUrl = String(upiUrl || '').trim();
  if (!safeUrl.startsWith('upi://pay?')) return '';
  try {
    return await QRCode.toDataURL(safeUrl, {
      width: 240,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#1c1917',
        light: '#ffffff'
      }
    });
  } catch (_) {
    // Fallback to offline SVG data URL for WebViews where HTML5 canvas export is restricted
    const svg = await QRCode.toString(safeUrl, {
      type: 'svg',
      width: 240,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#1c1917',
        light: '#ffffff'
      }
    });
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }
}
