// Which lines of an export did not end up anywhere in what was parsed?
//
// A parser that misreads a line shows it oddly; one that drops it loses part of
// the session without a trace. Used by the tests and by verify-corpus.js.

// What Claude Code adds to say what a keypress would show, and the sigils. The
// parser leaves these out on purpose.
const CHROME = /\(ctrl\+[or] to [^)]*\)|·\s*ctrl\+o to expand|·\s*summary|^\s*(❯|⏺|●|∷|※ recap:|※|!|>)/g
const bare = line => line.replace(CHROME, '').replace(/[^\p{L}\p{N}]+/gu, '')

export function dropped(raw, events) {
  const kept = []
  const keep = result => kept.push(
    result.text,
    ...(result.output ?? []),
    result.more ?? '',
    ...(result.diff ?? []).map(row => `${row.lineNum ?? ''}${row.content}`),
  )
  for (const event of events) {
    kept.push(...(event.lines ?? []), event.content ?? '', ...(event.fileRefs ?? []))
    event.results?.forEach(keep)
    for (const block of event.blocks ?? []) {
      kept.push(block.header, block.body)
      block.toolResults.forEach(keep)
    }
  }
  // Lines that were rejoined are found too, being compared without spaces.
  const all = kept.map(text => text.split('\n').map(bare).join('')).join('')
  return raw.split('\n').filter(line => !all.includes(bare(line)))
}
