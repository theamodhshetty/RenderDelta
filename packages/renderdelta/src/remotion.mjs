import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {command} from './media.mjs';
import {requireThat,shaFile} from './plan.mjs';
export function identify(root,browser){
  const require=createRequire(path.join(root,'package.json'));
  const bundler=require.resolve('@remotion/bundler'),renderer=require.resolve('@remotion/renderer');
  const versions={};
  for(const pkg of ['remotion','@remotion/bundler','@remotion/renderer']){
    const file=path.join(root,'node_modules',pkg,'package.json');
    requireThat(fs.existsSync(file),'install pinned '+pkg+' in the project using npm ci');
    versions[pkg]=JSON.parse(fs.readFileSync(file,'utf8')).version;
  }
  requireThat(new Set(Object.values(versions)).size===1,'Remotion package versions must match');
  requireThat(browser,'provide --browser or RENDERDELTA_BROWSER with a local Chrome/Chromium executable');
  const bin=fs.realpathSync(path.resolve(browser));
  const identity={versions,browser:command(bin,['--version']).trim(),browserExecutable:shaFile(bin),rendererEntry:shaFile(renderer),bundlerEntry:shaFile(bundler)};
  return {identity,bin,bundler,renderer};
}
export async function adapter(info,root,entry,video){
  // Project code runs with the current user's permissions. Only call after
  // explicit project trust. No package downloading or external commands from manifest.
  const r=await import(pathToFileURL(info.renderer).href),b=await import(pathToFileURL(info.bundler).href);
  const renderer=r.default??r,bundler=b.default??b;
  const serveUrl=await bundler.bundle({entryPoint:path.join(root,entry),rootDir:root,onProgress:()=>{}});
  return {async inspect(id){return renderer.selectComposition({serveUrl,id,inputProps:{},browserExecutable:info.bin,logLevel:'error'});},async render(scene,out){
    const composition=await renderer.selectComposition({serveUrl,id:scene.composition,inputProps:scene.props,browserExecutable:info.bin,logLevel:'error'});
    requireThat(composition.durationInFrames===scene.frames&&composition.width===video.width&&composition.height===video.height&&composition.fps===video.fps,'composition does not match declared dimensions, fps or duration: '+scene.id);
    await renderer.renderMedia({serveUrl,composition,inputProps:scene.props,codec:'h264',outputLocation:out,browserExecutable:info.bin,muted:true,concurrency:2,overwrite:true,logLevel:'error'});
  },close(){if(path.isAbsolute(serveUrl)&&path.basename(serveUrl).startsWith('remotion-webpack-bundle-'))fs.rmSync(serveUrl,{recursive:true,force:true});}};
}

export async function generateManifest({root,entry,ids,moduleSpec,browser,trust}){
  requireThat(trust,'Remotion executes project code; use --trust-project only for a trusted project');
  requireThat(Array.isArray(ids)&&ids.length>0&&new Set(ids).size===ids.length&&ids.every(id=>/^[a-zA-Z0-9_-]+$/.test(id)),'specify a unique ordered list of independent composition IDs (--scenes A,B,C)');
  requireThat(typeof entry==='string'&&!path.isAbsolute(entry),'entry must be project-relative');
  // Validate the exact entry prior to running any trusted project code.
  const {local}=await import('./plan.mjs');local(root,entry);
  const modules=new Map();
  if(moduleSpec!==undefined){
    for(const item of moduleSpec.split(',')){
      const parts=item.split('=');
      requireThat(parts.length===2&&ids.includes(parts[0].trim())&&!modules.has(parts[0].trim()),'--modules requires unique Composition=project-relative-file mappings');
      const file=parts[1].trim();local(root,file);modules.set(parts[0].trim(),file);
    }
    requireThat(modules.size===ids.length,'--modules must map every requested composition');
  }
  const folder=path.posix.dirname(entry);
  requireThat(folder!=='.','put the entry and source in an explicit dependency directory (e.g. src/index.tsx)');
  const info=identify(root,browser),a=await adapter(info,root,entry,null);
  try{
    const metadata=[];
    for(const id of ids)metadata.push(await a.inspect(id));
    const video={width:metadata[0].width,height:metadata[0].height,fps:metadata[0].fps};
    requireThat(metadata.every(m=>m.width===video.width&&m.height===video.height&&m.fps===video.fps),'selected compositions must have a common resolution and fps');
    const roots=[...new Set([folder,...['src','public'].filter(p=>fs.existsSync(path.join(root,p)))])];
    return {version:1,video,remotion:{entry,roots,globalDeps:[],scope:modules.size?'auto':'global'},scenes:metadata.map((m,i)=>({id:ids[i],kind:'remotion',composition:ids[i],frames:m.durationInFrames,props:{},deps:[],...(modules.size?{module:modules.get(ids[i])}:{})}))};
  }finally{a.close();}
}
