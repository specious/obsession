#!/usr/bin/env bun
// Export every scenario with a real `claude` binary, into test/fixtures/exports.
//
//   bun test/fixtures/build.js                      the installed claude
//   bun test/fixtures/build.js --claude <binary>    another version
//
// Old versions are kept as separate fixtures: people keep their exports for a
// long time, and those have to keep opening. To add one, fetch the binary with
// `npm pack @anthropic-ai/claude-code-<os>-<arch>@<version>` and pass it here.

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { exportSession } from '../../scripts/export-session.js'
import { CWD } from './session.js'
import { SCENARIOS, makeScenario } from './scenarios.js'

const { values } = parseArgs({ options: { claude: { type: 'string', default: 'claude' }, only: { type: 'string' } } })

const version = Bun.spawnSync([values.claude, '--version']).stdout.toString().match(/\d+\.\d+\.\d+/)?.[0]
if (!version) throw new Error(`could not read the version of ${values.claude}`)

const outDir = join(import.meta.dir, 'exports', version)
const work = mkdtempSync(join(tmpdir(), 'fixtures-'))
mkdirSync(outDir, { recursive: true })
mkdirSync(CWD, { recursive: true })

// Claude Code picks the verb of "✻ Cooked for 1m 5s" at random. Pin it, so that
// a rebuild only changes what really changed.
function steady(path) {
  writeFileSync(path, readFileSync(path, 'utf8').replace(/^✻ \S+ for /gm, '✻ Cooked for '))
}

/** 2.0.x crashes on records and fields that did not exist yet. */
function forOldVersion(session) {
  if (!version.startsWith('2.0.') && !version.startsWith('1.')) return session
  session.records = session.records.filter(r => r.subtype !== 'turn_duration')
  for (const record of session.records) {
    if (record.toolUseResult?.originalFile === null) record.toolUseResult.originalFile = ''
  }
  return session
}

const names = values.only ? values.only.split(',') : Object.keys(SCENARIOS)
const jobs = names.flatMap(name => {
  const session = forOldVersion(makeScenario(name))
  const path = join(work, `${session.id}.jsonl`)
  session.save(path)
  return ['fullscreen', 'default'].map(tui => ({ path, out: join(outDir, `${name}.${tui}.txt`), tui }))
})

// Few at a time: older versions start slowly and give up under load.
let failed = 0
await Promise.all(Array.from({ length: 3 }, async () => {
  for (let job; (job = jobs.shift());) {
    // UTC, so the times printed do not depend on where the fixtures were built.
    const ok = await exportSession(job.path, job.out, { tui: job.tui, claude: values.claude, cwd: CWD, env: { TZ: 'UTC' } })
    if (ok) steady(job.out)
    else failed += 1
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${job.out}`)
  }
}))

rmSync(work, { recursive: true, force: true })
process.exit(failed ? 1 : 0)
