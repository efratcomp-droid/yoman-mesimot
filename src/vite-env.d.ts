/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string
  readonly VITE_SUPABASE_ANON_KEY: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

/** Injected at build time by vite.config.ts: "0.1.0+9e526ac". */
declare const __APP_VERSION__: string

/** Injected by vite.config.ts: the folder holding Tesseract's worker, engine
 * and Hebrew model, e.g. "/yoman-mesimot/ocr/tjs-7.0.0_core-7.0.0_heb-1.0.0/". */
declare const __OCR_ASSET_PATH__: string
