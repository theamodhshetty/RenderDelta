import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {frames,findExe} from '../../packages/renderdelta/src/media.mjs';
const root=path.dirname(fileURLToPath(import.meta.url)),cli=fileURLToPath(new URL('../../packages/renderdelta/bin/renderdelta.mjs',import.meta.url));
const work=fs.mkdtempSync(path.join(os.tmpdir(),'rd-remotion-'));
const edit=path.join(root,'.integration-'+process.pid+'.json');
const generated=path.join(root,'.integration-generated-'+process.pid+'.json');
const doc=JSON.parse(fs.readFileSync(path.join(root,'renderdelta.json')));
const cache=path.join(work,'cache');
function run(manifest,name,verify=false) {
  const out=path.join(work,name+'.mp4'),r=spawnSync(process.execPath,[cli,verify?'verify':'render','--manifest',manifest,'--cache',cache,'--output',out,'--trust-project'],{cwd:root,encoding:'utf8',maxBuffer:16*1024*1024});
  assert.equal(r.status,0,r.stderr+'\n'+r.stdout);
  return JSON.parse(r.stdout);
}
try{
  const setup=spawnSync(process.execPath,[cli,'init','--remotion','--entry','src/index.tsx','--scenes','Intro,Diagram,Outro','--manifest',generated,'--trust-project'],{cwd:root,encoding:'utf8',maxBuffer:16*1024*1024});
  assert.equal(setup.status,0,setup.stderr);
  const m=JSON.parse(fs.readFileSync(generated));assert.equal(m.scenes.length,3);assert.deepEqual(m.video,{width:320,height:240,fps:12});assert.ok(m.scenes.every(s=>s.frames===24));
  const cold=run('renderdelta.json','cold');assert.equal(cold.rendered,3);
  const warm=run('renderdelta.json','warm');assert.equal(warm.hits,3);
  doc.scenes[1].props.accent='#88BBFF';fs.writeFileSync(edit,JSON.stringify(doc),{flag:'wx'});
  const inc=run(edit,'incremental',true);assert.equal(inc.rendered,1);assert.equal(inc.hits,2);assert.equal(inc.verification.identical,true);assert.equal(inc.verification.matched,72);
  const ffmpeg=findExe('ffmpeg'),before=frames(ffmpeg,cold.output),after=frames(ffmpeg,inc.output);
  assert.deepEqual(before,frames(ffmpeg,warm.output));assert.deepEqual(before.slice(0,24),after.slice(0,24));assert.notDeepEqual(before.slice(24,48),after.slice(24,48));assert.deepEqual(before.slice(48),after.slice(48));
  console.log(JSON.stringify({test:'actual Remotion cold/warm/one-edit/clean',coldSeconds:cold.totalSeconds,warmSeconds:warm.totalSeconds,editSeconds:inc.totalSeconds,cleanSeconds:inc.verification.cleanRenderSeconds,frames:inc.verification.matched,cacheHits:inc.hits},null,2));
}finally{fs.rmSync(edit,{force:true});fs.rmSync(generated,{force:true});fs.rmSync(work,{recursive:true,force:true});}
