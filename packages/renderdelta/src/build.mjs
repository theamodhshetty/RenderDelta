import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {performance} from 'node:perf_hooks';
import {randomUUID} from 'node:crypto';
import {hash,plan,shaFile,requireThat,validate,within} from './plan.mjs';
import {findExe,command,normalize,signature,assemble,compare} from './media.mjs';
import {identify,adapter} from './remotion.mjs';

const json=(p)=>JSON.parse(fs.readFileSync(p,'utf8'));
const tryJson=(p)=>{try{return json(p);}catch{return {};}};
const atomic=(p,data)=>{const tmp=p+'.'+randomUUID()+'.tmp';try{fs.writeFileSync(tmp,data,{flag:'wx'});fs.renameSync(tmp,p);}finally{fs.rmSync(tmp,{force:true});}};
const seconds=t=>+( (performance.now()-t)/1000 ).toFixed(3);
export function defaultCache(root){
  const base=process.env.XDG_CACHE_HOME||(process.platform==='darwin'?path.join(os.homedir(),'Library','Caches'):path.join(os.homedir(),'.cache'));
  return path.join(base,'renderdelta','v02',hash(root).slice(0,24));
}
const dir=p=>{fs.mkdirSync(p,{recursive:true});return fs.realpathSync(p);};
function outPath(p){const full=path.resolve(p),parent=dir(path.dirname(full));const final=path.join(parent,path.basename(full));
  requireThat(/\.mp4$/i.test(final),'output must end in .mp4');
  if(fs.existsSync(final))requireThat(fs.lstatSync(final).isFile()&&!fs.lstatSync(final).isSymbolicLink(),'output is not an ordinary file');
  return final;
}
export function context({manifest,browser,trust=false}){
  const source=fs.realpathSync(path.resolve(manifest)),root=path.dirname(source),doc=validate(json(source),root);
  requireThat(!doc.remotion||trust,'Remotion executes project code; pass --trust-project only for projects you trust');
  const ffmpeg=findExe('ffmpeg'),probe=findExe('ffprobe');
  const info=doc.remotion?identify(root,browser):null;
  const self=['plan.mjs','media.mjs','remotion.mjs','build.mjs'].map(n=>shaFile(fileURLToPath(new URL(n,import.meta.url))));
  const tool={platform:process.platform,architecture:process.arch,node:process.version,engine:self,ffmpeg:command(ffmpeg,['-version']),ffprobe:command(probe,['-version']),ffmpegHash:shaFile(ffmpeg),ffprobeHash:shaFile(probe),...(info?{remotion:info.identity}:{})};
  return {root,source,doc,ffmpeg,probe,info,tool,sourceHash:shaFile(source)};
}
function checkTarget(ctx,cache,output){
  requireThat(!within(cache,output),'output must be outside cache');
  const inputs=[ctx.source,...(ctx.doc.remotion?.globalDeps??[]).map(p=>path.resolve(ctx.root,p)),...ctx.doc.scenes.flatMap(s=>(s.deps??[]).map(p=>path.resolve(ctx.root,p)))];
  requireThat(!inputs.includes(output),'output cannot replace a declared project input');
  requireThat(!within(ctx.root,cache),'cache must be outside project (use a dedicated external directory)');
  if(ctx.doc.remotion)for(const d of [...ctx.doc.remotion.roots,'src','public'])requireThat(!within(path.resolve(ctx.root,d),output),'output must be outside dependency roots');
}
function tryHit(c,s,cache,force){
  if(force||s.cache==='never')return false;
  const file=path.join(cache,s.key+'.mp4'),meta=path.join(cache,s.key+'.json');
  try {const m=json(meta);if(m.key!==s.key||m.sha!==shaFile(file))return false;signature(c.probe,file,c.doc.video,s.frames);return true;} catch {return false;}
}
const statePath=cache=>path.join(cache,'last.json');
function planned(c,cache,force){
  return plan(c.doc,c.root,c.tool,tryJson(statePath(cache)),force).map(s=>({...s,hit:tryHit(c,s,cache,force)}));
}
function assertUnchanged(c,scenes){
  requireThat(shaFile(c.source)===c.sourceHash,'manifest changed during build; retry');
  const again=plan(c.doc,c.root,c.tool,{},false);
  requireThat(again.length===scenes.length&&again.every((s,i)=>s.key===scenes[i].key),'dependencies changed during build; retry');
}
function acquireLock(cache){
  const lock=path.join(cache,'.lock');
  try{fs.mkdirSync(lock);}catch(e){if(e.code==='EEXIST')throw Error('cache is locked; finish the other build or inspect a crashed process before removing '+lock);throw e;}
  return lock;
}
async function buildLocked(c,cache,out,force=false){
  const lock=acquireLock(cache);
  const start=performance.now(),v=c.doc.video;
  let renderAdapter=null,common=null;
  const stats=[],files=[],volatileFiles=[];
  try{
    const scenes=planned(c,cache,force);
    if(scenes.some(s=>!s.hit&&s.kind==='remotion'))renderAdapter=await adapter(c.info,c.root,c.doc.remotion.entry,v);
    for(const s of scenes){
      const t=performance.now(),volatile=s.cache==='never';
      const file=path.join(cache,s.key+(volatile?'-volatile-'+randomUUID():'')+'.mp4'),meta=path.join(cache,s.key+'.json');
      if(volatile)volatileFiles.push(file);
      if(!s.hit){
        const work=fs.mkdtempSync(path.join(cache,'.work-'));
        try{
          const raw=path.join(work,'source.mp4'),temp=path.join(work,'chunk.mp4');
          if(s.kind==='remotion')await renderAdapter.render(s,raw);
          normalize(c.ffmpeg,c.probe,s.kind==='remotion'?raw:null,temp,v,s);
          assertUnchanged(c,scenes);
          fs.renameSync(temp,file);
          if(!volatile)atomic(meta,JSON.stringify({key:s.key,sha:shaFile(file)}));
        }finally{fs.rmSync(work,{recursive:true,force:true});}
      }
      const sig=signature(c.probe,file,v,s.frames);requireThat(common===null||common===sig,'incompatible encoded chunks: '+s.id);common=sig;
      files.push(file);
      stats.push({id:s.id,frames:s.frames,key:s.key,status:s.hit?'hit':'rendered',reason:s.hit?(s.reason==='unchanged'?'cache-hit':'content-hit'):(s.reason==='unchanged'?'cache-missing-or-invalid':s.reason),seconds:seconds(t)});
    }
    const t=performance.now(),list=path.join(cache,'.concat-'+randomUUID()+'.txt');
    try{assemble(c.ffmpeg,c.probe,files,list,out,v,scenes.reduce((n,s)=>n+s.frames,0));}
    finally{fs.rmSync(list,{force:true});}
    assertUnchanged(c,scenes);
    atomic(statePath(cache),JSON.stringify(Object.fromEntries(scenes.map(s=>[s.id,{key:s.key,globalKey:s.globalKey,sceneKey:s.sceneKey}]))));
    return {frames:scenes.reduce((n,s)=>n+s.frames,0),scenes:stats,rendered:stats.filter(s=>s.status==='rendered').length,hits:stats.filter(s=>s.status==='hit').length,assemblySeconds:seconds(t),totalSeconds:seconds(start)};
  }finally{try{renderAdapter?.close();}finally{try{for(const file of volatileFiles)fs.rmSync(file,{force:true});}finally{fs.rmSync(lock,{recursive:true,force:true});}}}
}
function failurePreview(c,output,candidate,clean,verification){
  const frame=verification.firstDifferences.find(i=>i<verification.frames&&i<verification.cleanFrames);
  if(frame===undefined||c.doc.video.width*c.doc.video.height>3840*2160)return '';
  let folder;
  try{
    folder=fs.mkdtempSync(path.join(path.dirname(output),'renderdelta-mismatch-'));
    const decode=(file,name)=>{
      const args=['-v','error','-i',file,'-map','0:v:0','-vf','select=eq(n\\,'+frame+'),format=rgb24','-frames:v','1'];
      const rgb=command(c.ffmpeg,[...args,'-f','rawvideo','-'],{encoding:null});
      command(c.ffmpeg,[...args,'-y',path.join(folder,name+'.png')]);
      return rgb;
    };
    const a=decode(candidate,'candidate'),b=decode(clean,'clean');
    requireThat(a.length===b.length&&a.length===c.doc.video.width*c.doc.video.height*3,'diagnostic RGB size mismatch');
    let maxRgbDifference=0;for(let i=0;i<a.length;i++)maxRgbDifference=Math.max(maxRgbDifference,Math.abs(a[i]-b[i]));
    fs.writeFileSync(path.join(folder,'report.json'),JSON.stringify({...verification,previewFrame:frame,maxRgbDifference},null,2));
    return '; first mismatch max RGB difference '+maxRgbDifference+'/255, previews: '+folder;
  }catch(e){if(folder)fs.rmSync(folder,{recursive:true,force:true});return '; preview unavailable: '+e.message.slice(0,160);}
}
export function dryPlan(options){
  const c=context(options),requested=path.resolve(options.cache??defaultCache(c.root));
  requireThat(!within(c.root,requested),'cache must be outside project');
  const cache=dir(requested),out=outPath(options.output);
  checkTarget(c,cache,out);
  return {cache,output:out,scenes:planned(c,cache,options.force).map(({id,frames,key,reason,hit})=>({id,frames,key,reason,hit}))};
}
export async function build(options){
  const wall=performance.now();
  const c=context(options),requested=path.resolve(options.cache??defaultCache(c.root));
  requireThat(!within(c.root,requested),'cache must be outside project');
  const cache=dir(requested),output=outPath(options.output);
  checkTarget(c,cache,output);
  const work=fs.mkdtempSync(path.join(path.dirname(output),'.renderdelta-'));
  const candidate=path.join(work,'candidate.mp4');
  let verification,stage,outerLock;
  try{
    // Keep the real cache locked until a verified candidate has passed. Stage
    // new entries separately; read hits via hard links on the same filesystem.
    // Neither a failed render nor a mismatching clean render may change them.
    if(options.verify){
      outerLock=acquireLock(cache);
      stage=fs.mkdtempSync(path.join(cache,'.verify-'));
      if(fs.existsSync(statePath(cache)))fs.copyFileSync(statePath(cache),statePath(stage));
      for(const s of planned(c,cache,options.force))if(s.hit){
        for(const ext of ['.mp4','.json'])fs.linkSync(path.join(cache,s.key+ext),path.join(stage,s.key+ext));
      }
    }
    const result=await buildLocked(c,stage??cache,candidate,options.force);
    const candidateSeconds=seconds(wall);
    if(options.verify){
      const verifyStart=performance.now();
      const fresh=fs.mkdtempSync(path.join(os.tmpdir(),'renderdelta-verify-'));
      try{
        const clean=path.join(work,'clean.mp4'),baseline=await buildLocked(c,fresh,clean,true);
        verification={...compare(c.ffmpeg,candidate,clean),cleanRenderSeconds:baseline.totalSeconds,verificationSeconds:seconds(verifyStart)};
        const preview=verification.identical?'':failurePreview(c,output,candidate,clean,verification);
        requireThat(verification.identical,'verification failed: '+verification.matched+'/'+verification.frames+' decoded frames match; first differing frame indexes (zero-based): '+verification.firstDifferences.join(', ')+'; existing output and cache preserved'+preview);
      }finally{fs.rmSync(fresh,{recursive:true,force:true});}
    }
    assertUnchanged(c,result.scenes);
    if(stage){
      // The candidate and its independent clean render matched exactly. Only
      // promote newly rendered durable entries, then the state pointer. Existing
      // hits are not rewritten. The real cache lock stays held throughout.
      for(const s of result.scenes)if(s.status==='rendered'&&fs.existsSync(path.join(stage,s.key+'.json'))){
        for(const ext of ['.mp4','.json'])fs.renameSync(path.join(stage,s.key+ext),path.join(cache,s.key+ext));
      }
      fs.renameSync(statePath(stage),statePath(cache));
    }
    fs.renameSync(candidate,output);
    return {output,cache,...result,candidateSeconds,wallSeconds:seconds(wall),...(verification?{verification}:{})};
  }finally{try{if(stage)fs.rmSync(stage,{recursive:true,force:true});}finally{try{if(outerLock)fs.rmSync(outerLock,{recursive:true,force:true});}finally{fs.rmSync(work,{recursive:true,force:true});}}}
}
