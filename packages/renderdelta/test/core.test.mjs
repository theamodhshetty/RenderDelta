import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {plan,validate,shaFile} from '../src/plan.mjs';
import {frames,findExe,command,normalize,signature} from '../src/media.mjs';
const cli=fileURLToPath(new URL('../bin/renderdelta.mjs',import.meta.url));
const make=()=>fs.mkdtempSync(path.join(os.tmpdir(),'renderdelta-test-'));
const write=(p,x)=>fs.writeFileSync(p,JSON.stringify(x,null,2));
function run(root,args,ok=true) {
  const r=spawnSync(process.execPath,[cli,...args],{cwd:root,encoding:'utf8',maxBuffer:4*1024*1024});
  if(ok)assert.equal(r.status,0,r.stderr);
  else assert.notEqual(r.status,0,r.stdout);
  return ok?JSON.parse(r.stdout):r.stderr;
}
test('scope: declared per-scene files; new source and shared dependency rebuild every scene',()=>{
  const root=make();
  try{
    fs.mkdirSync(path.join(root,'src'));
    for(const f of ['package.json','package-lock.json','src/index.tsx','src/one.tsx','src/two.tsx','src/shared.ts'])fs.writeFileSync(path.join(root,f),'initial');
    const doc={version:1,video:{width:320,height:240,fps:12},remotion:{entry:'src/index.tsx',roots:['src'],globalDeps:['src/shared.ts'],scope:'declared'},scenes:['one','two'].map(id=>({id,frames:24,kind:'remotion',composition:id,props:{},deps:['src/'+id+'.tsx']}))};
    const tool={renderer:'test'};
    const first=plan(doc,root,tool),prev=Object.fromEntries(first.map(s=>[s.id,s]));
    fs.writeFileSync(path.join(root,'src/one.tsx'),'edit');
    assert.deepEqual(plan(doc,root,tool,prev).map(s=>s.reason),['scene-changed','unchanged']);
    fs.writeFileSync(path.join(root,'src/shared.ts'),'edit');
    assert.deepEqual(plan(doc,root,tool,prev).map(s=>s.reason),['global-dependencies-changed','global-dependencies-changed']);
    const previous=Object.fromEntries(plan(doc,root,tool).map(s=>[s.id,s]));
    fs.writeFileSync(path.join(root,'src/new.ts'),'new');
    assert.ok(plan(doc,root,tool,previous).every(s=>s.reason==='global-dependencies-changed'));
    doc.remotion.scope='global';
    const safe=Object.fromEntries(plan(doc,root,tool).map(s=>[s.id,s]));
    fs.writeFileSync(path.join(root,'src/two.tsx'),'edit');
    assert.ok(plan(doc,root,tool,safe).every(s=>s.reason==='global-dependencies-changed'));
    doc.scenes[0].deps=['../outside.tsx'];
    assert.throws(()=>validate(doc,root),/normalized project-relative/);
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('CLI cold/warm/incremental/clean comparison; corrupt cache; existing output preserved',()=>{
  const top=make(),root=path.join(top,'project'),cache=path.join(top,'cache');
  fs.mkdirSync(root);
  const output=path.join(root,'video.mp4'),manifest=path.join(root,'renderdelta.json');
  const flags=['--cache',cache,'--output',output];
  try{
    run(root,['init','--demo']);
    assert.match(run(root,['init','--demo'],false),/EEXIST/);
    const first=run(root,['render',...flags]);assert.equal(first.rendered,3);
    const before=frames(findExe('ffmpeg'),output);
    const p=run(root,['plan',...flags]);assert.ok(p.scenes.every(s=>s.hit));
    const warm=run(root,['render',...flags]);assert.equal(warm.hits,3);
    assert.deepEqual(before,frames(findExe('ffmpeg'),output));
    const doc=JSON.parse(fs.readFileSync(manifest,'utf8'));doc.scenes[1].color='884422';write(manifest,doc);
    const inc=run(root,['verify',...flags]);assert.equal(inc.rendered,1);assert.equal(inc.hits,2);
    assert.deepEqual([inc.verification.matched,inc.verification.frames,inc.verification.identical],[72,72,true]);
    const after=frames(findExe('ffmpeg'),output);
    assert.deepEqual(before.slice(0,24),after.slice(0,24));assert.notDeepEqual(before.slice(24,48),after.slice(24,48));assert.deepEqual(before.slice(48),after.slice(48));
    fs.writeFileSync(path.join(cache,inc.scenes[1].key+'.mp4'),'corrupt');
    const restored=run(root,['render',...flags]);assert.equal(restored.rendered,1);assert.equal(restored.scenes[1].reason,'cache-missing-or-invalid');
    assert.deepEqual(after,frames(findExe('ffmpeg'),output));
    const digest=shaFile(output);
    fs.mkdirSync(path.join(cache,'.lock'));
    assert.match(run(root,['render',...flags],false),/cache is locked/);
    fs.rmdirSync(path.join(cache,'.lock'));
    doc.scenes[0].frames=0;write(manifest,doc);
    assert.match(run(root,['render',...flags],false),/invalid/);assert.equal(shaFile(output),digest);
    console.log('Measured built-in demo:',JSON.stringify({cold:first.totalSeconds,warm:warm.totalSeconds,edit:inc.totalSeconds,clean:inc.verification.cleanRenderSeconds,matched:inc.verification.matched}));
  }finally{fs.rmSync(top,{recursive:true,force:true});}
});
test('Remotion cannot execute without explicit trust',()=>{
  const root=make();
  try{
    fs.mkdirSync(path.join(root,'src'));for(const f of ['package.json','package-lock.json','src/index.tsx'])fs.writeFileSync(path.join(root,f),'{}');
    write(path.join(root,'renderdelta.json'),{version:1,video:{width:320,height:240,fps:12},remotion:{entry:'src/index.tsx',roots:['src'],globalDeps:[],scope:'global'},scenes:[{id:'one',frames:24,kind:'remotion',composition:'One',props:{},deps:[]}]});
    assert.match(run(root,['render'],false),/--trust-project/);
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test('full-range H.264 input is normalized to limited-range yuv420p',()=>{
  const root=make();
  try{
    const f=findExe('ffmpeg'),p=findExe('ffprobe'),raw=path.join(root,'full.mp4'),out=path.join(root,'normalized.mp4');
    const v={width:320,height:240,fps:12};
    command(f,['-v','error','-f','lavfi','-i','color=c=blue:s=320x240:r=12','-frames:v','24','-vf','scale=in_range=tv:out_range=pc,format=yuv420p','-c:v','libx264','-color_range','pc',raw]);
    normalize(f,p,raw,out,v,{frames:24});
    const sig=JSON.parse(signature(p,out,v,24,true));
    assert.equal(sig.pix_fmt,'yuv420p');assert.equal(sig.color_range,'tv');
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});
