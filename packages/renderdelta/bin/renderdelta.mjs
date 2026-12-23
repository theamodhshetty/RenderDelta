#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {parseArgs} from 'node:util';
import {build,dryPlan,context} from '../src/build.mjs';
import {validate,requireThat} from '../src/plan.mjs';
import {review} from '../src/review.mjs';
import {watch} from '../src/watch.mjs';
import {generateManifest} from '../src/remotion.mjs';
import {mix} from '../src/audio.mjs';
import {demo,demoManifest} from '../src/demo.mjs';
import {command,findExe} from '../src/media.mjs';

const help=`RenderDelta 0.2.0-alpha.0 · experimental local scene builder

  renderdelta demo [--directory NEW_DIRECTORY]
  renderdelta doctor [--manifest renderdelta.json] [--browser PATH] [--trust-project]
  renderdelta init --from scenes.json [--manifest renderdelta.json]
  renderdelta init --demo [--manifest renderdelta.json]
  renderdelta init --remotion --entry src/index.tsx --scenes Intro,Diagram,Outro [--modules Intro=src/Intro.tsx,Diagram=src/Diagram.tsx,Outro=src/Outro.tsx] --trust-project --browser PATH
  renderdelta plan [--manifest renderdelta.json] [--cache DIRECTORY] [--output FILE]
  renderdelta render [--manifest renderdelta.json] [--cache DIRECTORY] [--output FILE] [--verify]
  renderdelta verify [same options as render]
  renderdelta watch [render options] [--interval 1500] [--max-builds N]
  renderdelta mix --video SILENT.mp4 --audio-plan tracks.json --output FINAL.mp4
  renderdelta review --before VIDEO --after VIDEO [--sheet review.svg] [--manifest renderdelta.json]

For Remotion: add --trust-project and provide --browser PATH (or RENDERDELTA_BROWSER).
Cache is outside the project by default. No shell commands in manifests.
The prototype requires trusted independent scenes, silent video, integer fps, and explicit
dependencies. Opt in with "timeline": true per Remotion scene to receive a keyed layout prop.
Overlapping cross-scene transitions are unsupported. --verify checks every decoded frame.
`;
const opts={directory:{type:'string'},video:{type:'string'},'audio-plan':{type:'string'},remotion:{type:'boolean'},entry:{type:'string',default:'src/index.tsx'},scenes:{type:'string'},modules:{type:'string'},interval:{type:'string',default:'1500'},'max-builds':{type:'string'},before:{type:'string'},after:{type:'string'},sheet:{type:'string'},manifest:{type:'string',default:'renderdelta.json'},from:{type:'string'},demo:{type:'boolean'},cache:{type:'string'},output:{type:'string'},browser:{type:'string',default:process.env.RENDERDELTA_BROWSER},'trust-project':{type:'boolean'},force:{type:'boolean'},verify:{type:'boolean'},help:{type:'boolean'},version:{type:'boolean'}};
try{
  const {positionals,values}=parseArgs({options:opts,allowPositionals:true});
  const cmd=positionals[0];
  const options={manifest:values.manifest,cache:values.cache,output:values.output??'renderdelta-out/video.mp4',browser:values.browser,trust:values['trust-project'],verify:values.verify||cmd==='verify',force:values.force};
  requireThat(positionals.length<=1,'expected one command; see --help');
  if(values.version)console.log('0.2.0-alpha.0');
  else if(values.help||!cmd)console.log(help);
  else if(cmd==='demo')console.log(JSON.stringify(await demo({directory:values.directory}),null,2));
  else if(cmd==='init'){
    requireThat(!values.modules||values.remotion,'--modules is only valid for init --remotion');
    requireThat([values.demo,values.from,values.remotion].filter(Boolean).length===1,'choose exactly one: --demo, --from scenes.json, or --remotion');
    const target=path.resolve(values.manifest),root=fs.realpathSync(path.dirname(target));
    requireThat(!fs.existsSync(target),'EEXIST: manifest already exists; refusing to overwrite');
    const doc=values.remotion?await generateManifest({root,entry:values.entry,ids:values.scenes?.split(',').map(s=>s.trim()),moduleSpec:values.modules,browser:values.browser,trust:values['trust-project']}):values.demo?demoManifest():JSON.parse(fs.readFileSync(path.resolve(values.from),'utf8'));
    validate(doc,root);
    fs.writeFileSync(target,JSON.stringify(doc,null,2)+'\n',{flag:'wx'});
    console.log(JSON.stringify({manifest:target,scenes:doc.scenes.length}));
  }
  else if(cmd==='doctor'){
    const ffmpeg=findExe('ffmpeg'),ffprobe=findExe('ffprobe');
    const report={node:process.version,ffmpeg:command(ffmpeg,['-version']).split('\n')[0],ffprobe:command(ffprobe,['-version']).split('\n')[0],x264:command(ffmpeg,['-hide_banner','-encoders']).includes('libx264')};
    requireThat(report.x264,'FFmpeg requires libx264');
    if(fs.existsSync(options.manifest)){const c=context(options);report.project={scenes:c.doc.scenes.length,remotion:c.info?.identity.versions??null};}
    console.log(JSON.stringify(report,null,2));
  }
  else if(cmd==='mix')console.log(JSON.stringify(mix({manifest:values.manifest,video:values.video,plan:values['audio-plan'],output:values.output}),null,2));
  else if(cmd==='watch')await watch(options,{interval:Number(values.interval),maxBuilds:values['max-builds']===undefined?Infinity:Number(values['max-builds'])});
  else if(cmd==='review')console.log(JSON.stringify(review({manifest:values.manifest,before:values.before,after:values.after,sheet:values.sheet}),null,2));
  else if(cmd==='plan')console.log(JSON.stringify(dryPlan(options),null,2));
  else if(cmd==='render'||cmd==='verify')console.log(JSON.stringify(await build(options),null,2));
  else throw Error('unknown command: '+cmd+'; see --help');
}catch(e){console.error('RenderDelta: '+e.message);process.exitCode=1;}
