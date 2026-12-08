import { defineConfig, mergeConfig } from 'vitest/config'
import sharedConfig from '../../vitest.shared'

export default mergeConfig(
  sharedConfig,
  defineConfig({
    test: {
      name: '@mako/shared-backend',
      include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'],
      exclude: ['**/*.integration.test.ts'],
    },
  }),
)
