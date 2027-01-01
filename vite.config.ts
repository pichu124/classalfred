import preact from '@preact/preset-vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  plugins: [preact()],
  resolve: { alias: { 'npm:@supabase/supabase-js@2': '/tests/functions/fake-supabase.ts' } }, // chỉ kiểm thử hàm máy chủ mới dùng
  test: { include: ['tests/{db,lib,functions}/**/*.test.ts'] },
});
