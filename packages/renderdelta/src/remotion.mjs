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
  return {async render(scene,out){
    const composition=await renderer.selectComposition({serveUrl,id:scene.composition,inputProps:scene.props,browserExecutable:info.bin,logLevel:'error'});
    requireThat(composition.durationInFrames===scene.frames&&composition.width===video.width&&composition.height===video.height&&composition.fps===video.fps,'composition does not match declared dimensions, fps or duration: '+scene.id);
    await renderer.renderMedia({serveUrl,composition,inputProps:scene.props,codec:'h264',outputLocation:out,browserExecutable:info.bin,muted:true,concurrency:2,overwrite:true,logLevel:'error'});
  },close(){if(path.isAbsolute(serveUrl)&&path.basename(serveUrl).startsWith('remotion-webpack-bundle-'))fs.rmSync(serveUrl,{recursive:true,force:true});}};
}
