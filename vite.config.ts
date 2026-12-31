import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import {transform as lightningTransform} from 'lightningcss';
import path from 'path';
import postcss from 'postcss';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

function colorMixFallback(value: string, prop: string): string | null {
  const m = value.match(/color-mix\(\s*in\s+(?:oklab|srgb)\s*,\s*([^,]+?)\s+(\d+(?:\.\d+)?)%\s*,\s*transparent\s*\)/i);
  if (!m) return null;
  const base = m[1].trim();
  const alpha = Math.max(0, Math.min(1, Number(m[2]) / 100));
  if (base === 'var(--color-black)' || base === '#000' || base === 'black') {
    return `rgba(0, 0, 0, ${alpha})`;
  }
  if (base === 'var(--color-white)' || base === '#fff' || base === 'white') {
    return `rgba(255, 255, 255, ${alpha})`;
  }
  if (base === 'var(--bg-canvas)') {
    return 'var(--bg-canvas)';
  }
  if (base === 'var(--accent-primary)') {
    return prop === 'background-color' ? 'var(--accent-soft)' : 'var(--accent-primary)';
  }
  if (base.toLowerCase() === 'currentcolor') {
    return 'var(--text-muted, #8d9288)';
  }
  return null;
}

function normalizeLegacySelector(sel: string): string {
  let out = sel;
  out = out.replace(/\[hidden\]:where\(:not\(\[hidden=until-found\]\)\)/g, '[hidden]');
  out = out.replace(/button,input:where\(\[type=button\],\[type=reset\],\[type=submit\]\)/g, 'button,input[type=button],input[type=reset],input[type=submit]');
  out = out.replace(/:where\(select:is\(\[multiple\],\[size\]\)\)\s*optgroup\s*option/g, 'select[multiple] optgroup option,select[size] optgroup option');
  out = out.replace(/:where\(select:is\(\[multiple\],\[size\]\)\)\s*optgroup/g, 'select[multiple] optgroup,select[size] optgroup');
  out = out.replace(/:is\(:where\(\.group\):hover\s+([^)]+)\)/g, '.group:hover $1');
  out = out.replace(/abbr:where\(\[title\]\)/g, 'abbr[title]');
  out = out.replace(/:-moz-focusring:where\(:not\(iframe\)\)/g, ':-moz-focusring:not(iframe)');
  // Unwrap remaining single-clause :where(...) wrappers such as :where(.space-y-4>:not(:last-child))
  let safety = 0;
  while (out.includes(':where(') && safety < 10) {
    safety += 1;
    const idx = out.indexOf(':where(');
    let depth = 0;
    let end = -1;
    let hasTopComma = false;
    for (let i = idx + 7; i < out.length; i += 1) {
      const ch = out[i];
      if (ch === '(') depth += 1;
      else if (ch === ')') {
        if (depth === 0) {
          end = i;
          break;
        }
        depth -= 1;
      } else if (ch === ',' && depth === 0) {
        hasTopComma = true;
      }
    }
    if (end === -1 || hasTopComma) break;
    const inner = out.slice(idx + 7, end);
    out = out.slice(0, idx) + inner + out.slice(end + 1);
  }
  return out;
}

function universalCssCompatPostcss(): postcss.Plugin {
  return {
    postcssPlugin: 'gharana-universal-css-compat',
    Once(root) {
      // 1. Unwrap @layer blocks in-place so pre-Chrome-99 Android browsers apply utilities & base styles
      let hadLayer = true;
      let layerPasses = 0;
      while (hadLayer && layerPasses < 8) {
        hadLayer = false;
        layerPasses += 1;
        root.walkAtRules('layer', (atRule) => {
          hadLayer = true;
          if (atRule.nodes && atRule.nodes.length > 0) {
            atRule.replaceWith(atRule.nodes);
          } else {
            atRule.remove();
          }
        });
      }

      // 2. Unwrap Tailwind's @supports fallback for --tw-* defaults so older Chrome/WebView initializes them
      root.walkAtRules('supports', (atRule) => {
        if (atRule.params.includes('-webkit-hyphens') && atRule.params.includes('-moz-orient')) {
          if (atRule.nodes && atRule.nodes.length > 0) {
            atRule.replaceWith(atRule.nodes);
          }
        }
      });

      // 3. Lower modern selectors (:where / :is) for older Android browsers
      root.walkRules((rule) => {
        if (rule.selector.includes(':where(') || rule.selector.includes(':is(')) {
          rule.selector = normalizeLegacySelector(rule.selector);
        }
      });

      // 4. Add legacy fallbacks before modern declarations (inset, translate, scale, oklab gradients, color-mix)
      root.walkDecls((decl) => {
        if (decl.prop === '--tw-gradient-position' && /\s+in\s+(?:oklab|oklch|srgb|hsl)\b/i.test(decl.value)) {
          decl.value = decl.value.replace(/\s+in\s+(?:oklab|oklch|srgb|hsl)\b/gi, '');
        }
        if (decl.prop === 'translate') {
          const prev = decl.prev();
          if (!prev || prev.type !== 'decl' || prev.prop !== 'transform') {
            const parts = decl.value.trim().split(/\s+/);
            const tx = parts[0] === 'var(--tw-translate-x)' ? 'var(--tw-translate-x, 0)' : (parts[0] || '0');
            const ty = parts[1] === 'var(--tw-translate-y)' ? 'var(--tw-translate-y, 0)' : (parts[1] || '0');
            decl.cloneBefore({prop: 'transform', value: `translate(${tx}, ${ty})`});
          }
        }
        if (decl.prop === 'scale') {
          const prev = decl.prev();
          if (!prev || prev.type !== 'decl' || prev.prop !== 'transform') {
            const parts = decl.value.trim().split(/\s+/);
            if (parts.length === 1) {
              decl.cloneBefore({prop: 'transform', value: `scale(${parts[0]})`});
            } else {
              const sx = parts[0] === 'var(--tw-scale-x)' ? 'var(--tw-scale-x, 1)' : (parts[0] || '1');
              const sy = parts[1] === 'var(--tw-scale-y)' ? 'var(--tw-scale-y, 1)' : (parts[1] || sx);
              decl.cloneBefore({prop: 'transform', value: `scale(${sx}, ${sy})`});
            }
          }
        }
        if (decl.value.includes('color-mix(')) {
          const fallback = colorMixFallback(decl.value, decl.prop);
          if (fallback) {
            const prev = decl.prev();
            if (!prev || prev.type !== 'decl' || prev.prop !== decl.prop || prev.value !== fallback) {
              decl.cloneBefore({prop: decl.prop, value: fallback});
            }
          }
        }
      });

      // 5. Lower media query range syntax (width >= 768px), inset, and static oklab/oklch colors via LightningCSS
      try {
        const transformed = lightningTransform({
          filename: 'styles.css',
          code: Buffer.from(root.toString(), 'utf8'),
          minify: false,
          targets: {
            chrome: 70 << 16,
            android: 70 << 16,
            safari: 12 << 16,
            firefox: 68 << 16,
          },
        });
        const nextRoot = postcss.parse(new TextDecoder().decode(transformed.code));
        nextRoot.walkRules((rule) => {
          if (/:is\(:lang\(/i.test(rule.selector)) {
            if (/:not\(:is\(:lang\([^)]+\)(?:,\s*:lang\([^)]+\))*\)\)/i.test(rule.selector)) {
              rule.selector = rule.selector.replace(/:not\(:is\(:lang\([^)]+\)(?:,\s*:lang\([^)]+\))*\)\)/gi, '');
            } else {
              rule.remove();
              return;
            }
          }
          if (rule.selector.includes(':where(')) {
            rule.selector = rule.selector.replace(
              /input:where\(\[type="button"\],\s*\[type="reset"\],\s*\[type="submit"\]\)/g,
              'input[type="button"], input[type="reset"], input[type="submit"]'
            );
          }
          if (rule.selector.includes('select:is([multiple], [size])')) {
            rule.selector = rule.selector.replace(/select:is\(\[multiple\],\s*\[size\]\)\s*([^\n,]+)/g, 'select[multiple] $1, select[size] $1');
          }
        });
        root.removeAll();
        root.append(nextRoot.nodes);
      } catch (_) {
        // Keep PostCSS-lowered AST if LightningCSS encounters a custom syntax edge case
      }
    },
  };
}

export default defineConfig(() => {
  return {
    base: './',
    css: {
      postcss: {
        plugins: [universalCssCompatPostcss()],
      },
    },
    build: {
      sourcemap: false,
      target: ['es2018', 'chrome70', 'safari12', 'firefox68'],
      cssTarget: ['chrome70', 'safari12', 'firefox68'],
    },
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'icon.svg',
          'favicon.png',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
        ],
        manifest: {
          id: './',
          name: 'Gharana — Direct Property Listings',
          short_name: 'Gharana',
          description:
            'Lightweight property listings directory for Rent, Sale, and PG homes with direct owner contact.',
          theme_color: '#1f513f',
          background_color: '#f6f3ed',
          display: 'standalone',
          orientation: 'portrait-primary',
          start_url: './',
          scope: './',
          icons: [
            {
              src: './pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: './pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: './pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,jpg,woff,woff2}'],
          globIgnores: [
            '**/hero_modern_residence_*.jpg',
            '**/listing_garden_villa_*.jpg',
            '**/listing_studio_loft_*.jpg',
          ],
          maximumFileSizeToCacheInBytes: 2 * 1024 * 1024,
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
          type: 'module',
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
