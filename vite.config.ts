import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

const SW_TEMPLATE = new URL('./sw/sw.js', import.meta.url)
const PUBLIC_DIR = fileURLToPath(new URL('./public', import.meta.url))

/**
 * Public-dir files worth precaching; everything else there is incidental.
 * Deliberately NOT a blanket image match: og.jpg is a ~180 KB social-preview
 * card that only link scrapers ever fetch (they do not run service workers), so
 * precaching it would cost every installed player that payload for nothing.
 * It is JPEG, not PNG, for the same reason — scrapers re-fetch it on every
 * share, and q90 costs a third of the bytes with no visible loss on the card.
 */
const PRECACHE_PUBLIC = /^(icon-.*\.png|favicon\.svg|manifest\.webmanifest)$/

/**
 * Emits dist/sw.js from sw/sw.js with a per-release build id and the exact list
 * of URLs this release consists of (pre-release audit finding B1).
 *
 * The id is a hash of the CONTENT of everything the worker CACHES (the bundle
 * plus the precached public files), so it changes exactly when the cached
 * release changes — and because it lands inside sw.js, the browser sees a
 * byte-different worker and actually re-runs install/activate. Files shipped but
 * deliberately not precached (og.jpg) are outside both the hash and the cache:
 * nothing the SW serves depends on them, so they must not force every installed
 * client to re-download the whole precache. The old worker
 * lived in public/ and was copied verbatim, which is precisely why it was never
 * reinstalled and its cache was never purged.
 *
 * Emitting (rather than rewriting dist/sw.js afterwards) keeps this ordering-safe:
 * the file goes through Rollup's normal asset pipeline instead of racing Vite's
 * public-dir copy.
 */
function serviceWorker(): Plugin {
  let base = '/'
  return {
    name: 'tetris-service-worker',
    apply: 'build',
    // post: Vite's html plugin emits index.html during generateBundle too, and
    // without this we run first and precache every asset EXCEPT the shell.
    enforce: 'post',
    configResolved(config) {
      base = config.base
    },
    generateBundle(_options, bundle) {
      const hash = createHash('sha256')
      // The navigation URL itself, so an offline visit hits the cache directly
      // instead of falling through to the index.html entry.
      const urls: string[] = [base]

      for (const fileName of Object.keys(bundle).sort()) {
        const entry = bundle[fileName]
        const content = entry.type === 'chunk' ? entry.code : entry.source
        hash.update(fileName)
        hash.update(typeof content === 'string' ? content : Buffer.from(content))
        urls.push(base + fileName)
      }

      // public/ is copied outside the bundle, so pick it up from disk.
      for (const fileName of readdirSync(PUBLIC_DIR).sort()) {
        if (!PRECACHE_PUBLIC.test(fileName)) continue
        const path = `${PUBLIC_DIR}/${fileName}`
        if (!statSync(path).isFile()) continue
        hash.update(fileName)
        hash.update(readFileSync(path))
        urls.push(base + fileName)
      }

      const buildId = hash.digest('hex').slice(0, 12)
      // Global, not first-occurrence: a single-occurrence replace silently
      // substituted the doc comment and left the real `const` untouched.
      const source = readFileSync(SW_TEMPLATE, 'utf8')
        .replace(/__BUILD_ID__/g, () => buildId)
        .replace(/__PRECACHE__/g, () => JSON.stringify(urls))

      if (source.includes('__BUILD_ID__') || source.includes('__PRECACHE__')) {
        this.error('service worker: placeholder substitution failed')
      }
      this.emitFile({ type: 'asset', fileName: 'sw.js', source })
      this.info(`service worker: build ${buildId}, ${urls.length} precached URLs`)
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  // GitHub Pages serves the app from https://<user>.github.io/tetris-pixi/
  base: '/tetris-pixi/',
  plugins: [react(), serviceWorker()],
})
