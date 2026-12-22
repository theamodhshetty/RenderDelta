import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {build} from './build.mjs';
import {review} from './review.mjs';
import {requireThat} from './plan.mjs';

export function demoManifest(){
  return {version:1,video:{width:320,height:240,fps:12},
    scenes:['244870','263F40','703F29'].map((color,i)=>({
      id:['intro','diagram','outro'][i],frames:24,kind:'color',color
    }))};
}

// Reproducible first-run exercise. Never reads or edits an existing project,
// never uses the shared cache, and leaves the user's files alone.
export async function demo({directory}={}){
  let top;
  if(directory!==undefined){
    requireThat(directory.trim().length>0,'--directory must name a new folder');
    const requested=path.resolve(directory);
    requireThat(!fs.existsSync(requested),'demo directory already exists; choose a new directory');
    fs.mkdirSync(requested); // exclusive, parent must already exist
    top=fs.realpathSync(requested);
  }else top=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'renderdelta-demo-')));
  const root=path.join(top,'project'),cache=path.join(top,'cache');
  fs.mkdirSync(root);
  const manifest=path.join(root,'renderdelta.json'),before=path.join(root,'before.mp4'),
    after=path.join(root,'after.mp4'),sheet=path.join(root,'review.svg'),
    reportFile=path.join(top,'report.json');
  const doc=demoManifest();
  const save=()=>fs.writeFileSync(manifest,JSON.stringify(doc,null,2)+'\n');
  save();
  const flags={manifest,cache};
  const cold=await build({...flags,output:before});
  const warm=await build({...flags,output:before});
  doc.scenes[1].color='884422';
  save();
  const edited=await build({...flags,output:after,verify:true});
  const visualReview=review({manifest,before,after,sheet});
  requireThat(cold.rendered===3&&warm.hits===3&&edited.rendered===1&&edited.hits===2,
    'unexpected demo cache results');
  requireThat(edited.verification.identical&&visualReview.changedScenes===1&&visualReview.changedFrames===24
    &&visualReview.scenes.find(s=>s.id==='diagram')?.changedFrames===24,'unexpected demo visual verification results');
  const report={kind:'synthetic-color-scene-demo',directory:top,manifest,before,after,
    contactSheet:visualReview.contactSheet,reportFile,
    cold,warm,edited,visualReview,scope:'Local synthetic fixture; not a Remotion or production benchmark.'};
  fs.writeFileSync(reportFile,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
  return report;
}
