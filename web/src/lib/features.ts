import { useSyncExternalStore } from 'react'
import { api } from './api'
import { useSettings } from '../state/settings'

// Server switches (GET /api/health → features), fetched once per visit.
// `talk`: built-in Talk with the server's model, for everyone (off: the local model's Persian isn't good
// enough). `talk_chatgpt`: the owner can Talk with ChatGPT through the Codex CLI; shown only when the owner
// turns it on in Settings. Otherwise role-plays become prompts for your own chatbot.

let features: { talk: boolean; chatgpt: boolean } | null = null
let loading: Promise<void> | null = null
const listeners = new Set<() => void>()

function load() {
  loading ??= api.health().then(
    (h) => {
      features = { talk: !!h.features?.talk, chatgpt: !!h.features?.talk_chatgpt }
      listeners.forEach((fn) => fn())
    },
    () => { loading = null },
  )
  return loading
}

function useFeatures() {
  return useSyncExternalStore(
    (fn) => { listeners.add(fn); void load(); return () => { listeners.delete(fn) } },
    () => features,
  )
}

/** Whether this user can Talk with ChatGPT here (server offers it to the owner); null while loading. */
export function useChatgptTalkAvailable(): boolean | null {
  const f = useFeatures()
  return f ? f.chatgpt : null
}

/** true / false once known; null while loading. */
export function useTalkEnabled(): boolean | null {
  const f = useFeatures()
  const { settings } = useSettings()
  if (!f) return null
  return f.talk || (f.chatgpt && settings.talkChatgpt)
}
