import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {frames,findExe,command,streams} from '../src/media.mjs';

const cli=fileURLToPath(new URL('../bin/renderdelta.mjs',import.meta.url));
function run(root,args) {
  const r=spawnSync(process.execPath,[cli,...args],{cwd:root,encoding:'utf8',maxBuffer:4*1024*1024});
  assert.equal(r.status,0,r.stderr);
  return JSON.parse(r.stdout);
}
const write=(p,x)=>fs.writeFileSync(p,JSON.stringify(x,null,2));
const audioHash=(ffmpeg,file,samples)=>command(ffmpeg,['-v','error','-i',file,'-map','0:a:0','-af','atrim=end_sample='+samples,'-c:a','pcm_s16le','-f','hash','-hash','sha256','-']).trim();

test('24 scene cuts preserve integer frame timing and one continuous audio encode at 29 fps',()=>{
  const top=fs.mkdtempSync(path.join(os.tmpdir(),'renderdelta-continuity-')),root=path.join(top,'project');
  fs.mkdirSync(root);
  try{
    const fps=29, count=24, framesPerScene=7;
    const doc={version:1,video:{width:64,height:64,fps},scenes:Array.from({length:count},(_,i)=>({id:'scene'+i,frames:framesPerScene,kind:'color',color:(0x224466+i*0x010300).toString(16).padStart(6,'0')}))};
    const manifest=path.join(root,'renderdelta.json'),cache=path.join(top,'cache'),video=path.join(root,'silent.mp4');
    write(manifest,doc);
    const flags=['--cache',cache,'--output',video];
    const cold=run(root,['render',...flags]);
    assert.equal(cold.rendered,count);
    const ffmpeg=findExe('ffmpeg'),probe=findExe('ffprobe'),sampleCount=Math.round(count*framesPerScene*48000/fps);
    const audio=path.join(root,'narration.wav'),planFile=path.join(root,'tracks.json'),mixed=path.join(root,'mixed.mp4');
    command(ffmpeg,['-v','error','-f','lavfi','-i','sine=frequency=437:sample_rate=48000','-t','8','-c:a','pcm_s16le',audio]);
    write(planFile,{tracks:[{file:'narration.wav',offsetFrames:0,gainDb:-3}]});
    const mixArgs=['mix','--video',video,'--audio-plan',planFile,'--output',mixed];
    const muxed=run(root,mixArgs);
    assert.equal(muxed.audioSamples,sampleCount);
    assert.equal(muxed.videoUnchanged,true);
    assert.deepEqual(frames(ffmpeg,video),frames(ffmpeg,mixed));
    const originalHash=audioHash(ffmpeg,mixed,sampleCount);
    // A single, uninterrupted visual composition must produce the same decoded
    // AAC signal as the multi-scene timeline, not just the same duration.
    const uncut=path.join(root,'uncut.json'),uncutVideo=path.join(root,'uncut.mp4'),uncutMix=path.join(root,'uncut-mix.mp4');
    write(uncut,{...doc,scenes:[{id:'single',frames:count*framesPerScene,kind:'color',color:'224466'}]});
    run(root,['render','--manifest',uncut,'--cache',path.join(top,'uncut-cache'),'--output',uncutVideo]);
    run(root,['mix','--manifest',uncut,'--video',uncutVideo,'--audio-plan',planFile,'--output',uncutMix]);
    assert.equal(audioHash(ffmpeg,uncutMix,sampleCount),originalHash);
    const audioStream=streams(probe,mixed).find(s=>s.codec_type==='audio');
    assert.equal(audioStream.start_pts,0);assert.equal(audioStream.time_base,'1/48000');
    assert.ok(Math.abs(Number(audioStream.duration_ts)-sampleCount)<=1024);
    // A title/color edit affects exactly one visual scene, never audio.
    doc.scenes[12].color='ddaa88';write(manifest,doc);
    const edit=run(root,['verify',...flags]);
    assert.equal(edit.hits,count-1);assert.equal(edit.rendered,1);
    assert.equal(edit.verification.identical,true);
    run(root,mixArgs);
    assert.equal(audioHash(ffmpeg,mixed,sampleCount),originalHash);
    // An audio-only edit leaves all visual cache keys untouched.
    write(planFile,{tracks:[{file:'narration.wav',offsetFrames:0,gainDb:-6}]});
    const warm=run(root,['render',...flags]);
    assert.equal(warm.hits,count);assert.equal(warm.rendered,0);
    run(root,mixArgs);
    assert.notEqual(audioHash(ffmpeg,mixed,sampleCount),originalHash);
    assert.deepEqual(frames(ffmpeg,video),frames(ffmpeg,mixed));
  }finally{fs.rmSync(top,{recursive:true,force:true});}
});

test('volatile scenes never reuse or publish a durable cache entry',()=>{
  const top=fs.mkdtempSync(path.join(os.tmpdir(),'renderdelta-volatile-')),root=path.join(top,'project');
  fs.mkdirSync(root);
  try{
    const manifest=path.join(root,'renderdelta.json'),cache=path.join(top,'cache'),video=path.join(root,'silent.mp4');
    const doc={version:1,video:{width:64,height:64,fps:12},scenes:[
      {id:'stable',frames:8,kind:'color',color:'224466'},
      {id:'volatile',frames:8,kind:'color',color:'443322',cache:'never'}
    ]};
    write(manifest,doc);
    const flags=['--cache',cache,'--output',video];
    const first=run(root,['render',...flags]);
    assert.equal(first.rendered,2);
    const planned=run(root,['plan',...flags]);
    assert.deepEqual(planned.scenes.map(s=>s.hit),[true,false]);
    assert.equal(planned.scenes[1].reason,'volatile-inputs');
    const second=run(root,['verify',...flags]);
    assert.equal(second.rendered,1);
    assert.equal(second.hits,1);
    assert.equal(second.verification.identical,true);
    assert.equal(second.scenes[1].reason,'volatile-inputs');
    assert.ok(!fs.readdirSync(cache).some(name=>name.startsWith(second.scenes[1].key)));
    // The option is explicit and validated; unknown policies do not silently cache.
    doc.scenes[1].cache='unknown';write(manifest,doc);
    const invalid=spawnSync(process.execPath,[cli,'plan',...flags],{cwd:root,encoding:'utf8'});
    assert.notEqual(invalid.status,0);assert.match(invalid.stderr,/cache must be omitted or/);
  }finally{fs.rmSync(top,{recursive:true,force:true});}
});
