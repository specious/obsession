#!/usr/bin/env bun
// Run the real `claude` binary's /export on a saved session, headlessly.
//
// /export only exists in the interactive TUI, so this drives one in a
// pseudo-terminal. It exists so the parser can be checked against what the
// current Claude Code actually writes, for any session on disk, instead of
// against what it wrote when the parser was last touched.
//
// The session cannot be sent to a model: the TUI gets a throwaway config
// directory, a made-up API key and an API address that refuses connections, with
// other traffic turned off. The session file is copied first and the original is
// never opened for writing.
//
//   scripts/export-session.js <session.jsonl> <out.txt> [--tui default]
//   scripts/export-session.js --out-dir corpus ~/.claude/projects/<project>/*.jsonl
//
// With --out-dir every session is exported once per renderer, as
// <project>/<session id>.<tui>.txt, several at a time.
//
// Exports of real work are private. Keep them out of the repository; corpus/ is
// ignored by git for this purpose.

import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { parseArgs } from 'node:util'

const DEAD_API = 'http://127.0.0.1:9'
const FAKE_KEY = 'sk-ant-export-only-000000000000000000'
const ANSI = /\x1b\[[0-9;?>]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-_]/g

/** The directory the session ran in, as recorded inside it. */
function sessionCwd(path) {
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    try {
      const { cwd } = JSON.parse(line)
      if (cwd) return cwd
    } catch {}
  }
  return null
}

const projectDirName = cwd => cwd.replace(/[^A-Za-z0-9]/g, '-')

/** A config directory holding only this one session. */
function makeConfig(root, session, cwd, tui, settings) {
  const project = join(root, 'projects', projectDirName(cwd))
  mkdirSync(project, { recursive: true })
  cpSync(session, join(project, basename(session)))

  // Subagent transcripts and spilled tool results live beside the session.
  const sidecar = session.replace(/\.jsonl$/, '')
  if (existsSync(sidecar) && statSync(sidecar).isDirectory()) {
    cpSync(sidecar, join(project, basename(sidecar)), { recursive: true })
  }

  writeFileSync(join(root, '.claude.json'), JSON.stringify({
    hasCompletedOnboarding: true,
    theme: 'dark',
    numStartups: 20,
    customApiKeyResponses: { approved: [FAKE_KEY.slice(-20)], rejected: [] },
    // allowedTools: 1.0.x crashes without the list.
    projects: { [cwd]: { hasTrustDialogAccepted: true, hasCompletedProjectOnboarding: true, allowedTools: [] } },
  }))
  writeFileSync(join(root, 'settings.json'), JSON.stringify({
    theme: 'dark', disableAllHooks: true, autoCompactEnabled: false, tui, ...settings,
  }))
}

/**
 * Write `session`'s /export to `out`. Resolves to true if it was written.
 *
 * `tui` matters: the fullscreen renderer folds runs of tool calls into one
 * summary line, the default renderer prints each call with its result.
 */
export async function exportSession(session, out, {
  tui = 'fullscreen', cols = 80, rows = 50, settings = {}, cwd, claude = 'claude',
  quiet = 2000, settleTimeout = 30_000, timeout = 180_000, log, env = {},
} = {}) {
  session = resolve(session)
  out = resolve(out)
  mkdirSync(dirname(out), { recursive: true })
  out = join(realpathSync(dirname(out)), basename(out))
  const sid = basename(session, '.jsonl')
  const tmp = mkdtempSync(join(tmpdir(), 'cc-export-'))

  try {
    cwd ??= sessionCwd(session)
    if (!cwd || !existsSync(cwd)) {
      cwd = join(tmp, 'work')
      mkdirSync(cwd)
    }
    cwd = realpathSync(cwd)
    const config = join(tmp, 'config')
    mkdirSync(config)
    makeConfig(config, session, cwd, tui, settings)
    rmSync(out, { force: true })

    let output = ''
    let lastData = Date.now()
    const decoder = new TextDecoder()
    const proc = Bun.spawn([claude, '--resume', sid], {
      cwd,
      // A clean environment: inside a Claude Code session the inherited
      // CLAUDE* variables would change how the child behaves.
      env: {
        HOME: process.env.HOME,
        PATH: process.env.PATH,
        TERM: 'xterm-256color',
        LANG: 'en_US.UTF-8',
        CLAUDE_CONFIG_DIR: config,
        ANTHROPIC_BASE_URL: DEAD_API,
        ANTHROPIC_API_KEY: FAKE_KEY,
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
        CLAUDE_CODE_DISABLE_OFFICIAL_MARKETPLACE_AUTOINSTALL: '1',
        DISABLE_AUTOUPDATER: '1',
        ...env,
      },
      terminal: {
        cols,
        rows,
        data(_terminal, data) {
          output += decoder.decode(data, { stream: true })
          lastData = Date.now()
        },
      },
    })

    try {
      const start = Date.now()
      // The TUI has no "ready" signal; wait for it to stop drawing. It may never
      // stop: resuming a session with unfinished background work makes it call
      // the API, which refuses, and it retries behind a spinner.
      while (Date.now() - start < settleTimeout && !(output && Date.now() - lastData > quiet)) {
        await Bun.sleep(100)
      }
      // Stops such a turn, which would otherwise queue the command behind it.
      proc.terminal.write('\x1b')
      await Bun.sleep(1000)
      // Relative, because 2.0.x appends even an absolute path to the cwd.
      proc.terminal.write(`/export ${relative(cwd, out)}`)
      await Bun.sleep(800)
      proc.terminal.write('\r')

      let size = -1
      const sent = Date.now()
      while (Date.now() - sent < timeout) {
        await Bun.sleep(600)
        if (!existsSync(out)) continue
        const now = statSync(out).size
        if (now && now === size) break
        size = now
      }
    } finally {
      proc.kill('SIGKILL')
      await proc.exited
      proc.terminal.close()
      if (log) writeFileSync(log, output.replace(ANSI, ' '))
    }
    return existsSync(out)
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

/** Export many sessions, `jobs` at a time. Resolves to the outputs that failed. */
async function exportAll(sessions, outDir, tuis, jobs, options) {
  const queue = sessions.flatMap(session => tuis.map(tui => ({
    session,
    tui,
    out: join(outDir, basename(dirname(resolve(session))), `${basename(session, '.jsonl')}.${tui}.txt`),
  })))
  const total = queue.length
  const failed = []
  let done = 0

  await Promise.all(Array.from({ length: jobs }, async () => {
    for (let job; (job = queue.shift());) {
      mkdirSync(dirname(job.out), { recursive: true })
      const ok = await exportSession(job.session, job.out, { ...options, tui: job.tui })
        .catch(err => (console.error(err.message), false))
      if (!ok) failed.push(job.out)
      console.log(`[${++done}/${total}] ${ok ? 'ok  ' : 'FAIL'} ${job.out}`)
    }
  }))
  return failed
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      'out-dir': { type: 'string' },
      tui: { type: 'string' },
      jobs: { type: 'string', short: 'j', default: '6' },
      cols: { type: 'string', default: '80' },
      claude: { type: 'string', default: 'claude' },
      log: { type: 'string' },
    },
  })
  const options = { cols: Number(values.cols), claude: values.claude }
  const outDir = values['out-dir']
  const usage = 'usage: export-session.js <session.jsonl> <out.txt> [--tui default|fullscreen]\n' +
    '       export-session.js --out-dir <dir> <session.jsonl>... [--tui default|fullscreen|both]'

  if (outDir && positionals.length) {
    const tui = values.tui ?? 'both'
    const tuis = tui === 'both' ? ['fullscreen', 'default'] : [tui]
    const failed = await exportAll(positionals, outDir, tuis, Number(values.jobs), options)
    return failed.length ? 1 : 0
  }
  if (positionals.length !== 2 || values.tui === 'both') {
    console.error(usage)
    return 2
  }
  const ok = await exportSession(positionals[0], positionals[1], {
    ...options, tui: values.tui ?? 'fullscreen', log: values.log,
  })
  if (!ok) console.error('no export was written; rerun with --log')
  return ok ? 0 : 1
}

if (import.meta.main) process.exit(await main())
