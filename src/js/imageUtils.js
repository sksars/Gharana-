/**
 * Client-side image compression to Base64 JPEG data URLs.
 * Keeps property photos, avatars, and verification documents safely within Firestore document limits.
 */

const MAX_UPLOAD_IMAGE_BYTES = 15 * 1024 * 1024;
const ALLOWED_RASTER_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/bmp',
  'image/heic',
  'image/heif',
  'image/avif'
]);

export function sanitizeMediaUrl(url, fallback = '') {
  if (typeof url !== 'string') return fallback;
  const trimmed = url.trim();
  if (!trimmed) return fallback;

  // Reject control chars or unsafe HTML/script schemes immediately
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return fallback;

  // Allow safe bundled raster assets without path traversal
  if (/^(?:\.\/|\/)src\/assets\/[a-zA-Z0-9_.\-/]+\.(?:jpe?g|png|webp|gif)$/i.test(trimmed)) {
    if (trimmed.includes('..')) return fallback;
    return trimmed;
  }

  // Allow safe base64 raster data URLs only (explicitly block image/svg+xml, text/html, etc.)
  if (/^data:image\/(?:jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }

  // Allow strictly HTTPS external URLs (or localhost HTTP during local dev)
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.href;
    }
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return parsed.href;
    }
  } catch (_) {
    return fallback;
  }

  return fallback;
}

function isLikelyImageFile(file) {
  if (!file) return false;
  if (typeof file.size === 'number' && file.size > MAX_UPLOAD_IMAGE_BYTES) {
    return false;
  }
  const type = String(file.type || '').toLowerCase();
  if (type === 'image/svg+xml') return false;
  if (type) {
    if (ALLOWED_RASTER_MIME_TYPES.has(type)) return true;
    if (type !== 'application/octet-stream') return false;
  }
  const name = String(file.name || '').toLowerCase();
  if (name.endsWith('.svg')) return false;
  return !name || /\.(jpe?g|png|webp|gif|bmp|heic|heif|avif)$/i.test(name);
}

function readFileAsImageElement(file) {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error('Please select a valid image file (JPG, PNG, or WebP).'));
      return;
    }
    if (typeof file.size === 'number' && file.size > MAX_UPLOAD_IMAGE_BYTES) {
      reject(new Error('Image file is too large (max 15 MB). Please choose a smaller photo.'));
      return;
    }
    if (!isLikelyImageFile(file)) {
      reject(new Error('Unsupported file format. Please select a JPG, PNG, or WebP image.'));
      return;
    }

    const loadFromUrl = (url, revokeOnDone = false) => {
      const img = new Image();
      img.onload = () => {
        if (revokeOnDone) {
          try { URL.revokeObjectURL(url); } catch (_) {}
        }
        resolve(img);
      };
      img.onerror = () => {
        if (revokeOnDone) {
          try { URL.revokeObjectURL(url); } catch (_) {}
        }
        reject(new Error('Failed to decode the selected image. Please try JPG or PNG.'));
      };
      img.src = url;
    };

    if (typeof FileReader === 'undefined') {
      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        try {
          loadFromUrl(URL.createObjectURL(file), true);
          return;
        } catch (_) {}
      }
      reject(new Error('Could not read the selected image file in this browser.'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => {
      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        try {
          const objUrl = URL.createObjectURL(file);
          loadFromUrl(objUrl, true);
          return;
        } catch (_) {}
      }
      reject(new Error('Could not read the selected image file.'));
    };
    reader.onload = () => loadFromUrl(String(reader.result), false);
    reader.readAsDataURL(file);
  });
}

export function compressImageToBase64(file, options = {}) {
  const maxWidth = options.maxWidth || 840;
  const maxHeight = options.maxHeight || 680;
  const maxChars = options.maxChars || 135000;
  const initialQuality = options.quality || 0.72;

  return readFileAsImageElement(file).then((img) => {
    let width = Math.max(1, img.naturalWidth || img.width || maxWidth);
    let height = Math.max(1, img.naturalHeight || img.height || maxHeight);

    const ratio = Math.min(maxWidth / width, maxHeight / height, 1);
    width = Math.max(1, Math.round(width * ratio));
    height = Math.max(1, Math.round(height * ratio));

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas context unavailable for image compression.');
    }

    let currentW = width;
    let currentH = height;
    let quality = initialQuality;
    let result = '';

    for (let attempt = 0; attempt < 6; attempt++) {
      canvas.width = currentW;
      canvas.height = currentH;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, currentW, currentH);
      ctx.drawImage(img, 0, 0, currentW, currentH);

      result = canvas.toDataURL('image/jpeg', quality);
      if (result.length <= maxChars) {
        return result;
      }

      quality = Math.max(0.36, quality - 0.12);
      currentW = Math.round(currentW * 0.82);
      currentH = Math.round(currentH * 0.82);
    }

    if (result.length > maxChars) {
      throw new Error('Image is still too large after compression. Please pick a smaller image.');
    }
    return result;
  });
}

export function loadImageElement(source) {
  if (typeof source === 'string') {
    const trimmed = source.trim();
    const safeUrl = trimmed.startsWith('blob:') ? trimmed : sanitizeMediaUrl(trimmed, '');
    if (!safeUrl) {
      return Promise.reject(new Error('Blocked unsafe image URL.'));
    }
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onerror = () => reject(new Error('Failed to decode the selected image.'));
      img.onload = () => resolve(img);
      img.src = safeUrl;
    });
  }
  return readFileAsImageElement(source);
}

export function getTargetCanvasDimensions(naturalW, naturalH, aspectRatio = '4:3', maxLongSide = 820) {
  const safeW = Math.max(1, naturalW || 800);
  const safeH = Math.max(1, naturalH || 600);
  let targetRatio = safeW / safeH;

  if (aspectRatio === '16:9') targetRatio = 16 / 9;
  else if (aspectRatio === '4:3') targetRatio = 4 / 3;
  else if (aspectRatio === '1:1') targetRatio = 1;

  let outW;
  let outH;
  if (targetRatio >= 1) {
    outW = maxLongSide;
    outH = Math.max(120, Math.round(maxLongSide / targetRatio));
  } else {
    outH = maxLongSide;
    outW = Math.max(120, Math.round(maxLongSide * targetRatio));
  }

  // Never upscale tiny original images unnecessarily when using original aspect
  if (aspectRatio === 'original' && safeW <= maxLongSide && safeH <= maxLongSide) {
    outW = safeW;
    outH = safeH;
  }

  return { width: outW, height: outH };
}

export function drawResizedImageToCanvas(canvas, img, options = {}) {
  const {
    aspectRatio = '4:3',
    fitMode = 'cover',
    zoom = 1,
    offsetX = 0,
    offsetY = 0,
    maxLongSide = 820,
    backgroundColor = '#f1efe9'
  } = options;

  const naturalW = img.naturalWidth || img.width || 800;
  const naturalH = img.naturalHeight || img.height || 600;
  const { width, height } = getTargetCanvasDimensions(naturalW, naturalH, aspectRatio, maxLongSide);

  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas context unavailable for image resize.');
  }

  ctx.fillStyle = fitMode === 'contain' ? backgroundColor : '#ffffff';
  ctx.fillRect(0, 0, width, height);

  const scaleX = width / naturalW;
  const scaleY = height / naturalH;
  const baseScale = fitMode === 'contain' ? Math.min(scaleX, scaleY) : Math.max(scaleX, scaleY);
  const effectiveScale = baseScale * Math.max(1, Math.min(3, Number(zoom) || 1));

  const drawW = naturalW * effectiveScale;
  const drawH = naturalH * effectiveScale;

  const extraX = Math.max(0, (drawW - width) / 2);
  const extraY = Math.max(0, (drawH - height) / 2);
  const clampedOffsetX = Math.max(-100, Math.min(100, Number(offsetX) || 0)) / 100;
  const clampedOffsetY = Math.max(-100, Math.min(100, Number(offsetY) || 0)) / 100;

  const dx = (width - drawW) / 2 + clampedOffsetX * extraX;
  const dy = (height - drawH) / 2 + clampedOffsetY * extraY;

  ctx.drawImage(img, dx, dy, drawW, drawH);
  return { width, height };
}

export function exportResizedImageToBase64(img, options = {}) {
  const maxChars = options.maxChars || 90000;
  const initialQuality = options.quality || 0.68;
  let maxLongSide = options.maxLongSide || 760;

  const canvas = document.createElement('canvas');
  let quality = initialQuality;
  let result = '';

  for (let attempt = 0; attempt < 6; attempt++) {
    drawResizedImageToCanvas(canvas, img, { ...options, maxLongSide });
    result = canvas.toDataURL('image/jpeg', quality);
    if (result.length <= maxChars) {
      return result;
    }
    quality = Math.max(0.38, quality - 0.12);
    maxLongSide = Math.max(360, Math.round(maxLongSide * 0.82));
  }

  if (result.length > maxChars) {
    throw new Error('Resized image is still too large. Choose a smaller size or lower zoom.');
  }
  return result;
}

export function estimateBase64KB(dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string') return 0;
  if (!dataUrl.startsWith('data:')) return 0;
  const base64Part = dataUrl.split(',')[1] || '';
  return Math.max(1, Math.round((base64Part.length * 3) / 4 / 1024));
}

export function escapeHtml(text) {
  const str = String(text ?? '');
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
