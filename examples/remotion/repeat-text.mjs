import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {bundle} from '@remotion/bundler';
import {selectComposition,renderFrames} from '@remotion/renderer';
import {identify} from '../../packages/renderdelta/src/remotion.mjs';
import {command,findExe} from '../../packages/renderdelta/src/media.mjs';

const root=path.dirname(fileURLToPath(import.meta.url)),work=fs.mkdtempSync(path.join(os.tmpdir(),'rd-text-repeat-'));
const info=identify(root),ffmpeg=findExe('ffmpeg');
let serveUrl;
try{
  serveUrl=await bundle({entryPoint:path.join(root,'src/index.tsx'),rootDir:root,onProgress:()=>{}});
  const composition=await selectComposition({serveUrl,id:'TextStress',inputProps:{},browserExecutable:info.bin,chromeMode:'headless-shell',logLevel:'error'});
  const repetitions=[];
  for(let i=0;i<3;i++){
    const outputDir=path.join(work,'run-'+i);
    await renderFrames({serveUrl,composition,inputProps:{},browserExecutable:info.bin,chromeMode:'headless-shell',imageFormat:'png',
      frameRange:[0,40],outputDir,concurrency:2,muted:true,logLevel:'error',onStart:()=>{},onFrameUpdate:()=>{}});
    const files=fs.readdirSync(outputDir).filter(f=>f.endsWith('.png')).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
    assert.equal(files.length,41);
    repetitions.push(files.map(f=>command(ffmpeg,['-v','error','-i',path.join(outputDir,f),'-vf','format=rgb24','-f','framemd5','-']).split('\n').find(l=>l&&!l.startsWith('#')).split(',').at(-1).trim()));
  }
  assert.deepEqual(repetitions[0],repetitions[1]);assert.deepEqual(repetitions[0],repetitions[2]);
  console.log(JSON.stringify({test:'three independent raw text-heavy renders',browser:info.identity.browser,pixelMatches:[41,41],frames:41},null,2));
}finally{
  if(serveUrl&&path.isAbsolute(serveUrl)&&path.basename(serveUrl).startsWith('remotion-webpack-bundle-'))fs.rmSync(serveUrl,{recursive:true,force:true});
  fs.rmSync(work,{recursive:true,force:true});
}
