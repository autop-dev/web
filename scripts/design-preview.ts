// Local design review of the real React screens using the existing test API.
// This entry point is never imported by the application or production build.
import type { Page, Request, Route } from '@playwright/test'
import { createServer } from 'vite'

const port = Number(process.env.DESIGN_PORT || 4175)
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('DESIGN_PORT must be 1024–65535')
const origin = `http://127.0.0.1:${port}`
process.env.VITE_API_URL = origin
process.env.E2E_API = origin
process.env.E2E_CONSOLE = origin
const { MockApi, addAttentionMix } = await import('../tests/support/mockApi.ts')
const mock = new MockApi()
addAttentionMix(mock)
mock.projects[0].name = 'Customer portal'
mock.projects[1].name = 'Commerce platform'
mock.projects.push({ ...mock.projects[0], id: 'p-tools', name: 'Internal tools', slug: 'internal-tools' })

// Adapt the test stub's two-method request interface at the server boundary.
// No fetch monkey-patching, production session bypass or external API proxy.
type Handler = (route: Route, request: Request) => Promise<void>
let handle: Handler | undefined
await mock.install({
  route: async (_pattern: string, callback: Handler) => { handle = callback },
} as unknown as Page)
if (!handle) throw new Error('Design fixture handler was not installed')
const handleFixture = handle

const server = await createServer({
  mode: 'design',
  server: { host: '127.0.0.1', port, strictPort: true },
  plugins: [{
    name: 'local-design-fixtures',
    transformIndexHtml() {
      return [{
        tag: 'div',
        attrs: { class: 'design-preview-notice', role: 'status' },
        children: 'Design preview · Fictional workspace · Actions affect this example only',
        injectTo: 'body-prepend',
      }]
    },
    configureServer(vite) {
      vite.middlewares.use((req, res, next) => {
        const url = new URL(req.url || '/', origin)
        // Sign back into the example after trying Sign out; never start OAuth.
        if (url.pathname === '/auth/github/start') {
          mock.signedIn = true
          res.writeHead(302, { location: '/' }).end()
          return
        }
        if (!url.pathname.startsWith('/api/') && url.pathname !== '/healthz') return next()
        void (async () => {
          const chunks: Buffer[] = []
          for await (const chunk of req) chunks.push(Buffer.from(chunk))
          const body = Buffer.concat(chunks).toString('utf8')
          const headers = Object.fromEntries(Object.entries(req.headers).map(([key, value]) => [key, Array.isArray(value) ? value.join(', ') : value ?? '']))
          const request = {
            url: () => url.href,
            method: () => req.method || 'GET',
            allHeaders: async () => headers,
            postData: () => body || null,
          } as unknown as Request
          const route = {
            fulfill: async (response: Parameters<Route['fulfill']>[0]) => {
              res.writeHead(response?.status ?? 200, response?.headers ?? {})
              res.end(response?.body ?? '')
            },
          } as unknown as Route
          await handleFixture(route, request)
        })().catch(next)
      })
    },
  }],
})

try {
  await server.listen()
  console.log(`\nAUTOP design preview: ${origin}\nFictional data only. Ctrl+C to stop.\n`)
} catch (error) {
  await server.close()
  throw error
}
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => { void server.close().then(() => process.exit(0)) })
}
