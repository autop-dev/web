import { PageHeader } from '../components/ui'
import { Link } from '../components/Link'

export default function NotFoundPage() {
  return (
    <section className="empty not-found">
      <PageHeader
        title="Page not found"
        subtitle="There is nothing at this address. It may have moved or the link may be incomplete."
      />
      <p className="not-found__action">
        <Link className="btn btn--primary" to="/">Go to the overview</Link>
      </p>
    </section>
  )
}
