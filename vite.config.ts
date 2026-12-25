import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  server: {
    // The browser calls /api/...; Vite forwards it to the Hawkeye API (npm run api).
    proxy: { '/api': 'http://localhost:4000' },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
