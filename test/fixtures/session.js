// Build synthetic Claude Code session files.
//
// Test fixtures must not contain anyone's real work, and need content chosen to
// stress the parser, so they are made here: a session is written in Claude
// Code's own .jsonl format, then the real `claude` binary exports it (see
// build.js). The text under test is Claude Code's, only the conversation is
// invented.
//
// The record shapes follow what 2.1.352 writes. Only the fields the renderer
// reads are filled in.

import { writeFileSync } from 'node:fs'

export const CWD = '/private/tmp/obsession-demo'

// A 1x1 transparent PNG, for image attachments.
export const PIXEL = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

// What marks a thinking block as narration, which /export prints: a protobuf
// field naming its kind, with none of the encrypted content a real one carries.
const NARRATION = 'CAQSEwoRCCQYAjgBQgluYXJyYXRpb24='

export class Session {
  constructor({ id, cwd = CWD, model = 'claude-sonnet-5-5' } = {}) {
    this.id = id
    this.cwd = cwd
    this.model = model
    this.records = []
    this.parent = null
    this.count = 0
    this.openMessage = null
    this.time = Date.UTC(2026, 0, 1, 17, 0, 0)
  }

  record(type, fields) {
    this.count += 1
    this.time += 2000
    const uuid = `00000000-0000-4000-8000-${String(this.count).padStart(12, '0')}`
    const record = {
      parentUuid: this.parent,
      isSidechain: false,
      type,
      uuid,
      timestamp: new Date(this.time).toISOString(),
      userType: 'external',
      entrypoint: 'cli',
      cwd: this.cwd,
      sessionId: this.id,
      version: '2.1.352',
      gitBranch: 'main',
      ...fields,
    }
    this.records.push(record)
    this.parent = uuid
    return record
  }

  user(content, fields = {}) {
    return this.record('user', { message: { role: 'user', content }, ...fields })
  }

  block(block, fields = {}) {
    const id = this.openMessage ?? `msg_${this.count}`
    this.openMessage = null
    return this.record('assistant', {
      message: {
        id,
        type: 'message',
        role: 'assistant',
        model: this.model,
        content: [block],
        stop_reason: block.type === 'tool_use' ? 'tool_use' : 'end_turn',
        stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      },
      requestId: `req_${id}`,
      ...fields,
    })
  }

  text(text, fields) {
    return this.block({ type: 'text', text }, fields)
  }

  /**
   * A thinking block that Claude Code shows as a progress note. It is only shown
   * when its API message goes on to call a tool, so the next block joins it.
   */
  note(thinking) {
    const record = this.block({ type: 'thinking', thinking: `${thinking}\n\n`, signature: NARRATION }, { thinkingDisplay: 'updates' })
    this.openMessage = record.message.id
    return record
  }

  /** A tool call and its result. `data` is the structured toolUseResult. */
  tool(name, input, result, data, { error = false } = {}) {
    const id = `toolu_${String(this.count).padStart(6, '0')}`
    const use = this.block({ type: 'tool_use', id, name, input })
    if (result === null) return use
    return this.user(
      [{ type: 'tool_result', tool_use_id: id, content: result, ...(error && { is_error: true }) }],
      { sourceToolAssistantUUID: use.uuid, ...(data !== undefined && { toolUseResult: data }) },
    )
  }

  bash(command, stdout = '', { stderr = '', description, exit = 0 } = {}) {
    const input = { command, ...(description && { description }) }
    if (exit) {
      const text = `Exit code ${exit}\n${stdout}${stderr}`
      return this.tool('Bash', input, text, `Error: ${text}`, { error: true })
    }
    return this.tool('Bash', input, stdout, {
      stdout, stderr, interrupted: false, isImage: false, noOutputExpected: false,
    })
  }

  read(path, content, { start = 1, total } = {}) {
    const lines = content.split('\n')
    return this.tool(
      'Read',
      { file_path: path },
      lines.map((line, i) => `${i + start}\t${line}\n`).join(''),
      { type: 'text', file: { filePath: path, content, numLines: lines.length, startLine: start, totalLines: total ?? lines.length } },
    )
  }

  write(path, content, { original, patch } = {}) {
    return this.tool('Write', { file_path: path, content }, `File created successfully at: ${path}`, {
      type: original === undefined ? 'create' : 'update',
      filePath: path,
      content,
      structuredPatch: patch ?? [],
      originalFile: original ?? null,
    })
  }

  edit(path, patch) {
    const lines = patch.flatMap(hunk => hunk.lines)
    const side = drop => lines.filter(l => l[0] !== drop).map(l => l.slice(1)).join('\n')
    return this.tool(
      'Edit',
      { file_path: path, old_string: side('+'), new_string: side('-') },
      `The file ${path} has been updated successfully.`,
      { filePath: path, oldString: side('+'), newString: side('-'), originalFile: null, structuredPatch: patch, userModified: false, replaceAll: false },
    )
  }

  system(subtype, fields = {}) {
    return this.record('system', { subtype, isMeta: false, ...fields })
  }

  /** The "✻ Cooked for 1m 5s" line that ends a turn. */
  turnEnd(durationMs = 65_000) {
    return this.system('turn_duration', { durationMs, messageCount: this.records.length })
  }

  save(path) {
    writeFileSync(path, this.records.map(r => JSON.stringify(r)).join('\n') + '\n')
  }
}
