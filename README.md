# Autop console

The Autop console: connect a GitHub organisation, register projects and runners, and watch jobs. React and TypeScript.

Part of [Autop](https://github.com/autop-dev/autop), the Development Autopilot.
**New here? Start at the [main repository](https://github.com/autop-dev/autop)** for
what Autop does, the architecture and how to get a first run.

- Ideas, missing workflows and setup problems: [tell us here](https://github.com/autop-dev/autop/issues/new/choose). A short description is enough.
- Security reports: see [SECURITY.md](SECURITY.md). Please do not open a public issue.
- Licence: [Apache-2.0](LICENSE).

## Development

```sh
npm ci
cp .env.example .env            # VITE_API_URL, defaults to a local plane on :8000
npm run dev                     # http://127.0.0.1:5173
npm test                        # Playwright against the production build
```

Before a deploy, `npm run test:hosting` builds for production and runs the
header/rewrite/CSP smoke against the Firebase Hosting emulator (needs the
`firebase` CLI; serves locally, deploys nothing).

### Interactive design review

Run `npm ci`, then `npm run dev:design`. Open `http://127.0.0.1:4175`.
This serves the actual React screens against the in-memory test API with a
visible fictional-workspace notice. Navigation, filters and example actions
work without signing in to a real workspace; restarting resets the fixtures.
The review server binds only to loopback and never proxies the production API.
Normal development and production builds do not load this fixture adapter.
Use `DESIGN_PORT=4176 npm run dev:design` if the default port is occupied.
