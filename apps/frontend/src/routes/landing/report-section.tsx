import { BODY_CLASS, H2_CLASS, SECTION_CLASS } from './landing-classes'

const SCORES = [
  {
    label: 'Communication',
    score: 81,
    note: 'Explained each component before drawing it.',
  },
  {
    label: 'Problem solving',
    score: 72,
    note: 'Scoped the problem well, then skipped failure cases.',
  },
  {
    label: 'Technical depth',
    score: 68,
    note: 'Named a cache but did not size it or say how it fails.',
  },
]

const META_CLASS = 'text-xs font-medium text-muted'

function ScoreRow(props: (typeof SCORES)[number]) {
  return (
    <li className="flex flex-col gap-1.5">
      <div className="flex justify-between gap-3 text-sm">
        <span className="font-semibold">{props.label}</span>
        <span className="font-semibold tabular-nums">{props.score}</span>
      </div>
      <div aria-hidden="true" className="h-1.5 rounded-[3px] bg-line">
        <div
          className="h-1.5 rounded-[3px] bg-ink"
          style={{ width: `${props.score}%` }}
        />
      </div>
      <span className="text-[13px] leading-[1.45] text-muted">{props.note}</span>
    </li>
  )
}

function ReportBody() {
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(260px,100%),1fr))] gap-px border-t border-line bg-line">
      <div className="flex flex-col gap-2 bg-surface px-5 py-[18px]">
        <span className="text-[11px] font-medium text-muted">STRENGTH</span>
        <span className="text-base font-bold tracking-[-0.01em]">
          Clarified scope first
        </span>
        <p className="text-sm leading-[1.55] text-muted">
          At 03:10 you asked for the read/write ratio and target latency before
          adding any components.
        </p>
      </div>
      <div className="flex flex-col gap-2 bg-surface px-5 py-[18px]">
        <span className="text-[11px] font-medium text-muted">IMPROVEMENT</span>
        <span className="text-base font-bold tracking-[-0.01em]">
          Missing cache failure path
        </span>
        <p className="text-sm leading-[1.55] text-muted">
          At 18:40 you added Redis but did not say what happens on a cold cache.
        </p>
        <p className="text-sm leading-[1.55]">
          <span className="font-semibold">Action:</span> For each new
          component, say how it fails and what the system does then.
        </p>
      </div>
    </div>
  )
}

export function ReportSection() {
  return (
    <section
      id="report"
      className={`${SECTION_CLASS} flex flex-wrap gap-x-14 gap-y-9`}
    >
      <div className="flex max-w-[440px] flex-[1_1_320px] flex-col gap-4">
        <h2 className={H2_CLASS}>Learn your strengths and weaknesses.</h2>
        <p className={BODY_CLASS}>
          Using our system more gets you better calibrated with our analysis
          tools. Learn what areas you can improve for each interview type.
        </p>
      </div>
      <div className="min-w-0 flex-[2_1_520px] overflow-hidden rounded-[14px] border border-line bg-surface">
        <div className={`border-b border-line px-5 py-3.5 ${META_CLASS}`}>
          Sample report · Design a URL shortener · 60 min
        </div>
        <div className="flex flex-wrap">
          <div className="flex flex-[1_1_200px] flex-col justify-center gap-1.5 border-r border-line px-5 py-6 phone:border-b phone:border-r-0">
            <span className={META_CLASS}>OVERALL</span>
            <span className="text-[72px] font-bold leading-none tracking-[-0.05em] tabular-nums">
              74
              <span className="text-2xl tracking-normal text-muted"> / 100</span>
            </span>
          </div>
          <ul className="m-0 flex flex-[2_1_300px] list-none flex-col gap-[18px] p-0 px-5 py-6">
            {SCORES.map(function renderScore(row) {
              return <ScoreRow key={row.label} {...row} />
            })}
          </ul>
        </div>
        <ReportBody />
        <div className={`border-t border-line px-5 py-3.5 ${META_CLASS}`}>
          Transcript and 6 whiteboard captures attached.
        </div>
      </div>
    </section>
  )
}
