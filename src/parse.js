// Parse the plain-text output of Claude Code's /export command into events.
//
// Format overview (Claude Code 2.1, 80 columns)
//
//   <banner>                     version, model · plan, project path
//
//   ❯ prompt, first line         every line of a prompt is padded with spaces
//     continuation               to one width
//     ⎿  [Image #1]              attachments and command output (not padded)
//
//   ⏺ assistant text             "●" outside macOS
//     continuation, indented 2; blank lines stay inside the block
//
//   ⏺ Bash(command that wraps    a tool call, then its results
//         onto a second line)
//     ⎿  first line of output
//        more output, indented 5
//        … +12 lines (ctrl+o to expand)
//
//   ⏺ Update(path)
//     ⎿  Added 1 line, removed 1 line
//         12  context            line number, sign, content; long lines are
//         13 +added              cut at the column limit and continued
//
//     Read 2 files, ran 3 shell commands (ctrl+o to expand)
//                                a run of tool calls folded into one line
//                                (the fullscreen renderer does this)
//   ⏺ Checking X first. · summary    a note on progress
//
//   ✻ Cooked for 2m 3s · done 3:03 PM    end of a turn
//   ! shell command typed by the user
//   ∷ notice from Claude Code
//   ※ recap: what happened while away
//
// 2.0 differs: prompts start with ">" and are neither padded nor indented.
//
// Cross-version compatibility
//
// Sigils at the start of a line are load-bearing, so blocks are told apart by
// them and not by anything in the banner. The banner is scanned for patterns,
// and a field that is not found is left out. A line that fits no rule is kept
// as text rather than dropped: a session that renders oddly is recoverable, one
// that silently loses content is not.
//
// Line wrapping
//
// The export is a picture of an 80 column terminal, so long lines arrive cut.
// Claude Code wraps greedily: a word moves to the next line only when it does
// not fit. So a break is the author's own whenever the next word would have
// fitted, and only otherwise can it be the terminal's. See joint().

// Widths as the terminal counts them: see width().
const WIDE = /[\u1100-\u115F\u2E80-\u303E\u3041-\u33FF\u3400-\u4DBF\u4E00-\u9FFF\uA000-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE6F\uFF00-\uFF60\uFFE0-\uFFE6\u{1F300}-\u{1F64F}\u{1F900}-\u{1F9FF}\u{20000}-\u{3FFFD}]|\p{Emoji_Presentation}/u
const ZERO_WIDTH = /[\p{Mn}\p{Me}\p{Cf}]/u

export function width(text) {
  let columns = 0
  for (const char of text) columns += ZERO_WIDTH.test(char) ? 0 : WIDE.test(char) ? 2 : 1
  return columns
}

// Columns available to a line, its indentation included.
const LIMIT = 80        // assistant text, tool calls and results
const PROMPT_LIMIT = 79 // prompts keep one column of padding on the right
const OLD_PROMPT_LIMIT = 76
const DIFF_LIMIT = 73   // rows of a diff or file preview

// A sigil is followed by a space, in some versions a non-breaking one.
const PROMPT = /^❯([ \u00a0]|$)/
const OLD_PROMPT = /^>([ \u00a0]|$)/
const SHELL = /^!(?![=\]])/
const ASSISTANT = /^[⏺●]([ \u00a0]|$)/
const TURN_END = /^[✻✳✢✶✽✺][ \u00a0].*\bfor \d+(ms|[smhd])\b/
const NOTICE = /^∷[ \u00a0]/
const RECAP = /^※[ \u00a0]/
const RESULT = /^ {2}⎿/
// Claude Code puts a non-breaking space after the ⎿ it draws, which tells it
// from one that was typed.
const DRAWN_RESULT = /^ {2}⎿ ?\u00a0/
const RESULT_PREFIX = /^ *⎿[ \u00a0]{0,2}/
const INLINE_RESULT = /^(.*?\S) +⎿ ?\u00a0(.*)$/
// What a keypress would show. Only ever at the end of a line Claude Code drew.
const EXPAND_HINT = /\s*\(ctrl\+[or] to (expand|see [^)]*)\)\s*$|\s*· ctrl\+[or] to expand(?=\)\s*$)/
const LONE_HINT = /^ *\(ctrl\+[or] to expand\)\s*$/
// One line standing for several tool calls. The verbs are the ones known; after
// a blank line any such line with the hint is taken as one.
const FOLDED = /^ {2}[A-Z].*\(ctrl\+[or] to expand\)\s*$/
const ACTIVITY = /^ {2}(Thought|Did not|No result|Searched|Searching|Read|Reading|Listed|Listing|Ran|Running|Called|Calling|Committed|Amended|Cherry-picked|Pushed|Rebased|Merged|Created|Recalled|Wrote|Updated|Saved|Fetched|Edited|Loaded|Used|Deleted|Checked|Viewed|Opened|Queried|Stopped|Launched)\b.*\(ctrl\+[or] to expand\)\s*$/

// With text after the marker, so that a sentence ending "… past 300." that
// wraps before the number is not taken for a list.
// Nested ordered lists are printed with letters and roman numerals.
const LIST_ITEM = /^([-*+•]|\d{1,2}[.)]|[a-h]\.|[ivx]{2,4}\.) +(?=\S)/
const BOX = /^[\u2500-\u257F]/
const RULE = /^-{3,}\s*$/
const TABLE_ROW = /^\|.*\|$/
const FENCE = /^(```|~~~)/

// Tools shown as "Name(arguments)". Agent types, which can be anything, are
// recognised by their shape instead: see toolCall().
const TOOL = /^(Bash|BashOutput|PowerShell|Read|Write|Edit|MultiEdit|Update|Delete|Glob|Grep|Search|LS|List|WebFetch|Fetch|WebSearch|Web Search|Agent|Task\w*|Explore|Plan|Skill|ToolSearch|Monitor|NotebookEdit|NotebookRead|Edit Notebook|SendMessage|SendUserFile|Kill ?\w*|Cron\w*|PushNotification|RemoteTrigger|ScheduleWakeup|EnterPlanMode|ExitPlanMode|EnterWorktree|ExitWorktree|LSP|Workflow|AskUser\w*)\(/
const MCP_TOOL = /^([\w.-]+ - [\w.-]+ \(MCP\))(?=\()/
const BARE_TOOL = /^(Stop Task|(User )?([Aa]nswered|[Dd]eclined to answer)( Claude's)? questions:?|Entered plan mode|Exited plan mode|(User )?[Aa]pproved Claude's plan|Updated plan|Update Todos|\/[\w:-]+)$/
const AGENT_LIKE = /^([\w-]+(?::[\w-]+)?)\(/

const indentOf = line => line.length - line.trimStart().length
const isBlank = line => line.trim() === ''

// ---------------------------------------------------------------------------
// Unwrapping
// ---------------------------------------------------------------------------

/**
 * How two consecutive lines were one before the terminal cut them: joined by
 * ' ', by '' (a word too long for the line), or not at all (null).
 *
 * `a` and `b` are the two lines without their block indentation; `used` is the
 * number of columns the first one occupies on screen.
 */
function joint(a, b, used, { limit, indent, prose, hang, listed, hangs }) {
  if (!a || !b) return null
  // A shell line continued with a backslash was broken on purpose.
  if (a.endsWith(' \\')) return null
  const at = a.trimStart()
  let bt = b.trimStart()
  if (prose) {
    if (BOX.test(at) || BOX.test(bt) || RULE.test(at) || FENCE.test(at) || FENCE.test(bt)) return null
    if (TABLE_ROW.test(at) || TABLE_ROW.test(bt)) return null
    if (LIST_ITEM.test(bt)) return null
    const quoted = bt.startsWith('▎')
    if (quoted !== at.startsWith('▎')) return null
    if (quoted) {
      bt = bt.slice(1).trimStart()
    } else {
      // A continuation is not indented, except within a list, where it lines up
      // under the item's text or under the paragraph it continues. One space is
      // the space that did not fit on the line before.
      const lead = b.length - bt.length
      if (lead > 1 && !(listed && (lead === hang || lead === indentOf(a)))) return null
      // Where list text hangs like that, a line at the margin has left it. The
      // item's first line looks like a numbered paragraph, which does not hang,
      // so it is only taken to end there if it introduces something.
      if (hangs && listed && lead === 0 && (indentOf(a) > 1 || (LIST_ITEM.test(at) && at.endsWith(':')))) return null
    }
  }
  const first = bt.split(' ', 1)[0]
  if (used + 1 + width(first) <= limit) return null

  const last = a.slice(a.lastIndexOf(' ') + 1)
  const full = used + width([...first][0] ?? '') > limit
  return full && width(last) + width(first) > limit - indent ? '' : ' '
}

/**
 * Rejoin the wrapped lines of one block of text.
 *
 * `lines` are screen lines; the first starts with a two column sigil. The rest
 * are indented by `indent`. With `prose`, lines that begin a list item, a table
 * row and the like are never joined to the line before.
 */
function unwrap(lines, { limit = LIMIT, indent = 2, prose = true, hangs = false } = {}) {
  const strip = line => line.slice(Math.min(indent, indentOf(line))).trimEnd()
  let previous = lines[0].slice(2).trimEnd()
  let used = width(lines[0].trimEnd())
  let text = previous
  let hang = 0 // indentation that continues the last list item
  let listed = false

  for (const line of lines.slice(1)) {
    const current = strip(line)
    const item = previous.trimStart().match(LIST_ITEM)
    if (item) {
      hang = indentOf(previous) + item[0].length
      listed = true
    }

    const sep = joint(previous, current, used, { limit, indent, prose, hang, listed, hangs })
    if (sep === null) {
      text += '\n' + current
    } else {
      let rest = current.trimStart()
      if (prose && rest.startsWith('▎')) rest = rest.slice(1).trimStart()
      text += sep + rest
    }
    // A row that is exactly full sends the space after it to the next row,
    // where it takes a column whether or not it shows.
    const lead = indentOf(current)
    const hidden = used >= limit && sep === ' ' && (lead === 0 || (listed && (lead === hang || lead === indentOf(previous))))
    previous = current
    used = width(line.trimEnd()) + (hidden ? 1 : 0)
  }
  return text.trimEnd()
}

// ---------------------------------------------------------------------------
// Results: what follows a ⎿
// ---------------------------------------------------------------------------

const DIFF_LABEL = /^(Added|Removed|Updated|Wrote)\b.*\b(lines?|additions?|removals?)\b/
const NUMBERED_ROW = /^ *(\d+)(?= |$)/

/**
 * The numbered rows under an edit (with a +/- column) or a new file (without).
 *
 * A row too long for the screen continues on the next one, indented to the
 * content column and repeating the sign. Rows are cut wherever the column limit
 * falls (2.0 cut between words), so a row that reaches the limit is joined with
 * nothing between, and a shorter one lost a space.
 */
function diffRows(rows, signed) {
  const out = []
  const limit = Math.max(DIFF_LIMIT, ...rows.map(width))
  let numberEnd = null // column where line numbers end, which varies by hunk
  let used = 0

  for (const row of rows) {
    if (isBlank(row)) continue
    if (/^ +\.\.\.\s*$/.test(row)) {
      out.push({ type: 'gap', lineNum: null, content: '' })
      numberEnd = null
      continue
    }
    const number = row.match(NUMBERED_ROW)
    if (number && (numberEnd === null || number[0].length === numberEnd)) {
      numberEnd = number[0].length
      const sign = signed ? row[numberEnd + 1] : ' '
      out.push({
        type: sign === '+' ? 'added' : sign === '-' ? 'removed' : 'context',
        lineNum: number[1],
        content: row.slice(numberEnd + (signed ? 2 : 1)).trimEnd(),
      })
    } else {
      const last = out.at(-1)
      if (!last || last.type === 'gap' || numberEnd === null) {
        out.push({ type: 'context', lineNum: null, content: row.trim() })
      } else {
        const piece = row.slice(numberEnd + (signed ? 2 : 1)).trimEnd()
        // A wide character that did not fit also leaves the row a column short.
        const wideCut = used === limit - 1 && width([...piece][0] ?? '') === 2
        last.content += (used >= limit || wideCut ? '' : ' ') + piece
      }
    }
    used = width(row.trimEnd())
  }
  return out
}

/** Where the text after a ⎿ starts, and so the indentation of what follows. */
const textColumn = line => line.match(/^ *⎿[ \u00a0]?\u00a0?/)[0].length

/**
 * @param lines the ⎿ line and the lines indented under it
 */
function toolResult(lines) {
  const column = textColumn(lines[0])
  let label = lines[0].replace(RESULT_PREFIX, '').trimEnd()
  let rest = lines.slice(1)
  let more = null

  while (rest.length && (isBlank(rest.at(-1)) || LONE_HINT.test(rest.at(-1)))) rest.pop()
  if (/^ *… \+\d+ /.test(rest.at(-1) ?? '')) more = rest.pop().trim().replace(EXPAND_HINT, '')

  let diff = null
  if (DIFF_LABEL.test(label)) {
    const start = rest.findIndex(line => NUMBERED_ROW.test(line) && indentOf(line) >= 5)
    if (start !== -1) {
      // "Wrote 120 lines to" can put its path on the following line.
      label = [label, ...rest.slice(0, start).map(l => l.trim())].join(' ').trim()
      diff = diffRows(rest.slice(start), !label.startsWith('Wrote'))
      rest = []
    }
  }

  return {
    kind: 'tool-result',
    text: label.replace(EXPAND_HINT, ''),
    output: rest.length ? rest.map(line => line.slice(column).trimEnd()) : null,
    diff,
    more,
  }
}

// ---------------------------------------------------------------------------
// Banner
// ---------------------------------------------------------------------------

// "Opus 4.7 with xhigh effort · Claude Max", or "claude-sonnet-5-6 · API …"
const MODEL = /(claude-[a-z0-9-]+|(?:Opus|Sonnet|Haiku|Fable) \d+(?:\.\d+)?(?: \([^)]*\))?)(?: with (\w+) effort)? · ([^·│\n]+?)(?: · ([^·│\n]+?))?\s*(?=│|$)/
// The project path: alone on its line, apart from the logo and box drawing.
const PROJECT = /^[\s│▘▝▖▗▜▛▐▌█*]*((?:~|\/)\S*)\s*(?=│|$)/

/**
 * Scans for known shapes anywhere in the banner, assuming no layout. A field
 * that is not found is left out, and the renderers skip missing fields.
 */
function headerMeta(lines) {
  const meta = {}
  const text = lines.join('\n')

  const version = text.match(/Claude Code v(\d+\.\d+\.\d+)/)
  if (version) meta.version = version[1]

  const welcome = text.match(/Welcome(?: back)? (?!back!)([^!│\n]+)!/)
  if (welcome) meta.user = welcome[1].trim()

  for (const line of lines) {
    const model = !meta.model && line.match(MODEL)
    if (model) {
      meta.model = model[1]
      if (model[2]) meta.effort = model[2]
      meta.plan = model[3].trim()
      if (model[4] && !meta.user) meta.user = model[4].trim()
    }
    const project = !meta.project && line.match(PROJECT)
    if (project) meta.project = project[1]
  }
  return meta
}

// ---------------------------------------------------------------------------
// Session body
// ---------------------------------------------------------------------------

class Parser {
  constructor(lines) {
    this.lines = lines
    this.events = []
    const banner = lines.slice(0, 40).join('\n')
    const version = banner.match(/Claude Code v(\d+\.\d+)\./)?.[1]
    this.old = version
      ? /^(1\.|2\.0$)/.test(version)
      : !lines.some(l => PROMPT.test(l)) && lines.some(l => OLD_PROMPT.test(l))
    this.prompt = this.old ? OLD_PROMPT : PROMPT
    // Since 2.1.275 wrapped list items are indented to line up under their text.
    const [major, minor, patch] = (banner.match(/Claude Code v(\d+)\.(\d+)\.(\d+)/)?.slice(1) ?? []).map(Number)
    this.hangs = major > 2 || (major === 2 && (minor > 1 || (minor === 1 && patch >= 275)))
  }

  /** Whether a line carries the mark of something Claude Code drew. */
  sigil(i) {
    const line = this.lines[i]
    return this.prompt.test(line) || ASSISTANT.test(line) || TURN_END.test(line) ||
      NOTICE.test(line) || RECAP.test(line) || DRAWN_RESULT.test(line)
  }

  /** The kind of block a line begins, or null for a continuation. */
  startOf(i) {
    const line = this.lines[i]
    if (this.prompt.test(line)) return 'prompt'
    if (ASSISTANT.test(line)) return 'assistant'
    if (RESULT.test(line)) return 'result'
    if (TURN_END.test(line)) return 'turn'
    if (NOTICE.test(line) || RECAP.test(line)) return 'notice'
    if (SHELL.test(line) && (i === 0 || isBlank(this.lines[i - 1]))) return 'shell'
    if (LONE_HINT.test(line)) return 'hint'
    // A folded tool run: a known verb, or any such line set off by a blank one.
    if (ACTIVITY.test(line)) return 'activity'
    if (FOLDED.test(line) && this.lines[i - 1] === '') return 'activity'
    return null
  }

  /**
   * The index after the lines that continue the block starting at `i`.
   * Blank lines belong to the block if what follows them does.
   */
  extent(i, continues) {
    let end = i + 1
    for (let j = end; j < this.lines.length; j++) {
      if (isBlank(this.lines[j])) continue
      if (!continues(j, j > end)) break
      end = j + 1
    }
    return end
  }

  parse() {
    const lines = this.lines
    let i = lines.findIndex((line, j) => {
      const kind = this.startOf(j)
      return kind && kind !== 'hint'
    })
    if (i === -1) return []

    let bannerEnd = i
    while (bannerEnd > 0 && isBlank(lines[bannerEnd - 1])) bannerEnd--
    if (bannerEnd > 0) {
      const banner = lines.slice(0, bannerEnd)
      this.events.push({ type: 'header', lines: banner, meta: headerMeta(banner) })
    }

    while (i < lines.length) {
      if (isBlank(lines[i])) { i++; continue }
      switch (this.startOf(i)) {
        case 'prompt':    i = this.readPrompt(i); break
        case 'shell':     i = this.readShell(i); break
        case 'assistant': i = this.readAssistant(i); break
        case 'result':    i = this.readResult(i); break
        case 'activity':  i = this.readActivity(i); break
        case 'notice':    i = this.readNotice(i); break
        case 'turn':
          this.events.push({ type: 'thinking', content: lines[i].slice(2).trim() })
          i++
          break
        case 'hint':      i++; break
        default:          i = this.readStray(i)
      }
    }
    return this.events
  }

  /** The end of a prompt or shell command starting at `i`. */
  inputEnd(i) {
    const lines = this.lines
    const first = lines[i]
    // Every line of a padded prompt is as wide as the first, blank ones too,
    // which settles exactly where it ends whatever it contains.
    const columns = width(first)
    if (columns >= PROMPT_LIMIT && first.endsWith(' ')) {
      // A reply can follow with no blank line, and be just as wide.
      let end = i + 1
      while (end < lines.length && width(lines[end]) === columns && !this.sigil(end)) end++
      return end
    }
    if (this.old) {
      // Under a command any ⎿ is its output; a typed prompt may contain one.
      const result = /^(!|. \/)/.test(first) ? RESULT : DRAWN_RESULT
      return this.extent(i, (j, afterBlank) => !(afterBlank && this.startOf(j)) && !result.test(lines[j]))
    }
    // Not padded: an editor may have stripped trailing spaces. Go by indentation.
    return this.extent(i, j => lines[j].startsWith('  ') && !RESULT.test(lines[j]) && this.startOf(j) !== 'activity')
  }

  inputText(i, end) {
    return unwrap(this.lines.slice(i, end), {
      limit: this.old ? OLD_PROMPT_LIMIT : PROMPT_LIMIT,
      indent: this.old ? 0 : 2,
    })
  }

  readPrompt(i) {
    const end = this.inputEnd(i)
    const content = this.inputText(i, end)
    this.events.push({
      type: 'user',
      kind: /^\/[\w:-]+(\s|$)/.test(content) ? 'command' : 'prompt',
      content,
      fileRefs: [],
      results: [],
    })
    return end
  }

  readShell(i) {
    const end = this.inputEnd(i)
    // "! ls", or "!ls" from versions that did not add the space.
    const first = '! ' + this.lines[i].slice(1).replace(/^ /, '')
    const content = unwrap([first, ...this.lines.slice(i + 1, end)], { limit: PROMPT_LIMIT, prose: false })
    this.events.push({ type: 'user', kind: 'shell', content, fileRefs: [], results: [] })
    return end
  }

  /** The assistant turn being built, or a new one. */
  turn() {
    let event = this.events.at(-1)
    if (event?.type !== 'assistant') {
      event = { type: 'assistant', blocks: [] }
      this.events.push(event)
    }
    return event
  }

  addBlock(block) {
    this.turn().blocks.push({ header: '', name: '', args: '', body: '', toolResults: [], ...block })
  }

  readAssistant(i) {
    const lines = this.lines
    const end = this.extent(i, (j, afterBlank) => {
      const line = lines[j]
      if (line.startsWith('  ')) return !RESULT.test(line) && !LONE_HINT.test(line) && !ACTIVITY.test(line) && !(afterBlank && FOLDED.test(line))
      // Some versions fail to indent the wrapped lines of their own messages.
      return !afterBlank && !this.startOf(j)
    })
    const first = '  ' + lines[i].slice(2)
    const rest = lines.slice(i + 1, end)

    const block = [first, ...rest]
    // A call and its result can share a line: "Stop Task  ⎿  …". It is the
    // call's last line, the first unless the call itself wrapped.
    for (let k = 0; k < block.length && (k === 0 || /^ {4}/.test(block[k])); k++) {
      const inline = block[k].match(INLINE_RESULT)
      const call = inline && this.toolCall([...block.slice(0, k), inline[1]], true)
      if (!call) continue
      this.addBlock({ ...call, toolResults: [toolResult([`  ⎿ \u00a0${inline[2]}`, ...block.slice(k + 1)])] })
      return end
    }

    this.addBlock(this.toolCall(block, RESULT.test(lines[end] ?? '')) ?? this.textBlock(block))
    return end
  }

  textBlock(block) {
    let body = unwrap(block, { hangs: this.hangs })
    const note = body.match(/\s·\ssummary$/)
    if (note) body = body.slice(0, note.index)
    return { blockType: note ? 'summary' : 'text', body }
  }

  toolCall(block, hasResult) {
    const first = block[0].slice(2).trimEnd()
    let name = first.match(TOOL)?.[1] ?? first.match(MCP_TOOL)?.[1]

    // The call itself may run over several lines, all indented further than
    // the block; anything at the block's own indentation is a note below it.
    let end = 1
    while (end < block.length && /^ {4}/.test(block[end])) end++
    const call = block.slice(0, end)
    const body = block.slice(end).map(l => l.slice(2).trimEnd()).join('\n').trim()

    if (!name && BARE_TOOL.test(first) && (hasResult || body)) {
      return { blockType: 'tool-call', header: first, name: first, body }
    }

    const cont = call.length > 1 ? Math.min(...call.slice(1).map(indentOf)) : 0
    const header = () => unwrap(call, { limit: LIMIT, indent: cont, prose: false })
    name ??= hasResult && header().endsWith(')') ? first.match(AGENT_LIKE)?.[1] : undefined
    if (!name) return null

    const joined = header()
    return { blockType: 'tool-call', header: joined, name, args: joined.slice(name.length), body }
  }

  readResult(i) {
    const column = textColumn(this.lines[i])
    const end = this.extent(i, j => indentOf(this.lines[j]) >= column)
    const result = toolResult(this.lines.slice(i, end))
    const event = this.events.at(-1)

    if (event?.type === 'assistant') {
      event.blocks.at(-1).toolResults.push(result)
    } else if (event?.type === 'user') {
      // Files brought in with a prompt are listed under it; anything else is
      // what a command printed, or what went wrong.
      if (event.kind !== 'shell' && /^((Read|Listed|Referenced|Loaded)\b|\[)/.test(result.text)) {
        const lines = this.lines.slice(i, end)
        lines[0] = '     ' + lines[0].replace(RESULT_PREFIX, '')
        event.fileRefs.push(unwrap(lines, { limit: LIMIT, indent: 5, prose: false }).trim().replace(/^\s+|\n\s*/g, ' '))
      } else {
        event.results.push(result)
      }
    } else {
      const text = [result.text, ...(result.output ?? [])].join(' ').replace(/\s+/g, ' ').trim()
      this.events.push({ type: 'notice', kind: 'notice', content: text })
    }
    return end
  }

  readActivity(i) {
    this.addBlock({ blockType: 'activity', header: this.lines[i].trim().replace(EXPAND_HINT, '') })
    return i + 1
  }

  readNotice(i) {
    const lines = this.lines
    const end = this.extent(i, (j, afterBlank) => !afterBlank && lines[j].startsWith('  ') && !this.startOf(j))
    // A notice is one paragraph, wrapped at whatever width suits its kind.
    const content = [lines[i].slice(2), ...lines.slice(i + 1, end)]
      .map(l => l.trim()).join(' ')
      .replace(EXPAND_HINT, '')
    const recap = RECAP.test(lines[i])
    this.events.push({
      type: 'notice',
      kind: recap ? 'recap' : 'notice',
      content: recap ? content.replace(/^recap: /, '') : content,
    })
    return end
  }

  /** Lines that fit no rule are kept as text. */
  readStray(i) {
    const lines = this.lines
    const end = this.extent(i, (j, afterBlank) => !afterBlank && !this.startOf(j))
    const body = lines.slice(i, end).map(l => l.trimEnd()).join('\n')
    this.addBlock({ blockType: 'text', body })
    return end
  }
}

export function parse(raw) {
  return new Parser(raw.replace(/^\uFEFF/, '').split(/\r?\n/)).parse()
}
