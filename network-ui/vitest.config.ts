import { defineConfig } from 'vitest/config'

// Unit tests for the explorer's pure logic (src/lib). Kept apart from
// vite.config.ts so the dev server's media plugin is never loaded by a test run.
//
// The default environment is plain Node. A test that needs a DOM (for example
// HTML sanitizing) opts in at the top of its own file with
// `// @vitest-environment jsdom`, so the rest of the suite stays fast.
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    // Lets `npm test` succeed before the first test file exists.
    passWithNoTests: true,
  },
})
