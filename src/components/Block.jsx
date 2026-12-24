// SolidJS component tree for the live interactive SPA and the full-featured export.
//
// This file is the reactive counterpart to render.js: both produce the same HTML
// structure with the same CSS class names, but here the output is a live Solid
// component tree rather than an HTML string.
//
// The duplication is intentional. The static export must produce zero-JS HTML with
// no hydration markers, which rules out renderToString(). The dynamic export reuses
// the string builder for session content and adds only a tiny vanilla switcher —
// theme switching is a single attribute swap that doesn't need a framework. Only
// the full-featured export uses these components directly, via the inlined production
// bundle re-rendering from embedded session JSON.
//
// Pure logic shared by both rendering paths is imported from where the string
// builder gets it: segmentText() from text.js, TURN_ICONS from render.js.

import { For, Show, Switch, Match, createMemo } from 'solid-js'
import { TURN_ICONS } from '../render.js'
import { segmentText } from '../text.js'

// ---------------------------------------------------------------------------
// Inline markup renderer
// Splits text on backtick spans (`code`) and renders them as <code> elements.
// Everything else is plain text. Used inside prose segments.
// ---------------------------------------------------------------------------

function InlineText(props) {
  const parts = createMemo(() => {
    const text = props.text || ''
    // Splitting with a capturing group keeps the matched text in the result array
    // at odd indices: ["before", "`code`", "after"]. Even indices are plain text;
    // odd indices are code spans (still wrapped in backticks, so slice(1,-1) strips them).
    return text.split(/(`[^`]+`)/g).map((part, i) => {
      if (i % 2 === 1) return { code: true, content: part.slice(1, -1) }
      return { code: false, content: part }
    })
  })

  return (
    <For each={parts()}>
      {part => part.code
        ? <code>{part.content}</code>
        : <span>{part.content}</span>
      }
    </For>
  )
}

// Renders each segment of segmentText() the way it needs to be laid out.
function RichText(props) {
  const segments = createMemo(() => segmentText(props.text || ''))

  return (
    <For each={segments()}>
      {seg => (
        <Switch fallback={<span class="inline-prose"><InlineText text={seg.content} /></span>}>
          <Match when={seg.type === 'fenced'}>
            <pre class="fenced-block">{seg.content}</pre>
          </Match>
          <Match when={seg.type === 'table'}>
            <pre class="text-table">{seg.content}</pre>
          </Match>
          <Match when={seg.type === 'quote'}>
            <blockquote class="text-quote">
              <span class="inline-prose"><InlineText text={seg.content} /></span>
            </blockquote>
          </Match>
        </Switch>
      )}
    </For>
  )
}

// ---------------------------------------------------------------------------
// Diff line renderer
// ---------------------------------------------------------------------------

function DiffLine(props) {
  const line = () => props.line
  return (
    <Show when={line().type !== 'gap'} fallback={<div class="diff-line gap">⋯</div>}>
      <div class={`diff-line ${line().type}`}>
        <span class="diff-line-num">{line().lineNum || ''}</span>
        <span class="diff-line-content">
          <span class="diff-type-char">{line().type === 'added' ? '+' : line().type === 'removed' ? '-' : ' '}</span>
          {line().content}
        </span>
      </div>
    </Show>
  )
}

function DiffBlock(props) {
  return (
    <div class="diff-block">
      <div class="diff-inner">
        <For each={props.lines}>
          {line => <DiffLine line={line} />}
        </For>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Tool result renderer
// Shows the ⎿ result: a label, what was printed, a diff, and what was left out.
// ---------------------------------------------------------------------------

function ToolResult(props) {
  const result = () => props.result
  return (
    <div class="tool-result">
      <Show
        when={result().output}
        fallback={<div class="tool-result-label"><span>{result().text}</span></div>}
      >
        {/* Output starts on the ⎿ line itself, so the two are one block of text. */}
        <pre class="tool-output">{[result().text, ...result().output].join('\n')}</pre>
      </Show>
      <Show when={result().diff}>
        <DiffBlock lines={result().diff} />
      </Show>
      <Show when={result().more}>
        <div class="tool-result-more">{result().more}</div>
      </Show>
    </div>
  )
}

function ToolResults(props) {
  return (
    <For each={props.results}>
      {result => <ToolResult result={result} />}
    </For>
  )
}

// ---------------------------------------------------------------------------
// Assistant block renderer (single ● block)
// A text message, a progress note, a tool call, or a folded run of tool calls.
// ---------------------------------------------------------------------------

function AssistantBlock(props) {
  const block = () => props.block
  const type = () => block().blockType
  const isToolCall = () => type() === 'tool-call'

  const Body = () => (
    <Show when={block().body}>
      <div class="block-text-body">
        <RichText text={block().body} />
      </div>
    </Show>
  )

  return (
    <div class={`assistant-block block-${isToolCall() ? 'tool' : type()}`}>
      <div class="turn-gutter">
        <span class={`turn-icon ${isToolCall() ? 'tool-icon' : ''}`}>●</span>
      </div>
      <div class="turn-body">
        <Switch fallback={<Body />}>
          <Match when={isToolCall()}>
            <div class="tool-header">
              <span class="tool-name">{block().name}</span>
              <span class="tool-args">{block().args}</span>
            </div>
            <Body />
          </Match>
          <Match when={type() === 'activity'}>
            <div class="activity-summary">{block().header}</div>
          </Match>
        </Switch>
        <ToolResults results={block().toolResults} />
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Event renderers (top-level session blocks)
// ---------------------------------------------------------------------------

export function HeaderBlock(props) {
  const meta = () => props.event.meta

  return (
    <div class="block-header-meta">
      <div class="header-brand-row">
        <span class="header-brand-mark">◆</span>
        <span class="header-brand-name">claude session</span>
        <div class="header-chips">
          <Show when={meta().model}>
            <span class="header-chip chip-model">{meta().model}</span>
          </Show>
          <Show when={meta().effort}>
            <span class="header-chip chip-version">{meta().effort} effort</span>
          </Show>
          <Show when={meta().plan}>
            <span class="header-chip chip-plan">{meta().plan}</span>
          </Show>
          <Show when={meta().version}>
            <span class="header-chip chip-version">v{meta().version}</span>
          </Show>
        </div>
      </div>
      <Show when={meta().user || meta().project}>
        <div class="header-identity-row">
          <Show when={meta().user}>
            <span class="header-identity-user">{meta().user}</span>
          </Show>
          <Show when={meta().user && meta().project}>
            <span class="header-identity-sep">·</span>
          </Show>
          <Show when={meta().project}>
            <span class="header-identity-project" title={meta().project}>
              {meta().project}
            </span>
          </Show>
        </div>
      </Show>
    </div>
  )
}

export function UserBlock(props) {
  const event = () => props.event
  return (
    <div class={`turn turn-user turn-${event().kind}`}>
      <div class="turn-gutter">
        <span class="turn-icon">{TURN_ICONS[event().kind]}</span>
      </div>
      <div class="turn-body">
        <div class="user-content">
          <RichText text={event().content} />
        </div>
        <Show when={event().fileRefs.length > 0}>
          <div class="user-filerefs">
            <For each={event().fileRefs}>
              {ref => <span class="user-fileref">{ref}</span>}
            </For>
          </div>
        </Show>
        <ToolResults results={event().results} />
      </div>
    </div>
  )
}

export function AssistantTurn(props) {
  return (
    <div class="turn turn-assistant">
      <For each={props.event.blocks}>
        {block => <AssistantBlock block={block} />}
      </For>
    </div>
  )
}

export function ThinkingBlock(props) {
  return (
    <div class="turn turn-thinking">
      <div class="turn-gutter" />
      <div class="turn-body">
        <span class="thinking-content">✻ {props.event.content}</span>
      </div>
    </div>
  )
}

// Something Claude Code said itself: a notice, or a recap of time spent away.
export function NoticeBlock(props) {
  return (
    <div class={`turn turn-notice turn-${props.event.kind}`}>
      <div class="turn-gutter">
        <span class="turn-icon">{props.event.kind === 'recap' ? '※' : '∷'}</span>
      </div>
      <div class="turn-body">{props.event.content}</div>
    </div>
  )
}
