import { registerSW } from 'virtual:pwa-register';
import {
  auth,
  db,
  isAdminEmail,
  isEmbeddedAndroidWebView,
  checkGoogleRedirectResult,
  OperationType,
  handleFirestoreError,
  testConnection,
  signInWithGoogle,
  signUpWithEmail,
  signInWithEmail,
  resetPasswordEmail,
  resendVerificationEmail,
  refreshCurrentUser,
  signOutUser,
  onAuthStateChanged,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  collectionGroup,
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

const MAX_PROPERTY_PHOTOS = 5;
const EXPLORE_PAGE_STEP = 6;
const VIEW_BATCH_SIZE = 6;
const DB_QUERY_STEP = 8;
const DEFAULT_ADMIN_PATTERN = '1-4-7-8-9';
const ADMIN_PATTERN_STORAGE_KEY = 'gharana_admin_pattern';
const ADMIN_PASSCODE = '0852';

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
    window.scrollTo(0, 0);
  }
}

const state = {
  user: null,
  authReady: false,
  profile: null,
  verificationRequest: null,
  adminRequests: [],
  adminUsers: [],
  adminProperties: [],
  adminSoldRecords: [],
  adminSentMessages: [],
  adminMessages: [],
  adminMessagesLoaded: false,
  initialAdminMessagesLoaded: false,
  knownAdminMessageIds: new Set(),
  activeNotifTab: 'alerts',
  adminTab: 'overview',
  adminDocFilter: 'pending',
  adminSaleFilter: 'all',
  adminPropSearch: '',
  adminPropTypeFilter: 'All',
  adminPropStatusFilter: 'All',
  adminUserSearch: '',
  adminPendingDeletePropId: null,
  adminLoading: false,
  adminGateUnlocked: false,
  adminPendingAfterSignIn: false,
  adminLockState: {
    mode: 'unlock',
    step: 'pattern',
    isDrawing: false,
    selectedDots: [],
    pointerPos: null,
    wrongPatternAttempts: 0,
    firstSetupPattern: '',
    pinVisible: false
  },
  logoTapCount: 0,
  logoTapTimer: null,
  logoPressTimer: null,
  logoLongPressTriggered: false,
  listings: [],
  myListings: [],
  incomingRequests: [],
  outgoingRequests: [],
  notifications: [],
  notificationsLoaded: false,
  initialNotificationsLoaded: false,
  knownNotificationIds: new Set(),
  activeRequestTab: 'incoming',
  savedMap: new Map(),
  activeView: 'explore',
  editorReturnView: 'my-listings',
  detailReturnView: 'explore',
  ownerProfileReturnView: 'property-detail',
  settingsReturnView: 'explore',
  currentDetailProperty: null,
  viewedOwner: null,
  publicProfileSyncedUid: null,
  profileTab: 'listings',
  authModalMode: 'signin',
  authCooldowns: {
    verifyEmailUntil: 0,
    resetPasswordUntil: 0
  },
  photoResizeSession: null,
  soldModalState: {
    propertyId: '',
    propertyTitle: '',
    ownerId: '',
    sellerName: '',
    role: 'seller',
    buyerId: '',
    requestId: '',
    buyerName: '',
    saleAmount: 0,
    soldDate: '',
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
  dbQueryLimit: DB_QUERY_STEP,
  savedQueryLimit: DB_QUERY_STEP,
  myListingsQueryLimit: DB_QUERY_STEP,
  isLoadingMore: false,
  loadingMoreViews: new Set(),
  theme: {
    mode: safeStorageGet('gharana_theme_mode') || safeStorageGet('aangan_theme_mode') || 'light',
    accent: safeStorageGet('gharana_theme_accent') || safeStorageGet('aangan_theme_accent') || 'sage',
    fontScale: safeStorageGet('gharana_font_scale') || safeStorageGet('aangan_font_scale') || 'standard'
  },
  pwaDeferredPrompt: null,
  pwaInstalled: false,
  formPhotos: [],
  pendingDeleteId: null,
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
    incomingRequests: null,
    outgoingRequests: null,
    verification: null,
    adminVerifications: null,
    adminUsers: null,
    adminProperties: null,
    adminSoldRecords: null,
    adminSentMessages: null,
    adminMessages: null,
    notifications: null,
    propertyComments: null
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

function isUserAdmin() {
  return Boolean(state.user && state.user.emailVerified && isAdminEmail(state.user.email));
}

function requireVerifiedUser(actionText = 'continue') {
  if (!state.user) {
    showToast(`Please sign in to ${actionText}.`);
    openAuthModal('signin');
    return false;
  }
  if (!state.user.emailVerified) {
    showToast('Verify your email via the link in your inbox, then click "I\'ve Verified — Refresh".', 'error');
    updateEmailVerifyBanner();
    safeScrollToTop();
    return false;
  }
  return true;
}

function updateEmailVerifyBanner() {
  const banner = document.getElementById('email-verify-banner');
  if (!banner) return;
  const shouldShow = Boolean(state.user && !state.user.emailVerified);
  banner.classList.toggle('hidden', !shouldShow);
}

function updateNotificationsBadge() {
  const badge = document.getElementById('header-notifications-badge');
  if (!badge) return;
  const unreadAlerts = state.notifications.filter((n) => !n.isRead).length;
  const unreadAdminMsgs = state.adminMessages.filter((m) => !m.isRead).length;
  const unreadCount = unreadAlerts + unreadAdminMsgs;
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
    outgoingRequests: state.outgoingRequests,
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

  const timer = setTimeout(hideSplash, 1150);
  skipBtn?.addEventListener('click', () => {
    clearTimeout(timer);
    hideSplash();
  });
}

// ---------- Friendly Theme Settings (Dedicated Settings Page) ----------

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
    themeMeta.setAttribute('content', state.theme.mode === 'dark' ? '#111311' : '#f8f7f4');
  }

  safeStorageSet('gharana_theme_mode', state.theme.mode);
  safeStorageSet('gharana_theme_accent', state.theme.accent);
  safeStorageSet('gharana_font_scale', state.theme.fontScale);

  updateSettingsPageControls();

  if (persistToFirestore && state.user && state.user.emailVerified && state.profile) {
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

// ---------- Navigation & Views ----------

function switchView(viewName) {
  const prevView = state.activeView;
  if (
    viewName === 'settings' &&
    !['settings', 'verify', 'privacy-policy', 'terms'].includes(prevView)
  ) {
    state.settingsReturnView = prevView || 'explore';
  }
  state.activeView = viewName;
  if (viewName !== 'property-detail') {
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

  safeScrollToTop();
  renderAllViews();
}

function updateHeaderPrimaryAction() {
  const btn = document.getElementById('header-primary-btn');
  if (!btn) return;
  const isSettingsActive = ['settings', 'verify', 'privacy-policy', 'terms'].includes(state.activeView);
  btn.setAttribute('aria-pressed', isSettingsActive ? 'true' : 'false');
  btn.classList.toggle('btn-accent', isSettingsActive);
  btn.classList.toggle('btn-outline', !isSettingsActive);
}

// ---------- Property Card Rendering ----------

function renderTrustLabel(isVerified) {
  if (!isVerified) {
    return `<span class="text-xs text-muted-theme">Standard Host</span>`;
  }
  return `
    <span class="inline-flex items-center gap-1 text-xs font-semibold" style="color: var(--status-verified);">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">
        <path d="M12 2 4 5v6.09c0 5.05 3.41 9.76 8 10.91 4.59-1.15 8-5.86 8-10.91V5l-8-3Z"/>
        <path d="m9 12 2 2 4-4"/>
      </svg>
      Document Verified
    </span>
  `;
}

function renderPropertySkeletonCardsHtml(count = 6, variant = 'grid') {
  return Array.from({ length: count })
    .map(() => {
      if (variant === 'square') {
        return `<div class="aspect-square rounded-lg sm:rounded-xl surface-subtle animate-pulse"></div>`;
      }
      if (variant === 'mini') {
        return `
          <div class="surface-card rounded-xl p-3.5 flex items-center gap-3.5 animate-pulse">
            <div class="w-20 h-20 rounded-xl surface-subtle shrink-0"></div>
            <div class="flex-1 space-y-2 min-w-0">
              <div class="h-2.5 w-20 rounded surface-subtle"></div>
              <div class="h-3.5 w-3/4 rounded surface-subtle"></div>
              <div class="h-2.5 w-1/2 rounded surface-subtle"></div>
              <div class="h-3.5 w-24 rounded surface-subtle"></div>
            </div>
          </div>
        `;
      }
      return `
        <div class="surface-card rounded-xl overflow-hidden flex flex-col animate-pulse">
          <div class="h-40 sm:h-44 surface-subtle"></div>
          <div class="p-3.5 space-y-2.5">
            <div class="h-2.5 w-20 rounded surface-subtle"></div>
            <div class="h-4 w-4/5 rounded surface-subtle"></div>
            <div class="h-3 w-3/5 rounded surface-subtle"></div>
            <div class="pt-2.5 border-t border-hairline flex items-center justify-between">
              <div class="space-y-1.5">
                <div class="h-3.5 w-20 rounded surface-subtle"></div>
                <div class="h-2.5 w-24 rounded surface-subtle"></div>
              </div>
              <div class="h-7 w-14 rounded-lg surface-subtle"></div>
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

function buildPropertyCardHtml(item, options = {}) {
  const isSaved = state.savedMap.has(item.id);
  const coverPhoto = (item.photos && item.photos[0]) || './src/assets/images/listing_city_apartment_1796656292130.jpg';
  const priceText = formatINR(item.price, item.listingType);
  const isListLayout = options.layout === 'list';
  const aiBadge = options.aiBadge ? String(options.aiBadge) : '';
  const aiReason = options.aiReason ? String(options.aiReason) : '';

  if (isListLayout) {
    return `
      <article class="property-card rounded-2xl overflow-hidden flex flex-col sm:flex-row" data-property-id="${escapeHtml(item.id)}">
        <div class="sm:w-64 h-44 sm:h-auto shrink-0 surface-subtle cursor-pointer overflow-hidden" data-action="open-detail" data-id="${escapeHtml(item.id)}">
          <img
            src="${escapeHtml(coverPhoto)}"
            alt="${escapeHtml(item.title)}"
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            class="w-full h-full object-cover"
            onerror="this.style.display='none'"
          />
        </div>
        <div class="flex-1 p-5 flex flex-col justify-between gap-4 min-w-0">
          <div class="flex items-start justify-between gap-4">
            <div class="min-w-0">
              <p class="text-xs text-muted-theme mb-1">
                ${escapeHtml(item.listingType)} &middot; ${escapeHtml(item.category)}${aiBadge ? ` &middot; <span class="font-semibold accent-text">${escapeHtml(aiBadge)}</span>` : ''}
              </p>
              <h3 class="font-display text-lg font-semibold text-primary-theme cursor-pointer hover:underline truncate" data-action="open-detail" data-id="${escapeHtml(item.id)}">
                ${escapeHtml(item.title)}
              </h3>
              <p class="text-xs text-secondary-theme mt-1 truncate">${escapeHtml(item.locality)}, ${escapeHtml(item.city)}</p>
              ${aiReason ? `<p class="text-[11px] accent-text mt-1 truncate">${escapeHtml(aiReason)}</p>` : ''}
            </div>
            <p class="text-lg font-bold text-primary-theme tabular-nums whitespace-nowrap shrink-0">${escapeHtml(priceText)}</p>
          </div>
          <div class="pt-3 border-t border-hairline flex flex-wrap items-center justify-between gap-3">
            <div class="flex flex-wrap items-center gap-2.5 text-xs text-secondary-theme tabular-nums">
              <span>${Number(item.bedrooms)} BHK</span>
              <span aria-hidden="true">&middot;</span>
              <span>${Number(item.areaSqFt).toLocaleString('en-IN')} sq.ft</span>
              <span aria-hidden="true">&middot;</span>
              ${renderTrustLabel(Boolean(item.ownerVerified))}
            </div>
            <div class="flex items-center gap-2">
              <button type="button" data-action="toggle-save" data-id="${escapeHtml(item.id)}" class="btn-outline px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer">
                ${isSaved ? 'Saved ♥' : 'Save ♡'}
              </button>
              <button type="button" data-action="open-detail" data-id="${escapeHtml(item.id)}" class="btn-accent px-4 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer">
                View
              </button>
            </div>
          </div>
        </div>
      </article>
    `;
  }

  return `
    <article class="property-card rounded-xl overflow-hidden flex flex-col" data-property-id="${escapeHtml(item.id)}">
      <div class="aspect-[4/3] surface-subtle cursor-pointer overflow-hidden" data-action="open-detail" data-id="${escapeHtml(item.id)}">
        <img
          src="${escapeHtml(coverPhoto)}"
          alt="${escapeHtml(item.title)}"
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          class="w-full h-full object-cover"
          onerror="this.style.display='none'"
        />
      </div>

      <div class="p-3.5 flex-1 flex flex-col justify-between gap-2.5">
        <div>
          <p class="text-[11px] text-muted-theme mb-0.5 truncate">
            ${escapeHtml(item.listingType)} &middot; ${escapeHtml(item.category)}${aiBadge ? ` &middot; <span class="font-semibold accent-text">${escapeHtml(aiBadge)}</span>` : ''}
          </p>
          <h3 class="font-display text-base font-semibold leading-snug text-primary-theme cursor-pointer hover:underline truncate" data-action="open-detail" data-id="${escapeHtml(item.id)}">
            ${escapeHtml(item.title)}
          </h3>
          <p class="text-xs text-secondary-theme mt-0.5 truncate">${escapeHtml(item.locality)}, ${escapeHtml(item.city)}</p>
          ${aiReason ? `<p class="text-[11px] accent-text mt-1 truncate">${escapeHtml(aiReason)}</p>` : ''}
        </div>

        <div class="pt-2.5 border-t border-hairline flex items-center justify-between gap-2">
          <div class="min-w-0">
            <p class="text-sm font-bold text-primary-theme tabular-nums truncate">${escapeHtml(priceText)}</p>
            <p class="text-[11px] text-muted-theme tabular-nums truncate">
              ${Number(item.bedrooms)} BHK &middot; ${Number(item.areaSqFt).toLocaleString('en-IN')} sq.ft
            </p>
          </div>
          <button
            type="button"
            data-action="toggle-save"
            data-id="${escapeHtml(item.id)}"
            class="px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer ${isSaved ? 'btn-accent' : 'btn-outline'}"
          >
            ${isSaved ? 'Saved ♥' : 'Save ♡'}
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
}

function getExploreDisplayFeed() {
  const source = getActiveExploreListings();
  const ordered = getExploreOrderedListings(source);
  const base = ordered.slice(0, state.visibleCount);
  return {
    source,
    ordered,
    feedItems: [...base, ...state.exploreExtraCycles]
  };
}

function updateExploreStatusText(sourceCount, feedCount) {
  const statsEl = document.getElementById('live-stats-summary');
  const progressEl = document.getElementById('explore-feed-progress');

  if (statsEl) {
    const modeNote = state.exploreMode === 'ai' ? ' · Ranked by your AI activity' : ' · Discovery order';
    statsEl.textContent =
      sourceCount > 0
        ? `${sourceCount} live ${sourceCount === 1 ? 'home' : 'homes'}${modeNote}`
        : '0 live homes';
  }

  if (progressEl) {
    progressEl.textContent =
      feedCount > 0
        ? `Showing ${feedCount} homes · Scroll down for more`
        : 'No homes available yet';
  }
}

function renderExploreAIRecommendations(source) {
  const aiWrap = document.getElementById('explore-ai-recommendations');
  if (!aiWrap) return;

  if (!source || source.length < 2) {
    aiWrap.classList.add('hidden');
    aiWrap.innerHTML = '';
    return;
  }

  const { prefProfile, recommendations } = getAIRecommendations(source, {
    ...getAIActivityContext(),
    limit: 4
  });

  if (!recommendations || recommendations.length === 0) {
    aiWrap.classList.add('hidden');
    aiWrap.innerHTML = '';
    return;
  }

  const subtitle = prefProfile.hasSignals
    ? 'Personalized from your recent views, searches, saves, and requests'
    : 'Smart picks for you — browse, search, or save homes to personalize';

  aiWrap.classList.remove('hidden');
  aiWrap.innerHTML = `
    <div class="surface-card rounded-2xl p-4 sm:p-5 space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p class="text-[11px] font-semibold uppercase tracking-wide accent-text">AI Activity Recommendation</p>
          <h3 class="font-display text-xl font-semibold text-primary-theme">Recommended For You</h3>
          <p class="text-xs text-secondary-theme mt-0.5">${escapeHtml(subtitle)}</p>
        </div>
        <button type="button" data-nav="search" class="btn-outline px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer">
          AI Search →
        </button>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        ${recommendations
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

  aiWrap.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.getAttribute('data-nav')));
  });
}

function renderExploreView() {
  const container = document.getElementById('explore-listings-container');
  const aiWrap = document.getElementById('explore-ai-recommendations');
  const statsEl = document.getElementById('live-stats-summary');
  const progressEl = document.getElementById('explore-feed-progress');
  updateExploreModeButtons();
  if (!container) return;

  container.className = 'mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4';

  if (!state.initialListingsLoaded) {
    if (statsEl) statsEl.textContent = 'Loading properties...';
    if (progressEl) progressEl.textContent = 'Fetching initial properties...';
    aiWrap?.classList.add('hidden');
    container.innerHTML = renderPropertySkeletonCardsHtml(EXPLORE_PAGE_STEP, 'grid');
    return;
  }

  const { source, feedItems } = getExploreDisplayFeed();
  updateExploreStatusText(source.length, feedItems.length);

  if (feedItems.length === 0) {
    aiWrap?.classList.add('hidden');
    container.innerHTML = `
      <div class="col-span-full surface-card rounded-2xl p-10 text-center">
        <p class="font-display text-xl font-semibold text-primary-theme mb-2">No properties listed yet</p>
        <p class="text-sm text-secondary-theme mb-5">Upload the first property with up to 5 photos.</p>
        <button type="button" id="explore-empty-upload-btn" class="btn-accent px-5 py-2.5 rounded-xl text-sm font-semibold cursor-pointer">
          + Upload Property
        </button>
      </div>
    `;
    document.getElementById('explore-empty-upload-btn')?.addEventListener('click', () => openPropertyEditorPage(null, 'explore'));
    return;
  }

  renderExploreAIRecommendations(source);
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
      state.visibleCount += EXPLORE_PAGE_STEP;
      state.dbQueryLimit = Math.min(200, state.dbQueryLimit + DB_QUERY_STEP);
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
            <p class="text-[11px] font-semibold uppercase tracking-wide accent-text">AI Keyword Recommendations</p>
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
    container.innerHTML = `<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">${renderPropertySkeletonCardsHtml(VIEW_BATCH_SIZE, 'mini')}</div>`;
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
      const cover =
        (fullItem?.photos && fullItem.photos[0]) ||
        saved.coverPhoto ||
        './src/assets/images/listing_city_apartment_1796656292130.jpg';
      const bhkText = fullItem?.bedrooms ? ` · ${fullItem.bedrooms} BHK` : '';
      const locationText = locality ? `${locality}, ${city}` : city;

      return `
        <article class="surface-card rounded-xl p-3 flex items-center gap-3.5 transition-colors">
          <div class="w-20 h-20 rounded-xl overflow-hidden surface-subtle shrink-0 cursor-pointer" data-action="open-detail" data-id="${escapeHtml(saved.propertyId)}">
            <img src="${escapeHtml(cover)}" alt="${escapeHtml(title)}" loading="lazy" decoding="async" referrerPolicy="no-referrer" class="w-full h-full object-cover" />
          </div>

          <div class="flex-1 min-w-0 cursor-pointer" data-action="open-detail" data-id="${escapeHtml(saved.propertyId)}">
            <p class="text-[11px] text-muted-theme truncate">
              ${escapeHtml(listingType)}${escapeHtml(bhkText)}
            </p>
            <h3 class="font-display text-sm font-semibold text-primary-theme truncate hover:underline mt-0.5">
              ${escapeHtml(title)}
            </h3>
            <p class="text-xs text-secondary-theme truncate mt-0.5">${escapeHtml(locationText)}</p>
            <p class="text-sm font-bold text-primary-theme tabular-nums mt-1">
              ${escapeHtml(formatINR(price, listingType))}
            </p>
          </div>

          <div class="shrink-0 flex flex-col items-end justify-center">
            <button type="button" data-action="toggle-save" data-id="${escapeHtml(saved.propertyId)}" aria-label="Remove from saved" class="btn-outline px-2.5 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer">
              Remove
            </button>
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

  container.innerHTML = `<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">${cardsHtml}${footerHtml}</div>`;
  document.getElementById('saved-load-more-btn')?.addEventListener('click', loadMoreSavedProperties);
}

function renderMyListingsView() {
  const container = document.getElementById('my-listings-container');
  const subtitleEl = document.getElementById('my-listings-subtitle');
  if (subtitleEl) {
    subtitleEl.textContent = state.user
      ? `${state.myListings.length} published ${state.myListings.length === 1 ? 'property' : 'properties'}`
      : 'Manage your published properties';
  }
  if (!container) return;

  if (!state.user) {
    container.innerHTML = `
      <div class="surface-card rounded-2xl p-10 text-center max-w-xl mx-auto">
        <h3 class="font-display text-2xl font-semibold text-primary-theme mb-2">No properties listed yet</h3>
        <p class="text-sm text-secondary-theme mb-6">Sign in with email or Google to list your apartments, villas, or PGs with up to 5 resized photos.</p>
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

  if (!state.myListingsLoaded && state.user.emailVerified) {
    container.innerHTML = `<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">${renderPropertySkeletonCardsHtml(VIEW_BATCH_SIZE, 'mini')}</div>`;
    return;
  }

  if (state.myListings.length === 0) {
    container.innerHTML = `
      <div class="surface-card rounded-2xl p-10 text-center max-w-xl mx-auto">
        <h3 class="font-display text-2xl font-semibold text-primary-theme mb-2">No property listed yet</h3>
        <p class="text-sm text-secondary-theme mb-6">You don't have any active listings. Upload your first property with up to 5 photos.</p>
        <button type="button" id="mylist-empty-post-btn" class="btn-accent px-6 py-2.5 rounded-xl text-sm font-semibold cursor-pointer">
          + Upload Property
        </button>
      </div>
    `;
    document.getElementById('mylist-empty-post-btn')?.addEventListener('click', () => openPropertyEditorPage(null, 'my-listings'));
    return;
  }

  const visibleListings = state.myListings.slice(0, state.myListingsVisibleCount);
  const hasMoreInDb = state.myListings.length >= state.myListingsQueryLimit && state.myListingsQueryLimit < 200;
  const footerHtml = renderLoadMoreFooterHtml({
    shownCount: visibleListings.length,
    totalCount: state.myListings.length,
    hasMoreInDb,
    isLoading: state.loadingMoreViews.has('my-listings'),
    btnId: 'mylist-load-more-btn',
    entityLabel: 'listings'
  });

  container.innerHTML = `
    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
      ${visibleListings
        .map((item) => {
          const cover = (item.photos && item.photos[0]) || './src/assets/images/listing_city_apartment_1796656292130.jpg';
          const isPendingDelete = state.pendingDeleteId === item.id;
          return `
            <article class="surface-card rounded-xl p-3.5 flex flex-col justify-between gap-3">
              <div class="flex items-center gap-3.5 min-w-0">
                <div class="w-20 h-20 rounded-xl overflow-hidden surface-subtle shrink-0 cursor-pointer" data-action="open-detail" data-id="${escapeHtml(item.id)}">
                  <img src="${escapeHtml(cover)}" alt="${escapeHtml(item.title)}" loading="lazy" decoding="async" referrerPolicy="no-referrer" class="w-full h-full object-cover" />
                </div>

                <div class="flex-1 min-w-0">
                  <p class="text-[11px] text-muted-theme truncate">
                    ${escapeHtml(item.listingType)} &middot; ${escapeHtml(item.category)} &middot; ${(item.photos || []).length}/5
                  </p>
                  <h3 class="font-display text-sm font-semibold text-primary-theme mt-0.5 cursor-pointer hover:underline truncate" data-action="open-detail" data-id="${escapeHtml(item.id)}">
                    ${escapeHtml(item.title)}
                  </h3>
                  <p class="text-xs text-secondary-theme mt-0.5 truncate">${escapeHtml(item.locality)}, ${escapeHtml(item.city)}</p>
                  <div class="flex items-center gap-2 mt-1">
                    <p class="text-sm font-bold text-primary-theme tabular-nums">${escapeHtml(formatINR(item.price, item.listingType))}</p>
                    ${
                      item.status === 'Sold' && item.saleVerified
                        ? `<span class="text-[10px] font-semibold" style="color: var(--status-verified);">Sale Verified ✓</span>`
                        : item.status === 'Sold'
                          ? `<span class="text-[10px] font-semibold" style="color: var(--status-pending);">Admin Verify Pending</span>`
                          : ''
                    }
                  </div>
                </div>
              </div>

              <div class="pt-2.5 border-t border-hairline flex items-center justify-between gap-2 flex-wrap">
                <select id="status-${escapeHtml(item.id)}" aria-label="Availability status" data-action="change-status" data-id="${escapeHtml(item.id)}" class="input-field rounded-lg px-2 py-1 text-[11px] font-medium">
                  <option value="Available" ${item.status === 'Available' ? 'selected' : ''}>Available</option>
                  <option value="Booked" ${item.status === 'Booked' ? 'selected' : ''}>Booked</option>
                  <option value="Sold" ${item.status === 'Sold' ? 'selected' : ''}>Sold</option>
                </select>

                <div class="flex items-center gap-1.5 flex-wrap">
                  ${
                    item.status === 'Sold' || item.status === 'Booked'
                      ? `
                        <button type="button" data-action="open-sold-docs" data-id="${escapeHtml(item.id)}" class="btn-outline px-2.5 py-1 rounded-lg text-[11px] font-semibold accent-text cursor-pointer">
                          ${item.status === 'Sold' ? 'Sale Docs' : 'Closing Docs'}
                        </button>
                      `
                      : ''
                  }
                  <button type="button" data-action="edit-listing" data-id="${escapeHtml(item.id)}" class="btn-outline px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer">
                    Edit
                  </button>
                  ${
                    isPendingDelete
                      ? `
                        <button type="button" data-action="confirm-delete" data-id="${escapeHtml(item.id)}" class="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-white cursor-pointer" style="background-color: var(--status-danger);">
                          Confirm
                        </button>
                        <button type="button" data-action="cancel-delete" class="btn-outline px-2 py-1 rounded-lg text-[11px] font-semibold cursor-pointer">
                          Cancel
                        </button>
                      `
                      : `
                        <button type="button" data-action="ask-delete" data-id="${escapeHtml(item.id)}" class="btn-outline px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer" style="color: var(--status-danger);">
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
  `;
  document.getElementById('mylist-load-more-btn')?.addEventListener('click', loadMoreMyListings);
}

function renderVerifyView() {
  const container = document.getElementById('verify-content');
  if (!container) return;

  if (!state.user) {
    container.innerHTML = `
      <div class="surface-card rounded-2xl p-10 text-center max-w-xl mx-auto">
        <h3 class="font-display text-2xl font-semibold text-primary-theme mb-2">Sign in to verify your identity</h3>
        <p class="text-sm text-secondary-theme mb-6">
          Upload an identity document or property deed in compressed Base64 format to earn the Document Verified trust status on your profile and listings.
        </p>
        <button type="button" id="verify-signin-btn" class="btn-accent px-6 py-3 rounded-xl text-sm font-semibold cursor-pointer">
          Sign In
        </button>
      </div>
    `;
    document.getElementById('verify-signin-btn')?.addEventListener('click', handleSignInClick);
    return;
  }

  const p = state.profile || { verificationStatus: 'unverified' };
  const vr = state.verificationRequest;
  const vStatus = p.verificationStatus || 'unverified';

  let trustBannerStyle = 'color: var(--text-secondary);';
  let trustHeading = 'Identity Not Verified Yet';
  let trustDesc = 'Upload a government ID or property deed to earn the Document Verified trust indicator across all your property listings.';

  if (vStatus === 'pending') {
    trustBannerStyle = 'color: var(--status-pending);';
    trustHeading = 'Verification Under Review';
    trustDesc = 'Your trust document has been securely saved and is awaiting verification review.';
  } else if (vStatus === 'verified') {
    trustBannerStyle = 'color: var(--status-verified);';
    trustHeading = 'Document Verified Account';
    trustDesc = 'Your trust verification is active. All your property listings display the Document Verified label.';
  } else if (vStatus === 'rejected') {
    trustBannerStyle = 'color: var(--status-danger);';
    trustHeading = 'Document Needs Re-Submission';
    trustDesc = vr?.reviewNote ? `Review note: ${vr.reviewNote}` : 'Please upload a clearer photo of your document.';
  }

  const adminSectionHtml = isUserAdmin() ? renderAdminReviewSectionHtml() : '';

  container.innerHTML = `
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-8">
      <!-- Trust Status & Submitted Document -->
      <div class="lg:col-span-5 space-y-6">
        <div class="surface-card rounded-2xl p-6 sm:p-7">
          <p class="text-xs font-semibold text-muted-theme mb-1">Current Trust Status</p>
          <h3 class="font-display text-2xl font-semibold" style="${trustBannerStyle}">${escapeHtml(trustHeading)}</h3>
          <p class="text-sm text-secondary-theme mt-3 leading-relaxed">${escapeHtml(trustDesc)}</p>

          ${
            vr && vr.docImageBase64
              ? `
                <div class="mt-6 surface-subtle rounded-xl p-4">
                  <div class="flex items-center justify-between text-xs mb-2.5">
                    <span class="font-semibold text-primary-theme">${escapeHtml(vr.docType)} · ${escapeHtml(vr.docNumberMasked)}</span>
                    <span class="font-semibold" style="${trustBannerStyle}">${escapeHtml(vr.status)}</span>
                  </div>
                  <img src="${escapeHtml(vr.docImageBase64)}" alt="Submitted trust document" class="w-full h-44 object-cover rounded-lg bg-white" />
                </div>
              `
              : ''
          }
        </div>

        <div class="surface-subtle rounded-2xl p-5 text-xs text-secondary-theme space-y-2">
          <p class="font-semibold text-primary-theme">Why verify your document?</p>
          <p>1. Your submitted document is stored privately and only visible to you and the trust desk.</p>
          <p>2. Verified owners gain the Document Verified trust label on every property card.</p>
        </div>
      </div>

      <!-- Submission Form -->
      <div class="lg:col-span-7 surface-card rounded-2xl p-6 sm:p-7">
        <h3 class="font-display text-xl font-semibold text-primary-theme mb-1">Submit Verification Document</h3>
        <p class="text-xs text-muted-theme mb-6">Images are compressed automatically into lightweight Base64 JPEG.</p>

        ${
          vStatus === 'verified'
            ? `
              <div class="surface-subtle rounded-xl p-5 text-sm text-secondary-theme">
                Your identity document has been verified. All your current and future listings automatically show as Document Verified.
              </div>
            `
            : `
              <form id="verification-form" class="space-y-5">
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label for="verify-doc-type" class="block text-xs font-semibold text-secondary-theme mb-1.5">Document Type</label>
                    <select id="verify-doc-type" class="input-field w-full rounded-xl px-3.5 py-2.5 text-sm">
                      <option value="Aadhaar Card" ${vr?.docType === 'Aadhaar Card' ? 'selected' : ''}>Aadhaar Card</option>
                      <option value="PAN Card" ${vr?.docType === 'PAN Card' ? 'selected' : ''}>PAN Card</option>
                      <option value="Passport" ${vr?.docType === 'Passport' ? 'selected' : ''}>Passport</option>
                      <option value="Driving License" ${vr?.docType === 'Driving License' ? 'selected' : ''}>Driving License</option>
                      <option value="Property Deed" ${vr?.docType === 'Property Deed' ? 'selected' : ''}>Property Ownership Deed</option>
                    </select>
                  </div>

                  <div>
                    <label for="verify-doc-num" class="block text-xs font-semibold text-secondary-theme mb-1.5">Document Last 4 Digits / Ref</label>
                    <input id="verify-doc-num" type="text" required minlength="4" maxlength="32" placeholder="e.g., XXXX-4829" value="${escapeHtml(vr?.docNumberMasked || '')}" class="input-field w-full rounded-xl px-4 py-2.5 text-sm tabular-nums" />
                  </div>
                </div>

                <div>
                  <label for="verify-doc-file" class="block text-xs font-semibold text-secondary-theme mb-1.5">Upload Document Photo (Base64)</label>
                  <input id="verify-doc-file" type="file" accept="image/*" ${vr?.docImageBase64 ? '' : 'required'} class="input-field w-full rounded-xl px-3 py-2.5 text-xs" />
                  <div id="verify-doc-preview" class="mt-3"></div>
                </div>

                <div class="pt-2 flex justify-end">
                  <button type="submit" class="btn-accent px-6 py-2.5 rounded-xl text-sm font-semibold cursor-pointer">
                    ${vStatus === 'pending' ? 'Update Submitted Document' : 'Submit for Trust Verification'}
                  </button>
                </div>
              </form>
            `
        }
      </div>
    </div>

    ${adminSectionHtml}
  `;

  document.getElementById('verification-form')?.addEventListener('submit', handleVerificationSubmit);
  document.getElementById('verify-doc-file')?.addEventListener('change', handleVerificationFilePreview);
}

function renderProfileView() {
  const container = document.getElementById('profile-content');
  if (!container) return;

  if (!state.user) {
    container.innerHTML = `
      <div class="surface-card rounded-2xl p-10 text-center max-w-xl mx-auto">
        <h3 class="font-display text-2xl font-semibold text-primary-theme mb-2">Connect your profile</h3>
        <p class="text-sm text-secondary-theme mb-6">
          Sign in with email or Google to view your profile, save favorite properties, and publish listings.
        </p>
        <button type="button" id="profile-signin-btn" class="btn-accent px-6 py-3 rounded-xl text-sm font-semibold cursor-pointer">
          Sign In
        </button>
      </div>
    `;
    document.getElementById('profile-signin-btn')?.addEventListener('click', handleSignInClick);
    return;
  }

  const p = state.profile || {
    displayName: state.user.displayName || 'Gharana Member',
    email: state.user.email || '',
    phone: '',
    city: '',
    role: 'Seeker',
    bio: '',
    avatarBase64: '',
    verificationStatus: 'unverified'
  };

  const vStatus = p.verificationStatus || 'unverified';
  const isVerified = vStatus === 'verified';
  const trustSummary = isVerified
    ? 'Verified Member'
    : vStatus === 'pending'
      ? 'Verification Pending'
      : vStatus === 'rejected'
        ? 'Verification Rejected'
        : 'Unverified';

  const roleLabel =
    p.role === 'Owner'
      ? 'Property Owner'
      : p.role === 'Broker'
        ? 'Agent / Broker'
        : 'Home Seeker';

  const avatarHtml = p.avatarBase64
    ? `<img src="${escapeHtml(p.avatarBase64)}" alt="${escapeHtml(p.displayName)}" class="w-20 h-20 sm:w-28 sm:h-28 rounded-full object-cover shrink-0 border-2 border-hairline p-0.5" />`
    : `<div class="w-20 h-20 sm:w-28 sm:h-28 rounded-full accent-soft-bg flex items-center justify-center font-display text-2xl sm:text-3xl font-semibold shrink-0 border-2 border-hairline">${escapeHtml(getInitials(p.displayName))}</div>`;

  const verifiedTickHtml = isVerified
    ? `<svg class="w-4 h-4 shrink-0 accent-text" viewBox="0 0 24 24" fill="currentColor" aria-label="Verified"><path d="M12 2l2.39 2.09 3.12-.36.93 3 2.75 1.56-.92 3 .92 3-2.75 1.56-.93 3-3.12-.36L12 22l-2.39-2.09-3.12.36-.93-3-2.75-1.56.92-3-.92-3 2.75-1.56.93-3 3.12.36L12 2zm-1.1 13.4l5.2-5.2-1.4-1.4-3.8 3.8-1.7-1.7-1.4 1.4 3.1 3.1z"/></svg>`
    : '';

  const totalRequests = state.incomingRequests.length + state.outgoingRequests.length;
  const activeTab = state.profileTab === 'saved' ? 'saved' : 'listings';
  const liveById = new Map(state.listings.map((item) => [item.id, item]));

  let gridContentHtml = '';
  if (activeTab === 'listings') {
    if (!state.myListingsLoaded) {
      gridContentHtml = `<div class="grid grid-cols-3 gap-1.5 sm:gap-3 mt-4">${renderPropertySkeletonCardsHtml(VIEW_BATCH_SIZE, 'square')}</div>`;
    } else if (state.myListings.length === 0) {
      gridContentHtml = `
        <div class="surface-card rounded-2xl p-8 text-center max-w-md mx-auto mt-6">
          <h4 class="font-display text-lg font-semibold text-primary-theme mb-1.5">No property listed yet</h4>
          <p class="text-xs text-secondary-theme mb-5">Upload your first property to showcase it on your profile and in Explore.</p>
          <button type="button" id="profile-empty-post-btn" class="btn-accent px-5 py-2.5 rounded-xl text-xs font-semibold cursor-pointer">
            + Upload Property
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
          <p class="text-xs font-medium text-secondary-theme tabular-nums">${state.myListings.length} ${state.myListings.length === 1 ? 'listing' : 'listings'}</p>
          <div class="flex items-center gap-2">
            <button type="button" data-nav="my-listings" class="btn-outline px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer">
              Manage
            </button>
            <button type="button" id="profile-upload-btn" class="btn-accent px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer">
              + Upload
            </button>
          </div>
        </div>
        <div class="grid grid-cols-3 gap-1.5 sm:gap-3 mt-3">
          ${visibleListings
            .map((item) => {
              const cover = (item.photos && item.photos[0]) || './src/assets/images/listing_city_apartment_1796656292130.jpg';
              const statusTag =
                item.status && item.status !== 'Available'
                  ? `<span class="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/70 text-white text-[10px] font-semibold">${escapeHtml(item.status)}</span>`
                  : '';
              return `
                <div class="group relative aspect-square rounded-lg sm:rounded-xl overflow-hidden surface-subtle cursor-pointer" data-action="open-detail" data-id="${escapeHtml(item.id)}" data-return-view="profile">
                  <img src="${escapeHtml(cover)}" alt="${escapeHtml(item.title)}" loading="lazy" decoding="async" referrerPolicy="no-referrer" class="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105" />
                  ${statusTag}
                  <div class="absolute inset-x-0 bottom-0 p-2 sm:p-2.5 bg-gradient-to-t from-black/80 via-black/35 to-transparent text-white">
                    <p class="text-[11px] sm:text-xs font-bold tabular-nums leading-tight">${escapeHtml(formatINR(item.price, item.listingType))}</p>
                    <p class="text-[10px] sm:text-[11px] text-white/90 truncate hidden sm:block">${escapeHtml(item.title)}</p>
                  </div>
                </div>
              `;
            })
            .join('')}
          ${footerHtml}
        </div>
      `;
    }
  } else {
    pruneStaleSavedProperties();
    const savedList = Array.from(state.savedMap.values()).filter(
      (s) => !state.deletedPropertyIds.has(s.propertyId)
    );
    if (!state.savedLoaded) {
      gridContentHtml = `<div class="grid grid-cols-3 gap-1.5 sm:gap-3 mt-4">${renderPropertySkeletonCardsHtml(VIEW_BATCH_SIZE, 'square')}</div>`;
    } else if (savedList.length === 0) {
      gridContentHtml = `
        <div class="surface-card rounded-2xl p-8 text-center max-w-md mx-auto mt-6">
          <h4 class="font-display text-lg font-semibold text-primary-theme mb-1.5">No saved homes yet</h4>
          <p class="text-xs text-secondary-theme mb-5">Save homes while browsing Explore or Search to see them here.</p>
          <button type="button" data-nav="explore" class="btn-accent px-5 py-2.5 rounded-xl text-xs font-semibold cursor-pointer">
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
          <p class="text-xs font-medium text-secondary-theme tabular-nums">${savedList.length} saved ${savedList.length === 1 ? 'home' : 'homes'}</p>
          <button type="button" data-nav="saved" class="btn-outline px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer">
            View All Saved
          </button>
        </div>
        <div class="grid grid-cols-3 gap-1.5 sm:gap-3 mt-3">
          ${visibleSaved
            .map((saved) => {
              const fullItem = liveById.get(saved.propertyId);
              const title = fullItem?.title || saved.title || 'Saved Property';
              const listingType = fullItem?.listingType || saved.listingType || 'Rent';
              const price = fullItem?.price ?? saved.price ?? 0;
              const cover =
                (fullItem?.photos && fullItem.photos[0]) ||
                saved.coverPhoto ||
                './src/assets/images/listing_city_apartment_1796656292130.jpg';
              return `
                <div class="group relative aspect-square rounded-lg sm:rounded-xl overflow-hidden surface-subtle cursor-pointer" data-action="open-detail" data-id="${escapeHtml(saved.propertyId)}" data-return-view="profile">
                  <img src="${escapeHtml(cover)}" alt="${escapeHtml(title)}" loading="lazy" decoding="async" referrerPolicy="no-referrer" class="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105" />
                  <button type="button" data-action="toggle-save" data-id="${escapeHtml(saved.propertyId)}" title="Remove from saved" aria-label="Remove from saved" class="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/55 text-white text-[11px] flex items-center justify-center hover:bg-black/75 cursor-pointer">
                    ♥
                  </button>
                  <div class="absolute inset-x-0 bottom-0 p-2 sm:p-2.5 bg-gradient-to-t from-black/80 via-black/35 to-transparent text-white">
                    <p class="text-[11px] sm:text-xs font-bold tabular-nums leading-tight">${escapeHtml(formatINR(price, listingType))}</p>
                    <p class="text-[10px] sm:text-[11px] text-white/90 truncate hidden sm:block">${escapeHtml(title)}</p>
                  </div>
                </div>
              `;
            })
            .join('')}
          ${footerHtml}
        </div>
      `;
    }
  }

  container.innerHTML = `
    <div>
      <!-- Instagram-style Header -->
      <div class="surface-card rounded-2xl p-5 sm:p-8">
        <div class="flex flex-col sm:flex-row sm:items-start gap-5 sm:gap-10">
          <div class="flex items-center gap-4 sm:block">
            ${avatarHtml}
            <div class="sm:hidden min-w-0 flex-1">
              <div class="flex items-center gap-1.5">
                <h3 class="font-display text-xl font-semibold text-primary-theme truncate">${escapeHtml(p.displayName)}</h3>
                ${verifiedTickHtml}
              </div>
              <p class="text-xs text-secondary-theme mt-0.5 truncate">${escapeHtml(roleLabel)}${p.city ? ' &middot; ' + escapeHtml(p.city) : ''}</p>
            </div>
          </div>

          <div class="flex-1 min-w-0">
            <!-- Name + Edit Profile Row -->
            <div class="flex flex-wrap items-center justify-between sm:justify-start gap-2.5 sm:gap-4">
              <div class="hidden sm:flex items-center gap-1.5 min-w-0">
                <h3 class="font-display text-2xl font-semibold text-primary-theme truncate">${escapeHtml(p.displayName)}</h3>
                ${verifiedTickHtml}
              </div>
              <button type="button" data-nav="profile-edit" class="btn-outline w-full sm:w-auto px-4 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer">
                Edit Profile
              </button>
            </div>

            <!-- Instagram Stats Row -->
            <div class="grid grid-cols-3 sm:flex sm:items-center gap-3 sm:gap-9 mt-4 sm:mt-5 py-3 sm:py-0 border-y sm:border-y-0 border-hairline">
              <button type="button" data-profile-tab="listings" class="text-center sm:text-left cursor-pointer">
                <span class="block sm:inline font-bold text-base text-primary-theme tabular-nums">${state.myListings.length}</span>
                <span class="text-xs sm:text-sm text-secondary-theme">listings</span>
              </button>
              <button type="button" data-profile-tab="saved" class="text-center sm:text-left cursor-pointer">
                <span class="block sm:inline font-bold text-base text-primary-theme tabular-nums">${state.savedMap.size}</span>
                <span class="text-xs sm:text-sm text-secondary-theme">saved</span>
              </button>
              <div class="text-center sm:text-left">
                <span class="block sm:inline font-bold text-base text-primary-theme tabular-nums">${totalRequests}</span>
                <span class="text-xs sm:text-sm text-secondary-theme">requests</span>
              </div>
            </div>

            <!-- Bio Block -->
            <div class="mt-4 space-y-1">
              <p class="text-xs font-semibold text-primary-theme">
                ${escapeHtml(roleLabel)}${p.city ? ' &middot; ' + escapeHtml(p.city) : ''} &middot; <span class="accent-text">${escapeHtml(trustSummary)}</span>
              </p>
              <p class="text-sm text-secondary-theme leading-relaxed max-w-xl">
                ${escapeHtml(p.bio || 'No bio added yet. Tap Edit Profile to introduce yourself to hosts or seekers.')}
              </p>
              <p class="text-xs text-muted-theme pt-0.5 flex flex-wrap items-center gap-x-4 gap-y-1">
                <span>${escapeHtml(p.email)}</span>
                ${p.phone ? `<span class="tabular-nums">${escapeHtml(p.phone)}</span>` : ''}
              </p>
            </div>
          </div>
        </div>
      </div>

      <!-- Instagram-style Symmetrical Listings & Saved Tabs -->
      <div class="mt-6 grid grid-cols-2 border-b border-hairline">
        <button
          type="button"
          data-profile-tab="listings"
          class="flex items-center justify-center gap-2 py-3 text-xs font-semibold tracking-wider uppercase cursor-pointer -mb-px border-b-2 transition-colors ${
            activeTab === 'listings'
              ? 'border-[var(--text-primary)] text-primary-theme'
              : 'border-transparent text-muted-theme hover:text-primary-theme'
          }"
        >
          <svg class="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <rect x="3" y="3" width="7" height="7" /><rect x="14" y="3" width="7" height="7" />
            <rect x="3" y="14" width="7" height="7" /><rect x="14" y="14" width="7" height="7" />
          </svg>
          <span>Listings (${state.myListings.length})</span>
        </button>

        <button
          type="button"
          data-profile-tab="saved"
          class="flex items-center justify-center gap-2 py-3 text-xs font-semibold tracking-wider uppercase cursor-pointer -mb-px border-b-2 transition-colors ${
            activeTab === 'saved'
              ? 'border-[var(--text-primary)] text-primary-theme'
              : 'border-transparent text-muted-theme hover:text-primary-theme'
          }"
        >
          <svg class="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
          </svg>
          <span>Saved (${state.savedMap.size})</span>
        </button>
      </div>

      ${gridContentHtml}
    </div>
  `;

  document.getElementById('profile-empty-post-btn')?.addEventListener('click', () => openPropertyEditorPage(null, 'profile'));
  document.getElementById('profile-upload-btn')?.addEventListener('click', () => openPropertyEditorPage(null, 'profile'));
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

  const avatarHtml = p.avatarBase64
    ? `<img src="${escapeHtml(p.avatarBase64)}" alt="${escapeHtml(p.displayName)}" class="w-16 h-16 rounded-2xl object-cover" />`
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
              <option value="Owner" ${p.role === 'Owner' ? 'selected' : ''}>Property Owner</option>
              <option value="Broker" ${p.role === 'Broker' ? 'selected' : ''}>Verified Agent / Broker</option>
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
  const reqSummaryEl = document.getElementById('settings-requests-summary');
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
      const avatarHtml = state.profile?.avatarBase64
        ? `<img src="${escapeHtml(state.profile.avatarBase64)}" alt="${escapeHtml(displayName)}" class="w-10 h-10 rounded-full object-cover shrink-0 border border-hairline" />`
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

  if (reqSummaryEl) {
    reqSummaryEl.textContent = state.user
      ? `${state.incomingRequests.length} incoming · ${state.outgoingRequests.length} outgoing`
      : 'Incoming & outgoing property visits';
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

  if (!state.user) {
    statusEl.textContent = 'Sign in to verify Aadhaar, PAN, Passport, or Deed';
    statusEl.style.color = 'var(--text-muted)';
    return;
  }

  const vStatus = state.profile?.verificationStatus || 'unverified';
  if (vStatus === 'verified') {
    statusEl.textContent = 'Verified — Trust badge active on your listings';
    statusEl.style.color = 'var(--status-verified)';
  } else if (vStatus === 'pending') {
    statusEl.textContent = 'Under review — Tap to view submitted document';
    statusEl.style.color = 'var(--status-pending)';
  } else if (vStatus === 'rejected') {
    statusEl.textContent = 'Needs re-submission — Tap to upload clearer scan';
    statusEl.style.color = 'var(--status-danger)';
  } else {
    statusEl.textContent = 'Not verified yet — Submit ID or property deed';
    statusEl.style.color = 'var(--text-muted)';
  }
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

function renderRequestsView() {
  const container = document.getElementById('requests-content');
  const navCount = document.getElementById('nav-requests-count');
  const incomingBadge = document.getElementById('incoming-count-badge');
  const outgoingBadge = document.getElementById('outgoing-count-badge');

  const totalCount = state.incomingRequests.length + state.outgoingRequests.length;
  if (navCount) navCount.textContent = String(totalCount);
  if (incomingBadge) incomingBadge.textContent = String(state.incomingRequests.length);
  if (outgoingBadge) outgoingBadge.textContent = String(state.outgoingRequests.length);

  document.querySelectorAll('.request-tab-btn').forEach((btn) => {
    const active = btn.getAttribute('data-request-tab') === state.activeRequestTab;
    btn.classList.toggle('btn-accent', active);
    btn.classList.toggle('text-secondary-theme', !active);
  });

  if (!container) return;

  if (!state.user) {
    container.innerHTML = `
      <div class="surface-card rounded-2xl p-10 text-center max-w-xl mx-auto">
        <h3 class="font-display text-2xl font-semibold text-primary-theme mb-2">Sign in to view visit requests</h3>
        <p class="text-sm text-secondary-theme mb-6">
          Track incoming visit inquiries for your listings and outgoing requests you have sent to property owners in real time.
        </p>
        <button type="button" id="requests-signin-btn" class="btn-accent px-6 py-2.5 rounded-xl text-sm font-semibold cursor-pointer">
          Sign In
        </button>
      </div>
    `;
    document.getElementById('requests-signin-btn')?.addEventListener('click', handleSignInClick);
    return;
  }

  const isIncoming = state.activeRequestTab === 'incoming';
  const rows = (isIncoming ? state.incomingRequests : state.outgoingRequests).filter(
    (r) => !state.deletedPropertyIds.has(r.propertyId)
  );

  if (rows.length === 0) {
    container.innerHTML = `
      <div class="surface-card rounded-2xl p-10 text-center max-w-xl mx-auto">
        <h3 class="font-display text-2xl font-semibold text-primary-theme mb-2">
          ${isIncoming ? 'No incoming requests yet' : 'No outgoing requests yet'}
        </h3>
        <p class="text-sm text-secondary-theme mb-6">
          ${
            isIncoming
              ? 'When seekers request a visit or contact on your published properties, their inquiries appear here live.'
              : 'Open any live property in Explore and submit a visit request to track owner responses here.'
          }
        </p>
        <button type="button" data-nav="explore" class="btn-accent px-5 py-2.5 rounded-xl text-sm font-semibold cursor-pointer">
          Explore Properties
        </button>
      </div>
    `;
    container.querySelectorAll('[data-nav]').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.getAttribute('data-nav')));
    });
    return;
  }

  container.innerHTML = `
    <div class="space-y-4">
      ${rows
        .map((req) => {
          const thumb = req.propertyPhoto || './src/assets/images/listing_city_apartment_1796656292130.jpg';
          let statusColor = 'var(--status-pending)';
          if (req.status === 'Accepted' || req.status === 'Completed') {
            statusColor = 'var(--status-verified)';
          } else if (req.status === 'Declined') {
            statusColor = 'var(--status-danger)';
          }

          if (isIncoming) {
            return `
              <article class="surface-card rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row gap-5">
                <div class="w-full sm:w-36 h-32 sm:h-auto rounded-xl overflow-hidden surface-subtle shrink-0 cursor-pointer" data-action="open-detail" data-id="${escapeHtml(req.propertyId)}">
                  <img src="${escapeHtml(thumb)}" alt="${escapeHtml(req.propertyTitle)}" referrerPolicy="no-referrer" class="w-full h-full object-cover" />
                </div>
                <div class="flex-1 flex flex-col justify-between gap-3 min-w-0">
                  <div>
                    <div class="flex flex-wrap items-center justify-between gap-2">
                      <p class="text-xs text-muted-theme">
                        ${escapeHtml(req.propertyCity)} &middot; ${escapeHtml(formatRequestTime(req.createdAt))}
                      </p>
                      <span class="text-xs font-semibold" style="color: ${statusColor};">${escapeHtml(req.status)}</span>
                    </div>
                    <h3 class="font-display text-lg font-semibold text-primary-theme mt-0.5 cursor-pointer hover:underline truncate" data-action="open-detail" data-id="${escapeHtml(req.propertyId)}">
                      ${escapeHtml(req.propertyTitle)}
                    </h3>
                    <p class="text-xs text-secondary-theme mt-1">
                      From
                      <button
                        type="button"
                        data-action="open-owner-profile"
                        data-owner-id="${escapeHtml(req.requesterId)}"
                        data-owner-name="${escapeHtml(req.requesterName)}"
                        data-owner-verified="0"
                        data-profile-context="requester"
                        class="font-semibold accent-text hover:underline cursor-pointer"
                      >
                        ${escapeHtml(req.requesterName)}
                      </button>
                      ${req.requesterContact ? ` &middot; ${escapeHtml(req.requesterContact)}` : ''}
                      ${req.visitDate ? ` &middot; Visit: ${escapeHtml(req.visitDate)}` : ''}
                    </p>
                    <p class="text-sm text-secondary-theme mt-2">${escapeHtml(req.message)}</p>
                    ${
                      req.ownerNote
                        ? `<p class="text-xs text-muted-theme mt-1.5">Note: ${escapeHtml(req.ownerNote)}</p>`
                        : ''
                    }
                  </div>

                  <div class="pt-3 border-t border-hairline flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    ${
                      req.status === 'Pending' || req.status === 'Accepted'
                        ? `
                          <input
                            id="req-note-${escapeHtml(req.id)}"
                            type="text"
                            maxlength="250"
                            value="${escapeHtml(req.ownerNote || '')}"
                            placeholder="Optional reply note..."
                            class="input-field flex-1 rounded-xl px-3 py-1.5 text-xs"
                          />
                        `
                        : `<span class="text-xs text-muted-theme">Completed</span>`
                    }
                    <div class="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        data-action="open-owner-profile"
                        data-owner-id="${escapeHtml(req.requesterId)}"
                        data-owner-name="${escapeHtml(req.requesterName)}"
                        data-owner-verified="0"
                        data-profile-context="requester"
                        class="btn-outline px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer"
                      >
                        Requester Profile
                      </button>
                      ${
                        req.status === 'Pending'
                          ? `
                            <button type="button" data-action="accept-request" data-id="${escapeHtml(req.id)}" class="btn-accent px-3.5 py-1.5 rounded-xl text-xs font-semibold cursor-pointer">
                              Accept
                            </button>
                            <button type="button" data-action="decline-request" data-id="${escapeHtml(req.id)}" class="btn-outline px-3.5 py-1.5 rounded-xl text-xs font-semibold cursor-pointer" style="color: var(--status-danger);">
                              Decline
                            </button>
                          `
                          : ''
                      }
                      ${
                        req.status === 'Accepted' || req.status === 'Completed'
                          ? `
                            <button type="button" data-action="open-closing-for-request" data-id="${escapeHtml(req.id)}" data-property-id="${escapeHtml(req.propertyId)}" class="btn-accent px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer">
                              Sale Closing
                            </button>
                          `
                          : ''
                      }
                      ${
                        req.status === 'Accepted'
                          ? `
                            <button type="button" data-action="complete-request" data-id="${escapeHtml(req.id)}" class="btn-outline px-3.5 py-1.5 rounded-xl text-xs font-semibold cursor-pointer">
                              Complete
                            </button>
                            <button type="button" data-action="decline-request" data-id="${escapeHtml(req.id)}" class="btn-outline px-3.5 py-1.5 rounded-xl text-xs font-semibold cursor-pointer" style="color: var(--status-danger);">
                              Decline
                            </button>
                          `
                          : ''
                      }
                      <button type="button" data-action="open-detail" data-id="${escapeHtml(req.propertyId)}" class="btn-outline px-3.5 py-1.5 rounded-xl text-xs font-semibold cursor-pointer">
                        View Property
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            `;
          }

          return `
            <article class="surface-card rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row gap-5">
              <div class="w-full sm:w-36 h-32 sm:h-auto rounded-xl overflow-hidden surface-subtle shrink-0 cursor-pointer" data-action="open-detail" data-id="${escapeHtml(req.propertyId)}">
                <img src="${escapeHtml(thumb)}" alt="${escapeHtml(req.propertyTitle)}" referrerPolicy="no-referrer" class="w-full h-full object-cover" />
              </div>
              <div class="flex-1 flex flex-col justify-between gap-3 min-w-0">
                <div>
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <p class="text-xs text-muted-theme">
                      ${escapeHtml(req.propertyCity)} &middot; ${escapeHtml(formatRequestTime(req.createdAt))}
                    </p>
                    <span class="text-xs font-semibold" style="color: ${statusColor};">${escapeHtml(req.status)}</span>
                  </div>
                  <h3 class="font-display text-lg font-semibold text-primary-theme mt-0.5 cursor-pointer hover:underline truncate" data-action="open-detail" data-id="${escapeHtml(req.propertyId)}">
                    ${escapeHtml(req.propertyTitle)}
                  </h3>
                  <p class="text-xs text-secondary-theme mt-1">
                    Host:
                    <button
                      type="button"
                      data-action="open-owner-profile"
                      data-owner-id="${escapeHtml(req.ownerId)}"
                      data-owner-name="${escapeHtml(req.ownerName)}"
                      data-owner-verified="0"
                      data-profile-context="host"
                      class="font-semibold accent-text hover:underline cursor-pointer"
                    >
                      ${escapeHtml(req.ownerName)}
                    </button>
                    ${req.visitDate ? ` &middot; Visit: ${escapeHtml(req.visitDate)}` : ''}
                  </p>
                  <p class="text-sm text-secondary-theme mt-2">${escapeHtml(req.message)}</p>
                  ${
                    req.ownerNote
                      ? `<p class="text-xs font-medium accent-text mt-1.5">Reply: ${escapeHtml(req.ownerNote)}</p>`
                      : ''
                  }
                </div>

                <div class="pt-3 border-t border-hairline flex flex-wrap items-center justify-between gap-3">
                  <span class="text-xs text-muted-theme">
                    ${req.requesterContact ? escapeHtml(req.requesterContact) : 'No contact attached'}
                  </span>
                  <div class="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      data-action="open-owner-profile"
                      data-owner-id="${escapeHtml(req.ownerId)}"
                      data-owner-name="${escapeHtml(req.ownerName)}"
                      data-owner-verified="0"
                      data-profile-context="host"
                      class="btn-outline px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer"
                    >
                      Host Profile
                    </button>
                    ${
                      req.status === 'Accepted' || req.status === 'Completed'
                        ? `
                          <button type="button" data-action="open-closing-for-request" data-id="${escapeHtml(req.id)}" data-property-id="${escapeHtml(req.propertyId)}" class="btn-accent px-3.5 py-1.5 rounded-xl text-xs font-semibold cursor-pointer">
                            Complete Buy / Docs
                          </button>
                        `
                        : ''
                    }
                    ${
                      req.status === 'Pending'
                        ? `
                          <button type="button" data-action="cancel-request" data-id="${escapeHtml(req.id)}" class="btn-outline px-3.5 py-1.5 rounded-xl text-xs font-semibold cursor-pointer" style="color: var(--status-danger);">
                            Cancel
                          </button>
                        `
                        : ''
                    }
                    <button type="button" data-action="open-detail" data-id="${escapeHtml(req.propertyId)}" class="btn-outline px-3.5 py-1.5 rounded-xl text-xs font-semibold cursor-pointer">
                      View Property
                    </button>
                  </div>
                </div>
              </div>
            </article>
          `;
        })
        .join('')}
    </div>
  `;
}

function renderAdminReviewSectionHtml() {
  const rows = state.adminRequests;
  return `
    <div class="mt-8 surface-card rounded-2xl p-6 sm:p-7">
      <div class="flex items-center justify-between pb-4 border-b border-hairline">
        <div>
          <p class="text-xs font-semibold text-muted-theme">Admin Trust Desk</p>
          <h3 class="font-display text-xl font-semibold text-primary-theme">Verification Document Queue (${rows.length})</h3>
        </div>
      </div>
      ${
        rows.length === 0
          ? `<p class="text-sm text-secondary-theme mt-4">No document verification requests submitted yet.</p>`
          : `
            <div class="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
              ${rows
                .map(
                  (reqItem) => `
                  <div class="surface-subtle rounded-xl p-4 flex flex-col justify-between gap-3">
                    <div>
                      <div class="flex items-center justify-between gap-2 mb-2">
                        <span class="text-sm font-semibold text-primary-theme">${escapeHtml(reqItem.displayName)}</span>
                        <span class="text-xs font-semibold">${escapeHtml(reqItem.status)}</span>
                      </div>
                      <p class="text-xs text-secondary-theme mb-2">${escapeHtml(reqItem.docType)} · ${escapeHtml(reqItem.docNumberMasked)}</p>
                      <img src="${escapeHtml(reqItem.docImageBase64)}" alt="Verification doc" class="w-full h-36 object-cover rounded-lg bg-white" />
                    </div>
                    <div class="flex items-center gap-2 pt-2">
                      <button type="button" data-action="admin-verify" data-uid="${escapeHtml(reqItem.userId)}" data-status="verified" class="btn-accent flex-1 py-2 rounded-lg text-xs font-semibold cursor-pointer">
                        Approve & Verify
                      </button>
                      <button type="button" data-action="admin-verify" data-uid="${escapeHtml(reqItem.userId)}" data-status="rejected" class="btn-outline flex-1 py-2 rounded-lg text-xs font-semibold cursor-pointer">
                        Reject
                      </button>
                    </div>
                  </div>
                `
                )
                .join('')}
            </div>
          `
      }
    </div>
  `;
}

function renderPropertyEditorGate() {
  const gate = document.getElementById('property-editor-auth-gate');
  const form = document.getElementById('property-form');
  if (!gate || !form) return;

  if (!state.user) {
    gate.classList.remove('hidden');
    form.classList.add('hidden');
  } else {
    gate.classList.add('hidden');
    form.classList.remove('hidden');
  }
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
  const isVerified = p.verificationStatus === 'verified';
  const trustSummary = isVerified
    ? 'Verified Member'
    : p.verificationStatus === 'pending'
      ? 'Verification Pending'
      : isRequesterContext
        ? 'Standard Member'
        : 'Standard Host';
  const roleLabel =
    p.role === 'Owner'
      ? 'Property Owner'
      : p.role === 'Broker'
        ? 'Agent / Broker'
        : p.role === 'Seeker'
          ? 'Home Seeker'
          : 'Host';

  const ownerSection = document.getElementById('view-owner-profile');
  if (ownerSection) {
    const kickerEl = ownerSection.querySelector('p');
    const titleEl = ownerSection.querySelector('h2');
    if (kickerEl) kickerEl.textContent = isRequesterContext ? 'Requester Profile' : 'Host Profile';
    if (titleEl) titleEl.textContent = isRequesterContext ? `${displayName}'s Profile` : 'Owner & Listings';
  }

  const avatarHtml = p.avatarBase64
    ? `<img src="${escapeHtml(p.avatarBase64)}" alt="${escapeHtml(displayName)}" class="w-20 h-20 sm:w-28 sm:h-28 rounded-full object-cover shrink-0 border-2 border-hairline p-0.5" />`
    : `<div class="w-20 h-20 sm:w-28 sm:h-28 rounded-full accent-soft-bg flex items-center justify-center font-display text-2xl sm:text-3xl font-semibold shrink-0 border-2 border-hairline">${escapeHtml(getInitials(displayName))}</div>`;

  const verifiedTickHtml = isVerified
    ? `<svg class="w-4 h-4 shrink-0 accent-text" viewBox="0 0 24 24" fill="currentColor" aria-label="Verified"><path d="M12 2l2.39 2.09 3.12-.36.93 3 2.75 1.56-.92 3 .92 3-2.75 1.56-.93 3-3.12-.36L12 22l-2.39-2.09-3.12.36-.93-3-2.75-1.56.92-3-.92-3 2.75-1.56.93-3 3.12.36L12 2zm-1.1 13.4l5.2-5.2-1.4-1.4-3.8 3.8-1.7-1.7-1.4 1.4 3.1 3.1z"/></svg>`
    : '';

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
      ? `<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">${renderPropertySkeletonCardsHtml(VIEW_BATCH_SIZE, 'mini')}</div>`
      : listings.length === 0
        ? `
          <div class="surface-card rounded-2xl p-8 text-center">
            <p class="text-sm text-secondary-theme">${isRequesterContext ? 'No public listings posted by this member.' : 'No public listings found for this host right now.'}</p>
          </div>
        `
        : `
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            ${visibleListings
              .map((item) => {
                const cover = (item.photos && item.photos[0]) || './src/assets/images/listing_city_apartment_1796656292130.jpg';
                const isSaved = state.savedMap.has(item.id);
                const statusLabel = item.status || 'Available';
                return `
                  <article class="surface-card rounded-xl p-3.5 flex flex-col justify-between gap-3">
                    <div class="flex items-center gap-3.5 min-w-0">
                      <div class="w-20 h-20 rounded-xl overflow-hidden surface-subtle shrink-0 cursor-pointer" data-action="open-detail" data-id="${escapeHtml(item.id)}" data-return-view="owner-profile">
                        <img src="${escapeHtml(cover)}" alt="${escapeHtml(item.title)}" loading="lazy" decoding="async" referrerPolicy="no-referrer" class="w-full h-full object-cover" />
                      </div>
                      <div class="flex-1 min-w-0 cursor-pointer" data-action="open-detail" data-id="${escapeHtml(item.id)}" data-return-view="owner-profile">
                        <p class="text-[11px] text-muted-theme truncate">
                          ${escapeHtml(item.listingType)} &middot; ${Number(item.bedrooms)} BHK &middot; ${escapeHtml(statusLabel)}
                        </p>
                        <h4 class="font-display text-sm font-semibold text-primary-theme mt-0.5 truncate hover:underline">
                          ${escapeHtml(item.title)}
                        </h4>
                        <p class="text-xs text-secondary-theme mt-0.5 truncate">${escapeHtml(item.locality)}, ${escapeHtml(item.city)}</p>
                        <p class="text-sm font-bold text-primary-theme tabular-nums mt-1">${escapeHtml(formatINR(item.price, item.listingType))}</p>
                      </div>
                    </div>
                    <div class="pt-2.5 border-t border-hairline flex items-center justify-between gap-2">
                      <button type="button" data-action="toggle-save" data-id="${escapeHtml(item.id)}" class="btn-outline px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer">
                        ${isSaved ? 'Saved ♥' : 'Save ♡'}
                      </button>
                      <button type="button" data-action="open-detail" data-id="${escapeHtml(item.id)}" data-return-view="owner-profile" class="btn-accent px-3 py-1 rounded-lg text-[11px] font-semibold cursor-pointer">
                        Open Property
                      </button>
                    </div>
                  </article>
                `;
              })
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
                ${escapeHtml(p.bio || `${displayName} shares verified homes on Gharana.`)}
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
        : returnView === 'requests'
          ? '← Back to Requests'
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
  updateEmailVerifyBanner();
  updateNotificationsBadge();
  updateSettingsPageControls();
  renderSettingsView();
  renderExploreView();
  renderSearchView();
  renderSavedView();
  renderMyListingsView();
  renderRequestsView();
  renderVerifyView();
  renderProfileView();
  renderProfileEditView();
  renderOwnerProfileView();
  renderPropertyEditorGate();
  renderNotificationsDrawer();
  renderAdminDashboardView();
  if (state.activeView === 'property-detail' && state.currentDetailProperty) {
    renderPropertyCommentsSection();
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
      requests: '← Back to Requests',
      profile: '← Back to Profile',
      'owner-profile': '← Back to Host Profile',
      admin: '← Back to Admin Console'
    };
    backBtn.textContent = labelMap[state.detailReturnView] || '← Back';
  }
  const saleVerifiedLabel = item.status === 'Sold' && item.saleVerified ? ' · Sale Verified ✓' : '';
  if (headerMeta) {
    headerMeta.textContent = `${item.listingType || 'Rent'} · ${item.category || 'Apartment'} · ${item.status || 'Available'}${saleVerifiedLabel}`;
  }

  const photos =
    item.photos && item.photos.length > 0
      ? item.photos
      : ['./src/assets/images/listing_city_apartment_1796656292130.jpg'];
  const isSaved = state.savedMap.has(item.id);
  const isOwnerSelf = Boolean(state.user && item.ownerId && state.user.uid === item.ownerId);
  const amenitiesHtml =
    item.amenities && item.amenities.length > 0
      ? item.amenities
          .map(
            (a) =>
              `<span class="px-3 py-1.5 rounded-lg surface-subtle text-xs font-medium text-secondary-theme">${escapeHtml(a)}</span>`
          )
          .join('')
      : `<span class="text-xs text-muted-theme">Standard amenities included</span>`;

  const hostName = ownerPublicProfile?.displayName || item.ownerName || 'Property Host';
  const hostVerified =
    ownerPublicProfile?.verificationStatus === 'verified' || Boolean(item.ownerVerified);
  const hostCity = ownerPublicProfile?.city || '';
  const hostRole =
    ownerPublicProfile?.role === 'Broker'
      ? 'Agent / Broker'
      : ownerPublicProfile?.role === 'Owner'
        ? 'Property Owner'
        : 'Host';
  const hostAvatarHtml = ownerPublicProfile?.avatarBase64
    ? `<img src="${escapeHtml(ownerPublicProfile.avatarBase64)}" alt="${escapeHtml(hostName)}" class="w-12 h-12 rounded-full object-cover shrink-0 border border-hairline" />`
    : `<div class="w-12 h-12 rounded-full accent-soft-bg flex items-center justify-center font-display text-base font-semibold shrink-0 border border-hairline">${escapeHtml(getInitials(hostName))}</div>`;

  body.innerHTML = `
    <div class="space-y-6">
      <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-hairline">
        <div>
          <p class="text-xs text-muted-theme mb-1">
            ${escapeHtml(item.listingType)} &middot; ${escapeHtml(item.category)} &middot; ${escapeHtml(item.status || 'Available')}${
              item.status === 'Sold' && item.saleVerified
                ? ` &middot; <span class="font-semibold" style="color: var(--status-verified);">Sale Verified ✓</span>`
                : ''
            }
          </p>
          <h2 class="font-display text-2xl sm:text-4xl font-semibold text-primary-theme">${escapeHtml(item.title)}</h2>
          <p class="text-sm text-secondary-theme mt-1">${escapeHtml(item.locality)}, ${escapeHtml(item.city)}</p>
        </div>
        <div class="sm:text-right shrink-0">
          <p class="text-xs text-muted-theme">Price</p>
          <p class="font-display text-2xl sm:text-3xl font-bold text-primary-theme tabular-nums">${escapeHtml(formatINR(item.price, item.listingType))}</p>
        </div>
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-12 gap-7">
        <!-- Left: Gallery, Specs, Description & Amenities -->
        <div class="lg:col-span-8 space-y-6">
          <div>
            <div class="aspect-[16/9] rounded-2xl overflow-hidden surface-subtle">
              <img id="detail-main-photo" src="${escapeHtml(photos[0])}" alt="${escapeHtml(item.title)}" referrerPolicy="no-referrer" class="w-full h-full object-cover" />
            </div>
            ${
              photos.length > 1
                ? `
                  <div class="mt-3 grid grid-cols-5 gap-2.5">
                    ${photos
                      .map(
                        (src, idx) => `
                        <button type="button" data-gallery-src="${escapeHtml(src)}" class="detail-thumb-btn aspect-[4/3] rounded-xl overflow-hidden border-2 cursor-pointer ${idx === 0 ? 'border-[var(--accent-primary)]' : 'border-transparent'}">
                          <img src="${escapeHtml(src)}" alt="Photo ${idx + 1}" referrerPolicy="no-referrer" class="w-full h-full object-cover" />
                        </button>
                      `
                      )
                      .join('')}
                  </div>
                `
                : ''
            }
          </div>

          <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div class="surface-card rounded-xl p-4">
              <span class="block text-xs text-muted-theme">Price</span>
              <span class="text-base font-bold text-primary-theme tabular-nums">${escapeHtml(formatINR(item.price, item.listingType))}</span>
            </div>
            <div class="surface-card rounded-xl p-4">
              <span class="block text-xs text-muted-theme">Bedrooms</span>
              <span class="text-base font-bold text-primary-theme tabular-nums">${Number(item.bedrooms)} BHK</span>
            </div>
            <div class="surface-card rounded-xl p-4">
              <span class="block text-xs text-muted-theme">Bathrooms</span>
              <span class="text-base font-bold text-primary-theme tabular-nums">${Number(item.bathrooms)}</span>
            </div>
            <div class="surface-card rounded-xl p-4">
              <span class="block text-xs text-muted-theme">Carpet Area</span>
              <span class="text-base font-bold text-primary-theme tabular-nums">${Number(item.areaSqFt).toLocaleString('en-IN')} sq.ft</span>
            </div>
          </div>

          <div class="surface-card rounded-2xl p-6 space-y-5">
            <div>
              <h3 class="font-display text-lg font-semibold text-primary-theme mb-2">About this home</h3>
              <p class="text-sm text-secondary-theme leading-relaxed whitespace-pre-line">${escapeHtml(item.description)}</p>
            </div>

            <div class="pt-4 border-t border-hairline">
              <h3 class="font-display text-lg font-semibold text-primary-theme mb-3">Amenities</h3>
              <div class="flex flex-wrap gap-2">${amenitiesHtml}</div>
            </div>
          </div>

          <!-- Property Comments & Questions -->
          <div id="detail-comments-card" class="surface-card rounded-2xl p-6 space-y-5">
            <div class="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-hairline">
              <div>
                <h3 class="font-display text-lg font-semibold text-primary-theme">
                  Comments &amp; Questions (<span id="detail-comments-count" class="tabular-nums">${state.propertyComments.length}</span>)
                </h3>
                <p class="text-xs text-muted-theme mt-0.5">Ask a question or leave a public comment about this property.</p>
              </div>
            </div>

            <form id="detail-comment-form" class="space-y-2.5">
              <label for="detail-comment-input" class="sr-only">Write a comment</label>
              <textarea
                id="detail-comment-input"
                rows="2"
                maxlength="600"
                placeholder="${state.user ? 'Write a comment or ask the host a question...' : 'Sign in to post a comment or ask a question...'}"
                class="input-field w-full rounded-xl px-3.5 py-2.5 text-sm"
              >${escapeHtml(state.commentsPropertyId === item.id ? state.commentDraft : '')}</textarea>
              <div class="flex items-center justify-between gap-3">
                <span id="detail-comment-char-count" class="text-[11px] text-muted-theme tabular-nums">${(state.commentsPropertyId === item.id ? state.commentDraft : '').length} / 600</span>
                <button type="submit" id="detail-comment-submit-btn" class="btn-accent px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer">
                  Post Comment
                </button>
              </div>
            </form>

            <div id="detail-comments-list" class="space-y-3 pt-1"></div>
          </div>
        </div>

        <!-- Right: Host Profile Card, Save, Visit Request -->
        <div class="lg:col-span-4 space-y-5">
          <div class="surface-card rounded-2xl p-5 space-y-4">
            <p class="text-xs font-semibold text-muted-theme uppercase tracking-wide">Listed By</p>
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
                <div class="mt-1">${renderTrustLabel(hostVerified)}</div>
              </div>
            </div>

            <button
              type="button"
              data-action="open-owner-profile"
              data-owner-id="${escapeHtml(item.ownerId || '')}"
              data-owner-name="${escapeHtml(hostName)}"
              data-owner-verified="${hostVerified ? '1' : '0'}"
              class="btn-outline w-full py-2.5 rounded-xl text-xs font-semibold cursor-pointer"
            >
              View Profile &amp; Listings →
            </button>
          </div>

          <div class="surface-card rounded-2xl p-5 space-y-4">
            <button type="button" id="detail-save-btn" data-id="${escapeHtml(item.id)}" class="${isSaved ? 'btn-accent' : 'btn-outline'} w-full py-2.5 rounded-xl text-sm font-semibold cursor-pointer">
              ${isSaved ? 'Saved to Shortlist ♥' : 'Save Property ♡'}
            </button>

            ${(() => {
              const matchingBuyerReq =
                !isOwnerSelf && state.user
                  ? state.outgoingRequests.find(
                      (r) => r.propertyId === item.id && (r.status === 'Accepted' || r.status === 'Completed')
                    )
                  : null;
              const matchingPendingReq =
                !isOwnerSelf && state.user && !matchingBuyerReq
                  ? state.outgoingRequests.find((r) => r.propertyId === item.id && r.status === 'Pending')
                  : null;

              if (isOwnerSelf) {
                return `
                  <button type="button" id="detail-seller-closing-btn" class="btn-accent w-full py-2.5 rounded-xl text-sm font-semibold cursor-pointer">
                    ${item.status === 'Sold' ? 'View Buy/Sale Closing Docs' : 'Sale Closing (Seller & Buyer Docs)'}
                  </button>
                  <button type="button" id="detail-edit-own-btn" class="btn-outline w-full py-2.5 rounded-xl text-sm font-semibold cursor-pointer">
                    Edit This Property
                  </button>
                `;
              }

              const buyerClosingCard = matchingBuyerReq
                ? `
                  <div class="pt-3 border-t border-hairline space-y-2.5">
                    <div class="accent-soft-bg rounded-xl p-3.5 space-y-2">
                      <p class="text-xs font-semibold text-primary-theme">
                        ${item.status === 'Sold' ? 'Property Purchase Completed' : 'Approved for Purchase Closing'}
                      </p>
                      <p class="text-[11px] text-secondary-theme">
                        ${
                          item.status === 'Sold'
                            ? 'View the uploaded buyer & seller documents and payment proofs.'
                            : 'Upload your buyer document and payment proof alongside the seller to complete buying this property.'
                        }
                      </p>
                      <button type="button" id="detail-buyer-closing-btn" class="btn-accent w-full py-2.5 rounded-xl text-xs font-semibold cursor-pointer">
                        ${item.status === 'Sold' ? 'View Closing Docs & Proofs' : 'Upload Buyer Docs & Payment'}
                      </button>
                    </div>
                  </div>
                `
                : matchingPendingReq && item.status !== 'Sold'
                  ? `
                    <div class="pt-3 border-t border-hairline">
                      <div class="surface-subtle rounded-xl p-3.5 text-xs text-secondary-theme space-y-1.5">
                        <p class="font-semibold text-primary-theme">Request Sent (Pending Host Approval)</p>
                        <p class="text-[11px]">Once the seller accepts your request, you can upload your buyer document &amp; payment proof here to complete the purchase.</p>
                      </div>
                    </div>
                  `
                  : '';

              if (item.status === 'Sold') {
                return `
                  ${buyerClosingCard}
                  <div class="pt-3 border-t border-hairline text-xs space-y-1">
                    <p class="font-semibold ${item.saleVerified ? '' : 'text-primary-theme'}" ${item.saleVerified ? 'style="color: var(--status-verified);"' : ''}>
                      ${item.saleVerified ? 'Sale Verified ✓ by Gharana Admin' : 'This property has been marked Sold.'}
                    </p>
                    ${
                      !item.saleVerified
                        ? `<p class="text-[11px] text-muted-theme">Closing documents are pending admin verification.</p>`
                        : ''
                    }
                  </div>
                `;
              }

              return `
                ${buyerClosingCard}
                <form id="detail-visit-form" class="pt-3 border-t border-hairline space-y-3">
                  <p class="text-xs font-semibold text-primary-theme">${item.listingType === 'Sale' ? 'Send Buy / Visit Request' : 'Send Visit Request'}</p>
                  <div>
                    <label for="detail-visit-date" class="block text-[11px] font-medium text-muted-theme mb-1">Preferred Visit Date</label>
                    <input id="detail-visit-date" type="date" class="input-field w-full rounded-xl px-3 py-2 text-xs" />
                  </div>
                  <div>
                    <label for="detail-visit-contact" class="block text-[11px] font-medium text-muted-theme mb-1">Phone / Contact</label>
                    <input id="detail-visit-contact" type="text" maxlength="60" placeholder="+91 98765 43210" value="${escapeHtml(state.profile?.phone || '')}" class="input-field w-full rounded-xl px-3 py-2 text-xs" />
                  </div>
                  <div>
                    <label for="detail-visit-message" class="block text-[11px] font-medium text-muted-theme mb-1">Message to Host</label>
                    <textarea id="detail-visit-message" rows="3" required minlength="3" maxlength="500" placeholder="${item.listingType === 'Sale' ? 'Hi, I am interested in buying this property and would like to schedule a visit.' : 'Hi, I would love to visit this home this weekend.'}" class="input-field w-full rounded-xl px-3 py-2 text-xs"></textarea>
                  </div>
                  <button type="submit" id="detail-inquire-btn" class="btn-accent w-full py-2.5 rounded-xl text-sm font-semibold cursor-pointer">
                    ${item.listingType === 'Sale' ? 'Send Buy / Visit Request' : 'Send Visit Request'}
                  </button>
                </form>

                <div id="detail-inquire-note" class="hidden text-xs text-secondary-theme pt-1 space-y-2">
                  <p>Request sent to ${escapeHtml(hostName)}! Track updates in Outgoing Requests.</p>
                  <button type="button" id="detail-open-requests-btn" class="btn-outline w-full py-2 rounded-xl text-xs font-semibold cursor-pointer">
                    View Outgoing Requests
                  </button>
                </div>
              `;
            })()}
          </div>
        </div>
      </div>

      <div id="detail-similar-homes" class="pt-4"></div>
    </div>
  `;

  body.querySelectorAll('.detail-thumb-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mainImg = document.getElementById('detail-main-photo');
      if (mainImg) mainImg.src = btn.getAttribute('data-gallery-src') || '';
      body.querySelectorAll('.detail-thumb-btn').forEach((b) => {
        b.classList.remove('border-[var(--accent-primary)]');
        b.classList.add('border-transparent');
      });
      btn.classList.remove('border-transparent');
      btn.classList.add('border-[var(--accent-primary)]');
    });
  });

  document.getElementById('detail-save-btn')?.addEventListener('click', async () => {
    await toggleSaveProperty(item.id);
    const nowSaved = state.savedMap.has(item.id);
    const btn = document.getElementById('detail-save-btn');
    if (btn) {
      btn.textContent = nowSaved ? 'Saved to Shortlist ♥' : 'Save Property ♡';
      btn.className = `${nowSaved ? 'btn-accent' : 'btn-outline'} w-full py-2.5 rounded-xl text-sm font-semibold cursor-pointer`;
    }
  });

  document.getElementById('detail-seller-closing-btn')?.addEventListener('click', () => {
    openSoldDocsModal(item, 'property-detail');
  });

  document.getElementById('detail-buyer-closing-btn')?.addEventListener('click', () => {
    const req = state.outgoingRequests.find(
      (r) => r.propertyId === item.id && (r.status === 'Accepted' || r.status === 'Completed')
    );
    openSoldDocsModal(item, 'property-detail', req || null);
  });

  document.getElementById('detail-edit-own-btn')?.addEventListener('click', () => {
    openPropertyEditorPage(item, 'property-detail');
  });

  document.getElementById('detail-open-requests-btn')?.addEventListener('click', () => {
    state.activeRequestTab = 'outgoing';
    switchView('requests');
  });

  document.getElementById('detail-visit-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!requireVerifiedUser('send a visit request')) {
      return;
    }

    const visitDate = (document.getElementById('detail-visit-date')?.value || '').trim().slice(0, 32);
    const requesterContact = (document.getElementById('detail-visit-contact')?.value || '').trim().slice(0, 60);
    const message = (document.getElementById('detail-visit-message')?.value || '').trim().slice(0, 500);
    if (message.length < 3) {
      showToast('Please enter a short message (at least 3 characters).', 'error');
      return;
    }

    const submitBtn = document.getElementById('detail-inquire-btn');
    if (submitBtn) submitBtn.disabled = true;

    const reqRef = doc(collection(db, 'requests'));
    const coverPhoto = photos[0] && photos[0].length <= 180000 ? photos[0] : '';
    const senderName = (state.profile?.displayName || state.user.displayName || 'Gharana Member').slice(0, 80);

    try {
      await setDoc(reqRef, {
        propertyId: item.id,
        propertyTitle: (item.title || 'Property').slice(0, 120),
        propertyCity: (item.city || 'India').slice(0, 60),
        propertyPhoto: coverPhoto,
        ownerId: item.ownerId,
        ownerName: (item.ownerName || 'Property Host').slice(0, 80),
        requesterId: state.user.uid,
        requesterName: senderName,
        requesterContact,
        visitDate,
        message,
        status: 'Pending',
        ownerNote: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });

      await createAppNotification({
        userId: item.ownerId,
        type: 'visit_request',
        title: `New visit request from ${senderName}`,
        body: `${senderName} wants to visit "${(item.title || 'your property').slice(0, 70)}"${visitDate ? ` on ${visitDate}` : ''}.`,
        relatedId: item.id,
        targetView: 'requests'
      });

      document.getElementById('detail-visit-form')?.classList.add('hidden');
      document.getElementById('detail-inquire-note')?.classList.remove('hidden');
      recordPropertyActivity(state.user?.uid || 'guest', 'request', item);
      showToast(`Visit request sent to ${hostName}.`);
    } catch (err) {
      showToast('Could not send visit request. Please try again.', 'error');
      handleFirestoreError(err, OperationType.CREATE, 'requests');
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  const commentInput = document.getElementById('detail-comment-input');
  const charCountEl = document.getElementById('detail-comment-char-count');
  commentInput?.addEventListener('input', (e) => {
    const val = e.target.value || '';
    state.commentDraft = val;
    if (charCountEl) charCountEl.textContent = `${val.length} / 600`;
  });

  document.getElementById('detail-comment-form')?.addEventListener('submit', (e) => {
    handlePostPropertyComment(e, item);
  });

  renderPropertyCommentsSection();
  renderDetailSimilarSection(item);
}

function renderDetailSimilarSection(item) {
  const container = document.getElementById('detail-similar-homes');
  if (!container || !item) return;

  const similar = getSimilarPropertiesForDetail(
    item,
    getActiveExploreListings(),
    getAIActivityContext(),
    4
  );

  if (!similar || similar.length === 0) {
    container.innerHTML = '';
    return;
  }

  container.innerHTML = `
    <div class="pt-6 border-t border-hairline space-y-4">
      <div>
        <p class="text-[11px] font-semibold uppercase tracking-wide accent-text">AI Recommendations</p>
        <h3 class="font-display text-xl sm:text-2xl font-semibold text-primary-theme">Similar &amp; AI Recommended Homes</h3>
        <p class="text-xs text-secondary-theme mt-0.5">Properties related to this listing and your recent activity</p>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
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

function renderPropertyCommentsSection() {
  const listEl = document.getElementById('detail-comments-list');
  const countEl = document.getElementById('detail-comments-count');
  const item = state.currentDetailProperty;
  if (countEl) countEl.textContent = String(state.propertyComments.length);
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
      <div class="surface-subtle rounded-xl p-5 text-center">
        <p class="text-xs font-medium text-secondary-theme">No comments yet. Be the first to ask a question or share a comment.</p>
      </div>
    `;
    return;
  }

  const currentUid = state.user?.uid || '';
  const isPropOwner = Boolean(currentUid && item.ownerId === currentUid);
  const adminFlag = isUserAdmin();

  const commentsHtml = state.propertyComments
    .map((c) => {
      const isAuthor = Boolean(currentUid && c.authorId === currentUid);
      const canEdit = isAuthor;
      const canDelete = isAuthor || isPropOwner || adminFlag;
      const isEditing = state.editingCommentId === c.id;
      const isConfirmingDelete = state.deletingCommentId === c.id;

      const createdMs = c.createdAt?.toMillis?.() || 0;
      const updatedMs = c.updatedAt?.toMillis?.() || 0;
      const wasEdited = createdMs > 0 && updatedMs > createdMs + 1500;

      const avatarHtml = c.authorAvatar
        ? `<img src="${escapeHtml(c.authorAvatar)}" alt="${escapeHtml(c.authorName)}" class="w-8 h-8 rounded-full object-cover shrink-0 border border-hairline" />`
        : `<div class="w-8 h-8 rounded-full accent-soft-bg flex items-center justify-center font-display text-xs font-semibold shrink-0 border border-hairline">${escapeHtml(getInitials(c.authorName))}</div>`;

      const verifiedIcon = c.authorVerified
        ? `<svg class="w-3.5 h-3.5 shrink-0 accent-text" viewBox="0 0 24 24" fill="currentColor" aria-label="Verified"><path d="M12 2l2.39 2.09 3.12-.36.93 3 2.75 1.56-.92 3 .92 3-2.75 1.56-.93 3-3.12-.36L12 22l-2.39-2.09-3.12.36-.93-3-2.75-1.56.92-3-.92-3 2.75-1.56.93-3 3.12.36L12 2zm-1.1 13.4l5.2-5.2-1.4-1.4-3.8 3.8-1.7-1.7-1.4 1.4 3.1 3.1z"/></svg>`
        : '';

      const hostTag = c.isOwnerReply
        ? `<span class="px-2 py-0.5 rounded-md accent-soft-bg text-[10px] font-semibold accent-text">Owner</span>`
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
  if (!requireVerifiedUser('post a comment')) return;
  if (!propertyItem?.id) return;

  const inputEl = document.getElementById('detail-comment-input');
  const submitBtn = document.getElementById('detail-comment-submit-btn');
  const charCountEl = document.getElementById('detail-comment-char-count');
  const text = (inputEl?.value || '').trim().slice(0, 600);

  if (text.length < 1) {
    showToast('Please write a comment before posting.', 'error');
    return;
  }

  if (submitBtn) submitBtn.disabled = true;

  const authorName = (state.profile?.displayName || state.user.displayName || 'Gharana Member').trim().slice(0, 80) || 'Gharana Member';
  const authorAvatar = (state.profile?.avatarBase64 || '').slice(0, 120000);
  const authorVerified = state.profile?.verificationStatus === 'verified';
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
  if (!requireVerifiedUser('edit your comment')) return;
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
  if (!requireVerifiedUser('delete a comment')) return;
  try {
    await deleteDoc(doc(db, 'properties', propertyId, 'comments', commentId));
    state.deletingCommentId = null;
    showToast('Comment deleted.');
  } catch (err) {
    showToast('Could not delete comment.', 'error');
    handleFirestoreError(err, OperationType.DELETE, `properties/${propertyId}/comments/${commentId}`);
  }
}

async function openPropertyDetail(propertyId, returnViewOverride = null) {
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
    if (state.user?.emailVerified && state.savedMap.has(propertyId)) {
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
  switchView('property-detail');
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
          <img src="${escapeHtml(photo)}" alt="Property photo ${idx + 1}" class="w-full aspect-[4/3] object-cover" />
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

function closePhotoResizeModal() {
  state.photoResizeSession = null;
  document.getElementById('photo-resize-modal')?.classList.add('hidden');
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
    maxLongSide: 820,
    zoom: 1,
    offsetX: 0,
    offsetY: 0
  };
  await loadCurrentResizeImage();
}

async function applyCurrentResizedPhoto(autoApplyRemaining = false) {
  const s = state.photoResizeSession;
  if (!s || !s.img) return;

  const options = {
    aspectRatio: s.aspectRatio,
    fitMode: s.fitMode,
    maxLongSide: s.maxLongSide,
    zoom: s.zoom,
    offsetX: s.offsetX,
    offsetY: s.offsetY,
    maxChars: 135000,
    quality: 0.76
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
          maxChars: 135000,
          quality: 0.76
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

function openPropertyEditorPage(existingListing = null, returnView = 'my-listings') {
  state.editorReturnView = returnView;

  const titleEl = document.getElementById('property-editor-heading');
  const submitBtn = document.getElementById('submit-property-btn');
  const backBtn = document.getElementById('editor-back-btn');
  const editIdEl = document.getElementById('prop-edit-id');
  const form = document.getElementById('property-form');
  if (!form) return;

  form.reset();
  state.formPhotos = [];

  if (backBtn) {
    const labelMap = {
      explore: '← Back to Explore',
      search: '← Back to Search',
      requests: '← Back to Requests',
      profile: '← Back to Profile',
      settings: '← Back to Settings',
      'property-detail': '← Back to Property',
      'my-listings': '← Back to My Listings'
    };
    backBtn.textContent = labelMap[returnView] || '← Back';
  }

  if (existingListing) {
    titleEl.textContent = 'Edit Property Listing';
    submitBtn.textContent = 'Save Property Changes';
    editIdEl.value = existingListing.id;
    document.getElementById('prop-title').value = existingListing.title || '';
    document.getElementById('prop-type').value = existingListing.listingType || 'Rent';
    document.getElementById('prop-category').value = existingListing.category || 'Apartment';
    document.getElementById('prop-price').value = String(existingListing.price || '');
    document.getElementById('prop-city').value = existingListing.city || '';
    document.getElementById('prop-locality').value = existingListing.locality || '';
    document.getElementById('prop-beds').value = String(existingListing.bedrooms ?? 2);
    document.getElementById('prop-baths').value = String(existingListing.bathrooms ?? 2);
    document.getElementById('prop-area').value = String(existingListing.areaSqFt ?? 1200);
    document.getElementById('prop-status').value = existingListing.status || 'Available';
    document.getElementById('prop-description').value = existingListing.description || '';

    const selectedAmenities = new Set(existingListing.amenities || []);
    document.querySelectorAll('.amenity-checkbox').forEach((cb) => {
      cb.checked = selectedAmenities.has(cb.value);
    });
    state.formPhotos = [...(existingListing.photos || [])].slice(0, MAX_PROPERTY_PHOTOS);
  } else {
    titleEl.textContent = 'Post a Property';
    submitBtn.textContent = 'Publish Property';
    editIdEl.value = '';
    document.getElementById('prop-status').value = 'Available';
    document.querySelectorAll('.amenity-checkbox').forEach((cb) => {
      cb.checked = false;
    });
  }

  renderFormPhotoPreviews();
  switchView('property-editor');
}

async function handlePropertyFormSubmit(e) {
  e.preventDefault();
  if (!requireVerifiedUser('publish or edit a property')) {
    return;
  }

  if (state.formPhotos.length < 1) {
    showToast('Please upload at least 1 property photo (max 5).', 'error');
    return;
  }
  if (state.formPhotos.length > MAX_PROPERTY_PHOTOS) {
    showToast(`Maximum ${MAX_PROPERTY_PHOTOS} photos allowed.`, 'error');
    return;
  }

  const editId = document.getElementById('prop-edit-id').value.trim();
  const title = document.getElementById('prop-title').value.trim();
  const listingType = document.getElementById('prop-type').value;
  const category = document.getElementById('prop-category').value;
  const price = Number(document.getElementById('prop-price').value);
  const city = document.getElementById('prop-city').value.trim();
  const locality = document.getElementById('prop-locality').value.trim();
  const bedrooms = Number(document.getElementById('prop-beds').value);
  const bathrooms = Number(document.getElementById('prop-baths').value);
  const areaSqFt = Number(document.getElementById('prop-area').value);
  const requestedStatus = document.getElementById('prop-status').value;
  const description = document.getElementById('prop-description').value.trim();

  const amenities = Array.from(document.querySelectorAll('.amenity-checkbox:checked'))
    .map((cb) => cb.value)
    .slice(0, 8);

  const ownerName = (state.profile?.displayName || state.user.displayName || 'Gharana Owner').slice(0, 80);
  const submitBtn = document.getElementById('submit-property-btn');
  if (submitBtn) submitBtn.disabled = true;

  try {
    let targetPropId = editId;
    let needsSoldDocsModal = false;
    let statusToSave = requestedStatus;

    if (requestedStatus === 'Sold') {
      if (editId) {
        const closingSnap = await getDoc(doc(db, 'properties', editId, 'soldRecords', 'closing'));
        const isClosingDone = closingSnap.exists() && closingSnap.data()?.closingStatus === 'completed';
        if (!isClosingDone) {
          needsSoldDocsModal = true;
          const existingItem = state.myListings.find((l) => l.id === editId);
          statusToSave = existingItem?.status && existingItem.status !== 'Sold' ? existingItem.status : 'Available';
        }
      } else {
        needsSoldDocsModal = true;
        statusToSave = 'Available';
      }
    }

    if (editId) {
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
        amenities,
        photos: state.formPhotos,
        status: statusToSave,
        updatedAt: serverTimestamp()
      });
      if (!needsSoldDocsModal) {
        showToast('Property listing updated in real time.');
      }
    } else {
      const newRef = doc(collection(db, 'properties'));
      targetPropId = newRef.id;
      await setDoc(newRef, {
        ownerId: state.user.uid,
        ownerName,
        ownerVerified: state.profile?.verificationStatus === 'verified',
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
        amenities,
        photos: state.formPhotos,
        status: statusToSave,
        saleVerified: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      if (!needsSoldDocsModal) {
        showToast('Property published live!');
      }
    }

    if (needsSoldDocsModal && targetPropId) {
      showToast('Both buyer and seller must upload documents & payment proof to mark Sold.');
      await openSoldDocsModal(
        { id: targetPropId, ownerId: state.user.uid, ownerName, title, price, status: statusToSave },
        state.editorReturnView || 'my-listings'
      );
    } else {
      switchView(state.editorReturnView || 'my-listings');
    }
  } catch (err) {
    showToast('Could not save property. Please check all fields.', 'error');
    handleFirestoreError(err, editId ? OperationType.UPDATE : OperationType.CREATE, editId ? `properties/${editId}` : 'properties');
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
}

// ---------- Firestore Actions ----------

async function toggleSaveProperty(propertyId) {
  if (!requireVerifiedUser('save properties')) {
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

async function handleStatusChange(propertyId, nextStatus) {
  if (!requireVerifiedUser('update listing status')) {
    renderMyListingsView();
    return;
  }

  if (nextStatus === 'Sold') {
    const item = state.myListings.find((l) => l.id === propertyId);
    const selectEl = document.getElementById(`status-${propertyId}`);
    if (selectEl && item) {
      selectEl.value = item.status || 'Available';
    }
    if (item) {
      await openSoldDocsModal(item);
    }
    return;
  }

  const path = `properties/${propertyId}`;
  try {
    await updateDoc(doc(db, 'properties', propertyId), {
      status: nextStatus,
      updatedAt: serverTimestamp()
    });
    showToast(`Status updated to ${nextStatus}.`);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

function removePropertyFromLocalState(propertyId) {
  if (!propertyId) return;
  state.deletedPropertyIds.add(propertyId);
  state.listings = state.listings.filter((l) => l.id !== propertyId);
  state.myListings = state.myListings.filter((l) => l.id !== propertyId);
  state.adminProperties = state.adminProperties.filter((l) => l.id !== propertyId);
  state.adminSoldRecords = state.adminSoldRecords.filter((r) => r.propertyId !== propertyId);
  state.exploreExtraCycles = state.exploreExtraCycles.filter((l) => l.id !== propertyId);
  state.incomingRequests = state.incomingRequests.filter((r) => r.propertyId !== propertyId);
  state.outgoingRequests = state.outgoingRequests.filter((r) => r.propertyId !== propertyId);
  state.notifications = state.notifications.filter((n) => n.relatedId !== propertyId);
  if (state.viewedOwner?.listings) {
    state.viewedOwner.listings = state.viewedOwner.listings.filter((l) => l.id !== propertyId);
  }
  state.savedMap.delete(propertyId);
  state.knownListingIds.delete(propertyId);
  state.randomRanks.delete(propertyId);

  if (state.pendingDeleteId === propertyId) state.pendingDeleteId = null;
  if (state.adminPendingDeletePropId === propertyId) state.adminPendingDeletePropId = null;
  if (state.soldModalState?.propertyId === propertyId) {
    closeSoldDocsModal();
  }

  removePropertyFromAIActivity(propertyId, state.user?.uid);

  if (state.currentDetailProperty?.id === propertyId) {
    const wasDetailView = state.activeView === 'property-detail';
    state.currentDetailProperty = null;
    detachPropertyCommentsListener();
    if (wasDetailView) {
      switchView(state.detailReturnView || 'explore');
      showToast('This property has been removed.');
    }
  }
}

function pruneStaleSavedProperties() {
  if (!state.user?.emailVerified || !state.initialListingsLoaded || !state.savedLoaded) return;
  if (state.savedMap.size === 0) return;

  const liveIds = new Set(state.listings.map((l) => l.id));
  state.savedMap.forEach((_val, propId) => {
    if (liveIds.has(propId) || state.checkedMissingPropertyIds.has(propId)) return;
    state.checkedMissingPropertyIds.add(propId);

    getDoc(doc(db, 'properties', propId))
      .then((snap) => {
        if (!snap.exists()) {
          if (state.user?.emailVerified) {
            deleteDoc(doc(db, 'users', state.user.uid, 'saved', propId)).catch(() => {});
          }
          removePropertyFromLocalState(propId);
          renderAllViews();
        }
      })
      .catch(() => {});
  });
}

async function purgePropertyEverywhere(propertyId, isAdminDelete = false) {
  if (!propertyId || !state.user) return;

  // 1. Delete subcollection comments BEFORE deleting parent property (rule checks parent ownerId)
  try {
    const commentsSnap = await getDocs(collection(db, 'properties', propertyId, 'comments'));
    for (const cDoc of commentsSnap.docs) {
      await deleteDoc(cDoc.ref).catch(() => {});
    }
  } catch (_) {}

  // 2. Delete closing soldRecord BEFORE deleting parent property (rule checks parent exists/ownerId)
  try {
    await deleteDoc(doc(db, 'properties', propertyId, 'soldRecords', 'closing'));
  } catch (_) {}

  // 3. Delete related visit/buy requests
  try {
    const reqQ = isAdminDelete
      ? query(collection(db, 'requests'), where('propertyId', '==', propertyId), limit(100))
      : query(
          collection(db, 'requests'),
          where('ownerId', '==', state.user.uid),
          where('propertyId', '==', propertyId),
          limit(100)
        );
    const reqSnap = await getDocs(reqQ);
    for (const rDoc of reqSnap.docs) {
      await deleteDoc(rDoc.ref).catch(() => {});
    }
  } catch (_) {}

  // 4. Delete related notifications
  try {
    const notifQ = isAdminDelete
      ? query(collection(db, 'notifications'), where('relatedId', '==', propertyId), limit(100))
      : query(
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

  // 5. Remove current user's bookmark if present
  try {
    await deleteDoc(doc(db, 'users', state.user.uid, 'saved', propertyId));
  } catch (_) {}

  // 6. Delete the parent property document
  await deleteDoc(doc(db, 'properties', propertyId));

  // 7. Purge from all local state, caches, AI activity & UI views
  removePropertyFromLocalState(propertyId);
  renderAllViews();
}

async function handleDeleteListing(propertyId) {
  if (!requireVerifiedUser('delete a listing')) return;
  const path = `properties/${propertyId}`;
  try {
    await purgePropertyEverywhere(propertyId, false);
    state.pendingDeleteId = null;
    showToast('Property completely deleted from all sections.');
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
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
  if (!user || !user.emailVerified) return;
  const userRef = doc(db, 'users', user.uid);
  const path = `users/${user.uid}`;
  try {
    const docSnap = await getDoc(userRef);
    if (!docSnap.exists()) {
      const initialProfile = {
        uid: user.uid,
        displayName: (user.displayName || user.email?.split('@')[0] || 'Gharana User').slice(0, 80),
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
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

async function handleAvatarUpload(e) {
  const file = e.target.files?.[0];
  if (!file || !requireVerifiedUser('update your profile photo')) return;
  try {
    const base64 = await compressImageToBase64(file, {
      maxWidth: 320,
      maxHeight: 320,
      maxChars: 95000,
      quality: 0.72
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
  if (!requireVerifiedUser('save profile changes')) return;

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

let pendingVerificationBase64 = '';

async function handleVerificationFilePreview(e) {
  const file = e.target.files?.[0];
  const preview = document.getElementById('verify-doc-preview');
  if (!file) return;
  try {
    pendingVerificationBase64 = await compressImageToBase64(file, {
      maxWidth: 900,
      maxHeight: 700,
      maxChars: 160000,
      quality: 0.75
    });
    if (preview) {
      preview.innerHTML = `<img src="${escapeHtml(pendingVerificationBase64)}" alt="Document preview" class="w-full h-36 object-cover rounded-xl border border-hairline" />`;
    }
  } catch (err) {
    showToast(err instanceof Error ? err.message : 'Could not process document image.', 'error');
  }
}

async function handleVerificationSubmit(e) {
  e.preventDefault();
  if (!requireVerifiedUser('submit verification documents')) return;

  const docType = document.getElementById('verify-doc-type').value;
  const docNumberMasked = document.getElementById('verify-doc-num').value.trim();
  const docImageBase64 = pendingVerificationBase64 || state.verificationRequest?.docImageBase64 || '';

  if (!docImageBase64) {
    showToast('Please select a document image to upload.', 'error');
    return;
  }

  const displayName = (state.profile?.displayName || state.user.displayName || 'Gharana User').slice(0, 80);

  try {
    const batch = writeBatch(db);
    const vrRef = doc(db, 'verificationRequests', state.user.uid);
    const userRef = doc(db, 'users', state.user.uid);

    if (state.verificationRequest) {
      batch.update(vrRef, {
        displayName,
        docType,
        docNumberMasked,
        docImageBase64,
        status: 'pending',
        reviewNote: '',
        updatedAt: serverTimestamp()
      });
    } else {
      batch.set(vrRef, {
        userId: state.user.uid,
        displayName,
        docType,
        docNumberMasked,
        docImageBase64,
        status: 'pending',
        reviewNote: '',
        submittedAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    }

    batch.update(userRef, {
      verificationStatus: 'pending',
      updatedAt: serverTimestamp()
    });

    await batch.commit();
    await syncPublicProfileDoc(state.user.uid, {
      ...(state.profile || { displayName }),
      verificationStatus: 'pending'
    });
    pendingVerificationBase64 = '';
    showToast('Trust document submitted for verification.');
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `verificationRequests/${state.user.uid}`);
  }
}

async function handleAdminVerificationAction(targetUid, nextStatus, customNote = '') {
  if (!isUserAdmin()) return;
  const noteInputEl = document.getElementById(`admin-verify-note-${targetUid}`);
  const rawNote = (customNote || noteInputEl?.value || '').trim();
  const reviewNote = (
    rawNote ||
    (nextStatus === 'verified' ? 'Verified by Gharana Trust Desk' : 'Please upload a clearer ID scan.')
  ).slice(0, 250);

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'verificationRequests', targetUid), {
      status: nextStatus,
      reviewNote,
      updatedAt: serverTimestamp()
    });
    batch.update(doc(db, 'users', targetUid), {
      verificationStatus: nextStatus,
      updatedAt: serverTimestamp()
    });

    const userPropsSnap = await getDocs(
      query(collection(db, 'properties'), where('ownerId', '==', targetUid), limit(50))
    );
    userPropsSnap.forEach((propDoc) => {
      batch.update(propDoc.ref, {
        ownerVerified: nextStatus === 'verified',
        updatedAt: serverTimestamp()
      });
    });

    await batch.commit();
    try {
      await updateDoc(doc(db, 'publicProfiles', targetUid), {
        verificationStatus: nextStatus,
        updatedAt: serverTimestamp()
      });
    } catch (pubErr) {
      console.warn('Public profile verification update skipped:', pubErr);
    }
    await createAppNotification({
      userId: targetUid,
      type: 'verification_update',
      title: nextStatus === 'verified' ? 'Identity Document Verified' : 'Document Verification Update',
      body:
        nextStatus === 'verified'
          ? 'Your trust verification was approved. All your listings now display Document Verified.'
          : `Verification update: ${reviewNote}`.slice(0, 280),
      relatedId: targetUid,
      targetView: 'verify'
    });
    showToast(`User verification marked as ${nextStatus}.`);
  } catch (err) {
    showToast('Could not update verification status.', 'error');
    handleFirestoreError(err, OperationType.UPDATE, `verificationRequests/${targetUid}`);
  }
}

// ---------- Two-Party Property Buy / Sale Closing & Document Upload System ----------

function renderClosingDocPreview(elId, base64, docName, emptyText) {
  const el = document.getElementById(elId);
  if (!el) return;
  if (base64) {
    el.innerHTML = `
      <img src="${escapeHtml(base64)}" alt="${escapeHtml(docName || 'Document')}" class="w-full h-24 object-cover rounded-lg border border-hairline mb-1" />
      <span class="block truncate font-medium text-primary-theme">${escapeHtml(docName || 'Uploaded Document')}</span>
    `;
  } else {
    el.textContent = emptyText;
  }
}

function renderSoldDocsModalUI() {
  const s = state.soldModalState;
  const isSeller = s.role === 'seller';
  const isSaleVerified = s.adminVerificationStatus === 'verified';
  const isSaleRejected = s.adminVerificationStatus === 'rejected';
  const isCompleted = s.closingStatus === 'completed' && !isSaleRejected;

  const sellerBadge = document.getElementById('sold-seller-step-badge');
  const buyerBadge = document.getElementById('sold-buyer-step-badge');
  const overallBadge = document.getElementById('sold-overall-badge');
  const infoNote = document.getElementById('sold-docs-info-note');
  const sellerTag = document.getElementById('sold-seller-role-tag');
  const buyerTag = document.getElementById('sold-buyer-role-tag');
  const buyerSelectWrap = document.getElementById('sold-buyer-select-wrap');
  const buyerSelect = document.getElementById('sold-buyer-select');
  const buyerNameInput = document.getElementById('sold-buyer-name');
  const amountInput = document.getElementById('sold-amount-input');
  const dateInput = document.getElementById('sold-date-input');
  const sellerPropInput = document.getElementById('sold-property-doc-input');
  const sellerPayInput = document.getElementById('sold-payment-doc-input');
  const sellerNotesInput = document.getElementById('sold-notes-input');
  const buyerDocInput = document.getElementById('sold-buyer-doc-input');
  const buyerPayInput = document.getElementById('sold-buyer-payment-input');
  const buyerNotesInput = document.getElementById('sold-buyer-notes-input');
  const submitBtn = document.getElementById('sold-docs-submit-btn');

  if (sellerBadge) {
    sellerBadge.textContent = s.sellerSubmitted ? '1. Seller Docs: Uploaded ✓' : '1. Seller Docs: Pending';
    sellerBadge.style.color = s.sellerSubmitted ? 'var(--status-verified)' : 'var(--text-secondary)';
  }
  if (buyerBadge) {
    buyerBadge.textContent = s.buyerSubmitted ? '2. Buyer Docs: Uploaded ✓' : '2. Buyer Docs: Pending';
    buyerBadge.style.color = s.buyerSubmitted ? 'var(--status-verified)' : 'var(--text-secondary)';
  }
  if (overallBadge) {
    if (isSaleVerified) {
      overallBadge.textContent = 'Completed · Sale Verified ✓';
    } else if (isSaleRejected) {
      overallBadge.textContent = 'Rejected by Admin · Re-upload Docs';
    } else if (isCompleted) {
      overallBadge.textContent = 'Completed · Pending Admin Verify';
    } else {
      overallBadge.textContent =
        s.sellerSubmitted && !s.buyerSubmitted
          ? 'Waiting for Buyer Upload'
          : !s.sellerSubmitted && s.buyerSubmitted
            ? 'Waiting for Seller Upload'
            : 'Awaiting Both Parties';
    }
  }
  if (infoNote) {
    if (isSaleRejected && s.adminReviewNote) {
      infoNote.textContent = `Admin Review Note: ${s.adminReviewNote} — Re-upload corrected documents below to re-submit for sale verification.`;
      infoNote.style.color = 'var(--status-danger)';
    } else if (isSaleVerified) {
      infoNote.textContent = `Sale Verified by Gharana Admin${s.adminReviewNote ? `: ${s.adminReviewNote}` : '.'}`;
      infoNote.style.color = 'var(--status-verified)';
    } else {
      infoNote.textContent =
        'Both buyer and seller documents & payment proofs are stored privately and shared only between the buyer, seller, and trust admin. Property marks Sold automatically once both sides complete their upload.';
      infoNote.style.color = '';
    }
  }

  if (sellerTag) {
    sellerTag.textContent = isSeller ? (isCompleted ? 'Your Upload ✓' : 'Your Upload') : 'Seller Upload (Read-Only)';
  }
  if (buyerTag) {
    buyerTag.textContent = !isSeller ? (isCompleted ? 'Your Upload ✓' : 'Your Upload') : 'Buyer Upload (Read-Only)';
  }

  // Seller buyer-picker dropdown visibility & lock
  if (buyerSelectWrap) {
    buyerSelectWrap.classList.toggle('hidden', !isSeller);
  }
  if (buyerSelect) {
    buyerSelect.disabled = !isSeller || isCompleted || s.buyerSubmitted;
  }

  if (buyerNameInput) {
    buyerNameInput.value = s.buyerName || '';
    buyerNameInput.readOnly = !isSeller || isCompleted || s.buyerSubmitted;
  }
  if (amountInput) {
    amountInput.value = s.saleAmount ? String(s.saleAmount) : '';
    amountInput.readOnly = isCompleted || (!isSeller && s.sellerSubmitted);
  }
  if (dateInput) {
    dateInput.value = s.soldDate || new Date().toISOString().slice(0, 10);
    dateInput.readOnly = isCompleted || (!isSeller && s.sellerSubmitted);
  }

  // Enable only the active user's inputs (and disable both if completed)
  const canEditSeller = isSeller && !isCompleted;
  const canEditBuyer = !isSeller && !isCompleted;

  if (sellerPropInput) sellerPropInput.classList.toggle('hidden', !canEditSeller);
  if (sellerPayInput) sellerPayInput.classList.toggle('hidden', !canEditSeller);
  if (sellerNotesInput) {
    sellerNotesInput.value = s.sellerNotes || '';
    sellerNotesInput.readOnly = !canEditSeller;
  }

  if (buyerDocInput) buyerDocInput.classList.toggle('hidden', !canEditBuyer);
  if (buyerPayInput) buyerPayInput.classList.toggle('hidden', !canEditBuyer);
  if (buyerNotesInput) {
    buyerNotesInput.value = s.buyerNotes || '';
    buyerNotesInput.readOnly = !canEditBuyer;
  }

  renderClosingDocPreview(
    'sold-property-doc-preview',
    s.sellerPropertyDocBase64,
    s.sellerPropertyDocName,
    canEditSeller ? 'Upload registry, sale deed, or allotment copy' : 'Seller has not uploaded property deed yet'
  );
  renderClosingDocPreview(
    'sold-payment-doc-preview',
    s.sellerPaymentDocBase64,
    s.sellerPaymentDocName,
    canEditSeller ? 'Upload payment acknowledgment or bank credit proof' : 'Seller has not uploaded payment receipt yet'
  );
  renderClosingDocPreview(
    'sold-buyer-doc-preview',
    s.buyerDocBase64,
    s.buyerDocName,
    canEditBuyer ? 'Upload buyer Aadhaar/PAN or signed sale agreement' : 'Buyer has not uploaded document yet'
  );
  renderClosingDocPreview(
    'sold-buyer-payment-preview',
    s.buyerPaymentDocBase64,
    s.buyerPaymentDocName,
    canEditBuyer ? 'Upload RTGS/NEFT/UPI/cheque payment proof' : 'Buyer has not uploaded payment proof yet'
  );

  if (submitBtn) {
    submitBtn.classList.toggle('hidden', isCompleted);
    if (!isCompleted) {
      if (isSeller) {
        submitBtn.textContent = s.buyerSubmitted
          ? 'Upload Seller Docs & Complete Sale'
          : s.buyerId
            ? 'Save Seller Docs & Notify Buyer'
            : 'Save Seller Docs (Awaiting Buyer)';
      } else {
        submitBtn.textContent = s.sellerSubmitted
          ? 'Upload Buyer Docs & Complete Buy'
          : 'Upload Buyer Docs & Notify Seller';
      }
    }
  }
}

async function openSoldDocsModal(propertyItem, returnViewAfterSold = null, linkedRequest = null) {
  if (!requireVerifiedUser('upload buy/sale closing documents')) return;
  const modal = document.getElementById('sold-docs-modal');
  const form = document.getElementById('sold-docs-form');
  if (!modal || !form || !propertyItem) return;

  form.reset();
  const isSeller = state.user.uid === propertyItem.ownerId;
  const todayStr = new Date().toISOString().slice(0, 10);

  let activeRequest = linkedRequest;
  if (!isSeller && !activeRequest) {
    activeRequest =
      state.outgoingRequests.find(
        (r) => r.propertyId === propertyItem.id && (r.status === 'Accepted' || r.status === 'Completed')
      ) || null;
  }

  state.soldModalState = {
    propertyId: propertyItem.id,
    propertyTitle: propertyItem.title || 'Property Listing',
    ownerId: propertyItem.ownerId || '',
    sellerName: propertyItem.ownerName || (isSeller ? state.profile?.displayName || state.user.displayName || 'Gharana Owner' : 'Property Owner'),
    role: isSeller ? 'seller' : 'buyer',
    buyerId: isSeller ? (activeRequest?.requesterId || '') : state.user.uid,
    requestId: activeRequest?.id || '',
    buyerName: isSeller
      ? activeRequest?.requesterName || ''
      : (state.profile?.displayName || state.user.displayName || 'Gharana Buyer').slice(0, 80),
    saleAmount: Number(propertyItem.price) || 0,
    soldDate: todayStr,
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
    closingStatus: isSeller ? 'awaiting_buyer' : 'awaiting_seller',
    adminVerificationStatus: 'pending',
    adminReviewNote: '',
    existingCreatedAt: null,
    returnViewAfterSold
  };

  document.getElementById('sold-property-id').value = propertyItem.id;
  document.getElementById('sold-docs-property-subtitle').textContent = `Listing: ${propertyItem.title || 'Property'}`;

  // Populate buyer dropdown for Seller
  const buyerSelect = document.getElementById('sold-buyer-select');
  const buyerSelectHint = document.getElementById('sold-buyer-select-hint');
  if (isSeller && buyerSelect) {
    const propertyReqs = state.incomingRequests
      .filter((r) => r.propertyId === propertyItem.id && r.status !== 'Declined')
      .sort((a, b) => {
        const score = (st) => (st === 'Accepted' || st === 'Completed' ? 0 : 1);
        return score(a.status) - score(b.status);
      });

    buyerSelect.innerHTML = `<option value="">-- Choose buyer from requests (optional while drafting) --</option>`;
    propertyReqs.forEach((req) => {
      const opt = document.createElement('option');
      opt.value = req.id;
      opt.textContent = `${req.requesterName} (${req.status}${req.visitDate ? ` · ${req.visitDate}` : ''})`;
      buyerSelect.appendChild(opt);
    });

    if (activeRequest) {
      buyerSelect.value = activeRequest.id;
    } else if (propertyReqs.length > 0 && propertyReqs[0].status !== 'Pending') {
      buyerSelect.value = propertyReqs[0].id;
      state.soldModalState.requestId = propertyReqs[0].id;
      state.soldModalState.buyerId = propertyReqs[0].requesterId;
      state.soldModalState.buyerName = propertyReqs[0].requesterName || '';
    }

    if (buyerSelectHint) {
      buyerSelectHint.textContent =
        propertyReqs.length === 0
          ? 'No visit/buy requests on this property yet. You can upload your seller documents now; once a buyer sends a request and you accept it, they can upload their buyer documents & payment proof.'
          : 'Select the buyer to link them to this closing so they can upload their buyer document & payment proof.';
    }
  }

  renderSoldDocsModalUI();
  modal.classList.remove('hidden');

  try {
    const existingSnap = await getDoc(doc(db, 'properties', propertyItem.id, 'soldRecords', 'closing'));
    if (existingSnap.exists() && state.soldModalState.propertyId === propertyItem.id) {
      const rec = existingSnap.data();
      // Support both two-party format and any earlier legacy record
      const isTwoPartyRecord = typeof rec.sellerSubmitted === 'boolean';
      state.soldModalState.existingCreatedAt = isTwoPartyRecord ? rec.createdAt || null : null;
      state.soldModalState.ownerId = rec.ownerId || state.soldModalState.ownerId;
      state.soldModalState.sellerName = rec.sellerName || state.soldModalState.sellerName;
      state.soldModalState.buyerId = rec.buyerId || state.soldModalState.buyerId;
      state.soldModalState.requestId = rec.requestId || state.soldModalState.requestId;
      state.soldModalState.buyerName = rec.buyerName || state.soldModalState.buyerName;
      state.soldModalState.saleAmount = Number(rec.saleAmount || state.soldModalState.saleAmount || 0);
      state.soldModalState.soldDate = rec.soldDate || todayStr;
      state.soldModalState.adminVerificationStatus = rec.adminVerificationStatus || 'pending';
      state.soldModalState.adminReviewNote = rec.adminReviewNote || '';

      if (isTwoPartyRecord) {
        state.soldModalState.sellerSubmitted = Boolean(rec.sellerSubmitted);
        state.soldModalState.sellerPropertyDocBase64 = rec.sellerPropertyDocBase64 || '';
        state.soldModalState.sellerPropertyDocName = rec.sellerPropertyDocName || '';
        state.soldModalState.sellerPaymentDocBase64 = rec.sellerPaymentDocBase64 || '';
        state.soldModalState.sellerPaymentDocName = rec.sellerPaymentDocName || '';
        state.soldModalState.sellerNotes = rec.sellerNotes || '';
        state.soldModalState.buyerSubmitted = Boolean(rec.buyerSubmitted);
        state.soldModalState.buyerDocBase64 = rec.buyerDocBase64 || '';
        state.soldModalState.buyerDocName = rec.buyerDocName || '';
        state.soldModalState.buyerPaymentDocBase64 = rec.buyerPaymentDocBase64 || '';
        state.soldModalState.buyerPaymentDocName = rec.buyerPaymentDocName || '';
        state.soldModalState.buyerNotes = rec.buyerNotes || '';
        state.soldModalState.closingStatus = rec.closingStatus || 'awaiting_buyer';
      } else {
        state.soldModalState.sellerSubmitted = Boolean(rec.propertyDocBase64 && rec.paymentDocBase64);
        state.soldModalState.sellerPropertyDocBase64 = rec.propertyDocBase64 || '';
        state.soldModalState.sellerPropertyDocName = rec.propertyDocName || '';
        state.soldModalState.sellerPaymentDocBase64 = rec.paymentDocBase64 || '';
        state.soldModalState.sellerPaymentDocName = rec.paymentDocName || '';
        state.soldModalState.sellerNotes = rec.notes || '';
      }

      if (isSeller && buyerSelect && state.soldModalState.requestId) {
        buyerSelect.value = state.soldModalState.requestId;
      }
      renderSoldDocsModalUI();
    } else if (!isSeller && !activeRequest) {
      closeSoldDocsModal();
      showToast('Ask the seller to accept your visit/buy request first before uploading closing docs.', 'error');
      return;
    }
  } catch (err) {
    console.warn('Could not load existing closing record:', err);
    if (!isSeller && !activeRequest) {
      closeSoldDocsModal();
      showToast('You need an accepted request or seller invitation to open buyer closing.', 'error');
    }
  }
}

async function openClosingForRequest(requestId, propertyId) {
  if (!requireVerifiedUser('open property buy/sale closing')) return;
  const reqObj =
    state.incomingRequests.find((r) => r.id === requestId) ||
    state.outgoingRequests.find((r) => r.id === requestId) ||
    null;

  let item =
    state.listings.find((l) => l.id === propertyId) ||
    state.myListings.find((l) => l.id === propertyId) ||
    state.viewedOwner?.listings?.find((l) => l.id === propertyId) ||
    null;

  if (!item && propertyId) {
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
    showToast('Property listing could not be loaded.', 'error');
    return;
  }

  await openSoldDocsModal(item, 'requests', reqObj);
}

function closeSoldDocsModal() {
  document.getElementById('sold-docs-modal')?.classList.add('hidden');
}

async function handleSoldDocFileChange(e, kind) {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const base64 = await compressImageToBase64(file, {
      maxWidth: 850,
      maxHeight: 650,
      maxChars: 145000,
      quality: 0.72
    });
    const safeName = (file.name || `${kind}.jpg`).slice(0, 100);
    const s = state.soldModalState;
    if (kind === 'sellerProperty') {
      s.sellerPropertyDocBase64 = base64;
      s.sellerPropertyDocName = safeName;
    } else if (kind === 'sellerPayment') {
      s.sellerPaymentDocBase64 = base64;
      s.sellerPaymentDocName = safeName;
    } else if (kind === 'buyerDoc') {
      s.buyerDocBase64 = base64;
      s.buyerDocName = safeName;
    } else if (kind === 'buyerPayment') {
      s.buyerPaymentDocBase64 = base64;
      s.buyerPaymentDocName = safeName;
    }
    renderSoldDocsModalUI();
  } catch (err) {
    showToast(err instanceof Error ? err.message : 'Could not process document image.', 'error');
  }
}

async function handleSoldDocsSubmit(e) {
  e.preventDefault();
  if (!requireVerifiedUser('upload property closing documents')) return;

  const s = state.soldModalState;
  const propertyId = s.propertyId;
  if (!propertyId) return;

  const isSeller = s.role === 'seller';
  const buyerNameInputVal = (document.getElementById('sold-buyer-name')?.value || '').trim().slice(0, 80);
  const saleAmount = Number(document.getElementById('sold-amount-input')?.value);
  const soldDate = (document.getElementById('sold-date-input')?.value || '').trim().slice(0, 32);
  const sellerNotes = (document.getElementById('sold-notes-input')?.value || '').trim().slice(0, 300);
  const buyerNotes = (document.getElementById('sold-buyer-notes-input')?.value || '').trim().slice(0, 300);

  if (!saleAmount || saleAmount <= 0) {
    showToast('Please enter a valid final sale amount.', 'error');
    return;
  }
  if (soldDate.length < 4) {
    showToast('Please choose a valid closing date.', 'error');
    return;
  }

  if (isSeller) {
    if (!s.sellerPropertyDocBase64) {
      showToast('Please upload the Seller Property / Sale Deed document.', 'error');
      return;
    }
    if (!s.sellerPaymentDocBase64) {
      showToast('Please upload the Seller Payment Receipt.', 'error');
      return;
    }
  } else {
    if (!s.requestId) {
      showToast('An accepted request from the seller is required to upload buyer closing docs.', 'error');
      return;
    }
    if (!s.buyerDocBase64) {
      showToast('Please upload the Buyer Document (ID / Signed Agreement).', 'error');
      return;
    }
    if (!s.buyerPaymentDocBase64) {
      showToast('Please upload the Buyer Payment Proof (UTR / Receipt).', 'error');
      return;
    }
    if ((buyerNameInputVal || s.buyerName).trim().length < 2) {
      showToast('Please enter the buyer name.', 'error');
      return;
    }
  }

  const submitBtn = document.getElementById('sold-docs-submit-btn');
  if (submitBtn) submitBtn.disabled = true;

  try {
    const batch = writeBatch(db);
    const closingRef = doc(db, 'properties', propertyId, 'soldRecords', 'closing');
    const propRef = doc(db, 'properties', propertyId);

    const nextSellerSubmitted = isSeller ? true : Boolean(s.sellerSubmitted);
    const nextBuyerSubmitted = !isSeller ? true : Boolean(s.buyerSubmitted);
    const nextClosingStatus =
      nextSellerSubmitted && nextBuyerSubmitted
        ? 'completed'
        : nextSellerSubmitted
          ? 'awaiting_buyer'
          : 'awaiting_seller';

    const resolvedSellerName = (
      s.sellerName ||
      (isSeller ? state.profile?.displayName || state.user.displayName : '') ||
      'Property Owner'
    )
      .trim()
      .slice(0, 80);
    const safeSellerName = resolvedSellerName.length >= 2 ? resolvedSellerName : 'Property Owner';

    const resolvedBuyerName = (buyerNameInputVal || s.buyerName || '').trim().slice(0, 80);
    const safeBuyerName =
      nextBuyerSubmitted && resolvedBuyerName.length < 2 ? 'Property Buyer' : resolvedBuyerName;

    if (!s.existingCreatedAt) {
      const createPayload = {
        propertyId,
        ownerId: s.ownerId || (isSeller ? state.user.uid : ''),
        buyerId: isSeller ? s.buyerId || '' : state.user.uid,
        requestId: s.requestId || '',
        sellerName: safeSellerName,
        buyerName: safeBuyerName,
        saleAmount,
        soldDate,
        sellerSubmitted: nextSellerSubmitted,
        sellerPropertyDocBase64: isSeller ? s.sellerPropertyDocBase64 : '',
        sellerPropertyDocName: isSeller ? (s.sellerPropertyDocName || 'Property Deed').slice(0, 100) : '',
        sellerPaymentDocBase64: isSeller ? s.sellerPaymentDocBase64 : '',
        sellerPaymentDocName: isSeller ? (s.sellerPaymentDocName || 'Payment Receipt').slice(0, 100) : '',
        sellerNotes: isSeller ? sellerNotes : '',
        buyerSubmitted: nextBuyerSubmitted,
        buyerDocBase64: !isSeller ? s.buyerDocBase64 : '',
        buyerDocName: !isSeller ? (s.buyerDocName || 'Buyer Document').slice(0, 100) : '',
        buyerPaymentDocBase64: !isSeller ? s.buyerPaymentDocBase64 : '',
        buyerPaymentDocName: !isSeller ? (s.buyerPaymentDocName || 'Buyer Payment Proof').slice(0, 100) : '',
        buyerNotes: !isSeller ? buyerNotes : '',
        closingStatus: nextClosingStatus,
        adminVerificationStatus: 'pending',
        adminReviewNote: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      };
      batch.set(closingRef, createPayload);
    } else if (isSeller) {
      batch.update(closingRef, {
        buyerId: s.buyerId || '',
        requestId: s.requestId || '',
        buyerName: safeBuyerName,
        sellerName: safeSellerName,
        saleAmount,
        soldDate,
        sellerSubmitted: true,
        sellerPropertyDocBase64: s.sellerPropertyDocBase64,
        sellerPropertyDocName: (s.sellerPropertyDocName || 'Property Deed').slice(0, 100),
        sellerPaymentDocBase64: s.sellerPaymentDocBase64,
        sellerPaymentDocName: (s.sellerPaymentDocName || 'Payment Receipt').slice(0, 100),
        sellerNotes,
        closingStatus: nextClosingStatus,
        adminVerificationStatus: 'pending',
        adminReviewNote: '',
        updatedAt: serverTimestamp()
      });
    } else {
      batch.update(closingRef, {
        buyerId: state.user.uid,
        requestId: s.requestId,
        buyerName: safeBuyerName,
        buyerSubmitted: true,
        buyerDocBase64: s.buyerDocBase64,
        buyerDocName: (s.buyerDocName || 'Buyer Document').slice(0, 100),
        buyerPaymentDocBase64: s.buyerPaymentDocBase64,
        buyerPaymentDocName: (s.buyerPaymentDocName || 'Buyer Payment Proof').slice(0, 100),
        buyerNotes,
        closingStatus: nextClosingStatus,
        adminVerificationStatus: 'pending',
        adminReviewNote: '',
        updatedAt: serverTimestamp()
      });
    }

    // Auto-accept linked Pending request if Seller linked a buyer directly from closing modal
    if (isSeller && s.requestId) {
      const linkedReq = state.incomingRequests.find((r) => r.id === s.requestId);
      if (linkedReq && linkedReq.status === 'Pending') {
        batch.update(doc(db, 'requests', s.requestId), {
          status: 'Accepted',
          ownerNote: linkedReq.ownerNote || 'Selected for property purchase closing',
          updatedAt: serverTimestamp()
        });
      }
    }

    // Mark property Sold ONLY when BOTH buyer & seller have uploaded; if seller starts first, set Booked
    if (nextClosingStatus === 'completed') {
      batch.update(propRef, {
        status: 'Sold',
        updatedAt: serverTimestamp()
      });
    } else if (isSeller) {
      const currentProp =
        state.myListings.find((l) => l.id === propertyId) ||
        state.listings.find((l) => l.id === propertyId);
      if (currentProp && currentProp.status === 'Available') {
        batch.update(propRef, {
          status: 'Booked',
          updatedAt: serverTimestamp()
        });
      }
    }

    await batch.commit();

    // Send real-time notification to the other party
    const targetTitle = (s.propertyTitle || 'Property').slice(0, 55);
    if (nextClosingStatus === 'completed') {
      const otherUid = isSeller ? s.buyerId : s.ownerId;
      if (otherUid) {
        await createAppNotification({
          userId: otherUid,
          type: 'property_sold',
          title: `Purchase completed: ${targetTitle}`,
          body: `Both buyer and seller uploaded documents & payment proofs (${formatINR(saleAmount, 'Sale')}). Property is now marked Sold.`,
          relatedId: propertyId,
          targetView: 'property-detail'
        });
      }
      await createAppNotification({
        userId: state.user.uid,
        type: 'property_sold',
        title: `Purchase completed: ${targetTitle}`,
        body: `All closing documents & payment proofs from both buyer and seller are verified. Listing marked Sold.`,
        relatedId: propertyId,
        targetView: 'property-detail'
      });
      showToast('Both buyer & seller docs uploaded! Property purchase completed and marked Sold.');
    } else if (isSeller) {
      if (s.buyerId) {
        await createAppNotification({
          userId: s.buyerId,
          type: 'property_sold',
          title: `Upload buyer docs: ${targetTitle}`,
          body: `Seller uploaded property deed & payment receipt. Upload your buyer document & payment proof to complete purchase.`,
          relatedId: propertyId,
          targetView: 'property-detail'
        });
        showToast('Seller docs saved! Buyer notified to upload their docs & payment proof.');
      } else {
        showToast('Seller docs saved! Accept & link a buyer request so they can upload buyer docs.');
      }
    } else {
      if (s.ownerId) {
        await createAppNotification({
          userId: s.ownerId,
          type: 'property_sold',
          title: `Buyer docs uploaded: ${targetTitle}`,
          body: `${safeBuyerName} uploaded buyer document & payment proof. Upload your property deed & receipt to finalize Sold status.`,
          relatedId: propertyId,
          targetView: 'property-detail'
        });
      }
      showToast('Buyer docs & payment proof uploaded! Seller notified to complete their upload.');
    }

    const returnView = s.returnViewAfterSold;
    closeSoldDocsModal();
    if (state.currentDetailProperty?.id === propertyId) {
      const updatedProp = {
        ...state.currentDetailProperty,
        status: nextClosingStatus === 'completed' ? 'Sold' : state.currentDetailProperty.status
      };
      state.currentDetailProperty = updatedProp;
      renderPropertyDetailPage(updatedProp);
    }
    if (returnView) switchView(returnView);
  } catch (err) {
    showToast('Could not save closing documents. Please verify all inputs.', 'error');
    handleFirestoreError(err, OperationType.WRITE, `properties/${propertyId}/soldRecords/closing`);
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
}

// ---------- In-App Notifications System ----------

async function createAppNotification({ userId, type, title, body, relatedId = '', targetView = 'explore' }) {
  if (!state.user || !state.user.emailVerified || !userId) return;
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

function openNotificationsDrawer(initialTab = null) {
  if (initialTab === 'alerts' || initialTab === 'messages') {
    state.activeNotifTab = initialTab;
  }
  document.getElementById('notifications-modal')?.classList.remove('hidden');
  renderNotificationsDrawer();
}

function closeNotificationsDrawer() {
  document.getElementById('notifications-modal')?.classList.add('hidden');
}

function setNotificationsDrawerTab(tab) {
  state.activeNotifTab = tab === 'messages' ? 'messages' : 'alerts';
  renderNotificationsDrawer();
}

async function markAllNotificationsRead() {
  if (!state.user) return;
  const unreadAlerts = state.notifications.filter((n) => !n.isRead);
  const unreadMsgs = state.adminMessages.filter((m) => !m.isRead);
  if (unreadAlerts.length === 0 && unreadMsgs.length === 0) return;

  try {
    const batch = writeBatch(db);
    unreadAlerts.slice(0, 25).forEach((n) => {
      batch.update(doc(db, 'notifications', n.id), { isRead: true });
    });
    unreadMsgs.slice(0, 25).forEach((m) => {
      batch.update(doc(db, 'adminMessages', m.id), { isRead: true });
    });
    await batch.commit();
    showToast('All alerts & messages marked read.');
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'notifications');
  }
}

async function handleAdminMessageRead(msgId) {
  const msg = state.adminMessages.find((m) => m.id === msgId);
  if (!msg || msg.isRead) return;
  try {
    await updateDoc(doc(db, 'adminMessages', msgId), { isRead: true });
  } catch (err) {
    console.warn('Could not mark admin message read:', err);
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

  if (item.type === 'admin_message') {
    state.activeNotifTab = 'messages';
    renderNotificationsDrawer();
    return;
  }

  closeNotificationsDrawer();
  if (item.targetView === 'requests') {
    state.activeRequestTab = item.type === 'visit_request' ? 'incoming' : 'outgoing';
    switchView('requests');
  } else if (item.targetView === 'property-detail' && item.relatedId) {
    openPropertyDetail(item.relatedId);
  } else {
    switchView(item.targetView || 'explore');
  }
}

function renderNotificationsDrawer() {
  const container = document.getElementById('notifications-list-container');
  const markAllBtn = document.getElementById('notifications-mark-all-btn');
  const alertsCountEl = document.getElementById('notif-alerts-count');
  const messagesCountEl = document.getElementById('notif-messages-count');

  if (alertsCountEl) alertsCountEl.textContent = String(state.notifications.length);
  if (messagesCountEl) messagesCountEl.textContent = String(state.adminMessages.length);

  document.querySelectorAll('.notif-drawer-tab-btn').forEach((btn) => {
    const active = btn.getAttribute('data-notif-tab') === state.activeNotifTab;
    btn.classList.toggle('btn-accent', active);
    btn.classList.toggle('text-secondary-theme', !active);
  });

  if (!container) return;

  if (!state.user) {
    markAllBtn?.classList.add('hidden');
    container.innerHTML = `
      <div class="surface-subtle rounded-2xl p-6 text-center space-y-3 mt-4">
        <p class="font-display text-lg font-semibold text-primary-theme">Sign in for live alerts</p>
        <p class="text-xs text-secondary-theme">Get notified immediately when visit requests, status updates, verification results, or admin messages arrive.</p>
        <button type="button" id="notif-signin-btn" class="btn-accent px-5 py-2 rounded-xl text-xs font-semibold cursor-pointer">
          Sign In
        </button>
      </div>
    `;
    document.getElementById('notif-signin-btn')?.addEventListener('click', () => {
      closeNotificationsDrawer();
      openAuthModal('signin');
    });
    return;
  }

  if (!state.user.emailVerified) {
    markAllBtn?.classList.add('hidden');
    container.innerHTML = `
      <div class="surface-subtle rounded-2xl p-6 text-center space-y-2 mt-4">
        <p class="font-display text-base font-semibold text-primary-theme">Verify your email</p>
        <p class="text-xs text-secondary-theme">Once your email address is verified, live notifications and admin messages appear here.</p>
      </div>
    `;
    return;
  }

  const unreadAlerts = state.notifications.filter((n) => !n.isRead).length;
  const unreadMsgs = state.adminMessages.filter((m) => !m.isRead).length;
  markAllBtn?.classList.toggle('hidden', unreadAlerts + unreadMsgs === 0);

  if (state.activeNotifTab === 'messages') {
    if (state.adminMessages.length === 0) {
      container.innerHTML = `
        <div class="surface-subtle rounded-2xl p-8 text-center mt-4">
          <p class="font-display text-lg font-semibold text-primary-theme mb-1">No admin messages</p>
          <p class="text-xs text-secondary-theme">Direct messages from the Gharana administration desk will appear here.</p>
        </div>
      `;
      return;
    }

    container.innerHTML = state.adminMessages
      .map((m) => {
        const timeLabel = formatRequestTime(m.createdAt);
        const unreadDot = !m.isRead
          ? `<span class="w-2 h-2 rounded-full shrink-0 mt-1.5" style="background-color: var(--accent-primary);"></span>`
          : '';
        return `
          <div
            data-admin-msg-id="${escapeHtml(m.id)}"
            class="w-full text-left rounded-xl p-4 border transition-colors cursor-pointer space-y-2 ${
              m.isRead
                ? 'border-hairline bg-transparent hover:bg-[var(--bg-subtle)]'
                : 'border-[var(--accent-primary)]/40 accent-soft-bg'
            }"
          >
            <div class="flex items-start justify-between gap-2.5">
              <div class="min-w-0 flex-1">
                <p class="text-[10px] font-semibold uppercase tracking-wide accent-text">From ${escapeHtml(m.adminName || 'Gharana Admin')}</p>
                <p class="text-xs font-semibold text-primary-theme mt-0.5">${escapeHtml(m.subject)}</p>
              </div>
              ${unreadDot}
            </div>
            <p class="text-xs text-secondary-theme leading-relaxed whitespace-pre-line break-words">${escapeHtml(m.message)}</p>
            <div class="flex items-center justify-between gap-2 pt-1">
              <span class="text-[10px] text-muted-theme">${escapeHtml(timeLabel)}</span>
              ${
                m.relatedPropertyId && !state.deletedPropertyIds.has(m.relatedPropertyId)
                  ? `<button type="button" data-admin-msg-prop="${escapeHtml(m.relatedPropertyId)}" data-msg-id="${escapeHtml(m.id)}" class="text-[11px] font-semibold accent-text hover:underline cursor-pointer">View Property →</button>`
                  : `<span class="text-[10px] text-muted-theme">${m.isRead ? 'Read' : 'Tap to mark read'}</span>`
              }
            </div>
          </div>
        `;
      })
      .join('');

    container.querySelectorAll('[data-admin-msg-id]').forEach((card) => {
      card.addEventListener('click', (e) => {
        if (e.target.closest('[data-admin-msg-prop]')) return;
        const msgId = card.getAttribute('data-admin-msg-id');
        if (msgId) handleAdminMessageRead(msgId);
      });
    });

    container.querySelectorAll('[data-admin-msg-prop]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const msgId = btn.getAttribute('data-msg-id');
        const propId = btn.getAttribute('data-admin-msg-prop');
        if (msgId) await handleAdminMessageRead(msgId);
        closeNotificationsDrawer();
        if (propId) openPropertyDetail(propId);
      });
    });
    return;
  }

  const visibleNotifications = state.notifications.filter(
    (n) => !n.relatedId || !state.deletedPropertyIds.has(n.relatedId)
  );

  if (visibleNotifications.length === 0) {
    container.innerHTML = `
      <div class="surface-subtle rounded-2xl p-8 text-center mt-4">
        <p class="font-display text-lg font-semibold text-primary-theme mb-1">All caught up</p>
        <p class="text-xs text-secondary-theme">New visit requests, replies, sale closures, and verification updates will appear here in real time.</p>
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
    code === 'auth/popup-blocked' ||
    code === 'auth/operation-not-supported-in-this-environment' ||
    isEmbeddedAndroidWebView()
  ) {
    return 'This Android WebView or browser blocked Google popup login. Please use Email & Password above or open Gharana in Chrome.';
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
  modal?.classList.remove('hidden');
}

function closeAuthModal() {
  document.getElementById('auth-modal')?.classList.add('hidden');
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
    const msg = getFriendlyAuthError(err);
    if (errEl) {
      errEl.textContent = msg;
      errEl.classList.remove('hidden');
    }
    showToast(msg, 'error');
    console.error('Sign in error:', err);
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
      state.authCooldowns.verifyEmailUntil = Date.now() + 60000;
      closeAuthModal();
      showToast('Account created! Check your inbox (and Spam folder) for the verification link.');
    } else {
      const cred = await signInWithEmail(email, password);
      closeAuthModal();
      if (cred.user && !cred.user.emailVerified) {
        showToast('Signed in. Verify your email address to unlock full actions.');
      } else {
        showToast('Signed in with email.');
      }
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

async function handleRequestStatusAction(requestId, nextStatus, ownerNote = '') {
  if (!requireVerifiedUser('update visit request status')) return;
  const reqObj = state.incomingRequests.find((r) => r.id === requestId);
  const path = `requests/${requestId}`;
  try {
    await updateDoc(doc(db, 'requests', requestId), {
      status: nextStatus,
      ownerNote: ownerNote.slice(0, 250),
      updatedAt: serverTimestamp()
    });
    if (reqObj && reqObj.requesterId) {
      await createAppNotification({
        userId: reqObj.requesterId,
        type: 'request_update',
        title: `Visit request ${nextStatus}`,
        body: `Your visit request for "${(reqObj.propertyTitle || 'Property').slice(0, 65)}" was marked ${nextStatus}${ownerNote ? `: ${ownerNote.slice(0, 80)}` : '.'}`,
        relatedId: requestId,
        targetView: 'requests'
      });
    }
    showToast(`Request marked as ${nextStatus}.`);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

async function handleCancelOutgoingRequest(requestId) {
  if (!requireVerifiedUser('cancel a visit request')) return;
  const path = `requests/${requestId}`;
  try {
    await deleteDoc(doc(db, 'requests', requestId));
    showToast('Outgoing visit request cancelled.');
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

function detachUserListeners() {
  [
    'profile',
    'saved',
    'myListings',
    'incomingRequests',
    'outgoingRequests',
    'verification',
    'adminVerifications',
    'adminUsers',
    'adminProperties',
    'adminSoldRecords',
    'adminSentMessages',
    'adminMessages',
    'notifications'
  ].forEach((key) => {
    if (typeof state.unsubs[key] === 'function') {
      state.unsubs[key]();
      state.unsubs[key] = null;
    }
  });
  state.profile = null;
  state.publicProfileSyncedUid = null;
  state.verificationRequest = null;
  state.adminRequests = [];
  state.adminUsers = [];
  state.adminProperties = [];
  state.adminSoldRecords = [];
  state.adminSentMessages = [];
  state.adminMessages = [];
  state.adminMessagesLoaded = false;
  state.initialAdminMessagesLoaded = false;
  state.knownAdminMessageIds.clear();
  state.adminPendingDeletePropId = null;
  state.adminGateUnlocked = false;
  state.adminPendingAfterSignIn = false;
  state.myListings = [];
  state.incomingRequests = [];
  state.outgoingRequests = [];
  state.notifications = [];
  state.notificationsLoaded = false;
  state.initialNotificationsLoaded = false;
  state.knownNotificationIds.clear();
  state.savedMap.clear();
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
            if (state.user?.emailVerified && state.savedMap.has(removedId)) {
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

      renderExploreView();
      renderSearchView();
      renderSavedView();
      renderProfileView();
      renderRequestsView();
      if (state.activeView === 'property-detail' && state.currentDetailProperty) {
        const refreshed = docs.find((d) => d.id === state.currentDetailProperty.id);
        if (refreshed) {
          state.currentDetailProperty = refreshed;
          renderPropertyDetailPage(refreshed);
        }
      }
    },
    (err) => {
      state.unsubs.publicListings = null;
      state.initialListingsLoaded = true;
      renderExploreView();
      renderSearchView();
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
      renderExploreView();
      renderSearchView();
      renderSavedView();
      renderProfileView();
      renderOwnerProfileView();
    },
    (err) => {
      state.savedLoaded = true;
      renderSavedView();
      renderProfileView();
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
      renderMyListingsView();
      renderProfileView();
      renderSettingsView();
    },
    (err) => {
      state.myListingsLoaded = true;
      renderMyListingsView();
      renderProfileView();
      handleFirestoreError(err, OperationType.LIST, 'properties');
    }
  );
}

function attachUserListeners(user) {
  detachUserListeners();
  const uid = user.uid;

  state.unsubs.profile = onSnapshot(
    doc(db, 'users', uid),
    (docSnap) => {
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
        renderVerifyView();
      }
    },
    (err) => handleFirestoreError(err, OperationType.GET, `users/${uid}`)
  );

  attachSavedListener(uid);
  attachMyListingsListener(uid);

  state.unsubs.incomingRequests = onSnapshot(
    query(collection(db, 'requests'), where('ownerId', '==', uid), limit(50)),
    (snap) => {
      const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      items.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
      state.incomingRequests = items;
      renderRequestsView();
      renderProfileView();
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'requests')
  );

  state.unsubs.outgoingRequests = onSnapshot(
    query(collection(db, 'requests'), where('requesterId', '==', uid), limit(50)),
    (snap) => {
      const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      items.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
      state.outgoingRequests = items;
      renderRequestsView();
      renderProfileView();
      if (state.activeView === 'property-detail' && state.currentDetailProperty) {
        renderPropertyDetailPage(state.currentDetailProperty);
      }
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'requests')
  );

  state.unsubs.verification = onSnapshot(
    doc(db, 'verificationRequests', uid),
    (docSnap) => {
      state.verificationRequest = docSnap.exists() ? docSnap.data() : null;
      renderVerifyView();
    },
    (err) => handleFirestoreError(err, OperationType.GET, `verificationRequests/${uid}`)
  );

  if (isUserAdmin()) {
    attachAdminListeners();
  }

  state.unsubs.adminMessages = onSnapshot(
    query(collection(db, 'adminMessages'), where('userId', '==', uid), limit(30)),
    (snap) => {
      const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      items.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));

      items.forEach((m) => {
        if (state.initialAdminMessagesLoaded && !state.knownAdminMessageIds.has(m.id) && !m.isRead) {
          showToast(`Admin Message: ${m.subject}`);
        }
        state.knownAdminMessageIds.add(m.id);
      });

      state.adminMessages = items;
      state.adminMessagesLoaded = true;
      state.initialAdminMessagesLoaded = true;
      updateNotificationsBadge();
      renderNotificationsDrawer();
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'adminMessages')
  );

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

// ---------- Secret Admin Dashboard ----------

function attachAdminListeners() {
  if (!isUserAdmin()) return;

  ['adminVerifications', 'adminUsers', 'adminProperties', 'adminSoldRecords', 'adminSentMessages'].forEach((k) => {
    if (typeof state.unsubs[k] === 'function') {
      state.unsubs[k]();
      state.unsubs[k] = null;
    }
  });

  state.unsubs.adminVerifications = onSnapshot(
    query(collection(db, 'verificationRequests'), limit(100)),
    (snap) => {
      const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      items.sort((a, b) => (b.updatedAt?.toMillis?.() || b.submittedAt?.toMillis?.() || 0) - (a.updatedAt?.toMillis?.() || a.submittedAt?.toMillis?.() || 0));
      state.adminRequests = items;
      renderVerifyView();
      renderAdminDashboardView();
    },
    (err) => console.warn('Admin verifications listener error:', err)
  );

  state.unsubs.adminUsers = onSnapshot(
    query(collection(db, 'users'), limit(200)),
    (snap) => {
      const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      items.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
      state.adminUsers = items;
      renderAdminDashboardView();
    },
    (err) => console.warn('Admin users listener error:', err)
  );

  state.unsubs.adminProperties = onSnapshot(
    query(collection(db, 'properties'), limit(200)),
    (snap) => {
      const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      items.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
      state.adminProperties = items;
      renderAdminDashboardView();
    },
    (err) => console.warn('Admin properties listener error:', err)
  );

  state.unsubs.adminSoldRecords = onSnapshot(
    query(collectionGroup(db, 'soldRecords'), limit(100)),
    (snap) => {
      const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      items.sort((a, b) => (b.updatedAt?.toMillis?.() || b.createdAt?.toMillis?.() || 0) - (a.updatedAt?.toMillis?.() || a.createdAt?.toMillis?.() || 0));
      state.adminSoldRecords = items;
      renderAdminDashboardView();
    },
    (err) => console.warn('Admin soldRecords listener error:', err)
  );

  state.unsubs.adminSentMessages = onSnapshot(
    query(collection(db, 'adminMessages'), limit(100)),
    (snap) => {
      const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      items.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
      state.adminSentMessages = items;
      renderAdminDashboardView();
    },
    (err) => console.warn('Admin messages listener error:', err)
  );
}

async function refreshAdminDashboardData() {
  if (!isUserAdmin()) return;
  state.adminLoading = true;
  renderAdminDashboardView();
  try {
    const [vrSnap, usersSnap, propsSnap, soldSnap, msgSnap] = await Promise.all([
      getDocs(query(collection(db, 'verificationRequests'), limit(100))),
      getDocs(query(collection(db, 'users'), limit(200))),
      getDocs(query(collection(db, 'properties'), limit(200))),
      getDocs(query(collectionGroup(db, 'soldRecords'), limit(100))),
      getDocs(query(collection(db, 'adminMessages'), limit(100)))
    ]);

    state.adminRequests = vrSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.updatedAt?.toMillis?.() || b.submittedAt?.toMillis?.() || 0) - (a.updatedAt?.toMillis?.() || a.submittedAt?.toMillis?.() || 0));
    state.adminUsers = usersSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
    state.adminProperties = propsSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
    state.adminSoldRecords = soldSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.updatedAt?.toMillis?.() || b.createdAt?.toMillis?.() || 0) - (a.updatedAt?.toMillis?.() || a.createdAt?.toMillis?.() || 0));
    state.adminSentMessages = msgSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));

    showToast('Admin dashboard refreshed.');
  } catch (err) {
    showToast('Could not refresh some admin records.', 'error');
    console.warn('Admin refresh failed:', err);
  } finally {
    state.adminLoading = false;
    renderAdminDashboardView();
  }
}

const PATTERN_DOT_GRID = {
  1: [0, 0],
  2: [1, 0],
  3: [2, 0],
  4: [0, 1],
  5: [1, 1],
  6: [2, 1],
  7: [0, 2],
  8: [1, 2],
  9: [2, 2]
};

function getSavedAdminPattern() {
  try {
    const raw = (localStorage.getItem(ADMIN_PATTERN_STORAGE_KEY) || '').trim();
    if (/^[1-9](-[1-9]){3,8}$/.test(raw)) {
      const parts = raw.split('-');
      if (new Set(parts).size === parts.length) {
        return raw;
      }
    }
  } catch (err) {
    console.warn('Could not read saved admin pattern:', err);
  }
  return DEFAULT_ADMIN_PATTERN;
}

function getPatternDotCenterInSvg(dotNumber) {
  const padEl = document.getElementById('admin-pattern-pad');
  const dotEl = padEl?.querySelector(`[data-pattern-dot="${dotNumber}"]`);
  if (padEl && dotEl) {
    const padRect = padEl.getBoundingClientRect();
    const dotRect = dotEl.getBoundingClientRect();
    if (padRect.width > 0 && padRect.height > 0) {
      const scaleX = 252 / padRect.width;
      const scaleY = 252 / padRect.height;
      return {
        x: (dotRect.left - padRect.left + dotRect.width / 2) * scaleX,
        y: (dotRect.top - padRect.top + dotRect.height / 2) * scaleY
      };
    }
  }
  const [col, row] = PATTERN_DOT_GRID[dotNumber] || [1, 1];
  const cell = (252 - 32) / 3;
  return {
    x: 16 + (col + 0.5) * cell,
    y: 16 + (row + 0.5) * cell
  };
}

function renderPatternPadVisuals(tone = 'accent') {
  const padEl = document.getElementById('admin-pattern-pad');
  const polyEl = document.getElementById('admin-pattern-line');
  const dragEl = document.getElementById('admin-pattern-drag-line');
  if (!padEl || !polyEl || !dragEl) return;

  const toneColor =
    tone === 'verified'
      ? 'var(--status-verified)'
      : tone === 'danger'
        ? 'var(--status-danger)'
        : 'var(--accent-primary)';
  const toneRingBg =
    tone === 'verified'
      ? 'rgba(23, 107, 76, 0.16)'
      : tone === 'danger'
        ? 'rgba(180, 35, 24, 0.16)'
        : 'var(--accent-soft)';

  const dots = state.adminLockState.selectedDots;
  const pts = dots.map((d) => {
    const c = getPatternDotCenterInSvg(d);
    return `${c.x.toFixed(1)},${c.y.toFixed(1)}`;
  });

  polyEl.setAttribute('points', pts.join(' '));
  polyEl.setAttribute('stroke', toneColor);

  if (state.adminLockState.isDrawing && dots.length > 0 && state.adminLockState.pointerPos) {
    const lastCenter = getPatternDotCenterInSvg(dots[dots.length - 1]);
    dragEl.setAttribute('x1', lastCenter.x.toFixed(1));
    dragEl.setAttribute('y1', lastCenter.y.toFixed(1));
    dragEl.setAttribute('x2', state.adminLockState.pointerPos.x.toFixed(1));
    dragEl.setAttribute('y2', state.adminLockState.pointerPos.y.toFixed(1));
    dragEl.setAttribute('stroke', toneColor);
    dragEl.setAttribute('opacity', '0.65');
  } else {
    dragEl.setAttribute('opacity', '0');
  }

  padEl.querySelectorAll('[data-pattern-dot]').forEach((btn) => {
    const num = Number(btn.getAttribute('data-pattern-dot'));
    const active = dots.includes(num);
    const ring = btn.querySelector('.pattern-dot-ring');
    const core = btn.querySelector('.pattern-dot-core');
    if (ring) {
      ring.style.backgroundColor = active ? toneRingBg : 'transparent';
      ring.style.border = active ? `2px solid ${toneColor}` : '2px solid transparent';
      ring.style.transform = active ? 'scale(1.06)' : 'scale(1)';
    }
    if (core) {
      core.style.backgroundColor = active ? toneColor : 'var(--text-muted)';
      core.style.transform = active ? 'scale(1.2)' : 'scale(1)';
    }
  });
}

function addPatternDotWithIntermediate(dotNumber) {
  const selected = state.adminLockState.selectedDots;
  if (selected.includes(dotNumber)) return;

  if (selected.length > 0) {
    const prev = selected[selected.length - 1];
    const [colA, rowA] = PATTERN_DOT_GRID[prev];
    const [colB, rowB] = PATTERN_DOT_GRID[dotNumber];
    if ((colA + colB) % 2 === 0 && (rowA + rowB) % 2 === 0) {
      const midCol = (colA + colB) / 2;
      const midRow = (rowA + rowB) / 2;
      const midDot = midRow * 3 + midCol + 1;
      if (midDot !== prev && midDot !== dotNumber && !selected.includes(midDot)) {
        selected.push(midDot);
      }
    }
  }
  selected.push(dotNumber);
}

function findPatternDotUnderPointer(clientX, clientY) {
  const padEl = document.getElementById('admin-pattern-pad');
  if (!padEl) return null;
  let matched = null;
  padEl.querySelectorAll('[data-pattern-dot]').forEach((btn) => {
    const rect = btn.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const radius = Math.min(rect.width, rect.height) * 0.44;
    if (Math.hypot(clientX - cx, clientY - cy) <= radius) {
      matched = Number(btn.getAttribute('data-pattern-dot'));
    }
  });
  return matched;
}

function setPatternStatusMessage(text, tone = 'neutral') {
  const statusEl = document.getElementById('admin-pattern-status');
  if (!statusEl) return;
  statusEl.textContent = text;
  statusEl.style.color =
    tone === 'verified'
      ? 'var(--status-verified)'
      : tone === 'danger'
        ? 'var(--status-danger)'
        : 'var(--text-secondary)';
}

function triggerShakeAnimation(el) {
  if (!el) return;
  el.classList.remove('animate-shake');
  void el.offsetWidth;
  el.classList.add('animate-shake');
}

function updateAdminPinDots() {
  const input = document.getElementById('admin-password-input');
  const valLen = (input?.value || '').length;
  document.querySelectorAll('#admin-pin-dots .admin-pin-dot').forEach((dot, idx) => {
    const filled = idx < valLen;
    dot.style.backgroundColor = filled ? 'var(--accent-primary)' : 'var(--bg-subtle)';
    dot.style.borderColor = filled ? 'var(--accent-primary)' : 'var(--border-strong)';
    dot.style.transform = filled ? 'scale(1.18)' : 'scale(1)';
  });
}

function renderAdminLockModalUI() {
  const ls = state.adminLockState;
  const eyebrow = document.getElementById('admin-lock-eyebrow');
  const title = document.getElementById('admin-lock-title');
  const subtitle = document.getElementById('admin-lock-subtitle');
  const stepsBar = document.getElementById('admin-lock-steps-bar');
  const step1Pill = document.getElementById('admin-lock-step1-pill');
  const step2Pill = document.getElementById('admin-lock-step2-pill');
  const patternStep = document.getElementById('admin-lock-pattern-step');
  const passwordStep = document.getElementById('admin-lock-password-step');
  const patternActions = document.getElementById('admin-pattern-actions');
  const input = document.getElementById('admin-password-input');
  const errEl = document.getElementById('admin-password-error');
  const toggleBtn = document.getElementById('admin-password-toggle-btn');

  const isSetup = ls.mode === 'change-pattern-first' || ls.mode === 'change-pattern-confirm';
  stepsBar?.classList.toggle('hidden', isSetup);
  patternActions?.classList.toggle('hidden', !isSetup);

  if (isSetup) {
    patternStep?.classList.remove('hidden');
    passwordStep?.classList.add('hidden');
    if (eyebrow) eyebrow.textContent = 'Admin Lock Settings';
    if (title) {
      title.textContent = ls.mode === 'change-pattern-first' ? 'Draw New Pattern' : 'Confirm New Pattern';
    }
    if (subtitle) {
      subtitle.textContent =
        ls.mode === 'change-pattern-first'
          ? 'Connect at least 4 dots for your new admin unlock pattern.'
          : 'Draw the same pattern again to confirm.';
    }
    setPatternStatusMessage(
      ls.mode === 'change-pattern-first'
        ? 'Touch & drag across at least 4 dots'
        : 'Redraw the new pattern to save it'
    );
    renderPatternPadVisuals('accent');
    return;
  }

  if (ls.step === 'pattern') {
    patternStep?.classList.remove('hidden');
    passwordStep?.classList.add('hidden');
    if (eyebrow) eyebrow.textContent = 'Restricted Access';
    if (title) title.textContent = 'Draw Admin Pattern';
    if (subtitle) subtitle.textContent = 'Step 1 of 2: Draw your unlock pattern to continue.';
    if (step1Pill) {
      step1Pill.className = 'px-3 py-1.5 rounded-xl text-xs font-semibold text-center btn-accent';
      step1Pill.textContent = '1. Draw Pattern';
    }
    if (step2Pill) {
      step2Pill.className = 'px-3 py-1.5 rounded-xl text-xs font-semibold text-center surface-subtle text-muted-theme';
      step2Pill.textContent = '2. Enter Password';
    }
    setPatternStatusMessage('Touch & drag across at least 4 dots to draw pattern');
    renderPatternPadVisuals('accent');
  } else {
    patternStep?.classList.add('hidden');
    passwordStep?.classList.remove('hidden');
    if (eyebrow) eyebrow.textContent = 'Pattern Verified ✓';
    if (title) title.textContent = 'Enter Admin Password';
    if (subtitle) subtitle.textContent = 'Step 2 of 2: Enter your admin password to open dashboard.';
    if (step1Pill) {
      step1Pill.className = 'px-3 py-1.5 rounded-xl text-xs font-semibold text-center surface-subtle';
      step1Pill.style.color = 'var(--status-verified)';
      step1Pill.textContent = '1. Pattern ✓';
    }
    if (step2Pill) {
      step2Pill.className = 'px-3 py-1.5 rounded-xl text-xs font-semibold text-center btn-accent';
      step2Pill.textContent = '2. Enter Password';
    }
    if (input) {
      input.type = ls.pinVisible ? 'text' : 'password';
      input.value = '';
      setTimeout(() => input.focus(), 60);
    }
    if (toggleBtn) toggleBtn.textContent = ls.pinVisible ? 'Hide' : 'Show';
    if (errEl) {
      errEl.textContent = '';
      errEl.classList.add('hidden');
    }
    updateAdminPinDots();
  }
}

function openAdminLockModal(mode = 'unlock') {
  const modal = document.getElementById('admin-lock-modal');
  if (!modal) return;
  state.adminLockState = {
    mode,
    step: 'pattern',
    isDrawing: false,
    selectedDots: [],
    pointerPos: null,
    wrongPatternAttempts: 0,
    firstSetupPattern: '',
    pinVisible: false
  };
  renderAdminLockModalUI();
  modal.classList.remove('hidden');
}

function closeAdminLockModal() {
  state.adminLockState.isDrawing = false;
  state.adminLockState.selectedDots = [];
  state.adminLockState.pointerPos = null;
  document.getElementById('admin-lock-modal')?.classList.add('hidden');
}

function completeAdminPatternStroke() {
  const ls = state.adminLockState;
  const padEl = document.getElementById('admin-pattern-pad');
  const drawnDots = [...ls.selectedDots];
  ls.isDrawing = false;
  ls.pointerPos = null;

  if (drawnDots.length === 0) return;

  if (drawnDots.length < 4) {
    renderPatternPadVisuals('danger');
    triggerShakeAnimation(padEl);
    setPatternStatusMessage('Connect at least 4 dots to complete pattern.', 'danger');
    setTimeout(() => {
      if (!state.adminLockState.isDrawing) {
        state.adminLockState.selectedDots = [];
        renderPatternPadVisuals('accent');
      }
    }, 520);
    return;
  }

  const drawnStr = drawnDots.join('-');

  if (ls.mode === 'change-pattern-first') {
    ls.firstSetupPattern = drawnStr;
    ls.mode = 'change-pattern-confirm';
    renderPatternPadVisuals('verified');
    setPatternStatusMessage('Great! Now draw the same pattern again to confirm.', 'verified');
    setTimeout(() => {
      state.adminLockState.selectedDots = [];
      renderAdminLockModalUI();
    }, 450);
    return;
  }

  if (ls.mode === 'change-pattern-confirm') {
    if (drawnStr === ls.firstSetupPattern) {
      try {
        localStorage.setItem(ADMIN_PATTERN_STORAGE_KEY, drawnStr);
      } catch (err) {
        console.warn('Could not store custom admin pattern:', err);
      }
      renderPatternPadVisuals('verified');
      setPatternStatusMessage('New unlock pattern saved ✓', 'verified');
      showToast('Admin unlock pattern updated!');
      setTimeout(() => {
        closeAdminLockModal();
      }, 520);
    } else {
      renderPatternPadVisuals('danger');
      triggerShakeAnimation(padEl);
      setPatternStatusMessage('Patterns did not match. Draw your new pattern again.', 'danger');
      ls.mode = 'change-pattern-first';
      ls.firstSetupPattern = '';
      setTimeout(() => {
        state.adminLockState.selectedDots = [];
        renderAdminLockModalUI();
      }, 650);
    }
    return;
  }

  const expected = getSavedAdminPattern();
  if (drawnStr === expected) {
    renderPatternPadVisuals('verified');
    setPatternStatusMessage('Pattern verified ✓ Enter password next.', 'verified');
    setTimeout(() => {
      state.adminLockState.selectedDots = [];
      state.adminLockState.step = 'password';
      renderAdminLockModalUI();
    }, 360);
  } else {
    ls.wrongPatternAttempts += 1;
    renderPatternPadVisuals('danger');
    triggerShakeAnimation(padEl);
    if (ls.wrongPatternAttempts >= 2 && expected === DEFAULT_ADMIN_PATTERN) {
      setPatternStatusMessage('Wrong pattern. Hint: Draw L-shape (top-left ↓ bottom-left → bottom-right).', 'danger');
    } else {
      setPatternStatusMessage(`Incorrect pattern (Attempt ${ls.wrongPatternAttempts}). Try again.`, 'danger');
    }
    setTimeout(() => {
      if (!state.adminLockState.isDrawing) {
        state.adminLockState.selectedDots = [];
        renderPatternPadVisuals('accent');
      }
    }, 580);
  }
}

function finalizeAdminUnlockAfterGate() {
  state.adminGateUnlocked = true;
  closeAdminLockModal();

  if (!state.user) {
    state.adminPendingAfterSignIn = true;
    showToast('Pattern & password verified! Sign in with your admin account.');
    openAuthModal('signin');
    return;
  }
  if (!isUserAdmin()) {
    state.adminGateUnlocked = false;
    showToast('Access restricted to authorized Gharana administrators.', 'error');
    return;
  }

  state.adminPendingAfterSignIn = false;
  if (!state.unsubs.adminUsers) {
    attachAdminListeners();
  }
  switchView('admin');
  refreshAdminDashboardData();
  showToast('Admin Dashboard unlocked ✓');
}

function verifyAdminPasswordInput(isAutoCheck = false) {
  const input = document.getElementById('admin-password-input');
  const errEl = document.getElementById('admin-password-error');
  const wrapEl = document.getElementById('admin-lock-password-step');
  if (!input) return;

  const entered = input.value.trim();
  if (entered === ADMIN_PASSCODE) {
    if (errEl) errEl.classList.add('hidden');
    finalizeAdminUnlockAfterGate();
    return;
  }

  if (isAutoCheck && entered.length < ADMIN_PASSCODE.length) {
    return;
  }

  if (errEl) {
    errEl.textContent = 'Incorrect admin password. Please try again.';
    errEl.classList.remove('hidden');
  }
  triggerShakeAnimation(wrapEl);
  input.value = '';
  updateAdminPinDots();
  input.focus();
}

function lockSecretAdminDashboard(exitToExplore = true) {
  state.adminGateUnlocked = false;
  state.adminPendingAfterSignIn = false;
  if (['#admin', '#secret-admin'].includes(window.location.hash.toLowerCase())) {
    history.replaceState(null, '', window.location.pathname + window.location.search);
  }
  if (exitToExplore && state.activeView === 'admin') {
    switchView('explore');
  } else {
    renderAdminDashboardView();
  }
}

function openSecretAdminDashboard() {
  if (state.user && !isUserAdmin()) {
    showToast('Access restricted to authorized Gharana administrators.', 'error');
    return;
  }
  if (state.adminGateUnlocked && isUserAdmin()) {
    if (!state.unsubs.adminUsers) {
      attachAdminListeners();
    }
    switchView('admin');
    refreshAdminDashboardData();
    return;
  }
  openAdminLockModal('unlock');
}

function openAdminDocViewer(src, title = 'Uploaded Document', subtitle = 'Document Preview') {
  const modal = document.getElementById('admin-doc-viewer-modal');
  const imgEl = document.getElementById('admin-doc-viewer-img');
  const titleEl = document.getElementById('admin-doc-viewer-title');
  const subEl = document.getElementById('admin-doc-viewer-subtitle');
  if (!modal || !imgEl || !src) return;
  imgEl.src = src;
  if (titleEl) titleEl.textContent = title;
  if (subEl) subEl.textContent = subtitle;
  modal.classList.remove('hidden');
}

function closeAdminDocViewer() {
  const modal = document.getElementById('admin-doc-viewer-modal');
  const imgEl = document.getElementById('admin-doc-viewer-img');
  if (imgEl) imgEl.src = '';
  modal?.classList.add('hidden');
}

function openAdminMessageModal(presetUserId = '', presetPropertyId = '') {
  if (!isUserAdmin()) return;
  const modal = document.getElementById('admin-message-modal');
  const form = document.getElementById('admin-message-form');
  const userSelect = document.getElementById('admin-msg-user-select');
  const propSelect = document.getElementById('admin-msg-property-select');
  const subEl = document.getElementById('admin-msg-recipient-subtitle');
  if (!modal || !form || !userSelect || !propSelect) return;

  form.reset();

  const usersList = state.adminUsers.length > 0 ? state.adminUsers : state.profile ? [state.profile] : [];
  userSelect.innerHTML = `<option value="">-- Select user --</option>`;
  usersList.forEach((u) => {
    const uid = u.uid || u.id;
    if (!uid) return;
    const opt = document.createElement('option');
    opt.value = uid;
    opt.textContent = `${u.displayName || 'Gharana User'} (${u.email || u.role || uid})`;
    userSelect.appendChild(opt);
  });
  if (presetUserId) {
    userSelect.value = presetUserId;
  }

  const propsList = state.adminProperties.length > 0 ? state.adminProperties : state.listings;
  propSelect.innerHTML = `<option value="">None (General Account Message)</option>`;
  propsList.forEach((p) => {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = `${p.title || 'Property'} (${p.city || 'India'} · ${p.status || 'Available'})`;
    propSelect.appendChild(opt);
  });
  if (presetPropertyId) {
    propSelect.value = presetPropertyId;
  }

  const selectedUser = usersList.find((u) => (u.uid || u.id) === presetUserId);
  if (subEl) {
    subEl.textContent = selectedUser
      ? `Messaging ${selectedUser.displayName || 'User'} (${selectedUser.email || ''})`
      : 'Send an official direct message and live alert to any user.';
  }

  modal.classList.remove('hidden');
}

function closeAdminMessageModal() {
  document.getElementById('admin-message-modal')?.classList.add('hidden');
}

async function handleAdminSendMessage(e) {
  e.preventDefault();
  if (!isUserAdmin()) return;

  const userId = (document.getElementById('admin-msg-user-select')?.value || '').trim();
  const relatedPropertyId = (document.getElementById('admin-msg-property-select')?.value || '').trim().slice(0, 128);
  const subject = (document.getElementById('admin-msg-subject-input')?.value || '').trim().slice(0, 120);
  const message = (document.getElementById('admin-msg-body-input')?.value || '').trim().slice(0, 1000);
  const submitBtn = document.getElementById('admin-msg-submit-btn');

  if (!userId) {
    showToast('Please select a recipient user.', 'error');
    return;
  }
  if (subject.length < 2 || message.length < 2) {
    showToast('Subject and message must be at least 2 characters.', 'error');
    return;
  }

  const targetUser = state.adminUsers.find((u) => (u.uid || u.id) === userId);
  const userName = (targetUser?.displayName || 'Gharana Member').trim().slice(0, 80) || 'Gharana Member';
  const userEmail = (targetUser?.email || '').trim().slice(0, 160);
  const adminName = (state.profile?.displayName || state.user.displayName || 'Gharana Admin').trim().slice(0, 80) || 'Gharana Admin';

  if (submitBtn) submitBtn.disabled = true;
  try {
    await setDoc(doc(collection(db, 'adminMessages')), {
      userId,
      userName,
      userEmail,
      adminId: state.user.uid,
      adminName,
      subject,
      message,
      relatedPropertyId,
      isRead: false,
      createdAt: serverTimestamp()
    });

    await createAppNotification({
      userId,
      type: 'admin_message',
      title: `Admin: ${subject}`.slice(0, 120),
      body: message.slice(0, 280),
      relatedId: relatedPropertyId,
      targetView: relatedPropertyId ? 'property-detail' : 'explore'
    });

    closeAdminMessageModal();
    showToast(`Message sent to ${userName}.`);
  } catch (err) {
    showToast('Could not send message. Please try again.', 'error');
    handleFirestoreError(err, OperationType.CREATE, 'adminMessages');
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
}

async function handleAdminSaleVerification(propertyId, nextStatus, customNote = '') {
  if (!isUserAdmin() || !propertyId) return;
  const noteInputEl = document.getElementById(`admin-sale-note-${propertyId}`);
  const rawNote = (customNote || noteInputEl?.value || '').trim();
  const adminReviewNote = (
    rawNote ||
    (nextStatus === 'verified'
      ? 'Seller deed, buyer ID & both payment proofs verified by Gharana Admin.'
      : 'Closing documents or payment proof need correction. Please re-upload clear scans.')
  ).slice(0, 250);

  const rec = state.adminSoldRecords.find((r) => r.propertyId === propertyId);
  const propObj = state.adminProperties.find((p) => p.id === propertyId) || state.listings.find((p) => p.id === propertyId);
  const propTitle = (propObj?.title || 'Property Listing').slice(0, 60);

  try {
    const batch = writeBatch(db);
    const closingRef = doc(db, 'properties', propertyId, 'soldRecords', 'closing');
    batch.update(closingRef, {
      adminVerificationStatus: nextStatus,
      adminReviewNote,
      updatedAt: serverTimestamp()
    });

    const propRef = doc(db, 'properties', propertyId);
    const propSnap = await getDoc(propRef);
    if (propSnap.exists()) {
      batch.update(propRef, {
        status: nextStatus === 'verified' ? 'Sold' : 'Booked',
        saleVerified: nextStatus === 'verified',
        updatedAt: serverTimestamp()
      });
    }

    await batch.commit();

    const sellerUid = rec?.ownerId || propObj?.ownerId || '';
    const buyerUid = rec?.buyerId || '';
    const notifTitle =
      nextStatus === 'verified'
        ? `Property Sale Verified: ${propTitle}`.slice(0, 120)
        : `Sale Docs Rejected: ${propTitle}`.slice(0, 120);
    const notifBody =
      nextStatus === 'verified'
        ? `Admin verified all sale & payment documents. Property is officially Sale Verified ✓.`
        : `Admin requested updated closing documents: ${adminReviewNote}`.slice(0, 280);

    if (sellerUid) {
      await createAppNotification({
        userId: sellerUid,
        type: 'property_sold',
        title: notifTitle,
        body: notifBody,
        relatedId: propertyId,
        targetView: 'property-detail'
      });
    }
    if (buyerUid && buyerUid !== sellerUid) {
      await createAppNotification({
        userId: buyerUid,
        type: 'property_sold',
        title: notifTitle,
        body: notifBody,
        relatedId: propertyId,
        targetView: 'property-detail'
      });
    }

    showToast(
      nextStatus === 'verified'
        ? 'Property sale & documents verified ✓'
        : 'Sale docs rejected — seller & buyer notified to re-upload.'
    );
  } catch (err) {
    showToast('Could not update sale verification.', 'error');
    handleFirestoreError(err, OperationType.UPDATE, `properties/${propertyId}/soldRecords/closing`);
  }
}

async function handleAdminPropertyStatusChange(propertyId, nextStatus) {
  if (!isUserAdmin() || !propertyId) return;
  try {
    const payload = {
      status: nextStatus,
      updatedAt: serverTimestamp()
    };
    if (nextStatus !== 'Sold') {
      payload.saleVerified = false;
    }
    await updateDoc(doc(db, 'properties', propertyId), payload);
    showToast(`Property status set to ${nextStatus}.`);
  } catch (err) {
    showToast('Could not update property status.', 'error');
    handleFirestoreError(err, OperationType.UPDATE, `properties/${propertyId}`);
  }
}

async function handleAdminDeleteProperty(propertyId) {
  if (!isUserAdmin() || !propertyId) return;
  try {
    await purgePropertyEverywhere(propertyId, true);
    state.adminPendingDeletePropId = null;
    showToast('Property completely deleted by admin.');
  } catch (err) {
    showToast('Could not delete property.', 'error');
    handleFirestoreError(err, OperationType.DELETE, `properties/${propertyId}`);
  }
}

function renderAdminBreakdownBarsHtml(title, rows, total) {
  return `
    <div class="surface-card rounded-2xl p-5 space-y-3.5">
      <div class="flex items-center justify-between gap-2">
        <h3 class="font-display text-lg font-semibold text-primary-theme">${escapeHtml(title)}</h3>
        <span class="text-xs text-muted-theme tabular-nums">${total} total</span>
      </div>
      <div class="space-y-3">
        ${rows
          .map((row) => {
            const pct = total > 0 ? Math.round((row.count / total) * 100) : 0;
            return `
              <div class="space-y-1">
                <div class="flex items-center justify-between text-xs">
                  <span class="font-medium text-primary-theme">${escapeHtml(row.label)}</span>
                  <span class="font-semibold text-secondary-theme tabular-nums">${row.count} (${pct}%)</span>
                </div>
                <div class="h-2 rounded-full surface-subtle overflow-hidden">
                  <div class="h-full rounded-full transition-all" style="width: ${pct}%; background-color: ${row.color || 'var(--accent-primary)'};"></div>
                </div>
              </div>
            `;
          })
          .join('')}
      </div>
    </div>
  `;
}

function renderAdminDashboardView() {
  const container = document.getElementById('admin-dashboard-content');
  if (!container) return;

  if (!isUserAdmin()) {
    container.innerHTML = `
      <div class="surface-card rounded-2xl p-10 text-center max-w-xl mx-auto">
        <h3 class="font-display text-2xl font-semibold text-primary-theme mb-2">Restricted Console</h3>
        <p class="text-sm text-secondary-theme mb-6">
          This secret administration dashboard is restricted to verified Gharana administrator accounts.
        </p>
        <div class="flex flex-wrap items-center justify-center gap-3">
          ${
            !state.user
              ? `<button type="button" id="admin-gate-signin-btn" class="btn-accent px-5 py-2.5 rounded-xl text-xs font-semibold cursor-pointer">Sign In</button>`
              : ''
          }
          <button type="button" id="admin-gate-back-btn" class="btn-outline px-5 py-2.5 rounded-xl text-xs font-semibold cursor-pointer">
            Back to Explore
          </button>
        </div>
      </div>
    `;
    document.getElementById('admin-gate-signin-btn')?.addEventListener('click', handleSignInClick);
    document.getElementById('admin-gate-back-btn')?.addEventListener('click', () => {
      lockSecretAdminDashboard(true);
    });
    return;
  }

  if (!state.adminGateUnlocked) {
    container.innerHTML = `
      <div class="surface-card rounded-2xl p-10 text-center max-w-xl mx-auto space-y-4">
        <h3 class="font-display text-2xl font-semibold text-primary-theme">Security Lock Active</h3>
        <p class="text-sm text-secondary-theme">
          Draw your unlock pattern and enter your admin password to view dashboard records.
        </p>
        <div class="flex flex-wrap items-center justify-center gap-3 pt-1">
          <button type="button" id="admin-gate-unlock-btn" class="btn-accent px-5 py-2.5 rounded-xl text-xs font-semibold cursor-pointer">
            Draw Pattern &amp; Unlock
          </button>
          <button type="button" id="admin-gate-back-btn" class="btn-outline px-5 py-2.5 rounded-xl text-xs font-semibold cursor-pointer">
            Back to Explore
          </button>
        </div>
      </div>
    `;
    document.getElementById('admin-gate-unlock-btn')?.addEventListener('click', () => openAdminLockModal('unlock'));
    document.getElementById('admin-gate-back-btn')?.addEventListener('click', () => lockSecretAdminDashboard(true));
    return;
  }

  const props = state.adminProperties.filter((p) => !state.deletedPropertyIds.has(p.id));
  const propsById = new Map(props.map((p) => [p.id, p]));
  const users = state.adminUsers;
  const docReqs = state.adminRequests;
  const soldRecords = state.adminSoldRecords.filter(
    (r) => !state.deletedPropertyIds.has(r.propertyId) && (props.length === 0 || propsById.has(r.propertyId))
  );
  const sentMsgs = state.adminSentMessages;

  const totalProps = props.length;
  const totalUsers = users.length;
  const verifiedUsers = users.filter((u) => u.verificationStatus === 'verified').length;
  const pendingDocsCount = docReqs.filter((r) => r.status === 'pending').length;
  const pendingSalesCount = soldRecords.filter((r) => (r.adminVerificationStatus || 'pending') === 'pending').length;
  const verifiedSalesCount = props.filter((p) => p.status === 'Sold' && p.saleVerified).length;

  const usersById = new Map(users.map((u) => [u.uid || u.id, u]));

  const countBy = (arr, fn) => {
    const map = new Map();
    arr.forEach((item) => {
      const k = fn(item);
      map.set(k, (map.get(k) || 0) + 1);
    });
    return map;
  };

  const typeCounts = countBy(props, (p) => p.listingType || 'Rent');
  const categoryCounts = countBy(props, (p) => p.category || 'Apartment');
  const statusCounts = countBy(props, (p) => p.status || 'Available');

  const tabs = [
    { id: 'overview', label: 'Overview' },
    { id: 'verifications', label: `User Docs (${pendingDocsCount})` },
    { id: 'sales', label: `Sale Verify (${pendingSalesCount})` },
    { id: 'properties', label: `Properties (${totalProps})` },
    { id: 'users', label: `Users & Messages (${totalUsers})` }
  ];

  let tabBodyHtml = '';

  if (state.adminTab === 'overview') {
    const listingTypeRows = [
      { label: 'For Rent', count: typeCounts.get('Rent') || 0, color: 'var(--accent-primary)' },
      { label: 'For Sale', count: typeCounts.get('Sale') || 0, color: '#1d4ed8' },
      { label: 'PG / Shared', count: typeCounts.get('PG') || 0, color: '#b45309' }
    ];
    const categoryRows = [
      { label: 'Apartment', count: categoryCounts.get('Apartment') || 0, color: 'var(--accent-primary)' },
      { label: 'Villa', count: categoryCounts.get('Villa') || 0, color: '#0f766e' },
      { label: 'House', count: categoryCounts.get('House') || 0, color: '#1d4ed8' },
      { label: 'Studio', count: categoryCounts.get('Studio') || 0, color: '#7e2249' }
    ];
    const statusRows = [
      { label: 'Available', count: statusCounts.get('Available') || 0, color: 'var(--status-verified)' },
      { label: 'Booked', count: statusCounts.get('Booked') || 0, color: 'var(--status-pending)' },
      { label: 'Sold (Total)', count: statusCounts.get('Sold') || 0, color: '#1d4ed8' },
      { label: 'Sale Verified by Admin', count: verifiedSalesCount, color: 'var(--status-verified)' }
    ];

    tabBodyHtml = `
      <div class="grid grid-cols-1 lg:grid-cols-3 gap-5">
        ${renderAdminBreakdownBarsHtml('Listings by Purpose', listingTypeRows, totalProps)}
        ${renderAdminBreakdownBarsHtml('Properties by Category', categoryRows, totalProps)}
        ${renderAdminBreakdownBarsHtml('Availability & Sale Status', statusRows, totalProps)}
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-2 gap-5 mt-5">
        <div class="surface-card rounded-2xl p-5 space-y-3">
          <div class="flex items-center justify-between gap-2">
            <h3 class="font-display text-lg font-semibold text-primary-theme">Pending Actions</h3>
            <span class="text-xs text-muted-theme">Real-time queue</span>
          </div>
          <div class="space-y-2.5 text-xs">
            <div class="surface-subtle rounded-xl p-3.5 flex items-center justify-between gap-3">
              <div>
                <p class="font-semibold text-primary-theme">${pendingDocsCount} User ID Document${pendingDocsCount === 1 ? '' : 's'} Pending</p>
                <p class="text-[11px] text-muted-theme">Review Aadhaar, PAN, Passport, or Property Deeds.</p>
              </div>
              <button type="button" data-admin-tab="verifications" class="btn-accent px-3.5 py-1.5 rounded-lg text-xs font-semibold shrink-0 cursor-pointer">
                Review Docs
              </button>
            </div>
            <div class="surface-subtle rounded-xl p-3.5 flex items-center justify-between gap-3">
              <div>
                <p class="font-semibold text-primary-theme">${pendingSalesCount} Property Sale Closing${pendingSalesCount === 1 ? '' : 's'} to Verify</p>
                <p class="text-[11px] text-muted-theme">Inspect seller &amp; buyer deeds and payment proofs.</p>
              </div>
              <button type="button" data-admin-tab="sales" class="btn-accent px-3.5 py-1.5 rounded-lg text-xs font-semibold shrink-0 cursor-pointer">
                Verify Sales
              </button>
            </div>
          </div>
        </div>

        <div class="surface-card rounded-2xl p-5 space-y-3">
          <div class="flex items-center justify-between gap-2">
            <h3 class="font-display text-lg font-semibold text-primary-theme">Admin Communication</h3>
            <button type="button" id="admin-overview-msg-btn" class="btn-accent px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer">
              ✉ New Message
            </button>
          </div>
          <p class="text-xs text-secondary-theme">
            Send direct notices, verification instructions, or closing updates to any registered user (${sentMsgs.length} sent total).
          </p>
          <div class="space-y-2 max-h-44 overflow-y-auto pr-1">
            ${
              sentMsgs.length === 0
                ? `<p class="text-xs text-muted-theme py-2">No admin messages sent yet.</p>`
                : sentMsgs
                    .slice(0, 4)
                    .map(
                      (m) => `
                      <div class="surface-subtle rounded-xl p-3 text-xs flex items-start justify-between gap-2">
                        <div class="min-w-0">
                          <p class="font-semibold text-primary-theme truncate">To ${escapeHtml(m.userName)}: ${escapeHtml(m.subject)}</p>
                          <p class="text-[11px] text-secondary-theme truncate mt-0.5">${escapeHtml(m.message)}</p>
                        </div>
                        <span class="text-[10px] text-muted-theme shrink-0">${m.isRead ? 'Read ✓' : 'Unread'}</span>
                      </div>
                    `
                    )
                    .join('')
            }
          </div>
        </div>
      </div>
    `;
  } else if (state.adminTab === 'verifications') {
    const filteredDocs = docReqs.filter((r) => state.adminDocFilter === 'all' || r.status === state.adminDocFilter);
    tabBodyHtml = `
      <div class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex flex-wrap items-center gap-1.5">
            ${['pending', 'verified', 'rejected', 'all']
              .map(
                (f) => `
                <button type="button" data-admin-doc-filter="${f}" class="px-3.5 py-1.5 rounded-xl text-xs font-semibold capitalize cursor-pointer ${
                  state.adminDocFilter === f ? 'btn-accent' : 'btn-outline'
                }">
                  ${f} (${f === 'all' ? docReqs.length : docReqs.filter((r) => r.status === f).length})
                </button>
              `
              )
              .join('')}
          </div>
        </div>

        ${
          filteredDocs.length === 0
            ? `
              <div class="surface-card rounded-2xl p-10 text-center">
                <p class="font-display text-lg font-semibold text-primary-theme">No ${escapeHtml(state.adminDocFilter)} verification requests</p>
                <p class="text-xs text-secondary-theme mt-1">Submitted user IDs and property deeds appear here automatically.</p>
              </div>
            `
            : `
              <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                ${filteredDocs
                  .map((reqItem) => {
                    const userObj = usersById.get(reqItem.userId);
                    const statusColor =
                      reqItem.status === 'verified'
                        ? 'var(--status-verified)'
                        : reqItem.status === 'rejected'
                          ? 'var(--status-danger)'
                          : 'var(--status-pending)';
                    return `
                      <article class="surface-card rounded-2xl p-5 flex flex-col justify-between gap-3.5">
                        <div class="space-y-2.5">
                          <div class="flex items-start justify-between gap-2">
                            <div class="min-w-0">
                              <h4 class="font-display text-base font-semibold text-primary-theme truncate">${escapeHtml(reqItem.displayName)}</h4>
                              <p class="text-[11px] text-muted-theme truncate">${escapeHtml(userObj?.email || reqItem.userId)}${userObj?.city ? ` · ${escapeHtml(userObj.city)}` : ''}</p>
                            </div>
                            <span class="text-xs font-semibold capitalize shrink-0" style="color: ${statusColor};">${escapeHtml(reqItem.status)}</span>
                          </div>

                          <p class="text-xs text-secondary-theme">${escapeHtml(reqItem.docType)} · <span class="tabular-nums font-medium">${escapeHtml(reqItem.docNumberMasked)}</span></p>

                          <button type="button" data-admin-preview-img="${escapeHtml(reqItem.docImageBase64)}" data-admin-preview-title="${escapeHtml(reqItem.displayName)} — ${escapeHtml(reqItem.docType)}" data-admin-preview-sub="Ref: ${escapeHtml(reqItem.docNumberMasked)}" class="block w-full rounded-xl overflow-hidden border border-hairline bg-white cursor-pointer group relative">
                            <img src="${escapeHtml(reqItem.docImageBase64)}" alt="Verification doc" class="w-full h-44 object-cover group-hover:scale-[1.02] transition-transform" />
                            <span class="absolute bottom-2 right-2 px-2 py-0.5 rounded bg-black/70 text-white text-[10px] font-semibold">Click to Zoom</span>
                          </button>

                          <div>
                            <label for="admin-verify-note-${escapeHtml(reqItem.userId)}" class="block text-[11px] font-semibold text-secondary-theme mb-1">Review Note (Optional)</label>
                            <input id="admin-verify-note-${escapeHtml(reqItem.userId)}" type="text" maxlength="250" value="${escapeHtml(reqItem.reviewNote || '')}" placeholder="e.g., Clear Aadhaar scan verified" class="input-field w-full rounded-xl px-3 py-2 text-xs" />
                          </div>
                        </div>

                        <div class="pt-2 border-t border-hairline flex flex-wrap items-center gap-2">
                          <button type="button" data-action="admin-verify" data-uid="${escapeHtml(reqItem.userId)}" data-status="verified" class="btn-accent flex-1 py-2 px-3 rounded-xl text-xs font-semibold cursor-pointer">
                            Approve &amp; Verify
                          </button>
                          <button type="button" data-action="admin-verify" data-uid="${escapeHtml(reqItem.userId)}" data-status="rejected" class="btn-outline flex-1 py-2 px-3 rounded-xl text-xs font-semibold cursor-pointer" style="color: var(--status-danger);">
                            Reject
                          </button>
                          <button type="button" data-admin-message-user="${escapeHtml(reqItem.userId)}" class="btn-outline py-2 px-3 rounded-xl text-xs font-semibold cursor-pointer">
                            ✉ Message
                          </button>
                        </div>
                      </article>
                    `;
                  })
                  .join('')}
              </div>
            `
        }
      </div>
    `;
  } else if (state.adminTab === 'sales') {
    const filteredSales = soldRecords.filter((rec) => {
      const avStatus = rec.adminVerificationStatus || 'pending';
      if (state.adminSaleFilter === 'pending_review') {
        return rec.closingStatus === 'completed' && avStatus === 'pending';
      }
      if (state.adminSaleFilter === 'awaiting_parties') {
        return rec.closingStatus !== 'completed';
      }
      if (state.adminSaleFilter === 'verified') return avStatus === 'verified';
      if (state.adminSaleFilter === 'rejected') return avStatus === 'rejected';
      return true;
    });

    const renderDocThumb = (src, label, docName, personName) => {
      if (!src) {
        return `
          <div class="surface-subtle rounded-xl p-3 border border-hairline text-[11px] text-muted-theme flex flex-col justify-center min-h-[110px] text-center">
            <span class="font-semibold text-secondary-theme">${escapeHtml(label)}</span>
            <span class="mt-1">Not uploaded yet</span>
          </div>
        `;
      }
      return `
        <button type="button" data-admin-preview-img="${escapeHtml(src)}" data-admin-preview-title="${escapeHtml(label)}" data-admin-preview-sub="${escapeHtml(personName)} · ${escapeHtml(docName || 'Document')}" class="surface-subtle rounded-xl p-2 border border-hairline text-left hover:border-[var(--accent-primary)] transition-colors cursor-pointer group">
          <div class="relative rounded-lg overflow-hidden bg-white h-24">
            <img src="${escapeHtml(src)}" alt="${escapeHtml(label)}" class="w-full h-full object-cover group-hover:scale-105 transition-transform" />
            <span class="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-black/70 text-white text-[9px] font-semibold">Zoom</span>
          </div>
          <p class="text-[11px] font-semibold text-primary-theme truncate mt-1.5">${escapeHtml(label)}</p>
          <p class="text-[10px] text-muted-theme truncate">${escapeHtml(docName || 'Uploaded')}</p>
        </button>
      `;
    };

    tabBodyHtml = `
      <div class="space-y-4">
        <div class="flex flex-wrap items-center gap-1.5">
          ${[
            { id: 'all', label: `All Closings (${soldRecords.length})` },
            {
              id: 'pending_review',
              label: `Ready for Admin Verify (${soldRecords.filter((r) => r.closingStatus === 'completed' && (r.adminVerificationStatus || 'pending') === 'pending').length})`
            },
            {
              id: 'awaiting_parties',
              label: `In Progress (${soldRecords.filter((r) => r.closingStatus !== 'completed').length})`
            },
            {
              id: 'verified',
              label: `Sale Verified (${soldRecords.filter((r) => r.adminVerificationStatus === 'verified').length})`
            },
            {
              id: 'rejected',
              label: `Rejected (${soldRecords.filter((r) => r.adminVerificationStatus === 'rejected').length})`
            }
          ]
            .map(
              (f) => `
              <button type="button" data-admin-sale-filter="${f.id}" class="px-3.5 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
                state.adminSaleFilter === f.id ? 'btn-accent' : 'btn-outline'
              }">
                ${escapeHtml(f.label)}
              </button>
            `
            )
            .join('')}
        </div>

        ${
          filteredSales.length === 0
            ? `
              <div class="surface-card rounded-2xl p-10 text-center">
                <p class="font-display text-lg font-semibold text-primary-theme">No closing records in this filter</p>
                <p class="text-xs text-secondary-theme mt-1">When sellers and buyers upload closing deeds &amp; payment proofs, they appear here for final sale verification.</p>
              </div>
            `
            : `
              <div class="space-y-4">
                ${filteredSales
                  .map((rec) => {
                    const propObj = propsById.get(rec.propertyId);
                    const avStatus = rec.adminVerificationStatus || 'pending';
                    const avColor =
                      avStatus === 'verified'
                        ? 'var(--status-verified)'
                        : avStatus === 'rejected'
                          ? 'var(--status-danger)'
                          : 'var(--status-pending)';
                    const sellerPropSrc = rec.sellerPropertyDocBase64 || rec.propertyDocBase64 || '';
                    const sellerPaySrc = rec.sellerPaymentDocBase64 || rec.paymentDocBase64 || '';

                    return `
                      <article class="surface-card rounded-2xl p-5 space-y-4">
                        <div class="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-3 border-b border-hairline">
                          <div class="min-w-0">
                            <div class="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
                              <span style="color: ${avColor};">
                                ${avStatus === 'verified' ? 'Sale Verified ✓' : avStatus === 'rejected' ? 'Rejected — Re-upload Required' : 'Pending Sale Verification'}
                              </span>
                              <span class="text-muted-theme">&middot;</span>
                              <span class="text-secondary-theme">Closing: ${escapeHtml(rec.closingStatus || 'awaiting_buyer')}</span>
                              ${propObj ? `<span class="text-muted-theme">&middot;</span><span class="text-secondary-theme">Listing Status: ${escapeHtml(propObj.status)}</span>` : ''}
                            </div>
                            <h4 class="font-display text-lg font-semibold text-primary-theme mt-0.5 truncate">
                              ${escapeHtml(propObj?.title || `Property ${rec.propertyId}`)}
                            </h4>
                            <p class="text-xs text-secondary-theme mt-0.5">
                              Seller: <span class="font-semibold text-primary-theme">${escapeHtml(rec.sellerName || 'Seller')}</span>
                              &middot; Buyer: <span class="font-semibold text-primary-theme">${escapeHtml(rec.buyerName || 'Not linked yet')}</span>
                              &middot; Amount: <span class="font-bold text-primary-theme tabular-nums">${escapeHtml(formatINR(rec.saleAmount, 'Sale'))}</span>
                              &middot; Date: <span class="tabular-nums">${escapeHtml(rec.soldDate || '—')}</span>
                            </p>
                          </div>

                          <div class="flex flex-wrap items-center gap-1.5 shrink-0">
                            <button type="button" data-action="open-detail" data-id="${escapeHtml(rec.propertyId)}" data-return-view="admin" class="btn-outline px-3 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer">
                              View Property
                            </button>
                            ${
                              rec.ownerId
                                ? `<button type="button" data-admin-message-user="${escapeHtml(rec.ownerId)}" data-admin-message-prop="${escapeHtml(rec.propertyId)}" class="btn-outline px-3 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer">✉ Seller</button>`
                                : ''
                            }
                            ${
                              rec.buyerId
                                ? `<button type="button" data-admin-message-user="${escapeHtml(rec.buyerId)}" data-admin-message-prop="${escapeHtml(rec.propertyId)}" class="btn-outline px-3 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer">✉ Buyer</button>`
                                : ''
                            }
                          </div>
                        </div>

                        <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
                          ${renderDocThumb(sellerPropSrc, 'Seller Property Deed', rec.sellerPropertyDocName || rec.propertyDocName, rec.sellerName || 'Seller')}
                          ${renderDocThumb(sellerPaySrc, 'Seller Payment Receipt', rec.sellerPaymentDocName || rec.paymentDocName, rec.sellerName || 'Seller')}
                          ${renderDocThumb(rec.buyerDocBase64, 'Buyer ID / Agreement', rec.buyerDocName, rec.buyerName || 'Buyer')}
                          ${renderDocThumb(rec.buyerPaymentDocBase64, 'Buyer Payment Proof', rec.buyerPaymentDocName, rec.buyerName || 'Buyer')}
                        </div>

                        ${
                          rec.sellerNotes || rec.buyerNotes
                            ? `
                              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                                ${rec.sellerNotes ? `<div class="surface-subtle rounded-xl p-3"><span class="font-semibold text-primary-theme">Seller Note:</span> <span class="text-secondary-theme">${escapeHtml(rec.sellerNotes)}</span></div>` : ''}
                                ${rec.buyerNotes ? `<div class="surface-subtle rounded-xl p-3"><span class="font-semibold text-primary-theme">Buyer Note:</span> <span class="text-secondary-theme">${escapeHtml(rec.buyerNotes)}</span></div>` : ''}
                              </div>
                            `
                            : ''
                        }

                        <div class="pt-3 border-t border-hairline flex flex-col sm:flex-row sm:items-center gap-3">
                          <input
                            id="admin-sale-note-${escapeHtml(rec.propertyId)}"
                            type="text"
                            maxlength="250"
                            value="${escapeHtml(rec.adminReviewNote || '')}"
                            placeholder="Admin verification note (optional)..."
                            class="input-field flex-1 rounded-xl px-3 py-2 text-xs"
                          />
                          <div class="flex flex-wrap items-center gap-2 shrink-0">
                            <button type="button" data-admin-verify-sale="${escapeHtml(rec.propertyId)}" data-sale-status="verified" class="btn-accent px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer">
                              Verify Sale &amp; Mark Sold ✓
                            </button>
                            <button type="button" data-admin-verify-sale="${escapeHtml(rec.propertyId)}" data-sale-status="rejected" class="btn-outline px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer" style="color: var(--status-danger);">
                              Reject Sale Docs
                            </button>
                          </div>
                        </div>
                      </article>
                    `;
                  })
                  .join('')}
              </div>
            `
        }
      </div>
    `;
  } else if (state.adminTab === 'properties') {
    const term = state.adminPropSearch.trim().toLowerCase();
    const filteredProps = props.filter((p) => {
      if (state.adminPropTypeFilter !== 'All' && p.listingType !== state.adminPropTypeFilter) return false;
      if (state.adminPropStatusFilter !== 'All' && p.status !== state.adminPropStatusFilter) return false;
      if (term) {
        const hay = `${p.title} ${p.city} ${p.locality} ${p.ownerName} ${p.category}`.toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    });

    tabBodyHtml = `
      <div class="space-y-4">
        <div class="surface-card rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-4 gap-3">
          <div class="sm:col-span-2">
            <label for="admin-prop-search" class="sr-only">Search properties</label>
            <input id="admin-prop-search" type="search" value="${escapeHtml(state.adminPropSearch)}" placeholder="Search by title, city, locality, or owner..." class="input-field w-full rounded-xl px-3.5 py-2 text-xs" />
          </div>
          <div>
            <label for="admin-prop-type-filter" class="sr-only">Filter by type</label>
            <select id="admin-prop-type-filter" class="input-field w-full rounded-xl px-3 py-2 text-xs">
              <option value="All" ${state.adminPropTypeFilter === 'All' ? 'selected' : ''}>All Types (${totalProps})</option>
              <option value="Rent" ${state.adminPropTypeFilter === 'Rent' ? 'selected' : ''}>Rent (${typeCounts.get('Rent') || 0})</option>
              <option value="Sale" ${state.adminPropTypeFilter === 'Sale' ? 'selected' : ''}>Sale (${typeCounts.get('Sale') || 0})</option>
              <option value="PG" ${state.adminPropTypeFilter === 'PG' ? 'selected' : ''}>PG (${typeCounts.get('PG') || 0})</option>
            </select>
          </div>
          <div>
            <label for="admin-prop-status-filter" class="sr-only">Filter by status</label>
            <select id="admin-prop-status-filter" class="input-field w-full rounded-xl px-3 py-2 text-xs">
              <option value="All" ${state.adminPropStatusFilter === 'All' ? 'selected' : ''}>All Statuses</option>
              <option value="Available" ${state.adminPropStatusFilter === 'Available' ? 'selected' : ''}>Available (${statusCounts.get('Available') || 0})</option>
              <option value="Booked" ${state.adminPropStatusFilter === 'Booked' ? 'selected' : ''}>Booked (${statusCounts.get('Booked') || 0})</option>
              <option value="Sold" ${state.adminPropStatusFilter === 'Sold' ? 'selected' : ''}>Sold (${statusCounts.get('Sold') || 0})</option>
            </select>
          </div>
        </div>

        <p class="text-xs text-muted-theme tabular-nums">Showing ${filteredProps.length} of ${totalProps} properties</p>

        ${
          filteredProps.length === 0
            ? `<div class="surface-card rounded-2xl p-8 text-center text-sm text-secondary-theme">No properties match your filters.</div>`
            : `
              <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                ${filteredProps
                  .map((p) => {
                    const cover = (p.photos && p.photos[0]) || './src/assets/images/listing_city_apartment_1796656292130.jpg';
                    const isDeleting = state.adminPendingDeletePropId === p.id;
                    return `
                      <article class="surface-card rounded-2xl p-4 flex flex-col justify-between gap-3">
                        <div class="flex items-start gap-3.5 min-w-0">
                          <img src="${escapeHtml(cover)}" alt="${escapeHtml(p.title)}" class="w-20 h-20 rounded-xl object-cover shrink-0 surface-subtle cursor-pointer" data-action="open-detail" data-id="${escapeHtml(p.id)}" data-return-view="admin" />
                          <div class="min-w-0 flex-1">
                            <p class="text-[11px] text-muted-theme truncate">
                              ${escapeHtml(p.listingType)} · ${escapeHtml(p.category)} · ${Number(p.bedrooms)} BHK
                              ${p.saleVerified ? ` · <span class="font-semibold" style="color: var(--status-verified);">Sale Verified ✓</span>` : ''}
                            </p>
                            <h4 class="font-display text-sm font-semibold text-primary-theme truncate cursor-pointer hover:underline mt-0.5" data-action="open-detail" data-id="${escapeHtml(p.id)}" data-return-view="admin">
                              ${escapeHtml(p.title)}
                            </h4>
                            <p class="text-xs text-secondary-theme truncate">${escapeHtml(p.locality)}, ${escapeHtml(p.city)}</p>
                            <p class="text-xs text-muted-theme truncate mt-0.5">Owner: ${escapeHtml(p.ownerName)} · <span class="font-bold text-primary-theme tabular-nums">${escapeHtml(formatINR(p.price, p.listingType))}</span></p>
                          </div>
                        </div>

                        <div class="pt-2.5 border-t border-hairline flex flex-wrap items-center justify-between gap-2">
                          <select data-admin-prop-status="${escapeHtml(p.id)}" aria-label="Change property status" class="input-field rounded-lg px-2.5 py-1 text-[11px] font-medium">
                            <option value="Available" ${p.status === 'Available' ? 'selected' : ''}>Available</option>
                            <option value="Booked" ${p.status === 'Booked' ? 'selected' : ''}>Booked</option>
                            <option value="Sold" ${p.status === 'Sold' ? 'selected' : ''}>Sold</option>
                          </select>

                          <div class="flex flex-wrap items-center gap-1.5">
                            <button type="button" data-action="open-detail" data-id="${escapeHtml(p.id)}" data-return-view="admin" class="btn-outline px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer">
                              View
                            </button>
                            <button type="button" data-admin-message-user="${escapeHtml(p.ownerId)}" data-admin-message-prop="${escapeHtml(p.id)}" class="btn-outline px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer">
                              ✉ Owner
                            </button>
                            ${
                              isDeleting
                                ? `
                                  <button type="button" data-admin-confirm-del-prop="${escapeHtml(p.id)}" class="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-white cursor-pointer" style="background-color: var(--status-danger);">Confirm</button>
                                  <button type="button" id="admin-cancel-del-prop-btn" class="btn-outline px-2 py-1 rounded-lg text-[11px] font-semibold cursor-pointer">Cancel</button>
                                `
                                : `<button type="button" data-admin-ask-del-prop="${escapeHtml(p.id)}" class="btn-outline px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer" style="color: var(--status-danger);">Delete</button>`
                            }
                          </div>
                        </div>
                      </article>
                    `;
                  })
                  .join('')}
              </div>
            `
        }
      </div>
    `;
  } else if (state.adminTab === 'users') {
    const uTerm = state.adminUserSearch.trim().toLowerCase();
    const filteredUsers = users.filter((u) => {
      if (!uTerm) return true;
      const hay = `${u.displayName || ''} ${u.email || ''} ${u.city || ''} ${u.phone || ''} ${u.role || ''} ${u.verificationStatus || ''}`.toLowerCase();
      return hay.includes(uTerm);
    });
    const propCountByOwner = countBy(props, (p) => p.ownerId);

    tabBodyHtml = `
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div class="lg:col-span-7 space-y-4">
          <div class="surface-card rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <input id="admin-user-search" type="search" value="${escapeHtml(state.adminUserSearch)}" placeholder="Search users by name, email, city, phone, or role..." class="input-field flex-1 rounded-xl px-3.5 py-2 text-xs" />
            <span class="text-xs text-muted-theme tabular-nums shrink-0">${filteredUsers.length} of ${totalUsers} users</span>
          </div>

          <div class="space-y-3">
            ${
              filteredUsers.length === 0
                ? `<div class="surface-card rounded-2xl p-8 text-center text-sm text-secondary-theme">No users match your search.</div>`
                : filteredUsers
                    .map((u) => {
                      const uid = u.uid || u.id;
                      const uPropsCount = propCountByOwner.get(uid) || 0;
                      const vStatus = u.verificationStatus || 'unverified';
                      const vColor =
                        vStatus === 'verified'
                          ? 'var(--status-verified)'
                          : vStatus === 'pending'
                            ? 'var(--status-pending)'
                            : vStatus === 'rejected'
                              ? 'var(--status-danger)'
                              : 'var(--text-muted)';
                      const avatarHtml = u.avatarBase64
                        ? `<img src="${escapeHtml(u.avatarBase64)}" alt="${escapeHtml(u.displayName)}" class="w-11 h-11 rounded-full object-cover shrink-0 border border-hairline" />`
                        : `<div class="w-11 h-11 rounded-full accent-soft-bg flex items-center justify-center font-display text-sm font-semibold shrink-0">${escapeHtml(getInitials(u.displayName))}</div>`;
                      return `
                        <article class="surface-card rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div class="flex items-center gap-3 min-w-0">
                            ${avatarHtml}
                            <div class="min-w-0">
                              <div class="flex flex-wrap items-center gap-1.5">
                                <h4 class="text-sm font-semibold text-primary-theme truncate">${escapeHtml(u.displayName || 'Gharana Member')}</h4>
                                <span class="text-[10px] font-semibold capitalize" style="color: ${vColor};">${escapeHtml(vStatus)}</span>
                              </div>
                              <p class="text-xs text-secondary-theme truncate">${escapeHtml(u.email || 'No email')}${u.phone ? ` · ${escapeHtml(u.phone)}` : ''}</p>
                              <p class="text-[11px] text-muted-theme truncate">${escapeHtml(u.role || 'Seeker')}${u.city ? ` · ${escapeHtml(u.city)}` : ''} · ${uPropsCount} ${uPropsCount === 1 ? 'listing' : 'listings'}</p>
                            </div>
                          </div>
                          <div class="flex items-center gap-2 shrink-0">
                            <button type="button" data-action="open-owner-profile" data-owner-id="${escapeHtml(uid)}" data-owner-name="${escapeHtml(u.displayName || 'User')}" data-owner-verified="${vStatus === 'verified' ? '1' : '0'}" class="btn-outline px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer">
                              Profile
                            </button>
                            <button type="button" data-admin-message-user="${escapeHtml(uid)}" class="btn-accent px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer">
                              ✉ Message
                            </button>
                          </div>
                        </article>
                      `;
                    })
                    .join('')
            }
          </div>
        </div>

        <div class="lg:col-span-5 space-y-4">
          <div class="surface-card rounded-2xl p-5 space-y-4">
            <div class="flex items-center justify-between gap-2 pb-3 border-b border-hairline">
              <div>
                <h3 class="font-display text-lg font-semibold text-primary-theme">Sent Admin Messages (${sentMsgs.length})</h3>
                <p class="text-xs text-muted-theme">Delivered to users' Notifications → Admin Messages tab.</p>
              </div>
              <button type="button" id="admin-users-compose-msg-btn" class="btn-accent px-3.5 py-1.5 rounded-xl text-xs font-semibold shrink-0 cursor-pointer">
                + Compose
              </button>
            </div>

            <div class="space-y-2.5 max-h-[520px] overflow-y-auto pr-1">
              ${
                sentMsgs.length === 0
                  ? `<p class="text-xs text-secondary-theme py-4 text-center">No messages sent yet. Click Compose to message any user.</p>`
                  : sentMsgs
                      .map((m) => {
                        const relProp = m.relatedPropertyId ? propsById.get(m.relatedPropertyId) : null;
                        return `
                          <div class="surface-subtle rounded-xl p-3.5 space-y-1.5 border border-hairline">
                            <div class="flex items-start justify-between gap-2">
                              <p class="text-xs font-semibold text-primary-theme">To: ${escapeHtml(m.userName)}</p>
                              <span class="text-[10px] font-semibold ${m.isRead ? 'accent-text' : 'text-muted-theme'}">${m.isRead ? 'Read ✓' : 'Unread'}</span>
                            </div>
                            <p class="text-xs font-medium text-primary-theme">${escapeHtml(m.subject)}</p>
                            <p class="text-xs text-secondary-theme whitespace-pre-line break-words">${escapeHtml(m.message)}</p>
                            <div class="flex items-center justify-between text-[10px] text-muted-theme pt-1">
                              <span>${escapeHtml(formatRequestTime(m.createdAt))}</span>
                              ${relProp ? `<span class="truncate max-w-[180px]">Re: ${escapeHtml(relProp.title)}</span>` : ''}
                            </div>
                          </div>
                        `;
                      })
                      .join('')
              }
            </div>
          </div>
        </div>
      </div>
    `;
  }

  container.innerHTML = `
    <div class="space-y-6">
      <!-- Top KPI Strip -->
      <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
        <div class="surface-card rounded-2xl p-4">
          <p class="text-[11px] font-semibold text-muted-theme uppercase tracking-wide">Total Listings</p>
          <p class="font-display text-2xl sm:text-3xl font-bold text-primary-theme tabular-nums mt-1">${totalProps}</p>
          <p class="text-[11px] text-secondary-theme mt-0.5 tabular-nums">${typeCounts.get('Rent') || 0} Rent · ${typeCounts.get('Sale') || 0} Sale · ${typeCounts.get('PG') || 0} PG</p>
        </div>
        <div class="surface-card rounded-2xl p-4">
          <p class="text-[11px] font-semibold text-muted-theme uppercase tracking-wide">Total Users</p>
          <p class="font-display text-2xl sm:text-3xl font-bold text-primary-theme tabular-nums mt-1">${totalUsers}</p>
          <p class="text-[11px] text-secondary-theme mt-0.5 tabular-nums">${verifiedUsers} Verified Accounts</p>
        </div>
        <div class="surface-card rounded-2xl p-4 cursor-pointer hover:border-[var(--accent-primary)] transition-colors" data-admin-tab="verifications">
          <p class="text-[11px] font-semibold text-muted-theme uppercase tracking-wide">Pending ID Docs</p>
          <p class="font-display text-2xl sm:text-3xl font-bold tabular-nums mt-1" style="color: ${pendingDocsCount > 0 ? 'var(--status-pending)' : 'var(--text-primary)'};">${pendingDocsCount}</p>
          <p class="text-[11px] text-secondary-theme mt-0.5 tabular-nums">${docReqs.length} total submissions</p>
        </div>
        <div class="surface-card rounded-2xl p-4 cursor-pointer hover:border-[var(--accent-primary)] transition-colors" data-admin-tab="sales">
          <p class="text-[11px] font-semibold text-muted-theme uppercase tracking-wide">Sale Verifications</p>
          <p class="font-display text-2xl sm:text-3xl font-bold tabular-nums mt-1" style="color: ${pendingSalesCount > 0 ? 'var(--status-pending)' : 'var(--text-primary)'};">${pendingSalesCount}</p>
          <p class="text-[11px] text-secondary-theme mt-0.5 tabular-nums">${verifiedSalesCount} Sale Verified ✓</p>
        </div>
        <div class="surface-card rounded-2xl p-4 col-span-2 sm:col-span-1 flex flex-col justify-between">
          <div>
            <p class="text-[11px] font-semibold text-muted-theme uppercase tracking-wide">Direct Message</p>
            <p class="text-xs text-secondary-theme mt-1">Send alert to any user</p>
          </div>
          <button type="button" id="admin-kpi-msg-btn" class="btn-accent w-full py-2 rounded-xl text-xs font-semibold mt-2 cursor-pointer">
            ✉ Message User
          </button>
        </div>
      </div>

      <!-- Navigation Tabs -->
      <div class="flex flex-wrap items-center gap-2 pb-2 border-b border-hairline">
        ${tabs
          .map(
            (t) => `
            <button type="button" data-admin-tab="${t.id}" class="px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
              state.adminTab === t.id ? 'btn-accent' : 'btn-outline'
            }">
              ${escapeHtml(t.label)}
            </button>
          `
          )
          .join('')}
      </div>

      ${state.adminLoading ? `<p class="text-xs text-muted-theme">Syncing latest live counts...</p>` : ''}

      ${tabBodyHtml}
    </div>
  `;

  container.querySelectorAll('[data-admin-tab]').forEach((el) => {
    el.addEventListener('click', () => {
      state.adminTab = el.getAttribute('data-admin-tab') || 'overview';
      renderAdminDashboardView();
    });
  });
  container.querySelectorAll('[data-admin-doc-filter]').forEach((el) => {
    el.addEventListener('click', () => {
      state.adminDocFilter = el.getAttribute('data-admin-doc-filter') || 'pending';
      renderAdminDashboardView();
    });
  });
  container.querySelectorAll('[data-admin-sale-filter]').forEach((el) => {
    el.addEventListener('click', () => {
      state.adminSaleFilter = el.getAttribute('data-admin-sale-filter') || 'all';
      renderAdminDashboardView();
    });
  });
  container.querySelectorAll('[data-admin-preview-img]').forEach((el) => {
    el.addEventListener('click', () => {
      openAdminDocViewer(
        el.getAttribute('data-admin-preview-img'),
        el.getAttribute('data-admin-preview-title') || 'Document Preview',
        el.getAttribute('data-admin-preview-sub') || 'Submitted Document'
      );
    });
  });
  container.querySelectorAll('[data-admin-message-user]').forEach((el) => {
    el.addEventListener('click', () => {
      openAdminMessageModal(
        el.getAttribute('data-admin-message-user') || '',
        el.getAttribute('data-admin-message-prop') || ''
      );
    });
  });
  container.querySelectorAll('[data-admin-verify-sale]').forEach((el) => {
    el.addEventListener('click', () => {
      const propId = el.getAttribute('data-admin-verify-sale');
      const status = el.getAttribute('data-sale-status');
      if (propId && status) handleAdminSaleVerification(propId, status);
    });
  });
  container.querySelectorAll('[data-admin-prop-status]').forEach((sel) => {
    sel.addEventListener('change', (e) => {
      const propId = sel.getAttribute('data-admin-prop-status');
      if (propId) handleAdminPropertyStatusChange(propId, e.target.value);
    });
  });
  container.querySelectorAll('[data-admin-ask-del-prop]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.adminPendingDeletePropId = btn.getAttribute('data-admin-ask-del-prop');
      renderAdminDashboardView();
    });
  });
  container.querySelectorAll('[data-admin-confirm-del-prop]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const propId = btn.getAttribute('data-admin-confirm-del-prop');
      if (propId) handleAdminDeleteProperty(propId);
    });
  });
  document.getElementById('admin-cancel-del-prop-btn')?.addEventListener('click', () => {
    state.adminPendingDeletePropId = null;
    renderAdminDashboardView();
  });

  document.getElementById('admin-prop-search')?.addEventListener('input', (e) => {
    state.adminPropSearch = e.target.value;
    renderAdminDashboardView();
    document.getElementById('admin-prop-search')?.focus();
  });
  document.getElementById('admin-prop-type-filter')?.addEventListener('change', (e) => {
    state.adminPropTypeFilter = e.target.value;
    renderAdminDashboardView();
  });
  document.getElementById('admin-prop-status-filter')?.addEventListener('change', (e) => {
    state.adminPropStatusFilter = e.target.value;
    renderAdminDashboardView();
  });
  document.getElementById('admin-user-search')?.addEventListener('input', (e) => {
    state.adminUserSearch = e.target.value;
    renderAdminDashboardView();
    document.getElementById('admin-user-search')?.focus();
  });

  document.getElementById('admin-kpi-msg-btn')?.addEventListener('click', () => openAdminMessageModal());
  document.getElementById('admin-overview-msg-btn')?.addEventListener('click', () => openAdminMessageModal());
  document.getElementById('admin-users-compose-msg-btn')?.addEventListener('click', () => openAdminMessageModal());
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
  // Navigation (+ Secret 5-tap or 900ms long-press logo admin shortcut)
  const headerLogoLink = document.querySelector('header a[data-nav="explore"]');
  if (headerLogoLink) {
    let logoPressing = false;
    const startLogoPress = () => {
      clearTimeout(state.logoPressTimer);
      logoPressing = true;
      state.logoLongPressTriggered = false;
      state.logoPressTimer = setTimeout(() => {
        logoPressing = false;
        state.logoLongPressTriggered = true;
        state.logoTapCount = 0;
        openSecretAdminDashboard();
      }, 900);
    };
    const cancelLogoPress = () => {
      logoPressing = false;
      clearTimeout(state.logoPressTimer);
    };
    headerLogoLink.addEventListener('pointerdown', startLogoPress);
    headerLogoLink.addEventListener('pointerup', cancelLogoPress);
    headerLogoLink.addEventListener('pointerleave', cancelLogoPress);
    headerLogoLink.addEventListener('pointercancel', cancelLogoPress);
    headerLogoLink.addEventListener('contextmenu', (e) => {
      if (logoPressing || state.logoLongPressTriggered) e.preventDefault();
    });
  }

  document.querySelectorAll('[data-nav]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.preventDefault();
      if (el.matches('header a[data-nav="explore"]')) {
        if (state.logoLongPressTriggered) {
          state.logoLongPressTriggered = false;
          return;
        }
        state.logoTapCount += 1;
        clearTimeout(state.logoTapTimer);
        state.logoTapTimer = setTimeout(() => {
          state.logoTapCount = 0;
        }, 2500);
        if (state.logoTapCount >= 5) {
          state.logoTapCount = 0;
          clearTimeout(state.logoTapTimer);
          openSecretAdminDashboard();
          return;
        }
      }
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

  // Secret Admin Pattern & Password Gate Controls (Pointer + Touch fallback for all Android WebViews)
  const patternPad = document.getElementById('admin-pattern-pad');
  if (patternPad) {
    let activeTouchDraw = false;
    const updatePointerAndHitDot = (clientX, clientY) => {
      const rect = patternPad.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        state.adminLockState.pointerPos = {
          x: Math.max(0, Math.min(252, ((clientX - rect.left) / rect.width) * 252)),
          y: Math.max(0, Math.min(252, ((clientY - rect.top) / rect.height) * 252))
        };
      }
      const hitDot = findPatternDotUnderPointer(clientX, clientY);
      if (hitDot) {
        addPatternDotWithIntermediate(hitDot);
      }
      renderPatternPadVisuals('accent');
    };

    patternPad.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') return;
      e.preventDefault();
      try {
        patternPad.setPointerCapture(e.pointerId);
      } catch (_) {}
      state.adminLockState.isDrawing = true;
      state.adminLockState.selectedDots = [];
      updatePointerAndHitDot(e.clientX, e.clientY);
    });

    patternPad.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch' || !state.adminLockState.isDrawing) return;
      e.preventDefault();
      updatePointerAndHitDot(e.clientX, e.clientY);
    });

    const finishPatternStroke = (e) => {
      if (e.pointerType === 'touch' || !state.adminLockState.isDrawing) return;
      try {
        if (e.pointerId !== undefined) patternPad.releasePointerCapture(e.pointerId);
      } catch (_) {}
      completeAdminPatternStroke();
    };
    patternPad.addEventListener('pointerup', finishPatternStroke);
    patternPad.addEventListener('pointercancel', finishPatternStroke);

    patternPad.addEventListener(
      'touchstart',
      (e) => {
        if (!e.touches || e.touches.length === 0) return;
        e.preventDefault();
        activeTouchDraw = true;
        state.adminLockState.isDrawing = true;
        state.adminLockState.selectedDots = [];
        updatePointerAndHitDot(e.touches[0].clientX, e.touches[0].clientY);
      },
      { passive: false }
    );

    patternPad.addEventListener(
      'touchmove',
      (e) => {
        if (!activeTouchDraw || !state.adminLockState.isDrawing || !e.touches || e.touches.length === 0) return;
        e.preventDefault();
        updatePointerAndHitDot(e.touches[0].clientX, e.touches[0].clientY);
      },
      { passive: false }
    );

    const finishTouchStroke = () => {
      if (!activeTouchDraw || !state.adminLockState.isDrawing) return;
      activeTouchDraw = false;
      completeAdminPatternStroke();
    };
    patternPad.addEventListener('touchend', finishTouchStroke);
    patternPad.addEventListener('touchcancel', finishTouchStroke);
  }

  document.getElementById('admin-lock-close-btn')?.addEventListener('click', closeAdminLockModal);
  document.getElementById('admin-lock-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'admin-lock-modal') closeAdminLockModal();
  });
  document.getElementById('admin-pattern-cancel-setup-btn')?.addEventListener('click', closeAdminLockModal);
  document.getElementById('admin-pattern-reset-default-btn')?.addEventListener('click', () => {
    try {
      localStorage.setItem(ADMIN_PATTERN_STORAGE_KEY, DEFAULT_ADMIN_PATTERN);
    } catch (_) {}
    showToast('Admin pattern reset to default L-shape.');
    closeAdminLockModal();
  });

  document.getElementById('admin-password-input')?.addEventListener('input', () => {
    const errEl = document.getElementById('admin-password-error');
    if (errEl) errEl.classList.add('hidden');
    updateAdminPinDots();
    const val = (document.getElementById('admin-password-input')?.value || '').trim();
    if (val.length === ADMIN_PASSCODE.length) {
      verifyAdminPasswordInput(true);
    }
  });

  document.getElementById('admin-password-toggle-btn')?.addEventListener('click', () => {
    const input = document.getElementById('admin-password-input');
    const toggleBtn = document.getElementById('admin-password-toggle-btn');
    state.adminLockState.pinVisible = !state.adminLockState.pinVisible;
    if (input) input.type = state.adminLockState.pinVisible ? 'text' : 'password';
    if (toggleBtn) toggleBtn.textContent = state.adminLockState.pinVisible ? 'Hide' : 'Show';
  });

  document.querySelectorAll('.admin-keypad-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-admin-key');
      const input = document.getElementById('admin-password-input');
      const errEl = document.getElementById('admin-password-error');
      if (!input || !key) return;
      if (errEl) errEl.classList.add('hidden');

      if (key === 'clear') {
        input.value = '';
      } else if (key === 'back') {
        input.value = input.value.slice(0, -1);
      } else if (input.value.length < 12) {
        input.value += key;
      }
      updateAdminPinDots();
      if (input.value.trim().length === ADMIN_PASSCODE.length) {
        verifyAdminPasswordInput(true);
      }
    });
  });

  document.getElementById('admin-password-back-btn')?.addEventListener('click', () => {
    state.adminLockState.step = 'pattern';
    state.adminLockState.selectedDots = [];
    renderAdminLockModalUI();
  });

  document.getElementById('admin-password-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    verifyAdminPasswordInput(false);
  });

  // Secret Admin Console Controls & Triggers
  document.getElementById('admin-change-pattern-btn')?.addEventListener('click', () => {
    if (!isUserAdmin() || !state.adminGateUnlocked) return;
    openAdminLockModal('change-pattern-first');
  });
  document.getElementById('admin-refresh-btn')?.addEventListener('click', refreshAdminDashboardData);
  document.getElementById('admin-lock-now-btn')?.addEventListener('click', () => {
    lockSecretAdminDashboard(true);
    showToast('Admin Dashboard locked.');
  });
  document.getElementById('admin-exit-btn')?.addEventListener('click', () => {
    lockSecretAdminDashboard(true);
  });

  document.getElementById('admin-msg-close-btn')?.addEventListener('click', closeAdminMessageModal);
  document.getElementById('admin-msg-cancel-btn')?.addEventListener('click', closeAdminMessageModal);
  document.getElementById('admin-message-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'admin-message-modal') closeAdminMessageModal();
  });
  document.getElementById('admin-message-form')?.addEventListener('submit', handleAdminSendMessage);

  document.getElementById('admin-doc-viewer-close-btn')?.addEventListener('click', closeAdminDocViewer);
  document.getElementById('admin-doc-viewer-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'admin-doc-viewer-modal') closeAdminDocViewer();
  });

  window.addEventListener('hashchange', () => {
    const h = window.location.hash.toLowerCase();
    if (h === '#admin' || h === '#secret-admin') {
      openSecretAdminDashboard();
    }
  });

  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      openSecretAdminDashboard();
    }
  });

  document.getElementById('my-listings-post-btn')?.addEventListener('click', () => openPropertyEditorPage(null, 'my-listings'));
  document.getElementById('editor-signin-btn')?.addEventListener('click', handleSignInClick);
  document.getElementById('editor-back-btn')?.addEventListener('click', () => switchView(state.editorReturnView || 'my-listings'));
  document.getElementById('detail-back-btn')?.addEventListener('click', () => switchView(state.detailReturnView || 'explore'));
  document.getElementById('owner-profile-back-btn')?.addEventListener('click', () => switchView(state.ownerProfileReturnView || 'property-detail'));
  document.getElementById('settings-back-btn')?.addEventListener('click', () => switchView(state.settingsReturnView || 'explore'));
  document.getElementById('cancel-property-form-btn')?.addEventListener('click', () => switchView(state.editorReturnView || 'my-listings'));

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
  document.getElementById('settings-shuffle-btn')?.addEventListener('click', () => {
    shuffleExploreFeed();
    switchView('explore');
  });

  // Requests Page Tabs (Incoming vs Outgoing)
  document.querySelectorAll('.request-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeRequestTab = btn.getAttribute('data-request-tab') || 'incoming';
      renderRequestsView();
    });
  });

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

  // Explore AI Mode Toggle & Shuffle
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

  // Notifications & Admin Messages Drawer
  document.getElementById('header-notifications-btn')?.addEventListener('click', () => openNotificationsDrawer());
  document.getElementById('notifications-close-btn')?.addEventListener('click', closeNotificationsDrawer);
  document.getElementById('notifications-mark-all-btn')?.addEventListener('click', markAllNotificationsRead);
  document.querySelectorAll('.notif-drawer-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => setNotificationsDrawerTab(btn.getAttribute('data-notif-tab')));
  });
  document.getElementById('notifications-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'notifications-modal') closeNotificationsDrawer();
  });

  // Auth Modal & Email Verification Banner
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

  document.getElementById('resend-verify-email-btn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const remainingSec = Math.ceil((state.authCooldowns.verifyEmailUntil - Date.now()) / 1000);
    if (remainingSec > 0) {
      showToast(`Verification email already sent. Please wait ${remainingSec}s and check your inbox/spam.`);
      return;
    }
    if (btn) btn.disabled = true;
    try {
      await resendVerificationEmail();
      state.authCooldowns.verifyEmailUntil = Date.now() + 60000;
      showToast('Verification link sent! Check your inbox and spam folder.');
    } catch (err) {
      if (err?.code === 'auth/too-many-requests') {
        state.authCooldowns.verifyEmailUntil = Date.now() + 120000;
      }
      showToast(getFriendlyAuthError(err), 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  });
  document.getElementById('refresh-verify-email-btn')?.addEventListener('click', async () => {
    try {
      const updatedUser = await refreshCurrentUser();
      if (updatedUser && updatedUser.emailVerified) {
        state.user = updatedUser;
        updateEmailVerifyBanner();
        await ensureUserProfileDocument(updatedUser);
        attachUserListeners(updatedUser);
        renderAllViews();
        showToast('Email verified! Full marketplace access unlocked.');
      } else {
        showToast('Not verified yet. Open the link in your inbox, then click Refresh again.');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not refresh verification status.', 'error');
    }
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

  // Sold Documents Two-Party Closing Modal
  document.getElementById('sold-docs-close-btn')?.addEventListener('click', closeSoldDocsModal);
  document.getElementById('sold-docs-cancel-btn')?.addEventListener('click', closeSoldDocsModal);
  document.getElementById('sold-docs-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'sold-docs-modal') closeSoldDocsModal();
  });
  document.getElementById('sold-buyer-select')?.addEventListener('change', (e) => {
    const reqId = e.target.value;
    const reqObj = state.incomingRequests.find((r) => r.id === reqId);
    state.soldModalState.requestId = reqObj ? reqObj.id : '';
    state.soldModalState.buyerId = reqObj ? reqObj.requesterId : '';
    state.soldModalState.buyerName = reqObj ? reqObj.requesterName || '' : '';
    renderSoldDocsModalUI();
  });
  document.getElementById('sold-buyer-name')?.addEventListener('input', (e) => {
    state.soldModalState.buyerName = e.target.value;
  });
  document.getElementById('sold-amount-input')?.addEventListener('input', (e) => {
    state.soldModalState.saleAmount = Number(e.target.value) || 0;
  });
  document.getElementById('sold-date-input')?.addEventListener('input', (e) => {
    state.soldModalState.soldDate = e.target.value;
  });
  document.getElementById('sold-notes-input')?.addEventListener('input', (e) => {
    state.soldModalState.sellerNotes = e.target.value;
  });
  document.getElementById('sold-buyer-notes-input')?.addEventListener('input', (e) => {
    state.soldModalState.buyerNotes = e.target.value;
  });
  document.getElementById('sold-property-doc-input')?.addEventListener('change', (e) => handleSoldDocFileChange(e, 'sellerProperty'));
  document.getElementById('sold-payment-doc-input')?.addEventListener('change', (e) => handleSoldDocFileChange(e, 'sellerPayment'));
  document.getElementById('sold-buyer-doc-input')?.addEventListener('change', (e) => handleSoldDocFileChange(e, 'buyerDoc'));
  document.getElementById('sold-buyer-payment-input')?.addEventListener('change', (e) => handleSoldDocFileChange(e, 'buyerPayment'));
  document.getElementById('sold-docs-form')?.addEventListener('submit', handleSoldDocsSubmit);

  // Global delegated actions inside main-app
  document.getElementById('main-app')?.addEventListener('click', (e) => {
    const target = e.target.closest('[data-action]');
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
    } else if (action === 'edit-listing' && id) {
      const listing = state.myListings.find((l) => l.id === id);
      if (listing) openPropertyEditorPage(listing, 'my-listings');
    } else if (action === 'open-sold-docs' && id) {
      const listing = state.myListings.find((l) => l.id === id);
      if (listing) openSoldDocsModal(listing);
    } else if (action === 'open-closing-for-request' && id) {
      const propertyId = target.getAttribute('data-property-id') || '';
      openClosingForRequest(id, propertyId);
    } else if (action === 'ask-delete' && id) {
      state.pendingDeleteId = id;
      renderMyListingsView();
    } else if (action === 'cancel-delete') {
      state.pendingDeleteId = null;
      renderMyListingsView();
    } else if (action === 'confirm-delete' && id) {
      handleDeleteListing(id);
    } else if (action === 'accept-request' && id) {
      const note = (document.getElementById(`req-note-${id}`)?.value || '').trim();
      handleRequestStatusAction(id, 'Accepted', note);
    } else if (action === 'decline-request' && id) {
      const note = (document.getElementById(`req-note-${id}`)?.value || '').trim();
      handleRequestStatusAction(id, 'Declined', note);
    } else if (action === 'complete-request' && id) {
      const note = (document.getElementById(`req-note-${id}`)?.value || '').trim();
      handleRequestStatusAction(id, 'Completed', note);
    } else if (action === 'cancel-request' && id) {
      handleCancelOutgoingRequest(id);
    } else if (action === 'admin-verify') {
      const uid = target.getAttribute('data-uid');
      const status = target.getAttribute('data-status');
      if (uid && status) handleAdminVerificationAction(uid, status);
    }
  });

  document.getElementById('main-app')?.addEventListener('change', (e) => {
    const target = e.target.closest('[data-action="change-status"]');
    if (!target) return;
    const id = target.getAttribute('data-id');
    if (id) handleStatusChange(id, target.value);
  });
}

// ---------- Android PWA Install & Offline Status ----------

function updateInstallAppButtons() {
  const headerBtn = document.getElementById('header-install-app-btn');
  const settingsGroup = document.getElementById('settings-app-install-group');
  const settingsBtn = document.getElementById('settings-install-app-btn');
  const settingsSub = document.getElementById('settings-install-subtitle');

  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.navigator?.standalone === true;
  state.pwaInstalled = Boolean(isStandalone);

  if (state.pwaInstalled) {
    headerBtn?.classList.add('hidden');
    settingsGroup?.classList.add('hidden');
    return;
  }

  settingsGroup?.classList.remove('hidden');
  headerBtn?.classList.toggle('hidden', !state.pwaDeferredPrompt);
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
}

async function triggerAppInstall() {
  if (state.pwaDeferredPrompt) {
    try {
      await state.pwaDeferredPrompt.prompt();
      const choice = await state.pwaDeferredPrompt.userChoice;
      if (choice?.outcome === 'accepted') {
        state.pwaDeferredPrompt = null;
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
    registerSW({ immediate: true });
  } catch (_) {}

  updateInstallAppButtons();

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.pwaDeferredPrompt = e;
    updateInstallAppButtons();
  });

  window.addEventListener('appinstalled', () => {
    state.pwaDeferredPrompt = null;
    state.pwaInstalled = true;
    updateInstallAppButtons();
    showToast('Gharana app installed!');
  });

  document.getElementById('header-install-app-btn')?.addEventListener('click', triggerAppInstall);
  document.getElementById('settings-install-app-btn')?.addEventListener('click', triggerAppInstall);
  document.getElementById('install-guide-close-btn')?.addEventListener('click', () => {
    document.getElementById('install-guide-modal')?.classList.add('hidden');
  });
  document.getElementById('install-guide-done-btn')?.addEventListener('click', () => {
    document.getElementById('install-guide-modal')?.classList.add('hidden');
  });
  document.getElementById('install-guide-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'install-guide-modal') {
      document.getElementById('install-guide-modal')?.classList.add('hidden');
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
  applyTheme(state.theme, false);
  wireEvents();
  initPWAInstallAndOffline();
  initExploreSentinelObserver();
  renderAllViews();

  await testConnection();
  await checkGoogleRedirectResult();
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady();
  }
  attachPublicListingsListener();

  onAuthStateChanged(auth, async (user) => {
    state.user = user;
    state.authReady = true;
    updateHeaderPrimaryAction();

    if (!state.unsubs.publicListings) {
      attachPublicListingsListener();
    }

    if (user && user.emailVerified) {
      await ensureUserProfileDocument(user);
      attachUserListeners(user);
      const h = window.location.hash.toLowerCase();
      if (state.adminPendingAfterSignIn && state.adminGateUnlocked && isUserAdmin()) {
        state.adminPendingAfterSignIn = false;
        openSecretAdminDashboard();
      } else if ((h === '#admin' || h === '#secret-admin') && isUserAdmin() && state.activeView !== 'admin') {
        openSecretAdminDashboard();
      }
    } else if (user) {
      detachUserListeners();
      state.profile = {
        uid: user.uid,
        displayName: (user.displayName || user.email?.split('@')[0] || 'Gharana Member').slice(0, 80),
        email: (user.email || '').slice(0, 160),
        phone: '',
        city: '',
        role: 'Seeker',
        bio: '',
        avatarBase64: '',
        verificationStatus: 'unverified'
      };
    } else {
      detachUserListeners();
    }
    renderAllViews();
  });
}

initApp();
