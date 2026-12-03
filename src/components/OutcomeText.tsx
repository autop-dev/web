import { createContext, memo, type ReactNode, useContext } from 'react'
import Markdown, { type Components } from 'react-markdown'
import remarkBreaks from 'remark-breaks'

import { ExternalLink } from './ExternalLink'

/** The destination as a URL string when it is `https:`, otherwise null. The
 * library's own URL transform runs first; this keeps the rule in the console. */
function httpsUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' ? url.toString() : null
  } catch {
    return null
  }
}

// The panel keeps its one heading, "Outcome": Markdown headings become
// emphasised paragraphs.
function Heading({ children }: { children?: ReactNode }) {
  return (
    <p className="markdown__heading">
      <strong>{children}</strong>
    </p>
  )
}

// True inside a Markdown link: a linked image becomes its text, so the link
// stays one anchor with one marker and one suffix.
const InLink = createContext(false)

// Each component takes only the props it needs, so the library's `node` prop
// never reaches the DOM.
const components: Components = {
  a: ({ href, children }) => {
    const safe = httpsUrl(href)
    return safe ? (
      <InLink.Provider value>
        <ExternalLink href={safe}>{children}</ExternalLink>
      </InLink.Provider>
    ) : (
      <>{children}</>
    )
  },
  // Images never load: an https: source becomes a link (or, inside a link, its
  // text), anything else its alt text.
  img: function Image({ src, alt }) {
    const inLink = useContext(InLink)
    const safe = httpsUrl(src)
    if (!safe) return <>{alt ?? ''}</>
    return inLink ? <>{alt || safe}</> : <ExternalLink href={safe}>{alt || safe}</ExternalLink>
  },
  h1: Heading,
  h2: Heading,
  h3: Heading,
  h4: Heading,
  h5: Heading,
  h6: Heading,
}

/** One explanation as safe Markdown: React elements from the parse tree, raw
 * HTML kept as literal text, single line breaks kept. */
export const OutcomeText = memo(function OutcomeText({ text }: { text: string }) {
  return (
    <div className="headline__text markdown" data-testid="outcome-text">
      <Markdown remarkPlugins={[remarkBreaks]} components={components}>
        {text}
      </Markdown>
    </div>
  )
})
