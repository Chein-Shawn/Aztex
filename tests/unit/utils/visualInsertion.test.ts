import {EditorState} from '@codemirror/state';
import {visualInsertion} from '../../../src/components/editor/visualInsertion';
const source='\\documentclass{article}\n\\begin{document}\nBody\n\\end{document}';
test('fresh visual insertion lands inside document and adds graphicx once',()=>{
  const edit=visualInsertion(source,0,0,'\n\\includegraphics{','}\n','figure.png',true),state=EditorState.create({doc:source}).update(edit).state,text=state.doc.toString();
  expect(text).toContain('\\usepackage{graphicx}\n\\begin{document}\n\\includegraphics{figure.png}');expect(state.sliceDoc(state.selection.main.from,state.selection.main.to)).toBe('figure.png');
  const second=visualInsertion(text,0,0,'\n\\includegraphics{','}\n','second.png',true);expect(second.changes).toHaveLength(1);
});
test('source-mode selections remain exact and unknown preamble macros are preserved',()=>{
  const input='\\custom{abc}\n'+source,start=input.indexOf('Body');const change=visualInsertion(input,start,start+4,'\\textbf{','}','text',false);
  const result=EditorState.create({doc:input}).update(change).state.doc.toString();expect(result).toBe(input.replace('Body','\\textbf{Body}'));
});
test('a commented-out package or body start does not count',()=>{
  const input='\\documentclass{article}\n% \\usepackage{graphicx}\n% \\begin{document}\n\\newcommand{\\half}{50\\%}\n\\begin{document}\nBody\n\\end{document}';
  const at=input.indexOf('Body');
  const text=EditorState.create({doc:input}).update(visualInsertion(input,at,at,'\\includegraphics{','}\n','figure.png',true)).state.doc.toString();
  expect(text).toContain('50\\%}\n\\usepackage{graphicx}\n\\begin{document}\n\\includegraphics{figure.png}');
});
