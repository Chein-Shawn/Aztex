import {deletionTargets} from '../../src/utils/fileDeletion';
import type {FileNode} from '../../src/types/files';
const file=(path:string,type:'file'|'directory'='file')=>({id:path,path,type,name:path.split('/').pop()} as FileNode);
test('deleting a folder takes its contents, not its neighbours with a longer name',()=>{
  const all=[file('/fig','directory'),file('/fig/a.png'),file('/fig/deep/b.png'),file('/figures','directory'),file('/figures/c.png'),file('/fig.tex')];
  expect(deletionTargets(all,['/fig']).map(f=>f.path)).toEqual(['/fig','/fig/a.png','/fig/deep/b.png']);
  expect(deletionTargets(all,['/fig.tex','/figures/c.png']).map(f=>f.path)).toEqual(['/figures/c.png','/fig.tex']);
});
