import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {analyzeScoped} from './dependencies.mjs';

export const hash = value => createHash('sha256').update(value).digest('hex');
export function stable(value) {
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(k => JSON.stringify(k)+':'+stable(value[k])).join(',') + '}';
  return JSON.stringify(value);
}
export function shaFile(file) {
  const fd=fs.openSync(file,'r'), buffer=Buffer.allocUnsafe(1024*1024), h=createHash('sha256');
  try { for(let n; (n=fs.readSync(fd,buffer,0,buffer.length,null));) h.update(buffer.subarray(0,n)); return h.digest('hex'); }
  finally { fs.closeSync(fd); }
}
export function requireThat(condition,message) { if(!condition) throw Error(message); }
const own=(x,k)=>Object.hasOwn(x,k);
const obj=x=>x!==null && typeof x==='object' && !Array.isArray(x);
function keys(x,allowed,required) {
  requireThat(obj(x),'expected object');
  requireThat(Object.keys(x).every(k=>allowed.includes(k)) && required.every(k=>own(x,k)), 'unknown or missing manifest field: '+Object.keys(x).join(', '));
}
const int=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const str=x=>typeof x==='string'&&x.length>0;
const strings=x=>Array.isArray(x)&&x.every(str);
export function within(root,p) {const r=path.relative(root,p); return r===''||(!path.isAbsolute(r)&&r!=='..'&&!r.startsWith('..'+path.sep));}
export function local(root,rel,kind='file') {
  requireThat(str(rel)&&!path.isAbsolute(rel)&&!rel.includes('\\')&&path.posix.normalize(rel)===rel&&!rel.split('/').includes('..'), 'dependency must be a normalized project-relative path: '+rel);
  const full=path.resolve(root,rel);
  requireThat(within(root,full)&&full!==root,'dependency outside project: '+rel);
  // Reject symlinks even when the final target remains inside the project.
  let p=root; for(const part of path.relative(root,full).split(path.sep)) {p=path.join(p,part); requireThat(!fs.lstatSync(p).isSymbolicLink(),'symlink dependency: '+rel);}
  const s=fs.statSync(full);
  requireThat(kind==='dir'?s.isDirectory():s.isFile(),'invalid dependency: '+rel);
  return full;
}
function walk(root,rel) {
  const dir=local(root,rel,'dir');
  return fs.readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name)).flatMap(entry=>{
    const n=rel+'/'+entry.name;
    requireThat(!entry.isSymbolicLink(),'symlink dependency: '+n);
    if(entry.isDirectory()) return walk(root,n);
    requireThat(entry.isFile(),'unsupported dependency: '+n);
    return [n];
  });
}
export function validate(doc,root) {
  keys(doc,['version','video','remotion','scenes'],['version','video','scenes']);
  requireThat(doc.version===1,'unsupported manifest version');
  const v=doc.video; keys(v,['width','height','fps'],['width','height','fps']);
  requireThat([v.width,v.height].every(n=>int(n,2,8192)&&n%2===0)&&int(v.fps,1,120),'invalid video settings');
  requireThat(Array.isArray(doc.scenes)&&doc.scenes.length>0&&doc.scenes.length<=1000,'scenes must contain 1–1000 entries');
  const ids=new Set();
  for(const s of doc.scenes){
    keys(s,['id','frames','kind','color','composition','props','deps','cache','module','timeline'],['id','frames','kind']);
    requireThat(str(s.id)&&/^[a-zA-Z0-9_-]+$/.test(s.id)&&!ids.has(s.id)&&int(s.frames,1,216000),'invalid or duplicate scene: '+s.id);ids.add(s.id);
    requireThat(!own(s,'cache')||s.cache==='never','cache must be omitted or "never"');
    if(s.kind==='color'){keys(s,['id','frames','kind','color','cache'],['id','frames','kind','color']);requireThat(/^[a-fA-F0-9]{6}$/.test(s.color),'invalid color');}
    else if(s.kind==='remotion'){
      keys(s,['id','frames','kind','composition','props','deps','cache','module','timeline'],['id','frames','kind','composition','props','deps']);
      requireThat(str(s.composition)&&/^[a-zA-Z0-9_-]+$/.test(s.composition)&&obj(s.props)&&strings(s.deps),'invalid Remotion scene: '+s.id);
      for(const p of s.deps)local(root,p);
      if(own(s,'module'))local(root,s.module);
      requireThat(!own(s,'timeline')||s.timeline===true,'timeline must be omitted or true');
      requireThat(!own(s.props,'renderDeltaTimeline'),'renderDeltaTimeline is a reserved input prop');
      requireThat(doc.remotion,'Remotion settings required');
    }else throw Error('unsupported scene kind: '+s.kind);
  }
  if(doc.remotion){
    const r=doc.remotion; keys(r,['entry','roots','globalDeps','scope'],['entry','roots','globalDeps','scope']);
    requireThat(str(r.entry)&&strings(r.roots)&&r.roots.length>0&&strings(r.globalDeps)&&['global','declared','auto'].includes(r.scope),'invalid Remotion settings');
    local(root,r.entry);for(const p of r.roots)local(root,p,'dir');for(const p of r.globalDeps)local(root,p);
    local(root,'package.json');local(root,'package-lock.json');
    requireThat(r.roots.some(p=>within(path.join(root,p),path.join(root,r.entry))),'Remotion entry must be within a dependency root');
  }
  return doc;
}
const dig=obj=>hash(stable(obj));
const fileHashes=(root,files)=>Object.fromEntries([...new Set(files)].sort().map(n=>[n,shaFile(local(root,n))]));
export function plan(doc,root,tool,prior={},force=false) {
  validate(doc,root);
  let globals={},analysis={scope:'global',deps:{},reason:'conservative global scope'};
  if(doc.remotion){
    const r=doc.remotion;
    const known=['package.json','package-lock.json','remotion.config.ts','remotion.config.js','remotion.config.mjs','remotion.config.cjs','tsconfig.json','babel.config.js','vite.config.ts'].filter(p=>fs.existsSync(path.join(root,p)));
    const roots=[...new Set([...r.roots,...['src','public'].filter(p=>fs.existsSync(path.join(root,p)))])];
    const all=roots.flatMap(n=>walk(root,n));
    if(r.scope!=='global')analysis=analyzeScoped(root,doc,all);
    // Keep unknown and shared files global. User-declared deps can add inputs but
    // may never remove files from the verified closure or global fingerprint.
    if(analysis.scope==='declared')for(const scene of doc.scenes){
      for(const p of analysis.deps[scene.id]??[])requireThat((scene.deps??[]).includes(p),'undeclared dependency for '+scene.id+': '+p);
    }
    const scoped=new Set(Object.values(analysis.deps).flat());
    globals=fileHashes(root,[...all.filter(p=>!scoped.has(p)),r.entry,...r.globalDeps,...known]);
  }
  const globalKey=dig({schema:1,video:doc.video,remotion:doc.remotion??null,tool,globals,dependencyScope:analysis.scope,parserVersion:analysis.parserVersion??null});
  let startFrame=0;
  const layout=doc.scenes.map(s=>{const entry={id:s.id,startFrame,frames:s.frames};startFrame+=s.frames;return entry;});
  const totalFrames=startFrame;
  return doc.scenes.map((s,index)=>{
    const timeline=s.timeline?{index,startFrame:layout[index].startFrame,sceneFrames:s.frames,totalFrames,sceneCount:layout.length,scenes:layout}:null;
    const sceneKey=dig({scene:s,...(timeline?{timeline}:{}),deps:fileHashes(root,[...(s.deps??[]),...(analysis.deps[s.id]??[])])});
    const key=dig({globalKey,sceneKey});
    const old=Object.hasOwn(prior,s.id)?prior[s.id]:undefined;
    const fallback=s.kind==='remotion'&&doc.remotion?.scope!=='global'&&analysis.scope==='global';
    return {...s,...(timeline?{props:{...s.props,renderDeltaTimeline:timeline}}:{}),...(fallback?{cache:'never'}:{}),key,sceneKey,globalKey,dependencyScope:analysis.scope,scopeReason:analysis.reason,reason:s.cache==='never'||fallback?'volatile-inputs':force?'forced':!old?'new-scene':old.globalKey!==globalKey?'global-dependencies-changed':old.sceneKey!==sceneKey?'scene-changed':'unchanged'};
  });
}
