import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawnSync,spawn} from 'node:child_process';
import {plan,validate,shaFile} from '../src/plan.mjs';
import {frames,findExe,command,normalize,signature,streams} from '../src/media.mjs';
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
    fs.mkdirSync(path.join(root,'src'));fs.mkdirSync(path.join(root,'public'));
    for(const f of ['package.json','package-lock.json','src/index.tsx','src/one.tsx','src/two.tsx','src/shared.ts','src/style.css','public/font.woff2'])fs.writeFileSync(path.join(root,f),'initial');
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
    // Same URL/path, different asset bytes: shared stylesheet and font invalidate.
    for(const dep of ['src/style.css','public/font.woff2','package-lock.json']){
      const prior=Object.fromEntries(plan(doc,root,tool).map(s=>[s.id,s]));
      fs.writeFileSync(path.join(root,dep),'new bytes at same path');
      assert.ok(plan(doc,root,tool,prior).every(s=>s.reason==='global-dependencies-changed'),dep);
    }
    const pinned=Object.fromEntries(plan(doc,root,tool).map(s=>[s.id,s]));
    assert.ok(plan(doc,root,{renderer:'updated'},pinned).every(s=>s.reason==='global-dependencies-changed'));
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
    const saved=path.join(root,'before.mp4');fs.copyFileSync(output,saved);
    const p=run(root,['plan',...flags]);assert.ok(p.scenes.every(s=>s.hit));
    const warm=run(root,['render',...flags]);assert.equal(warm.hits,3);
    assert.deepEqual(before,frames(findExe('ffmpeg'),output));
    const doc=JSON.parse(fs.readFileSync(manifest,'utf8'));doc.scenes[1].color='884422';write(manifest,doc);
    const inc=run(root,['verify',...flags]);assert.equal(inc.rendered,1);assert.equal(inc.hits,2);
    assert.deepEqual([inc.verification.matched,inc.verification.frames,inc.verification.identical],[72,72,true]);
    const after=frames(findExe('ffmpeg'),output);
    const sheet=path.join(root,'review.svg');const report=run(root,['review','--before',saved,'--after',output,'--sheet',sheet]);
    assert.equal(report.changedScenes,1);assert.equal(report.changedFrames,24);assert.equal(report.scenes[1].firstChangedFrame,24);assert.match(fs.readFileSync(sheet,'utf8'),/data:image\/png;base64,/);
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

test('explicit non-BT.709 input primaries or transfer are rejected, not relabelled',()=>{
  const root=make();
  try{
    const f=findExe('ffmpeg'),p=findExe('ffprobe'),raw=path.join(root,'bt601.mp4'),out=path.join(root,'normalized.mp4');
    const v={width:320,height:240,fps:12};
    command(f,['-v','error','-f','lavfi','-i','color=c=red:s=320x240:r=12','-frames:v','24','-vf','setparams=range=tv:color_primaries=smpte170m:color_trc=smpte170m:colorspace=smpte170m','-c:v','libx264',raw]);
    assert.equal(streams(p,raw)[0].color_primaries,'smpte170m');
    assert.throws(()=>normalize(f,p,raw,out,v,{frames:24}),/non-BT\.709 (primaries|transfer)/);
    assert.equal(fs.existsSync(out),false);
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('BT.601 matrix with BT.709 primaries and transfer converts sample values to BT.709',()=>{
  const root=make();
  try{
    const f=findExe('ffmpeg'),p=findExe('ffprobe'),raw=path.join(root,'matrix601.mp4'),out=path.join(root,'normalized.mp4');
    const v={width:320,height:240,fps:12};
    command(f,['-v','error','-f','lavfi','-i','color=c=red:s=320x240:r=12','-frames:v','24','-vf','setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=smpte170m','-c:v','libx264',raw]);
    const readSamples=file=>{
      const r=spawnSync(f,['-v','error','-i',file,'-frames:v','1','-pix_fmt','yuv420p','-f','rawvideo','-']);
      assert.equal(r.status,0,r.stderr.toString());
      const pixels=v.width*v.height;
      return [r.stdout[0],r.stdout[pixels],r.stdout[pixels+pixels/4]];
    };
    const input=readSamples(raw);assert.ok(Math.abs(input[0]-81)<=3);
    normalize(f,p,raw,out,v,{frames:24});
    const output=readSamples(out);
    for(const [actual,expected] of output.map((x,i)=>[x,[63,102,240][i]]))assert.ok(Math.abs(actual-expected)<=4,`expected ${expected}, received ${actual}`);
    signature(p,out,v,24,true);
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('explicit sRGB transfer converts actual gray sample values for limited and full range',()=>{
  const root=make();
  try{
    const f=findExe('ffmpeg'),p=findExe('ffprobe'),v={width:320,height:240,fps:12};
    const readY=file=>{
      const r=spawnSync(f,['-v','error','-i',file,'-frames:v','1','-pix_fmt','yuv420p','-f','rawvideo','-']);
      assert.equal(r.status,0,r.stderr.toString());return r.stdout[0];
    };
    for(const [range,level,matrix] of [['tv',126,'bt709'],['pc',128,'smpte170m']]){
      const raw=path.join(root,'srgb-'+range+'.mp4'),out=path.join(root,'converted-'+range+'.mp4');
      command(f,['-v','error','-f','lavfi','-i','nullsrc=s=320x240:r=12,format=yuv420p,geq=lum='+level+':cb=128:cr=128','-frames:v','24',
        '-vf','setparams=range='+range+':color_primaries=bt709:color_trc=iec61966-2-1:colorspace='+matrix,'-c:v','libx264','-crf','0',raw]);
      const source=streams(p,raw)[0];assert.equal(source.color_transfer,'iec61966-2-1');assert.equal(source.color_range,range);
      const encoded=range==='tv'?(level-16)/219:level/255;
      const linear=encoded<=0.04045?encoded/12.92:((encoded+0.055)/1.055)**2.4;
      const rec709=linear<0.018?4.5*linear:1.099*linear**0.45-0.099;
      const expected=16+219*rec709;
      normalize(f,p,raw,out,v,{frames:24});
      const actual=readY(out);assert.ok(Math.abs(actual-expected)<=4,`expected ${expected}, received ${actual}`);
      assert.ok(Math.abs(actual-(16+219*encoded))>=7,'transfer must change sample values, not simply retag');
      signature(p,out,v,24,true);
    }
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('unsupported transfer curves remain rejected even with BT.709 primaries',()=>{
  const root=make();
  try{
    const f=findExe('ffmpeg'),p=findExe('ffprobe'),v={width:320,height:240,fps:12};
    for(const transfer of ['smpte170m','smpte2084','arib-std-b67']){
      const raw=path.join(root,transfer+'.mp4'),out=path.join(root,'normalized.mp4');
      command(f,['-v','error','-f','lavfi','-i','color=c=red:s=320x240:r=12','-frames:v','24','-vf','setparams=range=tv:color_primaries=bt709:color_trc='+transfer+':colorspace=bt709','-c:v','libx264',raw]);
      assert.equal(streams(p,raw)[0].color_transfer,transfer);
      assert.throws(()=>normalize(f,p,raw,out,v,{frames:24}),/non-BT\.709 transfer|HDR source/);
      assert.equal(fs.existsSync(out),false);
    }
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('watch builds only after a declared input edit and emits two machine-readable reports', {timeout:30000}, async()=>{
  const top=make(),root=path.join(top,'project');fs.mkdirSync(root);
  const out=path.join(root,'video.mp4'),manifest=path.join(root,'renderdelta.json');
  let child;
  try{
    run(root,['init','--demo']);
    const results=[],buffer={text:''};let stderr='';
    child=spawn(process.execPath,[cli,'watch','--interval','250','--max-builds','2','--cache',path.join(top,'cache'),'--output',out],{cwd:root,stdio:['ignore','pipe','pipe']});
    child.stderr.on('data',d=>stderr+=d);
    child.stdout.on('data',d=>{
      buffer.text+=d;
      for(let i;(i=buffer.text.indexOf('\n'))>=0;){
        const line=buffer.text.slice(0,i);buffer.text=buffer.text.slice(i+1);
        const result=JSON.parse(line);results.push(result);
        if(results.length===1){const doc=JSON.parse(fs.readFileSync(manifest));doc.scenes[0].color='556677';write(manifest,doc);}
      }
    });
    const code=await new Promise((resolve,reject)=>{const t=setTimeout(()=>{child.kill();reject(Error('watch timed out: '+stderr));},25000);child.once('close',n=>{clearTimeout(t);resolve(n);});child.once('error',e=>{clearTimeout(t);reject(e);});});
    assert.equal(code,0,stderr);assert.equal(results.length,2);assert.equal(results[0].rendered,3);assert.equal(results[1].rendered,1);assert.equal(results[1].hits,2);
  }finally{child?.kill();fs.rmSync(top,{recursive:true,force:true});}
});

test('separate audio mix keeps silent-video frames bit-identical and aligns the sample clock',()=>{
  const top=make(),root=path.join(top,'project');fs.mkdirSync(root);
  try{
    run(root,['init','--demo']);
    const silent=path.join(root,'silent.mp4'),mixed=path.join(root,'mixed.mp4');
    run(root,['render','--cache',path.join(top,'cache'),'--output',silent]);
    const f=findExe('ffmpeg'),p=findExe('ffprobe');
    command(f,['-v','error','-f','lavfi','-i','sine=frequency=440:sample_rate=48000','-t','2','-c:a','pcm_s16le',path.join(root,'narration.wav')]);
    command(f,['-v','error','-f','lavfi','-i','sine=frequency=220:sample_rate=48000','-t','6','-c:a','pcm_s16le',path.join(root,'background.wav')]);
    const planFile=path.join(root,'tracks.json');
    write(planFile,{tracks:[{file:'narration.wav',offsetFrames:12,gainDb:-3},{file:'background.wav',offsetFrames:0,gainDb:-18}]});
    const result=run(root,['mix','--video',silent,'--audio-plan',planFile,'--output',mixed]);
    assert.equal(result.videoUnchanged,true);assert.equal(result.audioSamples,288000);assert.equal(result.frames,72);
    assert.deepEqual(frames(f,silent),frames(f,mixed));assert.equal(streams(p,mixed).length,2);
    const old=shaFile(mixed);write(planFile,{tracks:[{file:'narration.wav',offsetFrames:72,gainDb:0}]});
    assert.match(run(root,['mix','--video',silent,'--audio-plan',planFile,'--output',mixed],false),/invalid audio track/);
    assert.equal(shaFile(mixed),old);
  }finally{fs.rmSync(top,{recursive:true,force:true});}
});

test('failed exact verification preserves the prior output, all durable entries and last.json',()=>{
  const top=make(),root=path.join(top,'project'),cache=path.join(top,'cache');fs.mkdirSync(root);
  const output=path.join(root,'video.mp4'),manifest=path.join(root,'renderdelta.json'),flags=['--cache',cache,'--output',output];
  try{
    run(root,['init','--demo']);
    const cold=run(root,['render',...flags]);
    // Inject a structurally valid but visually wrong cached scene. Recompute
    // its checksum so exact clean comparison, rather than the checksum, catches it.
    const a=cold.scenes[0].key,b=cold.scenes[1].key;
    fs.copyFileSync(path.join(cache,b+'.mp4'),path.join(cache,a+'.mp4'));
    write(path.join(cache,a+'.json'),{key:a,sha:shaFile(path.join(cache,a+'.mp4'))});
    const snapshot=()=>Object.fromEntries(fs.readdirSync(cache).sort().map(f=>[f,shaFile(path.join(cache,f))]));
    const prior=snapshot(),priorOutput=shaFile(output);
    const doc=JSON.parse(fs.readFileSync(manifest));doc.scenes[1].color='ff3300';write(manifest,doc);
    const next=run(root,['plan',...flags]);assert.equal(next.scenes[0].hit,true);assert.equal(next.scenes[1].hit,false);
    const err=run(root,['verify',...flags],false);
    assert.match(err,/verification failed:/);assert.match(err,/first differing frame indexes .*0, 1/);
    assert.equal(shaFile(output),priorOutput);assert.deepEqual(snapshot(),prior);
    const diagnostic=path.join(root,fs.readdirSync(root).find(f=>f.startsWith('renderdelta-mismatch-')));
    const report=JSON.parse(fs.readFileSync(path.join(diagnostic,'report.json')));
    assert.equal(report.previewFrame,0);assert.ok(report.maxRgbDifference>0);
    for(const f of ['candidate.png','clean.png'])assert.ok(fs.statSync(path.join(diagnostic,f)).size>0);
    // A verified forced repair promotes the new stage and produces all valid hits.
    const fixed=run(root,['verify','--force',...flags]);assert.equal(fixed.verification.identical,true);
    assert.equal(fixed.verification.matched,72);
    assert.equal(run(root,['render',...flags]).hits,3);
  }finally{fs.rmSync(top,{recursive:true,force:true});}
});
