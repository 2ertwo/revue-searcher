import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { packCatalog, readCatalog } from './scripts/catalog.mjs'

export default defineConfig({
  base: './',
  plugins: [vue(), {
    // Keep the search index in the script so file:// works offline.
    name: 'portable-library',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler: html => html.replace('type="module" crossorigin', 'defer').replace('rel="stylesheet" crossorigin', 'rel="stylesheet"')
    }
  }],
  define: { __CUES__: JSON.stringify(packCatalog(readCatalog())) },
  build: { modulePreload: false, rollupOptions: {output:{format:'iife',inlineDynamicImports:true}} }
})
