import type { EditorState } from '@codemirror/state'
import { syntaxTree, syntaxTreeAvailable } from '@codemirror/language'
import type { EditorView } from '@codemirror/view'
import { markers, parse } from './inline'

// Obsidian may put the caret on either side of a hidden heading marker.
// Include opening inline marks so a bold or colored first word behaves identically.
export function handleHeadingStart(view: EditorView, key: 'Backspace' | 'Enter'): boolean {
  const s = view.state,
    r = s.selection.main
  if (!r.empty) return false
  const line = s.doc.lineAt(r.head)
  const heading = /^([ ]{0,3})#{1,6}[ \t]/.exec(line.text)
  if (!heading) return false
  const model = parse(s, line.number)
  const prefix = model.extra.find((t) => t.from === line.from + heading[1].length)
  if (!prefix) return false
  let start = prefix.to
  for (const tag of markers(model)) {
    if (tag.from !== start) break
    start = tag.to
  }
  if (r.head > start) return false
  if (key === 'Enter') {
    // Insert before the entire Markdown heading, keeping the caret with the title.
    // Leave an empty heading to the editor's regular end-of-line behavior.
    if (prefix.to === line.to) return false
    view.dispatch({
      changes: { from: line.from, insert: '\n' },
      selection: { anchor: start + 1 },
      userEvent: 'input.qingmo.heading',
      scrollIntoView: true,
    })
    return true
  }
  const above = line.number > 1 ? s.doc.line(line.number - 1) : null
  if (above && /^[ \t]*$/.test(above.text)) {
    view.dispatch({
      changes: { from: above.from, to: line.from },
      selection: { anchor: above.from + start - line.from },
      userEvent: 'delete.backward',
      scrollIntoView: true,
    })
  } else if (prefix.to === line.to) {
    // A blank heading with nowhere to move can be cleared before typing.
    setHeading(view, 0)
  }
  return true
}

function protectedLine(state: EditorState, number: number) {
  const line = state.doc.line(number)
  if (/^(?: {4}|\t| {0,3}(?:>|(?:[-*+]|\d+[.)])\s))/.test(line.text)) return true
  let protectedBlock = false
  syntaxTree(state).iterate({
    from: line.from,
    to: line.to,
    enter({ name, from, to }) {
      if (to < line.from || from > line.to) return
      if (
        /HyperMD-(codeblock|frontmatter|math|table|hr|quote|list)|hmd-(codeblock|frontmatter)|(?:^|_)comment(?:_|$)/.test(
          name,
        )
      ) {
        protectedBlock = true
        return false
      }
    },
  })
  return protectedBlock
}

// Replace just the line prefixes. Mapping both selection ends preserves backward
// selections, inline markup, and the caret's offset within the title.
export function setHeading(view: EditorView, level: number) {
  const s = view.state,
    sel = s.selection.main
  const first = s.doc.lineAt(sel.from).number
  const last = s.doc.lineAt(sel.empty ? sel.to : sel.to - 1).number
  const insert = level ? '#'.repeat(level) + ' ' : ''
  const edits: { from: number; to: number; insert: string }[] = []
  if (!syntaxTreeAvailable(s, s.doc.line(last).to)) return
  for (let i = first; i <= last; i++) {
    const line = s.doc.line(i)
    if ((first !== last && !line.text.trim()) || protectedLine(s, i)) continue
    const prefix = /^ {0,3}#{1,6}(?:[ \t]+|$)/.exec(line.text)?.[0] ?? ''
    if (prefix === insert) continue
    edits.push({ from: line.from, to: line.from + prefix.length, insert })
  }
  if (!edits.length) return
  const changes = s.changes(edits)
  const map = (pos: number) => {
    const edit = edits.find((e) => e.from <= pos && pos <= e.to)
    return changes.mapPos(edit?.to ?? pos, 1)
  }
  view.dispatch({
    changes,
    selection: { anchor: map(sel.anchor), head: map(sel.head) },
    userEvent: 'input.qingmo.heading',
    scrollIntoView: true,
  })
}
