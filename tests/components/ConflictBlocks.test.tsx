import {render,screen,fireEvent} from '@testing-library/react';
import ConflictBlocks,{unresolvedMerge} from '../../src/components/lab/ConflictBlocks';
jest.mock('react-i18next',()=>({useTranslation:()=>({t:(s:string)=>s})}));
test('block choices retain non-overlapping edits and resolve only the selected conflict',()=>{
  const change=jest.fn();render(<ConflictBlocks base={'Title\nBody\nEnd'} ours={'Local title\nBody\nLocal end'} theirs={'GitHub title\nRemote body\nEnd'} onChange={change}/>);
  fireEvent.click(screen.getByText('Keep both blocks (local first)'));const result=change.mock.calls.at(-1)![0];
  expect(result).toContain('Local title');expect(result).toContain('GitHub title');expect(result).toContain('Remote body');expect(result).toContain('Local end');expect(unresolvedMerge(result)).toBe(false);
});
test('unresolved conflict markers prevent accidental integration',()=>{expect(unresolvedMerge('<<<<<<< local\nA\n=======\nB\n>>>>>>> remote')).toBe(true);expect(unresolvedMerge('ordinary LaTeX')).toBe(false);});
