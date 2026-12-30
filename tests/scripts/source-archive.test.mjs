import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import JSZip from 'jszip';
import {sourceArchive} from '../../scripts/source-archive.mjs';

test('public source comes from Git objects, excluding local files and symbolic links',async()=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'aztex-source-test-'));
  const git=(...args)=>execFileSync('git',args,{cwd:root,stdio:'pipe'});
  try{
    git('init');git('config','user.email','test@example.invalid');git('config','user.name','Test');
    await fs.writeFile(path.join(root,'app.ts'),'committed source');
    await fs.symlink('/private/secret-report',path.join(root,'symlink'));
    git('add','.');git('commit','-m','fixture');
    await fs.writeFile(path.join(root,'private-notes.md'),'private untracked notes');
    await fs.writeFile(path.join(root,'app.ts'),'private uncommitted content');
    const archive=await JSZip.loadAsync(await sourceArchive(root));
    assert.equal(await archive.file('app.ts').async('string'),'committed source');
    assert.equal(archive.file('private-notes.md'),null);
    assert.equal(archive.file('symlink'),null);
  }finally{await fs.rm(root,{recursive:true,force:true});}
});
