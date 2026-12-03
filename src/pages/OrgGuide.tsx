import { ExternalLink } from '../components/ExternalLink'
import { Link } from '../components/Link'
import { CopyButton, PageHeader } from '../components/ui'
import { APP_KEYS, APP_LABELS, APP_SLUGS, GITHUB_WEB } from '../config'
import '../styles/guide.css'

// Public guide (no session needed): a waitlisted or brand-new visitor whose
// repositories sit on a personal account is exactly who needs it. The rule
// itself is decision D-B; the steps are GitHub's own repository transfer.

const TRANSFER_CMD = 'gh api repos/YOUR-LOGIN/REPO/transfer -f new_owner=YOUR-ORG'
const REMOTE_CMD = 'git remote set-url origin https://github.com/YOUR-ORG/REPO.git'

export function OrgGuideLink({ children = 'Why organisations, and how to move your repositories' }: {
  children?: string
}) {
  return <Link to="/guide/organisations">{children}</Link>
}

/** What GitHub's repository choice on the install page means for Autop. */
export function SelectionGuidance() {
  return (
    <aside className="callout" aria-label="Repository selection">
      <h3>All repositories or only selected?</h3>
      <p>
        <strong>All repositories</strong> covers every repository on the organisation, including
        ones created later such as the control repository. This is the simple path.
      </p>
      <p>
        <strong>Only select repositories</strong> covers only the ones you choose, so a control
        repository created later must be added to each App from the links on the Organisations
        page. This is the strict path. Both are supported.
      </p>
    </aside>
  )
}

export default function OrgGuidePage() {
  return (
    <article className="guide">
      <PageHeader
        title="Why Autop needs a GitHub organisation"
        subtitle="Personal accounts are not supported. Moving your repositories into a free organisation takes a few minutes and keeps their history, issues and pull requests."
        actions={(
          <Link className="btn" to="/guide/collaborate">
            Collaboration guide
          </Link>
        )}
      />

      <section className="guide-section guide-section--lead" aria-labelledby="why">
        <h2 id="why">Why not a personal account</h2>
        <ol className="guide-reasons">
          <li>
            <strong>The board must be reachable without your password or token.</strong> Autop
            schedules work from a GitHub Projects board. GitHub lets an App read and update a
            Projects board only when an <em>organisation</em> owns it; a board on a personal
            account is closed to every GitHub App. The only way in would be a personal access
            token.
          </li>
          <li>
            <strong>Autop never asks for a personal access token.</strong> A token acts as you,
            on every repository you can reach, until you remember to revoke it. The three Autop
            Apps instead get short-lived tokens, minted per job, limited to the repositories you
            selected for each App, and you can remove them all at once by uninstalling.
          </li>
          <li>
            <strong>Clear authority.</strong> Autop links an organisation only after GitHub
            confirms you are an <em>owner</em> of it, re-checks that regularly, and pauses your
            projects if ownership is lost. Organisations also let you add a teammate, or remove
            one, with a role instead of sharing your account.
          </li>
          <li>
            <strong>One boundary per project.</strong> A project&rsquo;s board, its repositories
            and its control repository all live in the same organisation, covered by the same
            three App installations. Nothing outside it can be pulled into the project by
            mistake, and your personal repositories stay untouched.
          </li>
          <li>
            <strong>It costs nothing.</strong> GitHub Free for organisations includes unlimited
            public and private repositories.
          </li>
        </ol>
      </section>

      <section aria-labelledby="move">
        <h2 id="move">Move your repositories into an organisation</h2>
        <ol className="steps">
          <li>
            <strong>Create a free organisation</strong> at{' '}
            <ExternalLink href={`${GITHUB_WEB}/account/organizations/new`}>
              github.com/account/organizations/new
            </ExternalLink>{' '}
            and pick the <em>Free</em> plan. You become its owner. Skip this if you already own
            one. To keep your current name for it, see{' '}
            <a href="#same-name">Keep your current GitHub name</a> first.
          </li>
          <li>
            <strong>Transfer each repository.</strong> In the repository open{' '}
            <em>Settings → General → Danger Zone → Transfer ownership</em>, choose the
            organisation and confirm. Or, with the GitHub CLI:
            <div className="guide-command">
              <pre className="code" tabIndex={0} aria-label="Repository transfer command">
                <code>{TRANSFER_CMD}</code>
              </pre>
              <CopyButton text={TRANSFER_CMD} label="Copy command" />
            </div>
          </li>
          <li>
            <strong>Point your clones at the new address.</strong> GitHub redirects the old URL,
            but update each clone so nothing depends on the redirect:
            <div className="guide-command">
              <pre className="code" tabIndex={0} aria-label="Git remote command">
                <code>{REMOTE_CMD}</code>
              </pre>
              <CopyButton text={REMOTE_CMD} label="Copy command" />
            </div>
          </li>
          <li>
            <strong>Create the organisation board.</strong> In the organisation open{' '}
            <em>Projects → New project</em> and add the transferred issues to it. A board on your
            personal account cannot be moved; it can stay, but Autop only uses the
            organisation&rsquo;s board.
          </li>
          <li>
            <strong>Install the three Autop Apps</strong> on the organisation, Autop ATC first,
            then Coder, then Reviewer, and select the repositories Autop may work on.
            <SelectionGuidance />
            <ul className="inline-links">
              {APP_KEYS.map((app) => (
                <li key={app}>
                  <ExternalLink href={`${GITHUB_WEB}/apps/${APP_SLUGS[app]}/installations/new`}>
                    {APP_LABELS[app]}
                  </ExternalLink>
                </li>
              ))}
            </ul>
          </li>
          <li>
            <strong>Link it in Autop.</strong> Make sure github.com is signed in as the account
            you use for Autop, then open <Link to="/orgs">Organisations</Link>. Refresh the
            list from GitHub and choose the organisation to link.
          </li>
        </ol>
      </section>

      <section aria-labelledby="same-name">
        <h2 id="same-name">Keep your current GitHub name</h2>
        <p>
          Want the repositories to keep exactly the same addresses, such as{' '}
          <code>github.com/your-name/repo</code>? Give the organisation your current name. This is
          GitHub&rsquo;s documented route; do the three steps in one sitting:
        </p>
        <ol className="steps">
          <li>
            <strong>Rename your personal account</strong> in{' '}
            <em>Settings → Account → Change username</em>, for example to{' '}
            <code>your-name-personal</code>.
          </li>
          <li>
            <strong>Create the organisation with your original name</strong>, now free.
          </li>
          <li>
            <strong>Transfer your repositories</strong> to it as above. Their addresses are the
            same as before, so existing clones keep working without changes.
          </li>
        </ol>
        <ul className="guide-list">
          <li>
            Between steps 1 and 2 your old name is free for anyone to claim, so create the
            organisation straight away.
          </li>
          <li>
            Your profile and gists live under the new username. Links and @mentions that use the
            old name now point at the organisation.
          </li>
          <li>
            Commits made with an email address on your account stay attributed to you.
          </li>
          <li>
            Your Autop account follows your GitHub account, not its name: sign in again after the
            rename and nothing is lost.
          </li>
        </ul>
        <p className="muted">
          GitHub&rsquo;s reference:{' '}
          <ExternalLink
            href="https://docs.github.com/en/account-and-profile/setting-up-and-managing-your-personal-account-on-github/managing-your-personal-account/converting-a-user-into-an-organization"
          >
            Converting a personal account into an organization
          </ExternalLink>{' '}
          (the &ldquo;keep your personal account&rdquo; steps) and{' '}
          <ExternalLink
            href="https://docs.github.com/en/account-and-profile/setting-up-and-managing-your-personal-account-on-github/managing-personal-account-settings/changing-your-github-username"
          >
            Changing your GitHub username
          </ExternalLink>
          .
        </p>
      </section>

      <section aria-labelledby="keeps">
        <h2 id="keeps">What a transfer keeps, and what to check</h2>
        <ul className="guide-list">
          <li>
            <strong>Moves with the repository:</strong> code, branches, tags and history;
            issues and pull requests with their comments; releases; the wiki; stars and
            watchers. Repository webhooks, secrets and deploy keys stay attached.
          </li>
          <li>
            <strong>Redirected:</strong> web links and <code>git</code> fetches and pushes to the
            old address keep working, until someone creates a new repository with the old name
            on your account.
          </li>
          <li>
            <strong>Check afterwards:</strong> who has access (in an organisation, prefer
            teams to individual collaborators), branch protection or rulesets, CI that names
            the old owner, and packages. A default <code>github.io</code> Pages address moves
            to the organisation&rsquo;s and is <em>not</em> redirected; a custom domain is
            unaffected.
          </li>
        </ul>
        <p className="muted">
          GitHub&rsquo;s reference:{' '}
          <ExternalLink
            href="https://docs.github.com/en/repositories/creating-and-managing-repositories/transferring-a-repository"
          >
            Transferring a repository
          </ExternalLink>
          .
        </p>
      </section>
    </article>
  )
}
