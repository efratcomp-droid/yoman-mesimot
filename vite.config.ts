/// <reference types="vitest/config" />
import { execFileSync } from 'node:child_process'
import { copyFileSync, createReadStream, existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

/**
 * Anything served from a Supabase project. Task data must always come from the
 * network (or from IndexedDB via the app's own offline queue) — never from a
 * stale service-worker cache, which would silently show outdated tasks.
 */
const SUPABASE_URL_PATTERN = /^https:\/\/[a-z0-9-]+\.supabase\.(co|in)\//i

/** GitHub Pages serves this repo from a project subpath, not the domain root. */
const BASE = '/yoman-mesimot/'

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function packageVersion(dir: string): string {
  const pkg = JSON.parse(
    readFileSync(resolve(__dirname, 'node_modules', dir, 'package.json'), 'utf8'),
  ) as { version: string }
  return pkg.version
}

/**
 * Text recognition files: Tesseract's worker, its WebAssembly engine and the
 * Hebrew model. They are served from this site, never from a CDN, so a photo
 * is read with nothing leaving the device and nothing fetched from anyone
 * else. The folder is named after the three package versions: the service
 * worker caches these files cache-first, and an upgrade must change the URL
 * or the old copy would be served forever.
 */
const OCR_DIR = `ocr/tjs-${packageVersion('tesseract.js')}_core-${packageVersion(
  'tesseract.js-core',
)}_heb-${packageVersion('@tesseract.js-data/heb')}`

/** Served path -> file in node_modules. Only the LSTM engine builds are
 * shipped (the app always asks for OEM.LSTM_ONLY); the worker picks the one
 * the device supports, so a phone downloads exactly one of the three. */
const OCR_FILES: Record<string, string> = {
  'worker.min.js': 'tesseract.js/dist/worker.min.js',
  'core/tesseract-core-lstm.wasm.js': 'tesseract.js-core/tesseract-core-lstm.wasm.js',
  'core/tesseract-core-simd-lstm.wasm.js':
    'tesseract.js-core/tesseract-core-simd-lstm.wasm.js',
  'core/tesseract-core-relaxedsimd-lstm.wasm.js':
    'tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js',
  // best_int is Tesseract's own default for LSTM-only: a quarter of the size
  // of the float model, with the same recognition network.
  'lang/heb.traineddata.gz': '@tesseract.js-data/heb/4.0.0_best_int/heb.traineddata.gz',
}

function ocrSource(file: string): string {
  return resolve(__dirname, 'node_modules', OCR_FILES[file])
}

/** Emits the OCR files into dist/ on build, and serves them in dev. */
function ocrAssets(): Plugin {
  const prefix = `${BASE}${OCR_DIR}/`
  return {
    name: 'ocr-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split('?')[0] ?? ''
        if (!path.startsWith(prefix)) {
          next()
          return
        }
        const file = path.slice(prefix.length)
        if (!(file in OCR_FILES) || !existsSync(ocrSource(file))) {
          res.statusCode = 404
          res.end()
          return
        }
        res.setHeader(
          'Content-Type',
          file.endsWith('.js') ? 'text/javascript' : 'application/gzip',
        )
        createReadStream(ocrSource(file)).pipe(res)
      })
    },
    generateBundle() {
      for (const file of Object.keys(OCR_FILES)) {
        this.emitFile({
          type: 'asset',
          fileName: `${OCR_DIR}/${file}`,
          source: readFileSync(ocrSource(file)),
        })
      }
    },
  }
}

/**
 * A visible build identity, so it is possible to tell from the device itself
 * which build is running. package.json's version alone cannot answer that —
 * it stays 0.1.0 across every deploy — so the commit is appended to it.
 */
function resolveBuildVersion(): string {
  const { version } = JSON.parse(
    readFileSync(resolve(__dirname, 'package.json'), 'utf8'),
  ) as { version: string }

  const sha = process.env.GITHUB_SHA ?? readGitSha()
  return sha ? `${version}+${sha.slice(0, 7)}` : version
}

function readGitSha(): string | null {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: __dirname,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    // A tarball checkout with no git metadata still has to build.
    return null
  }
}

/**
 * GitHub Pages has no server-side rewrite, so a deep link (or a hard refresh on
 * one) 404s before the service worker exists to answer it. Pages serves
 * 404.html for those, so shipping a copy of index.html under that name makes the
 * very first load of any path boot the app. It is deliberately left out of the
 * precache manifest: once the SW is installed, navigateFallback handles this.
 */
function spaFallback(): Plugin {
  return {
    name: 'spa-404-fallback',
    apply: 'build',
    closeBundle() {
      const dist = resolve(__dirname, 'dist')
      copyFileSync(resolve(dist, 'index.html'), resolve(dist, '404.html'))
    },
  }
}

export default defineConfig({
  base: BASE,
  define: {
    __APP_VERSION__: JSON.stringify(resolveBuildVersion()),
    __OCR_ASSET_PATH__: JSON.stringify(`${BASE}${OCR_DIR}/`),
  },
  plugins: [
    react(),
    ocrAssets(),
    VitePWA({
      registerType: 'autoUpdate',
      // The generated registerSW.js only registers once, on `load`. An iOS
      // home-screen app is resumed rather than reloaded, so that snippet can
      // go days without ever asking whether a new worker exists. src/lib/
      // serviceWorker.ts registers by hand and re-checks on every foreground.
      injectRegister: null,
      // The icons live in public/ and are already covered by globPatterns
      // below, so listing them in includeAssets would only duplicate entries.
      manifest: {
        name: 'יומן משימות',
        short_name: 'משימות',
        description: 'יומן משימות אישי מסונכרן',
        dir: 'rtl',
        lang: 'he',
        display: 'standalone',
        orientation: 'portrait',
        theme_color: '#4A2C52',
        background_color: '#FBF7F3',
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'pwa-maskable-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // Precached so the shell opens instantly and works with no network.
        // HTML is deliberately absent: see the navigation route below.
        globPatterns: ['**/*.{js,css,svg,png,ico,woff,woff2}'],
        // The OCR files (about 4.5MB a device) are left out of the precache:
        // precaching would download them at install, for every update, even
        // if a photo is never taken. They are cached on first use instead,
        // by the cache-first route below. The OCR code chunk goes with them.
        globIgnores: ['ocr/**', 'assets/tesseract-*.js'],
        cleanupOutdatedCaches: true,
        // Both are what make an update land without a reinstall: the new
        // worker activates instead of waiting for every tab to close, and it
        // takes over the open page immediately. Set explicitly rather than
        // relying on what registerType: 'autoUpdate' happens to imply.
        clientsClaim: true,
        skipWaiting: true,
        // Explicitly off. The plugin otherwise defaults it to index.html,
        // which registers a NavigationRoute bound to the *precached* copy —
        // cache-first, and exactly how an old index.html gets pinned forever.
        // With index.html out of the precache that handler would also throw
        // at startup and take the whole worker down with it. Navigations go
        // through the NetworkFirst route below instead.
        navigateFallback: undefined,
        runtimeCaching: [
          {
            // Explicit NetworkOnly so no future default can start caching data.
            urlPattern: SUPABASE_URL_PATTERN,
            handler: 'NetworkOnly',
          },
          {
            // index.html names the hashed asset files, so a stale copy of it
            // pins a stale app. It must never be answered from cache before
            // the network has been asked. The cache is the offline fallback
            // only, which keeps the installed app working with no signal.
            urlPattern: ({ request }: { request: Request }) =>
              request.mode === 'navigate',
            handler: 'NetworkFirst',
            options: {
              cacheName: 'app-shell',
              // Falls back to the last good shell rather than hanging on a
              // network that accepts the connection and then stalls.
              networkTimeoutSeconds: 4,
              expiration: { maxEntries: 8 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // Fetched only when a photo is first read, then kept: the model
            // and engine are large and never change under the same URL (the
            // folder name carries their versions). maxEntries keeps the
            // current set of files plus room for one superseded set while it
            // ages out, so an upgrade does not leave the old 4.5MB behind.
            urlPattern: new RegExp(`${escapeRegExp(BASE)}(?:ocr/|assets/tesseract-)`),
            handler: 'CacheFirst',
            options: {
              cacheName: 'ocr-assets',
              expiration: { maxEntries: 8, purgeOnQuotaError: true },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\//,
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'google-fonts-stylesheets' },
          },
          {
            urlPattern: /^https:\/\/fonts\.gstatic\.com\//,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts-files',
              expiration: { maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
    // Last, so its closeBundle runs after the service worker is generated and
    // 404.html stays out of the precache manifest.
    spaFallback(),
  ],
  build: {
    rollupOptions: {
      output: {
        // A stable name for the lazily loaded OCR library, so the service
        // worker can tell it apart from the app shell (see globIgnores).
        manualChunks(id) {
          if (id.includes('node_modules/tesseract.js/')) {
            return 'tesseract'
          }
          return undefined
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './src/test/setup.ts',
  },
})
