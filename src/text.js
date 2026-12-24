// How the text of a prompt or reply divides into parts that are laid out
// differently. Shared by both rendering paths (render.js and Block.jsx).

// Splits text into alternating prose/fenced segments, tracking fence depth so
// that a nested ```lang inside an outer fence is treated as content, not a
// fence boundary. Outer fence markers are stripped; inner ones are preserved.
export function splitFencedBlocks(text) {
  const lines = text.split('\n')
  const segments = []
  let depth = 0
  let current = []

  const flush = (fenced) => {
    if (current.length > 0) segments.push({ fenced, content: current.join('\n') })
    current = []
  }

  for (const line of lines) {
    if (/^```/.test(line)) {
      if (/^```\w/.test(line)) {
        // ```lang — always an opening fence.
        if (depth === 0) flush(false)   // flush preceding prose segment
        depth++
        if (depth > 1) current.push(line)  // nested opener → treat as content
      } else {
        // bare ``` — closes the innermost open fence, or opens one at depth 0.
        if (depth === 0)      { flush(false); depth = 1 }      // anonymous open
        else if (depth === 1) { flush(true);  depth = 0 }      // close outermost → emit fenced segment
        else                  { current.push(line); depth-- }  // close inner fence → keep as content
      }
    } else {
      current.push(line)
    }
  }

  flush(depth > 0)
  return segments
}

// A table drawn by Claude Code (box drawing, or pipes in older versions) must
// keep its columns, and a quote keeps its bar, however narrow the screen.
const TABLE_LINE = /^\s*([\u250C\u251C\u2514\u2502]|\|.*\|\s*$)/
const QUOTE_LINE = /^\s*\u258E ?/

/**
 * Splits text into the segments that are laid out differently:
 * 'fenced' and 'table' keep their columns, 'quote' is set off, 'prose' wraps.
 */
export function segmentText(text) {
  const segments = splitFencedBlocks(text).flatMap(({ fenced, content }) => {
    if (fenced) return [{ type: 'fenced', content }]
    const found = []
    for (const line of content.split('\n')) {
      const type = TABLE_LINE.test(line) ? 'table' : QUOTE_LINE.test(line) ? 'quote' : 'prose'
      const text = type === 'quote' ? line.replace(QUOTE_LINE, '') : line
      const last = found.at(-1)
      if (last?.type === type) last.content += '\n' + text
      else found.push({ type, content: text })
    }
    return found
  })

  // The other kinds are set apart by their margins, so blank lines beside them
  // would only double the space (and a trailing one does not show at all).
  return segments.flatMap((segment, i) => {
    if (segment.type !== 'prose') return [segment]
    let { content } = segment
    if (i > 0) content = content.replace(/^\n+/, '')
    if (i < segments.length - 1) content = content.replace(/\n+$/, '')
    return content ? [{ type: 'prose', content }] : []
  })
}
