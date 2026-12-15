import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { viteSingleFile } from 'vite-plugin-singlefile'

export default defineConfig({
  base: './',
  build: { outDir: '../views/reverse', emptyOutDir: false },
  plugins: [react(), viteSingleFile()],
  test: { environment: 'jsdom', setupFiles: ['./tests/setup.ts'] },
})
