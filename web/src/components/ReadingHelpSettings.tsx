// Settings → Reading → reading help: the three toggles, with what the server can offer for this course.

import { lookApi } from '../lib/look-api'
import { useAsync } from '../lib/hooks'
import { useSettings } from '../state/settings'
import { Toggle } from './ui'

export function ReadingHelpSettings() {
  const { settings, update, pair } = useSettings()
  const status = useAsync(`look-status|${pair.target}`, () => lookApi.status(pair.target))
  const st = status.data
  return (
    <div className="border-t border-line pt-2">
      <Toggle
        label="Tap a word for its meaning"
        description={st && !st.dictionary
          ? 'No dictionary for this language on the server yet.'
          : 'Tap, or rest the mouse on, a word in a reading text: meaning, gender and plural, audio.'}
        checked={settings.lookWords}
        onChange={(v) => update({ lookWords: v })}
      />
      <Toggle
        label="Explain a selected phrase"
        description={st && !st.explain
          ? 'Needs ChatGPT through Codex on the server (owner only).'
          : 'Select words, then Explain: meaning, literal parts, grammar, register (ChatGPT).'}
        checked={settings.lookExplain}
        onChange={(v) => update({ lookExplain: v })}
      />
      <Toggle
        label="Add looked-up words to Review"
        description="By themselves, with the sentence they came from. Otherwise use Add to Review."
        checked={settings.lookAutoAdd}
        onChange={(v) => update({ lookAutoAdd: v })}
      />
      {st?.dictionary && <p className="pb-2 text-[12px] text-ink-3">Dictionary: {st.attribution}</p>}
    </div>
  )
}
