// Folding for LaTeX: a heading folds down to the next heading of the same or a higher level,
// and \begin{…} folds to its \end{…}. The fold arrows and keys come from the editor's base setup.
import { EditorState, Extension } from "@codemirror/state";
import { foldService } from "@codemirror/language";

const LEVEL: Record<string, number> = {
  part: 0, chapter: 1, section: 2, subsection: 3, subsubsection: 4, paragraph: 5, subparagraph: 6,
};

const HEADING = /^\s*\\(part|chapter|section|subsection|subsubsection|paragraph|subparagraph)\*?\s*[[{]/;
const BEGIN = /^\s*\\begin\{([^}]+)\}/;
// Where the body of a section stops even without another heading.
const SECTION_END = /^\s*\\(end\{document\}|appendix\b|bibliography(style)?\{|printbibliography\b|begin\{thebibliography\})/;

/** Environments are matched this far down at most, so a missing \end costs little. */
const MAX_LINES = 5000;

function sectionRange(state: EditorState, lineNo: number, level: number) {
  const doc = state.doc;
  let last = lineNo; // the last line with text in the section
  for (let n = lineNo + 1; n <= doc.lines; n++) {
    const text = doc.line(n).text;
    const next = HEADING.exec(text);
    if ((next && LEVEL[next[1]] <= level) || SECTION_END.test(text)) break;
    if (text.trim()) last = n;
  }
  return last > lineNo ? { from: doc.line(lineNo).to, to: doc.line(last).to } : null;
}

function environmentRange(state: EditorState, lineNo: number, name: string) {
  const doc = state.doc;
  const open = `\\begin{${name}}`;
  const close = `\\end{${name}}`;
  const first = doc.line(lineNo).text;
  // a \begin and \end on one line has nothing to fold
  let depth = first.split(open).length - first.split(close).length;
  if (depth <= 0) return null;
  for (let n = lineNo + 1; n <= Math.min(doc.lines, lineNo + MAX_LINES); n++) {
    const text = doc.line(n).text;
    if (text.trimStart().startsWith("%")) continue;
    depth += text.split(open).length - text.split(close).length;
    if (depth <= 0) {
      // keep the \end line in view, folding up to where it starts
      const end = doc.line(n);
      return { from: doc.line(lineNo).to, to: end.from + (end.text.length - end.text.trimStart().length) };
    }
  }
  return null;
}

const texFolds = foldService.of((state, lineStart) => {
  const line = state.doc.lineAt(lineStart);
  const heading = HEADING.exec(line.text);
  if (heading) return sectionRange(state, line.number, LEVEL[heading[1]]);
  const begin = BEGIN.exec(line.text);
  if (begin) return environmentRange(state, line.number, begin[1]);
  return null;
});

/** Section and environment folding for LaTeX files. */
export function texFolding(path: string): Extension {
  return /\.(tex|sty|cls)$/.test(path) ? texFolds : [];
}
