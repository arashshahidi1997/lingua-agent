// Milestone treats on the Path (drawn in components/Treats.tsx), one set per course look: Persian treats
// for the turquoise courses, German treats and souvenirs for German.

import type { CourseLook } from './look'

export type TreatKind =
  | 'chai' | 'anaar' | 'peste'
  | 'brezel' | 'bierkrug' | 'bratwurst' | 'lebkuchenherz' | 'kuckucksuhr' | 'gartenzwerg' | 'kirschtorte'
  | 'gluehwein'

export interface TreatInfo {
  text: string          // the name in the course language
  tr?: string           // transliteration, for non-Latin scripts
  lang: string
  gloss: string
}

export const TREATS: Record<TreatKind, TreatInfo> = {
  chai: { text: 'چای و نبات', tr: 'chây o nabât', lang: 'fa', gloss: 'tea with nabat' },
  anaar: { text: 'انار', tr: 'anâr', lang: 'fa', gloss: 'pomegranate' },
  peste: { text: 'پسته', tr: 'peste', lang: 'fa', gloss: 'pistachios' },
  brezel: { text: 'die Brezel', lang: 'de', gloss: 'pretzel' },
  bierkrug: { text: 'der Bierkrug', lang: 'de', gloss: 'beer stein' },
  bratwurst: { text: 'die Bratwurst', lang: 'de', gloss: 'grilled sausage' },
  lebkuchenherz: { text: 'das Lebkuchenherz', lang: 'de', gloss: 'gingerbread heart' },
  kuckucksuhr: { text: 'die Kuckucksuhr', lang: 'de', gloss: 'cuckoo clock' },
  gartenzwerg: { text: 'der Gartenzwerg', lang: 'de', gloss: 'garden gnome' },
  kirschtorte: { text: 'die Schwarzwälder Kirschtorte', lang: 'de', gloss: 'Black Forest cake' },
  gluehwein: { text: 'der Glühwein', lang: 'de', gloss: 'mulled wine, Christmas-market mug' },
}

/** German treats in the order they are earned. */
export const GERMAN_TREATS: TreatKind[] = [
  'brezel', 'bierkrug', 'bratwurst', 'lebkuchenherz', 'kuckucksuhr', 'gartenzwerg', 'kirschtorte', 'gluehwein',
]

/**
 * Persian: tea with nabat at every other milestone; pomegranate and pistachios take turns in between.
 * German: the eight treats in turn.
 */
export function treatFor(milestone: number, look: CourseLook = 'fa'): TreatKind {
  if (look === 'de') return GERMAN_TREATS[milestone % GERMAN_TREATS.length]
  if (milestone % 2 === 0) return 'chai'
  return milestone % 4 === 1 ? 'anaar' : 'peste'
}
