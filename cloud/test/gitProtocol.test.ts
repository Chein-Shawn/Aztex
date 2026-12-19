import assert from 'node:assert/strict';
import {test} from 'node:test';
import {remoteChanges,assertReviewFresh,isReportPath,projectId} from '../../src/components/lab/gitProtocol';
test('Git comparison catches additions, edits and removals, excluding internal files',()=>{
  assert.deepEqual(remoteChanges({'main.tex':'a','old.tex':'b'},{'main.tex':'c','new.tex':'d','.vocaldive/state/x':'e'}),['main.tex','new.tex','old.tex']);
  assert.deepEqual(remoteChanges({'main.tex':'a'},{'main.tex':'a'}),[]);
});
test('review rejects either local edits or a newer GitHub head',()=>{
  assert.doesNotThrow(()=>assertReviewFresh('text','text','head','head'));
  assert.throws(()=>assertReviewFresh('old','new','head','head'));
  assert.throws(()=>assertReviewFresh('text','text','old','new'));
});
test('report files cannot escape the report or create hidden automation',()=>{
  for(const p of ['../secret','/a','a/../b','.github/workflows/x.yml','a/.git/config','a\\b','main.aux'])assert.equal(isReportPath(p),false);
  assert.equal(isReportPath('figures/測量.png'),true);assert.equal(projectId(42),'00000000-0000-4000-8000-00000000002a');
});
