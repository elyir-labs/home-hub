// SPDX-FileCopyrightText: 2026 Temitope Adeyeri
// SPDX-License-Identifier: AGPL-3.0-or-later
/* The pretend house (src/try.ts): the panel built to run with the mock house inside the page, for hub.elyir.com/try.
   site/build.sh copies it in. The panel's own index.html, entered through src/try.ts instead of src/main.ts. */
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath, URL } from 'node:url'
import { readFileSync } from 'node:fs'

const TITLE = 'Try Elyir Home Hub'
const manifest = JSON.parse(readFileSync(new URL('./public/manifest.json', import.meta.url), 'utf8'))

export default defineConfig({
  base: '/try/',
  plugins: [
    vue(),
    {
      name: 'enter-through-try',
      transformIndexHtml: {
        order: 'pre',
        handler: html => html.replace('/src/main.ts', '/src/try.ts').replace('<title>Home</title>', `<title>${TITLE}</title>`)
          .replace('href="/manifest.json"', 'href="/try/try.webmanifest"'),
      },
    },
    {
      // The hub's own manifest opens the hub's own front page. Here that is the website's, so a pretend home saved to a
      // Home Screen gets a name and a start of its own, at /try/.
      name: 'try-manifest',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'try.webmanifest', source: JSON.stringify({ ...manifest, name: TITLE, short_name: 'Try it',
          start_url: '/try/', scope: '/try/', icons: manifest.icons.map((i: { src: string }) => ({ ...i, src: i.src.replace(/^\//, '') })) }) })
      },
    },
  ],
  build: {
    outDir: fileURLToPath(new URL('./dist-try', import.meta.url)),
    emptyOutDir: true,
    modulePreload: { polyfill: false },
  },
})
