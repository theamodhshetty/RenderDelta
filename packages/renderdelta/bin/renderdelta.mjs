#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {parseArgs} from 'node:util';
import {build,dryPlan,context} from '../src/build.mjs';
import {validate,requireThat} from '../src/plan.mjs';
import {command,findExe} from '../src/media.mjs';

const help=`RenderDelta 0.2.0-alpha.0 · experimental local scene builder

  renderdelta doctor [--manifest renderdelta.json] [--browser PATH] [--trust-project]
  renderdelta init --from scenes.json [--manifest renderdelta.json]
  renderdelta init --demo [--manifest renderdelta.json]
  renderdelta plan [--manifest renderdelta.json] [--cache DIRECTORY] [--output FILE]
  renderdelta render [--manifest renderdelta.json] [--cache DIRECTORY] [--output FILE] [--verify]
  renderdelta verify [same options as render]

For Remotion: add --trust-project and provide --browser PATH (or RENDERDELTA_BROWSER).
Cache is outside the project by default. No shell commands in manifests.
The prototype requires trusted independent scenes, silent video, integer fps, and explicit
dependencies. --verify separately renders the same edit cleanly and checks every decoded frame.
`;
const opts={manifest:{type:'string',default:'renderdelta.json'},from:{type:'string'},demo:{type:'boolean'},cache:{type:'string'},output:{type:'string',default:'renderdelta-out/video.mp4'},browser:{type:'string',default:process.env.RENDERDELTA_BROWSER},'trust-project':{type:'boolean'},force:{type:'boolean'},verify:{type:'boolean'},help:{type:'boolean'},version:{type:'boolean'}};
try{
  const {positionals,values}=parseArgs({options:opts,allowPositionals:true});
  const cmd=positionals[0];
  const options={manifest:values.manifest,cache:values.cache,output:values.output,browser:values.browser,trust:values['trust-project'],verify:values.verify||cmd==='verify',force:values.force};
  requireThat(positionals.length<=1,'expected one command; see --help');
  if(values.version)console.log('0.2.0-alpha.0');
  else if(values.help||!cmd)console.log(help);
  else if(cmd==='init'){
    requireThat(Boolean(values.demo)!==Boolean(values.from),'choose exactly one: --demo or --from scenes.json');
    const target=path.resolve(values.manifest),root=fs.realpathSync(path.dirname(target));
    const doc=values.demo?{version:1,video:{width:320,height:240,fps:12},scenes:['244870','263F40','703F29'].map((color,i)=>({id:['intro','diagram','outro'][i],frames:24,kind:'color',color}))}:JSON.parse(fs.readFileSync(path.resolve(values.from),'utf8'));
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
  else if(cmd==='plan')console.log(JSON.stringify(dryPlan(options),null,2));
  else if(cmd==='render'||cmd==='verify')console.log(JSON.stringify(await build(options),null,2));
  else throw Error('unknown command: '+cmd+'; see --help');
}catch(e){console.error('RenderDelta: '+e.message);process.exitCode=1;}
