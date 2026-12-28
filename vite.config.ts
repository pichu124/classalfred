import preact from '@preact/preset-vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  plugins: [preact()],
  test: { include: ['tests/{db,lib,functions}/**/*.test.ts'] },
});
