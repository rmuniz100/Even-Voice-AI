import { defineConfig } from 'vite'

export default defineConfig({
  build: {
    target:  'es2020',
    outDir:  'dist',
    // inline everything into one file – simpler for .ehpk
    rollupOptions: {
      output: { manualChunks: undefined },
    },
  },
  server: {
    port: 5173,
    host: true,  // expose on LAN for QR sideloading
  },
})
