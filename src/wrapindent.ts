// Wrapped lines keep their indent: the rows a long indented line wraps onto start under its
// first character, not back at the margin. Each indented line gets padding as wide as its
// indent, and its first row is pulled back by the same amount.
import { RangeSetBuilder } from "@codemirror/state";
import { Decoration, DecorationSet, EditorView, ViewPlugin, ViewUpdate } from "@codemirror/view";

/** CodeMirror's own left padding on a line, which the indent is added to. */
const BASE = "6px";

const cache = new Map<number, Decoration>();
function hang(columns: number): Decoration {
  let deco = cache.get(columns);
  if (!deco) {
    deco = Decoration.line({ attributes: { style: `padding-left: calc(${BASE} + ${columns}ch); text-indent: -${columns}ch` } });
    cache.set(columns, deco);
  }
  return deco;
}

function decorations(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const tabSize = view.state.tabSize;
  let done = -1; // a fold can split one line across two visible ranges
  for (const { from, to } of view.visibleRanges) {
    for (let pos = from; pos <= to;) {
      const line = view.state.doc.lineAt(pos);
      pos = line.to + 1;
      if (line.number <= done) continue;
      done = line.number;
      let columns = 0;
      for (const ch of line.text) {
        if (ch === " ") columns++;
        else if (ch === "\t") columns += tabSize - (columns % tabSize);
        else break;
      }
      // a line of nothing but spaces has no text to wrap
      if (columns && line.text.trim()) builder.add(line.from, line.from, hang(columns));
    }
  }
  return builder.finish();
}

export const wrapIndent = ViewPlugin.fromClass(class {
  decorations: DecorationSet;
  constructor(view: EditorView) { this.decorations = decorations(view); }
  update(u: ViewUpdate) {
    if (u.docChanged || u.viewportChanged) this.decorations = decorations(u.view);
  }
}, { decorations: (p) => p.decorations });
