import type { Assessment } from '../lib/sprechen-api'
import { useNav } from '../state/nav'
import { SectionLabel } from './ui'
import { Target } from './Text'
import { PlayButton } from './PlayButton'

const pct = (x: number) => `${Math.round(x * 100)}%`

/** Four small bars for a 0–4 criterion score. */
function Pips({ score, label }: { score: number; label: string }) {
  return (
    <span className="inline-flex shrink-0 gap-0.5" role="img" aria-label={`${label}: ${score} of 4`}>
      {[1, 2, 3, 4].map((i) => (
        <span key={i} className={`h-2.5 w-4 rounded-sm ${i <= score ? 'bg-accent' : 'bg-surface-2 ring-1 ring-inset ring-line'}`} />
      ))}
    </span>
  )
}

/**
 * ChatGPT's assessment of a Sprechen task against the B1 criteria (SPRECH): the score, a line per criterion,
 * and the Redemittel that would have helped (tap the set name to open it).
 */
export function SprechenAssessment({ assessment, lang, courseId, title = 'Against the B1 criteria' }: {
  assessment: Assessment
  lang: string
  courseId?: string
  title?: string
}) {
  const nav = useNav()
  return (
    <section className="mt-5">
      <SectionLabel>{title}</SectionLabel>
      <p className="flex items-baseline gap-2">
        <span className="text-2xl font-semibold tabular-nums text-ink">{pct(assessment.score)}</span>
        <span className="text-[13px] text-ink-3">ChatGPT’s estimate · the exam’s pass mark is 60%</span>
      </p>
      {assessment.summary && <p className="mt-1 text-[15px] leading-relaxed text-ink-2">{assessment.summary}</p>}
      <ul className="mt-3 divide-y divide-line">
        {assessment.criteria.map((c) => (
          <li key={c.key} className="py-2.5">
            <p className="flex items-center justify-between gap-3">
              <span className="text-[14px] font-medium text-ink">{c.label}</span>
              <Pips score={c.score} label={c.label} />
            </p>
            {c.comment && <p className="mt-0.5 text-[13px] text-ink-2">{c.comment}</p>}
          </li>
        ))}
      </ul>
      {assessment.phrases.length > 0 && (
        <div className="mt-4">
          <SectionLabel>Redemittel that would have helped</SectionLabel>
          <ul className="divide-y divide-line">
            {assessment.phrases.map((p) => (
              <li key={p.id} className="py-2.5">
                <p className="flex items-center gap-2">
                  <Target text={p.text} lang={lang} className="text-[16px] text-ink" />
                  <PlayButton text={p.text.replace(/…/g, ' ')} lang={lang} size="sm" tone="plain" />
                </p>
                <p className="text-[13px] text-ink-3">{p.gloss}</p>
                {p.where && <p className="text-[13px] text-ink-2">{p.where}</p>}
                {courseId && (
                  <button
                    type="button"
                    onClick={() => nav.open({ kind: 'phrases', courseId, setId: p.set_id })}
                    className="mt-0.5 min-h-8 text-[13px] font-medium text-accent underline underline-offset-4"
                  >
                    <span lang={lang}>{p.set_title}</span>
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="mt-3 text-[12px] text-ink-3">
        A model’s reading of a transcript, not an examiner’s mark. Pronunciation is only guessed from what speech
        recognition heard, and only when you spoke.
      </p>
    </section>
  )
}
