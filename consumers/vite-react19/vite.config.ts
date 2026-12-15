import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  // The editor's lazy pieces (Beautify's formatter, the emoji data) are large on their own.
  build: { chunkSizeWarningLimit: 2000 },
});
