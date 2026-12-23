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
  // The versioned resolver from Remotion 4.0.550 only checks a local
  // installation; unlike ensureBrowser(), it cannot download anything.
  requireThat(versions.remotion==='4.0.550','browser discovery has only been verified with Remotion 4.0.550; use matching pinned packages');
  const install=`Install Remotion's pinned Chrome Headless Shell explicitly from your project root: node --input-type=module -e "import {ensureBrowser} from '@remotion/renderer'; await ensureBrowser({chromeMode:'headless-shell'})"`;
  const resolver=require(path.join(path.dirname(renderer),'browser','BrowserFetcher.js'));
  const oldCwd=process.cwd();let revision;
  try{process.chdir(root);revision=resolver.getRevisionInfo({chromeMode:'headless-shell',version:null});}
  finally{process.chdir(oldCwd);}
  requireThat(revision.local,install);
  const bin=fs.realpathSync(revision.executablePath);
  fs.accessSync(bin,fs.constants.X_OK);
  // An override is allowed only when it identifies the very same pinned shell;
  // reject desktop Chrome (and wrappers whose target cannot be established).
  if(browser)requireThat(fs.realpathSync(path.resolve(browser))===bin,"--browser must point to Remotion's installed Chrome Headless Shell, not desktop Chrome");
  const expected=resolver.getExpectedVersion({version:null,chromeMode:'headless-shell',platform:resolver.getPlatform()});
  requireThat(fs.readFileSync(path.join(path.dirname(revision.folderPath),'VERSION'),'utf8').trim()===expected,'Chrome Headless Shell installation marker does not match the pinned version; '+install);
  const browserVersion=command(bin,['--version']).trim();
  requireThat(browserVersion.split(/\s+/).includes(expected.split('-remotion-')[0]),'Chrome Headless Shell version does not match the pinned version; '+install);
  const identity={versions,chromeMode:'headless-shell',browser:browserVersion,browserPin:expected,browserExecutable:shaFile(bin),rendererEntry:shaFile(renderer),bundlerEntry:shaFile(bundler)};
  return {identity,bin,bundler,renderer};
}
export async function adapter(info,root,entry,video){
  // Project code runs with the current user's permissions. Only call after
  // explicit project trust. No package downloading or external commands from manifest.
  const r=await import(pathToFileURL(info.renderer).href),b=await import(pathToFileURL(info.bundler).href);
  const renderer=r.default??r,bundler=b.default??b;
  const serveUrl=await bundler.bundle({entryPoint:path.join(root,entry),rootDir:root,onProgress:()=>{}});
  return {async inspect(id){return renderer.selectComposition({serveUrl,id,inputProps:{},browserExecutable:info.bin,chromeMode:'headless-shell',logLevel:'error'});},async render(scene,out){
    const composition=await renderer.selectComposition({serveUrl,id:scene.composition,inputProps:scene.props,browserExecutable:info.bin,chromeMode:'headless-shell',logLevel:'error'});
    requireThat(composition.durationInFrames===scene.frames&&composition.width===video.width&&composition.height===video.height&&composition.fps===video.fps,'composition does not match declared dimensions, fps or duration: '+scene.id);
    await renderer.renderMedia({serveUrl,composition,inputProps:scene.props,codec:'h264',outputLocation:out,browserExecutable:info.bin,chromeMode:'headless-shell',muted:true,concurrency:2,overwrite:true,logLevel:'error'});
  },close(){if(path.isAbsolute(serveUrl)&&path.basename(serveUrl).startsWith('remotion-webpack-bundle-'))fs.rmSync(serveUrl,{recursive:true,force:true});}};
}

export async function generateManifest({root,entry,ids,browser,trust}){
  requireThat(trust,'Remotion executes project code; use --trust-project only for a trusted project');
  requireThat(Array.isArray(ids)&&ids.length>0&&new Set(ids).size===ids.length&&ids.every(id=>/^[a-zA-Z0-9_-]+$/.test(id)),'specify a unique ordered list of independent composition IDs (--scenes A,B,C)');
  requireThat(typeof entry==='string'&&!path.isAbsolute(entry),'entry must be project-relative');
  // Validate the exact entry prior to running any trusted project code.
  const {local}=await import('./plan.mjs');local(root,entry);
  const folder=path.posix.dirname(entry);
  requireThat(folder!=='.','put the entry and source in an explicit dependency directory (e.g. src/index.tsx)');
  const info=identify(root,browser),a=await adapter(info,root,entry,null);
  try{
    const metadata=[];
    for(const id of ids)metadata.push(await a.inspect(id));
    const video={width:metadata[0].width,height:metadata[0].height,fps:metadata[0].fps};
    requireThat(metadata.every(m=>m.width===video.width&&m.height===video.height&&m.fps===video.fps),'selected compositions must have a common resolution and fps');
    const roots=[...new Set([folder,...['src','public'].filter(p=>fs.existsSync(path.join(root,p)))])];
    return {version:1,video,remotion:{entry,roots,globalDeps:[],scope:'global'},scenes:metadata.map((m,i)=>({id:ids[i],kind:'remotion',composition:ids[i],frames:m.durationInFrames,props:{},deps:[]}))};
  }finally{a.close();}
}
