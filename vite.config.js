import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    port: 5174,
    host: true,
    watch: {
      ignored: ['**/raw_assets/**', '**/blender_scripts/**', '**/public/assets/**'],
    },
  },
  build: {
    target: 'es2020',
  },
});
