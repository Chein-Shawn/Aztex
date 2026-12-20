jest.mock('../../../src/services/FileStoreService',()=>({fileStoreService:{getFileByPath:jest.fn()}}));
import {EditorState} from '@codemirror/state';
import {latexVisualField,visualRanges,visualModeEffect} from '../../../src/components/editor/latexVisual';
test('visual fragments never rewrite the document, including unsupported macros and mode changes',()=>{
  const source='\\newcommand{\\custom}[1]{#1}\n\\section{Results}\nCustom \\custom{x}. $E=mc^2$\n% $do not render$';
  const state=EditorState.create({doc:source,extensions:[latexVisualField]});
  const next=state.update({effects:visualModeEffect.of(false)}).state;
  expect(next.doc.toString()).toBe(source);expect(next.field(latexVisualField).decorations.size).toBe(0);
  const fragments=visualRanges(source);expect(fragments.map(f=>f.kind)).toEqual(['heading','math','comment']);
  expect(fragments.every(f=>source.slice(f.from,f.to).length>0)).toBe(true);
});
test('display math, tables and lists have non-overlapping source ranges',()=>{
  const source='\\[\\frac{a}{b}\\]\n\\begin{itemize}\\item $x$\\end{itemize}\n\\begin{tabular}{ll}a & b\\\\c & d\\end{tabular}';
  const ranges=visualRanges(source);expect(ranges.map(f=>f.kind)).toEqual(['display','list','table']);
  expect(ranges.every((r,i)=>i===0||r.from>=ranges[i-1].to)).toBe(true);
});

test('visual mode folds preamble and comments without parsing their math as body content',()=>{
  const source='\\documentclass{article}\n% $not math$\n\\begin{document}\nBody $x$\n\\end{document}';const ranges=visualRanges(source);expect(ranges.map(r=>r.kind)).toEqual(['preamble','math']);expect(source.slice(ranges[0].from,ranges[0].to)).toContain('documentclass');
});
