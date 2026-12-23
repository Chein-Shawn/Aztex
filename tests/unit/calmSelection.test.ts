import {EditorState} from '@codemirror/state';
import {dragSpeed} from '../../src/extensions/codemirror/calmDragScroll';
import {latexVisualField} from '../../src/components/editor/latexVisual';
import {countTexErrors} from '../../src/utils/texErrors';
test('selecting near the edge does not scroll; going clearly past it does, slowly',()=>{
  for(const y of [100,103,699,700,727])expect(dragSpeed(y,100,700,1000)).toBe(0);
  expect(dragSpeed(731,100,700,1000)).toBeGreaterThan(0);expect(dragSpeed(731,100,700,1000)).toBeLessThan(5);
  expect(dragSpeed(60,100,700,1000)).toBeLessThan(0);expect(dragSpeed(5000,100,700,1000)).toBe(32);
  // The editor almost touches the window's edge: the last pixels must be enough.
  expect(dragSpeed(999,100,970,1000)).toBeGreaterThan(0);
});
test('selecting across formulas leaves them drawn, a cursor beside one still opens it',()=>{
  const doc='Text $a$ and $b$ end',size=(state:EditorState)=>state.field(latexVisualField).decorations.size;
  let state=EditorState.create({doc,selection:{anchor:1},extensions:[latexVisualField]});expect(size(state)).toBe(2);
  state=state.update({selection:{anchor:5},userEvent:'select.pointer'}).state;expect(size(state)).toBe(2);
  state=state.update({selection:{anchor:1,head:19},userEvent:'select.pointer'}).state;expect(size(state)).toBe(2);
  state=state.update({selection:{anchor:1,head:18}}).state;expect(size(state)).toBe(2);
  expect(size(state.update({selection:{anchor:6}}).state)).toBe(1);
});
test('counts the errors of a compile that still made a PDF',()=>{
  expect(countTexErrors('Output written on main.pdf (3 pages).\nLaTeX Warning: Citation undefined')).toBe(0);
  expect(countTexErrors('! LaTeX Error: Command \\item invalid in math mode.\n\nl.12 \\item\n')).toBe(1);
});
