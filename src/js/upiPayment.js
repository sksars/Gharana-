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

export function buildUpiQueryString({ upiId, payeeName, txnRef, note }) {
  const params = new URLSearchParams();
  params.set('pa', String(upiId || '').trim());
  params.set('pn', String(payeeName || 'Gharana').trim().slice(0, 60));
  params.set('am', LISTING_FEE_AMOUNT_FIXED);
  params.set('cu', LISTING_FEE_CURRENCY);
  params.set('tr', String(txnRef || '').trim().slice(0, 35));
  params.set('tn', String(note || 'Gharana Property Listing Fee').trim().slice(0, 50));
  return params.toString();
}

export function buildUpiIntentUrl({ upiId, payeeName, txnRef, note, app = 'any' }) {
  if (!isValidUpiId(upiId) || !isValidTransactionRef(txnRef)) return '';
  const query = buildUpiQueryString({ upiId, payeeName, txnRef, note });
  const baseUrl = `upi://pay?${query}`;

  if (!isAndroidBrowser() || app === 'any') {
    return baseUrl;
  }

  const packageMap = {
    gpay: 'com.google.android.apps.nbu.paisa.user',
    phonepe: 'com.phonepe.app',
    paytm: 'net.one97.paytm'
  };
  const pkg = packageMap[app];
  if (!pkg) return baseUrl;
  return `intent://pay?${query}#Intent;scheme=upi;package=${pkg};end`;
}

export async function generateUpiQrDataUrl(upiUrl) {
  const safeUrl = String(upiUrl || '').trim();
  if (!safeUrl.startsWith('upi://pay?')) return '';
  return QRCode.toDataURL(safeUrl, {
    width: 240,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#1c1917',
      light: '#ffffff'
    }
  });
}
