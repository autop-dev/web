import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const readText = (path) => readFile(join(ROOT, path), 'utf8')
const digest = (value) => createHash('sha256').update(value).digest('hex')

function git(args) {
  return execFileSync('git', args, { cwd: ROOT }).toString('utf8').trim()
}

function resolveBaseRevision() {
  return git([
    'rev-parse',
    '--verify',
    `${process.env.AUTOP_RELEASE_BASE_COMMIT}^{commit}`,
  ])
}

const releaseTest = process.env.AUTOP_RELEASE_BASE_COMMIT ? test : test.skip

test('pull-request CI keeps release comparisons opt-in', async () => {
  const workflow = await readText('.github/workflows/ci.yml')

  assert.match(workflow, /- run: npm run test:files/)
  assert.doesNotMatch(
    workflow,
    /AUTOP_(?:RELEASE_)?BASE_COMMIT/,
    'the permanent PR gate must not enable story-only source and bundle comparisons',
  )
})

async function directoryManifest(directory, prefix = '') {
  const entries = await readdir(directory, { withFileTypes: true })
  const manifest = []

  for (const entry of entries.sort((left, right) =>
    left.name.localeCompare(right.name),
  )) {
    const path = join(directory, entry.name)
    const relativePath = join(prefix, entry.name)
    if (entry.isDirectory()) {
      manifest.push(...(await directoryManifest(path, relativePath)))
    } else {
      manifest.push(`${relativePath}:${digest(await readFile(path))}`)
    }
  }

  return manifest
}

const PRIVATE_REFERENCE_DIGESTS = new Set([
  '415dfa6871c990d64701066d24b7260a6f2849e93def7fecb5d5f0d9e8c8bdcf',
  'bc486186a1a78cdf2a7675680aaaf60b410a840c6732393fcbccd2dd5ac24907',
  'a6368fc03511d3742b2af11f15248efaaccad8a7dea5e257f7be0756c4214a0b',
  '304e70674c6427fe873f55a86bf243faa96cd28a546ae65a176d3d36dc4c2e52',
  '32ed1e64fbc58ca5c03052f14cfa7085b2696b55f0a09cdca78289aa3cca6c8f',
  '54c5aee7536a923ba6a4530b274bfe41ed453fa6368db80fa95c38a07389d905',
])

const APACHE_2_SHA256 =
  'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30'

const EXPECTED_NOTICE = `Autop console
Copyright 2026 The Autop Authors

This product bundles the Geist and JetBrains Mono fonts, licensed under the SIL Open Font License 1.1. The licence texts are in public/fonts/geist-OFL.txt and public/fonts/jetbrains-mono-OFL.txt.
`

const EXPECTED_SECURITY = `# Security policy

Please report a suspected vulnerability privately:
https://github.com/autop-dev/web/security/advisories/new

Do not open a public issue, discussion or pull request for it.

Include what you can: the component and version or commit, what you did, what
happened, and what you expected. Do not include real tokens, keys or
enrolment values; describe where they appeared instead.

Autop is maintained by one person alongside their own projects. You will get
an acknowledgement, and a fix or an explanation as soon as it is practical.

Reports about the product as a whole are welcome in any Autop repository.
`

const EXPECTED_CONTRIBUTING = `# Contributing

Feedback is the most useful contribution, and you do not need to write code.

- A step in the setup confused you, a workflow is missing, or you want Autop to
  do something new: [tell us here](https://github.com/autop-dev/autop/issues/new/choose).
  Say what you were trying to get done and how you handle it today.
- A security problem: see [SECURITY.md](SECURITY.md).

Autop is maintained by one person alongside their own projects, so replies can
take a while.

## Code changes

Open an issue first for anything larger than a small fix, so the approach can be
agreed before you spend time on it. Working rules and the checks a change must
pass are in [AGENTS.md](AGENTS.md). Contributions are accepted under the
Apache-2.0 licence of this repository.
`

function trackedFiles() {
  return execFileSync('git', ['ls-files', '-z'], { cwd: ROOT })
    .toString('utf8')
    .split('\0')
    .filter(Boolean)
}

function isLockFile(path) {
  const name = basename(path)
  return (
    name === 'package-lock.json' ||
    name === 'npm-shrinkwrap.json' ||
    name === 'pnpm-lock.yaml' ||
    name === 'yarn.lock' ||
    name.endsWith('.lock') ||
    name.endsWith('.lockb')
  )
}

async function referenceGuard(
  files,
  forbiddenDigests = PRIVATE_REFERENCE_DIGESTS,
) {
  const findings = new Set()

  for (const file of files) {
    if (file.path === 'tests/files.test.mjs' || isLockFile(file.path)) continue

    const bytes = await readFile(file.absolutePath)
    if (bytes.subarray(0, 8192).includes(0)) continue

    const lines = bytes.toString('utf8').toLowerCase().split('\n')
    for (const [index, line] of lines.entries()) {
      const words = [
        ...(line.match(/[a-z0-9]+/g) ?? []),
        ...(line.match(/[a-z0-9-]+/g) ?? []),
      ]
      if (words.some((word) => forbiddenDigests.has(digest(word)))) {
        findings.add(`${file.path}:${index + 1}`)
      }
    }
  }

  return [...findings].map((location) => `Private reference at ${location}`)
}

function repositoryFiles() {
  return trackedFiles().map((path) => ({
    path,
    absolutePath: join(ROOT, path),
  }))
}

test('licence, notice and package metadata', async () => {
  const license = await readFile(join(ROOT, 'LICENSE'))
  const notice = await readText('NOTICE')
  const packageMetadata = JSON.parse(await readText('package.json'))

  assert.equal(digest(license), APACHE_2_SHA256)
  assert.equal(notice, EXPECTED_NOTICE)
  assert.equal(packageMetadata.license, 'Apache-2.0')
  assert.equal(packageMetadata.scripts['test:files'], 'node --test tests/files.test.mjs')
})

test('readme opens with description and links, without local paths', async () => {
  const readme = await readText('README.md')
  const opening = `# Autop console

The Autop console: connect a GitHub organisation, register projects and runners, and watch jobs. React and TypeScript.`

  assert.ok(readme.startsWith(opening))
  assert.match(readme, /https:\/\/github\.com\/autop-dev\/autop/)
  assert.match(readme, /https:\/\/github\.com\/autop-dev\/autop\/issues\/new\/choose/)
  assert.match(readme, /\[SECURITY\.md\]\(SECURITY\.md\)/)
  assert.match(readme, /\[Apache-2\.0\]\(LICENSE\)/)
  assert.match(readme, /npm ci/)
  assert.match(readme, /npm run dev/)
  assert.match(readme, /npm test/)
  assert.doesNotMatch(readme, /~\/Projects|\/Users\//)
  assert.doesNotMatch(readme, /autopilot-[0-9a-f]{5}/i)
  assert.doesNotMatch(readme, /autopilot-app/i)
  assert.doesNotMatch(readme, /^Status:/im)
})

test('policy files follow templates', async () => {
  assert.equal(await readText('SECURITY.md'), EXPECTED_SECURITY)
  assert.equal(await readText('CONTRIBUTING.md'), EXPECTED_CONTRIBUTING)
})

test('each font has its licence text', async () => {
  const fontDirectory = join(ROOT, 'public', 'fonts')
  const fontFiles = (await readdir(fontDirectory)).filter((name) =>
    name.endsWith('.woff2'),
  )

  assert.ok(fontFiles.length > 0)
  for (const fontFile of fontFiles) {
    const family = fontFile.replace(/-latin\.woff2$/, '')
    const licencePath = join(fontDirectory, `${family}-OFL.txt`)
    const licence = await readFile(licencePath, 'utf8')
    assert.match(
      licence,
      /SIL OPEN FONT LICENSE Version 1\.1/,
      `${relative(ROOT, licencePath)} must contain the OFL 1.1 text for ${fontFile}`,
    )
  }
})

releaseTest('release verification: src stays unchanged from the story base', () => {
  const baseRevision = resolveBaseRevision()
  const changed = git([
    'diff',
    '--name-only',
    '--diff-filter=ACDMRTUXB',
    baseRevision,
    '--',
    'src',
  ])
    .split('\n')
    .filter(Boolean)
  const untracked = git(['ls-files', '--others', '--exclude-standard', '--', 'src'])
    .split('\n')
    .filter(Boolean)

  assert.deepEqual(
    [...changed, ...untracked],
    [],
    'S6.5 permits src changes only for required private-reference replacements; this story has none',
  )
})

releaseTest('release verification: production build output matches the story base', async () => {
  const baseRevision = resolveBaseRevision()
  const directory = await mkdtemp(join(tmpdir(), 'web-production-build-'))
  const archive = join(directory, 'base.tar')
  const baseCheckout = join(directory, 'base')

  try {
    await mkdir(baseCheckout, { recursive: true })
    execFileSync(
      'git',
      ['archive', '--format=tar', `--output=${archive}`, baseRevision],
      { cwd: ROOT },
    )
    execFileSync('tar', ['-xf', archive, '-C', baseCheckout])
    await symlink(join(ROOT, 'node_modules'), join(baseCheckout, 'node_modules'), 'dir')

    execFileSync('npm', ['run', 'build:prod'], { cwd: baseCheckout })
    execFileSync('npm', ['run', 'build:prod'], { cwd: ROOT })

    assert.deepEqual(
      await directoryManifest(join(ROOT, 'dist')),
      await directoryManifest(join(baseCheckout, 'dist')),
    )
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('reference guard passes', async () => {
  assert.deepEqual(await referenceGuard(repositoryFiles()), [])
})

test('reference guard reports file and line without the word', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'web-reference-guard-'))
  const fixture = join(directory, 'fixture.txt')
  const privateWord = ['zzq', 'private'].join('')

  try {
    await writeFile(fixture, `safe line\n${privateWord}\n`, 'utf8')
    const findings = await referenceGuard(
      [{ path: 'nested/fixture.txt', absolutePath: fixture }],
      new Set([digest(privateWord)]),
    )

    assert.deepEqual(findings, ['Private reference at nested/fixture.txt:2'])
    assert.doesNotMatch(findings.join('\n'), new RegExp(privateWord, 'i'))
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
