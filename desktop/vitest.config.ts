import { defineConfig } from 'vitest/config'

export default defineConfig({
  root: '.',
  test: {
    include: ['src/test/**/*.test.ts'],
    // Windows temp-dir races with default worker threads; single fork keeps runs stable.
    pool: 'forks',
    poolOptions: { forks: { singleFork: true } },
  },
})
