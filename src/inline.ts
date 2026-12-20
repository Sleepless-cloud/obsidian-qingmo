import { EditorState, Text } from '@codemirror/state'
import { syntaxTree } from '@codemirror/language'

export type Style = { code?: boolean; bold?: boolean; italic?: boolean; color?: string; bg?: string }
export type Action = 'code' | 'bold' | 'italic' | 'color' | 'bg' | 'clear' | 'reset'
export type Span = { from: number; to: number }
export type Pair = Span & { start: number; end: number; style: Style; md: boolean }
export type Model = { line: ReturnType<Text['line']>; pairs: Pair[]; blocked: Span[]; extra: Span[] }
export const intersects = (a: Span, b: Span) => a.from < b.to && b.from < a.to
const equal = (a: Style, b: Style) =>
  a.code === b.code && a.bold === b.bold && a.italic === b.italic && a.color === b.color && a.bg === b.bg

// Only accept literal colors and theme variables. Never copy arbitrary CSS or attributes into the DOM.
function color(s: string) {
  const v = s.trim()
  return /^(?:#[0-9a-f]{3,8}|[a-z]+|(?:rgb|hsl)a?\([\d., %/+-]+\)|var\(--[\w-]+\))$/i.test(v) &&
    CSS.supports('color', v)
    ? v
    : undefined
}
function htmlStyle(name: string, attrs: string): Style | null {
  if (!attrs.trim()) {
    if (name === 'b' || name === 'strong') return { bold: true }
    if (name === 'i' || name === 'em') return { italic: true }
    if (name === 'code') return { code: true }
    if (name === 'mark') return { bg: 'var(--text-highlight-bg)' }
  }
  const m = /^\s*(color|style)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))\s*$/i.exec(attrs)
  if (!m) return null
  const value = m[2] ?? m[3] ?? m[4]
  if (m[1].toLowerCase() === 'color')
    return name === 'font' && color(value) ? { color: color(value) } : null
  const result: Style = {}
  for (const part of value.split(';').filter((p) => p.trim())) {
    const hit = /^\s*(color|background(?:-color)?)\s*:\s*(.+)$/i.exec(part)
    if (!hit || !color(hit[2])) return null
    result[hit[1].toLowerCase() === 'color' ? 'color' : 'bg'] = color(hit[2])
  }
  return Object.keys(result).length ? result : null
}

// Obsidian supplies the Markdown token boundaries, including escaped markers and code contexts.
export function parse(state: EditorState, number: number): Model {
  const line = state.doc.line(number),
    pairs: Pair[] = [],
    blocked: Span[] = [],
    extra: Span[] = []
  const starts = new Map<string, Span>(),
    htmlStarts = new Set<number>()
  const tokens: { from: number; to: number; name: string }[] = []
  syntaxTree(state).iterate({
    from: line.from,
    to: line.to,
    enter(node) {
      const { from, to, name } = node
      if (to <= line.from || from >= line.to || name === 'Document') return
      if (/HyperMD-(codeblock|frontmatter|math|table|hr)|hmd-(codeblock|frontmatter)/.test(name)) {
        blocked.push({ from, to })
        return false
      }
      if (
        /(?:^|_)(?:comment|math|url|link|hmd-internal-link|formatting-list|formatting-task|formatting-header|formatting-quote)(?:_|$)/.test(
          name,
        )
      ) {
        blocked.push({ from, to })
      }
      if (name.includes('hmd-html-begin') && !name.includes('comment')) htmlStarts.add(from)
      if (name.includes('formatting-')) tokens.push({ from, to, name })
    },
  })
  for (const { from, to, name } of tokens) {
    if (
      name.includes('formatting-header') &&
      to < line.to &&
      /^#{1,6}\s+$/.test(state.sliceDoc(from, to))
    )
      extra.push({ from, to })
    for (const kind of ['strong', 'em', 'strikethrough', 'highlight', 'code']) {
      if (!name.split('_').includes('formatting-' + kind)) continue
      if (kind === 'code' && !name.includes('inline-code')) continue
      if (name.includes('formatting-' + kind + '-end')) {
        const open = starts.get(kind)
        if (!open || open.to >= from) continue
        starts.delete(kind)
        if (kind === 'strong' || kind === 'em' || kind === 'code') {
          const existing = pairs.find((p) => p.from === open.from && p.to === to)
          const style: Style =
            kind === 'code' ? { code: true } : kind === 'strong' ? { bold: true } : { italic: true }
          if (existing) Object.assign(existing.style, style)
          else pairs.push({ from: open.from, start: open.to, end: from, to, style, md: true })
        } else {
          extra.push(open, { from, to })
          blocked.push(open, { from, to })
        }
      } else starts.set(kind, { from, to })
    }
  }
  const stack: { name: string; from: number; start: number; style: Style | null }[] = []
  if (line.text.includes('<'))
    for (const m of line.text.matchAll(/<(\/?)(font|span|mark|strong|em|b|i|code)\b([^<>]*)>/gi)) {
      const from = line.from + m.index!,
        to = from + m[0].length,
        name = m[2].toLowerCase()
      if (
        blocked.some((b) => b.from <= from && from < b.to) ||
        pairs.some((p) => p.style.code && p.start <= from && from < p.end)
      )
        continue
      if (!m[1]) {
        if (!stack.length && !htmlStarts.has(from)) continue
        stack.push({ name, from, start: to, style: htmlStyle(name, m[3]) })
      } else if (stack.length && stack[stack.length - 1].name === name) {
        const a = stack.pop()!
        if (a.style && a.start < from)
          pairs.push({ from: a.from, start: a.start, end: from, to, style: a.style, md: false })
        else blocked.push({ from: a.from, to })
      }
    }
  for (const a of stack) blocked.push({ from: a.from, to: line.to })
  pairs.sort((a, b) => a.from - b.from || b.to - a.to)
  return { line, pairs, blocked, extra }
}
export function wrappers(p: Pair): Span[] {
  return [
    { from: p.from, to: p.start },
    { from: p.end, to: p.to },
  ]
}
export function markers(m: Model): Span[] {
  const sorted = m.pairs.flatMap(wrappers).sort((a, b) => a.from - b.from)
  return sorted.filter((a, i) => !i || a.from !== sorted[i - 1].from || a.to !== sorted[i - 1].to)
}
export function styleAt(m: Model, pos: number): Style {
  const s: Style = {}
  for (const p of m.pairs) if (p.start <= pos && pos <= p.end) Object.assign(s, p.style)
  return s
}

type Run = { text: string; style: Style }
function runs(m: Model, from: number, to: number) {
  const edges = new Set([from, to])
  const tags = markers(m)
  for (const t of tags) for (const n of [t.from, t.to]) if (from < n && n < to) edges.add(n)
  const points = [...edges].sort((a, b) => a - b)
  const out: Run[] = []
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i]
    if (tags.some((t) => a >= t.from && b <= t.to)) continue
    out.push({
      text: m.line.text.slice(a - m.line.from, b - m.line.from),
      style: styleAt(m, (a + b) / 2),
    })
  }
  return out
}
const length = (rs: Run[]) => rs.reduce((n, r) => n + r.text.length, 0)
export function change(s: Style, kind: Action, value?: string, on = true): Style {
  const next = { ...s }
  if (kind === 'reset') return {}
  if (kind === 'clear') {
    delete next.color
    delete next.bg
  } else if (kind === 'bold' || kind === 'italic' || kind === 'code') {
    if (on) next[kind] = true
    else delete next[kind]
  } else if (value && color(value)) next[kind] = value
  else delete next[kind]
  return next
}
// Simple emphasis stays Markdown. For adjacent mixed styles, balanced HTML avoids ambiguous *** joins.
const wordEdge = (s: string) => !!s && !/[\s\p{P}\p{S}]/u.test(s)
function codeFence(text: string) {
  const n = Math.max(0, ...Array.from(text.matchAll(/`+/g), (m) => m[0].length))
  return '`'.repeat(n + 1)
}
function encode(rs: Run[], prev = '', next = '') {
  const merged: Run[] = []
  for (const r of rs) {
    if (!r.text) continue
    const last = merged[merged.length - 1]
    if (last && equal(last.style, r.style)) last.text += r.text
    else merged.push({ ...r })
  }
  let raw = '',
    vis = 0
  const positions: { from: number; to: number; vis: number }[] = []
  // Group runs by their outer style. A single pair of stars can span
  // ordinary text and any number of inline code fragments.
  const groups: Run[][] = []
  for (const r of merged) {
    const last = groups.at(-1)
    if (last && equal({ ...r.style, code: false }, { ...last[0].style, code: false })) last.push(r)
    else groups.push([r])
  }
  for (const [i, g] of groups.entries()) {
    const s = g[0].style,
      first = g[0],
      last = g[g.length - 1]
    const adjacent = [groups[i - 1], groups[i + 1]].some(
      (x) => x && (x[0].style.bold || x[0].style.italic),
    )
    const start = first.style.code ? '`' : first.text[0],
      end = last.style.code ? '`' : last.text.slice(-1)
    // CommonMark cannot open ** between a word and punctuation, or close it
    // between punctuation and a word. This includes Chinese and backticks.
    const unsafe =
      /\s/.test(start + end) ||
      (!wordEdge(start) && wordEdge(raw.slice(-1) || prev)) ||
      (!wordEdge(end) && wordEdge(groups[i + 1]?.[0].text[0] ?? next))
    const html = !!(s.color || s.bg || ((s.bold || s.italic) && (adjacent || unsafe)))
    let right = ''
    function wrap(a: string, b: string) {
      raw += a
      right = b + right
    }
    if (s.bold) wrap(html ? '<strong>' : '**', html ? '</strong>' : '**')
    if (s.italic) wrap(html ? '<em>' : '*', html ? '</em>' : '*')
    if (s.color) wrap('<font color="' + s.color + '">', '</font>')
    if (s.bg) wrap('<mark style="background:' + s.bg + '">', '</mark>')
    for (const r of g) {
      const fence = r.style.code ? codeFence(r.text) : ''
      const htmlCode = r.style.code && (html || /^`|`$/.test(r.text))
      raw += htmlCode ? '<code>' : fence
      positions.push({ from: raw.length, to: raw.length + r.text.length, vis })
      raw += r.text
      raw += htmlCode ? '</code>' : fence
      vis += r.text.length
    }
    raw += right
  }
  return {
    raw,
    at(n: number, right: boolean) {
      if (!positions.length) return 0
      const p =
        positions.find((p) => n < p.vis + p.to - p.from || (!right && n === p.vis + p.to - p.from)) ??
        positions[positions.length - 1]
      return p.from + n - p.vis
    },
  }
}
export type Patch = { from: number; to: number; insert: string; a: number; b: number }
function envelope(m: Model, from: number, to: number) {
  // Include entire wrappers touched by the change but leave the rest of the line byte-for-byte intact.
  for (const p of m.pairs)
    if (intersects(p, { from, to }) || (from === to && p.start <= from && from <= p.end)) {
      from = Math.min(from, p.from)
      to = Math.max(to, p.to)
    }
  return { from, to }
}
export function plan(m: Model, from: number, to: number, join = false) {
  const box = envelope(m, from, to)
  if (m.blocked.some((t) => intersects(t, box))) return null
  // Re-encode touching emphasis too, so adjacent selections merge into
  // **你好** rather than producing two colliding delimiter pairs.
  if (join) {
    for (const side of ['from', 'to'] as const) {
      const opposite = side === 'from' ? 'to' : 'from'
      const candidates = side === 'from' ? [...m.pairs].reverse() : m.pairs
      for (const p of candidates) {
        if (p[opposite] !== box[side] || !p.md) continue
        if (
          m.blocked.some((t) => intersects(t, p)) ||
          /[<>]/.test(m.line.text.slice(p.from - m.line.from, p.to - m.line.from))
        )
          break
        box[side] = p[side]
      }
    }
  }
  const before = runs(m, box.from, from),
    mid = runs(m, from, to),
    after = runs(m, to, box.to)
  const selected = mid.map((r) => r.text).join('')
  // Allow comparison operators inside code. Never turn literal HTML examples
  // into actual elements when a code run gets an HTML wrapper or is reset.
  if (
    [...before, ...mid, ...after].some((r) =>
      r.style.code ? /<[^\s=\d]/.test(r.text) || r.text.endsWith('<') : /[<>]/.test(r.text),
    )
  )
    return null
  function write(updated: Run[]): Patch {
    const e = encode(
      [...before, ...updated, ...after],
      m.line.text[box.from - m.line.from - 1],
      m.line.text[box.to - m.line.from],
    )
    const l = length(before),
      len = length(updated)
    const a = e.at(l, len > 0),
      b = len ? e.at(l + len, false) : a
    return { ...box, insert: e.raw, a: box.from + a, b: box.from + b }
  }
  function split(separator: string): Patch {
    const left = encode(before).raw,
      right = encode(after).raw
    const pos = box.from + left.length + separator.length
    return { ...box, insert: left + separator + right, a: pos, b: pos }
  }
  return { selected, mid, write, split }
}
