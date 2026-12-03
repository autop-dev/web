// The one-time runner enrollment token (decision D27). It exists only in this
// component's state: never written to storage, the URL, the console log or
// any request other than the one that created it. Navigating away or pressing
// "Done" drops it; the API keeps only its hash, so it cannot be shown again —
// re-enrolling issues a new one.

import { useState } from 'react'

import type { RunnerEnrollment } from '../api/types'
import { API_URL } from '../config'
import { ActionButton } from './ActionButton'
import { CopyButton } from './ui'

function runnerConfigJson(runner: RunnerEnrollment, repos: string[]): string {
  const config = {
    schema_version: 1,
    name: runner.name,
    labels: [],
    max_concurrent_jobs: runner.max_concurrent_jobs,
    repos: Object.fromEntries(
      (repos.length ? repos : ['your-org/your-repo']).map((r) => [
        r,
        { workspace: `/path/to/${r.split('/')[1] ?? 'repo'}` },
      ]),
    ),
    runtimes: runner.policy.runtimes?.length ? runner.policy.runtimes : ['claude'],
  }
  return JSON.stringify(config, null, 2)
}

// The one-liner (D67). The wizard asks for the token at a hidden prompt, so the
// token itself never belongs on a command line.
const INSTALL_COMMAND = 'curl -fsSL https://autop.dev/install.sh | sh'
const MOBILE_FLAGS = '--profile mobile --execution direct-host'
const MOBILE_INSTALL_COMMAND = `${INSTALL_COMMAND} -s -- ${MOBILE_FLAGS}`
const MOBILE_SETUP_COMMAND = `autop runner setup --url ${API_URL} ${MOBILE_FLAGS}`

export function EnrollmentPanel({
  enrollment,
  repos,
  onDone,
}: {
  enrollment: RunnerEnrollment
  repos: string[]
  onDone: () => void
}) {
  const [revealed, setRevealed] = useState(false)
  const [kind, setKind] = useState<'standard' | 'mobile'>(
    enrollment.capabilities.tools?.some((tool) => tool.startsWith('mobile-')) ? 'mobile' : 'standard',
  )
  const hours = Math.round(enrollment.enrollment_expires_in / 3600)
  const enroll = `autop runner enroll --url ${API_URL}`
  const config = runnerConfigJson(enrollment, repos)
  return (
    <section className="panel panel--token runner-enrollment-task" aria-labelledby="enroll-title" data-testid="enrollment">
      <h2 id="enroll-title">Enroll {enrollment.name}</h2>
      <p>
        <strong>This token is shown once.</strong> Copy it now; it works for one enrollment within{' '}
        {hours} hours. Autop keeps only a hash of it.
      </p>
      <div className="token-row">
        <code className="token" aria-label="Enrollment token">
          {revealed ? enrollment.enrollment_token : '•'.repeat(24)}
        </code>
        <ActionButton size="small" onClick={() => setRevealed((v) => !v)}>
          {revealed ? 'Hide' : 'Show'}
        </ActionButton>
        <CopyButton text={enrollment.enrollment_token} label="Copy token" />
      </div>

      <fieldset className="enrollment-kind">
        <legend>Machine</legend>
        <div className="enrollment-kind__choices">
          <label className="enrollment-kind__choice">
            <input type="radio" name="machine-kind" checked={kind === 'standard'} onChange={() => setKind('standard')} />
            Standard
          </label>
          <label className="enrollment-kind__choice">
            <input type="radio" name="machine-kind" checked={kind === 'mobile'} onChange={() => setKind('mobile')} />
            Mobile (macOS)
          </label>
        </div>
      </fieldset>

      {kind === 'standard' ? (
        <>
      <h3>On the machine that will run jobs</h3>
      <p>
        Paste this, then paste the token when it asks. It installs the runner, asks a few
        questions, and leaves it online.
      </p>
      <pre className="code">{INSTALL_COMMAND}</pre>
      <CopyButton text={INSTALL_COMMAND} label="Copy command" />
      <details>
        <summary>Manual install</summary>
        <ol className="steps">
          <li>
            Install the Autop runner (package <code>autop-runner</code>, command <code>autop</code>) and
            log in to your coding-agent CLI as you normally do. Autop never reads those credentials.
          </li>
          <li>
            Describe the runner in <code>~/.autop/runner.json</code> (no secrets in it):
            <pre className="code">{config}</pre>
            <CopyButton text={config} label="Copy config" />
          </li>
          <li>
            Enroll, and paste the token at the hidden prompt (it stays out of your shell history):
            <pre className="code">{enroll}</pre>
            <CopyButton text={enroll} label="Copy command" />
          </li>
          <li>
            Start it: <code>autop runner run</code>. It connects out to Autop only; nothing connects in.
          </li>
        </ol>
      </details>
        </>
      ) : (
        <>
          <h3>On the Mac that will run jobs</h3>
          <h4>Before you start (only you can do these)</h4>
          <ol className="enrollment-steps">
            <li>Install Xcode from the App Store and open it once.</li>
            <li>
              Accept its licence: <code>sudo xcodebuild -license accept</code>, then{' '}
              <code>xcodebuild -runFirstLaunch</code>.
            </li>
            <li>Install an iOS simulator runtime (Xcode → Settings → Components).</li>
            <li>Install Homebrew.</li>
            <li>Keep this user logged in (automatic login), so simulators can start.</li>
          </ol>
          <p>
            Paste this, then paste the token when it asks. It shows what it will install (Flutter, a JDK,
            the Android SDK, CocoaPods) and asks once before installing.
          </p>
          <div className="enrollment-command">
            <pre className="code">{MOBILE_INSTALL_COMMAND}</pre>
            <CopyButton text={MOBILE_INSTALL_COMMAND} label="Copy command" />
          </div>
          <details>
            <summary>Already have autop on this Mac?</summary>
            <div className="enrollment-command">
              <pre className="code">{MOBILE_SETUP_COMMAND}</pre>
              <CopyButton text={MOBILE_SETUP_COMMAND} label="Copy command" />
            </div>
          </details>
          <h4>Afterwards</h4>
          <ol className="enrollment-steps">
            <li><code>autop runner doctor</code> shows what is ready.</li>
            <li>Add the repository under <code>runner_requires</code> in the project's advanced configuration last.</li>
          </ol>
          <p className="muted">
            Jobs run directly on this Mac, without the container sandbox. Builds are unsigned; signing and store uploads
            stay in your repository's CI.
          </p>
        </>
      )}
      <div className="form__actions">
        <ActionButton variant="primary" size="large" onClick={onDone}>
          Done — I have copied the token
        </ActionButton>
      </div>
    </section>
  )
}
