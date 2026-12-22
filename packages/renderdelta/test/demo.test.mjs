import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const cli=fileURLToPath(new URL('../bin/renderdelta.mjs',import.meta.url));
test('one-command demo produces verified videos and review, refuses existing folders',()=>{
  const parent=fs.mkdtempSync(path.join(os.tmpdir(),'rd-demo-test-'));
  try{
    const dest=path.join(parent,'one demo');
    const run=(directory)=>spawnSync(process.execPath,[cli,'demo','--directory',directory],
      {cwd:parent,encoding:'utf8',maxBuffer:4*1024*1024});
    const sentinel=path.join(parent,'renderdelta.json');
    fs.writeFileSync(sentinel,'existing project');
    const first=run(dest);
    assert.equal(first.status,0,first.stderr);
    const report=JSON.parse(first.stdout);
    assert.equal(report.cold.rendered,3);
    assert.equal(report.warm.hits,3);
    assert.equal(report.edited.hits,2);
    assert.equal(report.edited.rendered,1);
    assert.equal(report.edited.verification.identical,true);
    assert.equal(report.edited.verification.matched,72);
    assert.equal(report.visualReview.changedScenes,1);
    assert.equal(report.visualReview.changedFrames,24);
    assert.ok(report.visualReview.contactSheet.endsWith('.svg'));
    for(const file of [report.before,report.after,report.contactSheet,report.reportFile])assert.ok(fs.statSync(file).size>0);
    assert.deepEqual(JSON.parse(fs.readFileSync(report.reportFile,'utf8')),report);
    assert.equal(fs.readFileSync(sentinel,'utf8'),'existing project');
    const second=run(dest);
    assert.notEqual(second.status,0);
    assert.match(second.stderr,/directory already exists/);
    assert.deepEqual(JSON.parse(fs.readFileSync(report.reportFile,'utf8')),report);
  }finally{fs.rmSync(parent,{recursive:true,force:true});}
});
