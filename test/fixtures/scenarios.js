// Conversations made up to stress the parser, one per area of the export format.
//
// Each scenario fills a Session. After changing one, rebuild the exports with
// `bun run fixtures` and read the diff: it is Claude Code's rendering that
// changed, and the tests say whether the parser still follows it.

import { CWD, PIXEL, Session } from './session.js'

export const LONG = 'the quick brown fox jumps over the lazy dog and keeps on running until the sentence is much wider than any terminal'

function markdown(s) {
  s.user('show me every kind of markdown')
  s.text(`# Heading one

## Heading two with a really long title that will definitely need to wrap around the eighty column limit of the export

### Heading three

A paragraph with **bold**, *italic*, \`inline code\`, a [link](https://example.com/very/long/path/that/goes/on) and more. This paragraph is long enough that it must be wrapped by the renderer at some column width.
A second source line in the same paragraph.
Short line.
Another short line.

Options:
- bullet one that is also very long so that we can see how the hanging indent behaves for wrapped bullet items
- bullet two
  - nested bullet that is long enough to wrap, demonstrating the hanging indent of a nested list item
    - third level
- --flag is not a new list, and neither is -shm

1. first
2. second item that is long enough to wrap around so the hanging indent of ordered list items is visible too
3. third

> A blockquote line that is long enough to wrap so we see the quote bar on continuation lines in the export.
> Second quote line.

\`\`\`python
def hello(name):
    # a comment line that is very long, longer than eighty characters, so that we can see code wrapping
    return f"hi {name}"

print(hello("x"))
\`\`\`

\`\`\`\`markdown
\`\`\`js
nested
\`\`\`
\`\`\`\`

---

| Name | Description | Count |
|------|:-----------:|------:|
| alpha | A fairly long description cell that needs wrapping within the table column | 1 |
| beta | short | 12345 |

| Column one | Column two | Column three | Column four | Column five | Column six |
|---|---|---|---|---|---|
| a very long cell value here | another very long cell value here | more long text in this cell | and yet more long text | also long | final long cell |

supercalifragilisticexpialidocioussupercalifragilisticexpialidocioussupercalifragilisticexpialidocious and https://example.com/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa

Emoji 🎉 and CJK 漢字漢字漢字漢字漢字漢字漢字漢字漢字漢字漢字漢字漢字漢字漢字漢字漢字漢字漢字漢字漢字漢字漢字漢字漢字漢字漢字漢字漢字漢字漢字漢字漢字漢字漢字漢字漢字漢字漢字漢字.

A sentence that ends exactly where the wrap falls, to make sure a space moved to the next line is not kept as indentation: ${LONG}.`)
  s.turnEnd()
}

function prompts(s) {
  s.user('first line\nsecond line\n\nafter one blank\n\n\nafter two blanks\n    indented four\n\ttab indented\n⏺ looks like a bullet\n❯ looks like a prompt\n⎿  looks like a result\n✻ Cooked for 1s\n∷ looks like a notice\n  ⎿  indented result\n\nRan 2 shell commands (ctrl+o to expand)\n- [ ] task')
  s.text('Noted.')
  s.user(`${'x'.repeat(200)} and then ${LONG}`)
  s.text('Noted.')
  s.user(`\`\`\`\ncode in a prompt\n    indented code that is extremely long and will have to be wrapped by the terminal because it is wide\n\nafter a blank\n\`\`\`\ntrailing text`)
  s.text('Noted.')
  s.user('a paragraph typed by hand that is long enough to wrap at the edge of the terminal, so that it can be joined\nthen a short line\nthen another')
  s.text('Noted.')
  s.user([
    { type: 'text', text: 'look at this [Image #1]' },
    { type: 'image', source: { type: 'base64', media_type: 'image/png', data: PIXEL } },
  ], { imagePasteIds: [1] })
  s.text('A picture.')
  s.user('read @src/app.js please')
  s.record('attachment', {
    attachment: {
      type: 'file',
      filename: `${CWD}/src/app.js`,
      displayPath: 'src/app.js',
      content: { type: 'text', file: { filePath: `${CWD}/src/app.js`, content: 'const a = 1\n', numLines: 2, startLine: 1, totalLines: 2 } },
    },
  })
  s.text('Read it.')

  s.user('<bash-input>ls -la /tmp | head</bash-input>')
  s.user('<bash-stdout>total 0\ndrwxr-xr-x  2 me  wheel  64 Jan  1 12:00 .\n  an indented line\na line that is much longer than eighty columns aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa end</bash-stdout><bash-stderr></bash-stderr>')
  s.user('<bash-input>false && echo this command is long enough that the terminal has to wrap it onto a second line of output</bash-input>')
  s.user('<bash-stdout></bash-stdout><bash-stderr>oops an error</bash-stderr>')

  s.user('<command-name>/model</command-name>\n            <command-message>model</command-message>\n            <command-args></command-args>')
  s.user('<local-command-stdout>Set model to \u001b[1mSonnet\u001b[22m and saved as your default for new sessions</local-command-stdout>')
  s.user(`<command-message>my-skill</command-message>\n<command-name>/my-skill</command-name>\n<command-args>do the thing with ${LONG}</command-args>`)
  s.user('Base directory for this skill: /tmp/x', { isMeta: true })
  s.text('Ran the skill.')

  s.user([{ type: 'text', text: '[Request interrupted by user]' }])
  s.user('continue')
  s.tool('Bash', { command: 'sleep 100' }, "The user doesn't want to proceed with this tool use. The tool use was rejected (eg. if it was a file edit, the new_string was NOT written to the file). STOP what you are doing and wait for the user to tell you how to proceed.", 'User rejected tool use', { error: true })
  s.user([{ type: 'text', text: '[Request interrupted by user for tool use]' }])
  s.user('an interrupted turn is behind us')
  s.record('attachment', {
    attachment: { type: 'queued_command', prompt: 'and one more thing, typed while you were still working on the last request', commandMode: 'prompt', origin: { kind: 'human' } },
  })
  s.text('Both handled.')
  s.user('<task-notification>\n<task-id>abc</task-id>\n<status>completed</status>\n<summary>Background command "Run the very long test suite with a very long description that wraps" completed (exit code 0)</summary>\n</task-notification>', { origin: { kind: 'task-notification' }, promptSource: 'system' })
  s.text('Noted.')
  s.user('last one')
  s.turnEnd(3_723_000)
}

function tools(s) {
  s.user('use every tool')
  s.text("First I'll look around.")
  s.bash('ls -la', 'total 8\ndrwxr-xr-x  2 me  wheel  64 Jan  1 12:00 .', { description: 'List files' })
  s.bash('echo one', 'one')
  s.bash('true', '')
  s.text('Then more.')
  s.bash('seq 30', Array.from({ length: 30 }, (_, i) => i + 1).join('\n'))
  s.text('Errors.')
  s.bash('cat nope', 'cat: nope: No such file or directory\n', { exit: 1 })
  s.text('Long commands.')
  s.bash("cd /tmp && python3 - <<'EOF'\nimport os\nprint('a very long line of python code that goes beyond eighty columns of width')\nEOF", 'a\n0\n1\n2')
  s.text('Parentheses.')
  s.bash('echo "(a) [b] {c}" && (cd x; ls)) || echo ")"', `(a) [b] {c}\n\ttabbed\nline with trailing    \n\n\nblank lines above\n${'y'.repeat(200)}`)
  s.text('A command whose own text is long enough to wrap the header onto a second line.')
  s.bash(`grep -rn "a fairly long pattern that will wrap the header" ./src ./test ./docs --include=*.js --include=*.md | sort`, `src/a.js:1:\n  indented match\n${LONG}`)
  s.text('Stderr.')
  s.bash('make', 'compiling\n', { stderr: 'warning: something\n' })
  s.text('Reading.')
  s.read(`${CWD}/src/app.js`, 'const a = 1\n\nconsole.log(a)')
  s.read(`${CWD}/notes.txt`, 'note', { start: 10, total: 50 })
  s.text('Searching.')
  s.tool('Glob', { pattern: '**/*.js' }, `${CWD}/src/app.js`, { filenames: [`${CWD}/src/app.js`], durationMs: 3, numFiles: 1, truncated: false })
  s.tool('Grep', { pattern: 'console', path: CWD, output_mode: 'content' }, 'src/app.js:3:console.log(a)', { mode: 'content', numFiles: 0, filenames: [], content: 'src/app.js:3:console.log(a)', numLines: 1 })
  s.text('Web.')
  s.tool('WebSearch', { query: 'how to wrap text in a terminal with a very long query string that will wrap' }, 'Web search results', { query: 'q', results: [{ tool_use_id: 'x', content: [{ title: 'T', url: 'https://example.com' }] }, 'summary'], durationSeconds: 2.5 })
  s.tool('WebFetch', { url: 'https://example.com/docs/page', prompt: 'summarize' }, 'Summary text', { bytes: 12345, code: 200, codeText: 'OK', result: 'Summary text\nsecond line', durationMs: 1000, url: 'https://example.com/docs/page' })
  s.text('Agents.')
  s.tool('Agent', { description: 'Read the docs carefully', subagent_type: 'general-purpose', prompt: 'Read them.' }, [{ type: 'text', text: 'Report: all good.' }], { status: 'completed', prompt: 'Read them.', agentId: 'abc123', agentType: 'general-purpose', content: [{ type: 'text', text: 'Report: all good.' }], totalDurationMs: 36_000, totalTokens: 51_000, totalToolUseCount: 16, usage: { input_tokens: 1, output_tokens: 2 } })
  s.tool('Agent', { description: 'Background job', subagent_type: 'Explore', prompt: 'go', run_in_background: true }, 'Async agent launched', { status: 'async_launched', agentId: 'bg1', description: 'Background job', prompt: 'go', outputFile: '/tmp/o' })
  s.tool('SendMessage', { to: 'abc123', summary: 'Ask again', message: 'Please retry.', type: 'message', recipient: 'abc123', content: 'Please retry.' }, '{"success":true,"message":"sent"}', { success: true, message: 'sent' })
  s.text('Miscellaneous.')
  s.tool('Skill', { skill: 'code-review', args: 'high' }, 'Launching skill: code-review', { success: true, commandName: 'code-review' })
  s.tool('ToolSearch', { query: 'select:Monitor', max_results: 1 }, [{ type: 'tool_reference', tool_name: 'Monitor' }], { matches: ['Monitor'], query: 'select:Monitor', total_deferred_tools: 45 })
  s.tool('Monitor', { command: 'tail -f log', description: 'Watch the log for errors', timeout_ms: 1_800_000 }, 'Monitor started', { taskId: 'b1', timeoutMs: 1_800_000, persistent: false })
  s.tool('TaskStop', { task_id: 'b1' }, '{"message":"Successfully stopped task: b1 (tail -f log)","task_id":"b1"}', { message: 'Successfully stopped task: b1 (tail -f log)', task_id: 'b1', task_type: 'local_bash', command: 'tail -f log' })
  s.tool('PushNotification', { message: 'All done, come look.', status: 'proactive' }, 'Terminal notification sent.', { message: 'All done', pushSent: false, localSent: true, sentAt: '2026-01-01T00:00:00Z' })
  s.tool('Bash', { command: 'sleep 1000', run_in_background: true, description: 'Sleep in background' }, 'Command running in background with ID: x1.', { stdout: '', stderr: '', interrupted: false, isImage: false, backgroundTaskId: 'x1' })
  s.tool('bash', { command: 'ls' }, '<tool_use_error>Error: No such tool available: bash. Tool names are case-sensitive: call Bash instead.</tool_use_error>', 'Error: No such tool available: bash.', { error: true })
  s.text('Questions and plans.')
  const question = 'Which approach should we take for the parser, given that there are several options to weigh?'
  s.tool('AskUserQuestion', { questions: [
    { question, header: 'Approach', multiSelect: false, options: [{ label: 'Rewrite it', description: 'fresh' }, { label: 'Patch it', description: 'small' }] },
    { question: 'Which formats?', header: 'Formats', multiSelect: true, options: [{ label: 'A', description: 'a' }, { label: 'B', description: 'b' }] },
  ] }, `Your questions have been answered: "${question}"="Rewrite it", "Which formats?"="A, B".`, { questions: [{ question, header: 'Approach', options: [], multiSelect: false }, { question: 'Which formats?', header: 'Formats', options: [], multiSelect: true }], answers: { [question]: 'Rewrite it', 'Which formats?': 'A, B' }, annotations: {} })
  s.tool('EnterPlanMode', {}, 'Entered plan mode.', { message: 'Entered plan mode.' })
  const plan = '# The plan\n\n1. Do one thing\n2. Do the other thing which is described at length so that it has to wrap around the edge\n\n```sh\nmake all\n```'
  s.tool('ExitPlanMode', { plan }, 'User has approved your plan. You can now start coding.', { plan, isAgent: false, filePath: '/tmp/plan.md' })
  s.tool('ExitPlanMode', { plan }, "The user doesn't want to proceed with this tool use. To tell you how to proceed, the user said:\nchange step two", 'Error: rejected', { error: true })
  s.text('Tasks.')
  s.tool('TaskCreate', { subject: 'Write the parser', description: 'd', activeForm: 'Writing' }, 'Task #1 created successfully: Write the parser', { task: { id: '1', subject: 'Write the parser' } })
  s.tool('TaskUpdate', { taskId: '1', status: 'completed' }, 'Updated task #1 status', { success: true, taskId: '1', updatedFields: ['status'] })
  const todos = [{ content: 'one', status: 'completed', activeForm: 'x' }, { content: 'two is in progress', status: 'in_progress', activeForm: 'y' }, { content: 'three', status: 'pending', activeForm: 'z' }]
  s.tool('TodoWrite', { todos }, 'Todos updated', { oldTodos: [], newTodos: todos })
  s.text('MCP.')
  s.tool('mcp__Claude_Browser__computer', { action: 'screenshot', tabId: '1' }, [{ type: 'text', text: 'ok' }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: PIXEL } }])
  s.tool('mcp__ccd_session__mark_chapter', { title: 'Setup' }, [{ type: 'text', text: 'marked' }])
  s.tool('NotebookEdit', { notebook_path: `${CWD}/n.ipynb`, new_source: 'print(1)', cell_id: 'c1', edit_mode: 'replace' }, 'Updated cell c1', { new_source: 'print(1)', cell_type: 'code', language: 'python', edit_mode: 'replace', notebook_path: `${CWD}/n.ipynb`, cell_id: 'c1' })
  s.tool('SendUserFile', { files: [`${CWD}/out.png`], caption: 'Here it is', status: 'normal' }, '1 file delivered to user.', { files: [{ path: `${CWD}/out.png`, size: 1234, isImage: true }], caption: 'Here it is' })
  s.text('All done.')
  s.turnEnd()
}

function diffs(s) {
  s.user('write and edit some files')
  s.text('A new file.')
  s.write(`${CWD}/src/new.js`, [
    '// header',
    'function f() {',
    "    return 'a long string literal that certainly goes past the eighty column width of the export ok'",
    '}',
    '',
    '\tconst tab = 1',
    "const unicode = 'café — 漢字 🎉'",
    ...Array.from({ length: 20 }, (_, i) => `// line ${i}`),
  ].join('\n'))
  s.text('A short file.')
  s.write(`${CWD}/a.txt`, 'one\ntwo\nthree\n')
  s.text('An overwrite.')
  s.write(`${CWD}/src/old.js`, 'new line\nsame\n', {
    original: 'old line\nsame\n',
    patch: [{ oldStart: 1, oldLines: 2, newStart: 1, newLines: 2, lines: ['-old line', '+new line', ' same'] }],
  })
  s.text('Edits.')
  s.edit(`${CWD}/src/app.js`, [
    { oldStart: 1, oldLines: 7, newStart: 1, newLines: 8, lines: [
      ' const a = 1', ' ', '-console.log(a)',
      '+console.log(a + 1) // a very long comment that needs to wrap because it is too long for the export width',
      '+-dash leading content', ' --flag context line', ' \ttabbed context', ' ',
    ] },
    { oldStart: 100, oldLines: 3, newStart: 101, newLines: 3, lines: [' x', '-y', '+z'] },
  ])
  s.edit(`${CWD}/README.md`, [{ oldStart: 98, oldLines: 4, newStart: 98, newLines: 4, lines: [
    ' - item', '-- old - item', '+- new - item', ' 123 not a line number', ' + plus context',
    ` ${LONG}`,
  ] }])
  s.tool('Edit', { file_path: `${CWD}/a`, old_string: 'q', new_string: 'r' }, '<tool_use_error>String to replace not found in file.\nString: q</tool_use_error>', 'Error: String to replace not found in file.\nString: q', { error: true })
  s.text('Done.')
  s.turnEnd()
}

function groups(s) {
  // Runs of quiet tools, which the fullscreen renderer folds into one line.
  const commit = 'abc1234'
  s.user('do a lot of quiet things')
  s.tool('Grep', { pattern: 'x', path: CWD }, 'No files found', { mode: 'files_with_matches', numFiles: 0, filenames: [] })
  s.read(`${CWD}/a.js`, 'a')
  s.bash('ls src', 'a.js')
  s.bash('echo hi', 'hi')
  s.text('Committing:')
  s.bash('git commit -am "Fix it"', `[main ${commit}] Fix it\n 1 file changed, 1 insertion(+)`)
  s.text('Pushing:')
  s.bash('git push', 'To github.com:x/y.git\n   1111111..abc1234  main -> main')
  s.text('Rebasing:')
  s.bash('git rebase origin/main', 'Successfully rebased and updated refs/heads/main.')
  s.text('A pull request:')
  s.bash('gh pr create --fill', 'https://github.com/x/y/pull/12')
  s.text('All at once:')
  s.bash('git commit -am two && git push', `[main ${commit}] two\n 1 file changed\nTo github.com:x/y.git\n   abc1234..def5678  main -> main`)
  s.bash('cat a.js b.js', 'a\nb')
  s.read(`${CWD}/b.js`, 'b')
  s.text('Servers:')
  s.tool('mcp__claude_ai_Google_Drive__search_files', { query: 'x' }, [{ type: 'text', text: 'none' }])
  s.tool('mcp__claude_ai_Google_Drive__search_files', { query: 'y' }, [{ type: 'text', text: 'none' }])
  s.text('Memory:')
  s.read(`/Users/me/.claude/projects/-private-tmp-obsession-demo/memory/MEMORY.md`, '- x')
  s.text('Done.')
  s.turnEnd()
}

function notices(s) {
  s.user('<command-name>/clear</command-name>\n            <command-message>clear</command-message>\n            <command-args></command-args>')
  s.system('local_command', { content: '<local-command-stdout></local-command-stdout>', level: 'info' })
  s.system('informational', { content: 'New session. Claude can look up "Fix the parser" if you refer to it.', level: 'notice' })
  s.user('go')
  s.note('Checking the `foo.bar` module before answering, because it matters a lot and this note is long enough that it has to wrap.')
  s.bash('true', '')
  s.text('Looking.')
  s.note('A short note.')
  s.bash('false', '', { exit: 1 })
  s.note('§5.9 comes first.')
  s.bash('echo three', 'three')
  s.text('Done.')
  s.record('attachment', { attachment: { type: 'hook_system_message', content: 'Tip: run the reviewer before you push.', hookName: 'PostToolUse:Bash', toolUseID: 'toolu_1' } })
  s.turnEnd(2000)
  s.user('again')
  s.block({ type: 'text', text: "You've hit your weekly limit · resets 10pm (UTC)" }, { isApiErrorMessage: true, error: 'rate_limit', apiError: 'usage_limit_reached', apiErrorStatus: 429 })
  s.system('informational', { content: 'Usage limit reached · continuing automatically at 10pm · esc to cancel', level: 'notice' })
  s.system('informational', { content: 'Usage limit reset · Continuing automatically', level: 'notice' })
  s.block({ type: 'text', text: 'API Error: Your computer went to sleep mid-response. The response above may be incomplete.' }, { isApiErrorMessage: true, error: 'server_error', apiError: 'computer_slept', truncatedAfterOutput: true })
  s.user('continue')
  s.text('Continuing.')
  s.system('away_summary', { content: 'The goal is to test the recap line, which is long enough that it would need to be wrapped by the terminal renderer for sure.' })
  s.user('back')
  s.text('Welcome back.')
  s.turnEnd(130_000)
}

function compaction(s) {
  s.user('a long conversation')
  s.text('Indeed it is.')
  const last = s.turnEnd(9000)
  s.parent = null
  s.system('compact_boundary', { content: 'Conversation compacted', level: 'info', logicalParentUuid: last.uuid, compactMetadata: { trigger: 'manual', preTokens: 977_000, postTokens: 20_000 } })
  s.user('This session is being continued from a previous conversation that ran out of context. The summary below covers the earlier portion of the conversation.\n\nSummary: long.', { isCompactSummary: true, isVisibleInTranscriptOnly: true })
  s.user('<local-command-caveat>Caveat</local-command-caveat>', { isMeta: true })
  s.user('<command-name>/compact</command-name>\n            <command-message>compact</command-message>\n            <command-args></command-args>')
  s.user('<local-command-stdout>Compacted </local-command-stdout>')
  s.record('attachment', {
    attachment: {
      type: 'file',
      filename: `${CWD}/a/rather/deeply/nested/directory/with/a/very/long/name/indeed/README.md`,
      displayPath: 'a/rather/deeply/nested/directory/with/a/very/long/name/indeed/README.md',
      content: { type: 'text', file: { filePath: `${CWD}/README.md`, content: 'x', numLines: 74, startLine: 1, totalLines: 74 } },
    },
  })
  s.user('carry on')
  s.text('Carrying on.')
}

export const SCENARIOS = { markdown, prompts, tools, diffs, groups, notices, compaction }

/** Each scenario has a fixed session id, so rebuilding changes nothing else. */
export function makeScenario(name) {
  const index = Object.keys(SCENARIOS).indexOf(name)
  const session = new Session({ id: `00000000-0000-4000-9000-${String(index + 1).padStart(12, '0')}` })
  SCENARIOS[name](session)
  return session
}
