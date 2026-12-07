/**
 * Client-side image compression to Base64 JPEG data URLs.
 * Keeps property photos, avatars, and verification documents safely within Firestore document limits.
 */

export function compressImageToBase64(file, options = {}) {
  const maxWidth = options.maxWidth || 840;
  const maxHeight = options.maxHeight || 680;
  const maxChars = options.maxChars || 135000;
  const initialQuality = options.quality || 0.72;

  return new Promise((resolve, reject) => {
    if (!file || !file.type || !file.type.startsWith('image/')) {
      reject(new Error('Please select a valid image file (JPG, PNG, or WebP).'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Failed to decode the selected image.'));
      img.onload = () => {
        let width = img.naturalWidth || img.width;
        let height = img.naturalHeight || img.height;

        const ratio = Math.min(maxWidth / width, maxHeight / height, 1);
        width = Math.max(1, Math.round(width * ratio));
        height = Math.max(1, Math.round(height * ratio));

        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable for image compression.'));
          return;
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
            resolve(result);
            return;
          }

          quality = Math.max(0.36, quality - 0.12);
          currentW = Math.round(currentW * 0.82);
          currentH = Math.round(currentH * 0.82);
        }

        if (result.length > maxChars) {
          reject(new Error('Image is still too large after compression. Please pick a smaller image.'));
        } else {
          resolve(result);
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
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
