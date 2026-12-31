import { registerSW } from 'virtual:pwa-register';
import {
  auth,
  db,
  isEmbeddedAndroidWebView,
  isEmbeddedWebView,
  getOpenInChromeIntentUrl,
  isOfflineFirestoreError,
  checkGoogleRedirectResult,
  OperationType,
  handleFirestoreError,
  testConnection,
  signInWithGoogle,
  signUpWithEmail,
  signInWithEmail,
  resetPasswordEmail,
  signOutUser,
  onAuthStateChanged,
  doc,
  getDoc,
  getDocFromCache,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  where,
  limit,
  onSnapshot,
  serverTimestamp,
  writeBatch
} from './firebase.js';
import {
  compressImageToBase64,
  estimateBase64KB,
  escapeHtml,
  sanitizeMediaUrl,
  loadImageElement,
  drawResizedImageToCanvas,
  exportResizedImageToBase64
} from './imageUtils.js';
import {
  buildUserActivityProfile,
  getAIRecommendations,
  getSimilarPropertiesForDetail,
  recordPropertyActivity,
  recordSearchActivity,
  removePropertyFromAIActivity,
  runAISearchAndRecommendations,
  scorePropertyForUser
} from './aiEngine.js';
import {
  getPropertyShareUrl
} from './receiptUtils.js';
import {
  LISTING_FEE_AMOUNT,
  LISTING_FEE_CURRENCY,
  buildUpiIntentUrl,
  generateListingTxnRef,
  generateUpiQrDataUrl,
  getMerchantUpiConfig,
  isValidTransactionRef,
  isValidUtr,
  normalizeUtrInput
} from './upiPayment.js';

const MAX_PROPERTY_PHOTOS = 5;
const EXPLORE_PAGE_STEP = 6;
const VIEW_BATCH_SIZE = 6;
const DB_QUERY_STEP = 6;
const DATA_SAVER_DB_STEP = 4;
const FALLBACK_PROPERTY_IMAGE = './src/assets/images/listing_city_apartment_1796656292130.jpg';

function detectInitialDataSaver() {
  try {
    const saved = localStorage.getItem('gharana_data_saver');
    if (saved === '1') return true;
    if (saved === '0') return false;
    const conn = navigator && (navigator.connection || navigator.mozConnection || navigator.webkitConnection);
    if (conn) {
      if (conn.saveData) return true;
      if (['slow-2g', '2g'].includes(String(conn.effectiveType || '').toLowerCase())) return true;
    }
  } catch (_) {}
  return false;
}

const INITIAL_DATA_SAVER = detectInitialDataSaver();

function safeMediaSrc(url, fallback = FALLBACK_PROPERTY_IMAGE) {
  return sanitizeMediaUrl(url, fallback);
}

function safeStorageGet(key, fallback = '') {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch (_) {
    return fallback;
  }
}

function safeStorageSet(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch (_) {}
}

function safeScrollToTop() {
  try {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } catch (_) {
    try {
      window.scrollTo(0, 0);
    } catch (__) {}
  }
}

function safeScrollIntoView(el) {
  if (!el || typeof el.scrollIntoView !== 'function') return;
  try {
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (_) {
    try {
      el.scrollIntoView(true);
    } catch (__) {}
  }
}

function findClosest(target, selector) {
  if (!target) return null;
  let el = target.nodeType === 1 ? target : target.parentElement;
  if (!el) return null;
  if (typeof el.closest === 'function') {
    return el.closest(selector);
  }
  const matchesFn = el.matches || el.webkitMatchesSelector || el.msMatchesSelector;
  while (el && el.nodeType === 1) {
    if (matchesFn && matchesFn.call(el, selector)) return el;
    el = el.parentElement;
  }
  return null;
}

async function copyTextToClipboard(text) {
  const value = String(text || '');
  if (!value) return false;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function' && (typeof window === 'undefined' || window.isSecureContext !== false)) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch (_) {}
  try {
    if (typeof document === 'undefined' || !document.body) return false;
    const ta = document.createElement('textarea');
    ta.value = value;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.left = '-9999px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    if (typeof ta.setSelectionRange === 'function') {
      ta.setSelectionRange(0, value.length);
    }
    const ok = Boolean(document.execCommand && document.execCommand('copy'));
    if (ta.parentNode) ta.parentNode.removeChild(ta);
    return ok;
  } catch (_) {
    return false;
  }
}

function syncAmenityOptionSelections() {
  document.querySelectorAll('.amenity-checkbox').forEach((cb) => {
    const label = findClosest(cb, '.amenity-option');
    if (label) {
      label.classList.toggle('is-selected', Boolean(cb.checked));
    }
  });
}

function syncAuthWebViewHelp(forceShow = false) {
  const helpBox = document.getElementById('auth-webview-help');
  const chromeBtn = document.getElementById('auth-open-chrome-btn');
  if (!helpBox) return;
  const shouldShow = forceShow || isEmbeddedWebView();
  helpBox.classList.toggle('hidden', !shouldShow);
  if (chromeBtn) {
    const intentUrl = getOpenInChromeIntentUrl();
    if (intentUrl && shouldShow) {
      chromeBtn.setAttribute('href', intentUrl);
      chromeBtn.classList.remove('hidden');
    } else {
      chromeBtn.classList.add('hidden');
    }
  }
}

let isRestoringHistory = false;

const state = {
  user: null,
  authReady: false,
  profile: null,
  listings: [],
  myListings: [],
  notifications: [],
  notificationsLoaded: false,
  initialNotificationsLoaded: false,
  knownNotificationIds: new Set(),
  savedMap: new Map(),
  listingPaymentsMap: new Map(),
  listingPayment: {
    txnRef: '',
    utr: '',
    qrDataUrl: '',
    qrForRef: ''
  },
  activeView: 'explore',
  editorReturnView: 'my-listings',
  detailReturnView: 'explore',
  ownerProfileReturnView: 'property-detail',
  settingsReturnView: 'explore',
  editorStep: 1,
  activeModal: '',
  historyDepth: 0,
  currentDetailProperty: null,
  viewedOwner: null,
  publicProfileSyncedUid: null,
  profileTab: 'listings',
  myListingsTab: 'all',
  authModalMode: 'signin',
  authCooldowns: {
    resetPasswordUntil: 0
  },
  photoResizeSession: null,
  soldModalState: {
    propertyId: '',
    propertyTitle: '',
    propertyStatus: 'Available',
    listingType: 'Sale',
    ownerId: '',
    sellerName: '',
    role: 'seller',
    buyerId: '',
    requestId: '',
    buyerName: '',
    saleAmount: 0,
    soldDate: '',
    agreementStartDate: '',
    agreementEndDate: '',
    agreementMonths: 11,
    agreementEndEdited: false,
    securityDeposit: 0,
    sellerSubmitted: false,
    sellerPropertyDocBase64: '',
    sellerPropertyDocName: '',
    sellerPaymentDocBase64: '',
    sellerPaymentDocName: '',
    sellerNotes: '',
    buyerSubmitted: false,
    buyerDocBase64: '',
    buyerDocName: '',
    buyerPaymentDocBase64: '',
    buyerPaymentDocName: '',
    buyerNotes: '',
    closingStatus: 'awaiting_buyer',
    adminVerificationStatus: 'pending',
    adminReviewNote: '',
    existingCreatedAt: null,
    returnViewAfterSold: null
  },
  filters: {
    search: '',
    listingType: 'All',
    category: 'All',
    bedrooms: 'All',
    sort: 'ai-match'
  },
  exploreMode: 'ai',
  exploreTypeFilter: 'All',
  deletedPropertyIds: new Set(),
  checkedMissingPropertyIds: new Set(),
  randomRanks: new Map(),
  knownListingIds: new Set(),
  initialListingsLoaded: false,
  savedLoaded: false,
  myListingsLoaded: false,
  visibleCount: EXPLORE_PAGE_STEP,
  searchVisibleCount: VIEW_BATCH_SIZE,
  savedVisibleCount: VIEW_BATCH_SIZE,
  myListingsVisibleCount: VIEW_BATCH_SIZE,
  profileListingsVisibleCount: VIEW_BATCH_SIZE,
  profileSavedVisibleCount: VIEW_BATCH_SIZE,
  exploreExtraCycles: [],
  hasUserScrolledExplore: false,
  lastExploreAppendAt: 0,
  lastViewLoadAt: 0,
  dbQueryLimit: INITIAL_DATA_SAVER ? DATA_SAVER_DB_STEP : DB_QUERY_STEP,
  savedQueryLimit: INITIAL_DATA_SAVER ? DATA_SAVER_DB_STEP : DB_QUERY_STEP,
  myListingsQueryLimit: INITIAL_DATA_SAVER ? DATA_SAVER_DB_STEP : DB_QUERY_STEP,
  isLoadingMore: false,
  loadingMoreViews: new Set(),
  dataSaver: INITIAL_DATA_SAVER,
  theme: {
    mode: safeStorageGet('gharana_theme_mode') || safeStorageGet('aangan_theme_mode') || 'light',
    accent: safeStorageGet('gharana_theme_accent') || safeStorageGet('aangan_theme_accent') || 'sage',
    fontScale: safeStorageGet('gharana_font_scale') || safeStorageGet('aangan_font_scale') || 'standard'
  },
  pwaDeferredPrompt: null,
  pwaInstalled: false,
  formPhotos: [],
  pendingDeleteId: null,
  pendingSoldId: null,
  updatingStatusIds: new Set(),
  propertyComments: [],
  commentsLoaded: false,
  commentsLimit: 20,
  commentsPropertyId: null,
  commentDraft: '',
  editingCommentId: null,
  deletingCommentId: null,
  unsubs: {
    publicListings: null,
    profile: null,
    saved: null,
    myListings: null,
    notifications: null,
    propertyComments: null,
    listingPayments: null
  }
};

// ---------- Helpers ----------

function showToast(message, variant = 'default') {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = 'toast-item pointer-events-auto rounded-xl px-4 py-3 text-xs font-medium flex items-center justify-between gap-3 transition-opacity duration-200';
  if (variant === 'error') {
    toast.style.backgroundColor = '#b42318';
    toast.style.color = '#ffffff';
  }
  toast.textContent = message;
  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    setTimeout(() => toast.remove(), 220);
  }, 3200);
}

function formatINR(amount, listingType) {
  const num = Number(amount) || 0;
  let formatted = '';
  if (num >= 10000000) {
    formatted = `₹${(num / 10000000).toFixed(2).replace(/\.00$/, '')} Cr`;
  } else if (num >= 100000) {
    formatted = `₹${(num / 100000).toFixed(2).replace(/\.00$/, '')} L`;
  } else {
    formatted = `₹${num.toLocaleString('en-IN')}`;
  }
  if (listingType === 'Rent' || listingType === 'PG') {
    return `${formatted}/mo`;
  }
  return formatted;
}

function getInitials(name) {
  const clean = (name || 'User').trim();
  const parts = clean.split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

function sanitizeContactPhone(raw) {
  const cleaned = String(raw || '').trim().replace(/[^0-9+]/g, '');
  const hasPlus = cleaned.startsWith('+');
  const digits = cleaned.replace(/\+/g, '');
  if (digits.length < 7 || digits.length > 15) return '';
  return hasPlus ? `+${digits}` : digits;
}

function isValidContactEmail(raw) {
  const email = String(raw || '').trim();
  if (!email || email.length > 160) return false;
  return /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(email);
}

function buildTelUrl(phone) {
  const safe = sanitizeContactPhone(phone);
  return safe ? `tel:${safe}` : '';
}

function buildWhatsappUrl(phone, propertyTitle = '', shareUrl = '') {
  const safe = sanitizeContactPhone(phone);
  if (!safe) return '';
  let digits = safe.replace(/\+/g, '');
  if (digits.length === 10) {
    digits = `91${digits}`;
  }
  const msgParts = [`Hi, I am interested in your property listing "${String(propertyTitle || 'Property').slice(0, 80)}" on Gharana.`];
  if (shareUrl && /^https?:\/\//i.test(shareUrl)) {
    msgParts.push(shareUrl);
  }
  return `https://wa.me/${digits}?text=${encodeURIComponent(msgParts.join(' '))}`;
}

function buildMailtoUrl(email, propertyTitle = '', shareUrl = '') {
  const clean = String(email || '').trim();
  if (!isValidContactEmail(clean)) return '';
  const subject = `Inquiry about: ${String(propertyTitle || 'Property Listing').slice(0, 80)}`;
  const bodyLines = [`Hi, I saw your property listing "${String(propertyTitle || 'Property').slice(0, 80)}" on Gharana and would like to connect.`];
  if (shareUrl && /^https?:\/\//i.test(shareUrl)) {
    bodyLines.push('', `Listing link: ${shareUrl}`);
  }
  return `mailto:${clean}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(bodyLines.join('\n'))}`;
}

function requireSignedInUser(actionText = 'continue') {
  if (!state.user) {
    showToast(`Please sign in to ${actionText}.`);
    openAuthModal('signin');
    return false;
  }
  return true;
}

function updateNotificationsBadge() {
  const badge = document.getElementById('header-notifications-badge');
  if (!badge) return;
  const unreadCount = state.notifications.filter((n) => !n.isRead).length;
  if (!state.user || unreadCount === 0) {
    badge.classList.add('hidden');
    badge.textContent = '0';
  } else {
    badge.classList.remove('hidden');
    badge.textContent = unreadCount > 9 ? '9+' : String(unreadCount);
  }
}

function getActiveExploreListings() {
  return state.listings.filter((item) => item && !state.deletedPropertyIds.has(item.id));
}

function getAIActivityContext() {
  return {
    uid: state.user?.uid || 'guest',
    savedMap: state.savedMap,
    outgoingRequests: [],
    profile: state.profile
  };
}

function ensureRandomRanks(items) {
  items.forEach((item) => {
    if (!state.randomRanks.has(item.id)) {
      // Newly added live items after initial load float near the top so users see them right away
      const rank = state.initialListingsLoaded ? -Date.now() + Math.random() : Math.random();
      state.randomRanks.set(item.id, rank);
    }
  });
}

function shuffleExploreFeed() {
  state.exploreMode = 'discovery';
  state.randomRanks.clear();
  getActiveExploreListings().forEach((item) => {
    state.randomRanks.set(item.id, Math.random());
  });
  state.visibleCount = EXPLORE_PAGE_STEP;
  state.exploreExtraCycles = [];
  state.hasUserScrolledExplore = false;
  renderExploreView();
  showToast('Property order shuffled.');
}

function getExploreOrderedListings(items) {
  if (state.exploreMode === 'ai') {
    const ctx = getAIActivityContext();
    const prefProfile = buildUserActivityProfile({ ...ctx, allListings: items });
    return [...items].sort((a, b) => {
      const sa = scorePropertyForUser(a, prefProfile).score;
      const sb = scorePropertyForUser(b, prefProfile).score;
      if (Math.abs(sb - sa) > 0.25) return sb - sa;
      const ta = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
      const tb = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
      return tb - ta;
    });
  }
  ensureRandomRanks(items);
  return [...items].sort((a, b) => (state.randomRanks.get(a.id) ?? 0) - (state.randomRanks.get(b.id) ?? 0));
}

function getAISearchResult(items) {
  return runAISearchAndRecommendations(items, state.filters, getAIActivityContext());
}

function filterAndSortListings(items) {
  return getAISearchResult(items).matched.map((m) => m.item);
}

// ---------- Flash / Splash Screen ----------

function initSplashScreen() {
  const splash = document.getElementById('splash-screen');
  const skipBtn = document.getElementById('skip-splash-btn');
  if (!splash) return;

  const hideSplash = () => {
    splash.classList.add('is-hidden');
  };

  const timer = setTimeout(hideSplash, state.dataSaver ? 200 : 550);
  skipBtn?.addEventListener('click', () => {
    clearTimeout(timer);
    hideSplash();
  });
}

// ---------- Friendly Theme & Data Saver Settings (Dedicated Settings Page) ----------

function applyDataSaver(enabled, showFeedback = false) {
  state.dataSaver = Boolean(enabled);
  document.documentElement.setAttribute('data-data-saver', state.dataSaver ? 'true' : 'false');
  safeStorageSet('gharana_data_saver', state.dataSaver ? '1' : '0');

  const toggleBtn = document.getElementById('settings-data-saver-toggle');
  if (toggleBtn) {
    toggleBtn.setAttribute('aria-checked', state.dataSaver ? 'true' : 'false');
  }

  const descEl = document.getElementById('settings-data-saver-desc');
  if (descEl) {
    descEl.textContent = state.dataSaver
      ? 'Active — smaller batches, tighter photo compression, and reduced animations'
      : 'Loads smaller batches, compresses uploads tighter, and reduces animations for slow or limited mobile data';
  }

  if (showFeedback) {
    showToast(state.dataSaver ? 'Data Saver enabled for faster low-data browsing.' : 'Data Saver turned off.');
  }
}

function applyTheme(nextTheme, persistToFirestore = false) {
  state.theme = { ...state.theme, ...nextTheme };
  const root = document.documentElement;

  if (state.theme.mode === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
  root.setAttribute('data-accent', state.theme.accent);
  root.setAttribute('data-font-scale', state.theme.fontScale);

  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) {
    themeMeta.setAttribute('content', state.theme.mode === 'dark' ? '#141311' : '#f6f3ed');
  }

  safeStorageSet('gharana_theme_mode', state.theme.mode);
  safeStorageSet('gharana_theme_accent', state.theme.accent);
  safeStorageSet('gharana_font_scale', state.theme.fontScale);

  updateSettingsPageControls();

  if (persistToFirestore && state.user && state.profile) {
    const userRef = doc(db, 'users', state.user.uid);
    updateDoc(userRef, {
      themeMode: state.theme.mode,
      themeAccent: state.theme.accent,
      fontScale: state.theme.fontScale,
      updatedAt: serverTimestamp()
    }).catch((err) => handleFirestoreError(err, OperationType.UPDATE, `users/${state.user.uid}`));
  }
}

function updateSettingsPageControls() {
  document.querySelectorAll('.theme-mode-btn').forEach((btn) => {
    const active = btn.getAttribute('data-theme-mode') === state.theme.mode;
    btn.style.backgroundColor = active ? 'var(--bg-surface)' : 'transparent';
    btn.style.borderColor = active ? 'var(--border-strong)' : 'transparent';
    btn.style.color = active ? 'var(--text-primary)' : 'var(--text-secondary)';
    btn.style.boxShadow = active ? '0 1px 3px rgba(0, 0, 0, 0.08)' : 'none';
  });

  document.querySelectorAll('.theme-accent-btn').forEach((btn) => {
    const active = btn.getAttribute('data-theme-accent') === state.theme.accent;
    btn.style.borderColor = active ? 'var(--accent-primary)' : 'var(--border-hairline)';
    btn.style.backgroundColor = active ? 'var(--accent-soft)' : 'var(--bg-surface)';
  });

  document.querySelectorAll('.font-scale-btn').forEach((btn) => {
    const active = btn.getAttribute('data-font-scale') === state.theme.fontScale;
    btn.style.backgroundColor = active ? 'var(--bg-surface)' : 'transparent';
    btn.style.borderColor = active ? 'var(--border-strong)' : 'transparent';
    btn.style.color = active ? 'var(--text-primary)' : 'var(--text-secondary)';
    btn.style.boxShadow = active ? '0 1px 3px rgba(0, 0, 0, 0.08)' : 'none';
  });
}

// ---------- Navigation, Views & Phone Back-Button History ----------

function buildHistorySnapshot(override = {}) {
  return {
    app: 'gharana',
    view: state.activeView || 'explore',
    detailId: state.activeView === 'property-detail' ? state.currentDetailProperty?.id || '' : '',
    editorStep: state.editorStep || 1,
    closingStep: state.closingStep || 1,
    modal: state.activeModal || '',
    ...override
  };
}

function pushAppHistory(override = {}) {
  if (isRestoringHistory || typeof window === 'undefined' || !window.history?.pushState) return;
  try {
    const snap = buildHistorySnapshot(override);
    state.historyDepth += 1;
    window.history.pushState(snap, '', window.location.pathname + window.location.search + (window.location.hash || ''));
  } catch (_) {}
}

function replaceAppHistory(override = {}) {
  if (typeof window === 'undefined' || !window.history?.replaceState) return;
  try {
    const snap = buildHistorySnapshot(override);
    window.history.replaceState(snap, '', window.location.pathname + window.location.search + (window.location.hash || ''));
  } catch (_) {}
}

function goBackInApp(fallbackView = 'explore') {
  if (state.historyDepth > 0 && typeof window !== 'undefined' && window.history?.back) {
    window.history.back();
    return;
  }
  switchView(fallbackView, { pushHistory: false });
}

function hideModalDomById(modalId) {
  if (!modalId) return;
  if (modalId === 'comments-modal') {
    document.getElementById('comments-modal')?.classList.add('hidden');
    state.editingCommentId = null;
    state.deletingCommentId = null;
  } else if (modalId === 'photo-resize-modal') {
    state.photoResizeSession = null;
    document.getElementById('photo-resize-modal')?.classList.add('hidden');
  } else if (modalId === 'notifications-modal') {
    document.getElementById('notifications-modal')?.classList.add('hidden');
  } else if (modalId === 'auth-modal') {
    document.getElementById('auth-modal')?.classList.add('hidden');
  } else if (modalId === 'install-guide-modal') {
    document.getElementById('install-guide-modal')?.classList.add('hidden');
  }
  if (state.activeModal === modalId) {
    state.activeModal = '';
  }
}

function hideAllOverlayModalsDom() {
  [
    'comments-modal',
    'photo-resize-modal',
    'notifications-modal',
    'auth-modal',
    'install-guide-modal'
  ].forEach(hideModalDomById);
  state.activeModal = '';
}

function openOverlayModalHistory(modalId) {
  if (!modalId) return;
  if (state.activeModal === modalId) return;
  const hadOtherModal = Boolean(state.activeModal);
  if (hadOtherModal) {
    hideModalDomById(state.activeModal);
  }
  state.activeModal = modalId;
  if (hadOtherModal) {
    replaceAppHistory({ modal: modalId });
  } else {
    pushAppHistory({ modal: modalId });
  }
}

function dismissOverlayModal(modalId, silent = false) {
  if (!modalId) return;
  if (!silent && !isRestoringHistory && state.activeModal === modalId && window.history.state?.modal === modalId && state.historyDepth > 0) {
    window.history.back();
    return;
  }
  hideModalDomById(modalId);
  if (silent && window.history.state?.modal === modalId) {
    replaceAppHistory({ modal: '' });
  }
}

function handleAppPopState(event) {
  const target = event?.state && event.state.app === 'gharana' ? event.state : { view: 'explore', detailId: '', editorStep: 1, closingStep: 1, modal: '' };
  isRestoringHistory = true;
  if (state.historyDepth > 0) state.historyDepth -= 1;

  try {
    const targetModal = target.modal || '';
    if (state.activeModal && state.activeModal !== targetModal) {
      hideModalDomById(state.activeModal);
    }

    const targetView = target.view || 'explore';

    if (targetView === 'property-detail' && target.detailId && state.currentDetailProperty?.id !== target.detailId) {
      openPropertyDetail(target.detailId, state.detailReturnView || 'explore', false).finally(() => {
        isRestoringHistory = false;
      });
      return;
    }

    if (targetView === 'property-editor') {
      state.editorStep = Math.min(4, Math.max(1, Number(target.editorStep) || 1));
    }

    if (state.activeView !== targetView) {
      switchView(targetView, { pushHistory: false });
    } else if (targetView === 'property-editor') {
      renderEditorStepUI();
    }
  } finally {
    isRestoringHistory = false;
  }
}

function switchView(viewName, options = {}) {
  const { pushHistory = true, replaceHistory = false } = options;
  if (['requests', 'verify', 'admin', 'property-closing'].includes(viewName)) {
    viewName = 'explore';
  }
  const prevView = state.activeView;
  const hadActiveModal = Boolean(state.activeModal);

  if (hadActiveModal) {
    hideAllOverlayModalsDom();
  }

  if (
    viewName === 'settings' &&
    !['settings', 'privacy-policy', 'terms'].includes(prevView)
  ) {
    state.settingsReturnView = prevView || 'explore';
  }
  state.activeView = viewName;
  if (viewName !== 'property-detail') {
    hideModalDomById('comments-modal');
    detachPropertyCommentsListener();
  }

  document.querySelectorAll('.view-section').forEach((section) => {
    section.classList.add('hidden');
  });
  document.getElementById(`view-${viewName}`)?.classList.remove('hidden');

  document.querySelectorAll('[data-nav]').forEach((el) => {
    if (el.classList.contains('nav-link')) {
      el.classList.toggle('active', el.getAttribute('data-nav') === viewName);
    }
    if (el.classList.contains('mobile-nav-btn')) {
      const isActive = el.getAttribute('data-nav') === viewName;
      el.classList.toggle('accent-text', isActive);
      el.classList.toggle('text-muted-theme', !isActive);
    }
  });

  if (viewName === 'property-editor') {
    renderEditorStepUI();
  }

  if (!isRestoringHistory) {
    const nextSnap = buildHistorySnapshot({ modal: '' });
    if (replaceHistory || hadActiveModal) {
      replaceAppHistory(nextSnap);
    } else if (pushHistory && (prevView !== viewName || viewName === 'property-detail')) {
      pushAppHistory(nextSnap);
    }
  }

  safeScrollToTop();
  renderAllViews();
}

function updateHeaderPrimaryAction() {
  const btn = document.getElementById('header-primary-btn');
  if (!btn) return;
  const isSettingsActive = ['settings', 'privacy-policy', 'terms'].includes(state.activeView);
  btn.setAttribute('aria-pressed', isSettingsActive ? 'true' : 'false');
  btn.classList.toggle('btn-accent', isSettingsActive);
  btn.classList.toggle('btn-outline', !isSettingsActive);
}

// ---------- Property Card Rendering ----------

function renderTrustLabel() {
  return `<span class="text-xs text-muted-theme">Direct Lister</span>`;
}

function renderPropertySkeletonCardsHtml(count = 6, variant = 'grid') {
  return Array.from({ length: count })
    .map(() => {
      if (variant === 'square') {
        return `<div class="aspect-square rounded-lg sm:rounded-xl surface-subtle animate-pulse"></div>`;
      }
      if (variant === 'mini') {
        return `
          <div class="surface-card rounded-2xl p-4 flex flex-col justify-between gap-3.5 animate-pulse">
            <div class="flex items-start gap-3.5">
              <div class="w-24 h-24 rounded-xl surface-subtle shrink-0"></div>
              <div class="flex-1 space-y-2 min-w-0 pt-0.5">
                <div class="h-2.5 w-20 rounded surface-subtle"></div>
                <div class="h-4 w-4/5 rounded surface-subtle"></div>
                <div class="h-2.5 w-3/5 rounded surface-subtle"></div>
                <div class="h-4 w-24 rounded surface-subtle"></div>
              </div>
            </div>
            <div class="pt-3 border-t border-hairline flex items-center justify-between gap-2">
              <div class="h-3 w-20 rounded surface-subtle"></div>
              <div class="flex items-center gap-1.5">
                <div class="h-8 w-16 rounded-xl surface-subtle"></div>
                <div class="h-8 w-16 rounded-xl surface-subtle"></div>
              </div>
            </div>
          </div>
        `;
      }
      return `
        <div class="surface-card rounded-2xl overflow-hidden flex flex-col animate-pulse">
          <div class="p-2.5 pb-0">
            <div class="aspect-[16/10] rounded-xl surface-subtle"></div>
          </div>
          <div class="p-4 pt-3.5 space-y-3">
            <div class="space-y-1.5">
              <div class="h-2.5 w-28 rounded surface-subtle"></div>
              <div class="h-4 w-4/5 rounded surface-subtle"></div>
              <div class="h-4 w-2/3 rounded surface-subtle"></div>
            </div>
            <div class="h-11 rounded-xl surface-subtle"></div>
            <div class="pt-3 border-t border-hairline flex items-center justify-between gap-2">
              <div class="h-5 w-24 rounded surface-subtle"></div>
              <div class="flex items-center gap-1.5">
                <div class="h-9 w-16 rounded-xl surface-subtle"></div>
                <div class="h-9 w-16 rounded-xl surface-subtle"></div>
              </div>
            </div>
          </div>
        </div>
      `;
    })
    .join('');
}

function renderLoadMoreFooterHtml({ shownCount, totalCount, hasMoreInDb = false, isLoading = false, btnId, entityLabel = 'properties' }) {
  const hasMore = shownCount < totalCount || hasMoreInDb;
  if (!hasMore && totalCount <= VIEW_BATCH_SIZE) return '';

  const countText = `Showing ${shownCount} of ${totalCount}${hasMoreInDb ? '+' : ''} ${entityLabel}`;
  return `
    <div class="col-span-full mt-7 flex flex-col items-center justify-center gap-3 text-center">
      <p class="text-xs text-muted-theme tabular-nums">${escapeHtml(countText)}</p>
      ${
        hasMore
          ? isLoading
            ? `
              <div class="inline-flex items-center gap-2 text-xs font-medium text-secondary-theme py-1.5">
                <span class="w-4 h-4 rounded-full border-2 border-[var(--border-strong)] border-t-[var(--accent-primary)] animate-spin"></span>
                <span>Loading more ${escapeHtml(entityLabel)}...</span>
              </div>
            `
            : `
              <button type="button" id="${escapeHtml(btnId)}" class="btn-outline px-5 py-2 rounded-xl text-xs font-semibold cursor-pointer">
                Load More
              </button>
            `
          : ''
      }
    </div>
  `;
}

function isRentalListingType(listingType) {
  return listingType === 'Rent' || listingType === 'PG';
}

function findPropertyById(propertyId) {
  if (!propertyId) return null;
  return (
    state.myListings.find((l) => l.id === propertyId) ||
    state.listings.find((l) => l.id === propertyId) ||
    (state.currentDetailProperty?.id === propertyId ? state.currentDetailProperty : null) ||
    state.viewedOwner?.listings?.find((l) => l.id === propertyId) ||
    null
  );
}

function getTenantActiveRentals() {
  return [];
}

function getUserRentalWarnings() {
  return [];
}

function checkAndWarnRentalExpiry() {
  // Rental agreement tracking and expiry warnings removed for RERA Act 2016 listings-only compliance.
  if (!state.user) return;
  updateNotificationsBadge();
}

function renderRentalTimerHtml() {
  return '';
}

async function sharePropertyListing(propertyItem) {
  if (!propertyItem?.id) return;
  const shareUrl = getPropertyShareUrl(propertyItem.id);
  const priceText = formatINR(propertyItem.price, propertyItem.listingType);
  const title = `${propertyItem.title || 'Property'} · Gharana`;
  const text = `${propertyItem.title} (${priceText}) in ${propertyItem.locality}, ${propertyItem.city} — View on Gharana:`;

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, text, url: shareUrl });
      return;
    } catch (err) {
      if (err?.name === 'AbortError') return;
    }
  }

  const copied = await copyTextToClipboard(shareUrl);
  if (copied) {
    showToast(`Property link copied: ${shareUrl}`);
  } else {
    showToast(`Share link: ${shareUrl}`);
  }
}

function handleDeepLinkPropertyFromUrl() {
  const hash = (window.location.hash || '').trim();
  let propId = '';
  const hashMatch = hash.match(/^#property-(.+)$/i);
  if (hashMatch && hashMatch[1]) {
    try {
      propId = decodeURIComponent(hashMatch[1]).trim();
    } catch (_) {
      propId = hashMatch[1].trim();
    }
  }
  if (!propId) {
    try {
      const qs = new URLSearchParams(window.location.search || '');
      propId = (qs.get('property') || '').trim();
    } catch (_) {}
  }
  if (propId && state.currentDetailProperty?.id !== propId) {
    openPropertyDetail(propId, 'explore', false);
  }
}

function buildPropertyCardHtml(item, options = {}) {
  const isSaved = state.savedMap.has(item.id);
  const coverPhoto = safeMediaSrc(item.photos && item.photos[0]);
  const priceText = formatINR(item.price, item.listingType);
  const isListLayout = options.layout === 'list';
  const aiBadge = options.aiBadge ? String(options.aiBadge) : '';
  const aiReason = options.aiReason ? String(options.aiReason) : '';
  const returnViewAttr = options.returnView ? ` data-return-view="${escapeHtml(options.returnView)}"` : '';
  const isSold = item.status === 'Sold';
  const isBookedOrSold = item.status === 'Booked' || isSold;
  const statusText = isSold ? 'Sold' : item.status === 'Booked' ? 'Owner Closed' : 'Listed';
  const soldStampHtml = isSold
    ? `<span class="sold-stamp pointer-events-none absolute top-2.5 left-2.5 px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase leading-none shadow-sm">Sold</span>`
    : '';

  if (isListLayout) {
    return `
      <article class="property-card rounded-2xl overflow-hidden flex flex-col sm:flex-row" data-property-id="${escapeHtml(item.id)}">
        <div class="p-2.5 sm:pr-0 sm:w-72 shrink-0">
          <div class="relative aspect-[16/10] sm:aspect-auto sm:h-full sm:min-h-[190px] rounded-xl overflow-hidden surface-subtle">
            <div class="w-full h-full cursor-pointer" data-action="open-detail" data-id="${escapeHtml(item.id)}"${returnViewAttr}>
              <img
                src="${escapeHtml(coverPhoto)}"
                alt="${escapeHtml(item.title)}"
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                data-hide-on-error="display"
                class="w-full h-full object-cover ${isSold ? 'opacity-80' : ''}"
              />
            </div>
            ${soldStampHtml}
            <button
              type="button"
              data-action="toggle-save"
              data-id="${escapeHtml(item.id)}"
              aria-label="${isSaved ? 'Remove from saved' : 'Save property'}"
              title="${isSaved ? 'Saved' : 'Save property'}"
              class="card-media-save-btn ${isSaved ? 'is-saved' : ''} absolute top-2.5 right-2.5 w-10 h-10 rounded-xl flex items-center justify-center cursor-pointer"
            >
              <svg width="17" height="17" viewBox="0 0 24 24" fill="${isSaved ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
              </svg>
            </button>
            <div class="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/75 via-black/25 to-transparent"></div>
            <div class="pointer-events-none absolute bottom-2.5 left-3 right-3 flex items-center justify-between text-[11px] font-semibold text-white">
              <span>${escapeHtml(item.listingType)} &middot; ${escapeHtml(item.category)}</span>
              ${isBookedOrSold ? `<span>${escapeHtml(statusText)}</span>` : ''}
            </div>
          </div>
        </div>
        <div class="flex-1 p-5 sm:p-6 flex flex-col justify-between gap-4 min-w-0">
          <div class="flex items-start justify-between gap-4">
            <div class="min-w-0">
              ${aiBadge ? `<p class="text-xs font-semibold accent-text mb-1">${escapeHtml(aiBadge)}</p>` : ''}
              <h3 class="font-display text-xl font-semibold text-primary-theme cursor-pointer hover:underline truncate" data-action="open-detail" data-id="${escapeHtml(item.id)}">
                ${escapeHtml(item.title)}
              </h3>
              <p class="text-xs sm:text-sm text-secondary-theme mt-1 truncate">${escapeHtml(item.locality)}, ${escapeHtml(item.city)}</p>
              ${aiReason ? `<p class="text-[11px] accent-text mt-1.5 truncate">${escapeHtml(aiReason)}</p>` : ''}
            </div>
            <p class="font-display text-xl font-bold text-primary-theme tabular-nums whitespace-nowrap shrink-0">${escapeHtml(priceText)}</p>
          </div>
          <div class="pt-3.5 border-t border-hairline flex flex-wrap items-center justify-between gap-3">
            <div class="flex flex-wrap items-center gap-2.5 text-xs text-secondary-theme tabular-nums">
              <span>${Number(item.bedrooms)} BHK</span>
              <span aria-hidden="true">&middot;</span>
              <span>${Number(item.areaSqFt).toLocaleString('en-IN')} sq.ft</span>
              <span aria-hidden="true">&middot;</span>
              ${renderTrustLabel(Boolean(item.ownerVerified))}
            </div>
            <div class="flex items-center gap-2">
              <button type="button" data-action="share-property" data-id="${escapeHtml(item.id)}" class="btn-outline px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer min-h-[44px] sm:min-h-[38px]" title="Share property link">
                Share
              </button>
              <button type="button" data-action="open-detail" data-id="${escapeHtml(item.id)}" class="btn-accent px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer min-h-[44px] sm:min-h-[38px]">
                View Details
              </button>
            </div>
          </div>
        </div>
      </article>
    `;
  }

  return `
    <article class="property-card rounded-2xl overflow-hidden flex flex-col h-full" data-property-id="${escapeHtml(item.id)}">
      <div class="relative aspect-[16/10] overflow-hidden surface-subtle">
        <div class="w-full h-full cursor-pointer" data-action="open-detail" data-id="${escapeHtml(item.id)}"${returnViewAttr}>
          <img
            src="${escapeHtml(coverPhoto)}"
            alt="${escapeHtml(item.title)}"
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            data-hide-on-error="display"
            class="w-full h-full object-cover ${isSold ? 'opacity-80' : ''}"
          />
        </div>
        ${soldStampHtml}
        <button
          type="button"
          data-action="toggle-save"
          data-id="${escapeHtml(item.id)}"
          aria-label="${isSaved ? 'Remove from saved' : 'Save property'}"
          title="${isSaved ? 'Saved' : 'Save property'}"
          class="card-media-save-btn ${isSaved ? 'is-saved' : ''} absolute top-2.5 right-2.5 w-10 h-10 rounded-full flex items-center justify-center cursor-pointer"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="${isSaved ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
          </svg>
        </button>
        <div class="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/65 to-transparent"></div>
        <div class="pointer-events-none absolute bottom-2.5 left-3 right-3 flex items-center justify-between gap-2 text-[11px] font-semibold text-white">
          <span class="truncate">${escapeHtml(item.listingType)} &middot; ${escapeHtml(item.category)}</span>
          ${isBookedOrSold ? `<span class="shrink-0 opacity-95">${escapeHtml(statusText)}</span>` : ''}
        </div>
      </div>

      <div class="p-4 flex-1 flex flex-col justify-between gap-3">
        <div class="space-y-1 min-w-0 cursor-pointer" data-action="open-detail" data-id="${escapeHtml(item.id)}"${returnViewAttr}>
          <div class="flex items-baseline justify-between gap-2">
            <p class="font-display text-lg font-bold text-primary-theme tabular-nums whitespace-nowrap">${escapeHtml(priceText)}</p>
            <span class="text-xs text-muted-theme tabular-nums whitespace-nowrap shrink-0">${Number(item.bedrooms)} BHK &middot; ${Number(item.areaSqFt).toLocaleString('en-IN')} sq.ft</span>
          </div>
          <h3 class="font-semibold text-[15px] leading-snug text-primary-theme line-clamp-1">
            ${escapeHtml(item.title)}
          </h3>
          <p class="text-xs text-secondary-theme truncate flex items-center gap-1">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="shrink-0 text-muted-theme" aria-hidden="true">
              <path d="M21 10c0 7-9 13-9 13S3 17 3 10a9 9 0 0 1 18 0Z" />
              <circle cx="12" cy="10" r="3" />
            </svg>
            <span class="truncate">${escapeHtml(item.locality)}, ${escapeHtml(item.city)}</span>
          </p>
        </div>

        <div class="pt-3 border-t border-hairline flex items-center gap-2">
          <button
            type="button"
            data-action="open-detail"
            data-id="${escapeHtml(item.id)}"${returnViewAttr}
            class="btn-accent flex-1 py-2.5 sm:py-2 rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer min-h-[42px] sm:min-h-[38px]"
          >
            View Details
          </button>
          <button
            type="button"
            data-action="share-property"
            data-id="${escapeHtml(item.id)}"
            title="Share property link"
            aria-label="Share property"
            class="btn-outline w-11 h-[42px] sm:w-9 sm:h-[38px] rounded-xl inline-flex items-center justify-center shrink-0 cursor-pointer"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="18" cy="5" r="3" />
              <circle cx="6" cy="12" r="3" />
              <circle cx="18" cy="19" r="3" />
              <path d="m8.59 13.51 6.83 3.98M15.41 6.51l-6.82 3.98" />
            </svg>
          </button>
        </div>
      </div>
    </article>
  `;
}

// ---------- Render Clean Explore (AI Activity Personalized + Infinite Scroll) ----------

function updateExploreModeButtons() {
  document.querySelectorAll('.explore-mode-btn').forEach((btn) => {
    const active = btn.getAttribute('data-explore-mode') === state.exploreMode;
    btn.classList.toggle('btn-accent', active);
    btn.classList.toggle('text-secondary-theme', !active);
  });
  document.querySelectorAll('.explore-type-btn').forEach((btn) => {
    const active = (btn.getAttribute('data-explore-type') || 'All') === (state.exploreTypeFilter || 'All');
    btn.classList.toggle('btn-accent', active);
    btn.classList.toggle('surface-subtle', !active);
    btn.classList.toggle('text-secondary-theme', !active);
  });
}

function getExploreDisplayFeed() {
  const allActive = getActiveExploreListings();
  const typeFilter = state.exploreTypeFilter || 'All';
  const source = typeFilter === 'All' ? allActive : allActive.filter((item) => item.listingType === typeFilter);
  const ordered = getExploreOrderedListings(source);
  const base = ordered.slice(0, state.visibleCount);
  const extraFiltered = typeFilter === 'All' ? state.exploreExtraCycles : [];
  return {
    source,
    ordered,
    feedItems: [...base, ...extraFiltered]
  };
}

function updateExploreStatusText(sourceCount, feedCount) {
  const statsEl = document.getElementById('live-stats-summary');
  const progressEl = document.getElementById('explore-feed-progress');
  const typeFilter = state.exploreTypeFilter || 'All';

  if (statsEl) {
    const typeLabel = typeFilter === 'All' ? '' : ` for ${typeFilter}`;
    statsEl.textContent =
      sourceCount > 0
        ? `${sourceCount} ${sourceCount === 1 ? 'property' : 'properties'}${typeLabel}`
        : `No properties found${typeLabel}`;
  }

  if (progressEl) {
    progressEl.textContent =
      feedCount > 0
        ? `Showing ${feedCount} ${feedCount === 1 ? 'listing' : 'listings'}`
        : 'No properties match this filter';
  }
}

function renderExploreAIRecommendations() {
  const aiWrap = document.getElementById('explore-ai-recommendations');
  if (!aiWrap) return;
  aiWrap.classList.add('hidden');
  aiWrap.innerHTML = '';
}

function renderExploreView() {
  const container = document.getElementById('explore-listings-container');
  const aiWrap = document.getElementById('explore-ai-recommendations');
  const statsEl = document.getElementById('live-stats-summary');
  const progressEl = document.getElementById('explore-feed-progress');
  updateExploreModeButtons();
  if (!container) return;

  container.className = 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6';
  aiWrap?.classList.add('hidden');

  if (!state.initialListingsLoaded) {
    if (statsEl) statsEl.textContent = 'Loading properties...';
    if (progressEl) progressEl.textContent = 'Loading properties...';
    container.innerHTML = renderPropertySkeletonCardsHtml(EXPLORE_PAGE_STEP, 'grid');
    return;
  }

  const { source, feedItems } = getExploreDisplayFeed();
  updateExploreStatusText(source.length, feedItems.length);

  if (feedItems.length === 0) {
    const isFiltered = (state.exploreTypeFilter || 'All') !== 'All';
    container.innerHTML = `
      <div class="col-span-full surface-card rounded-2xl p-10 text-center">
        <p class="font-display text-xl font-semibold text-primary-theme mb-2">${
          isFiltered ? `No ${escapeHtml(state.exploreTypeFilter)} properties yet` : 'No properties listed yet'
        }</p>
        <p class="text-sm text-secondary-theme mb-5">${
          isFiltered ? 'Try switching to All to browse every listing.' : 'Upload the first property with up to 5 photos.'
        }</p>
        ${
          isFiltered
            ? `<button type="button" id="explore-clear-type-btn" class="btn-outline px-5 py-2.5 rounded-xl text-sm font-semibold cursor-pointer">Show All Properties</button>`
            : `<button type="button" id="explore-empty-upload-btn" class="btn-accent px-5 py-2.5 rounded-xl text-sm font-semibold cursor-pointer">+ Upload Property</button>`
        }
      </div>
    `;
    document.getElementById('explore-clear-type-btn')?.addEventListener('click', () => {
      state.exploreTypeFilter = 'All';
      state.visibleCount = EXPLORE_PAGE_STEP;
      renderExploreView();
    });
    document.getElementById('explore-empty-upload-btn')?.addEventListener('click', () => openPropertyEditorPage(null, 'explore'));
    return;
  }

  container.innerHTML = feedItems.map((item) => buildPropertyCardHtml(item, { layout: 'grid' })).join('');
}

function loadMoreExploreProperties() {
  if (state.activeView !== 'explore' || !state.initialListingsLoaded || state.isLoadingMore) return;
  const now = Date.now();
  if (now - state.lastExploreAppendAt < 300) return;

  const container = document.getElementById('explore-listings-container');
  if (!container) return;

  const { source, ordered } = getExploreDisplayFeed();
  if (source.length === 0) return;

  const canRevealMore = state.visibleCount < ordered.length;
  const canFetchMoreFromDb = state.listings.length > 0 && state.listings.length >= state.dbQueryLimit && state.dbQueryLimit < 200;

  if (!canRevealMore && !canFetchMoreFromDb && !state.hasUserScrolledExplore) {
    return;
  }

  state.isLoadingMore = true;
  const progressEl = document.getElementById('explore-feed-progress');
  if (progressEl) progressEl.textContent = 'Loading more homes...';

  setTimeout(() => {
    if (canFetchMoreFromDb && state.visibleCount >= state.listings.length) {
      const pageStep = state.dataSaver ? DATA_SAVER_DB_STEP : EXPLORE_PAGE_STEP;
      const dbStep = state.dataSaver ? DATA_SAVER_DB_STEP : DB_QUERY_STEP;
      state.visibleCount += pageStep;
      state.dbQueryLimit = Math.min(200, state.dbQueryLimit + dbStep);
      state.hasUserScrolledExplore = false;
      state.lastExploreAppendAt = Date.now();
      attachPublicListingsListener();
    } else if (canRevealMore) {
      const nextSlice = ordered.slice(state.visibleCount, state.visibleCount + EXPLORE_PAGE_STEP);
      state.visibleCount += nextSlice.length;
      if (nextSlice.length > 0) {
        container.insertAdjacentHTML(
          'beforeend',
          nextSlice.map((item) => buildPropertyCardHtml(item, { layout: 'grid' })).join('')
        );
      }
      state.hasUserScrolledExplore = false;
      state.lastExploreAppendAt = Date.now();
      updateExploreStatusText(source.length, state.visibleCount + state.exploreExtraCycles.length);
    } else {
      const shuffledBatch = [...source]
        .sort(() => Math.random() - 0.5)
        .slice(0, Math.min(EXPLORE_PAGE_STEP, source.length));
      if (shuffledBatch.length > 0) {
        state.exploreExtraCycles.push(...shuffledBatch);
        container.insertAdjacentHTML(
          'beforeend',
          shuffledBatch.map((item) => buildPropertyCardHtml(item, { layout: 'grid' })).join('')
        );
      }
      state.hasUserScrolledExplore = false;
      state.lastExploreAppendAt = Date.now();
      updateExploreStatusText(source.length, Math.min(ordered.length, state.visibleCount) + state.exploreExtraCycles.length);
    }

    state.isLoadingMore = false;
  }, 180);
}

function loadMoreViewBatch(viewKey, onLoad) {
  if (state.loadingMoreViews.has(viewKey)) return;
  const now = Date.now();
  if (now - state.lastViewLoadAt < 250) return;

  state.loadingMoreViews.add(viewKey);
  state.lastViewLoadAt = now;
  renderAllViews();

  setTimeout(() => {
    onLoad();
    state.loadingMoreViews.delete(viewKey);
    renderAllViews();
  }, 180);
}

function loadMoreSearchProperties() {
  const source = getActiveExploreListings();
  const filtered = filterAndSortListings(source);
  const hasMoreLocal = state.searchVisibleCount < filtered.length;
  const hasMoreInDb = state.listings.length > 0 && state.listings.length >= state.dbQueryLimit && state.dbQueryLimit < 200;
  if (!hasMoreLocal && !hasMoreInDb) return;

  loadMoreViewBatch('search', () => {
    state.searchVisibleCount += VIEW_BATCH_SIZE;
    if (state.searchVisibleCount >= filtered.length && hasMoreInDb) {
      state.dbQueryLimit = Math.min(200, state.dbQueryLimit + DB_QUERY_STEP);
      attachPublicListingsListener();
    }
  });
}

function loadMoreSavedProperties() {
  if (!state.user) return;
  const hasMoreLocal = state.savedVisibleCount < state.savedMap.size;
  const hasMoreInDb = state.savedMap.size >= state.savedQueryLimit && state.savedQueryLimit < 200;
  if (!hasMoreLocal && !hasMoreInDb) return;

  loadMoreViewBatch('saved', () => {
    state.savedVisibleCount += VIEW_BATCH_SIZE;
    if (state.savedVisibleCount >= state.savedMap.size && hasMoreInDb) {
      state.savedQueryLimit = Math.min(200, state.savedQueryLimit + DB_QUERY_STEP);
      attachSavedListener(state.user.uid);
    }
  });
}

function loadMoreMyListings() {
  if (!state.user) return;
  const hasMoreLocal = state.myListingsVisibleCount < state.myListings.length;
  const hasMoreInDb = state.myListings.length >= state.myListingsQueryLimit && state.myListingsQueryLimit < 200;
  if (!hasMoreLocal && !hasMoreInDb) return;

  loadMoreViewBatch('my-listings', () => {
    state.myListingsVisibleCount += VIEW_BATCH_SIZE;
    if (state.myListingsVisibleCount >= state.myListings.length && hasMoreInDb) {
      state.myListingsQueryLimit = Math.min(200, state.myListingsQueryLimit + DB_QUERY_STEP);
      attachMyListingsListener(state.user.uid);
    }
  });
}

function loadMoreProfileItems(tab) {
  if (!state.user) return;
  if (tab === 'saved') {
    const hasMoreLocal = state.profileSavedVisibleCount < state.savedMap.size;
    const hasMoreInDb = state.savedMap.size >= state.savedQueryLimit && state.savedQueryLimit < 200;
    if (!hasMoreLocal && !hasMoreInDb) return;
    loadMoreViewBatch('profile-saved', () => {
      state.profileSavedVisibleCount += VIEW_BATCH_SIZE;
      if (state.profileSavedVisibleCount >= state.savedMap.size && hasMoreInDb) {
        state.savedQueryLimit = Math.min(200, state.savedQueryLimit + DB_QUERY_STEP);
        attachSavedListener(state.user.uid);
      }
    });
  } else {
    const hasMoreLocal = state.profileListingsVisibleCount < state.myListings.length;
    const hasMoreInDb = state.myListings.length >= state.myListingsQueryLimit && state.myListingsQueryLimit < 200;
    if (!hasMoreLocal && !hasMoreInDb) return;
    loadMoreViewBatch('profile-listings', () => {
      state.profileListingsVisibleCount += VIEW_BATCH_SIZE;
      if (state.profileListingsVisibleCount >= state.myListings.length && hasMoreInDb) {
        state.myListingsQueryLimit = Math.min(200, state.myListingsQueryLimit + DB_QUERY_STEP);
        attachMyListingsListener(state.user.uid);
      }
    });
  }
}

function checkActiveViewScrollBottom() {
  const docEl = document.documentElement;
  if (window.innerHeight + window.scrollY < docEl.scrollHeight - 280) return;

  if (state.activeView === 'explore') {
    loadMoreExploreProperties();
  } else if (state.activeView === 'search') {
    loadMoreSearchProperties();
  } else if (state.activeView === 'saved') {
    loadMoreSavedProperties();
  } else if (state.activeView === 'my-listings') {
    loadMoreMyListings();
  } else if (state.activeView === 'profile') {
    loadMoreProfileItems(state.profileTab);
  } else if (state.activeView === 'owner-profile') {
    loadMoreOwnerListings();
  }
}

function initExploreSentinelObserver() {
  const sentinel = document.getElementById('explore-load-sentinel');
  if (sentinel && typeof IntersectionObserver !== 'undefined') {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            loadMoreExploreProperties();
          }
        });
      },
      { rootMargin: '240px' }
    );
    observer.observe(sentinel);
  }

  window.addEventListener(
    'scroll',
    () => {
      if (state.activeView === 'explore') {
        state.hasUserScrolledExplore = true;
      }
      checkActiveViewScrollBottom();
    },
    { passive: true }
  );

  window.addEventListener(
    'wheel',
    (e) => {
      if (e.deltaY <= 0) return;
      if (state.activeView === 'explore') {
        state.hasUserScrolledExplore = true;
      }
      checkActiveViewScrollBottom();
    },
    { passive: true }
  );

  window.addEventListener(
    'touchmove',
    () => {
      if (state.activeView === 'explore') {
        state.hasUserScrolledExplore = true;
      }
      checkActiveViewScrollBottom();
    },
    { passive: true }
  );
}

// ---------- Render Dedicated Search Property Page (AI Search + Similar Keyword Recommendations) ----------

function applySearchQuickQuery(queryStr) {
  state.filters.search = queryStr;
  state.searchVisibleCount = VIEW_BATCH_SIZE;
  const input = document.getElementById('search-input');
  if (input) input.value = queryStr;
  recordSearchActivity(state.user?.uid || 'guest', queryStr, state.filters);
  renderSearchView();
}

function renderSearchView() {
  const container = document.getElementById('search-listings-container');
  const summaryEl = document.getElementById('search-results-summary');
  const insightsEl = document.getElementById('search-ai-insights');
  const relatedEl = document.getElementById('search-related-recommendations');
  if (!container) return;

  if (!state.initialListingsLoaded) {
    if (summaryEl) summaryEl.textContent = 'Loading properties...';
    relatedEl?.classList.add('hidden');
    container.innerHTML = renderPropertySkeletonCardsHtml(VIEW_BATCH_SIZE, 'grid');
    return;
  }

  const source = getActiveExploreListings();
  const { matched, related, summaryTags, hasSearchOrFilters } = getAISearchResult(source);

  if (summaryEl) {
    summaryEl.textContent = `${matched.length} ${matched.length === 1 ? 'property' : 'properties'} matched${
      related.length > 0 ? ` · ${related.length} similar recommended` : ''
    }`;
  }

  if (insightsEl) {
    const liveCities = Array.from(new Set(source.map((p) => (p.city || '').trim()).filter(Boolean))).slice(0, 2);
    const sampleQueries = ['2bhk rent', 'Furnished apartment', 'Villa', ...liveCities].slice(0, 5);

    if (summaryTags.length > 0) {
      insightsEl.innerHTML = `
        <span class="font-semibold accent-text shrink-0">AI Understood:</span>
        <span class="text-secondary-theme">${summaryTags.map((t) => escapeHtml(t)).join(' &middot; ')}</span>
      `;
    } else {
      insightsEl.innerHTML = `
        <span class="font-semibold text-muted-theme shrink-0">Try AI Search:</span>
        ${sampleQueries
          .map(
            (q) => `
            <button type="button" data-ai-quick-query="${escapeHtml(q)}" class="btn-outline px-2.5 py-1 rounded-lg text-[11px] font-medium cursor-pointer">
              ${escapeHtml(q)}
            </button>
          `
          )
          .join('')}
      `;
      insightsEl.querySelectorAll('[data-ai-quick-query]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const qVal = btn.getAttribute('data-ai-quick-query') || '';
          applySearchQuickQuery(qVal);
        });
      });
    }
  }

  if (matched.length === 0) {
    container.innerHTML = `
      <div class="col-span-full surface-card rounded-2xl p-8 sm:p-10 text-center">
        <p class="font-display text-xl font-semibold text-primary-theme mb-2">No exact matches found</p>
        <p class="text-sm text-secondary-theme mb-5">
          ${
            related.length > 0
              ? 'Check the similar keyword-recommended homes below, or adjust your filters.'
              : 'Try another city, locality, or reset your filters.'
          }
        </p>
        <button type="button" id="search-empty-reset-btn" class="btn-outline px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer">
          Reset Filters
        </button>
      </div>
    `;
    document.getElementById('search-empty-reset-btn')?.addEventListener('click', resetSearchFilters);
  } else {
    const visibleEntries = matched.slice(0, state.searchVisibleCount);
    const hasMoreInDb = state.listings.length > 0 && state.listings.length >= state.dbQueryLimit && state.dbQueryLimit < 200;
    const footerHtml = renderLoadMoreFooterHtml({
      shownCount: visibleEntries.length,
      totalCount: matched.length,
      hasMoreInDb,
      isLoading: state.loadingMoreViews.has('search'),
      btnId: 'search-load-more-btn',
      entityLabel: 'properties'
    });

    container.innerHTML = `${visibleEntries
      .map((entry) =>
        buildPropertyCardHtml(entry.item, {
          layout: 'grid',
          aiBadge: state.filters.search.trim() ? `${entry.matchPercent}% Match` : '',
          aiReason: entry.signals.length > 0 ? `Matched: ${entry.signals.slice(0, 3).join(' · ')}` : ''
        })
      )
      .join('')}${footerHtml}`;
    document.getElementById('search-load-more-btn')?.addEventListener('click', loadMoreSearchProperties);
  }

  if (relatedEl) {
    if (related.length === 0) {
      relatedEl.classList.add('hidden');
      relatedEl.innerHTML = '';
    } else {
      const heading = hasSearchOrFilters
        ? 'Similar & Recommended From Your Search'
        : 'Recommended Based on Your Activity';
      const subtext = hasSearchOrFilters
        ? 'Related (milti-julti) properties matching your search keywords, location, or budget'
        : 'AI suggestions tailored to homes you recently viewed and saved';
      relatedEl.classList.remove('hidden');
      relatedEl.innerHTML = `
        <div class="pt-6 border-t border-hairline space-y-4">
          <div>
            <p class="text-xs font-semibold accent-text">Suggested for You</p>
            <h3 class="font-display text-2xl font-semibold text-primary-theme">${escapeHtml(heading)}</h3>
            <p class="text-xs text-secondary-theme mt-0.5">${escapeHtml(subtext)}</p>
          </div>
          <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            ${related
              .map((rec) =>
                buildPropertyCardHtml(rec.item, {
                  layout: 'grid',
                  aiBadge: `${rec.matchPercent}% Similar`,
                  aiReason: rec.reason
                })
              )
              .join('')}
          </div>
        </div>
      `;
    }
  }
}

// ---------- Render Clean Saved, My Listings, Verify, Profile ----------

function renderSavedView() {
  const container = document.getElementById('saved-listings-container');
  const countBadge = document.getElementById('nav-saved-count');
  const subtitleEl = document.getElementById('saved-subtitle');
  if (countBadge) countBadge.textContent = String(state.savedMap.size);
  if (subtitleEl) {
    subtitleEl.textContent = state.user
      ? `${state.savedMap.size} saved ${state.savedMap.size === 1 ? 'home' : 'homes'}`
      : 'Your bookmarked homes';
  }
  if (!container) return;

  if (!state.user) {
    container.innerHTML = `
      <div class="surface-card rounded-2xl p-10 text-center max-w-xl mx-auto">
        <h3 class="font-display text-2xl font-semibold text-primary-theme mb-2">Sign in to view saved homes</h3>
        <p class="text-sm text-secondary-theme mb-6">Your bookmarked properties sync in real time across devices once you sign in.</p>
        <button type="button" id="saved-signin-btn" class="btn-accent px-6 py-2.5 rounded-xl text-sm font-medium cursor-pointer">
          Sign In to Continue
        </button>
      </div>
    `;
    document.getElementById('saved-signin-btn')?.addEventListener('click', handleSignInClick);
    return;
  }

  if (!state.savedLoaded) {
    container.innerHTML = `<div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">${renderPropertySkeletonCardsHtml(VIEW_BATCH_SIZE, 'mini')}</div>`;
    return;
  }

  if (state.savedMap.size === 0) {
    container.innerHTML = `
      <div class="surface-card rounded-2xl p-10 text-center max-w-xl mx-auto">
        <h3 class="font-display text-2xl font-semibold text-primary-theme mb-2">No saved properties yet</h3>
        <p class="text-sm text-secondary-theme mb-6">Tap Save on any home in Explore or Search to keep your shortlist here.</p>
        <button type="button" id="saved-browse-btn" class="btn-accent px-5 py-2.5 rounded-xl text-sm font-medium cursor-pointer">
          Explore Homes
        </button>
      </div>
    `;
    document.getElementById('saved-browse-btn')?.addEventListener('click', () => switchView('explore'));
    return;
  }

  pruneStaleSavedProperties();

  const liveById = new Map(state.listings.map((item) => [item.id, item]));
  const allSaved = Array.from(state.savedMap.values()).filter(
    (s) => !state.deletedPropertyIds.has(s.propertyId)
  );
  const visibleSaved = allSaved.slice(0, state.savedVisibleCount);
  const cardsHtml = visibleSaved
    .map((saved) => {
      const fullItem = liveById.get(saved.propertyId);
      const title = fullItem?.title || saved.title || 'Saved Property';
      const listingType = fullItem?.listingType || saved.listingType || 'Rent';
      const city = fullItem?.city || saved.city || '';
      const locality = fullItem?.locality || '';
      const price = fullItem?.price ?? saved.price ?? 0;
      const cover = safeMediaSrc((fullItem?.photos && fullItem.photos[0]) || saved.coverPhoto);
      const bhkText = fullItem?.bedrooms ? ` · ${fullItem.bedrooms} BHK` : '';
      const locationText = locality ? `${locality}, ${city}` : city;

      return `
        <article class="property-card rounded-2xl p-4 flex flex-col justify-between gap-3.5 h-full">
          <div class="flex items-start gap-3.5 min-w-0">
            <div class="w-24 h-24 rounded-xl overflow-hidden surface-subtle shrink-0 cursor-pointer" data-action="open-detail" data-id="${escapeHtml(saved.propertyId)}">
              <img src="${escapeHtml(cover)}" alt="${escapeHtml(title)}" loading="lazy" decoding="async" referrerPolicy="no-referrer" class="w-full h-full object-cover" />
            </div>

            <div class="flex-1 min-w-0 cursor-pointer" data-action="open-detail" data-id="${escapeHtml(saved.propertyId)}">
              <p class="text-[11px] font-medium text-muted-theme truncate">
                ${escapeHtml(listingType)}${escapeHtml(bhkText)}
              </p>
              <h3 class="font-display text-base font-semibold text-primary-theme line-clamp-2 leading-snug hover:underline mt-0.5">
                ${escapeHtml(title)}
              </h3>
              <p class="text-xs text-secondary-theme truncate mt-1">${escapeHtml(locationText)}</p>
            </div>
          </div>

          <div class="pt-3 border-t border-hairline flex items-center justify-between gap-2">
            <p class="font-display text-base font-bold text-primary-theme tabular-nums whitespace-nowrap truncate">
              ${escapeHtml(formatINR(price, listingType))}
            </p>
            <div class="flex items-center gap-2 shrink-0">
              <button type="button" data-action="toggle-save" data-id="${escapeHtml(saved.propertyId)}" aria-label="Remove from saved" class="btn-outline px-3.5 py-2 sm:py-1.5 rounded-xl text-xs font-semibold cursor-pointer min-h-[42px] sm:min-h-[36px]">
                Remove
              </button>
              <button type="button" data-action="open-detail" data-id="${escapeHtml(saved.propertyId)}" class="btn-accent px-4 sm:px-3.5 py-2 sm:py-1.5 rounded-xl text-xs font-semibold cursor-pointer min-h-[42px] sm:min-h-[36px]">
                View
              </button>
            </div>
          </div>
        </article>
      `;
    })
    .join('');

  const hasMoreInDb = allSaved.length >= state.savedQueryLimit && state.savedQueryLimit < 200;
  const footerHtml = renderLoadMoreFooterHtml({
    shownCount: visibleSaved.length,
    totalCount: allSaved.length,
    hasMoreInDb,
    isLoading: state.loadingMoreViews.has('saved'),
    btnId: 'saved-load-more-btn',
    entityLabel: 'saved homes'
  });

  container.innerHTML = `<div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">${cardsHtml}${footerHtml}</div>`;
  document.getElementById('saved-load-more-btn')?.addEventListener('click', loadMoreSavedProperties);
}

function renderMyListingsView() {
  const container = document.getElementById('my-listings-container');
  const subtitleEl = document.getElementById('my-listings-subtitle');
  const alertsEl = document.getElementById('my-listings-rent-alerts');

  const allItems = state.myListings;
  const rentItems = allItems.filter((item) => isRentalListingType(item.listingType));
  const saleItems = allItems.filter((item) => !isRentalListingType(item.listingType));

  const countAllEl = document.getElementById('mylist-count-all');
  const countRentEl = document.getElementById('mylist-count-rent');
  const countSaleEl = document.getElementById('mylist-count-sale');
  const rentWarnBadge = document.getElementById('mylist-rent-warn-badge');
  if (countAllEl) countAllEl.textContent = String(allItems.length);
  if (countRentEl) countRentEl.textContent = String(rentItems.length);
  if (countSaleEl) countSaleEl.textContent = String(saleItems.length);
  if (rentWarnBadge) {
    rentWarnBadge.textContent = '0';
    rentWarnBadge.classList.add('hidden');
  }

  document.querySelectorAll('.mylist-tab-btn').forEach((btn) => {
    const active = btn.getAttribute('data-mylist-tab') === state.myListingsTab;
    btn.classList.toggle('btn-accent', active);
    btn.classList.toggle('text-secondary-theme', !active);
  });

  if (subtitleEl) {
    subtitleEl.textContent = state.user
      ? `${allItems.length} published (${rentItems.length} Rent/PG · ${saleItems.length} Sale)`
      : 'Manage your published properties';
  }

  if (alertsEl) {
    alertsEl.classList.add('hidden');
    alertsEl.innerHTML = '';
  }

  if (!container) return;

  if (!state.user) {
    container.innerHTML = `
      <div class="surface-card rounded-2xl p-10 text-center max-w-xl mx-auto">
        <h3 class="font-display text-2xl font-semibold text-primary-theme mb-2">No properties listed yet</h3>
        <p class="text-sm text-secondary-theme mb-6">Sign in with email or Google to post your apartments, villas, or PGs with up to 5 photos.</p>
        <div class="flex flex-wrap items-center justify-center gap-3">
          <button type="button" id="mylist-signin-btn" class="btn-accent px-6 py-2.5 rounded-xl text-sm font-semibold cursor-pointer">
            Sign In
          </button>
          <button type="button" id="mylist-guest-upload-btn" class="btn-outline px-5 py-2.5 rounded-xl text-sm font-semibold cursor-pointer">
            + Upload Property
          </button>
        </div>
      </div>
    `;
    document.getElementById('mylist-signin-btn')?.addEventListener('click', handleSignInClick);
    document.getElementById('mylist-guest-upload-btn')?.addEventListener('click', () => openPropertyEditorPage(null, 'my-listings'));
    return;
  }

  if (!state.myListingsLoaded) {
    container.innerHTML = `<div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">${renderPropertySkeletonCardsHtml(VIEW_BATCH_SIZE, 'mini')}</div>`;
    return;
  }

  if (allItems.length === 0) {
    container.innerHTML = `
      <div class="surface-card rounded-2xl p-10 text-center max-w-xl mx-auto">
        <h3 class="font-display text-2xl font-semibold text-primary-theme mb-2">No property listed yet</h3>
        <p class="text-sm text-secondary-theme mb-6">
          Publish your first direct property listing with up to 5 photos. No brokerage or closing fees.
        </p>
        <button type="button" id="mylist-empty-post-btn" class="btn-accent px-6 py-2.5 rounded-xl text-sm font-semibold cursor-pointer">
          + Upload Property
        </button>
      </div>
    `;
    document.getElementById('mylist-empty-post-btn')?.addEventListener('click', () => {
      openPropertyEditorPage(null, 'my-listings');
    });
    return;
  }

  const filteredListings =
    state.myListingsTab === 'rent' ? [...rentItems] : state.myListingsTab === 'sale' ? [...saleItems] : [...allItems];

  const visibleListings =
    state.myListingsTab === 'all' ? filteredListings.slice(0, state.myListingsVisibleCount) : filteredListings;
  const hasMoreInDb =
    state.myListingsTab === 'all' &&
    state.myListings.length >= state.myListingsQueryLimit &&
    state.myListingsQueryLimit < 200;
  const footerHtml =
    state.myListingsTab === 'all'
      ? renderLoadMoreFooterHtml({
          shownCount: visibleListings.length,
          totalCount: filteredListings.length,
          hasMoreInDb,
          isLoading: state.loadingMoreViews.has('my-listings'),
          btnId: 'mylist-load-more-btn',
          entityLabel: 'listings'
        })
      : '';

  const emptyFilteredHtml =
    visibleListings.length === 0
      ? `
        <div class="surface-card rounded-2xl p-8 text-center">
          <p class="font-display text-lg font-semibold text-primary-theme mb-1">
            ${state.myListingsTab === 'rent' ? 'No Rent or PG listings published yet' : 'No Sale listings published yet'}
          </p>
          <p class="text-xs text-secondary-theme mb-4">
            Upload a direct property listing with up to 5 photos.
          </p>
          <button type="button" id="mylist-tab-empty-post-btn" class="btn-accent px-5 py-2 rounded-xl text-xs font-semibold cursor-pointer">
            + Upload Property
          </button>
        </div>
      `
      : '';

  container.innerHTML = `
    ${emptyFilteredHtml}
    ${
      visibleListings.length > 0
        ? `
          <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            ${visibleListings
              .map((item) => {
                const cover = safeMediaSrc(item.photos && item.photos[0]);
                const isPendingDelete = state.pendingDeleteId === item.id;
                const isPendingSold = state.pendingSoldId === item.id;
                const isUpdatingStatus = state.updatingStatusIds.has(item.id);
                const isSold = item.status === 'Sold';
                const isClosed = isSold || item.status === 'Booked';
                const statusLabel = isSold ? 'Sold' : item.status === 'Booked' ? 'Owner Closed' : 'Active Listing';
                const statusColor = isSold ? 'var(--status-danger)' : isClosed ? 'var(--text-muted)' : 'var(--status-verified)';
                const feeRecord = state.listingPaymentsMap.get(item.id);
                const feeStatusLabel =
                  feeRecord?.status === 'verified'
                    ? '₹9 Fee Verified'
                    : feeRecord?.status === 'rejected'
                      ? '₹9 Fee Issue'
                      : feeRecord
                        ? '₹9 Fee Pending'
                        : '';
                const feeStatusColor =
                  feeRecord?.status === 'verified'
                    ? 'var(--status-verified)'
                    : feeRecord?.status === 'rejected'
                      ? 'var(--status-danger)'
                      : 'var(--status-pending)';

                return `
                  <article class="property-card rounded-2xl p-4 flex flex-col justify-between gap-3.5 h-full">
                    <div class="flex items-start gap-3.5 min-w-0">
                      <div class="relative w-24 h-24 rounded-xl overflow-hidden surface-subtle shrink-0 cursor-pointer" data-action="open-detail" data-id="${escapeHtml(item.id)}">
                        <img src="${escapeHtml(cover)}" alt="${escapeHtml(item.title)}" loading="lazy" decoding="async" referrerPolicy="no-referrer" class="w-full h-full object-cover ${isSold ? 'opacity-75' : ''}" />
                        ${isSold ? `<span class="sold-stamp pointer-events-none absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-md text-[9px] font-bold uppercase leading-none">Sold</span>` : ''}
                      </div>

                      <div class="flex-1 min-w-0">
                        <p class="text-[11px] font-medium text-muted-theme truncate">
                          ${escapeHtml(item.listingType)} &middot; ${escapeHtml(item.category)} &middot; ${(item.photos || []).length}/5
                        </p>
                        <h3 class="font-display text-base font-semibold text-primary-theme line-clamp-2 leading-snug mt-0.5 cursor-pointer hover:underline" data-action="open-detail" data-id="${escapeHtml(item.id)}">
                          ${escapeHtml(item.title)}
                        </h3>
                        <p class="text-xs text-secondary-theme mt-1 truncate">${escapeHtml(item.locality)}, ${escapeHtml(item.city)}</p>
                        <p class="font-display text-sm font-bold text-primary-theme tabular-nums mt-1.5">${escapeHtml(formatINR(item.price, item.listingType))}</p>
                      </div>
                    </div>

                    <div class="pt-3 border-t border-hairline space-y-2.5">
                      <div class="flex items-center justify-between gap-2 text-[11px] font-semibold">
                        <span style="color: ${statusColor};">
                          ${escapeHtml(statusLabel)}
                        </span>
                        <span class="text-muted-theme font-medium tabular-nums">${Number(item.bedrooms)} BHK</span>
                      </div>
                      ${
                        feeRecord
                          ? `
                            <div class="flex items-center justify-between gap-2 text-[11px]">
                              <span class="font-semibold" style="color: ${feeStatusColor};">${escapeHtml(feeStatusLabel)}</span>
                              <span class="text-muted-theme font-mono tabular-nums truncate">UTR: ${escapeHtml(String(feeRecord.utr || ''))}</span>
                            </div>
                          `
                          : ''
                      }

                      <div class="flex items-center gap-2 flex-wrap">
                        <button type="button" data-action="open-detail" data-id="${escapeHtml(item.id)}" class="btn-accent px-3 py-2 sm:py-1.5 rounded-xl text-xs sm:text-[11px] font-semibold cursor-pointer min-h-[42px] sm:min-h-[36px]">
                          View
                        </button>
                        ${
                          isSold
                            ? `
                              <button type="button" data-action="mark-available" data-id="${escapeHtml(item.id)}" ${isUpdatingStatus ? 'disabled' : ''} class="btn-outline px-3 py-2 sm:py-1.5 rounded-xl text-xs sm:text-[11px] font-semibold cursor-pointer min-h-[42px] sm:min-h-[36px] disabled:opacity-60" style="color: var(--status-verified);">
                                ${isUpdatingStatus ? 'Saving...' : 'Mark Available'}
                              </button>
                            `
                            : isPendingSold
                              ? `
                                <button type="button" data-action="confirm-sold" data-id="${escapeHtml(item.id)}" ${isUpdatingStatus ? 'disabled' : ''} class="px-3 py-2 sm:py-1.5 rounded-xl text-xs sm:text-[11px] font-semibold text-white cursor-pointer min-h-[42px] sm:min-h-[36px] disabled:opacity-60" style="background-color: #6d213c;">
                                  ${isUpdatingStatus ? 'Saving...' : 'Confirm Sold'}
                                </button>
                                <button type="button" data-action="cancel-sold" class="btn-outline px-3 py-2 sm:py-1.5 rounded-xl text-xs sm:text-[11px] font-semibold cursor-pointer min-h-[42px] sm:min-h-[36px]">
                                  Cancel
                                </button>
                              `
                              : `
                                <button type="button" data-action="ask-sold" data-id="${escapeHtml(item.id)}" class="btn-outline px-3 py-2 sm:py-1.5 rounded-xl text-xs sm:text-[11px] font-semibold cursor-pointer min-h-[42px] sm:min-h-[36px]">
                                  Mark Sold
                                </button>
                              `
                        }
                        <button type="button" data-action="share-property" data-id="${escapeHtml(item.id)}" class="btn-outline px-3 py-2 sm:py-1.5 rounded-xl text-xs sm:text-[11px] font-semibold cursor-pointer min-h-[42px] sm:min-h-[36px]">
                          Share
                        </button>
                        <button type="button" data-action="edit-listing" data-id="${escapeHtml(item.id)}" class="btn-outline px-3 py-2 sm:py-1.5 rounded-xl text-xs sm:text-[11px] font-semibold cursor-pointer min-h-[42px] sm:min-h-[36px]">
                          Edit
                        </button>
                        ${
                          isPendingDelete
                            ? `
                              <button type="button" data-action="confirm-delete" data-id="${escapeHtml(item.id)}" class="px-3 py-2 sm:py-1.5 rounded-xl text-xs sm:text-[11px] font-semibold text-white cursor-pointer min-h-[42px] sm:min-h-[36px]" style="background-color: var(--status-danger);">
                                Confirm
                              </button>
                              <button type="button" data-action="cancel-delete" class="btn-outline px-3 py-2 sm:py-1.5 rounded-xl text-xs sm:text-[11px] font-semibold cursor-pointer min-h-[42px] sm:min-h-[36px]">
                                Cancel
                              </button>
                            `
                            : `
                              <button type="button" data-action="ask-delete" data-id="${escapeHtml(item.id)}" class="btn-outline px-3 py-2 sm:py-1.5 rounded-xl text-xs sm:text-[11px] font-semibold cursor-pointer min-h-[42px] sm:min-h-[36px]" style="color: var(--status-danger);">
                                Delete
                              </button>
                            `
                        }
                      </div>
                    </div>
                  </article>
                `;
              })
              .join('')}
            ${footerHtml}
          </div>
        `
        : ''
    }
  `;
  document.getElementById('mylist-load-more-btn')?.addEventListener('click', loadMoreMyListings);
  document.getElementById('mylist-tab-empty-post-btn')?.addEventListener('click', () => openPropertyEditorPage(null, 'my-listings'));
}

function renderProfileView() {
  const container = document.getElementById('profile-content');
  if (!container) return;

  if (!state.user) {
    container.innerHTML = `
      <div class="surface-card rounded-2xl overflow-hidden max-w-xl mx-auto">
        <div class="profile-classic-band h-20"></div>
        <div class="p-7 sm:p-10 text-center space-y-5">
          <div class="w-16 h-16 -mt-15 mx-auto rounded-2xl profile-avatar-frame accent-soft-bg flex items-center justify-center font-display text-2xl font-semibold">
            G
          </div>
          <div class="space-y-1.5">
            <h3 class="font-display text-2xl font-semibold text-primary-theme">Welcome to Gharana</h3>
            <p class="text-sm text-secondary-theme leading-relaxed max-w-sm mx-auto">
              Sign in to manage your property listings, keep a shortlist of saved homes, and customize your reading preferences.
            </p>
          </div>
          <div class="pt-1 flex flex-col sm:flex-row items-center justify-center gap-2.5">
            <button type="button" id="profile-signin-btn" class="btn-accent w-full sm:w-auto px-7 py-2.5 rounded-xl text-sm font-semibold cursor-pointer min-h-[44px]">
              Sign In or Create Account
            </button>
            <button type="button" data-nav="explore" class="btn-outline w-full sm:w-auto px-5 py-2.5 rounded-xl text-sm font-semibold cursor-pointer min-h-[44px]">
              Browse Homes
            </button>
          </div>
        </div>
      </div>
    `;
    document.getElementById('profile-signin-btn')?.addEventListener('click', handleSignInClick);
    container.querySelectorAll('[data-nav]').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.getAttribute('data-nav')));
    });
    return;
  }

  const p = state.profile || {
    displayName: state.user.displayName || 'Gharana Member',
    email: state.user.email || '',
    phone: '',
    city: '',
    role: 'Seeker',
    bio: '',
    avatarBase64: ''
  };

  const roleLabel =
    p.role === 'Owner'
      ? 'Property Owner'
      : p.role === 'Broker'
        ? 'Property Lister'
        : 'Home Seeker';

  const safeProfileAvatar = sanitizeMediaUrl(p.avatarBase64, '');
  const avatarHtml = safeProfileAvatar
    ? `<img src="${escapeHtml(safeProfileAvatar)}" alt="${escapeHtml(p.displayName)}" loading="lazy" decoding="async" class="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl object-cover shrink-0 profile-avatar-frame" />`
    : `<div class="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl profile-avatar-frame accent-soft-bg flex items-center justify-center font-display text-2xl sm:text-3xl font-semibold shrink-0">${escapeHtml(getInitials(p.displayName))}</div>`;

  const activeTab = state.profileTab === 'saved' ? 'saved' : 'listings';
  const liveById = new Map(state.listings.map((item) => [item.id, item]));

  let gridContentHtml = '';
  if (activeTab === 'listings') {
    if (!state.myListingsLoaded) {
      gridContentHtml = `<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5 mt-5">${renderPropertySkeletonCardsHtml(VIEW_BATCH_SIZE, 'grid')}</div>`;
    } else if (state.myListings.length === 0) {
      gridContentHtml = `
        <div class="surface-card rounded-2xl p-8 sm:p-10 text-center max-w-lg mx-auto mt-6">
          <h4 class="font-display text-xl font-semibold text-primary-theme mb-1.5">No properties listed yet</h4>
          <p class="text-sm text-secondary-theme mb-5">Post your first rental, sale, or PG listing so visitors can contact you directly.</p>
          <button type="button" id="profile-empty-post-btn" class="btn-accent px-6 py-2.5 rounded-xl text-xs font-semibold cursor-pointer min-h-[44px]">
            + Post a Property
          </button>
        </div>
      `;
    } else {
      const visibleListings = state.myListings.slice(0, state.profileListingsVisibleCount);
      const hasMoreInDb = state.myListings.length >= state.myListingsQueryLimit && state.myListingsQueryLimit < 200;
      const footerHtml = renderLoadMoreFooterHtml({
        shownCount: visibleListings.length,
        totalCount: state.myListings.length,
        hasMoreInDb,
        isLoading: state.loadingMoreViews.has('profile-listings'),
        btnId: 'profile-listings-load-more-btn',
        entityLabel: 'listings'
      });

      gridContentHtml = `
        <div class="mt-4 flex items-center justify-between gap-3">
          <p class="text-xs sm:text-sm text-secondary-theme tabular-nums">${state.myListings.length} published ${state.myListings.length === 1 ? 'listing' : 'listings'}</p>
          <button type="button" data-nav="my-listings" class="text-xs font-semibold accent-text hover:underline cursor-pointer py-1">
            Manage All Listings →
          </button>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5 mt-3">
          ${visibleListings
            .map((item) => {
              const cover = safeMediaSrc(item.photos && item.photos[0]);
              const isSold = item.status === 'Sold';
              const isClosed = item.status === 'Booked' || isSold;
              const isPendingSold = state.pendingSoldId === item.id;
              const isUpdatingStatus = state.updatingStatusIds.has(item.id);
              const statusLabel = isSold ? 'Sold' : isClosed ? 'Owner Closed' : 'Listed';
              return `
                <article class="property-card rounded-2xl overflow-hidden flex flex-col h-full">
                  <div class="relative aspect-[16/10] overflow-hidden surface-subtle cursor-pointer" data-action="open-detail" data-id="${escapeHtml(item.id)}" data-return-view="profile">
                    <img src="${escapeHtml(cover)}" alt="${escapeHtml(item.title)}" loading="lazy" decoding="async" referrerPolicy="no-referrer" class="w-full h-full object-cover ${isSold ? 'opacity-80' : ''}" />
                    ${isSold ? `<span class="sold-stamp pointer-events-none absolute top-2.5 left-2.5 px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase leading-none shadow-sm">Sold</span>` : ''}
                    <div class="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-black/60 to-transparent"></div>
                    <div class="pointer-events-none absolute bottom-2 left-3 right-3 flex items-center justify-between text-[11px] font-semibold text-white">
                      <span>${escapeHtml(item.listingType || 'Listing')} &middot; ${escapeHtml(item.category || 'Home')}</span>
                      <span>${escapeHtml(statusLabel)}</span>
                    </div>
                  </div>
                  <div class="p-4 flex-1 flex flex-col justify-between gap-3">
                    <div class="space-y-1 min-w-0 cursor-pointer" data-action="open-detail" data-id="${escapeHtml(item.id)}" data-return-view="profile">
                      <div class="flex items-baseline justify-between gap-2">
                        <p class="font-display text-lg font-bold text-primary-theme tabular-nums whitespace-nowrap">${escapeHtml(formatINR(item.price, item.listingType))}</p>
                        <span class="text-xs text-muted-theme tabular-nums whitespace-nowrap">${Number(item.bedrooms || 0)} BHK &middot; ${Number(item.areaSqFt || 0).toLocaleString('en-IN')} sq.ft</span>
                      </div>
                      <h4 class="font-semibold text-[15px] leading-snug text-primary-theme line-clamp-1">${escapeHtml(item.title)}</h4>
                      <p class="text-xs text-secondary-theme truncate">${escapeHtml(item.locality || '')}${item.city ? ', ' + escapeHtml(item.city) : ''}</p>
                    </div>
                    <div class="pt-3 border-t border-hairline flex items-center gap-2 flex-wrap">
                      <button type="button" data-action="open-detail" data-id="${escapeHtml(item.id)}" data-return-view="profile" class="btn-accent flex-1 py-2 px-3 rounded-xl text-xs font-semibold cursor-pointer min-h-[40px] whitespace-nowrap">
                        View
                      </button>
                      ${
                        isSold
                          ? `
                            <button type="button" data-action="mark-available" data-id="${escapeHtml(item.id)}" ${isUpdatingStatus ? 'disabled' : ''} class="btn-outline px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer min-h-[40px] whitespace-nowrap disabled:opacity-60" style="color: var(--status-verified);">
                              ${isUpdatingStatus ? 'Saving...' : 'Mark Available'}
                            </button>
                          `
                          : isPendingSold
                            ? `
                              <button type="button" data-action="confirm-sold" data-id="${escapeHtml(item.id)}" ${isUpdatingStatus ? 'disabled' : ''} class="px-3 py-2 rounded-xl text-xs font-semibold text-white cursor-pointer min-h-[40px] whitespace-nowrap disabled:opacity-60" style="background-color: #6d213c;">
                                ${isUpdatingStatus ? 'Saving...' : 'Confirm Sold'}
                              </button>
                              <button type="button" data-action="cancel-sold" class="btn-outline px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer min-h-[40px] whitespace-nowrap">
                                Cancel
                              </button>
                            `
                            : `
                              <button type="button" data-action="ask-sold" data-id="${escapeHtml(item.id)}" class="btn-outline px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer min-h-[40px] whitespace-nowrap">
                                Mark Sold
                              </button>
                            `
                      }
                    </div>
                  </div>
                </article>
              `;
            })
            .join('')}
        </div>
        ${footerHtml}
      `;
    }
  } else {
    pruneStaleSavedProperties();
    const savedList = Array.from(state.savedMap.values()).filter(
      (s) => !state.deletedPropertyIds.has(s.propertyId)
    );
    if (!state.savedLoaded) {
      gridContentHtml = `<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5 mt-5">${renderPropertySkeletonCardsHtml(VIEW_BATCH_SIZE, 'grid')}</div>`;
    } else if (savedList.length === 0) {
      gridContentHtml = `
        <div class="surface-card rounded-2xl p-8 sm:p-10 text-center max-w-lg mx-auto mt-6">
          <h4 class="font-display text-xl font-semibold text-primary-theme mb-1.5">No saved homes yet</h4>
          <p class="text-sm text-secondary-theme mb-5">Bookmark any home while browsing Explore or Search to revisit it quickly here.</p>
          <button type="button" data-nav="explore" class="btn-accent px-6 py-2.5 rounded-xl text-xs font-semibold cursor-pointer min-h-[44px]">
            Explore Homes
          </button>
        </div>
      `;
    } else {
      const visibleSaved = savedList.slice(0, state.profileSavedVisibleCount);
      const hasMoreInDb = savedList.length >= state.savedQueryLimit && state.savedQueryLimit < 200;
      const footerHtml = renderLoadMoreFooterHtml({
        shownCount: visibleSaved.length,
        totalCount: savedList.length,
        hasMoreInDb,
        isLoading: state.loadingMoreViews.has('profile-saved'),
        btnId: 'profile-saved-load-more-btn',
        entityLabel: 'saved homes'
      });

      gridContentHtml = `
        <div class="mt-4 flex items-center justify-between gap-3">
          <p class="text-xs sm:text-sm text-secondary-theme tabular-nums">${savedList.length} saved ${savedList.length === 1 ? 'home' : 'homes'}</p>
          <button type="button" data-nav="saved" class="text-xs font-semibold accent-text hover:underline cursor-pointer py-1">
            Open Full Shortlist →
          </button>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5 mt-3">
          ${visibleSaved
            .map((saved) => {
              const fullItem = liveById.get(saved.propertyId);
              const title = fullItem?.title || saved.title || 'Saved Property';
              const listingType = fullItem?.listingType || saved.listingType || 'Rent';
              const category = fullItem?.category || saved.category || 'Home';
              const price = fullItem?.price ?? saved.price ?? 0;
              const city = fullItem?.city || saved.city || '';
              const locality = fullItem?.locality || saved.locality || '';
              const cover = safeMediaSrc((fullItem?.photos && fullItem.photos[0]) || saved.coverPhoto);
              return `
                <article class="property-card rounded-2xl overflow-hidden flex flex-col h-full">
                  <div class="relative aspect-[16/10] overflow-hidden surface-subtle cursor-pointer" data-action="open-detail" data-id="${escapeHtml(saved.propertyId)}" data-return-view="profile">
                    <img src="${escapeHtml(cover)}" alt="${escapeHtml(title)}" loading="lazy" decoding="async" referrerPolicy="no-referrer" class="w-full h-full object-cover" />
                    <div class="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-black/60 to-transparent"></div>
                    <div class="pointer-events-none absolute bottom-2 left-3 text-[11px] font-semibold text-white">
                      ${escapeHtml(listingType)} &middot; ${escapeHtml(category)}
                    </div>
                  </div>
                  <div class="p-4 flex-1 flex flex-col justify-between gap-3">
                    <div class="space-y-1 min-w-0 cursor-pointer" data-action="open-detail" data-id="${escapeHtml(saved.propertyId)}" data-return-view="profile">
                      <p class="font-display text-lg font-bold text-primary-theme tabular-nums">${escapeHtml(formatINR(price, listingType))}</p>
                      <h4 class="font-semibold text-[15px] leading-snug text-primary-theme line-clamp-1">${escapeHtml(title)}</h4>
                      ${(locality || city) ? `<p class="text-xs text-secondary-theme truncate">${escapeHtml(locality)}${locality && city ? ', ' : ''}${escapeHtml(city)}</p>` : ''}
                    </div>
                    <div class="pt-3 border-t border-hairline flex items-center gap-2">
                      <button type="button" data-action="open-detail" data-id="${escapeHtml(saved.propertyId)}" data-return-view="profile" class="btn-accent flex-1 py-2 rounded-xl text-xs font-semibold cursor-pointer min-h-[40px]">
                        View Details
                      </button>
                      <button type="button" data-action="toggle-save" data-id="${escapeHtml(saved.propertyId)}" title="Remove from saved" aria-label="Remove from saved" class="btn-outline px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer min-h-[40px]">
                        Remove
                      </button>
                    </div>
                  </div>
                </article>
              `;
            })
            .join('')}
        </div>
        ${footerHtml}
      `;
    }
  }

  container.innerHTML = `
    <div class="space-y-6">
      <!-- Classic Heritage Dossier Profile Card -->
      <div class="surface-card rounded-2xl overflow-hidden">
        <div class="profile-classic-band h-20 sm:h-24"></div>

        <div class="px-5 sm:px-8 pb-6 sm:pb-7">
          <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4 -mt-10 sm:-mt-12">
            <div class="flex items-end gap-4 min-w-0">
              ${avatarHtml}
              <div class="min-w-0 pb-1">
                <h3 class="font-display text-2xl sm:text-3xl font-semibold text-primary-theme leading-tight truncate">${escapeHtml(p.displayName)}</h3>
                <p class="text-xs sm:text-sm text-secondary-theme mt-0.5 truncate">
                  ${escapeHtml(roleLabel)}${p.city ? ' &middot; ' + escapeHtml(p.city) : ''} &middot; Gharana Member
                </p>
              </div>
            </div>

            <div class="flex items-center gap-2 shrink-0">
              <button type="button" data-nav="profile-edit" class="btn-outline flex-1 sm:flex-initial px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer min-h-[42px] sm:min-h-[38px]">
                Edit Profile
              </button>
              <button type="button" id="profile-upload-btn" class="btn-accent flex-1 sm:flex-initial px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer min-h-[42px] sm:min-h-[38px]">
                + Post Property
              </button>
            </div>
          </div>

          <!-- Bio & Contact Info -->
          <div class="mt-5 space-y-2 max-w-2xl">
            <p class="text-sm text-secondary-theme leading-relaxed">
              ${escapeHtml(p.bio || 'No bio added yet. Tap Edit Profile to share a short introduction.')}
            </p>
            <p class="text-xs text-muted-theme flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>${escapeHtml(p.email)}</span>
              ${p.phone ? `<span aria-hidden="true">&middot;</span><span class="tabular-nums">${escapeHtml(p.phone)}</span>` : ''}
            </p>
          </div>

          <!-- Clean Hairline Stats & Quick Actions Strip -->
          <div class="mt-6 pt-4 border-t border-hairline grid grid-cols-3 divide-x divide-[var(--border-hairline)]">
            <button type="button" data-profile-tab="listings" class="pr-3 text-left sm:text-center cursor-pointer group">
              <span class="block font-display text-xl sm:text-2xl font-semibold text-primary-theme tabular-nums group-hover:text-[var(--accent-primary)] transition-colors">${state.myListings.length}</span>
              <span class="block text-xs text-muted-theme">My Listings</span>
            </button>
            <button type="button" data-profile-tab="saved" class="px-3 text-center cursor-pointer group">
              <span class="block font-display text-xl sm:text-2xl font-semibold text-primary-theme tabular-nums group-hover:text-[var(--accent-primary)] transition-colors">${state.savedMap.size}</span>
              <span class="block text-xs text-muted-theme">Saved Homes</span>
            </button>
            <button type="button" data-nav="settings" class="pl-3 text-right sm:text-center cursor-pointer group">
              <span class="block font-display text-xl sm:text-2xl font-semibold text-primary-theme group-hover:text-[var(--accent-primary)] transition-colors">${state.dataSaver ? 'On' : 'Off'}</span>
              <span class="block text-xs text-muted-theme">Data Saver</span>
            </button>
          </div>
        </div>
      </div>

      <!-- Classic Clean Underline Tabs -->
      <div>
        <div class="flex items-center gap-6 border-b border-hairline" role="tablist" aria-label="Profile sections">
          <button
            type="button"
            role="tab"
            aria-selected="${activeTab === 'listings' ? 'true' : 'false'}"
            data-profile-tab="listings"
            class="pb-3 pt-1 text-sm font-semibold whitespace-nowrap cursor-pointer -mb-px border-b-2 transition-colors min-h-[44px] ${
              activeTab === 'listings'
                ? 'border-[var(--accent-primary)] text-primary-theme'
                : 'border-transparent text-muted-theme hover:text-primary-theme'
            }"
          >
            Listings <span class="text-xs font-medium text-muted-theme tabular-nums">(${state.myListings.length})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected="${activeTab === 'saved' ? 'true' : 'false'}"
            data-profile-tab="saved"
            class="pb-3 pt-1 text-sm font-semibold whitespace-nowrap cursor-pointer -mb-px border-b-2 transition-colors min-h-[44px] ${
              activeTab === 'saved'
                ? 'border-[var(--accent-primary)] text-primary-theme'
                : 'border-transparent text-muted-theme hover:text-primary-theme'
            }"
          >
            Saved Homes <span class="text-xs font-medium text-muted-theme tabular-nums">(${state.savedMap.size})</span>
          </button>
        </div>

        ${gridContentHtml}
      </div>

      <!-- Quiet Account Footer Row -->
      <div class="pt-5 border-t border-hairline flex flex-wrap items-center justify-between gap-3 text-xs">
        <div class="flex flex-wrap items-center gap-4">
          <button type="button" data-nav="profile-edit" class="font-semibold text-secondary-theme hover:text-primary-theme cursor-pointer py-1">Edit Profile</button>
          <button type="button" data-nav="my-listings" class="font-semibold text-secondary-theme hover:text-primary-theme cursor-pointer py-1">Manage Listings</button>
          <button type="button" data-nav="settings" class="font-semibold text-secondary-theme hover:text-primary-theme cursor-pointer py-1">Theme &amp; Data Saver</button>
        </div>
        <button type="button" id="profile-signout-btn" class="font-semibold cursor-pointer py-1 hover:underline" style="color: var(--status-danger);">
          Sign Out
        </button>
      </div>
    </div>
  `;

  document.getElementById('profile-empty-post-btn')?.addEventListener('click', () => openPropertyEditorPage(null, 'profile'));
  document.getElementById('profile-upload-btn')?.addEventListener('click', () => openPropertyEditorPage(null, 'profile'));
  document.getElementById('profile-signout-btn')?.addEventListener('click', handleSignOutClick);
  document.getElementById('profile-listings-load-more-btn')?.addEventListener('click', () => loadMoreProfileItems('listings'));
  document.getElementById('profile-saved-load-more-btn')?.addEventListener('click', () => loadMoreProfileItems('saved'));
  container.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.getAttribute('data-nav')));
  });
  container.querySelectorAll('[data-profile-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.getAttribute('data-profile-tab');
      state.profileTab = tab === 'saved' ? 'saved' : 'listings';
      renderProfileView();
    });
  });
}

function renderProfileEditView() {
  const container = document.getElementById('profile-edit-content');
  if (!container) return;

  if (!state.user) {
    container.innerHTML = `
      <div class="surface-card rounded-2xl p-10 text-center max-w-xl mx-auto">
        <h3 class="font-display text-2xl font-semibold text-primary-theme mb-2">Sign in to edit your profile</h3>
        <p class="text-sm text-secondary-theme mb-6">
          Sign in to customize your display name, city, phone number, and profile photo.
        </p>
        <button type="button" id="profile-edit-signin-btn" class="btn-accent px-6 py-3 rounded-xl text-sm font-semibold cursor-pointer">
          Sign In
        </button>
      </div>
    `;
    document.getElementById('profile-edit-signin-btn')?.addEventListener('click', handleSignInClick);
    return;
  }

  const p = state.profile || {
    displayName: state.user.displayName || 'Gharana Member',
    email: state.user.email || '',
    phone: '',
    city: '',
    role: 'Seeker',
    bio: '',
    avatarBase64: ''
  };

  const safeEditAvatar = sanitizeMediaUrl(p.avatarBase64, '');
  const avatarHtml = safeEditAvatar
    ? `<img src="${escapeHtml(safeEditAvatar)}" alt="${escapeHtml(p.displayName)}" class="w-16 h-16 rounded-2xl object-cover" />`
    : `<div class="w-16 h-16 rounded-2xl accent-soft-bg flex items-center justify-center font-display text-xl font-semibold">${escapeHtml(getInitials(p.displayName))}</div>`;

  container.innerHTML = `
    <div class="surface-card rounded-2xl p-6 sm:p-8">
      <div class="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-hairline">
        <div class="flex items-center gap-4">
          <div id="profile-avatar-preview">${avatarHtml}</div>
          <div>
            <h3 class="font-display text-lg font-semibold text-primary-theme">${escapeHtml(p.displayName)}</h3>
            <p class="text-xs text-muted-theme">${escapeHtml(p.email)}</p>
          </div>
        </div>

        <label class="btn-outline px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer">
          Change Photo
          <input id="profile-avatar-input" type="file" accept="image/*" class="hidden" />
        </label>
      </div>

      <form id="profile-edit-form" class="mt-6 space-y-5">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label for="prof-name" class="block text-xs font-semibold text-secondary-theme mb-1.5">Full Name</label>
            <input id="prof-name" type="text" required minlength="2" maxlength="80" value="${escapeHtml(p.displayName)}" class="input-field w-full rounded-xl px-4 py-2.5 text-sm" />
          </div>
          <div>
            <label for="prof-phone" class="block text-xs font-semibold text-secondary-theme mb-1.5">Phone Number</label>
            <input id="prof-phone" type="tel" maxlength="24" placeholder="+91 98765 43210" value="${escapeHtml(p.phone || '')}" class="input-field w-full rounded-xl px-4 py-2.5 text-sm tabular-nums" />
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label for="prof-city" class="block text-xs font-semibold text-secondary-theme mb-1.5">City</label>
            <input id="prof-city" type="text" maxlength="60" placeholder="e.g., Bengaluru" value="${escapeHtml(p.city || '')}" class="input-field w-full rounded-xl px-4 py-2.5 text-sm" />
          </div>
          <div>
            <label for="prof-role" class="block text-xs font-semibold text-secondary-theme mb-1.5">Account Role</label>
            <select id="prof-role" class="input-field w-full rounded-xl px-3.5 py-2.5 text-sm">
              <option value="Seeker" ${p.role === 'Seeker' ? 'selected' : ''}>Home Seeker</option>
              <option value="Owner" ${p.role === 'Owner' || p.role === 'Broker' ? 'selected' : ''}>Property Owner / Lister</option>
            </select>
          </div>
        </div>

        <div>
          <label for="prof-bio" class="block text-xs font-semibold text-secondary-theme mb-1.5">Short Bio</label>
          <textarea id="prof-bio" rows="4" maxlength="400" placeholder="Tell renters or owners a bit about yourself..." class="input-field w-full rounded-xl px-4 py-2.5 text-sm">${escapeHtml(p.bio || '')}</textarea>
        </div>

        <div class="pt-2 flex flex-wrap items-center justify-end gap-3">
          <button type="button" data-nav="profile" class="btn-outline px-5 py-2.5 rounded-xl text-sm font-medium cursor-pointer">
            Cancel
          </button>
          <button type="submit" id="profile-save-submit-btn" class="btn-accent px-6 py-2.5 rounded-xl text-sm font-semibold cursor-pointer">
            Save Profile Changes
          </button>
        </div>
      </form>
    </div>
  `;

  document.getElementById('profile-avatar-input')?.addEventListener('change', handleAvatarUpload);
  document.getElementById('profile-edit-form')?.addEventListener('submit', handleProfileSave);
  container.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.getAttribute('data-nav')));
  });
}

function renderSettingsView() {
  const accountRow = document.getElementById('settings-account-row');
  const statusEl = document.getElementById('settings-verify-status-text');
  const listingsSummaryEl = document.getElementById('settings-listings-summary');
  const savedSummaryEl = document.getElementById('settings-saved-summary');

  if (accountRow) {
    if (!state.user) {
      accountRow.innerHTML = `
        <div class="min-w-0">
          <span class="block text-sm font-semibold text-primary-theme">Not signed in</span>
          <span class="block text-xs text-muted-theme">Sign in to sync profile, saves, and listings</span>
        </div>
        <button type="button" id="settings-signin-btn" class="btn-accent px-4 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer">
          Sign In
        </button>
      `;
      document.getElementById('settings-signin-btn')?.addEventListener('click', handleSignInClick);
    } else {
      const displayName = state.profile?.displayName || state.user.displayName || 'Gharana Member';
      const email = state.profile?.email || state.user.email || '';
      const safeSettingsAvatar = sanitizeMediaUrl(state.profile?.avatarBase64, '');
      const avatarHtml = safeSettingsAvatar
        ? `<img src="${escapeHtml(safeSettingsAvatar)}" alt="${escapeHtml(displayName)}" class="w-10 h-10 rounded-full object-cover shrink-0 border border-hairline" />`
        : `<div class="w-10 h-10 rounded-full accent-soft-bg flex items-center justify-center font-display text-sm font-semibold shrink-0">${escapeHtml(getInitials(displayName))}</div>`;

      accountRow.innerHTML = `
        <div class="flex items-center gap-3 min-w-0">
          ${avatarHtml}
          <div class="min-w-0">
            <span class="block text-sm font-semibold text-primary-theme truncate">${escapeHtml(displayName)}</span>
            <span class="block text-xs text-muted-theme truncate">${escapeHtml(email)}</span>
          </div>
        </div>
        <button type="button" id="settings-signout-btn" class="btn-outline px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer">
          Sign Out
        </button>
      `;
      document.getElementById('settings-signout-btn')?.addEventListener('click', handleSignOutClick);
    }
  }

  if (listingsSummaryEl) {
    listingsSummaryEl.textContent = state.user
      ? `${state.myListings.length} uploaded ${state.myListings.length === 1 ? 'property' : 'properties'}`
      : 'Manage your uploaded properties';
  }

  if (savedSummaryEl) {
    savedSummaryEl.textContent = state.user
      ? `${state.savedMap.size} bookmarked ${state.savedMap.size === 1 ? 'home' : 'homes'}`
      : 'Your bookmarked properties';
  }

  if (!statusEl) return;
  statusEl.textContent = 'Property listings only · No brokerage or transaction handling';
  statusEl.style.color = 'var(--text-muted)';
}

function formatRequestTime(ts) {
  if (!ts || !ts.toDate) return 'Just now';
  try {
    return ts.toDate().toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
  } catch {
    return 'Recently';
  }
}

function renderPropertyEditorGate() {
  const gate = document.getElementById('property-editor-auth-gate');
  const form = document.getElementById('property-form');
  if (!gate || !form) return;

  if (state.user) {
    gate.classList.add('hidden');
    form.classList.remove('hidden');
    return;
  }

  gate.innerHTML = `
    <h3 class="font-display text-2xl font-semibold text-primary-theme mb-2">
      Sign in to post a property listing
    </h3>
    <p class="text-sm text-secondary-theme mb-6">
      Sign in with Google or email to upload property photos, add your contact details, and publish your listing directly.
    </p>
    <div class="flex flex-wrap items-center justify-center gap-3">
      <button type="button" id="editor-gate-action-btn" class="btn-accent px-6 py-2.5 rounded-xl text-sm font-semibold cursor-pointer">
        Sign In
      </button>
      <button type="button" id="editor-gate-explore-btn" class="btn-outline px-5 py-2.5 rounded-xl text-sm font-semibold cursor-pointer">
        Back to Explore
      </button>
    </div>
  `;
  gate.classList.remove('hidden');
  form.classList.add('hidden');

  document.getElementById('editor-gate-action-btn')?.addEventListener('click', handleSignInClick);
  document.getElementById('editor-gate-explore-btn')?.addEventListener('click', () => switchView('explore'));
}

function renderOwnerProfileView() {
  const container = document.getElementById('owner-profile-content');
  if (!container) return;

  const viewed = state.viewedOwner;
  if (!viewed) {
    container.innerHTML = `
      <div class="surface-card rounded-2xl p-10 text-center max-w-xl mx-auto">
        <h3 class="font-display text-2xl font-semibold text-primary-theme mb-2">Select a property host</h3>
        <p class="text-sm text-secondary-theme mb-6">Open any property listing and tap the host card to see their profile and all published homes.</p>
        <button type="button" data-nav="explore" class="btn-accent px-5 py-2.5 rounded-xl text-sm font-semibold cursor-pointer">
          Explore Homes
        </button>
      </div>
    `;
    container.querySelectorAll('[data-nav]').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.getAttribute('data-nav')));
    });
    return;
  }

  const p = viewed.profile || {};
  const isRequesterContext = viewed.profileContext === 'requester' || p.role === 'Seeker';
  const displayName = p.displayName || (isRequesterContext ? 'Gharana Member' : 'Property Host');
  const trustSummary = isRequesterContext ? 'Registered Member' : 'Property Lister';
  const roleLabel =
    p.role === 'Owner'
      ? 'Property Owner'
      : p.role === 'Broker'
        ? 'Property Lister'
        : p.role === 'Seeker'
          ? 'Home Seeker'
          : 'Property Lister';

  const ownerSection = document.getElementById('view-owner-profile');
  if (ownerSection) {
    const kickerEl = ownerSection.querySelector('p');
    const titleEl = ownerSection.querySelector('h2');
    if (kickerEl) kickerEl.textContent = isRequesterContext ? 'Member Profile' : 'Owner Profile';
    if (titleEl) titleEl.textContent = isRequesterContext ? `${displayName}'s Profile` : 'Owner & Listings';
  }

  const safeOwnerAvatar = sanitizeMediaUrl(p.avatarBase64, '');
  const avatarHtml = safeOwnerAvatar
    ? `<img src="${escapeHtml(safeOwnerAvatar)}" alt="${escapeHtml(displayName)}" class="w-20 h-20 sm:w-28 sm:h-28 rounded-full object-cover shrink-0 border-2 border-hairline p-0.5" />`
    : `<div class="w-20 h-20 sm:w-28 sm:h-28 rounded-full accent-soft-bg flex items-center justify-center font-display text-2xl sm:text-3xl font-semibold shrink-0 border-2 border-hairline">${escapeHtml(getInitials(displayName))}</div>`;

  const verifiedTickHtml = '';

  const listings = viewed.listings || [];
  const availableCount = listings.filter((item) => (item.status || 'Available') === 'Available').length;
  const isSelf = Boolean(state.user && viewed.ownerId && state.user.uid === viewed.ownerId);
  const visibleCount = viewed.visibleCount || VIEW_BATCH_SIZE;
  const visibleListings = listings.slice(0, visibleCount);
  const ownerFooterHtml = renderLoadMoreFooterHtml({
    shownCount: visibleListings.length,
    totalCount: listings.length,
    hasMoreInDb: Boolean(viewed.hasMoreInDb),
    isLoading: Boolean(viewed.loadingMore),
    btnId: 'owner-load-more-btn',
    entityLabel: 'listings'
  });

  const listingsHtml =
    viewed.loading && listings.length === 0
      ? `<div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">${renderPropertySkeletonCardsHtml(VIEW_BATCH_SIZE, 'mini')}</div>`
      : listings.length === 0
        ? `
          <div class="surface-card rounded-2xl p-8 text-center">
            <p class="text-sm text-secondary-theme">${isRequesterContext ? 'No public listings posted by this member.' : 'No public listings found for this host right now.'}</p>
          </div>
        `
        : `
          <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            ${visibleListings
              .map((item) =>
                buildPropertyCardHtml(item, {
                  layout: 'grid',
                  returnView: 'owner-profile'
                })
              )
              .join('')}
            ${ownerFooterHtml}
          </div>
        `;

  container.innerHTML = `
    <div class="space-y-8">
      <div class="surface-card rounded-2xl p-6 sm:p-8">
        <div class="flex flex-col sm:flex-row sm:items-start gap-6 sm:gap-10">
          <div class="flex items-center gap-5 sm:block">
            ${avatarHtml}
            <div class="sm:hidden min-w-0 flex-1">
              <div class="flex items-center gap-1.5">
                <h3 class="font-display text-xl font-semibold text-primary-theme truncate">${escapeHtml(displayName)}</h3>
                ${verifiedTickHtml}
              </div>
              <p class="text-xs text-secondary-theme mt-0.5 truncate">${escapeHtml(roleLabel)}${p.city ? ' &middot; ' + escapeHtml(p.city) : ''}</p>
            </div>
          </div>

          <div class="flex-1 min-w-0">
            <div class="flex flex-wrap items-center gap-2.5 sm:gap-3">
              <div class="hidden sm:flex items-center gap-1.5 mr-2 min-w-0">
                <h3 class="font-display text-2xl font-semibold text-primary-theme truncate">${escapeHtml(displayName)}</h3>
                ${verifiedTickHtml}
              </div>
              ${
                isSelf
                  ? `<button type="button" data-nav="profile-edit" class="btn-outline px-4 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer">Edit Profile</button>`
                  : ''
              }
            </div>

            <div class="flex items-center justify-around sm:justify-start gap-6 sm:gap-10 mt-5 py-3 sm:py-0 border-y sm:border-y-0 border-hairline">
              <div class="text-center sm:text-left">
                <span class="block sm:inline font-bold text-base text-primary-theme tabular-nums">${listings.length}${viewed.hasMoreInDb ? '+' : ''}</span>
                <span class="text-xs sm:text-sm text-secondary-theme">listings</span>
              </div>
              <div class="text-center sm:text-left">
                <span class="block sm:inline font-bold text-base text-primary-theme tabular-nums">${availableCount}</span>
                <span class="text-xs sm:text-sm text-secondary-theme">available</span>
              </div>
            </div>

            <div class="mt-4 space-y-1">
              <p class="text-xs font-semibold text-primary-theme">
                ${escapeHtml(roleLabel)}${p.city ? ' &middot; ' + escapeHtml(p.city) : ''} &middot; <span class="accent-text">${escapeHtml(trustSummary)}</span>
              </p>
              <p class="text-sm text-secondary-theme leading-relaxed max-w-xl">
                ${escapeHtml(p.bio || `${displayName} shares direct property listings on Gharana.`)}
              </p>
            </div>
          </div>
        </div>
      </div>

      <div>
        <div class="flex items-center justify-between gap-3 mb-4">
          <h3 class="font-display text-xl font-semibold text-primary-theme">
            Listings by ${escapeHtml(displayName)} (${listings.length}${viewed.hasMoreInDb ? '+' : ''})
          </h3>
        </div>
        ${listingsHtml}
      </div>
    </div>
  `;

  container.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.getAttribute('data-nav')));
  });
  document.getElementById('owner-load-more-btn')?.addEventListener('click', loadMoreOwnerListings);
}

async function fetchOwnerListingsBatch(ownerId, queryLimit) {
  let fetchedListings = [];
  let hasMoreInDb = false;
  try {
    const qOwner = query(
      collection(db, 'properties'),
      where('ownerId', '==', ownerId),
      where('status', 'in', ['Available', 'Booked', 'Sold']),
      limit(queryLimit)
    );
    const snap = await getDocs(qOwner);
    fetchedListings = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    hasMoreInDb = snap.docs.length >= queryLimit && queryLimit < 200;
  } catch (err) {
    try {
      const qFallback = query(
        collection(db, 'properties'),
        where('status', 'in', ['Available', 'Booked', 'Sold']),
        limit(30)
      );
      const snapFallback = await getDocs(qFallback);
      fetchedListings = snapFallback.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter((item) => item.ownerId === ownerId);
      hasMoreInDb = false;
    } catch (fallbackErr) {
      console.warn('Owner listings query fallback skipped:', fallbackErr);
    }
  }
  return { fetchedListings, hasMoreInDb };
}

async function loadMoreOwnerListings() {
  const viewed = state.viewedOwner;
  if (!viewed || viewed.loadingMore || viewed.loading) return;

  const hasMoreLocal = (viewed.visibleCount || VIEW_BATCH_SIZE) < (viewed.listings || []).length;
  if (!hasMoreLocal && !viewed.hasMoreInDb) return;

  viewed.loadingMore = true;
  renderOwnerProfileView();

  if (hasMoreLocal) {
    setTimeout(() => {
      if (state.viewedOwner?.ownerId === viewed.ownerId) {
        state.viewedOwner.visibleCount = (state.viewedOwner.visibleCount || VIEW_BATCH_SIZE) + VIEW_BATCH_SIZE;
        state.viewedOwner.loadingMore = false;
        renderOwnerProfileView();
      }
    }, 180);
    return;
  }

  const nextLimit = Math.min(200, (viewed.queryLimit || DB_QUERY_STEP) + DB_QUERY_STEP);
  const { fetchedListings, hasMoreInDb } = await fetchOwnerListingsBatch(viewed.ownerId, nextLimit);
  if (state.viewedOwner?.ownerId === viewed.ownerId) {
    const mergedMap = new Map((state.viewedOwner.listings || []).map((item) => [item.id, item]));
    fetchedListings.forEach((item) => mergedMap.set(item.id, item));
    state.viewedOwner.listings = Array.from(mergedMap.values()).sort(
      (a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0)
    );
    state.viewedOwner.queryLimit = nextLimit;
    state.viewedOwner.visibleCount = (state.viewedOwner.visibleCount || VIEW_BATCH_SIZE) + VIEW_BATCH_SIZE;
    state.viewedOwner.hasMoreInDb = hasMoreInDb;
    state.viewedOwner.loadingMore = false;
    renderOwnerProfileView();
  }
}

async function openOwnerProfile(
  ownerId,
  fallbackName = 'Property Host',
  fallbackVerified = false,
  returnViewOverride = null,
  profileContext = 'host'
) {
  const returnView =
    returnViewOverride ||
    (state.activeView !== 'owner-profile' ? state.activeView : state.ownerProfileReturnView || 'property-detail');
  state.ownerProfileReturnView = returnView;

  const backBtn = document.getElementById('owner-profile-back-btn');
  if (backBtn) {
    backBtn.textContent =
      returnView === 'property-detail'
        ? '← Back to Property'
        : returnView === 'saved'
          ? '← Back to Saved'
          : '← Back';
  }

  const cachedMap = new Map();
  [...state.listings, ...state.myListings].forEach((item) => {
    if (item && item.ownerId === ownerId) {
      cachedMap.set(item.id, item);
    }
  });

  let profileData = {
    uid: ownerId,
    displayName: fallbackName || (profileContext === 'requester' ? 'Gharana Member' : 'Property Host'),
    city: '',
    role: profileContext === 'requester' ? 'Seeker' : 'Owner',
    bio: '',
    avatarBase64: '',
    verificationStatus: fallbackVerified ? 'verified' : 'unverified'
  };

  if (state.user && state.user.uid === ownerId && state.profile) {
    profileData = { ...profileData, ...state.profile };
  }

  state.viewedOwner = {
    ownerId,
    profileContext,
    loading: Boolean(ownerId),
    loadingMore: false,
    profile: profileData,
    listings: Array.from(cachedMap.values()),
    visibleCount: VIEW_BATCH_SIZE,
    queryLimit: DB_QUERY_STEP,
    hasMoreInDb: false
  };

  switchView('owner-profile');

  if (!ownerId) {
    state.viewedOwner.loading = false;
    renderOwnerProfileView();
    return;
  }

  try {
    if (!(state.user && state.user.uid === ownerId && state.profile)) {
      try {
        const pubSnap = await getDoc(doc(db, 'publicProfiles', ownerId));
        if (pubSnap.exists()) {
          profileData = { ...profileData, ...pubSnap.data() };
        }
      } catch (err) {
        console.warn('Public profile fetch skipped:', err);
      }
    }

    const { fetchedListings, hasMoreInDb } = await fetchOwnerListingsBatch(ownerId, DB_QUERY_STEP);

    fetchedListings.forEach((item) => cachedMap.set(item.id, item));
    const mergedListings = Array.from(cachedMap.values()).sort(
      (a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0)
    );

    if (state.viewedOwner?.ownerId === ownerId) {
      state.viewedOwner = {
        ownerId,
        profileContext,
        loading: false,
        loadingMore: false,
        profile: profileData,
        listings: mergedListings,
        visibleCount: VIEW_BATCH_SIZE,
        queryLimit: DB_QUERY_STEP,
        hasMoreInDb
      };
      renderOwnerProfileView();
    }
  } catch (err) {
    if (state.viewedOwner?.ownerId === ownerId) {
      state.viewedOwner.loading = false;
      renderOwnerProfileView();
    }
  }
}

function renderAllViews() {
  updateHeaderPrimaryAction();
  updateNotificationsBadge();
  updateSettingsPageControls();

  // Lazy rendering: only re-render the currently visible view to keep mobile scrolling fast & battery-friendly
  const active = state.activeView || 'explore';
  if (active === 'explore') renderExploreView();
  else if (active === 'search') renderSearchView();
  else if (active === 'saved') renderSavedView();
  else if (active === 'my-listings') renderMyListingsView();
  else if (active === 'profile') renderProfileView();
  else if (active === 'profile-edit') renderProfileEditView();
  else if (active === 'owner-profile') renderOwnerProfileView();
  else if (active === 'property-editor') renderPropertyEditorGate();
  else if (active === 'settings') renderSettingsView();
  else if (active === 'property-detail' && state.currentDetailProperty) {
    renderPropertyCommentsSection();
  }

  if (state.activeModal === 'notifications-modal') {
    renderNotificationsDrawer();
  }
}

// ---------- Full-Page Property Detail View ----------

function renderPropertyDetailPage(item, ownerPublicProfile = null) {
  const body = document.getElementById('property-detail-body');
  const headerMeta = document.getElementById('detail-header-meta');
  const backBtn = document.getElementById('detail-back-btn');
  if (!body || !item) return;

  if (backBtn) {
    const labelMap = {
      explore: '← Back to Explore',
      search: '← Back to Search',
      saved: '← Back to Saved',
      'my-listings': '← Back to My Listings',
      profile: '← Back to Profile',
      'owner-profile': '← Back to Host Profile'
    };
    backBtn.textContent = labelMap[state.detailReturnView] || '← Back';
  }
  const isSold = item.status === 'Sold';
  if (headerMeta) {
    const statusDisplay = isSold ? 'Sold' : item.status === 'Booked' ? 'Owner Closed' : 'Active Listing';
    headerMeta.textContent = `${item.listingType || 'Rent'} · ${item.category || 'Apartment'} · ${statusDisplay}`;
  }

  const rawPhotos =
    item.photos && item.photos.length > 0
      ? item.photos.map((p) => safeMediaSrc(p))
      : [FALLBACK_PROPERTY_IMAGE];
  const photos = rawPhotos.length > 0 ? rawPhotos : [FALLBACK_PROPERTY_IMAGE];
  const isSaved = state.savedMap.has(item.id);
  const isOwnerSelf = Boolean(state.user && item.ownerId && state.user.uid === item.ownerId);

  const amenitiesHtml =
    item.amenities && item.amenities.length > 0
      ? `
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5">
          ${item.amenities
            .map(
              (a) => `
              <div class="flex items-center gap-2.5 text-sm text-secondary-theme">
                <svg class="w-4 h-4 shrink-0 accent-text" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">
                  <path d="m5 12 5 5L20 7" />
                </svg>
                <span class="truncate">${escapeHtml(a)}</span>
              </div>
            `
            )
            .join('')}
        </div>
      `
      : `<p class="text-sm text-muted-theme">Standard residential amenities included.</p>`;

  const hostName = ownerPublicProfile?.displayName || item.ownerName || 'Property Host';
  const hostVerified = false;
  const hostCity = ownerPublicProfile?.city || '';
  const hostRole =
    ownerPublicProfile?.role === 'Broker'
      ? 'Property Lister'
      : ownerPublicProfile?.role === 'Owner'
        ? 'Property Owner'
        : 'Property Lister';
  const safeHostAvatar = sanitizeMediaUrl(ownerPublicProfile?.avatarBase64, '');
  const hostAvatarHtml = safeHostAvatar
    ? `<img src="${escapeHtml(safeHostAvatar)}" alt="${escapeHtml(hostName)}" loading="lazy" decoding="async" class="w-12 h-12 rounded-xl object-cover shrink-0 border border-hairline" />`
    : `<div class="w-12 h-12 rounded-xl accent-soft-bg flex items-center justify-center font-display text-base font-semibold shrink-0 border border-hairline">${escapeHtml(getInitials(hostName))}</div>`;

  const areaNum = Number(item.areaSqFt) || 0;
  const priceNum = Number(item.price) || 0;
  const priceSubNote =
    item.listingType === 'Sale' && areaNum > 0 && priceNum > 0
      ? `₹${Math.round(priceNum / areaNum).toLocaleString('en-IN')} / sq.ft`
      : item.listingType === 'PG'
        ? 'Per bed / month'
        : 'Monthly rent';

  const latestComment = state.propertyComments[0];
  const commentsPreviewText = !state.commentsLoaded
    ? 'Loading comments...'
    : state.propertyComments.length === 0
      ? 'No comments yet. Ask the host a question or share your thoughts.'
      : `${latestComment.authorName}: ${String(latestComment.text || '').slice(0, 95)}${String(latestComment.text || '').length > 95 ? '...' : ''}`;

  body.innerHTML = `
    <div class="space-y-6 sm:space-y-7">
      <!-- Showcase Photo Gallery (Gallery-First Classic Frame) -->
      <div class="space-y-3">
        <div class="relative aspect-[4/3] sm:aspect-[16/9] max-h-[520px] w-full rounded-2xl overflow-hidden surface-subtle border border-hairline">
          <img
            id="detail-main-photo"
            src="${escapeHtml(photos[0])}"
            alt="${escapeHtml(item.title)}"
            decoding="async"
            referrerPolicy="no-referrer"
            data-hide-on-error="opacity"
            class="w-full h-full object-cover transition-opacity duration-200 ${isSold ? 'opacity-85' : ''}"
          />
          ${isSold ? `<span class="sold-stamp pointer-events-none absolute top-3.5 left-3.5 px-3 py-1.5 rounded-lg text-xs font-bold uppercase leading-none shadow-sm">Sold</span>` : ''}
          <div class="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/65 to-transparent"></div>

          ${
            photos.length > 1
              ? `
                <button type="button" id="detail-photo-prev" aria-label="Previous photo" class="absolute left-3 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-black/55 hover:bg-black/75 text-white flex items-center justify-center text-lg cursor-pointer transition-colors">
                  ‹
                </button>
                <button type="button" id="detail-photo-next" aria-label="Next photo" class="absolute right-3 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-black/55 hover:bg-black/75 text-white flex items-center justify-center text-lg cursor-pointer transition-colors">
                  ›
                </button>
              `
              : ''
          }

          <div class="pointer-events-none absolute bottom-3 left-4 right-4 flex items-center justify-between text-xs font-semibold text-white">
            <span>${escapeHtml(item.listingType)} &middot; ${escapeHtml(item.category)}</span>
            <span id="detail-photo-counter" class="tabular-nums">1 / ${photos.length}</span>
          </div>
        </div>

        ${
          photos.length > 1
            ? state.dataSaver
              ? `
                <button type="button" id="detail-show-thumbs-btn" class="btn-outline w-full sm:w-auto px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer min-h-[40px]">
                  Show all ${photos.length} thumbnails
                </button>
                <div id="detail-thumbs-strip" class="hidden grid grid-cols-5 gap-2 sm:gap-2.5">
                  ${photos
                    .map(
                      (src, idx) => `
                      <button
                        type="button"
                        data-gallery-idx="${idx}"
                        data-gallery-src="${escapeHtml(src)}"
                        class="detail-thumb-btn aspect-[4/3] rounded-xl overflow-hidden border-2 surface-subtle cursor-pointer transition-opacity min-h-[44px] ${idx === 0 ? 'border-[var(--accent-primary)] opacity-100' : 'border-transparent opacity-75 hover:opacity-100'}"
                      >
                        <img data-deferred-src="${escapeHtml(src)}" alt="Photo ${idx + 1}" loading="lazy" decoding="async" referrerPolicy="no-referrer" class="w-full h-full object-cover" />
                      </button>
                    `
                    )
                    .join('')}
                </div>
              `
              : `
                <div id="detail-thumbs-strip" class="grid grid-cols-5 gap-2 sm:gap-2.5">
                  ${photos
                    .map(
                      (src, idx) => `
                      <button
                        type="button"
                        data-gallery-idx="${idx}"
                        data-gallery-src="${escapeHtml(src)}"
                        class="detail-thumb-btn aspect-[4/3] rounded-xl overflow-hidden border-2 surface-subtle cursor-pointer transition-opacity min-h-[44px] ${idx === 0 ? 'border-[var(--accent-primary)] opacity-100' : 'border-transparent opacity-75 hover:opacity-100'}"
                      >
                        <img src="${escapeHtml(src)}" alt="Photo ${idx + 1}" loading="lazy" decoding="async" referrerPolicy="no-referrer" class="w-full h-full object-cover" />
                      </button>
                    `
                    )
                    .join('')}
                </div>
              `
            : ''
        }

        <!-- Mobile Quick Action Strip -->
        <div class="lg:hidden grid grid-cols-3 gap-2 pt-1">
          <button type="button" id="detail-mobile-save-btn" class="${isSaved ? 'btn-accent' : 'btn-outline'} w-full py-2.5 px-2 rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer min-h-[44px]">
            ${isSaved ? 'Saved ♥' : 'Save ♡'}
          </button>
          <button type="button" id="detail-mobile-share-btn" class="btn-outline w-full py-2.5 px-2 rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer min-h-[44px]">
            Share ↗
          </button>
          <button type="button" id="detail-mobile-jump-btn" class="btn-accent w-full py-2.5 px-2 rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer min-h-[44px]">
            ${isOwnerSelf ? 'Manage ↓' : item.status === 'Sold' ? 'Details ↓' : 'Contact ↓'}
          </button>
        </div>
      </div>

      <!-- Classic Editorial Title & Price Masthead -->
      <div class="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div class="min-w-0 max-w-3xl space-y-1.5">
          <h2 class="font-display text-2xl sm:text-4xl font-semibold text-primary-theme leading-tight">${escapeHtml(item.title)}</h2>
          <p class="text-sm text-secondary-theme flex items-center gap-1.5">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="shrink-0 text-muted-theme" aria-hidden="true">
              <path d="M21 10c0 7-9 13-9 13S3 17 3 10a9 9 0 0 1 18 0Z" />
              <circle cx="12" cy="10" r="3" />
            </svg>
            <span>${escapeHtml(item.locality)}, ${escapeHtml(item.city)}</span>
          </p>
        </div>

        <div class="md:text-right shrink-0">
          <p class="font-display text-2xl sm:text-4xl font-bold text-primary-theme tabular-nums">${escapeHtml(formatINR(item.price, item.listingType))}</p>
          <p class="text-xs text-muted-theme mt-0.5">${escapeHtml(priceSubNote)}</p>
        </div>
      </div>

      <!-- Clean Unboxed Hairline Specifications Band -->
      <div class="py-4 sm:py-5 border-y border-hairline grid grid-cols-2 sm:grid-cols-4 gap-y-4 divide-x divide-[var(--border-hairline)]">
        <div class="pr-4">
          <span class="block text-xs text-muted-theme">Bedrooms</span>
          <span class="block font-display text-lg sm:text-xl font-semibold text-primary-theme tabular-nums mt-0.5">${Number(item.bedrooms)} BHK</span>
        </div>
        <div class="pl-4 sm:px-5">
          <span class="block text-xs text-muted-theme">Bathrooms</span>
          <span class="block font-display text-lg sm:text-xl font-semibold text-primary-theme tabular-nums mt-0.5">${Number(item.bathrooms)} ${Number(item.bathrooms) === 1 ? 'Bath' : 'Baths'}</span>
        </div>
        <div class="pr-4 sm:px-5 border-l-0 sm:border-l">
          <span class="block text-xs text-muted-theme">Carpet Area</span>
          <span class="block font-display text-lg sm:text-xl font-semibold text-primary-theme tabular-nums mt-0.5">${Number(item.areaSqFt).toLocaleString('en-IN')} sq.ft</span>
        </div>
        <div class="pl-4">
          <span class="block text-xs text-muted-theme">Status</span>
          <span class="block font-display text-lg sm:text-xl font-semibold mt-0.5 truncate" style="color: ${isSold ? 'var(--status-danger)' : 'var(--text-primary)'};">${isSold ? 'Sold' : item.status === 'Booked' ? 'Owner Closed' : 'Listed'}</span>
        </div>
      </div>

      <!-- Two-Column Monograph Reading & Contact Dossier -->
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8 items-start">
        <!-- Left: Story, Amenities & Discussion -->
        <div class="lg:col-span-7 space-y-5">
          <div class="surface-card rounded-2xl p-5 sm:p-7 space-y-6">
            <div>
              <h3 class="font-display text-xl font-semibold text-primary-theme mb-2.5">About this home</h3>
              <p class="text-[15px] text-secondary-theme leading-relaxed whitespace-pre-line max-w-[68ch]">${escapeHtml(item.description)}</p>
            </div>

            <div class="pt-5 border-t border-hairline">
              <h3 class="font-display text-xl font-semibold text-primary-theme mb-3.5">Amenities</h3>
              ${amenitiesHtml}
            </div>
          </div>

          <!-- Compact Discussion Row -->
          <div class="surface-card rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div class="min-w-0 space-y-1">
              <p class="text-xs text-muted-theme tabular-nums">
                Public Q&amp;A &middot; <span id="detail-comments-summary-count">${state.propertyComments.length}</span> ${state.propertyComments.length === 1 ? 'comment' : 'comments'}
              </p>
              <h3 class="font-display text-lg font-semibold text-primary-theme">Comments &amp; Questions</h3>
              <p id="detail-comments-summary-preview" class="text-xs text-secondary-theme truncate">${escapeHtml(commentsPreviewText)}</p>
            </div>

            <button
              type="button"
              id="detail-open-comments-btn"
              class="btn-outline px-4 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer min-h-[44px]"
            >
              Open Comments
            </button>
          </div>
        </div>

        <!-- Right: Single Combined Classic Host & Contact Dossier -->
        <div class="lg:col-span-5 lg:sticky lg:top-24">
          <div id="detail-action-module" class="surface-card rounded-2xl overflow-hidden scroll-mt-20">
            <!-- Host Header Band -->
            <div class="p-5 sm:p-6 bg-[var(--bg-elevated)] border-b border-hairline space-y-3">
              <div class="flex items-center justify-between gap-2">
                <span class="text-xs font-medium text-muted-theme">Listed By</span>
                <button
                  type="button"
                  data-action="open-owner-profile"
                  data-owner-id="${escapeHtml(item.ownerId || '')}"
                  data-owner-name="${escapeHtml(hostName)}"
                  data-owner-verified="${hostVerified ? '1' : '0'}"
                  class="text-xs font-semibold accent-text hover:underline cursor-pointer"
                >
                  View Profile →
                </button>
              </div>
              <div
                class="flex items-center gap-3.5 cursor-pointer group"
                data-action="open-owner-profile"
                data-owner-id="${escapeHtml(item.ownerId || '')}"
                data-owner-name="${escapeHtml(hostName)}"
                data-owner-verified="${hostVerified ? '1' : '0'}"
              >
                ${hostAvatarHtml}
                <div class="min-w-0 flex-1">
                  <p class="font-display text-lg font-semibold text-primary-theme truncate group-hover:underline">${escapeHtml(hostName)}</p>
                  <p class="text-xs text-secondary-theme truncate">${escapeHtml(hostRole)}${hostCity ? ' · ' + escapeHtml(hostCity) : ''}</p>
                </div>
              </div>
            </div>

            <!-- Direct Contact & Actions -->
            <div class="p-5 sm:p-6 space-y-5">
              ${(() => {
                const shareUrl = getPropertyShareUrl(item.id);
                const safePhone = sanitizeContactPhone(item.contactPhone || '');
                const safeWhatsapp = sanitizeContactPhone(item.contactWhatsapp || item.contactPhone || '');
                const safeEmail = isValidContactEmail(item.contactEmail || '') ? String(item.contactEmail).trim() : '';
                const telHref = buildTelUrl(safePhone);
                const waHref = buildWhatsappUrl(safeWhatsapp, item.title, shareUrl);
                const mailHref = buildMailtoUrl(safeEmail, item.title, shareUrl);
                const hasDirectContact = Boolean(telHref || waHref || mailHref);

                if (isOwnerSelf) {
                  const isPendingSold = state.pendingSoldId === item.id;
                  const isUpdatingStatus = state.updatingStatusIds.has(item.id);
                  return `
                    <div class="space-y-3">
                      <div class="flex items-center justify-between gap-2 pb-2.5 border-b border-hairline">
                        <span class="text-xs font-medium text-muted-theme">Listing Status</span>
                        <span class="text-xs font-semibold" style="color: ${isSold ? 'var(--status-danger)' : 'var(--status-verified)'};">
                          ${isSold ? 'Marked as Sold' : 'Active &amp; Live'}
                        </span>
                      </div>
                      ${
                        isSold
                          ? `
                            <button type="button" data-action="mark-available" data-id="${escapeHtml(item.id)}" ${isUpdatingStatus ? 'disabled' : ''} class="btn-outline w-full py-2.5 rounded-xl text-sm font-semibold cursor-pointer min-h-[44px] disabled:opacity-60" style="color: var(--status-verified); border-color: var(--status-verified);">
                              ${isUpdatingStatus ? 'Updating...' : 'Mark as Available Again'}
                            </button>
                          `
                          : isPendingSold
                            ? `
                              <div class="surface-subtle rounded-xl p-3.5 space-y-2.5">
                                <p class="text-xs font-medium text-primary-theme">Mark this property as <strong>Sold</strong>? Direct contact buttons will be hidden for visitors.</p>
                                <div class="grid grid-cols-2 gap-2">
                                  <button type="button" data-action="confirm-sold" data-id="${escapeHtml(item.id)}" ${isUpdatingStatus ? 'disabled' : ''} class="py-2.5 rounded-xl text-xs font-semibold text-white cursor-pointer min-h-[42px] disabled:opacity-60" style="background-color: #6d213c;">
                                    ${isUpdatingStatus ? 'Saving...' : 'Confirm Sold'}
                                  </button>
                                  <button type="button" data-action="cancel-sold" class="btn-outline py-2.5 rounded-xl text-xs font-semibold cursor-pointer min-h-[42px]">
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            `
                            : `
                              <button type="button" data-action="ask-sold" data-id="${escapeHtml(item.id)}" class="btn-outline w-full py-2.5 rounded-xl text-sm font-semibold cursor-pointer min-h-[44px]" style="color: #6d213c;">
                                Mark as Sold
                              </button>
                            `
                      }
                      <button type="button" id="detail-edit-own-btn" class="btn-accent w-full py-2.5 rounded-xl text-sm font-semibold cursor-pointer min-h-[44px]">
                        Edit Listing &amp; Contact Info
                      </button>
                      ${
                        hasDirectContact
                          ? `
                            <div class="surface-subtle rounded-xl p-3.5 text-xs text-secondary-theme space-y-1">
                              <p class="font-semibold text-primary-theme">Published Contact Details</p>
                              ${safePhone ? `<p class="tabular-nums">Call: ${escapeHtml(safePhone)}</p>` : ''}
                              ${safeWhatsapp ? `<p class="tabular-nums">WhatsApp: ${escapeHtml(safeWhatsapp)}</p>` : ''}
                              ${safeEmail ? `<p class="truncate">Email: ${escapeHtml(safeEmail)}</p>` : ''}
                            </div>
                          `
                          : `<p class="text-xs text-muted-theme">No direct phone, WhatsApp, or email added yet. Edit this listing to let visitors reach you directly.</p>`
                      }
                    </div>
                  `;
                }

                if (isSold) {
                  return `
                    <div class="surface-subtle rounded-xl p-4 text-xs space-y-1.5 border border-hairline">
                      <p class="font-semibold text-sm" style="color: var(--status-danger);">Marked as Sold</p>
                      <p class="text-secondary-theme">The owner has marked this property as sold. Direct contact is now closed.</p>
                      <p class="text-muted-theme">You can still browse similar homes below.</p>
                    </div>
                  `;
                }

                return `
                  <div class="space-y-3">
                    <div class="flex items-center justify-between gap-2">
                      <p class="text-xs font-semibold text-primary-theme">Contact Owner Directly</p>
                      <span class="text-xs text-muted-theme">No brokerage</span>
                    </div>
                    ${
                      hasDirectContact
                        ? `
                          <div class="space-y-2.5">
                            ${
                              waHref
                                ? `
                                  <a
                                    href="${escapeHtml(waHref)}"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    class="w-full py-2.5 px-4 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 min-h-[46px] transition-opacity hover:opacity-90"
                                    style="background-color: #15803d; color: #ffffff;"
                                  >
                                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                                      <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
                                    </svg>
                                    <span>WhatsApp Owner</span>
                                  </a>
                                `
                                : ''
                            }
                            ${
                              telHref
                                ? `
                                  <a
                                    href="${escapeHtml(telHref)}"
                                    class="btn-accent w-full py-2.5 px-4 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 min-h-[46px]"
                                  >
                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                                      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
                                    </svg>
                                    <span class="tabular-nums">Call ${escapeHtml(safePhone)}</span>
                                  </a>
                                `
                                : ''
                            }
                            ${
                              mailHref
                                ? `
                                  <a
                                    href="${escapeHtml(mailHref)}"
                                    class="btn-outline w-full py-2.5 px-4 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 min-h-[46px]"
                                  >
                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                                      <rect x="2" y="4" width="20" height="16" rx="2" />
                                      <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                                    </svg>
                                    <span class="truncate">Email ${escapeHtml(safeEmail)}</span>
                                  </a>
                                `
                                : ''
                            }
                          </div>
                        `
                        : `
                          <div class="surface-subtle rounded-xl p-3.5 text-xs text-secondary-theme space-y-2">
                            <p class="font-medium text-primary-theme">No direct contact details added yet.</p>
                            <p class="text-muted-theme">Ask the owner in the public Comments section.</p>
                            <button type="button" id="detail-contact-comments-fallback-btn" class="btn-outline w-full py-2 rounded-xl text-xs font-semibold cursor-pointer min-h-[42px]">
                              Ask in Comments
                            </button>
                          </div>
                        `
                    }
                  </div>
                `;
              })()}

              <!-- Quiet Secondary Actions Footer -->
              <div class="pt-4 border-t border-hairline grid grid-cols-3 gap-2">
                <button type="button" id="detail-save-btn" data-id="${escapeHtml(item.id)}" class="${isSaved ? 'btn-accent' : 'btn-outline'} w-full py-2 px-2 rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer min-h-[42px]">
                  ${isSaved ? 'Saved ♥' : 'Save ♡'}
                </button>
                <button type="button" id="detail-share-btn" data-id="${escapeHtml(item.id)}" class="btn-outline w-full py-2 px-2 rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer min-h-[42px]">
                  Share ↗
                </button>
                <button type="button" id="detail-action-comments-btn" class="btn-outline w-full py-2 px-2 rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer min-h-[42px]">
                  Q&amp;A (<span id="detail-comments-btn-count" class="tabular-nums">${state.propertyComments.length}</span>)
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Very Bottom: Recommended Properties -->
      <div id="detail-similar-homes" class="pt-4"></div>
    </div>
  `;

  let currentPhotoIdx = 0;
  const setDetailPhoto = (nextIdx) => {
    currentPhotoIdx = ((nextIdx % photos.length) + photos.length) % photos.length;
    const mainImg = document.getElementById('detail-main-photo');
    const counterEl = document.getElementById('detail-photo-counter');
    if (mainImg) {
      mainImg.style.opacity = '1';
      mainImg.src = photos[currentPhotoIdx];
    }
    if (counterEl) {
      counterEl.textContent = `${currentPhotoIdx + 1} / ${photos.length}`;
    }
    body.querySelectorAll('.detail-thumb-btn').forEach((b, idx) => {
      const isCurrent = idx === currentPhotoIdx;
      b.classList.toggle('border-[var(--accent-primary)]', isCurrent);
      b.classList.toggle('opacity-100', isCurrent);
      b.classList.toggle('border-transparent', !isCurrent);
      b.classList.toggle('opacity-75', !isCurrent);
    });
  };

  body.querySelectorAll('.detail-thumb-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-gallery-idx') || 0);
      setDetailPhoto(idx);
    });
  });

  document.getElementById('detail-photo-prev')?.addEventListener('click', () => {
    setDetailPhoto(currentPhotoIdx - 1);
  });
  document.getElementById('detail-photo-next')?.addEventListener('click', () => {
    setDetailPhoto(currentPhotoIdx + 1);
  });
  document.getElementById('detail-show-thumbs-btn')?.addEventListener('click', (e) => {
    const strip = document.getElementById('detail-thumbs-strip');
    if (strip) {
      strip.querySelectorAll('img[data-deferred-src]').forEach((imgEl) => {
        imgEl.setAttribute('src', imgEl.getAttribute('data-deferred-src') || '');
        imgEl.removeAttribute('data-deferred-src');
      });
      strip.classList.remove('hidden');
    }
    e.currentTarget?.classList.add('hidden');
  });

  document.getElementById('detail-open-comments-btn')?.addEventListener('click', openPropertyCommentsModal);
  document.getElementById('detail-action-comments-btn')?.addEventListener('click', openPropertyCommentsModal);

  document.getElementById('detail-share-btn')?.addEventListener('click', () => {
    sharePropertyListing(item);
  });
  document.getElementById('detail-mobile-share-btn')?.addEventListener('click', () => {
    sharePropertyListing(item);
  });
  document.getElementById('detail-mobile-jump-btn')?.addEventListener('click', () => {
    const actionModule = document.getElementById('detail-action-module');
    safeScrollIntoView(actionModule);
  });

  

  const handleDetailSaveClick = async () => {
    await toggleSaveProperty(item.id);
    const nowSaved = state.savedMap.has(item.id);
    const btn = document.getElementById('detail-save-btn');
    if (btn) {
      btn.textContent = nowSaved ? 'Saved ♥' : 'Save ♡';
      btn.className = `${nowSaved ? 'btn-accent' : 'btn-outline'} w-full py-2.5 px-2.5 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap cursor-pointer min-h-[46px] sm:min-h-[44px]`;
    }
    const mobileBtn = document.getElementById('detail-mobile-save-btn');
    if (mobileBtn) {
      mobileBtn.textContent = nowSaved ? 'Saved ♥' : 'Save ♡';
      mobileBtn.className = `${nowSaved ? 'btn-accent' : 'btn-outline'} w-full py-2.5 px-2 rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer min-h-[46px]`;
    }
  };
  document.getElementById('detail-save-btn')?.addEventListener('click', handleDetailSaveClick);
  document.getElementById('detail-mobile-save-btn')?.addEventListener('click', handleDetailSaveClick);

  document.getElementById('detail-edit-own-btn')?.addEventListener('click', () => {
    openPropertyEditorPage(item, 'property-detail');
  });

  document.getElementById('detail-contact-comments-fallback-btn')?.addEventListener('click', openPropertyCommentsModal);

  renderPropertyCommentsSection();
  renderDetailSimilarSection(item);
}

function renderDetailSimilarSection(item) {
  const container = document.getElementById('detail-similar-homes');
  if (!container || !item) return;

  const poolMap = new Map();
  getActiveExploreListings().forEach((p) => {
    if (p?.id) poolMap.set(p.id, p);
  });
  state.myListings.forEach((p) => {
    if (p?.id && !state.deletedPropertyIds.has(p.id) && !poolMap.has(p.id)) {
      poolMap.set(p.id, p);
    }
  });
  const pool = Array.from(poolMap.values());

  const similar = getSimilarPropertiesForDetail(
    item,
    pool,
    getAIActivityContext(),
    3
  );

  if (!similar || similar.length === 0) {
    container.innerHTML = '';
    return;
  }

  container.innerHTML = `
    <div class="pt-7 border-t border-hairline space-y-4">
      <div class="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p class="text-xs font-medium accent-text">Recommended Next</p>
          <h3 class="font-display text-xl sm:text-2xl font-semibold text-primary-theme">Similar &amp; AI Recommended Homes</h3>
          <p class="text-xs text-secondary-theme mt-0.5">Matched to this property and your browsing activity</p>
        </div>
        <button type="button" id="detail-similar-browse-btn" class="btn-outline px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer">
          Explore All →
        </button>
      </div>
      <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        ${similar
          .map((rec) =>
            buildPropertyCardHtml(rec.item, {
              layout: 'grid',
              aiBadge: `${rec.matchPercent}% Match`,
              aiReason: rec.reason
            })
          )
          .join('')}
      </div>
    </div>
  `;

  document.getElementById('detail-similar-browse-btn')?.addEventListener('click', () => {
    switchView('explore');
  });
}

function formatCommentTime(ts) {
  if (!ts || !ts.toDate) return 'Just now';
  try {
    const d = ts.toDate();
    const diffSec = Math.floor((Date.now() - d.getTime()) / 1000);
    if (diffSec < 45) return 'Just now';
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
    return d.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
  } catch {
    return 'Recently';
  }
}

function detachPropertyCommentsListener() {
  if (typeof state.unsubs.propertyComments === 'function') {
    state.unsubs.propertyComments();
    state.unsubs.propertyComments = null;
  }
  state.propertyComments = [];
  state.commentsLoaded = false;
  state.commentsPropertyId = null;
  state.editingCommentId = null;
  state.deletingCommentId = null;
}

function attachPropertyCommentsListener(propertyId) {
  if (!propertyId) return;
  if (state.commentsPropertyId !== propertyId) {
    state.commentDraft = '';
    state.commentsLimit = 20;
  }
  detachPropertyCommentsListener();
  state.commentsPropertyId = propertyId;
  state.commentsLoaded = false;
  renderPropertyCommentsSection();

  const q = query(
    collection(db, 'properties', propertyId, 'comments'),
    where('propertyId', '==', propertyId),
    limit(state.commentsLimit)
  );
  state.unsubs.propertyComments = onSnapshot(
    q,
    (snap) => {
      if (state.commentsPropertyId !== propertyId) return;
      const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      items.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
      state.propertyComments = items;
      state.commentsLoaded = true;
      renderPropertyCommentsSection();
    },
    (err) => {
      state.commentsLoaded = true;
      renderPropertyCommentsSection();
      handleFirestoreError(err, OperationType.LIST, `properties/${propertyId}/comments`);
    }
  );
}

function openPropertyCommentsModal() {
  const modal = document.getElementById('comments-modal');
  const propTitleEl = document.getElementById('comments-modal-property-title');
  const inputEl = document.getElementById('comments-modal-input');
  const charCountEl = document.getElementById('comments-modal-char-count');
  const item = state.currentDetailProperty;
  if (!modal || !item) return;

  if (propTitleEl) {
    propTitleEl.textContent = item.title || 'Property Discussion';
  }
  if (inputEl) {
    inputEl.value = state.commentsPropertyId === item.id ? state.commentDraft : '';
    inputEl.placeholder = state.user
      ? 'Write a comment or ask the host a question...'
      : 'Sign in to post a comment or ask a question...';
  }
  if (charCountEl) {
    charCountEl.textContent = `${(state.commentsPropertyId === item.id ? state.commentDraft : '').length} / 600`;
  }

  renderPropertyCommentsSection();
  modal.classList.remove('hidden');
  openOverlayModalHistory('comments-modal');
  if (state.user && inputEl) {
    setTimeout(() => inputEl.focus(), 60);
  }
}

function closePropertyCommentsModal(silent = false) {
  const modal = document.getElementById('comments-modal');
  if (!modal || modal.classList.contains('hidden')) return;
  dismissOverlayModal('comments-modal', silent);
}

function renderPropertyCommentsSection() {
  const listEl = document.getElementById('comments-modal-list');
  const modalCountEl = document.getElementById('comments-modal-count');
  const summaryCountEl = document.getElementById('detail-comments-summary-count');
  const btnCountEl = document.getElementById('detail-comments-btn-count');
  const summaryPreviewEl = document.getElementById('detail-comments-summary-preview');
  const item = state.currentDetailProperty;

  const totalCount = state.propertyComments.length;
  if (modalCountEl) modalCountEl.textContent = String(totalCount);
  if (summaryCountEl) summaryCountEl.textContent = String(totalCount);
  if (btnCountEl) btnCountEl.textContent = String(totalCount);

  if (summaryPreviewEl) {
    if (!state.commentsLoaded) {
      summaryPreviewEl.textContent = 'Loading comments...';
    } else if (totalCount === 0) {
      summaryPreviewEl.textContent = 'No comments yet. Ask the host a question or share your thoughts.';
    } else {
      const latest = state.propertyComments[0];
      const rawText = String(latest.text || '');
      summaryPreviewEl.textContent = `${latest.authorName}: ${rawText.slice(0, 95)}${rawText.length > 95 ? '...' : ''}`;
    }
  }

  if (!listEl || !item) return;

  if (!state.commentsLoaded) {
    listEl.innerHTML = Array.from({ length: 2 })
      .map(
        () => `
        <div class="surface-subtle rounded-xl p-4 space-y-2 animate-pulse">
          <div class="flex items-center gap-2.5">
            <div class="w-8 h-8 rounded-full bg-[var(--border-hairline)]"></div>
            <div class="h-3 w-32 rounded bg-[var(--border-hairline)]"></div>
          </div>
          <div class="h-3 w-4/5 rounded bg-[var(--border-hairline)]"></div>
        </div>
      `
      )
      .join('');
    return;
  }

  if (state.propertyComments.length === 0) {
    listEl.innerHTML = `
      <div class="surface-subtle rounded-xl p-6 text-center">
        <p class="text-sm font-medium text-primary-theme">No comments yet</p>
        <p class="text-xs text-secondary-theme mt-1">Be the first to ask a question or share a comment about this property.</p>
      </div>
    `;
    return;
  }

  const currentUid = state.user?.uid || '';
  const isPropOwner = Boolean(currentUid && item.ownerId === currentUid);

  const commentsHtml = state.propertyComments
    .map((c) => {
      const isAuthor = Boolean(currentUid && c.authorId === currentUid);
      const canEdit = isAuthor;
      const canDelete = isAuthor || isPropOwner;
      const isEditing = state.editingCommentId === c.id;
      const isConfirmingDelete = state.deletingCommentId === c.id;

      const createdMs = c.createdAt?.toMillis?.() || 0;
      const updatedMs = c.updatedAt?.toMillis?.() || 0;
      const wasEdited = createdMs > 0 && updatedMs > createdMs + 1500;

      const safeCommentAvatar = sanitizeMediaUrl(c.authorAvatar, '');
      const avatarHtml = safeCommentAvatar
        ? `<img src="${escapeHtml(safeCommentAvatar)}" alt="${escapeHtml(c.authorName)}" loading="lazy" decoding="async" class="w-8 h-8 rounded-full object-cover shrink-0 border border-hairline" />`
        : `<div class="w-8 h-8 rounded-full accent-soft-bg flex items-center justify-center font-display text-xs font-semibold shrink-0 border border-hairline">${escapeHtml(getInitials(c.authorName))}</div>`;

      const verifiedIcon = '';

      const hostTag = c.isOwnerReply
        ? `<span class="text-[11px] font-semibold accent-text">&middot; Owner</span>`
        : '';

      return `
        <article class="surface-subtle rounded-xl p-4 space-y-2.5 border border-hairline">
          <div class="flex items-start justify-between gap-2">
            <div class="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                data-action="open-owner-profile"
                data-owner-id="${escapeHtml(c.authorId)}"
                data-owner-name="${escapeHtml(c.authorName)}"
                data-owner-verified="${c.authorVerified ? '1' : '0'}"
                data-profile-context="${c.isOwnerReply ? 'host' : 'requester'}"
                class="shrink-0 cursor-pointer"
              >
                ${avatarHtml}
              </button>
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    data-action="open-owner-profile"
                    data-owner-id="${escapeHtml(c.authorId)}"
                    data-owner-name="${escapeHtml(c.authorName)}"
                    data-owner-verified="${c.authorVerified ? '1' : '0'}"
                    data-profile-context="${c.isOwnerReply ? 'host' : 'requester'}"
                    class="text-xs font-semibold text-primary-theme hover:underline truncate cursor-pointer"
                  >
                    ${escapeHtml(c.authorName)}
                  </button>
                  ${verifiedIcon}
                  ${hostTag}
                </div>
                <p class="text-[11px] text-muted-theme">
                  ${escapeHtml(formatCommentTime(c.createdAt))}${wasEdited ? ' · edited' : ''}
                </p>
              </div>
            </div>

            ${
              canEdit || canDelete
                ? `
                  <div class="flex items-center gap-2 shrink-0 text-[11px] font-semibold">
                    ${
                      canEdit && !isEditing
                        ? `<button type="button" data-comment-edit="${escapeHtml(c.id)}" class="accent-text hover:underline cursor-pointer">Edit</button>`
                        : ''
                    }
                    ${
                      canDelete && !isConfirmingDelete
                        ? `<button type="button" data-comment-ask-delete="${escapeHtml(c.id)}" class="hover:underline cursor-pointer" style="color: var(--status-danger);">Delete</button>`
                        : ''
                    }
                    ${
                      isConfirmingDelete
                        ? `
                          <button type="button" data-comment-confirm-delete="${escapeHtml(c.id)}" class="px-2 py-0.5 rounded-md text-white cursor-pointer" style="background-color: var(--status-danger);">Confirm</button>
                          <button type="button" data-comment-cancel-delete="${escapeHtml(c.id)}" class="text-secondary-theme hover:underline cursor-pointer">Cancel</button>
                        `
                        : ''
                    }
                  </div>
                `
                : ''
            }
          </div>

          ${
            isEditing
              ? `
                <div class="space-y-2">
                  <textarea id="comment-edit-input-${escapeHtml(c.id)}" rows="2" maxlength="600" class="input-field w-full rounded-xl px-3 py-2 text-xs">${escapeHtml(c.text)}</textarea>
                  <div class="flex items-center justify-end gap-2">
                    <button type="button" data-comment-cancel-edit="${escapeHtml(c.id)}" class="btn-outline px-3 py-1 rounded-lg text-[11px] font-semibold cursor-pointer">Cancel</button>
                    <button type="button" data-comment-save-edit="${escapeHtml(c.id)}" class="btn-accent px-3 py-1 rounded-lg text-[11px] font-semibold cursor-pointer">Save</button>
                  </div>
                </div>
              `
              : `<p class="text-sm text-secondary-theme leading-relaxed whitespace-pre-line break-words">${escapeHtml(c.text)}</p>`
          }
        </article>
      `;
    })
    .join('');

  const hasMoreComments = state.propertyComments.length >= state.commentsLimit && state.commentsLimit < 100;
  const loadMoreHtml = hasMoreComments
    ? `
      <div class="pt-2 text-center">
        <button type="button" id="detail-comments-load-more-btn" class="btn-outline px-4 py-1.5 rounded-xl text-xs font-semibold cursor-pointer">
          Load More Comments
        </button>
      </div>
    `
    : '';

  listEl.innerHTML = `${commentsHtml}${loadMoreHtml}`;

  listEl.querySelectorAll('[data-action="open-owner-profile"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      closePropertyCommentsModal(true);
      const ownerId = btn.getAttribute('data-owner-id') || '';
      const ownerName = btn.getAttribute('data-owner-name') || 'Property Host';
      const ownerVerified = btn.getAttribute('data-owner-verified') === '1';
      const profileContext = btn.getAttribute('data-profile-context') || 'host';
      openOwnerProfile(ownerId, ownerName, ownerVerified, null, profileContext);
    });
  });

  listEl.querySelectorAll('[data-comment-edit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.editingCommentId = btn.getAttribute('data-comment-edit');
      state.deletingCommentId = null;
      renderPropertyCommentsSection();
    });
  });

  listEl.querySelectorAll('[data-comment-cancel-edit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.editingCommentId = null;
      renderPropertyCommentsSection();
    });
  });

  listEl.querySelectorAll('[data-comment-save-edit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const commentId = btn.getAttribute('data-comment-save-edit');
      if (commentId) handleSavePropertyCommentEdit(item.id, commentId);
    });
  });

  listEl.querySelectorAll('[data-comment-ask-delete]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.deletingCommentId = btn.getAttribute('data-comment-ask-delete');
      state.editingCommentId = null;
      renderPropertyCommentsSection();
    });
  });

  listEl.querySelectorAll('[data-comment-cancel-delete]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.deletingCommentId = null;
      renderPropertyCommentsSection();
    });
  });

  listEl.querySelectorAll('[data-comment-confirm-delete]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const commentId = btn.getAttribute('data-comment-confirm-delete');
      if (commentId) handleDeletePropertyComment(item.id, commentId);
    });
  });

  document.getElementById('detail-comments-load-more-btn')?.addEventListener('click', () => {
    state.commentsLimit = Math.min(100, state.commentsLimit + 20);
    attachPropertyCommentsListener(item.id);
  });
}

async function handlePostPropertyComment(e, propertyItem) {
  e.preventDefault();
  if (!requireSignedInUser('post a comment')) return;
  if (!propertyItem?.id) return;

  const inputEl = document.getElementById('comments-modal-input');
  const submitBtn = document.getElementById('comments-modal-submit-btn');
  const charCountEl = document.getElementById('comments-modal-char-count');
  const text = (inputEl?.value || '').trim().slice(0, 600);

  if (text.length < 1) {
    showToast('Please write a comment before posting.', 'error');
    return;
  }

  if (submitBtn) submitBtn.disabled = true;

  const authorName = (state.profile?.displayName || state.user.displayName || 'Gharana Member').trim().slice(0, 80) || 'Gharana Member';
  const authorAvatar = (state.profile?.avatarBase64 || '').slice(0, 120000);
  const authorVerified = false;
  const isOwnerReply = Boolean(propertyItem.ownerId && propertyItem.ownerId === state.user.uid);
  const commentRef = doc(collection(db, 'properties', propertyItem.id, 'comments'));

  try {
    await setDoc(commentRef, {
      propertyId: propertyItem.id,
      authorId: state.user.uid,
      authorName,
      authorAvatar,
      authorVerified,
      isOwnerReply,
      text,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });

    state.commentDraft = '';
    if (inputEl) inputEl.value = '';
    if (charCountEl) charCountEl.textContent = '0 / 600';
    recordPropertyActivity(state.user?.uid || 'guest', 'comment', propertyItem);
    showToast('Comment posted.');

    if (!isOwnerReply && propertyItem.ownerId) {
      await createAppNotification({
        userId: propertyItem.ownerId,
        type: 'property_comment',
        title: `New comment from ${authorName}`,
        body: `${authorName} commented on "${(propertyItem.title || 'your property').slice(0, 55)}": ${text.slice(0, 100)}`,
        relatedId: propertyItem.id,
        targetView: 'property-detail'
      });
    }
  } catch (err) {
    showToast('Could not post comment. Please try again.', 'error');
    handleFirestoreError(err, OperationType.CREATE, `properties/${propertyItem.id}/comments`);
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
}

async function handleSavePropertyCommentEdit(propertyId, commentId) {
  if (!requireSignedInUser('edit your comment')) return;
  const inputEl = document.getElementById(`comment-edit-input-${commentId}`);
  const text = (inputEl?.value || '').trim().slice(0, 600);
  if (text.length < 1) {
    showToast('Comment cannot be empty.', 'error');
    return;
  }

  const authorName = (state.profile?.displayName || state.user.displayName || 'Gharana Member').trim().slice(0, 80) || 'Gharana Member';
  const authorAvatar = (state.profile?.avatarBase64 || '').slice(0, 120000);

  try {
    await updateDoc(doc(db, 'properties', propertyId, 'comments', commentId), {
      text,
      authorName,
      authorAvatar,
      updatedAt: serverTimestamp()
    });
    state.editingCommentId = null;
    showToast('Comment updated.');
  } catch (err) {
    showToast('Could not update comment.', 'error');
    handleFirestoreError(err, OperationType.UPDATE, `properties/${propertyId}/comments/${commentId}`);
  }
}

async function handleDeletePropertyComment(propertyId, commentId) {
  if (!requireSignedInUser('delete a comment')) return;
  try {
    await deleteDoc(doc(db, 'properties', propertyId, 'comments', commentId));
    state.deletingCommentId = null;
    showToast('Comment deleted.');
  } catch (err) {
    showToast('Could not delete comment.', 'error');
    handleFirestoreError(err, OperationType.DELETE, `properties/${propertyId}/comments/${commentId}`);
  }
}

async function openPropertyDetail(propertyId, returnViewOverride = null, pushHistory = true) {
  let item =
    state.listings.find((l) => l.id === propertyId) ||
    state.myListings.find((l) => l.id === propertyId) ||
    state.viewedOwner?.listings?.find((l) => l.id === propertyId);

  if (!item) {
    try {
      const snap = await getDoc(doc(db, 'properties', propertyId));
      if (snap.exists()) {
        item = { id: snap.id, ...snap.data() };
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `properties/${propertyId}`);
      return;
    }
  }
  if (!item) {
    removePropertyFromLocalState(propertyId);
    if (state.user && state.savedMap.has(propertyId)) {
      deleteDoc(doc(db, 'users', state.user.uid, 'saved', propertyId)).catch(() => {});
    }
    renderAllViews();
    showToast('This property listing has been deleted or is no longer available.', 'error');
    return;
  }

  recordPropertyActivity(state.user?.uid || 'guest', 'view', item);

  state.detailReturnView =
    returnViewOverride ||
    (state.activeView !== 'property-detail' ? state.activeView : state.detailReturnView || 'explore');
  state.currentDetailProperty = item;

  renderPropertyDetailPage(item, null);
  switchView('property-detail', { pushHistory });
  attachPropertyCommentsListener(item.id);

  if (item.ownerId) {
    if (state.user && state.user.uid === item.ownerId && state.profile) {
      renderPropertyDetailPage(item, state.profile);
      return;
    }
    try {
      const pubSnap = await getDoc(doc(db, 'publicProfiles', item.ownerId));
      if (pubSnap.exists() && state.currentDetailProperty?.id === item.id) {
        renderPropertyDetailPage(item, pubSnap.data());
      }
    } catch (err) {
      console.warn('Could not load host public profile card:', err);
    }
  }
}

// ---------- Dedicated Property Post / Edit Page & Max 5 Base64 Photos ----------

function renderFormPhotoPreviews() {
  const container = document.getElementById('prop-photo-previews');
  const counter = document.getElementById('prop-photo-counter');
  if (counter) counter.textContent = `${state.formPhotos.length} / ${MAX_PROPERTY_PHOTOS} photos`;
  if (!container) return;

  container.innerHTML = state.formPhotos
    .map((photo, idx) => {
      const sizeKB = estimateBase64KB(photo);
      const sizeLabel = sizeKB > 0 ? `${sizeKB} KB` : 'Preset';
      return `
        <div class="relative rounded-xl overflow-hidden surface-subtle border border-hairline group">
          <img src="${escapeHtml(safeMediaSrc(photo))}" alt="Property photo ${idx + 1}" class="w-full aspect-[4/3] object-cover" />
          <div class="p-1.5 flex items-center justify-between gap-1 text-[10px] text-secondary-theme bg-[var(--bg-surface)]">
            <span class="font-medium tabular-nums truncate">${idx === 0 ? 'Cover' : `#${idx + 1}`} · ${sizeLabel}</span>
            <div class="flex items-center gap-1.5 shrink-0">
              <button type="button" data-photo-resize="${idx}" class="accent-text font-semibold cursor-pointer hover:underline" title="Resize & frame">Resize</button>
              ${idx > 0 ? `<button type="button" data-photo-cover="${idx}" class="accent-text font-semibold cursor-pointer" title="Make cover">★</button>` : ''}
              <button type="button" data-photo-remove="${idx}" class="font-semibold cursor-pointer" style="color: var(--status-danger);" title="Remove">✕</button>
            </div>
          </div>
        </div>
      `;
    })
    .join('');

  container.querySelectorAll('[data-photo-remove]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-photo-remove'));
      state.formPhotos.splice(idx, 1);
      renderFormPhotoPreviews();
    });
  });

  container.querySelectorAll('[data-photo-cover]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-photo-cover'));
      const [chosen] = state.formPhotos.splice(idx, 1);
      if (chosen) state.formPhotos.unshift(chosen);
      renderFormPhotoPreviews();
    });
  });

  container.querySelectorAll('[data-photo-resize]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-photo-resize'));
      openPhotoResizeForEdit(idx);
    });
  });
}

// ---------- Photo Resize & Framing Studio ----------

function updateResizeModalControlStyles() {
  const s = state.photoResizeSession;
  if (!s) return;

  document.querySelectorAll('.resize-aspect-btn').forEach((btn) => {
    const active = btn.getAttribute('data-resize-aspect') === s.aspectRatio;
    btn.classList.toggle('btn-accent', active);
    btn.classList.toggle('btn-outline', !active);
  });

  document.querySelectorAll('.resize-fit-btn').forEach((btn) => {
    const active = btn.getAttribute('data-resize-fit') === s.fitMode;
    btn.classList.toggle('btn-accent', active);
    btn.classList.toggle('btn-outline', !active);
  });

  const dimSelect = document.getElementById('resize-dimension-select');
  if (dimSelect) dimSelect.value = String(s.maxLongSide);

  const zoomSlider = document.getElementById('resize-zoom-slider');
  const zoomVal = document.getElementById('resize-zoom-value');
  if (zoomSlider) zoomSlider.value = String(s.zoom);
  if (zoomVal) zoomVal.textContent = `${Number(s.zoom).toFixed(2).replace(/\.00$/, '.0')}x`;

  const xSlider = document.getElementById('resize-x-slider');
  const xVal = document.getElementById('resize-x-value');
  if (xSlider) xSlider.value = String(s.offsetX);
  if (xVal) xVal.textContent = `${s.offsetX}%`;

  const ySlider = document.getElementById('resize-y-slider');
  const yVal = document.getElementById('resize-y-value');
  if (ySlider) ySlider.value = String(s.offsetY);
  if (yVal) yVal.textContent = `${s.offsetY}%`;
}

function renderPhotoResizePreview() {
  const s = state.photoResizeSession;
  const canvas = document.getElementById('photo-resize-canvas');
  const dimLabel = document.getElementById('photo-resize-dim-label');
  const sizeLabel = document.getElementById('photo-resize-size-label');
  if (!s || !s.img || !canvas) return;

  const { width, height } = drawResizedImageToCanvas(canvas, s.img, {
    aspectRatio: s.aspectRatio,
    fitMode: s.fitMode,
    zoom: s.zoom,
    offsetX: s.offsetX,
    offsetY: s.offsetY,
    maxLongSide: s.maxLongSide
  });

  if (dimLabel) dimLabel.textContent = `${width} × ${height} px`;
  if (sizeLabel) {
    try {
      const previewUrl = canvas.toDataURL('image/jpeg', 0.76);
      sizeLabel.textContent = `Estimated: ~${estimateBase64KB(previewUrl)} KB`;
    } catch {
      sizeLabel.textContent = 'Ready';
    }
  }
  updateResizeModalControlStyles();
}

async function loadCurrentResizeImage() {
  const s = state.photoResizeSession;
  const modal = document.getElementById('photo-resize-modal');
  const queueLabel = document.getElementById('photo-resize-queue-label');
  const autoRemainingBtn = document.getElementById('photo-resize-auto-remaining-btn');
  if (!s || !modal) return;

  try {
    const source = s.mode === 'edit' ? state.formPhotos[s.editIndex] : s.queue[s.currentIndex];
    s.img = await loadImageElement(source);

    if (s.mode === 'edit') {
      if (queueLabel) {
        queueLabel.textContent = `Editing photo #${s.editIndex + 1} — adjust aspect ratio, zoom, or fit.`;
      }
      autoRemainingBtn?.classList.add('hidden');
    } else {
      const remaining = s.queue.length - s.currentIndex;
      if (queueLabel) {
        queueLabel.textContent = `Photo ${s.currentIndex + 1} of ${s.queue.length} — frame it cleanly for listing cards.`;
      }
      autoRemainingBtn?.classList.toggle('hidden', remaining <= 1);
    }

    modal.classList.remove('hidden');
    openOverlayModalHistory('photo-resize-modal');
    renderPhotoResizePreview();
  } catch (err) {
    showToast(err instanceof Error ? err.message : 'Could not decode image.', 'error');
    if (s.mode === 'queue' && s.currentIndex + 1 < s.queue.length) {
      s.currentIndex += 1;
      await loadCurrentResizeImage();
    } else {
      closePhotoResizeModal();
    }
  }
}

function closePhotoResizeModal(silent = false) {
  const modal = document.getElementById('photo-resize-modal');
  if (!modal || modal.classList.contains('hidden')) {
    state.photoResizeSession = null;
    return;
  }
  dismissOverlayModal('photo-resize-modal', silent);
}

async function openPhotoResizeForEdit(idx) {
  const src = state.formPhotos[idx];
  if (!src) return;
  state.photoResizeSession = {
    mode: 'edit',
    editIndex: idx,
    queue: [],
    currentIndex: 0,
    img: null,
    aspectRatio: '4:3',
    fitMode: 'cover',
    maxLongSide: 820,
    zoom: 1,
    offsetX: 0,
    offsetY: 0
  };
  await loadCurrentResizeImage();
}

async function handlePropertyPhotoFiles(fileList) {
  const files = Array.from(fileList || []);
  if (files.length === 0) return;

  const remainingSlots = MAX_PROPERTY_PHOTOS - state.formPhotos.length;
  if (remainingSlots <= 0) {
    showToast(`Maximum ${MAX_PROPERTY_PHOTOS} photos allowed per property.`, 'error');
    return;
  }

  const filesToProcess = files.slice(0, remainingSlots);
  if (files.length > remainingSlots) {
    showToast(`Only ${remainingSlots} more ${remainingSlots === 1 ? 'photo' : 'photos'} allowed (max ${MAX_PROPERTY_PHOTOS}).`);
  }

  state.photoResizeSession = {
    mode: 'queue',
    editIndex: -1,
    queue: filesToProcess,
    currentIndex: 0,
    img: null,
    aspectRatio: '4:3',
    fitMode: 'cover',
    maxLongSide: state.dataSaver ? 600 : 760,
    zoom: 1,
    offsetX: 0,
    offsetY: 0
  };
  await loadCurrentResizeImage();
}

async function applyCurrentResizedPhoto(autoApplyRemaining = false) {
  const s = state.photoResizeSession;
  if (!s || !s.img) return;

  const targetMaxChars = state.dataSaver ? 55000 : 90000;
  const targetQuality = state.dataSaver ? 0.58 : 0.68;

  const options = {
    aspectRatio: s.aspectRatio,
    fitMode: s.fitMode,
    maxLongSide: s.maxLongSide,
    zoom: s.zoom,
    offsetX: s.offsetX,
    offsetY: s.offsetY,
    maxChars: targetMaxChars,
    quality: targetQuality
  };

  try {
    const dataUrl = exportResizedImageToBase64(s.img, options);
    if (s.mode === 'edit') {
      state.formPhotos[s.editIndex] = dataUrl;
      renderFormPhotoPreviews();
      closePhotoResizeModal();
      showToast('Photo resized and updated.');
      return;
    }

    if (state.formPhotos.length < MAX_PROPERTY_PHOTOS) {
      state.formPhotos.push(dataUrl);
    }

    if (autoApplyRemaining) {
      for (let i = s.currentIndex + 1; i < s.queue.length; i++) {
        if (state.formPhotos.length >= MAX_PROPERTY_PHOTOS) break;
        const nextImg = await loadImageElement(s.queue[i]);
        const nextUrl = exportResizedImageToBase64(nextImg, {
          aspectRatio: s.aspectRatio,
          fitMode: s.fitMode,
          maxLongSide: s.maxLongSide,
          zoom: 1,
          offsetX: 0,
          offsetY: 0,
          maxChars: targetMaxChars,
          quality: targetQuality
        });
        state.formPhotos.push(nextUrl);
      }
      renderFormPhotoPreviews();
      closePhotoResizeModal();
      showToast('All selected photos resized and added.');
      return;
    }

    renderFormPhotoPreviews();
    if (s.currentIndex + 1 < s.queue.length && state.formPhotos.length < MAX_PROPERTY_PHOTOS) {
      s.currentIndex += 1;
      s.zoom = 1;
      s.offsetX = 0;
      s.offsetY = 0;
      await loadCurrentResizeImage();
    } else {
      closePhotoResizeModal();
      showToast('Photo added to listing.');
    }
  } catch (err) {
    showToast(err instanceof Error ? err.message : 'Could not resize photo.', 'error');
  }
}

function validateEditorStep(step) {
  if (step === 1) {
    const title = (document.getElementById('prop-title')?.value || '').trim();
    const price = Number(document.getElementById('prop-price')?.value);
    const city = (document.getElementById('prop-city')?.value || '').trim();
    const locality = (document.getElementById('prop-locality')?.value || '').trim();
    if (title.length < 3) {
      showToast('Please enter a property title (at least 3 characters).', 'error');
      document.getElementById('prop-title')?.focus();
      return false;
    }
    if (!price || price < 500) {
      showToast('Please enter a valid price (minimum ₹500).', 'error');
      document.getElementById('prop-price')?.focus();
      return false;
    }
    if (city.length < 2) {
      showToast('Please enter a valid city.', 'error');
      document.getElementById('prop-city')?.focus();
      return false;
    }
    if (locality.length < 2) {
      showToast('Please enter a valid locality or neighborhood.', 'error');
      document.getElementById('prop-locality')?.focus();
      return false;
    }
  } else if (step === 2) {
    const beds = Number(document.getElementById('prop-beds')?.value);
    const baths = Number(document.getElementById('prop-baths')?.value);
    const area = Number(document.getElementById('prop-area')?.value);
    const desc = (document.getElementById('prop-description')?.value || '').trim();
    if (Number.isNaN(beds) || beds < 0 || beds > 20) {
      showToast('Please enter valid bedrooms (0 to 20).', 'error');
      document.getElementById('prop-beds')?.focus();
      return false;
    }
    if (!baths || baths < 1 || baths > 20) {
      showToast('Please enter valid bathrooms (1 to 20).', 'error');
      document.getElementById('prop-baths')?.focus();
      return false;
    }
    if (!area || area < 50) {
      showToast('Please enter carpet area (at least 50 sq.ft).', 'error');
      document.getElementById('prop-area')?.focus();
      return false;
    }
    if (desc.length < 10) {
      showToast('Please write a description of at least 10 characters.', 'error');
      document.getElementById('prop-description')?.focus();
      return false;
    }
    const rawPhone = (document.getElementById('prop-contact-phone')?.value || '').trim();
    const rawWhatsapp = (document.getElementById('prop-contact-whatsapp')?.value || '').trim();
    const rawEmail = (document.getElementById('prop-contact-email')?.value || '').trim();
    if (rawPhone && !sanitizeContactPhone(rawPhone)) {
      showToast('Please enter a valid contact phone number (7–15 digits).', 'error');
      document.getElementById('prop-contact-phone')?.focus();
      return false;
    }
    if (rawWhatsapp && !sanitizeContactPhone(rawWhatsapp)) {
      showToast('Please enter a valid WhatsApp number (7–15 digits).', 'error');
      document.getElementById('prop-contact-whatsapp')?.focus();
      return false;
    }
    if (rawEmail && !isValidContactEmail(rawEmail)) {
      showToast('Please enter a valid contact email address.', 'error');
      document.getElementById('prop-contact-email')?.focus();
      return false;
    }
    if (!rawPhone && !rawWhatsapp && !rawEmail) {
      showToast('Please add at least one contact method (Phone, WhatsApp, or Email).', 'error');
      document.getElementById('prop-contact-phone')?.focus();
      return false;
    }
  } else if (step === 3) {
    if (state.formPhotos.length < 1) {
      showToast('Please upload at least 1 property photo before continuing.', 'error');
      return false;
    }
    if (state.formPhotos.length > MAX_PROPERTY_PHOTOS) {
      showToast(`Maximum ${MAX_PROPERTY_PHOTOS} photos allowed.`, 'error');
      return false;
    }
  }
  return true;
}

function renderEditorReviewSummary() {
  const container = document.getElementById('editor-review-summary');
  const statusTag = document.getElementById('editor-auto-status-tag');
  if (!container) return;

  const editId = (document.getElementById('prop-edit-id')?.value || '').trim();
  const existing = editId ? state.myListings.find((l) => l.id === editId) : null;
  const resolvedStatus = existing?.status || 'Available';
  if (statusTag) {
    statusTag.textContent =
      resolvedStatus === 'Sold'
        ? 'Listing: Sold'
        : resolvedStatus === 'Booked'
          ? 'Listing: Owner Closed'
          : 'Listing: Active';
    statusTag.style.color =
      resolvedStatus === 'Sold'
        ? 'var(--status-danger)'
        : resolvedStatus === 'Booked'
          ? 'var(--text-muted)'
          : 'var(--status-verified)';
  }

  const title = (document.getElementById('prop-title')?.value || '').trim() || 'Untitled Property';
  const listingType = document.getElementById('prop-type')?.value || 'Rent';
  const category = document.getElementById('prop-category')?.value || 'Apartment';
  const price = Number(document.getElementById('prop-price')?.value) || 0;
  const city = (document.getElementById('prop-city')?.value || '').trim() || '—';
  const locality = (document.getElementById('prop-locality')?.value || '').trim() || '—';
  const beds = Number(document.getElementById('prop-beds')?.value) || 0;
  const baths = Number(document.getElementById('prop-baths')?.value) || 1;
  const area = Number(document.getElementById('prop-area')?.value) || 0;
  const description = (document.getElementById('prop-description')?.value || '').trim();
  const contactPhone = sanitizeContactPhone(document.getElementById('prop-contact-phone')?.value || '');
  const contactWhatsapp = sanitizeContactPhone(document.getElementById('prop-contact-whatsapp')?.value || '') || contactPhone;
  const contactEmail = (document.getElementById('prop-contact-email')?.value || '').trim();
  const amenities = Array.from(document.querySelectorAll('.amenity-checkbox:checked'))
    .map((cb) => cb.value)
    .slice(0, 8);

  const coverSrc = state.formPhotos[0] ? safeMediaSrc(state.formPhotos[0]) : '';
  const extraPhotos = state.formPhotos.slice(1);
  const extraStrip = extraPhotos
    .map(
      (src, idx) =>
        `<div class="aspect-[4/3] rounded-lg overflow-hidden surface-subtle border border-hairline">
          <img src="${escapeHtml(safeMediaSrc(src))}" alt="Photo ${idx + 2}" loading="lazy" decoding="async" class="w-full h-full object-cover" />
        </div>`
    )
    .join('');

  container.innerHTML = `
    <div class="rounded-2xl overflow-hidden border border-hairline bg-[var(--bg-elevated)]">
      ${
        coverSrc
          ? `
            <div class="relative aspect-[16/9] max-h-[280px] w-full overflow-hidden surface-subtle">
              <img src="${escapeHtml(coverSrc)}" alt="${escapeHtml(title)}" decoding="async" class="w-full h-full object-cover" />
              <div class="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/65 to-transparent"></div>
              <div class="pointer-events-none absolute bottom-2.5 left-4 right-4 flex items-center justify-between text-xs font-semibold text-white">
                <span>${escapeHtml(listingType)} &middot; ${escapeHtml(category)}</span>
                <span class="tabular-nums">${state.formPhotos.length} / ${MAX_PROPERTY_PHOTOS} photos</span>
              </div>
            </div>
          `
          : ''
      }
      <div class="p-5 sm:p-6 space-y-4">
        <div class="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
          <div class="min-w-0">
            <h4 class="font-display text-xl sm:text-2xl font-semibold text-primary-theme leading-snug">${escapeHtml(title)}</h4>
            <p class="text-xs sm:text-sm text-secondary-theme mt-0.5">${escapeHtml(locality)}, ${escapeHtml(city)}</p>
          </div>
          <p class="font-display text-xl font-bold accent-text tabular-nums shrink-0">${escapeHtml(formatINR(price, listingType))}</p>
        </div>

        <div class="pt-3 border-t border-hairline flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm text-primary-theme font-medium tabular-nums">
          <span>${beds} BHK</span>
          <span aria-hidden="true" class="text-muted-theme">&middot;</span>
          <span>${baths} ${baths === 1 ? 'Bath' : 'Baths'}</span>
          <span aria-hidden="true" class="text-muted-theme">&middot;</span>
          <span>${area.toLocaleString('en-IN')} sq.ft</span>
        </div>

        <p class="text-sm text-secondary-theme leading-relaxed whitespace-pre-line">${escapeHtml(description)}</p>

        ${
          contactPhone || contactWhatsapp || contactEmail
            ? `
              <div class="pt-3 border-t border-hairline space-y-1">
                <p class="text-xs font-semibold text-muted-theme">Direct Contact</p>
                <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-primary-theme">
                  ${contactPhone ? `<span class="tabular-nums">Call: ${escapeHtml(contactPhone)}</span>` : ''}
                  ${contactWhatsapp ? `<span class="tabular-nums">WhatsApp: ${escapeHtml(contactWhatsapp)}</span>` : ''}
                  ${contactEmail ? `<span class="truncate">Email: ${escapeHtml(contactEmail)}</span>` : ''}
                </div>
              </div>
            `
            : ''
        }

        ${
          amenities.length > 0
            ? `
              <div class="pt-3 border-t border-hairline">
                <p class="text-xs font-semibold text-muted-theme mb-1">Amenities</p>
                <p class="text-xs text-secondary-theme leading-relaxed">${escapeHtml(amenities.join(' · '))}</p>
              </div>
            `
            : ''
        }

        ${
          extraPhotos.length > 0
            ? `
              <div class="pt-3 border-t border-hairline space-y-2">
                <p class="text-xs font-semibold text-muted-theme">Additional Photos (${extraPhotos.length})</p>
                <div class="grid grid-cols-4 gap-2">${extraStrip}</div>
              </div>
            `
            : ''
        }
      </div>
    </div>
  `;
}

function renderEditorStepUI() {
  const step = Math.min(4, Math.max(1, Number(state.editorStep) || 1));
  state.editorStep = step;

  document.querySelectorAll('[data-editor-page]').forEach((pageEl) => {
    const pNum = Number(pageEl.getAttribute('data-editor-page'));
    pageEl.classList.toggle('hidden', pNum !== step);
  });

  document.querySelectorAll('[data-editor-step-tab]').forEach((tabEl) => {
    const tNum = Number(tabEl.getAttribute('data-editor-step-tab'));
    const isActive = tNum === step;
    const isDone = tNum < step;
    tabEl.classList.toggle('is-active', isActive);
    tabEl.classList.toggle('is-done', isDone && !isActive);
    tabEl.setAttribute('aria-selected', isActive ? 'true' : 'false');
  });

  if (step === 4) {
    renderEditorReviewSummary();
    renderEditorUpiPaymentPanel();
  }
}

function updateUpiUtrValidationUI() {
  const input = document.getElementById('upi-utr-input');
  const hint = document.getElementById('upi-utr-hint');
  const submitBtn = document.getElementById('submit-property-btn');
  const editId = (document.getElementById('prop-edit-id')?.value || '').trim();
  if (editId) return;

  const merchant = getMerchantUpiConfig();
  const utrVal = normalizeUtrInput(input?.value || state.listingPayment.utr || '');
  state.listingPayment.utr = utrVal;
  if (input && input.value !== utrVal) {
    input.value = utrVal;
  }

  const validUtr = isValidUtr(utrVal);
  if (hint) {
    if (!merchant.configured) {
      hint.innerHTML = 'Configure <code class="font-mono text-primary-theme">VITE_UPI_ID</code> first to enable ₹9 UPI payments.';
      hint.style.color = 'var(--text-muted)';
    } else if (utrVal.length === 0) {
      hint.innerHTML = 'After paying ₹9 in your UPI app, copy the 12-digit UTR / Ref No. from the payment receipt. Status starts as <strong>Pending Verification</strong>.';
      hint.style.color = 'var(--text-muted)';
    } else if (!validUtr) {
      hint.textContent = `Enter all 12 digits (${utrVal.length}/12 entered).`;
      hint.style.color = 'var(--status-pending)';
    } else {
      hint.textContent = '12-digit UTR format valid. Ready to submit for verification and publish.';
      hint.style.color = 'var(--status-verified)';
    }
  }

  if (submitBtn) {
    submitBtn.disabled = !merchant.configured;
  }
}

async function renderEditorUpiPaymentPanel() {
  const card = document.getElementById('editor-upi-payment-card');
  const editId = (document.getElementById('prop-edit-id')?.value || '').trim();
  const submitBtn = document.getElementById('submit-property-btn');
  if (!card) return;

  // Editing an existing listing is free
  if (editId) {
    card.classList.add('hidden');
    if (submitBtn) {
      submitBtn.textContent = 'Save Property Changes';
      submitBtn.disabled = false;
    }
    return;
  }

  card.classList.remove('hidden');
  if (submitBtn) {
    submitBtn.textContent = `Pay ₹${LISTING_FEE_AMOUNT} & Publish`;
  }

  if (!isValidTransactionRef(state.listingPayment.txnRef)) {
    state.listingPayment.txnRef = generateListingTxnRef();
  }
  const activeRef = state.listingPayment.txnRef;
  const refEl = document.getElementById('upi-txn-ref');
  if (refEl) refEl.textContent = activeRef;

  const merchant = getMerchantUpiConfig();
  const notConfiguredBanner = document.getElementById('upi-not-configured-banner');
  const paymentBody = document.getElementById('upi-payment-body');
  const payeeEl = document.getElementById('upi-payee-name');
  const upiIdEl = document.getElementById('upi-merchant-id');
  const qrImg = document.getElementById('upi-qr-img');
  const qrPlaceholder = document.getElementById('upi-qr-placeholder');
  const payAny = document.getElementById('upi-pay-any-link');
  const payGpay = document.getElementById('upi-pay-gpay-link');
  const payPhonePe = document.getElementById('upi-pay-phonepe-link');
  const payPaytm = document.getElementById('upi-pay-paytm-link');

  if (!merchant.configured) {
    notConfiguredBanner?.classList.remove('hidden');
    paymentBody?.classList.add('hidden');
    updateUpiUtrValidationUI();
    return;
  }

  notConfiguredBanner?.classList.add('hidden');
  paymentBody?.classList.remove('hidden');
  if (payeeEl) payeeEl.textContent = merchant.payeeName;
  if (upiIdEl) upiIdEl.textContent = merchant.upiId;

  const titleVal = (document.getElementById('prop-title')?.value || '').trim().slice(0, 26);
  const note = titleVal ? `Gharana Listing: ${titleVal}` : 'Gharana Property Listing Fee';
  const baseUrl = buildUpiIntentUrl({ upiId: merchant.upiId, payeeName: merchant.payeeName, txnRef: activeRef, note, app: 'any' });
  const gpayUrl = buildUpiIntentUrl({ upiId: merchant.upiId, payeeName: merchant.payeeName, txnRef: activeRef, note, app: 'gpay' });
  const phonePeUrl = buildUpiIntentUrl({ upiId: merchant.upiId, payeeName: merchant.payeeName, txnRef: activeRef, note, app: 'phonepe' });
  const paytmUrl = buildUpiIntentUrl({ upiId: merchant.upiId, payeeName: merchant.payeeName, txnRef: activeRef, note, app: 'paytm' });

  if (payAny && baseUrl) payAny.setAttribute('href', baseUrl);
  if (payGpay && gpayUrl) payGpay.setAttribute('href', gpayUrl);
  if (payPhonePe && phonePeUrl) payPhonePe.setAttribute('href', phonePeUrl);
  if (payPaytm && paytmUrl) payPaytm.setAttribute('href', paytmUrl);
  const webViewNote = document.getElementById('upi-webview-note');
  if (webViewNote) {
    webViewNote.classList.toggle('hidden', !isEmbeddedWebView());
  }

  if (qrImg && qrPlaceholder && baseUrl) {
    if (state.listingPayment.qrForRef === activeRef && state.listingPayment.qrDataUrl) {
      qrImg.src = state.listingPayment.qrDataUrl;
      qrImg.classList.remove('hidden');
      qrPlaceholder.classList.add('hidden');
    } else {
      qrImg.classList.add('hidden');
      qrPlaceholder.textContent = 'Preparing QR...';
      qrPlaceholder.classList.remove('hidden');
      try {
        const dataUrl = await generateUpiQrDataUrl(baseUrl);
        if (state.listingPayment.txnRef !== activeRef || !dataUrl) return;
        state.listingPayment.qrForRef = activeRef;
        state.listingPayment.qrDataUrl = dataUrl;
        qrImg.src = dataUrl;
        qrImg.classList.remove('hidden');
        qrPlaceholder.classList.add('hidden');
      } catch (_) {
        qrPlaceholder.textContent = 'Use UPI button or copy UPI ID';
      }
    }
  }

  updateUpiUtrValidationUI();
}

function setEditorStep(nextStep, pushHistory = true) {
  const targetStep = Math.min(4, Math.max(1, Number(nextStep) || 1));
  if (targetStep > state.editorStep) {
    for (let s = state.editorStep; s < targetStep; s += 1) {
      if (!validateEditorStep(s)) return false;
    }
  }
  state.editorStep = targetStep;
  renderEditorStepUI();
  if (pushHistory && !isRestoringHistory && state.activeView === 'property-editor') {
    pushAppHistory({ view: 'property-editor', editorStep: targetStep, modal: '' });
  }
  safeScrollToTop();
  return true;
}

function openPropertyEditorPage(existingListing = null, returnView = 'my-listings') {
  state.editorReturnView = returnView;
  state.editorStep = 1;

  const titleEl = document.getElementById('property-editor-heading');
  const submitBtn = document.getElementById('submit-property-btn');
  const backBtn = document.getElementById('editor-back-btn');
  const editIdEl = document.getElementById('prop-edit-id');
  const form = document.getElementById('property-form');
  if (!form) return;

  form.reset();
  state.formPhotos = [];
  state.listingPayment = {
    txnRef: existingListing ? '' : generateListingTxnRef(),
    utr: '',
    qrDataUrl: '',
    qrForRef: ''
  };
  const utrInputEl = document.getElementById('upi-utr-input');
  if (utrInputEl) utrInputEl.value = '';

  if (backBtn) {
    const labelMap = {
      explore: '← Back to Explore',
      search: '← Back to Search',
      saved: '← Back to Saved',
      profile: '← Back to Profile',
      settings: '← Back to Settings',
      'property-detail': '← Back to Property',
      'my-listings': '← Back to My Listings'
    };
    backBtn.textContent = labelMap[returnView] || '← Back';
  }

  const typeSelect = document.getElementById('prop-type');
  if (typeSelect) typeSelect.disabled = false;

  const contactPhoneEl = document.getElementById('prop-contact-phone');
  const contactWhatsappEl = document.getElementById('prop-contact-whatsapp');
  const contactEmailEl = document.getElementById('prop-contact-email');

  if (existingListing) {
    titleEl.textContent = 'Edit Property Listing';
    submitBtn.textContent = 'Save Property Changes';
    editIdEl.value = existingListing.id;
    document.getElementById('prop-title').value = existingListing.title || '';
    if (typeSelect) {
      typeSelect.value = existingListing.listingType || 'Rent';
      typeSelect.disabled = existingListing.status === 'Booked' || existingListing.status === 'Sold';
    }
    document.getElementById('prop-category').value = existingListing.category || 'Apartment';
    document.getElementById('prop-price').value = String(existingListing.price || '');
    document.getElementById('prop-city').value = existingListing.city || '';
    document.getElementById('prop-locality').value = existingListing.locality || '';
    document.getElementById('prop-beds').value = String(existingListing.bedrooms ?? 2);
    document.getElementById('prop-baths').value = String(existingListing.bathrooms ?? 2);
    document.getElementById('prop-area').value = String(existingListing.areaSqFt ?? 1200);
    document.getElementById('prop-description').value = existingListing.description || '';
    if (contactPhoneEl) contactPhoneEl.value = existingListing.contactPhone || '';
    if (contactWhatsappEl) contactWhatsappEl.value = existingListing.contactWhatsapp || '';
    if (contactEmailEl) contactEmailEl.value = existingListing.contactEmail || '';

    const selectedAmenities = new Set(existingListing.amenities || []);
    document.querySelectorAll('.amenity-checkbox').forEach((cb) => {
      cb.checked = selectedAmenities.has(cb.value);
    });
    state.formPhotos = [...(existingListing.photos || [])].slice(0, MAX_PROPERTY_PHOTOS);
  } else {
    titleEl.textContent = 'Post a Property';
    submitBtn.textContent = `Pay ₹${LISTING_FEE_AMOUNT} & Publish`;
    editIdEl.value = '';
    if (contactPhoneEl) contactPhoneEl.value = state.profile?.phone || '';
    if (contactWhatsappEl) contactWhatsappEl.value = '';
    if (contactEmailEl) contactEmailEl.value = state.profile?.email || state.user?.email || '';
    document.querySelectorAll('.amenity-checkbox').forEach((cb) => {
      cb.checked = false;
    });
  }

  syncAmenityOptionSelections();
  renderFormPhotoPreviews();
  renderEditorStepUI();
  switchView('property-editor');
}

async function handlePropertyFormSubmit(e) {
  e.preventDefault();
  if (!requireSignedInUser('publish a property listing')) {
    return;
  }

  if (!validateEditorStep(1)) {
    setEditorStep(1);
    return;
  }
  if (!validateEditorStep(2)) {
    setEditorStep(2);
    return;
  }
  if (!validateEditorStep(3)) {
    setEditorStep(3);
    return;
  }

  const editId = document.getElementById('prop-edit-id').value.trim();
  const existingForType = editId
    ? state.myListings.find((l) => l.id === editId) || state.listings.find((l) => l.id === editId)
    : null;
  const title = document.getElementById('prop-title').value.trim();
  const listingType =
    existingForType && (existingForType.status === 'Booked' || existingForType.status === 'Sold')
      ? existingForType.listingType
      : document.getElementById('prop-type').value;
  const category = document.getElementById('prop-category').value;
  const price = Number(document.getElementById('prop-price').value);
  const city = document.getElementById('prop-city').value.trim();
  const locality = document.getElementById('prop-locality').value.trim();
  const bedrooms = Number(document.getElementById('prop-beds').value);
  const bathrooms = Number(document.getElementById('prop-baths').value);
  const areaSqFt = Number(document.getElementById('prop-area').value);
  const description = document.getElementById('prop-description').value.trim();
  const contactPhone = sanitizeContactPhone(document.getElementById('prop-contact-phone')?.value || '');
  const contactWhatsapp = sanitizeContactPhone(document.getElementById('prop-contact-whatsapp')?.value || '') || contactPhone;
  const rawContactEmail = (document.getElementById('prop-contact-email')?.value || '').trim();
  const contactEmail = isValidContactEmail(rawContactEmail) ? rawContactEmail : '';

  const amenities = Array.from(document.querySelectorAll('.amenity-checkbox:checked'))
    .map((cb) => cb.value)
    .slice(0, 8);

  const ownerName = (state.profile?.displayName || state.user.displayName || 'Gharana Owner').slice(0, 80);
  const submitBtn = document.getElementById('submit-property-btn');

  // Require ₹9 UPI payment UTR for new listings
  const merchantUpi = getMerchantUpiConfig();
  const utrValue = normalizeUtrInput(document.getElementById('upi-utr-input')?.value || state.listingPayment.utr || '');
  const txnRef = isValidTransactionRef(state.listingPayment.txnRef)
    ? state.listingPayment.txnRef
    : generateListingTxnRef();
  if (!editId) {
    if (state.editorStep !== 4) {
      setEditorStep(4);
      return;
    }
    if (!merchantUpi.configured) {
      showToast('Set VITE_UPI_ID in environment settings to accept ₹9 UPI listing payments.', 'error');
      return;
    }
    if (!isValidUtr(utrValue)) {
      showToast('Pay ₹9 via UPI and enter the 12-digit UTR / Ref No. to publish.', 'error');
      document.getElementById('upi-utr-input')?.focus();
      return;
    }
  }

  if (submitBtn) submitBtn.disabled = true;

  try {
    if (editId) {
      const existingItem = state.myListings.find((l) => l.id === editId) || state.listings.find((l) => l.id === editId);
      const preservedStatus = existingItem?.status || 'Available';
      const propRef = doc(db, 'properties', editId);
      await updateDoc(propRef, {
        ownerName,
        title,
        listingType,
        category,
        price,
        city,
        locality,
        bedrooms,
        bathrooms,
        areaSqFt,
        description,
        contactPhone,
        contactWhatsapp,
        contactEmail,
        amenities,
        photos: state.formPhotos,
        status: preservedStatus,
        updatedAt: serverTimestamp()
      });
      showToast('Property listing updated in real time.');
    } else {
      const batch = writeBatch(db);
      const newRef = doc(collection(db, 'properties'));
      const paymentRef = doc(db, 'users', state.user.uid, 'listingPayments', newRef.id);
      batch.set(newRef, {
        ownerId: state.user.uid,
        ownerName,
        ownerVerified: false,
        title,
        listingType,
        category,
        price,
        city,
        locality,
        bedrooms,
        bathrooms,
        areaSqFt,
        description,
        contactPhone,
        contactWhatsapp,
        contactEmail,
        amenities,
        photos: state.formPhotos,
        status: 'Available',
        saleVerified: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      batch.set(paymentRef, {
        userId: state.user.uid,
        propertyId: newRef.id,
        propertyTitle: title.slice(0, 120),
        amount: LISTING_FEE_AMOUNT,
        currency: LISTING_FEE_CURRENCY,
        method: 'upi_intent',
        merchantUpiId: merchantUpi.upiId,
        transactionRef: txnRef,
        utr: utrValue,
        status: 'pending_verification',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      await batch.commit();
      state.listingPayment = { txnRef: '', utr: '', qrDataUrl: '', qrForRef: '' };
      showToast(`Property published! ₹${LISTING_FEE_AMOUNT} UPI payment submitted (pending verification).`);
    }

    switchView(state.editorReturnView || 'my-listings');
  } catch (err) {
    if (err?.code === 'permission-denied') {
      showToast('Firestore rules rejected this listing. Deploy the updated firestore.rules to gharana-s.', 'error');
    } else {
      showToast('Could not save property. Please check all fields.', 'error');
    }
    handleFirestoreError(err, editId ? OperationType.UPDATE : OperationType.CREATE, editId ? `properties/${editId}` : 'properties');
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
}

// ---------- Firestore Actions ----------

async function toggleSaveProperty(propertyId) {
  if (!requireSignedInUser('save properties')) {
    return;
  }

  const saveRef = doc(db, 'users', state.user.uid, 'saved', propertyId);
  if (state.savedMap.has(propertyId)) {
    try {
      await deleteDoc(saveRef);
      showToast('Removed from Saved Properties.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${state.user.uid}/saved/${propertyId}`);
    }
    return;
  }

  const item =
    state.listings.find((l) => l.id === propertyId) ||
    state.myListings.find((l) => l.id === propertyId) ||
    state.viewedOwner?.listings?.find((l) => l.id === propertyId) ||
    (state.currentDetailProperty?.id === propertyId ? state.currentDetailProperty : null);
  if (!item) return;

  try {
    await setDoc(saveRef, {
      userId: state.user.uid,
      propertyId,
      title: item.title.slice(0, 120),
      listingType: item.listingType,
      price: Number(item.price),
      city: item.city.slice(0, 60),
      coverPhoto: (item.photos && item.photos[0]) || '',
      savedAt: serverTimestamp()
    });
    recordPropertyActivity(state.user?.uid || 'guest', 'save', item);
    showToast('Saved to your shortlist.');
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${state.user.uid}/saved/${propertyId}`);
  }
}

function removePropertyFromLocalState(propertyId) {
  if (!propertyId) return;
  state.deletedPropertyIds.add(propertyId);
  state.listings = state.listings.filter((l) => l.id !== propertyId);
  state.myListings = state.myListings.filter((l) => l.id !== propertyId);
  state.exploreExtraCycles = state.exploreExtraCycles.filter((l) => l.id !== propertyId);
  state.notifications = state.notifications.filter((n) => n.relatedId !== propertyId);
  if (state.viewedOwner?.listings) {
    state.viewedOwner.listings = state.viewedOwner.listings.filter((l) => l.id !== propertyId);
  }
  state.savedMap.delete(propertyId);
  state.knownListingIds.delete(propertyId);
  state.randomRanks.delete(propertyId);

  if (state.pendingDeleteId === propertyId) state.pendingDeleteId = null;
  if (state.pendingSoldId === propertyId) state.pendingSoldId = null;
  state.updatingStatusIds.delete(propertyId);

  removePropertyFromAIActivity(propertyId, state.user?.uid);

  if (state.currentDetailProperty?.id === propertyId) {
    const wasDetailView = state.activeView === 'property-detail';
    state.currentDetailProperty = null;
    closePropertyCommentsModal(true);
    detachPropertyCommentsListener();
    if (wasDetailView) {
      switchView(state.detailReturnView || 'explore', { replaceHistory: true });
      showToast('This property has been removed.');
    }
  }
}

function pruneStaleSavedProperties() {
  if (!state.user || !state.initialListingsLoaded || !state.savedLoaded) return;
  if (state.savedMap.size === 0) return;

  const liveIds = new Set(state.listings.map((l) => l.id));
  state.savedMap.forEach((_val, propId) => {
    if (liveIds.has(propId) || state.checkedMissingPropertyIds.has(propId)) return;
    state.checkedMissingPropertyIds.add(propId);

    getDoc(doc(db, 'properties', propId))
      .then((snap) => {
        if (!snap.exists()) {
          if (state.user) {
            deleteDoc(doc(db, 'users', state.user.uid, 'saved', propId)).catch(() => {});
          }
          removePropertyFromLocalState(propId);
          renderAllViews();
        }
      })
      .catch(() => {});
  });
}

async function purgePropertyEverywhere(propertyId) {
  if (!propertyId || !state.user) return;

  // 1. Delete subcollection comments BEFORE deleting parent property (rule checks parent ownerId)
  try {
    const commentsSnap = await getDocs(collection(db, 'properties', propertyId, 'comments'));
    for (const cDoc of commentsSnap.docs) {
      await deleteDoc(cDoc.ref).catch(() => {});
    }
  } catch (_) {}

  // 2. Delete current user's related notifications
  try {
    const notifQ = query(
      collection(db, 'notifications'),
      where('userId', '==', state.user.uid),
      where('relatedId', '==', propertyId),
      limit(100)
    );
    const notifSnap = await getDocs(notifQ);
    for (const nDoc of notifSnap.docs) {
      await deleteDoc(nDoc.ref).catch(() => {});
    }
  } catch (_) {}

  // 3. Remove current user's bookmark if present
  try {
    await deleteDoc(doc(db, 'users', state.user.uid, 'saved', propertyId));
  } catch (_) {}

  // 4. Delete the parent property document
  await deleteDoc(doc(db, 'properties', propertyId));

  // 5. Purge from all local state, caches, AI activity & UI views
  removePropertyFromLocalState(propertyId);
  renderAllViews();
}

async function handleDeleteListing(propertyId) {
  if (!requireSignedInUser('delete a listing')) return;
  const path = `properties/${propertyId}`;
  try {
    await purgePropertyEverywhere(propertyId);
    state.pendingDeleteId = null;
    showToast('Property completely deleted from all sections.');
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

async function handleSetPropertySoldStatus(propertyId, markSold) {
  if (!requireSignedInUser('update listing status')) return;
  const item =
    state.myListings.find((l) => l.id === propertyId) ||
    (state.currentDetailProperty?.id === propertyId ? state.currentDetailProperty : null) ||
    state.listings.find((l) => l.id === propertyId);

  if (!item || !item.ownerId || item.ownerId !== state.user.uid) {
    showToast('Only the property owner can change listing status.', 'error');
    return;
  }

  const nextStatus = markSold ? 'Sold' : 'Available';
  if (item.status === nextStatus || state.updatingStatusIds.has(propertyId)) {
    state.pendingSoldId = null;
    renderAllViews();
    return;
  }

  state.updatingStatusIds.add(propertyId);
  renderAllViews();
  if (state.activeView === 'property-detail' && state.currentDetailProperty?.id === propertyId) {
    renderPropertyDetailPage(state.currentDetailProperty, state.profile);
  }

  const path = `properties/${propertyId}`;
  try {
    await updateDoc(doc(db, 'properties', propertyId), {
      status: nextStatus,
      updatedAt: serverTimestamp()
    });

    const patchItem = (p) => (p && p.id === propertyId ? { ...p, status: nextStatus } : p);
    state.myListings = state.myListings.map(patchItem);
    state.listings = state.listings.map(patchItem);
    if (state.viewedOwner?.listings) {
      state.viewedOwner.listings = state.viewedOwner.listings.map(patchItem);
    }
    if (state.currentDetailProperty?.id === propertyId) {
      state.currentDetailProperty = { ...state.currentDetailProperty, status: nextStatus };
    }

    state.pendingSoldId = null;
    showToast(markSold ? 'Listing marked as Sold.' : 'Listing is active again.');
  } catch (err) {
    if (err?.code === 'permission-denied') {
      showToast('Permission denied while updating listing status.', 'error');
    } else {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  } finally {
    state.updatingStatusIds.delete(propertyId);
    renderAllViews();
    if (state.activeView === 'property-detail' && state.currentDetailProperty?.id === propertyId) {
      renderPropertyDetailPage(state.currentDetailProperty, state.profile);
    }
  }
}

async function syncPublicProfileDoc(uid, profileFields) {
  if (!uid || !profileFields) return;
  const pubRef = doc(db, 'publicProfiles', uid);
  const displayName = (profileFields.displayName || 'Gharana Member').trim().slice(0, 80);
  const safeName = displayName.length >= 2 ? displayName : 'Gharana Member';
  const payload = {
    uid,
    displayName: safeName,
    city: (profileFields.city || '').trim().slice(0, 60),
    role: ['Seeker', 'Owner', 'Broker'].includes(profileFields.role) ? profileFields.role : 'Seeker',
    bio: (profileFields.bio || '').trim().slice(0, 400),
    avatarBase64: (profileFields.avatarBase64 || '').slice(0, 120000),
    verificationStatus: ['unverified', 'pending', 'verified', 'rejected'].includes(profileFields.verificationStatus)
      ? profileFields.verificationStatus
      : 'unverified',
    updatedAt: serverTimestamp()
  };
  try {
    await setDoc(pubRef, payload);
  } catch (err) {
    console.warn('Public profile sync skipped:', err);
  }
}

async function ensureUserProfileDocument(user) {
  if (!user) return;
  const userRef = doc(db, 'users', user.uid);
  const path = `users/${user.uid}`;
  const rawName = (user.displayName || user.email?.split('@')[0] || 'Gharana User').trim();
  const safeDisplayName = (rawName.length >= 2 ? rawName : 'Gharana User').slice(0, 80);
  try {
    let docSnap;
    try {
      docSnap = await getDoc(userRef);
    } catch (readErr) {
      if (isOfflineFirestoreError(readErr)) {
        await new Promise((resolve) => setTimeout(resolve, 1200));
        try {
          docSnap = await getDoc(userRef);
        } catch (retryErr) {
          if (isOfflineFirestoreError(retryErr)) {
            try {
              docSnap = await getDocFromCache(userRef);
            } catch (_) {
              console.warn('Firestore temporarily offline during profile bootstrap; will sync when connected.');
              return;
            }
          } else {
            throw retryErr;
          }
        }
      } else {
        throw readErr;
      }
    }
    if (!docSnap.exists()) {
      const initialProfile = {
        uid: user.uid,
        displayName: safeDisplayName,
        email: (user.email || '').slice(0, 160),
        phone: '',
        city: '',
        role: 'Seeker',
        bio: '',
        avatarBase64: '',
        verificationStatus: 'unverified',
        themeMode: state.theme.mode,
        themeAccent: state.theme.accent,
        fontScale: state.theme.fontScale,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      };
      await setDoc(userRef, initialProfile);
      await syncPublicProfileDoc(user.uid, initialProfile);
    }
  } catch (err) {
    if (isOfflineFirestoreError(err)) {
      console.warn('Firestore offline during profile write; sync will resume automatically.');
      return;
    }
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

async function handleAvatarUpload(e) {
  const file = e.target.files?.[0];
  if (!file || !requireSignedInUser('update your profile photo')) return;
  try {
    const base64 = await compressImageToBase64(file, {
      maxWidth: 240,
      maxHeight: 240,
      maxChars: 42000,
      quality: 0.65
    });
    await updateDoc(doc(db, 'users', state.user.uid), {
      avatarBase64: base64,
      updatedAt: serverTimestamp()
    });
    await syncPublicProfileDoc(state.user.uid, {
      ...(state.profile || { displayName: state.user.displayName || 'Gharana User' }),
      avatarBase64: base64
    });
    showToast('Profile photo updated.');
  } catch (err) {
    showToast(err instanceof Error ? err.message : 'Could not upload avatar.', 'error');
  }
}

async function handleProfileSave(e) {
  e.preventDefault();
  if (!requireSignedInUser('save profile changes')) return;

  const displayName = document.getElementById('prof-name').value.trim();
  const phone = document.getElementById('prof-phone').value.trim();
  const city = document.getElementById('prof-city').value.trim();
  const role = document.getElementById('prof-role').value;
  const bio = document.getElementById('prof-bio').value.trim();
  const saveBtn = document.getElementById('profile-save-submit-btn');
  if (saveBtn) saveBtn.disabled = true;

  try {
    await updateDoc(doc(db, 'users', state.user.uid), {
      displayName,
      phone,
      city,
      role,
      bio,
      updatedAt: serverTimestamp()
    });
    await syncPublicProfileDoc(state.user.uid, {
      ...(state.profile || {}),
      displayName,
      city,
      role,
      bio
    });
    showToast('Profile saved.');
    switchView('profile');
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${state.user.uid}`);
  } finally {
    if (saveBtn) saveBtn.disabled = false;
  }
}

// Document Verification & Admin Verification removed — Gharana is a direct listings platform.

// ---------- Closing, Payment Proof & Receipt Flows Removed (RERA Act 2016 Listings-Only) ----------

function closeSoldDocsModal() {
  if (state.activeView === 'property-closing') switchView('explore');
}

async function openSoldDocsModal() {
  showToast('Gharana is a property listings-only platform. Connect directly with the owner.', 'info');
}

async function openReceiptModal() {
  showToast('Receipts and online closing docs are disabled in listings-only mode.', 'info');
}

async function releaseRentalProperty() {
  showToast('Use Edit Listing to manage your property listing.', 'info');
}

// ---------- In-App Notifications System ----------

async function createAppNotification({ userId, type, title, body, relatedId = '', targetView = 'explore' }) {
  if (!state.user || !userId) return;
  const actorName = (state.profile?.displayName || state.user.displayName || 'Gharana Member').slice(0, 80);
  try {
    await setDoc(doc(collection(db, 'notifications')), {
      userId,
      actorId: state.user.uid,
      actorName,
      type,
      title: String(title || 'Notification').slice(0, 120),
      body: String(body || '').slice(0, 300),
      relatedId: String(relatedId || '').slice(0, 128),
      targetView,
      isRead: false,
      createdAt: serverTimestamp()
    });
  } catch (err) {
    console.warn('Could not dispatch notification:', err);
  }
}

function openNotificationsDrawer() {
  document.getElementById('notifications-modal')?.classList.remove('hidden');
  openOverlayModalHistory('notifications-modal');
  renderNotificationsDrawer();
}

function closeNotificationsDrawer(silent = false) {
  const modal = document.getElementById('notifications-modal');
  if (!modal || modal.classList.contains('hidden')) return;
  dismissOverlayModal('notifications-modal', silent);
}

async function markAllNotificationsRead() {
  if (!state.user) return;
  const unreadAlerts = state.notifications.filter((n) => !n.isRead);
  if (unreadAlerts.length === 0) return;

  try {
    const batch = writeBatch(db);
    unreadAlerts.slice(0, 25).forEach((n) => {
      batch.update(doc(db, 'notifications', n.id), { isRead: true });
    });
    await batch.commit();
    showToast('All alerts marked read.');
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'notifications');
  }
}

async function handleNotificationItemClick(notifId) {
  const item = state.notifications.find((n) => n.id === notifId);
  if (!item) return;

  if (!item.isRead) {
    try {
      await updateDoc(doc(db, 'notifications', notifId), { isRead: true });
    } catch (err) {
      console.warn('Could not mark notification read:', err);
    }
  }

  closeNotificationsDrawer(true);
  if (item.targetView === 'property-detail' && item.relatedId) {
    openPropertyDetail(item.relatedId);
  } else {
    switchView(item.targetView === 'requests' || item.targetView === 'verify' ? 'explore' : item.targetView || 'explore');
  }
}

function renderNotificationsDrawer() {
  const container = document.getElementById('notifications-list-container');
  const markAllBtn = document.getElementById('notifications-mark-all-btn');
  if (!container) return;

  if (!state.user) {
    markAllBtn?.classList.add('hidden');
    container.innerHTML = `
      <div class="surface-subtle rounded-2xl p-6 text-center space-y-3 mt-4">
        <p class="font-display text-lg font-semibold text-primary-theme">Sign in for live alerts</p>
        <p class="text-xs text-secondary-theme">Get notified when someone posts a comment on one of your property listings.</p>
        <button type="button" id="notif-signin-btn" class="btn-accent px-5 py-2 rounded-xl text-xs font-semibold cursor-pointer">
          Sign In
        </button>
      </div>
    `;
    document.getElementById('notif-signin-btn')?.addEventListener('click', () => {
      closeNotificationsDrawer(true);
      openAuthModal('signin');
    });
    return;
  }

  const unreadAlerts = state.notifications.filter((n) => !n.isRead).length;
  markAllBtn?.classList.toggle('hidden', unreadAlerts === 0);

  const visibleNotifications = state.notifications.filter(
    (n) => (!n.relatedId || !state.deletedPropertyIds.has(n.relatedId)) && n.type !== 'admin_message'
  );

  if (visibleNotifications.length === 0) {
    container.innerHTML = `
      <div class="surface-subtle rounded-2xl p-8 text-center mt-4">
        <p class="font-display text-lg font-semibold text-primary-theme mb-1">All caught up</p>
        <p class="text-xs text-secondary-theme">New comments and updates on your listings will appear here in real time.</p>
      </div>
    `;
    return;
  }

  container.innerHTML = visibleNotifications
    .map((n) => {
      const timeLabel = formatRequestTime(n.createdAt);
      const unreadDot = !n.isRead
        ? `<span class="w-2 h-2 rounded-full shrink-0 mt-1.5" style="background-color: var(--accent-primary);"></span>`
        : '';
      return `
        <button
          type="button"
          data-notification-id="${escapeHtml(n.id)}"
          class="w-full text-left rounded-xl p-3.5 border transition-colors cursor-pointer ${
            n.isRead
              ? 'border-hairline bg-transparent hover:bg-[var(--bg-subtle)]'
              : 'border-[var(--accent-primary)]/40 accent-soft-bg'
          }"
        >
          <div class="flex items-start justify-between gap-2.5">
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-2">
                <p class="text-xs font-semibold text-primary-theme truncate">${escapeHtml(n.title)}</p>
              </div>
              <p class="text-xs text-secondary-theme mt-1 leading-relaxed">${escapeHtml(n.body)}</p>
              <p class="text-[10px] text-muted-theme mt-1.5">${escapeHtml(timeLabel)}</p>
            </div>
            ${unreadDot}
          </div>
        </button>
      `;
    })
    .join('');

  container.querySelectorAll('[data-notification-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-notification-id');
      if (id) handleNotificationItemClick(id);
    });
  });
}

// ---------- Auth Modal (Email/Password + Google) ----------

function getFriendlyAuthError(err) {
  const code = err?.code || '';
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return 'Incorrect email or password. If you previously signed in with Google, use "Continue with Google" below or click "Forgot password?" once.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'An account with this email already exists. Switch to Sign In instead.';
  }
  if (code === 'auth/weak-password') {
    return 'Password must be at least 6 characters long.';
  }
  if (code === 'auth/invalid-email') {
    return 'Please enter a valid email address.';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Email/Password sign-in is disabled in Firebase Console. Enable Email/Password under Authentication -> Sign-in method, or use Google Sign-In.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Firebase temporarily blocked Email/Password requests after multiple attempts. Wait 5–15 minutes to retry email login, or click "Continue with Google" below right now.';
  }
  if (code === 'auth/unauthorized-domain') {
    const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
    return `Domain "${host}" is not authorized in Firebase Auth yet. Add "${host}" under Firebase Console -> Authentication -> Settings -> Authorized domains.`;
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Google sign-in popup was closed before finishing.';
  }
  if (
    code === 'auth/webview-blocked' ||
    code === 'auth/popup-blocked' ||
    code === 'auth/operation-not-supported-in-this-environment' ||
    code === 'auth/web-storage-unsupported' ||
    isEmbeddedWebView() ||
    isEmbeddedAndroidWebView()
  ) {
    return 'This in-app WebView blocked Google Sign-In. Please use Email & Password above or open Gharana in Chrome/Safari.';
  }
  return err instanceof Error ? err.message : 'Authentication failed. Please try again.';
}

function setAuthModalMode(mode = 'signin') {
  state.authModalMode = mode === 'signup' ? 'signup' : 'signin';
  const isSignup = state.authModalMode === 'signup';
  const titleEl = document.getElementById('auth-modal-title');
  const nameWrap = document.getElementById('auth-name-wrap');
  const nameInput = document.getElementById('auth-name-input');
  const submitBtn = document.getElementById('email-auth-submit-btn');
  const forgotBtn = document.getElementById('auth-forgot-password-btn');
  const errEl = document.getElementById('auth-modal-error');

  if (titleEl) titleEl.textContent = isSignup ? 'Create Gharana Account' : 'Sign In to Gharana';
  nameWrap?.classList.toggle('hidden', !isSignup);
  if (nameInput) nameInput.required = isSignup;
  if (submitBtn) submitBtn.textContent = isSignup ? 'Create Account with Email' : 'Sign In with Email';
  forgotBtn?.classList.toggle('hidden', isSignup);
  if (errEl) {
    errEl.textContent = '';
    errEl.classList.add('hidden');
  }
  document.getElementById('auth-domain-help')?.classList.add('hidden');

  document.querySelectorAll('.auth-tab-btn').forEach((btn) => {
    const active = btn.getAttribute('data-auth-tab') === state.authModalMode;
    btn.classList.toggle('btn-accent', active);
    btn.classList.toggle('text-secondary-theme', !active);
  });
}

function openAuthModal(mode = 'signin') {
  const modal = document.getElementById('auth-modal');
  const form = document.getElementById('email-auth-form');
  form?.reset();
  setAuthModalMode(mode);
  syncAuthWebViewHelp(false);
  modal?.classList.remove('hidden');
  openOverlayModalHistory('auth-modal');
}

function closeAuthModal(silent = false) {
  const modal = document.getElementById('auth-modal');
  if (!modal || modal.classList.contains('hidden')) return;
  dismissOverlayModal('auth-modal', silent);
}

function handleSignInClick() {
  openAuthModal('signin');
}

async function handleGoogleSignInAction() {
  const errEl = document.getElementById('auth-modal-error');
  try {
    const cred = await signInWithGoogle();
    if (!cred) {
      showToast('Continuing Google sign-in...');
      return;
    }
    closeAuthModal();
    showToast('Signed in with Google.');
  } catch (err) {
    const code = err?.code || '';
    const msg = getFriendlyAuthError(err);
    if (errEl) {
      errEl.textContent = msg;
      errEl.classList.remove('hidden');
    }
    if (code === 'auth/unauthorized-domain') {
      const domainHelp = document.getElementById('auth-domain-help');
      const hostCode = document.getElementById('auth-domain-host-code');
      if (hostCode && typeof window !== 'undefined') {
        hostCode.textContent = window.location.hostname || '';
      }
      domainHelp?.classList.remove('hidden');
    }
    if (
      code === 'auth/webview-blocked' ||
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment' ||
      code === 'auth/web-storage-unsupported'
    ) {
      syncAuthWebViewHelp(true);
    }
    showToast(msg, 'error');
    const handledCodes = new Set([
      'auth/unauthorized-domain',
      'auth/webview-blocked',
      'auth/popup-closed-by-user',
      'auth/cancelled-popup-request',
      'auth/popup-blocked',
      'auth/operation-not-supported-in-this-environment',
      'auth/web-storage-unsupported'
    ]);
    if (handledCodes.has(code)) {
      console.warn('Google sign-in notice:', code, msg);
    } else {
      console.error('Sign in error:', err);
    }
  }
}

async function handleEmailAuthSubmit(e) {
  e.preventDefault();
  const email = (document.getElementById('auth-email-input')?.value || '').trim();
  const password = document.getElementById('auth-password-input')?.value || '';
  const displayName = (document.getElementById('auth-name-input')?.value || '').trim();
  const submitBtn = document.getElementById('email-auth-submit-btn');
  const errEl = document.getElementById('auth-modal-error');

  if (errEl) {
    errEl.textContent = '';
    errEl.classList.add('hidden');
  }
  if (submitBtn) submitBtn.disabled = true;

  try {
    if (state.authModalMode === 'signup') {
      if (displayName.length < 2) {
        throw new Error('Please enter your full name (at least 2 characters).');
      }
      await signUpWithEmail(displayName, email, password);
      closeAuthModal();
      showToast('Account created! Welcome to Gharana.');
    } else {
      await signInWithEmail(email, password);
      closeAuthModal();
      showToast('Signed in with email.');
    }
  } catch (err) {
    const msg = getFriendlyAuthError(err);
    if (errEl) {
      errEl.textContent = msg;
      errEl.classList.remove('hidden');
    }
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
}

async function handleForgotPasswordClick() {
  const email = (document.getElementById('auth-email-input')?.value || '').trim();
  const errEl = document.getElementById('auth-modal-error');
  const forgotBtn = document.getElementById('auth-forgot-password-btn');
  if (!email) {
    const msg = 'Enter your email address above first, then click Forgot password.';
    if (errEl) {
      errEl.textContent = msg;
      errEl.classList.remove('hidden');
    }
    return;
  }
  const remainingSec = Math.ceil((state.authCooldowns.resetPasswordUntil - Date.now()) / 1000);
  if (remainingSec > 0) {
    const msg = `Reset link already sent. Please wait ${remainingSec}s before requesting another.`;
    if (errEl) {
      errEl.textContent = msg;
      errEl.classList.remove('hidden');
    }
    return;
  }
  if (forgotBtn) forgotBtn.disabled = true;
  try {
    await resetPasswordEmail(email);
    state.authCooldowns.resetPasswordUntil = Date.now() + 60000;
    showToast(`Password reset link sent to ${email} (also check Spam).`);
    if (errEl) errEl.classList.add('hidden');
  } catch (err) {
    if (err?.code === 'auth/too-many-requests') {
      state.authCooldowns.resetPasswordUntil = Date.now() + 120000;
    }
    const msg = getFriendlyAuthError(err);
    if (errEl) {
      errEl.textContent = msg;
      errEl.classList.remove('hidden');
    }
  } finally {
    if (forgotBtn) forgotBtn.disabled = false;
  }
}

async function handleSignOutClick() {
  try {
    await signOutUser();
    showToast('Signed out.');
  } catch (err) {
    console.error('Sign out error:', err);
  }
}

function detachUserListeners() {
  ['profile', 'saved', 'myListings', 'notifications', 'listingPayments'].forEach((key) => {
    if (typeof state.unsubs[key] === 'function') {
      state.unsubs[key]();
      state.unsubs[key] = null;
    }
  });
  state.profile = null;
  state.publicProfileSyncedUid = null;
  state.formPhotos = [];
  state.commentDraft = '';
  state.myListings = [];
  state.notifications = [];
  state.notificationsLoaded = false;
  state.initialNotificationsLoaded = false;
  state.knownNotificationIds.clear();
  state.savedMap.clear();
  state.listingPaymentsMap.clear();
  state.listingPayment = { txnRef: '', utr: '', qrDataUrl: '', qrForRef: '' };
  state.savedLoaded = false;
  state.myListingsLoaded = false;
  state.savedQueryLimit = DB_QUERY_STEP;
  state.myListingsQueryLimit = DB_QUERY_STEP;
  state.savedVisibleCount = VIEW_BATCH_SIZE;
  state.myListingsVisibleCount = VIEW_BATCH_SIZE;
  state.profileListingsVisibleCount = VIEW_BATCH_SIZE;
  state.profileSavedVisibleCount = VIEW_BATCH_SIZE;
}

function attachPublicListingsListener() {
  if (state.unsubs.publicListings) state.unsubs.publicListings();
  const q = query(
    collection(db, 'properties'),
    where('status', 'in', ['Available', 'Booked', 'Sold']),
    limit(state.dbQueryLimit)
  );
  state.unsubs.publicListings = onSnapshot(
    q,
    (snapshot) => {
      if (state.initialListingsLoaded) {
        snapshot.docChanges().forEach((change) => {
          if (change.type === 'removed') {
            const removedId = change.doc.id;
            if (state.user && state.savedMap.has(removedId)) {
              deleteDoc(doc(db, 'users', state.user.uid, 'saved', removedId)).catch(() => {});
            }
            removePropertyFromLocalState(removedId);
          }
        });
      }

      const docs = snapshot.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter((d) => !state.deletedPropertyIds.has(d.id));
      let hasBrandNew = false;

      docs.forEach((d) => {
        if (state.initialListingsLoaded && !state.knownListingIds.has(d.id)) {
          hasBrandNew = true;
        }
        state.knownListingIds.add(d.id);
      });

      state.listings = docs;
      ensureRandomRanks(docs);
      state.initialListingsLoaded = true;

      if (hasBrandNew) {
        showToast('New property loaded in real time.');
      }

      if (state.activeView === 'property-detail' && state.currentDetailProperty) {
        const refreshed = docs.find((d) => d.id === state.currentDetailProperty.id);
        if (refreshed) {
          state.currentDetailProperty = refreshed;
          renderPropertyDetailPage(refreshed);
        } else {
          renderDetailSimilarSection(state.currentDetailProperty);
        }
      } else {
        renderAllViews();
      }
    },
    (err) => {
      state.unsubs.publicListings = null;
      state.initialListingsLoaded = true;
      renderAllViews();
      handleFirestoreError(err, OperationType.LIST, 'properties');
    }
  );
}

function attachSavedListener(uid) {
  if (state.unsubs.saved) state.unsubs.saved();
  state.unsubs.saved = onSnapshot(
    query(collection(db, 'users', uid, 'saved'), limit(state.savedQueryLimit)),
    (snap) => {
      state.savedMap.clear();
      snap.forEach((d) => state.savedMap.set(d.id, d.data()));
      state.savedLoaded = true;
      renderAllViews();
    },
    (err) => {
      state.savedLoaded = true;
      renderAllViews();
      handleFirestoreError(err, OperationType.LIST, `users/${uid}/saved`);
    }
  );
}

function attachMyListingsListener(uid) {
  if (state.unsubs.myListings) state.unsubs.myListings();
  state.unsubs.myListings = onSnapshot(
    query(collection(db, 'properties'), where('ownerId', '==', uid), limit(state.myListingsQueryLimit)),
    (snap) => {
      state.myListings = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      state.myListingsLoaded = true;
      checkAndWarnRentalExpiry();
      if (state.activeView === 'property-detail' && state.currentDetailProperty) {
        const refreshedOwned = state.myListings.find((d) => d.id === state.currentDetailProperty.id);
        if (refreshedOwned) {
          state.currentDetailProperty = refreshedOwned;
          renderPropertyDetailPage(refreshedOwned);
        }
      } else {
        renderAllViews();
      }
    },
    (err) => {
      state.myListingsLoaded = true;
      renderAllViews();
      handleFirestoreError(err, OperationType.LIST, 'properties');
    }
  );
}

function attachListingPaymentsListener(uid) {
  if (state.unsubs.listingPayments) state.unsubs.listingPayments();
  state.unsubs.listingPayments = onSnapshot(
    query(collection(db, 'users', uid, 'listingPayments'), limit(100)),
    (snap) => {
      state.listingPaymentsMap.clear();
      snap.forEach((d) => state.listingPaymentsMap.set(d.id, d.data()));
      if (state.activeView === 'my-listings') {
        renderMyListingsView();
      }
    },
    (err) => {
      if (err?.code === 'permission-denied') {
        console.warn('Listing payment receipts require updated firestore.rules deployed to gharana-s.');
        return;
      }
      handleFirestoreError(err, OperationType.LIST, `users/${uid}/listingPayments`);
    }
  );
}

function attachUserListeners(user) {
  detachUserListeners();
  const uid = user.uid;
  let profileEnsuredFromSnapshot = false;

  state.unsubs.profile = onSnapshot(
    doc(db, 'users', uid),
    (docSnap) => {
      if (!docSnap.exists()) {
        if (!docSnap.metadata?.fromCache && !profileEnsuredFromSnapshot) {
          profileEnsuredFromSnapshot = true;
          ensureUserProfileDocument(user).catch(() => {});
        }
        return;
      }
      if (docSnap.exists()) {
        state.profile = docSnap.data();
        if (state.publicProfileSyncedUid !== uid) {
          state.publicProfileSyncedUid = uid;
          getDoc(doc(db, 'publicProfiles', uid))
            .then((pubSnap) => {
              if (!pubSnap.exists()) {
                return syncPublicProfileDoc(uid, state.profile);
              }
              return null;
            })
            .catch(() => {});
        }
        if (state.profile.themeMode || state.profile.themeAccent || state.profile.fontScale) {
          applyTheme(
            {
              mode: state.profile.themeMode || state.theme.mode,
              accent: state.profile.themeAccent || state.theme.accent,
              fontScale: state.profile.fontScale || state.theme.fontScale
            },
            false
          );
        }
        renderProfileView();
        renderProfileEditView();
        renderSettingsView();
        renderPropertyEditorGate();
        renderMyListingsView();
        if (state.activeView === 'property-detail' && state.currentDetailProperty) {
          renderPropertyDetailPage(state.currentDetailProperty);
        }
      }
    },
    (err) => handleFirestoreError(err, OperationType.GET, `users/${uid}`)
  );

  attachSavedListener(uid);
  attachMyListingsListener(uid);
  attachListingPaymentsListener(uid);

  state.unsubs.notifications = onSnapshot(
    query(collection(db, 'notifications'), where('userId', '==', uid), limit(35)),
    (snap) => {
      const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      items.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));

      items.forEach((n) => {
        if (state.initialNotificationsLoaded && !state.knownNotificationIds.has(n.id) && !n.isRead) {
          showToast(n.title);
        }
        state.knownNotificationIds.add(n.id);
      });

      state.notifications = items;
      state.notificationsLoaded = true;
      state.initialNotificationsLoaded = true;
      updateNotificationsBadge();
      renderNotificationsDrawer();
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'notifications')
  );
}

// ---------- Filter Reset & Event Wiring ----------

function resetSearchFilters() {
  state.filters = {
    search: '',
    listingType: 'All',
    category: 'All',
    bedrooms: 'All',
    sort: 'ai-match'
  };
  state.searchVisibleCount = VIEW_BATCH_SIZE;
  const searchInput = document.getElementById('search-input');
  const categorySelect = document.getElementById('filter-category');
  const bedroomsSelect = document.getElementById('filter-bedrooms');
  const sortSelect = document.getElementById('sort-listings');
  if (searchInput) searchInput.value = '';
  if (categorySelect) categorySelect.value = 'All';
  if (bedroomsSelect) bedroomsSelect.value = 'All';
  if (sortSelect) sortSelect.value = 'ai-match';
  updateTypeFilterButtons();
  renderSearchView();
}

function updateTypeFilterButtons() {
  document.querySelectorAll('.type-filter-btn').forEach((btn) => {
    const active = btn.getAttribute('data-filter-type') === state.filters.listingType;
    btn.classList.toggle('btn-accent', active);
    btn.classList.toggle('text-secondary-theme', !active);
  });
}

function wireEvents() {
  document.querySelectorAll('[data-nav]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.preventDefault();
      const target = el.getAttribute('data-nav');
      if (target === 'property-editor') {
        const returnTo = state.activeView !== 'property-editor' ? state.activeView : state.editorReturnView || 'explore';
        openPropertyEditorPage(null, returnTo);
        return;
      }
      if (target === 'settings' && state.activeView === 'settings') {
        switchView(state.settingsReturnView || 'explore');
        return;
      }
      if (target) switchView(target);
    });
  });

  // CSP-safe delegated image load error handler (replaces inline onerror attributes)
  document.addEventListener(
    'error',
    (e) => {
      const target = e.target;
      if (!(target instanceof HTMLImageElement)) return;
      const mode = target.getAttribute('data-hide-on-error');
      if (mode === 'display') {
        target.style.display = 'none';
      } else if (mode === 'opacity') {
        target.style.opacity = '0';
      }
    },
    true
  );

  window.addEventListener('popstate', handleAppPopState);

  window.addEventListener('hashchange', () => {
    const h = window.location.hash.toLowerCase();
    if (h.startsWith('#property-')) {
      handleDeepLinkPropertyFromUrl();
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.activeModal) {
      dismissOverlayModal(state.activeModal);
    }
  });

  // Property Comments Popup Modal Controls
  document.getElementById('comments-modal-close-btn')?.addEventListener('click', () => closePropertyCommentsModal());
  document.getElementById('comments-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'comments-modal') closePropertyCommentsModal();
  });
  document.getElementById('comments-modal-input')?.addEventListener('input', (e) => {
    const val = e.target.value || '';
    state.commentDraft = val;
    const charCountEl = document.getElementById('comments-modal-char-count');
    if (charCountEl) charCountEl.textContent = `${val.length} / 600`;
  });
  document.getElementById('comments-modal-form')?.addEventListener('submit', (e) => {
    handlePostPropertyComment(e, state.currentDetailProperty);
  });

  document.getElementById('my-listings-post-btn')?.addEventListener('click', () => openPropertyEditorPage(null, 'my-listings'));
  document.getElementById('editor-signin-btn')?.addEventListener('click', handleSignInClick);
  document.getElementById('editor-back-btn')?.addEventListener('click', () => goBackInApp(state.editorReturnView || 'my-listings'));
  document.getElementById('detail-back-btn')?.addEventListener('click', () => goBackInApp(state.detailReturnView || 'explore'));
  document.getElementById('owner-profile-back-btn')?.addEventListener('click', () => goBackInApp(state.ownerProfileReturnView || 'property-detail'));
  document.getElementById('settings-back-btn')?.addEventListener('click', () => goBackInApp(state.settingsReturnView || 'explore'));
  document.getElementById('cancel-property-form-btn')?.addEventListener('click', () => switchView(state.editorReturnView || 'my-listings'));

  // Multi-page Property Editor Step Controls
  document.querySelectorAll('[data-editor-next]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = Number(btn.getAttribute('data-editor-next')) || state.editorStep + 1;
      setEditorStep(next, true);
    });
  });
  document.querySelectorAll('[data-editor-prev]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const prev = Number(btn.getAttribute('data-editor-prev')) || state.editorStep - 1;
      if (window.history.state?.view === 'property-editor' && Number(window.history.state?.editorStep) > prev && state.historyDepth > 0) {
        window.history.back();
      } else {
        setEditorStep(prev, false);
      }
    });
  });
  document.querySelectorAll('[data-editor-step-tab]').forEach((tab) => {
    tab.addEventListener('click', () => {
      const targetStep = Number(tab.getAttribute('data-editor-step-tab')) || 1;
      setEditorStep(targetStep, true);
    });
  });
  document.getElementById('upi-utr-input')?.addEventListener('input', () => {
    updateUpiUtrValidationUI();
  });
  document.querySelectorAll('.amenity-checkbox').forEach((cb) => {
    cb.addEventListener('change', () => syncAmenityOptionSelections());
  });
  document.getElementById('upi-copy-id-btn')?.addEventListener('click', async () => {
    const merchant = getMerchantUpiConfig();
    if (!merchant.configured) {
      showToast('Merchant UPI ID is not configured yet.', 'error');
      return;
    }
    const copied = await copyTextToClipboard(merchant.upiId);
    if (copied) {
      showToast('UPI ID copied!');
    } else {
      showToast(`UPI ID: ${merchant.upiId}`);
    }
  });

  // Settings Page Controls
  document.querySelectorAll('.theme-mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => applyTheme({ mode: btn.getAttribute('data-theme-mode') }, true));
  });
  document.querySelectorAll('.theme-accent-btn').forEach((btn) => {
    btn.addEventListener('click', () => applyTheme({ accent: btn.getAttribute('data-theme-accent') }, true));
  });
  document.querySelectorAll('.font-scale-btn').forEach((btn) => {
    btn.addEventListener('click', () => applyTheme({ fontScale: btn.getAttribute('data-font-scale') }, true));
  });
  document.getElementById('settings-data-saver-toggle')?.addEventListener('click', () => {
    applyDataSaver(!state.dataSaver, true);
  });
  document.getElementById('settings-shuffle-btn')?.addEventListener('click', () => {
    shuffleExploreFeed();
    switchView('explore');
  });

  // My Listings Tabs (All, Rent & PG Manager, Sale & Sold)
  document.querySelectorAll('.mylist-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.myListingsTab = btn.getAttribute('data-mylist-tab') || 'all';
      renderMyListingsView();
    });
  });

  // Receipt modal removed for RERA Act 2016 listings-only compliance.

  // Dedicated Search Property Page Controls (AI Search + Activity Learning)
  let searchActivityTimer = null;
  document.getElementById('search-input')?.addEventListener('input', (e) => {
    state.filters.search = e.target.value;
    state.searchVisibleCount = VIEW_BATCH_SIZE;
    clearTimeout(searchActivityTimer);
    searchActivityTimer = setTimeout(() => {
      recordSearchActivity(state.user?.uid || 'guest', state.filters.search, state.filters);
    }, 600);
    renderSearchView();
  });

  document.getElementById('search-reset-btn')?.addEventListener('click', resetSearchFilters);

  document.querySelectorAll('.type-filter-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.filters.listingType = btn.getAttribute('data-filter-type') || 'All';
      state.searchVisibleCount = VIEW_BATCH_SIZE;
      recordSearchActivity(state.user?.uid || 'guest', state.filters.search, state.filters);
      updateTypeFilterButtons();
      renderSearchView();
    });
  });

  document.getElementById('filter-category')?.addEventListener('change', (e) => {
    state.filters.category = e.target.value;
    state.searchVisibleCount = VIEW_BATCH_SIZE;
    recordSearchActivity(state.user?.uid || 'guest', state.filters.search, state.filters);
    renderSearchView();
  });

  document.getElementById('filter-bedrooms')?.addEventListener('change', (e) => {
    state.filters.bedrooms = e.target.value;
    state.searchVisibleCount = VIEW_BATCH_SIZE;
    recordSearchActivity(state.user?.uid || 'guest', state.filters.search, state.filters);
    renderSearchView();
  });

  document.getElementById('sort-listings')?.addEventListener('change', (e) => {
    state.filters.sort = e.target.value;
    state.searchVisibleCount = VIEW_BATCH_SIZE;
    renderSearchView();
  });

  // Explore Type Filter, Ranking Mode Toggle & Shuffle
  document.querySelectorAll('.explore-type-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.exploreTypeFilter = btn.getAttribute('data-explore-type') || 'All';
      state.visibleCount = EXPLORE_PAGE_STEP;
      state.exploreExtraCycles = [];
      state.hasUserScrolledExplore = false;
      renderExploreView();
    });
  });
  document.querySelectorAll('.explore-mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.exploreMode = btn.getAttribute('data-explore-mode') === 'discovery' ? 'discovery' : 'ai';
      state.visibleCount = EXPLORE_PAGE_STEP;
      state.exploreExtraCycles = [];
      state.hasUserScrolledExplore = false;
      renderExploreView();
    });
  });
  document.getElementById('shuffle-listings-btn')?.addEventListener('click', shuffleExploreFeed);

  // Property Form & Max 5 Photo Upload
  document.getElementById('property-form')?.addEventListener('submit', handlePropertyFormSubmit);

  const dropzone = document.getElementById('prop-photo-dropzone');
  const photoInput = document.getElementById('prop-photos-input');
  dropzone?.addEventListener('click', () => photoInput?.click());
  dropzone?.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.style.borderColor = 'var(--accent-primary)';
  });
  dropzone?.addEventListener('dragleave', () => {
    dropzone.style.borderColor = 'var(--border-strong)';
  });
  dropzone?.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.style.borderColor = 'var(--border-strong)';
    if (e.dataTransfer?.files) handlePropertyPhotoFiles(e.dataTransfer.files);
  });
  photoInput?.addEventListener('change', (e) => {
    handlePropertyPhotoFiles(e.target.files);
    e.target.value = '';
  });

  // Notifications Drawer
  document.getElementById('header-notifications-btn')?.addEventListener('click', () => openNotificationsDrawer());
  document.getElementById('notifications-close-btn')?.addEventListener('click', closeNotificationsDrawer);
  document.getElementById('notifications-mark-all-btn')?.addEventListener('click', markAllNotificationsRead);
  document.getElementById('notifications-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'notifications-modal') closeNotificationsDrawer();
  });

  // Auth Modal
  document.getElementById('auth-modal-close-btn')?.addEventListener('click', closeAuthModal);
  document.getElementById('auth-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'auth-modal') closeAuthModal();
  });
  document.querySelectorAll('.auth-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => setAuthModalMode(btn.getAttribute('data-auth-tab')));
  });
  document.getElementById('email-auth-form')?.addEventListener('submit', handleEmailAuthSubmit);
  document.getElementById('auth-forgot-password-btn')?.addEventListener('click', handleForgotPasswordClick);
  document.getElementById('auth-google-btn')?.addEventListener('click', handleGoogleSignInAction);
  document.getElementById('auth-copy-domain-btn')?.addEventListener('click', async () => {
    const host = typeof window !== 'undefined' ? window.location.hostname : '';
    if (!host) return;
    const copied = await copyTextToClipboard(host);
    showToast(copied ? `Copied domain: ${host}` : `Domain: ${host}`);
  });
  document.getElementById('auth-copy-link-btn')?.addEventListener('click', async () => {
    const href = typeof window !== 'undefined' ? window.location.href : '';
    if (!href) return;
    const copied = await copyTextToClipboard(href);
    showToast(copied ? 'Link copied! Open it in Chrome or Safari.' : `Link: ${href}`);
  });

  // Photo Resize & Framing Studio
  document.getElementById('photo-resize-cancel-btn')?.addEventListener('click', closePhotoResizeModal);
  document.getElementById('photo-resize-apply-btn')?.addEventListener('click', () => applyCurrentResizedPhoto(false));
  document.getElementById('photo-resize-auto-remaining-btn')?.addEventListener('click', () => applyCurrentResizedPhoto(true));
  document.getElementById('photo-resize-reset-btn')?.addEventListener('click', () => {
    if (!state.photoResizeSession) return;
    state.photoResizeSession.aspectRatio = '4:3';
    state.photoResizeSession.fitMode = 'cover';
    state.photoResizeSession.maxLongSide = 820;
    state.photoResizeSession.zoom = 1;
    state.photoResizeSession.offsetX = 0;
    state.photoResizeSession.offsetY = 0;
    renderPhotoResizePreview();
  });
  document.querySelectorAll('.resize-aspect-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!state.photoResizeSession) return;
      state.photoResizeSession.aspectRatio = btn.getAttribute('data-resize-aspect') || '4:3';
      renderPhotoResizePreview();
    });
  });
  document.querySelectorAll('.resize-fit-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!state.photoResizeSession) return;
      state.photoResizeSession.fitMode = btn.getAttribute('data-resize-fit') || 'cover';
      renderPhotoResizePreview();
    });
  });
  document.getElementById('resize-dimension-select')?.addEventListener('change', (e) => {
    if (!state.photoResizeSession) return;
    state.photoResizeSession.maxLongSide = Number(e.target.value) || 820;
    renderPhotoResizePreview();
  });
  document.getElementById('resize-zoom-slider')?.addEventListener('input', (e) => {
    if (!state.photoResizeSession) return;
    state.photoResizeSession.zoom = Number(e.target.value) || 1;
    renderPhotoResizePreview();
  });
  document.getElementById('resize-x-slider')?.addEventListener('input', (e) => {
    if (!state.photoResizeSession) return;
    state.photoResizeSession.offsetX = Number(e.target.value) || 0;
    renderPhotoResizePreview();
  });
  document.getElementById('resize-y-slider')?.addEventListener('input', (e) => {
    if (!state.photoResizeSession) return;
    state.photoResizeSession.offsetY = Number(e.target.value) || 0;
    renderPhotoResizePreview();
  });

  // Property closing & receipt form handlers removed for RERA Act 2016 listings-only compliance.
  // Property closing & receipt form handlers removed for RERA Act 2016 listings-only compliance.

  // Global delegated actions inside main-app
  document.getElementById('main-app')?.addEventListener('click', (e) => {
    const target = findClosest(e.target, '[data-action]');
    if (!target) return;
    const action = target.getAttribute('data-action');
    const id = target.getAttribute('data-id');

    if (action === 'open-detail' && id) {
      const returnViewOverride = target.getAttribute('data-return-view') || null;
      openPropertyDetail(id, returnViewOverride);
    } else if (action === 'open-owner-profile') {
      const ownerId = target.getAttribute('data-owner-id') || '';
      const ownerName = target.getAttribute('data-owner-name') || 'Property Host';
      const ownerVerified = target.getAttribute('data-owner-verified') === '1';
      const profileContext = target.getAttribute('data-profile-context') || 'host';
      openOwnerProfile(ownerId, ownerName, ownerVerified, null, profileContext);
    } else if (action === 'toggle-save' && id) {
      toggleSaveProperty(id);
    } else if (action === 'share-property' && id) {
      const prop = findPropertyById(id);
      if (prop) sharePropertyListing(prop);
    } else if (action === 'edit-listing' && id) {
      const listing = state.myListings.find((l) => l.id === id);
      if (listing) openPropertyEditorPage(listing, 'my-listings');
    } else if (action === 'ask-release' || action === 'cancel-release' || action === 'confirm-release' || action === 'open-receipt' || action === 'renew-rental' || action === 'open-sold-docs' || action === 'open-closing-for-request') {
      showToast('Gharana is a property listings-only platform. Connect directly with the owner.', 'info');
    } else if (action === 'ask-sold' && id) {
      state.pendingSoldId = id;
      state.pendingDeleteId = null;
      if (state.activeView === 'property-detail' && state.currentDetailProperty?.id === id) {
        renderPropertyDetailPage(state.currentDetailProperty, state.profile);
      } else {
        renderAllViews();
      }
    } else if (action === 'cancel-sold') {
      state.pendingSoldId = null;
      if (state.activeView === 'property-detail' && state.currentDetailProperty) {
        renderPropertyDetailPage(state.currentDetailProperty, state.profile);
      } else {
        renderAllViews();
      }
    } else if (action === 'confirm-sold' && id) {
      handleSetPropertySoldStatus(id, true);
    } else if (action === 'mark-available' && id) {
      handleSetPropertySoldStatus(id, false);
    } else if (action === 'ask-delete' && id) {
      state.pendingDeleteId = id;
      state.pendingSoldId = null;
      renderMyListingsView();
    } else if (action === 'cancel-delete') {
      state.pendingDeleteId = null;
      renderMyListingsView();
    } else if (action === 'confirm-delete' && id) {
      handleDeleteListing(id);
    }
  });
}

// ---------- Android PWA Install & Offline Status ----------

const PWA_INSTALLED_STORAGE_KEY = 'gharana_pwa_installed';

function isRunningAsInstalledApp() {
  try {
    const matchMode = (mode) => Boolean(window.matchMedia && window.matchMedia(`(display-mode: ${mode})`).matches);
    const inAppDisplayMode =
      matchMode('standalone') ||
      matchMode('fullscreen') ||
      matchMode('minimal-ui') ||
      matchMode('window-controls-overlay');
    const iosStandalone = window.navigator && window.navigator.standalone === true;
    const androidAppReferrer = typeof document !== 'undefined' && (document.referrer || '').startsWith('android-app://');
    const savedInstalled = safeStorageGet(PWA_INSTALLED_STORAGE_KEY, '') === '1';
    return Boolean(inAppDisplayMode || iosStandalone || androidAppReferrer || savedInstalled);
  } catch (_) {
    return false;
  }
}

function updateInstallAppButtons() {
  const headerBtn = document.getElementById('header-install-app-btn');
  const settingsGroup = document.getElementById('settings-app-install-group');
  const settingsBtn = document.getElementById('settings-install-app-btn');
  const settingsSub = document.getElementById('settings-install-subtitle');

  const isInstalled = isRunningAsInstalledApp();
  state.pwaInstalled = isInstalled;

  if (state.pwaInstalled) {
    if (headerBtn) {
      headerBtn.classList.add('hidden');
      headerBtn.classList.remove('inline-flex');
      headerBtn.style.display = 'none';
    }
    settingsGroup?.classList.add('hidden');
    return;
  }

  settingsGroup?.classList.remove('hidden');
  const showHeaderInstall = Boolean(state.pwaDeferredPrompt);
  if (headerBtn) {
    headerBtn.classList.toggle('hidden', !showHeaderInstall);
    headerBtn.classList.toggle('inline-flex', showHeaderInstall);
    headerBtn.style.display = showHeaderInstall ? 'inline-flex' : 'none';
  }
  if (settingsBtn) settingsBtn.textContent = state.pwaDeferredPrompt ? 'Install App' : 'How to Install';
  if (settingsSub) {
    settingsSub.textContent = state.pwaDeferredPrompt
      ? 'Tap to install Gharana directly on your Android device'
      : 'Add Gharana to your Android or iOS home screen';
  }
}

function openInstallGuideModal() {
  const modal = document.getElementById('install-guide-modal');
  const body = document.getElementById('install-guide-body');
  if (!modal || !body) return;

  const ua = (navigator.userAgent || '').toLowerCase();
  const isIOS = /iphone|ipad|ipod/.test(ua);
  if (isIOS) {
    body.innerHTML = `
      <p>1. Tap the <strong>Share</strong> icon in Safari's toolbar.</p>
      <p>2. Scroll down and tap <strong>Add to Home Screen</strong>.</p>
      <p>3. Tap <strong>Add</strong> to use Gharana like a native app.</p>
    `;
  } else {
    body.innerHTML = `
      <p>1. Tap your browser menu (<strong>⋮</strong> or <strong>≡</strong> in Chrome, Samsung Internet, or MIUI Browser).</p>
      <p>2. Select <strong>Install app</strong> or <strong>Add to Home screen</strong>.</p>
      <p>3. Gharana will launch full-screen with offline-ready caching.</p>
    `;
  }
  modal.classList.remove('hidden');
  openOverlayModalHistory('install-guide-modal');
}

async function triggerAppInstall() {
  if (state.pwaDeferredPrompt) {
    try {
      await state.pwaDeferredPrompt.prompt();
      const choice = await state.pwaDeferredPrompt.userChoice;
      if (choice?.outcome === 'accepted') {
        state.pwaDeferredPrompt = null;
        state.pwaInstalled = true;
        safeStorageSet(PWA_INSTALLED_STORAGE_KEY, '1');
        showToast('Gharana installed on your home screen!');
      }
    } catch (err) {
      openInstallGuideModal();
    }
    updateInstallAppButtons();
    return;
  }
  openInstallGuideModal();
}

function initPWAInstallAndOffline() {
  try {
    if (import.meta.env.DEV || isEmbeddedWebView()) {
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        navigator.serviceWorker
          .getRegistrations()
          .then((regs) => Promise.all(regs.map((reg) => reg.unregister())))
          .catch(() => {});
      }
    } else {
      registerSW({ immediate: true });
    }
  } catch (_) {}

  updateInstallAppButtons();

  if (typeof navigator !== 'undefined' && typeof navigator.getInstalledRelatedApps === 'function') {
    navigator
      .getInstalledRelatedApps()
      .then((apps) => {
        if (Array.isArray(apps) && apps.length > 0) {
          safeStorageSet(PWA_INSTALLED_STORAGE_KEY, '1');
          state.pwaDeferredPrompt = null;
          updateInstallAppButtons();
        }
      })
      .catch(() => {});
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    // Browser fired beforeinstallprompt, so app is not currently installed on this device/browser
    safeStorageSet(PWA_INSTALLED_STORAGE_KEY, '0');
    state.pwaDeferredPrompt = e;
    updateInstallAppButtons();
  });

  window.addEventListener('appinstalled', () => {
    state.pwaDeferredPrompt = null;
    state.pwaInstalled = true;
    safeStorageSet(PWA_INSTALLED_STORAGE_KEY, '1');
    updateInstallAppButtons();
    showToast('Gharana app installed!');
  });

  document.getElementById('header-install-app-btn')?.addEventListener('click', triggerAppInstall);
  document.getElementById('settings-install-app-btn')?.addEventListener('click', triggerAppInstall);
  document.getElementById('install-guide-close-btn')?.addEventListener('click', () => {
    dismissOverlayModal('install-guide-modal');
  });
  document.getElementById('install-guide-done-btn')?.addEventListener('click', () => {
    dismissOverlayModal('install-guide-modal');
  });
  document.getElementById('install-guide-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'install-guide-modal') {
      dismissOverlayModal('install-guide-modal');
    }
  });

  const syncOnlineBanner = () => {
    const offlineBanner = document.getElementById('offline-status-banner');
    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    offlineBanner?.classList.toggle('hidden', !isOffline);
  };
  syncOnlineBanner();
  window.addEventListener('online', () => {
    syncOnlineBanner();
    showToast('Back online — syncing live properties.');
  });
  window.addEventListener('offline', syncOnlineBanner);
}

// ---------- Boot ----------

async function initApp() {
  initSplashScreen();
  applyDataSaver(state.dataSaver, false);
  applyTheme(state.theme, false);
  replaceAppHistory({ view: 'explore', detailId: '', editorStep: 1, closingStep: 1, modal: '' });
  wireEvents();
  initPWAInstallAndOffline();
  initExploreSentinelObserver();
  renderAllViews();

  attachPublicListingsListener();
  handleDeepLinkPropertyFromUrl();
  void testConnection();

  await checkGoogleRedirectResult();
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady();
  }

  onAuthStateChanged(auth, async (user) => {
    state.user = user;
    state.authReady = true;
    updateHeaderPrimaryAction();

    if (!state.unsubs.publicListings) {
      attachPublicListingsListener();
    }

    if (user) {
      await ensureUserProfileDocument(user);
      attachUserListeners(user);
    } else {
      detachUserListeners();
    }
    renderAllViews();
  });
}

initApp();
