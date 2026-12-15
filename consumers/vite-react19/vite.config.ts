import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  // The first chunk (React, Tiptap, ProseMirror and the editor) and Prettier's TypeScript plugin
  // are past Vite's warning on their own.
  build: { chunkSizeWarningLimit: 2000 },
});
