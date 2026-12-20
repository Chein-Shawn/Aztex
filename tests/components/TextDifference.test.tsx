import {render,screen,fireEvent} from '@testing-library/react';
import TextDifference from '../../src/components/lab/TextDifference';
jest.mock('react-i18next',()=>({useTranslation:()=>({t:(key:string,vars?:any)=>vars?key.replace(/{{(\w+)}}/g,(_,k)=>String(vars[k])):key})}));

const before=Array.from({length:40},(_,i)=>`line ${i+1}`).join('\n');

test('a replaced line shows red and green, and marks only the words that changed',()=>{
  render(<TextDifference before={'\\begin{table}\n  \\toprule % header'} after={'\\begin{tabular}\n  \\hline % header'}/>);
  const removed=document.querySelectorAll('.az-diff-removed');
  const added=document.querySelectorAll('.az-diff-added');
  expect(removed).toHaveLength(2);
  expect(added).toHaveLength(2);
  // The shared words are plain; only the differing ones are marked.
  const marks=Array.from(document.querySelectorAll('mark')).map(m=>m.textContent);
  expect(marks).toContain('\\toprule');
  expect(marks).toContain('\\hline');
  expect(marks).not.toContain('% header');
  expect(screen.getByText('+2')).toBeTruthy();
  expect(screen.getByText('−2')).toBeTruthy();
});

test('unchanged stretches are folded away and can be expanded',()=>{
  const after=before.replace('line 20','line 20 changed');
  render(<TextDifference before={before} after={after}/>);
  // Only the change and its context are shown until the reader asks for more.
  expect(document.querySelectorAll('.az-diff-row').length).toBeLessThan(12);
  const fold=screen.getAllByText(/unchanged lines/)[0];
  fireEvent.click(fold);
  expect(document.querySelectorAll('.az-diff-row').length).toBeGreaterThan(39);
});

test('several changes are counted and numbered for stepping through',()=>{
  const after=before.replace('line 5','line 5 x').replace('line 25','line 25 x');
  render(<TextDifference before={before} after={after}/>);
  expect(screen.getByText('2 changed sections')).toBeTruthy();
  expect(screen.getByLabelText('Next change')).toBeTruthy();
  expect(screen.getByText('1/2')).toBeTruthy();
  fireEvent.click(screen.getByLabelText('Next change'));
  expect(screen.getByText('2/2')).toBeTruthy();
});

test('a single change needs no navigation controls',()=>{
  render(<TextDifference before={'a'} after={'b'}/>);
  expect(screen.queryByLabelText('Next change')).toBeNull();
});
