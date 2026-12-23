import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {shaFile} from '../../packages/renderdelta/src/plan.mjs';
import {frames,findExe} from '../../packages/renderdelta/src/media.mjs';
import {sceneWindow} from '../../packages/renderdelta/test/frame-window.mjs';
const root=path.dirname(fileURLToPath(import.meta.url)),cli=fileURLToPath(new URL('../../packages/renderdelta/bin/renderdelta.mjs',import.meta.url));
const work=fs.mkdtempSync(path.join(os.tmpdir(),'rd-remotion-auto-'));
const manifest=path.join(root,'.integration-auto-'+process.pid+'.json');
const cache=path.join(work,'cache');
const files=['src/auto/B.tsx','src/auto/deep.ts','src/auto/theme.ts'];
const original=new Map(files.map(f=>[f,fs.readFileSync(path.join(root,f),'utf8')]));
function run(cmd,...args){
  const r=spawnSync(process.execPath,[cli,cmd,'--manifest',manifest,'--trust-project',...args],{cwd:root,encoding:'utf8',maxBuffer:16*1024*1024});
  assert.equal(r.status,0,r.stderr+'\n'+r.stdout);
  return JSON.parse(r.stdout);
}
function render(name,cmd='render'){return run(cmd,'--cache',cache,'--output',path.join(work,name+'.mp4'));}
function assertBOnly(previous,next){
  assert.equal(next.hits,2);assert.equal(next.rendered,1);
  assert.equal(next.verification.identical,true);assert.equal(next.verification.matched,72);
  assert.ok(next.scenes.every(s=>s.dependencyScope==='auto'),JSON.stringify(next.scenes));
  const f=findExe('ffmpeg'),a=frames(f,previous.output),b=frames(f,next.output);
  assert.deepEqual(b.slice(0,24),a.slice(0,24));assert.notDeepEqual(b.slice(24,48),a.slice(24,48));assert.deepEqual(b.slice(48),a.slice(48));
}
try{
  run('init','--remotion','--entry','src/auto/index.tsx','--scenes','A,B,C','--modules','A=src/auto/A.tsx,B=src/auto/B.tsx,C=src/auto/C.tsx');
  const p=run('plan','--cache',cache,'--output',path.join(work,'plan.mp4'));
  assert.ok(p.scenes.every(s=>s.dependencyScope==='auto'),JSON.stringify(p.scenes));
  const cold=render('cold');assert.equal(cold.rendered,3);
  assert.equal(render('warm').hits,3);
  fs.writeFileSync(path.join(root,files[0]),original.get(files[0]).replace('Scene B','Edited B'));
  const b=render('edited-b','verify');assertBOnly(cold,b);
  const autoManifest=fs.readFileSync(manifest,'utf8'),declared=JSON.parse(autoManifest),digest=shaFile(b.output);
  declared.remotion.scope='declared';
  for(const scene of declared.scenes)scene.deps=[scene.module];
  fs.writeFileSync(manifest,JSON.stringify(declared));
  const missing=spawnSync(process.execPath,[cli,'render','--manifest',manifest,'--trust-project','--cache',cache,'--output',b.output],{cwd:root,encoding:'utf8'});
  assert.notEqual(missing.status,0);assert.match(missing.stderr,/undeclared dependency/);assert.equal(shaFile(b.output),digest);
  fs.writeFileSync(manifest,autoManifest);
  fs.writeFileSync(path.join(root,files[1]),original.get(files[1]).replace('#D8C28A','#88BBFF'));
  const deep=render('edited-deep','verify');assertBOnly(b,deep);
  fs.writeFileSync(path.join(root,files[2]),original.get(files[2]).replace('#244870','#4A2342'));
  const shared=render('edited-shared','verify');assert.equal(shared.rendered,3);assert.equal(shared.verification.matched,72);
  // An imported module with top-level execution must not be reused, even
  // though the execution is harmless in this particular fixture.
  fs.appendFileSync(path.join(root,files[0]),'\nconsole.log("side effect");');
  const global=render('unsafe');assert.equal(global.rendered,3);assert.ok(global.scenes.every(s=>s.dependencyScope==='global'));
  assert.equal(render('unsafe-again').hits,0);
  // Explicit timeline context is available to an otherwise independent
  // composition, and reordering must invalidate the contextual scene only.
  for(const [f,content] of original)fs.writeFileSync(path.join(root,f),content);
  fs.writeFileSync(path.join(root,files[0]),original.get(files[0])
    .replace('function B()','function B({renderDeltaTimeline}: {renderDeltaTimeline?: {startFrame: number,totalFrames: number}})')
    .replace('>Scene B<','>Scene B {renderDeltaTimeline?.startFrame} of {renderDeltaTimeline?.totalFrames}<'));
  const timelineManifest=JSON.parse(autoManifest);
  timelineManifest.scenes[1].timeline=true;
  fs.writeFileSync(manifest,JSON.stringify(timelineManifest));
  const positioned=render('positioned','verify');
  assert.equal(positioned.verification.matched,72);
  timelineManifest.scenes=[timelineManifest.scenes[1],timelineManifest.scenes[0],timelineManifest.scenes[2]];
  fs.writeFileSync(manifest,JSON.stringify(timelineManifest));
  const reordered=render('reordered','verify');
  assert.equal(reordered.hits,2);assert.equal(reordered.rendered,1);
  assert.equal(reordered.scenes[0].id,'B');assert.equal(reordered.scenes[0].status,'rendered');
  assert.equal(reordered.verification.matched,72);
  const f=findExe('ffmpeg'),before=frames(f,positioned.output),after=frames(f,reordered.output);
  assert.equal(before.length,72);assert.equal(after.length,72);
  assert.notDeepEqual(sceneWindow(after,0,24),sceneWindow(before,24,24));
  assert.deepEqual(sceneWindow(after,24,24),sceneWindow(before,0,24));
  assert.deepEqual(sceneWindow(after,48,24),sceneWindow(before,48,24));
  console.log(JSON.stringify({test:'actual Remotion automatic dependencies',editedScene:b.rendered,transitiveEdit:deep.rendered,sharedEdit:shared.rendered,unsafeRerender:global.rendered,matched:b.verification.matched,timelineReorderHits:reordered.hits,timelineReorderMatched:reordered.verification.matched},null,2));
}finally{
  for(const [f,content] of original)fs.writeFileSync(path.join(root,f),content);
  fs.rmSync(manifest,{force:true});fs.rmSync(work,{recursive:true,force:true});
}
