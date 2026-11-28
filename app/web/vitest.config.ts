import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config';

export default mergeConfig(
  viteConfig,
  defineConfig({ test: { hookTimeout: 30_000, setupFiles: ['./tests/platform.ts'] } }),
);
