import fs from 'node:fs';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {plan,requireThat,shaFile,hash,stable} from './plan.mjs';
import {build} from './build.mjs';

function snapshot(manifest,trust){
  const file=fs.realpathSync(path.resolve(manifest)),root=path.dirname(file);
  const text=fs.readFileSync(file,'utf8'),doc=JSON.parse(text);
  requireThat(!doc.remotion||trust,'Remotion executes project code; pass --trust-project only for projects you trust');
  // This is a change notification, not the cache identity. The actual build
  // recomputes all tool identities and source fingerprints before publishing.
  const scenes=plan(doc,root,{watch:1});
  requireThat(!doc.remotion||doc.remotion.scope==='global'||!scenes.some(s=>s.kind==='remotion'&&s.dependencyScope==='global'),'watch cannot guarantee detection when dependency analysis falls back; use render manually or correct the scope: '+scenes.find(s=>s.kind==='remotion')?.scopeReason);
  return hash(stable({manifest:shaFile(file),scenes:scenes.map(s=>s.key)}));
}
export async function watch(options,{interval=1500,maxBuilds=Infinity,report=console.log,error=console.error}={}){
  requireThat(Number.isSafeInteger(interval)&&interval>=250&&interval<=60000,'watch interval must be 250–60000 ms');
  requireThat(maxBuilds===Infinity||(Number.isSafeInteger(maxBuilds)&&maxBuilds>0),'invalid watch build limit');
  let stop=false,last=null,count=0,lastError=null;
  const cancel=()=>{stop=true;};
  process.on('SIGINT',cancel);process.on('SIGTERM',cancel);
  try{
    while(!stop&&count<maxBuilds){
      let current;
      try{current=snapshot(options.manifest,options.trust);lastError=null;}
      catch(e){if(e.message!==lastError){error('RenderDelta watch: '+e.message);lastError=e.message;}await delay(interval);continue;}
      if(current!==last){
        // Debounce edits mid-save; never start concurrent builds.
        await delay(Math.min(250,interval));
        try{if(snapshot(options.manifest,options.trust)!==current)continue;}catch{continue;}
        last=current;
        try {const result=await build(options);count++;report(JSON.stringify({event:'build',...result}));}
        catch(e){error('RenderDelta watch: '+e.message+' (last valid export preserved; waiting for a new edit)');}
      }
      if(!stop&&count<maxBuilds)await delay(interval);
    }
  }finally{process.off('SIGINT',cancel);process.off('SIGTERM',cancel);}
}
