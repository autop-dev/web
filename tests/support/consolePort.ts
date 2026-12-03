// The port `vite preview` serves the console on for the Playwright suite.
//
// CI runs one job per machine and keeps 4173. Locally, and in Autop runner
// jobs, several worktrees run this suite at once on one host: a fixed port
// made the second job's `--strictPort` preview fail (web#71 stalled waiting
// for the port) or, with `reuseExistingServer`, test another worktree's
// build. A port derived from the checkout path is stable for one worktree
// (Playwright evaluates the config in every worker) and differs across them.
// `E2E_PORT` overrides both.

import { createHash } from 'node:crypto'

function worktreePort(dir: string): number {
  const digest = createHash('sha256').update(dir).digest()
  return 41000 + (digest.readUInt32BE(0) % 8000)
}

export const CONSOLE_PORT =
  Number(process.env.E2E_PORT) || (process.env.CI ? 4173 : worktreePort(process.cwd()))

export const CONSOLE_ORIGIN = `http://127.0.0.1:${CONSOLE_PORT}`
