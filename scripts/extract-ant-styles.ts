import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

import { extractStyle } from '@ant-design/static-style-extract'
import { ConfigProvider, type ThemeConfig } from 'antd'
import { createElement } from 'react'

import { ADMITTED_ANT_COMPONENTS, AUTOP_ANT_THEME } from '../src/design/theme.js'

const publicDir = resolve(process.cwd(), 'public')
const stylesDir = resolve(process.cwd(), 'src/styles')
const css = extractStyle((node) => createElement(
  ConfigProvider,
  { theme: AUTOP_ANT_THEME as ThemeConfig, wave: { disabled: true } },
  node,
))
const cachePath = css.match(/\.data-ant-cssinjs-cache-path\{content:"([^"]+)";\}/)?.[1]
if (!cachePath) throw new Error('Ant static extraction did not emit its cache path map')
const harnessCss = `
html { color-scheme: light; }
body { margin: 0; font-family: system-ui, sans-serif; }
.ant-candidate { box-sizing: border-box; margin: 0 auto; max-width: 48rem; padding: 1.5rem; }
.ant-candidate > * + * { margin-block-start: 1rem; }
.ant-candidate .ant-btn-primary { min-height: 44px; }
.ant-candidate dialog { border: 1px solid currentColor; max-width: min(28rem, calc(100% - 2rem)); padding: 1.5rem; }
.ant-candidate dialog::backdrop { background: rgb(0 0 0 / 50%); }
.ant-candidate dialog button + button { margin-inline-start: 0.75rem; }
.ant-candidate__admission { overflow-wrap: anywhere; }
@media (max-width: 30rem) { .ant-candidate { padding: 1rem; } }
@media (prefers-reduced-motion: reduce) { .ant-candidate *, .ant-candidate *::before, .ant-candidate *::after { animation: none !important; transition: none !important; } }
@media (forced-colors: active) { .ant-candidate :focus-visible { outline: 2px solid CanvasText; outline-offset: 2px; } }
`
const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <link rel="stylesheet" href="/ant-candidate.css" />
    <title>Ant compatibility candidate</title>
  </head>
  <body>
    <div id="ant-candidate-root" data-ant-css-cache="${cachePath}"></div>
    <script type="module" src="/assets/ant-candidate.js"></script>
  </body>
</html>
`

await Promise.all([mkdir(publicDir, { recursive: true }), mkdir(stylesDir, { recursive: true })])
await Promise.all([
  writeFile(resolve(publicDir, 'ant-candidate.css'), `${css}${harnessCss}`, 'utf8'),
  writeFile(resolve(publicDir, 'ant-candidate.html'), html, 'utf8'),
  writeFile(resolve(stylesDir, 'ant-static.generated.css'), css, 'utf8'),
])
console.log(`Extracted ${ADMITTED_ANT_COMPONENTS.join(', ')} for the app and compatibility candidate`)
