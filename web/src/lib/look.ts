// Per-course look: the colours, border and Path treats follow the language being learned. Persian (and every
// language without a look of its own) keeps the turquoise carpet; German gets Berliner Blau and Blaudruck,
// Russian embroidery red on linen with a cross-stitch (vyshivka) border.
// The tokens live in index.css under :root[data-course="…"]; this sets the attribute.

import { useLayoutEffect } from 'react'
import { useSettings } from '../state/settings'

export type CourseLook = 'fa' | 'de' | 'ru'

export function lookFor(target: string): CourseLook {
  return target === 'de' || target === 'ru' ? target : 'fa'
}

export function useCourseLook(): CourseLook {
  return lookFor(useSettings().pair.target)
}

// Browser chrome colour (Android status bar, installed PWA): the canvas of each look, light and dark.
const THEME_COLOR: Record<CourseLook, { light: string; dark: string }> = {
  fa: { light: '#c9ece6', dark: '#0b2b2a' },
  de: { light: '#d6e2ec', dark: '#071a29' },
  ru: { light: '#efe6d8', dark: '#1c1210' },
}

/** Put the selected course's look on <html>; call once, in the app shell. */
export function useApplyCourseLook(): CourseLook {
  const look = useCourseLook()
  useLayoutEffect(() => {
    document.documentElement.dataset.course = look
    for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
      meta.content = THEME_COLOR[look][meta.media.includes('dark') ? 'dark' : 'light']
    }
  }, [look])
  return look
}
