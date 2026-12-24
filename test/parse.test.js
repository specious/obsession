// The parser against real exports of made-up sessions (see fixtures/), made by
// every Claude Code version whose format differs.

import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { dropped } from '../scripts/coverage.js'
import { parse, width } from '../src/parse.js'
import { segmentText } from '../src/text.js'
import { LONG } from './fixtures/scenarios.js'

const EXPORTS = join(import.meta.dir, 'fixtures/exports')
const VERSIONS = readdirSync(EXPORTS).sort()
const TUIS = ['fullscreen', 'default']

// Versions are compared by number, so "2.1.358" > "2.1.99".
const since = (version, first) => version.localeCompare(first, undefined, { numeric: true }) >= 0

const read = (version, scenario, tui) => readFileSync(join(EXPORTS, version, `${scenario}.${tui}.txt`), 'utf8')
const load = (version, scenario, tui = 'default') => parse(read(version, scenario, tui))

const prompts = events => events.filter(e => e.type === 'user')
const blocks = (events, type) => events.flatMap(e => e.blocks ?? []).filter(b => !type || b.blockType === type)
const results = events => [...blocks(events).flatMap(b => b.toolResults), ...prompts(events).flatMap(e => e.results)]
const calls = (events, name) => blocks(events, 'tool-call').filter(b => b.name === name)

/** Versions before 2.1.275 print tabs, fences and blank lines differently. */
const squash = text => text.replace(/[ \t]+/g, ' ').replace(/\n+/g, '\n')

describe.each(VERSIONS)('Claude Code %s', version => {
  const old = !since(version, '2.1.0')

  test('no line of an export is lost', () => {
    for (const file of readdirSync(join(EXPORTS, version))) {
      const raw = readFileSync(join(EXPORTS, version, file), 'utf8')
      expect({ file, lost: dropped(raw, parse(raw)) }).toEqual({ file, lost: [] })
    }
  })

  test('the banner gives the version, model, plan and project', () => {
    const [header] = load(version, 'markdown')
    expect(header.meta).toMatchObject({ version, plan: 'API Usage Billing', project: '/private/tmp/obsession-demo' })
    expect(header.meta.model).toMatch(/Sonnet|claude-sonnet/)
    expect(header.meta.user).toBeUndefined()
  })

  test('wrapped paragraphs, list items and long words are rejoined', () => {
    for (const tui of TUIS) {
      const lines = blocks(load(version, 'markdown', tui), 'text')[0].body.split('\n').map(l => l.trim())
      expect(lines).toContain('- bullet one that is also very long so that we can see how the hanging indent behaves for wrapped bullet items')
      expect(lines).toContain('- nested bullet that is long enough to wrap, demonstrating the hanging indent of a nested list item')
      expect(lines).toContain('2. second item that is long enough to wrap around so the hanging indent of ordered list items is visible too')
      expect(lines).toContain('3. third')
      expect(lines.find(l => l.startsWith('supercali'))).toBe(`${'supercalifragilisticexpialidocious'.repeat(3)} and https://example.com/${'a'.repeat(83)}`)
      expect(lines.find(l => l.startsWith('Emoji'))).toBe(`Emoji 🎉 and CJK ${'漢字'.repeat(40)}.`)
      expect(lines.at(-1)).toBe(`A sentence that ends exactly where the wrap falls, to make sure a space moved to the next line is not kept as indentation: ${LONG}.`)
    }
  })

  test('lines the author broke stay broken', () => {
    const body = blocks(load(version, 'markdown'), 'text')[0].body
    expect(body).toContain('- --flag is not a new list, and neither is -shm\n')
    if (!old) expect(body).toContain('A second source line in the same paragraph.\nShort line.\nAnother short line.')
  })

  test('a prompt keeps its own lines, even ones that look like Claude Code drew them', () => {
    const [first] = prompts(load(version, 'prompts'))
    expect(squash(first.content)).toBe(squash('first line\nsecond line\n\nafter one blank\n\n\nafter two blanks\n indented four\n tab indented\n⏺ looks like a bullet\n❯ looks like a prompt\n⎿  looks like a result\n✻ Cooked for 1s\n∷ looks like a notice\n ⎿  indented result\n\nRan 2 shell commands (ctrl+o to expand)\n- [ ] task'))
  })

  test('a wrapped prompt is rejoined', () => {
    const contents = prompts(load(version, 'prompts')).map(e => e.content)
    expect(contents).toContain(`${'x'.repeat(200)} and then ${LONG}`)
    expect(contents).toContain('a paragraph typed by hand that is long enough to wrap at the edge of the terminal, so that it can be joined\nthen a short line\nthen another')
    expect(contents.find(c => c.includes('code in a prompt'))).toContain('\n    indented code that is extremely long and will have to be wrapped by the terminal because it is wide\n')
  })

  test('attachments, commands and their output belong to the prompt', () => {
    const turns = prompts(load(version, 'prompts'))
    const turn = start => turns.find(e => e.content.startsWith(start))
    expect(turn('look at this').fileRefs).toEqual(['[Image #1]'])
    expect(turn('read @src/app.js').fileRefs[0]).toMatch(/^Read src\/app\.js \(\d lines?\)$/)
    expect(turn('/model')).toMatchObject({ kind: 'command', content: '/model' })
    expect(turn('/model').results[0].text).toBe('Set model to Sonnet and saved as your default for new sessions')
    expect(turn('/my-skill')).toMatchObject({ kind: 'command', content: `/my-skill do the thing with ${LONG}` })
    expect(turn('ls -la')).toMatchObject({ kind: 'shell', content: 'ls -la /tmp | head' })
    expect(turn('ls -la').results[0].text).toBe('total 0')
  })

  test('tool calls keep their arguments, and their output and what was left out', () => {
    const events = load(version, 'tools')
    const bash = calls(events, 'Bash')
    const call = start => bash.find(b => b.args.startsWith(start))
    expect(call('(echo one').toolResults[0].text).toBe('one')
    expect(call('(seq 30').toolResults[0]).toMatchObject({ text: '1', output: ['2', '3'], more: '… +27 lines' })
    expect(call('(cd /tmp').args).toBe("(cd /tmp && python3 - <<'EOF'\nimport os…)")
    expect(call('(echo "(a)').args).toBe('(echo "(a) [b] {c}" && (cd x; ls)) || echo ")")')
    expect(call('(make').toolResults.map(r => r.text)).toEqual(['compiling', 'warning: something'])
    expect(calls(events, 'Web Search')[0].args).toBe('("how to wrap text in a terminal with a very long query string that will wrap")')
    expect(calls(events, 'Fetch')[0].toolResults[0].text).toBe('Received 12.1KB (200 OK)')
  })

  test('a header wrapped over two lines is one call', () => {
    const grep = calls(load(version, 'tools'), 'Bash').find(b => b.args.startsWith('(grep'))
    // Some versions fold it away as a search.
    if (grep) expect(grep.args).toBe('(grep -rn "a fairly long pattern that will wrap the header" ./src ./test ./docs --include=*.js --include=*.md | sort)')
  })

  test('edits come back as the lines of the diff', () => {
    for (const tui of TUIS) {
      const edit = calls(load(version, 'diffs', tui), 'Update')[0]
      const rows = edit.toolResults[0].diff.map(r => `${r.type}:${squash(r.content)}`)
      expect(rows).toEqual([
        'context:const a = 1',
        'context:',
        'removed:console.log(a)',
        'added:console.log(a + 1) // a very long comment that needs to wrap because it is too long for the export width',
        'added:-dash leading content',
        'context:--flag context line',
        expect.stringMatching(/^context: ?tabbed context$/),
        'context:',
        'gap:',
        'context:x',
        'removed:y',
        'added:z',
      ])
      const readme = calls(load(version, 'diffs', tui), 'Update')[1].toolResults[0].diff
      expect(readme.map(r => r.content)).toEqual(['- item', '- old - item', '- new - item', '123 not a line number', '+ plus context', LONG])
      expect(readme.map(r => r.lineNum)).toEqual(['98', '99', '99', '100', '101', '102'])
    }
  })

  if (since(version, '2.1.126')) {
    test('a new file is shown with its lines numbered', () => {
      const write = calls(load(version, 'diffs'), 'Write')[0].toolResults[0]
      // 2.1.200 leaves the first line out of its own preview, so go by number.
      const row = number => write.diff.find(r => r.lineNum === number).content
      expect(row('2')).toBe('function f() {')
      expect(row('3')).toBe("    return 'a long string literal that certainly goes past the eighty column width of the export ok'")
      expect(write.more).toMatch(/^… \+1\d lines$/)
    })

    test('folded runs of tool calls are kept as one line each', () => {
      const activity = blocks(load(version, 'groups', 'fullscreen'), 'activity').map(b => b.header)
      // Older versions print one character less of the hash.
      expect(activity).toContainEqual(expect.stringMatching(/^Committed abc1234?$/))
      expect(activity).toContain('Pushed to main')
      expect(activity).toContain('Rebased onto origin/main')
      expect(activity.length).toBeGreaterThanOrEqual(7)
    })
  }

  if (since(version, '2.1.352')) {
    test('progress notes, notices and recaps are told apart from replies', () => {
      for (const tui of TUIS) {
        const events = load(version, 'notices', tui)
        expect(blocks(events, 'summary').map(b => b.body)).toEqual([
          'Checking the foo.bar module before answering, because it matters a lot and this note is long enough that it has to wrap.',
          'A short note.',
          '§5.9 comes first.',
        ])
        expect(events.filter(e => e.type === 'notice').map(e => [e.kind, e.content])).toEqual([
          ['notice', 'New session. Claude can look up "Fix the parser" if you refer to it.'],
          ['notice', 'Usage limit reached · continuing automatically at 10pm · esc to cancel'],
          ['notice', 'Usage limit reset · Continuing automatically'],
          ['notice', 'API Error: Your computer went to sleep mid-response. The response above may be incomplete.'],
          ['recap', 'The goal is to test the recap line, which is long enough that it would need to be wrapped by the terminal renderer for sure.'],
        ])
      }
    })
  }

  if (!old) {
    test('files read again after compaction are listed under the command', () => {
      const compact = prompts(load(version, 'compaction')).find(e => e.content === '/compact')
      expect(compact.fileRefs).toEqual(['Read a/rather/deeply/nested/directory/with/a/very/long/name/indeed/README.md (74 lines)'])
    })
  }
})

describe('other forms of an export', () => {
  const sample = read(VERSIONS.at(-1), 'prompts', 'default')

  test('the bullet Claude Code uses outside macOS', () => {
    expect(parse(sample.replaceAll('⏺', '●')).length).toBe(parse(sample).length)
  })

  test('Windows line endings', () => {
    expect(parse(sample.replaceAll('\n', '\r\n'))).toEqual(parse(sample))
  })

  test('trailing spaces stripped by an editor', () => {
    const stripped = prompts(parse(sample.replace(/ +$/gm, '')))
    expect(stripped.length).toBe(prompts(parse(sample)).length)
    expect(stripped[1].content).toBe(prompts(parse(sample))[1].content)
  })

  test('a reply that mentions a hint keeps it', () => {
    const [, turn] = parse('  Claude Code v2.1.352\n\n⏺ Press (ctrl+o to expand) to see it, it says (ctrl+o to expand)\n')
    expect(turn.blocks[0].body).toBe('Press (ctrl+o to expand) to see it, it says (ctrl+o to expand)')
  })

  test('a file that is not an export has no events', () => {
    expect(parse('# Notes\n\nJust some text.\n')).toEqual([])
  })

  test('the older box banner, with a name and project', () => {
    const [header] = parse([
      '╭─── Claude Code v2.1.126 ─────────────╮',
      '│         Welcome back Ada!      │ Tips │',
      '│ Sonnet 4.6 · Claude Pro · Ada  │ /help │',
      '│          ~/c/project           │       │',
      '╰──────────────────────────────────╯',
      '',
      '❯ hi                                                                            ',
    ].join('\n'))
    expect(header.meta).toEqual({ version: '2.1.126', user: 'Ada', model: 'Sonnet 4.6', plan: 'Claude Pro', project: '~/c/project' })
  })

  test('an effort level in the banner', () => {
    const [header] = parse('  Claude Code v2.1.352\n  Opus 4.7 with xhigh effort · Claude Max\n  ~/x\n\n❯ hi\n')
    expect(header.meta).toMatchObject({ model: 'Opus 4.7', effort: 'xhigh', plan: 'Claude Max' })
  })
})

describe('layout helpers', () => {
  test('width counts columns as a terminal does', () => {
    expect(width('abc')).toBe(3)
    expect(width('漢字')).toBe(4)
    expect(width('🎉')).toBe(2)
    expect(width('é')).toBe(1)
    expect(width('⏺ ⎿')).toBe(3)
  })

  test('tables and quotes are set apart from prose', () => {
    expect(segmentText('Before\n\n┌───┐\n│ a │\n└───┘\n\n▎ quoted\n▎ more\nAfter')).toEqual([
      { type: 'prose', content: 'Before' },
      { type: 'table', content: '┌───┐\n│ a │\n└───┘' },
      { type: 'quote', content: 'quoted\nmore' },
      { type: 'prose', content: 'After' },
    ])
  })
})

test('fixtures exist for the versions whose format differs', () => {
  for (const version of ['2.0.76', '2.1.126', '2.1.352']) expect(existsSync(join(EXPORTS, version))).toBe(true)
})
