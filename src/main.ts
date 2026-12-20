import {
  App,
  type Editor,
  type Hotkey,
  type MarkdownFileInfo,
  MarkdownView,
  Notice,
  Platform,
  Plugin,
  PluginSettingTab,
  Setting,
  editorLivePreviewField,
  editorInfoField,
  setIcon,
  setTooltip,
  WorkspaceLeaf,
} from 'obsidian'
import { EditorState, Prec, Transaction, findClusterBreak, Range, Annotation } from '@codemirror/state'
import { Decoration, DecorationSet, EditorView, ViewPlugin, ViewUpdate } from '@codemirror/view'
import { syntaxTree } from '@codemirror/language'
import { handleHeadingStart, setHeading } from './headings'
import {
  Action,
  Style,
  Patch,
  change,
  parse,
  markers,
  wrappers,
  styleAt,
  plan,
  intersects,
} from './inline'

// These runtime hooks are optional. Fall back to native editing when unavailable.
type EditorCommand = {
  editorCallback?: (editor: Editor, ctx: MarkdownView | MarkdownFileInfo) => unknown
}
type DesktopApp = App & {
  hotkeyManager?: {
    getHotkeys?(id: string): Hotkey[] | undefined
    getDefaultHotkeys?(id: string): Hotkey[] | undefined
  }
  commands?: { commands?: Partial<Record<string, EditorCommand>> }
}
function editorView(editor?: Editor | null) {
  return (editor as (Editor & { cm?: EditorView }) | undefined)?.cm
}

const bindings: Record<string, string> = { code: 'E', palette: 'K', color: 'L', clear: 'X', reset: 'Y' }
const native: Record<string, string> = {
  bold: 'editor:toggle-bold',
  italic: 'editor:toggle-italics',
  code: 'editor:toggle-code',
}
const ours = Annotation.define<boolean>()
const palette = [
  ['朱红', '#e5484d'],
  ['橙色', '#e87924'],
  ['金色', '#c08a12'],
  ['绿色', '#29a269'],
  ['青色', '#0e9f9a'],
  ['蓝色', '#3685ed'],
  ['靛蓝', '#686afa'],
  ['紫色', '#a059dc'],
  ['玫红', '#d84b94'],
  ['灰色', '#888c96'],
]
function pure(state: EditorState) {
  const info = state.field(editorInfoField, false)
  return !!state.field(editorLivePreviewField, false) && info instanceof MarkdownView
}
// Live Preview mounts its HTML widget asynchronously after the caret leaves.
// A mark hides only the raw tag text and yields to the native replacement widget.
const hiddenTag = Decoration.mark({
  class: 'qm-hidden-tag',
  attributes: { style: 'display:none !important' },
})
const replacedTag = Decoration.replace({})
function render(view: EditorView) {
  const s = view.state
  if (!pure(s)) return Decoration.none
  const out: Range<Decoration>[] = [],
    seen = new Set<number>()
  for (const range of view.visibleRanges) {
    const last = s.doc.lineAt(range.to).number
    for (let i = s.doc.lineAt(range.from).number; i <= last; i++) {
      if (seen.has(i)) continue
      seen.add(i)
      const line = s.doc.line(i)
      if (!/[#*_~<`=]/.test(line.text)) continue
      const m = parse(s, i)
      for (const h of m.extra) out.push(replacedTag.range(h.from, h.to))
      // Keep true replacements for editing, including nested tags inside an active wrapper.
      let activeEnd = -1
      for (const p of m.pairs) {
        if (!p.md && s.selection.ranges.some((r) => r.from <= p.to && p.from <= r.to))
          activeEnd = Math.max(activeEnd, p.to)
        const tag = p.md || p.to <= activeEnd ? replacedTag : hiddenTag
        for (const h of wrappers(p)) out.push(tag.range(h.from, h.to))
        if (p.md) continue
        const t = p.style
        const css = [
          t.bold ? 'font-weight:var(--bold-weight,700)' : '',
          t.italic ? 'font-style:italic' : '',
          t.color ? 'color:' + t.color + ' !important' : '',
          t.bg ? 'background-color:' + t.bg : '',
        ]
          .filter(Boolean)
          .join(';')
        out.push(
          Decoration.mark({
            class: t.code ? 'qm-run cm-inline-code' : 'qm-run',
            attributes: { style: css },
          }).range(p.start, p.end),
        )
      }
    }
  }
  return Decoration.set(out, true)
}
function commit(v: EditorView, ps: Patch[], empty = false) {
  if (!ps.length) return
  const first = ps[0],
    last = ps[ps.length - 1]
  const off = ps.slice(0, -1).reduce((n, p) => n + p.insert.length - (p.to - p.from), 0)
  const reverse = v.state.selection.main.anchor > v.state.selection.main.head
  const a = first.a,
    b = last.b + off
  v.dispatch({
    changes: ps,
    selection: empty ? { anchor: b } : { anchor: reverse ? b : a, head: reverse ? a : b },
    annotations: [ours.of(true), Transaction.userEvent.of('input.qingmo')],
    scrollIntoView: true,
  })
}
function activeStyle(s: EditorState) {
  const r = s.selection.main,
    m = parse(s, s.doc.lineAt(r.from).number)
  return (
    (r.empty ? null : plan(m, r.from, Math.min(r.to, m.line.to))?.mid[0]?.style) ?? styleAt(m, r.from)
  )
}
function selectedParts(s: EditorState) {
  let { from, to } = s.selection.main
  const first = s.doc.lineAt(from).number,
    end = s.doc.lineAt(to).number
  const parts: NonNullable<ReturnType<typeof plan>>[] = []
  for (let i = first; i <= end; i++) {
    const m = parse(s, i),
      l = m.line
    let a = Math.max(from, l.from),
      b = Math.min(to, l.to)
    if (a === l.from) {
      const prefix = /^(\s*(?:(?:>\s*)*(?:#{1,6}\s+|(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)?))/.exec(
        l.text,
      )
      a += prefix?.[0].length ?? 0
    }
    if (b <= a) continue
    const part = plan(m, a, b, true)
    if (!part) return null
    if (part.selected) parts.push(part)
  }
  return parts
}
function canEdit(v: EditorView) {
  return !v.state.readOnly && v.state.selection.ranges.length === 1 && pure(v.state)
}

class Surface {
  deco: DecorationSet
  get atomic() {
    return this.deco.update({ filter: (_a, _b, d) => d === replacedTag })
  }
  pending: Style | null = null
  bar: HTMLElement | null = null
  private picking = false
  private timer = 0
  get colors() {
    return this.picking
  }
  set colors(on: boolean) {
    if (on === this.picking) return
    this.picking = on
    const win = this.doc().defaultView!
    win.clearTimeout(this.timer)
    if (on && !this.plugin.settings.toolbar) {
      this.timer = win.setTimeout(() => {
        this.colors = false
      }, 5000)
    }
    this.plugin.updateBadge()
  }
  frame = 0
  private composing: { from: number; style: Style } | null = null
  constructor(
    readonly v: EditorView,
    readonly plugin: Qingmo,
  ) {
    this.deco = plugin.settings.clean ? render(v) : Decoration.none
    plugin.views.set(v, this)
  }
  update(u: ViewUpdate) {
    if (
      u.selectionSet ||
      u.docChanged ||
      u.viewportChanged ||
      u.startState.field(editorLivePreviewField, false) !==
        u.state.field(editorLivePreviewField, false) ||
      syntaxTree(u.state) !== syntaxTree(u.startState)
    )
      this.deco = this.plugin.settings.clean ? render(u.view) : Decoration.none
    if (u.focusChanged && !u.view.hasFocus) this.colors = false
    if (u.selectionSet || u.docChanged) {
      this.colors = false
      if (!this.composing) this.pending = null
    }
    if (u.docChanged || u.selectionSet || u.focusChanged || u.viewportChanged || u.geometryChanged)
      this.schedule()
  }
  doc() {
    return this.v.dom.ownerDocument
  }
  schedule() {
    const win = this.doc().defaultView!
    if (!this.frame)
      this.frame = win.requestAnimationFrame(() => {
        this.frame = 0
        this.paintBar()
      })
  }
  hide() {
    this.bar?.remove()
    this.bar = null
  }
  destroy() {
    this.colors = false
    this.hide()
    this.doc().defaultView!.cancelAnimationFrame(this.frame)
    this.plugin.views.delete(this.v)
  }
  action(kind: Action, value?: string) {
    const v = this.v,
      s = v.state
    if (!canEdit(v)) return
    const r = s.selection.main
    if (value && kind === 'color' && value !== this.plugin.settings.color) {
      this.plugin.settings.color = value
      void this.plugin.saveData(this.plugin.settings)
    }
    this.colors = false
    if (r.empty) {
      const m = parse(s, s.doc.lineAt(r.from).number)
      const target = [...m.pairs]
        .reverse()
        .find(
          (p) =>
            p.start <= r.from &&
            p.end >= r.from &&
            (kind === 'reset' ||
              (kind === 'clear' && (p.style.color || p.style.bg)) ||
              (kind === 'color' && p.style.color) ||
              (kind === 'bg' && p.style.bg)),
        )
      if (target) {
        const p = plan(m, target.start, target.end)
        if (!p) return
        const result = p.write(p.mid.map((x) => ({ ...x, style: change(x.style, kind, value) })))
        const offset = plan(m, target.start, r.from)?.selected.length ?? 0
        result.b = Math.min(result.b, result.a + offset)
        commit(v, [result], true)
      } else if (kind !== 'clear' && kind !== 'reset') {
        const st = this.pending ?? styleAt(m, r.from)
        this.pending = change(st, kind, value, !st[kind])
        if (kind === 'color' && value === st.color) delete this.pending.color
      } else this.pending = null
      this.schedule()
    } else {
      const parts = selectedParts(s)
      if (!parts?.length) {
        new Notice('请选择正文或行内代码，避开链接、公式、代码块和批注标记。')
        return
      }
      if (
        (kind === 'clear' || kind === 'reset') &&
        parts.every((p) =>
          p.mid.every(
            (x) =>
              !x.style.color &&
              !x.style.bg &&
              (kind === 'clear' || (!x.style.bold && !x.style.italic && !x.style.code)),
          ),
        )
      )
        return
      const on =
        (kind !== 'bold' && kind !== 'italic' && kind !== 'code') ||
        !parts.every((p) => p.mid.every((x) => x.style[kind]))
      const ps = parts.map((p) =>
        p.write(p.mid.map((x) => ({ ...x, style: change(x.style, kind, value, on) }))),
      )
      commit(v, ps)
    }
    v.focus()
  }
  startIME() {
    if (this.pending && this.v.state.selection.main.empty)
      this.composing = { from: this.v.state.selection.main.from, style: this.pending }
  }
  endIME() {
    const c = this.composing
    if (!c) return
    this.composing = null
    this.pending = null
    const v = this.v
    this.doc().defaultView!.setTimeout(() => {
      if (!this.plugin.views.has(v) || !canEdit(v) || !v.hasFocus) return
      const s = v.state,
        r = s.selection.main
      if (r.empty && r.from > c.from && s.doc.lineAt(c.from).number === s.doc.lineAt(r.from).number) {
        const p = plan(parse(s, s.doc.lineAt(c.from).number), c.from, r.from, true)
        if (p?.selected) commit(v, [p.write([{ text: p.selected, style: c.style }])], true)
      }
    }, 0)
  }
  edit(tr: Transaction) {
    if (
      tr.annotation(ours) ||
      !tr.docChanged ||
      !canEdit(this.v) ||
      this.composing ||
      this.v.composing ||
      tr.startState !== this.v.state ||
      tr.isUserEvent('undo') ||
      tr.isUserEvent('redo')
    )
      return tr
    const s = tr.startState,
      sel = s.selection.main
    let count = 0,
      a = 0,
      b = 0,
      text = ''
    tr.changes.iterChanges((x, y, _f, _t, t) => {
      count++
      a = x
      b = y
      text = t.toString()
    })
    if (count !== 1 || s.doc.lineAt(a).number !== s.doc.lineAt(b).number) return tr
    const newline = text.includes('\n')
    if (
      !tr.isUserEvent('input') &&
      !tr.isUserEvent('delete') &&
      !(newline && a === b && a === sel.from && sel.empty)
    )
      return tr
    const whitespace = /^\s+$/.test(text)
    if (!this.pending && a === b && !whitespace && !newline) return tr
    const m = parse(s, s.doc.lineAt(a).number)
    const tags = markers(m)
    const del = tr.isUserEvent('delete')
    if (newline) {
      if (!m.pairs.some((p) => (p.start <= a && a <= p.end) || (p.start <= b && b <= p.end))) return tr
      const split = plan(m, a, b)?.split(text)
      if (!split) return tr
      return {
        changes: split,
        selection: { anchor: split.b },
        scrollIntoView: true,
        userEvent: 'input',
        annotations: ours.of(true),
      }
    }
    const edgeSpace = whitespace && m.pairs.some((p) => p.md && (p.start === a || p.end === b))
    if (del && sel.empty && tags.some((t) => intersects(t, { from: a, to: b }))) {
      const back = tr.isUserEvent('delete.backward')
      const pos = sel.from
      let p = pos
      for (const t of back ? [...tags].reverse() : tags) {
        if (back && t.to === p) p = t.from
        if (!back && t.from === p) p = t.to
      }
      if (p !== pos) {
        if ((back && p <= m.line.from) || (!back && p >= m.line.to)) {
          if (back ? p === 0 : p === s.doc.length) return []
          return {
            changes: { from: back ? p - 1 : p, to: back ? p : p + 1 },
            selection: { anchor: back ? p - 1 : p },
            userEvent: 'delete',
          }
        }
        const point = m.line.from + findClusterBreak(m.line.text, p - m.line.from, !back)
        a = Math.min(point, p)
        b = Math.max(point, p)
        if (!m.pairs.some((q) => a <= q.start && b >= q.end))
          return {
            changes: { from: a, to: b },
            selection: { anchor: a },
            userEvent: tr.annotation(Transaction.userEvent),
          }
      }
    }
    if (
      !this.pending &&
      !edgeSpace &&
      !tags.some((t) => intersects(t, { from: a, to: b })) &&
      !m.pairs.some((p) => a <= p.start && b >= p.end)
    )
      return tr
    const part = plan(m, a, b, true)
    if (!part) return tr
    const style = this.pending ?? part.mid[0]?.style ?? styleAt(m, a)
    const patch = part.write(text ? [{ text, style }] : [])
    return {
      changes: patch,
      selection: { anchor: patch.b },
      scrollIntoView: true,
      userEvent: tr.annotation(Transaction.userEvent),
      annotations: ours.of(true),
    }
  }
  key(e: KeyboardEvent) {
    if (!canEdit(this.v) || e.isComposing || this.v.composing || e.altKey) return false
    if ((e.key === 'Backspace' || e.key === 'Enter') && !e.metaKey && !e.ctrlKey && !e.shiftKey)
      return handleHeadingStart(this.v, e.key)
    const s = this.v.state,
      r = s.selection.main
    if (
      !e.ctrlKey &&
      !e.metaKey &&
      (e.key === 'ArrowLeft' || e.key === 'ArrowRight') &&
      (r.empty || e.shiftKey)
    ) {
      const forward = e.key === 'ArrowRight'
      const m = parse(s, s.doc.lineAt(r.head).number)
      const tags = markers(m)
      let x = r.head
      for (const t of forward ? tags : tags.reverse()) {
        if (forward && t.from === x) x = t.to
        if (!forward && t.to === x) x = t.from
      }
      if (x !== r.head) {
        const head = m.line.from + findClusterBreak(m.line.text, x - m.line.from, forward)
        this.v.dispatch({
          selection: { anchor: e.shiftKey ? r.anchor : head, head },
          userEvent: 'select',
          scrollIntoView: true,
        })
        return true
      }
    }
    if (this.colors && !e.metaKey && !e.ctrlKey && /^Digit[0-9]$/.test(e.code)) {
      const [, c] = palette[(Number(e.code.slice(-1)) + 9) % 10]
      this.action(e.shiftKey ? 'bg' : 'color', e.shiftKey ? c + '42' : c)
      return true
    }
    if (this.colors && !e.metaKey && !e.ctrlKey && e.code === 'Minus') {
      this.action(e.shiftKey ? 'bg' : 'color')
      return true
    }
    return false
  }
  palette() {
    this.colors = !this.colors
    this.schedule()
  }
  paintBar() {
    const v = this.v
    if (!this.plugin.settings.toolbar || !this.plugin.settings.clean || !v.hasFocus || !canEdit(v)) {
      this.hide()
      return
    }
    const s = v.state,
      r = s.selection.main,
      st = this.pending ?? activeStyle(s)
    if (!this.colors && r.empty && !st.color && !st.bg && !this.pending) {
      this.hide()
      return
    }
    const coords = v.coordsAtPos(r.head),
      rect = v.scrollDOM.getBoundingClientRect()
    if (!coords || coords.bottom < rect.top || coords.top > rect.bottom) {
      this.hide()
      return
    }
    const doc = this.doc()
    this.hide()
    const bar = (this.bar = doc.body.createDiv({ cls: 'qm-bar' }))
    bar.setAttribute('role', 'toolbar')
    bar.setAttribute('aria-label', '清墨排版')
    bar.onmousedown = (e) => {
      e.preventDefault()
      e.stopPropagation()
    }
    const row = bar.createDiv({ cls: 'qm-row' })
    const btn = (
      container: HTMLElement,
      label: string,
      icon: string,
      fn: () => void,
      shortcut: string,
      active = false,
    ) => {
      const el = container.createEl('button', { cls: 'qm-btn' })
      el.type = 'button'
      const hint = label + '  ' + shortcut
      setTooltip(el, hint, { placement: 'top' })
      if (icon) setIcon(el, icon)
      el.toggleClass('is-on', active)
      el.onclick = (e) => {
        e.stopPropagation()
        fn()
      }
      return el
    }
    const hot = (action: string) => this.plugin.shortcut(action)
    btn(row, '加粗', 'bold', () => this.action('bold'), hot('bold'), !!st.bold)
    btn(row, '斜体', 'italic', () => this.action('italic'), hot('italic'), !!st.italic)
    btn(row, '行内代码', 'code', () => this.action('code'), hot('code'), !!st.code)
    row.createDiv({ cls: 'qm-sep' })
    const a = btn(
      row,
      '应用上次字色',
      'type',
      () => this.action('color', this.plugin.settings.color),
      hot('color'),
    )
    a.addClass('qm-fg')
    a.style.setProperty('--qm-c', st.color || this.plugin.settings.color)
    btn(
      row,
      '选择字色或底色',
      'chevron-down',
      () => this.palette(),
      hot('palette'),
      this.colors,
    ).addClass('qm-arrow')
    btn(row, '去掉字色和底色，保留粗斜体', 'eraser', () => this.action('clear'), hot('clear'))
    btn(row, '清除粗斜体、行内代码和颜色', 'remove-formatting', () => this.action('reset'), hot('reset'))
    if (this.colors)
      for (const kind of ['color', 'bg'] as const) {
        const line = bar.createDiv({ cls: 'qm-palette' })
        line.createSpan({ text: kind === 'color' ? '字色' : '底色' })
        const prefix = kind === 'bg' ? (Platform.isMacOS ? '⇧' : 'Shift+') : ''
        for (const [i, [name, c]] of palette.entries()) {
          const val = kind === 'color' ? c : c + '42'
          const b = btn(
            line,
            (kind === 'color' ? '字色 · ' : '底色 · ') + name,
            '',
            () => this.action(kind, val),
            prefix + ((i + 1) % 10),
            st[kind] === val,
          )
          b.addClass('qm-dot')
          b.style.setProperty('--qm-c', val)
        }
        btn(
          line,
          kind === 'color' ? '恢复默认字色' : '去掉底色',
          'ban',
          () => this.action(kind),
          prefix + '-',
        ).addClass('qm-none')
      }
    if (this.colors) bar.createDiv({ cls: 'qm-hint', text: this.plugin.colorHint() })
    const win = doc.defaultView!,
      w = bar.offsetWidth,
      h = bar.offsetHeight
    const start = v.coordsAtPos(r.anchor)
    const x =
      start && Math.abs(start.top - coords.top) < 4 ? (coords.left + start.left) / 2 : coords.left
    bar.style.left = Math.max(6, Math.min(x - w / 2, win.innerWidth - w - 6)) + 'px'
    // Keep both ends of a wrapped selection visible when there is room.
    const above = Math.min(start?.top ?? coords.top, coords.top) - h - 9
    const below = Math.max(start?.bottom ?? coords.bottom, coords.bottom) + 9
    const limit = Math.min(rect.bottom, win.innerHeight) - h - 6
    const y =
      above > rect.top
        ? above
        : below <= limit
          ? below
          : r.head >= r.anchor
            ? coords.bottom + 9
            : coords.top - h - 9
    bar.style.top = Math.max(5, Math.min(y, win.innerHeight - h - 6)) + 'px'
  }
}

export default class Qingmo extends Plugin {
  settings = { clean: true, toolbar: true, color: '#e5484d' }
  views = new Map<EditorView, Surface>()
  private prior = new Map<WorkspaceLeaf, boolean>()
  private badge!: HTMLElement
  private seen = new WeakMap<WorkspaceLeaf, string>()
  colorHint() {
    return '1–9、0 选字色　' + (Platform.isMacOS ? '⇧' : 'Shift+') + '数字选底色　Esc 关闭'
  }
  updateBadge() {
    const picking = !this.settings.toolbar && [...this.views.values()].some((x) => x.colors)
    this.badge?.setText(
      !this.settings.clean ? '清墨 · 源码' : picking ? this.colorHint() : '清墨 · 纯净编辑',
    )
  }
  shortcut(action: string, mac = Platform.isMacOS) {
    const hm = (this.app as DesktopApp).hotkeyManager
    const id = this.manifest.id + ':' + action
    const keys = (k: string) => hm?.getHotkeys?.(k) ?? hm?.getDefaultHotkeys?.(k)
    const binding = keys(id)?.[0] ?? (native[action] && keys(native[action])?.[0])
    if (!binding) return '未设置快捷键'
    const names: Record<string, string> = mac
      ? { Mod: '⌘', Meta: '⌘', Shift: '⇧', Ctrl: '⌃', Alt: '⌥' }
      : { Mod: 'Ctrl', Meta: 'Win' }
    return [...binding.modifiers.map((m: string) => names[m] ?? m), binding.key].join(mac ? '' : '+')
  }
  async onload() {
    const data = (await this.loadData()) as Record<string, unknown> | null
    if (typeof data?.toolbar === 'boolean') this.settings.toolbar = data.toolbar
    if (typeof data?.clean === 'boolean') this.settings.clean = data.clean
    if (typeof data?.color === 'string' && /^#[0-9a-f]{6}$/i.test(data.color))
      this.settings.color = data.color
    const surface = ViewPlugin.define((v) => new Surface(v, this), {
      decorations: (x) => x.deco,
      provide: (x) => EditorView.atomicRanges.of((v) => v.plugin(x)?.atomic ?? Decoration.none),
      eventHandlers: {
        compositionstart() {
          this.startIME()
        },
        compositionend() {
          this.endIME()
        },
        scroll() {
          this.schedule()
        },
        keydown(e) {
          if (e.key === 'Escape' && (this.bar || this.colors)) {
            this.colors = false
            this.hide()
            return true
          }
          return false
        },
      },
    })
    this.registerEditorExtension([
      Prec.highest(surface),
      EditorState.transactionFilter.of((tr) => {
        const v = editorView(tr.startState.field(editorInfoField, false)?.editor)
        if (!v || !this.settings.clean) return tr
        return this.views.get(v)?.edit(tr) ?? tr
      }),
    ])
    let cancelDrag: (() => void) | undefined
    this.register(() => cancelDrag?.())
    const bind = (w: Window) => {
      this.registerDomEvent(
        w,
        'keydown',
        (e) => {
          if (
            !this.settings.clean ||
            e.defaultPrevented ||
            !(e.target instanceof (w as Window & typeof globalThis).HTMLElement)
          )
            return
          const v = EditorView.findFromDOM(e.target)
          if (v && this.views.get(v)?.key(e)) {
            e.preventDefault()
            e.stopImmediatePropagation()
          }
        },
        true,
      )
      this.registerDomEvent(
        w,
        'mousedown',
        (e) => {
          if (
            !this.settings.clean ||
            e.button !== 0 ||
            e.shiftKey ||
            e.metaKey ||
            e.ctrlKey ||
            e.altKey ||
            !(e.target instanceof (w as Window & typeof globalThis).HTMLElement)
          )
            return
          const widget = e.target.closest<HTMLElement>('.cm-html-embed')
          const v = widget && EditorView.findFromDOM(widget)
          if (!widget || !v || !this.views.has(v) || !canEdit(v)) return
          const first = v.posAtDOM(widget, 0),
            s = v.state
          const m = parse(s, s.doc.lineAt(first).number)
          const pair = m.pairs.find((p) => !p.md && p.from === first)
          if (!pair) return
          // Hit-test the displayed characters before Obsidian selects the entire HTML widget.
          const walker = widget.ownerDocument.createTreeWalker(widget, 4)
          const range = widget.ownerDocument.createRange()
          let offset = 0,
            best = Infinity,
            index = 0
          for (let n = walker.nextNode(); n; n = walker.nextNode()) {
            const t = n.textContent ?? ''
            if (t.length > 3000) return
            for (let i = 0; i <= t.length; i++) {
              range.setStart(n, i)
              range.collapse(true)
              const b = range.getBoundingClientRect()
              const d = Math.abs(e.clientX - b.left) + Math.abs(e.clientY - (b.top + b.bottom) / 2) * 4
              if (d < best) {
                best = d
                offset = index + i
              }
            }
            index += t.length
          }
          let pos = pair.from + offset
          for (const t of markers(m)) {
            if (t.from < pair.from || t.to > pair.to) continue
            if (t.from > pos || (t.from === pos && m.pairs.some((q) => q.end === pos))) break
            pos += t.to - t.from
          }
          pos = Math.max(pair.start, Math.min(pos, pair.end))
          if (!Number.isFinite(best)) return
          e.preventDefault()
          e.stopImmediatePropagation()
          v.focus()
          v.dispatch({ selection: { anchor: pos }, userEvent: 'select.pointer' })
          const drag = (ev: MouseEvent) => {
            if (!(ev.buttons & 1)) {
              stop()
              return
            }
            const head = v.posAtCoords({ x: ev.clientX, y: ev.clientY })
            if (head !== null)
              v.dispatch({ selection: { anchor: pos, head }, userEvent: 'select.pointer' })
          }
          cancelDrag?.()
          const stop = () => {
            cancelDrag = undefined
            w.removeEventListener('mousemove', drag)
            w.removeEventListener('mouseup', stop)
            w.removeEventListener('blur', stop)
          }
          cancelDrag = stop
          w.addEventListener('mousemove', drag)
          w.addEventListener('mouseup', stop)
          w.addEventListener('blur', stop)
        },
        true,
      )
    }
    // The application menu handles Cmd+B/I before the editor receives keydown.
    // Forward those native actions only for a live, supported Markdown editor.
    for (const [id, kind] of [
      ['editor:toggle-bold', 'bold'],
      ['editor:toggle-italics', 'italic'],
      ['editor:toggle-code', 'code'],
    ] as const) {
      const cmd = (this.app as DesktopApp).commands?.commands?.[id]
      const old = cmd?.editorCallback
      if (!old) continue
      const wrapped: typeof old = (editor, ctx) => {
        const view = editorView(editor)
        const ui = view && this.views.get(view)
        if (ui && this.settings.clean && canEdit(ui.v)) {
          ui.action(kind)
          return
        }
        return old.call(cmd, editor, ctx)
      }
      cmd.editorCallback = wrapped
      this.register(() => {
        if (cmd.editorCallback === wrapped) cmd.editorCallback = old
      })
    }
    bind(window)
    this.registerEvent(this.app.workspace.on('window-open', (_, win) => bind(win)))
    this.badge = this.addStatusBarItem()
    this.badge.addClass('qm-status')
    this.badge.onclick = () => void this.switchMode()
    this.addSettingTab(new Preferences(this.app, this))
    this.addCommand({
      id: 'toggle-mode',
      name: '切换纯净编辑和源码模式',
      callback: () => void this.switchMode(),
    })
    for (let level = 0; level <= 6; level++) {
      this.addCommand({
        id: 'heading-' + level,
        name: level ? '设为 ' + level + ' 级标题' : '恢复正文',
        hotkeys: [{ modifiers: ['Mod', 'Alt'], key: String(level) }],
        editorCheckCallback: (checking, ed) => {
          const v = editorView(ed)
          if (!this.settings.clean || !v || !canEdit(v) || v.composing) return false
          // A table cell can have its own editor inside the same Markdown view.
          if (editorView(v.state.field(editorInfoField, false)?.editor) !== v) return false
          if (!checking) setHeading(v, level)
          return true
        },
      })
    }
    for (const [cmd, label] of Object.entries({
      bold: '加粗',
      italic: '斜体',
      code: '行内代码',
      palette: '选色板',
      color: '应用上次字色',
      clear: '去掉字色和底色',
      reset: '清除粗斜体、行内代码和颜色',
    })) {
      this.addCommand({
        id: cmd,
        name: label,
        hotkeys: bindings[cmd] ? [{ modifiers: ['Mod', 'Shift'], key: bindings[cmd] }] : undefined,
        editorCheckCallback: (checking, ed) => {
          const v = editorView(ed)
          if (!v || !this.settings.clean || !canEdit(v)) return false
          const ui = this.views.get(v)
          if (!ui) return false
          if (!checking)
            cmd === 'palette'
              ? ui.palette()
              : ui.action(cmd as Action, cmd === 'color' ? this.settings.color : undefined)
          return true
        },
      })
    }
    this.app.workspace.onLayoutReady(() => this.sync(true))
    this.registerEvent(this.app.workspace.on('file-open', () => this.sync(false)))
    this.registerEvent(this.app.workspace.on('active-leaf-change', () => this.sync(false)))
    this.registerEvent(this.app.workspace.on('layout-change', () => this.sync(false)))
  }
  async switchMode() {
    this.settings.clean = !this.settings.clean
    this.sync(true)
    await this.saveData(this.settings)
  }
  sync(force: boolean) {
    if (!this.settings.clean)
      for (const ui of this.views.values()) {
        ui.colors = false
        ui.pending = null
        ui.hide()
      }
    this.updateBadge()
    const leaves = this.app.workspace.getLeavesOfType('markdown')
    for (const [leaf] of this.prior) if (!leaves.includes(leaf)) this.prior.delete(leaf)
    for (const leaf of leaves) {
      if (!(leaf.view instanceof MarkdownView) || leaf.view.getMode() !== 'source') continue
      const path = leaf.view.file?.path ?? ''
      if (!force && this.seen.get(leaf) === path) continue
      this.seen.set(leaf, path)
      const state = leaf.getViewState()
      const current = state.state?.source === true
      if (!this.prior.has(leaf)) this.prior.set(leaf, current)
      if (current === this.settings.clean)
        void leaf.setViewState({ ...state, state: { ...state.state, source: !this.settings.clean } })
    }
  }
  onunload() {
    for (const [leaf, source] of this.prior) {
      if (!(leaf.view instanceof MarkdownView) || leaf.view.getMode() !== 'source') continue
      const state = leaf.getViewState()
      if (state.state?.source !== source)
        void leaf.setViewState({ ...state, state: { ...state.state, source } })
    }
    this.prior.clear()
    for (const ui of this.views.values()) ui.hide()
  }
}
class Preferences extends PluginSettingTab {
  constructor(
    app: App,
    readonly plugin: Qingmo,
  ) {
    super(app, plugin)
  }
  display() {
    const el = this.containerEl
    el.empty()
    new Setting(el).setName('编辑模式').setHeading()
    const clean = this.plugin.settings.clean
    new Setting(el)
      .setName(clean ? '纯净编辑' : '源码模式')
      .setDesc(
        clean
          ? '隐藏粗体、斜体、行内代码和常用颜色的格式标记。'
          : '使用原生源码编辑器，直接修改 Markdown 和 HTML 标记。',
      )
      .addButton((b) =>
        b
          .setButtonText(clean ? '切换到源码模式' : '切换到纯净编辑')
          .setCta()
          .onClick(async () => {
            await this.plugin.switchMode()
            this.display()
          }),
      )
    el.createEl('p', { text: '也可以点击底部状态栏的「清墨」切换。阅读视图保持原样。' })
    new Setting(el)
      .setName('选中时显示浮动工具栏')
      .setDesc('关闭后仅用快捷键排版，点击彩色文字也不会弹出工具栏。')
      .addToggle((t) =>
        t.setValue(this.plugin.settings.toolbar).onChange(async (on) => {
          this.plugin.settings.toolbar = on
          for (const ui of this.plugin.views.values()) {
            ui.colors = false
            ui.hide()
            ui.schedule()
          }
          await this.plugin.saveData(this.plugin.settings)
        }),
      )
    new Setting(el).setName('快捷操作').setHeading()
    const hot = (id: string) => this.plugin.shortcut(id)
    el.createEl('p', {
      text: '标题 1–6 级　' + Array.from({ length: 6 }, (_, i) => hot('heading-' + (i + 1))).join('　'),
    })
    el.createEl('p', {
      text: '恢复正文 ' + hot('heading-0') + '。在标题开头按退格键，可删除上方的一行空白。',
    })
    el.createEl('p', {
      text: '加粗 ' + hot('bold') + '　斜体 ' + hot('italic') + '　行内代码 ' + hot('code'),
    })
    el.createEl('p', {
      text:
        '选色 ' +
        hot('palette') +
        '　上次字色 ' +
        hot('color') +
        '　去色 ' +
        hot('clear') +
        '　清除格式 ' +
        hot('reset'),
    })
    el.createEl('p', {
      text: '按选色快捷键后，' + this.plugin.colorHint() + '。关闭工具栏时请在 5 秒内选色。',
    })
  }
}
