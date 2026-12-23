import { Link } from '@tanstack/react-router'
import type { AccountProfile, InterviewListItem } from '@mako/shared'
import { formatScheduledTime } from '#/lib/format-scheduled-time'
import '../../components/layout/redesign.css'
import { formatInterviewMode, selectCounterpartAlias } from './dashboard-dumb'

type DashboardRedesignProps = { account: AccountProfile; interviews: InterviewListItem[] }

function Stat(props: { n: number; label: string }) {
  return (
    <div className="rp-card rp-stat">
      <span className="rp-label">{props.label}</span>
      <span className="rp-n">{props.n}</span>
    </div>
  )
}

export function DashboardRedesign(props: DashboardRedesignProps) {
  const { account, interviews } = props
  return (
    <div className="rp-page">
      <div className="rp-head">
        <span className="rp-eyebrow">Overview</span>
        <h1 className="rp-title">Dashboard</h1>
      </div>
      <div className="rp-grid rp-g4">
        <Stat n={account.credits} label="Credits" />
        <Stat n={account.freeStandardInterviews} label="Free peer mocks left" />
        <Stat n={account.freeAiInterviews} label="Free AI mocks left" />
        <Stat n={interviews.length} label="Upcoming" />
      </div>
      <section className="rp-card flush">
        <div className="rp-card-head">
          <h2>Upcoming interviews</h2>
        </div>
        <div className="rp-scroll">
          <table className="rp-table">
            <thead>
              <tr>
                <th>When</th>
                <th>Mode</th>
                <th>With</th>
                <th>
                  <span className="rp-sr">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {interviews.map((i) => (
                <tr key={i.id}>
                  <td>{formatScheduledTime(i.scheduled_at)}</td>
                  <td>{formatInterviewMode(i.mode)}</td>
                  <td className="mute">{selectCounterpartAlias(account.id, i)}</td>
                  <td className="rp-act">
                    <Link className="rp-btn g" to="/interviews/$id" params={{ id: i.id }}>
                      Open
                    </Link>
                  </td>
                </tr>
              ))}
              {interviews.length === 0 ? (
                <tr>
                  <td colSpan={4} className="rp-empty">
                    No upcoming interviews.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>
      <div>
        <Link className="rp-btn cta-center" to="/interviews/new">
          Schedule an interview
        </Link>
      </div>
    </div>
  )
}
