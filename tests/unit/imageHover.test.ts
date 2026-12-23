jest.mock('../../src/services/FileStoreService',()=>({fileStoreService:{}}));
jest.mock('../../src/extensions/codemirror/LinkNavigationExtension',()=>({currentEditorPath:()=>'/'}));
import {EditorState} from '@codemirror/state';
import {imageAt,imageCandidates} from '../../src/components/editor/imageHover';
test('finds the image under the pointer, with options over several lines',()=>{
  const doc='Text\n\\includegraphics[width=\\linewidth,\n  height=3cm]{figures/plot.png}\nMore',state=EditorState.create({doc}),from=doc.indexOf('\\include');
  for(const pos of [from,doc.indexOf('height'),doc.indexOf('plot')])expect(imageAt(state,pos)).toEqual({from,to:doc.indexOf('\nMore'),path:'figures/plot.png'});
  expect(imageAt(state,1)).toBeUndefined();expect(imageAt(state,doc.length)).toBeUndefined();
});
test('looks beside the file first, then at the top of the report',()=>{
  expect(imageCandidates('plot.png','/chapters/one.tex','')).toEqual(['/chapters/plot.png','/plot.png']);
  expect(imageCandidates('../img/a.png','/chapters/one.tex','')).toEqual(['/img/a.png']);
});
test('follows graphicspath and tries the usual endings',()=>{
  const found=imageCandidates('plot','/main.tex','\\graphicspath{{figures/}{img}}\n% \\graphicspath{{old/}}');
  expect(found).toEqual(expect.arrayContaining(['/plot.pdf','/figures/plot.png','/img/plot.jpg']));expect(found.join()).not.toContain('old');
});
