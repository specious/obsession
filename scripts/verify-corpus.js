#!/usr/bin/env bun
// Check the parser against real sessions.
//
// An export is lossy, but the session file it came from says exactly what was
// typed and said. This parses every export in a corpus and compares it with its
// session: are prompts, replies and notes all there, each as one block, with
// their lines broken where the author broke them?
//
//   scripts/export-session.js --out-dir corpus ~/.claude/projects/<p>/*.jsonl
//   scripts/verify-corpus.js [corpus] [--show 10] [--only <session id prefix>]
//
// Some differences are the export's and cannot be undone: markdown markers are
// gone, and table cells are wrapped. The comparison ignores those.

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { parse } from '../src/parse.js'
import { dropped } from './coverage.js'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    projects: { type: 'string', default: join(homedir(), '.claude/projects') },
    show: { type: 'string', default: '3' },
    only: { type: 'string' },
  },
})
const corpus = positionals[0] ?? 'corpus'
const show = Number(values.show)

// What Claude Code does not print: code fence lines and the tags around pasted text.
const VANISHES = /^\s*(```|~~~|<\/?pasted_content\b)/
// Ordered lists are renumbered, nested ones with letters and roman numerals.
const MARKER = /^[\s#*>]*(\d+|[a-h]|[ivx]+)[.)]\**\s/

/** Letters and digits only: blind to markup, spacing and punctuation. */
const essence = text => text.split('\n')
  .filter(line => !VANISHES.test(line))
  .map(line => line.replace(MARKER, ''))
  .join('')
  .replace(/[^\p{L}\p{N}]+/gu, '')

/** A source line as the terminal would word it, markdown markers aside. */
const sourceLines = text => text
  .split('\n')
  .filter(line => !/^\s*[\u2500-\u257F|]/.test(line))
  // A link is printed as "text (url)"; a bare one as itself.
  .map(line => ({ line, text: essence(line.replace(/\[([^\]]*)\]\(\1\)/g, '$1')) }))
  .filter(({ text }) => text)

const renderedLines = text => text
  .split('\n')
  .filter(line => !/^\s*[\u2500-\u257F|]/.test(line))
  .map(essence)
  .filter(Boolean)

/** The parsed lines that share the most with a source line that is missing. */
function nearest(block, wanted) {
  const lines = block.split('\n').filter(line => essence(line))
  const at = lines.findIndex(line => wanted.startsWith(essence(line).slice(0, 24)) || essence(line).includes(wanted.slice(0, 24)))
  return lines.slice(Math.max(at, 0), Math.max(at, 0) + 2).join('\n')
}

/** The session's records. One still in use may have grown since its export. */
function records(path, until) {
  return readFileSync(path, 'utf8').split('\n').flatMap(line => {
    try { return [JSON.parse(line)] } catch { return [] }
  }).filter(r => r.uuid && !r.isSidechain && !(Date.parse(r.timestamp) > until))
}

/** The records on the branch the export shows: from the last one back. */
function activeBranch(records) {
  const byId = new Map(records.map(r => [r.uuid, r]))
  const leaf = records.findLast(r => r.type === 'user' || r.type === 'assistant')
  const branch = []
  for (let r = leaf; r; r = byId.get(r.parentUuid)) branch.push(r)
  return branch.reverse()
}

// Tabs are printed as spaces, so runs of blanks compare as one.
const code = line => line.replace(/\s+/g, ' ').trim()

function truth(path, until) {
  const found = { prompt: [], text: [], summary: [], commands: [], rows: new Set() }
  const all = records(path, until)
  // Calls made side by side fork the tree, so look for tool calls everywhere.
  for (const record of all) {
    const patch = record.toolUseResult?.structuredPatch
    for (const hunk of patch ?? []) {
      for (const line of hunk.lines) found.rows.add(`${line[0]}${code(line.slice(1))}`)
    }
    if (record.toolUseResult?.type === 'create') {
      for (const line of record.toolUseResult.content.split('\n')) found.rows.add(` ${code(line)}`)
    }
    for (const block of record.type === 'assistant' ? record.message.content : []) {
      if (block.type === 'tool_use' && block.name === 'Bash') found.commands.push(block.input.command ?? '')
    }
  }
  for (const record of activeBranch(all)) {
    if (record.isMeta || record.isCompactSummary || record.isApiErrorMessage) continue
    const content = record.message?.content
    if (record.type === 'attachment' && record.attachment.type === 'queued_command' && record.attachment.commandMode === 'prompt') {
      const { prompt } = record.attachment
      found.prompt.push(typeof prompt === 'string' ? prompt : prompt.filter(b => b.type === 'text').map(b => b.text).join('\n'))
    } else if (record.type === 'user') {
      const text = typeof content === 'string' ? content : content.filter(b => b.type === 'text').map(b => b.text).join('\n')
      // Tags wrap what Claude Code, not the person, put there.
      if (text && !/^(<[a-z-]+>|\[Request interrupted)/.test(text)) found.prompt.push(text)
    } else if (record.type === 'assistant') {
      for (const block of content) {
        if (block.type === 'text' && record.message.model !== '<synthetic>') found.text.push(block.text)
        if (block.type === 'thinking' && record.thinkingDisplay === 'updates' && block.thinking.trim()) found.summary.push(block.thinking)
      }
    }
  }
  return found
}

function parsed(path) {
  const found = { prompt: [], text: [], summary: [], commands: [], rows: [] }
  for (const event of parse(readFileSync(path, 'utf8'))) {
    if (event.type === 'user' && event.kind === 'prompt') found.prompt.push(event.content)
    if (event.type !== 'assistant') continue
    for (const block of event.blocks) {
      if (block.blockType === 'text') found.text.push(block.body)
      if (block.blockType === 'summary') found.summary.push(block.body)
      if (block.name === 'Bash') found.commands.push(block.args)
      for (const result of block.toolResults) {
        const rows = (result.diff ?? []).filter(row => row.type !== 'gap')
        for (const [at, row] of rows.entries()) {
          const sign = { added: '+', removed: '-', context: ' ' }[row.type]
          // The export cuts long lines, and the last row of a shortened diff.
          const content = row.content.replace(/\s*… \[\+\d+ chars\]$/, '')
          const cut = content !== row.content || (result.more !== null && at === rows.length - 1)
          found.rows.push({ row: `${sign}${code(content)}`, cut })
        }
      }
    }
  }
  return found
}

const totals = {}
const examples = {}
const count = (key, ok, example) => {
  totals[key] ??= { ok: 0, of: 0 }
  totals[key].of += 1
  if (ok) totals[key].ok += 1
  else (examples[key] ??= []).push(example)
}

for (const project of readdirSync(corpus)) {
  for (const file of readdirSync(join(corpus, project)).sort()) {
    const [id, tui] = file.split('.')
    if (values.only && !id.startsWith(values.only)) continue
    const session = join(values.projects, project, `${id}.jsonl`)
    if (!existsSync(session)) continue
    const want = truth(session, statSync(join(corpus, project, file)).mtimeMs)
    const got = parsed(join(corpus, project, file))
    const raw = readFileSync(join(corpus, project, file), 'utf8')
    const lost = dropped(raw, parse(raw))
    totals['export line kept'] ??= { ok: 0, of: 0 }
    const lines = raw.split('\n').length
    totals['export line kept'].ok += lines - lost.length
    totals['export line kept'].of += lines
    for (const line of lost) (examples['export line kept'] ??= []).push({ where: `${id.slice(0, 8)}.${tui}`, got: line })
    const where = `${id.slice(0, 8)}.${tui}`

    // Diff and file preview rows, put back together from their wrapped pieces.
    const rows = [...want.rows]
    for (const { row, cut } of got.rows) {
      count('diff row genuine', want.rows.has(row) || (cut && rows.some(r => r.startsWith(row))), { where, got: row })
    }
    // Commands are cut short with … in the export, so compare what is shown.
    const commands = want.commands.map(essence)
    for (const args of got.commands) {
      const shown = essence(args.replace(/…\)$/, ''))
      count('command genuine', commands.some(c => c.startsWith(shown)), { where, got: args })
    }

    for (const kind of ['prompt', 'text', 'summary']) {
      const have = new Map(got[kind].map(t => [essence(t), t]))
      const wanted = new Set(want[kind].map(essence))
      // Found: everything said is there as one block of its own.
      for (const source of want[kind]) {
        if (!essence(source)) continue
        const match = have.get(essence(source))
        // A table's cells are reordered by wrapping, so only its rest can match.
        const table = /^\s*\|.*\|\s*$/m.test(source)
        if (!table) count(`${kind} found`, match !== undefined, { where, source })
        if (match === undefined) continue
        const lines = new Set(renderedLines(match))
        const wrong = sourceLines(source).find(line => !lines.has(line.text))
        count(`${kind} line breaks`, !wrong, wrong && { where, source: wrong.line, got: nearest(match, wrong.text) })
      }
      // Precision: no block that was never said.
      for (const block of got[kind]) {
        if (!essence(block) || /\n?[\u2500-\u257F]/.test(block)) continue
        // Claude Code's own announcements, printed like replies.
        if (/^(Background (command|agent|shell)|\d+ background|Monitor |Agent |No completion record)/.test(block)) continue
        count(`${kind} genuine`, wanted.has(essence(block)), { where, got: block })
      }
    }
  }
}

for (const [key, { ok, of }] of Object.entries(totals).sort()) {
  console.log(`${key.padEnd(22)} ${String(ok).padStart(5)} / ${String(of).padEnd(5)} ${(100 * ok / of).toFixed(2)}%`)
}
if (show) {
  const clip = text => JSON.stringify(text.length > 240 ? `${text.slice(0, 240)}…` : text)
  for (const [key, list] of Object.entries(examples)) {
    console.log(`\n=== not ${key}: ${list.length}`)
    for (const e of list.slice(0, show)) {
      console.log(`-- ${e.where}`)
      if (e.source !== undefined) console.log(`   said:   ${clip(e.source)}`)
      if (e.got !== undefined) console.log(`   parsed: ${clip(e.got)}`)
    }
  }
}
