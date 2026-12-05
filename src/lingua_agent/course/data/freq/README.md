# Word-frequency data (STATS vocabulary estimate)

| File | What | Licence |
| --- | --- | --- |
| `de.tsv` | The 10,000 most frequent German lemmas: rank, lemma, part of speech, summed count of its forms | CC BY-SA 4.0 |
| `de-pseudo.yaml` | 46 made-up German-looking words, the guessing control in the yes/no check | CC BY 4.0 (original) |

`de.tsv` is derived from two CC BY-SA 4.0 sources, so it is CC BY-SA 4.0 too (share-alike):

- **Frequencies:** Hermit Dave, *FrequencyWords*, 2018 edition, German top 50,000 word forms
  (`content/2018/de/de_50k.txt`), counted over the OpenSubtitles 2018 corpus.
  <https://github.com/hermitdave/FrequencyWords> · content CC BY-SA 4.0, code MIT.
- **Forms → lemmas:** Wiktionary (English edition) via kaikki.org (Ylönen, Wiktextract), the app's own word
  index (`lingua-agent dict build de`). <https://kaikki.org> · CC BY-SA 4.0.

Rebuild with `tools/build_freq.py de_50k.txt <data>/dict/de.sqlite`. Forms the index doesn't know (names,
English, clipped forms) are dropped: 95.2 % of the corpus tokens mapped to a lemma. A lower-case form that is
also a rare noun goes to the more frequent lemma ("habe" → haben, not *Habe*).

Subtitles are spoken, everyday German (film and TV), so the ranks lean conversational: *Polizei* and
*töten* rank higher than in newspaper German, *Gesellschaft* lower. Some quirks remain (*Untertitel*, *County*).
Other lists considered: DeReWo (IDS) and SUBTLEX-DE are not under an open licence; the Leipzig corpora's
terms were not checked further once this one was found.
