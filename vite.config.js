import { defineConfig } from 'vite'
import { configDefaults } from 'vitest/config'
import react from '@vitejs/plugin-react'
import precachePlugin from './scripts/precachePlugin.js'

export default defineConfig({
  // Root ('/') for local dev, tests, and a future root host; the GitHub Pages
  // workflow builds with VITE_BASE=/sable/ so assets resolve under the project
  // sub-path. Threads through the router basename and the SW precache manifest.
  base: process.env.VITE_BASE || '/',
  plugins: [react(), precachePlugin()],
  server: {
    // Dev-only: allow Cloudflare quick tunnels (`cloudflared tunnel --url ...`)
    // and Tailscale's MagicDNS hostnames (`<device>.<tailnet>.ts.net`) so the
    // dev server can be reached from a phone without going through a tunnel.
    // Vite's Host-header check only blocks hostnames, never bare IPs, so this
    // is only needed when accessing by the tailnet's MagicDNS name rather than
    // the raw 100.x.x.x address. No production impact.
    allowedHosts: ['.trycloudflare.com', '.ts.net'],
  },
  test: {
    exclude: [...configDefaults.exclude, 'server/**'],
    globals: true,
    // Specs assume the offline local backend; don't let a developer's
    // .env.local (e.g. VITE_BACKEND=supabase) leak into the suite.
    env: {
      VITE_BACKEND: 'local',
      VITE_AUTH_BACKEND: 'local',
      VITE_AI_RELAY_URL: '',
      VITE_PRIVATE_OWNER_ID: '',
      VITE_OWNER_EMAIL: '',
      VITE_SUPABASE_URL: '',
      VITE_SUPABASE_ANON_KEY: '',
    },
    // `npm run test:coverage` (CI). lcov feeds SonarQube Cloud; the text
    // summary lands in the CI log. Not a gate — no thresholds on purpose.
    coverage: {
      provider: 'v8',
      reporter: ['text-summary', 'lcov'],
      include: ['src/**/*.{js,jsx}'],
      // The line-up seed is data held as text, not code worth measuring.
      exclude: ['src/test/**', 'src/data/lineups/**'],
    },
    // Pure-Node unit tests skip jsdom startup; files that need DOM globals opt
    // back in with `// @vitest-environment jsdom`.
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['src/**/*.{test,spec}.js'],
          environment: 'node',
          setupFiles: ['./src/test/setupNode.js'],
        },
      },
      {
        extends: true,
        test: {
          name: 'ui',
          include: ['src/**/*.{test,spec}.jsx'],
          environment: 'jsdom',
          setupFiles: ['./src/test/setup.js'],
        },
      },
    ],
  },
})
