import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createRequire} from 'node:module';
import {plan} from '../src/plan.mjs';
const require=createRequire(import.meta.url);
const parserDir=path.dirname(require.resolve('@babel/parser/package.json'));
function withProject(fn){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'rd-auto-test-'));
  try {
    const put=(p,s)=>{const full=path.join(root,p);fs.mkdirSync(path.dirname(full),{recursive:true});fs.writeFileSync(full,s);};
    put('package.json','{}');put('package-lock.json','{}');
    put('node_modules/@remotion/bundler/package.json','{"version":"4.0.550"}');
    fs.mkdirSync(path.join(root,'node_modules','@babel'),{recursive:true});
    fs.cpSync(parserDir,path.join(root,'node_modules','@babel','parser'),{recursive:true});
    put('src/index.tsx',`import React from 'react';
import {Composition, registerRoot} from 'remotion';
import A from './A'; import B from './B'; import C from './C';
const Root = () => <><Composition id="A" component={A} width={320} height={240} fps={12} durationInFrames={24}/><Composition id="B" component={B} width={320} height={240} fps={12} durationInFrames={24}/><Composition id="C" component={C} width={320} height={240} fps={12} durationInFrames={24}/></>;
registerRoot(Root);`);
    for (const i of ['A','B','C']) put(`src/${i}.tsx`,`import React from 'react'; import {theme} from './theme'; ${i==='B'?"import {helper} from './helper';":''} export default function ${i}(){return <div>{theme}${i==='B'?'{helper()}':''}</div>}`);
    put('src/theme.ts',"export const theme = 'theme';");
    put('src/helper.ts',"import {deep} from './deep'; export function helper(){return deep();}");
    put('src/deep.ts',"export function deep(){return 'deep';}");
    put('src/style.css','body {color: red;}');put('public/font.woff2','font');
    const doc={version:1,video:{width:320,height:240,fps:12},remotion:{entry:'src/index.tsx',roots:['src'],globalDeps:[],scope:'auto'},scenes:['A','B','C'].map(id=>({id,kind:'remotion',composition:id,module:`src/${id}.tsx`,frames:24,props:{},deps:[]}))};
    const tool={renderer:'test'};
    const initial=()=>Object.fromEntries(plan(doc,root,tool).map(s=>[s.id,s]));
    const result=prior=>plan(doc,root,tool,prior).map(s=>({id:s.id,changed:s.key!==prior[s.id].key,scope:s.dependencyScope}));
    fn({root,put,doc,tool,initial,result});
  }finally{fs.rmSync(root,{recursive:true,force:true});}
}
const scopedB=[{id:'A',changed:false,scope:'auto'},{id:'B',changed:true,scope:'auto'},{id:'C',changed:false,scope:'auto'}];
test('auto only rebuilds B after B module or transitive dependency changes',()=>withProject(({root,put,initial,result})=>{
  const old=initial();put('src/B.tsx',fs.readFileSync(path.join(root,'src/B.tsx'),'utf8')+'\n// B edit');assert.deepEqual(result(old),scopedB);
  const next=initial();put('src/deep.ts',"export function deep(){return 'new deep';}");assert.deepEqual(result(next),scopedB);
}));
test('auto invalidates every scene for shared imports, global source, assets and lockfile',()=>withProject(({put,initial,result})=>{
  for(const [file,value] of [['src/theme.ts',"export const theme='new';"],['src/style.css','body{color:blue}'],['public/font.woff2','new font'],['package-lock.json','{"lockfileVersion":3}'],['src/new.ts','export const newlyAdded=1;']]){
    const old=initial();put(file,value);assert.ok(result(old).every(s=>s.changed&&s.scope==='auto'),file);
  }
}));
test('auto falls back to global on computed imports, side effects, and mismatched binding',()=>withProject(({root,put,doc,initial,result})=>{
  const original=fs.readFileSync(path.join(root,'src/B.tsx'),'utf8');
  for(const source of [original+'\nexport async function load(path){return import(path)}',original+'\nconsole.log("side effect")',original+'\nexport const sideEffect=(() => 1)();']){
    put('src/B.tsx',original);const old=initial();put('src/B.tsx',source);assert.ok(result(old).every(s=>s.changed&&s.scope==='global'),source);assert.ok(Object.values(initial()).every(s=>s.cache==='never'));
  }
  put('src/B.tsx',original);const old=initial();doc.scenes[1].module='src/A.tsx';assert.ok(result(old).every(s=>s.changed&&s.scope==='global'));
}));
test('declared with verified graph cannot omit a transitive exclusive dependency',()=>withProject(({doc,tool,root})=>{
  doc.remotion.scope='declared';doc.scenes[0].deps=['src/A.tsx'];doc.scenes[1].deps=['src/B.tsx','src/helper.ts'];doc.scenes[2].deps=['src/C.tsx'];
  assert.throws(()=>plan(doc,root,tool),/undeclared dependency.*src\/deep.ts/);
  doc.scenes[1].deps.push('src/deep.ts');assert.ok(plan(doc,root,tool).every(s=>s.dependencyScope==='declared'));
}));

test('a shadowing .web.js or package browser mapping cannot leave a false hit',()=>withProject(({put,initial,result})=>{
  const old=initial();put('src/deep.web.js','export const deep=()=>1;');assert.ok(result(old).every(s=>s.changed&&s.scope==='global'));
}));
test('package resolution overrides are not treated as a static graph',()=>withProject(({put,initial,result})=>{
  const old=initial();put('package.json','{"browser":{"./src/deep.ts":"./src/theme.ts"}}');assert.ok(result(old).every(s=>s.changed&&s.scope==='global'));
}));
test('parser absence is fail-closed and does not load a parent parser',()=>withProject(({root,initial,result})=>{
  const old=initial();fs.rmSync(path.join(root,'node_modules'),{recursive:true,force:true});assert.ok(result(old).every(s=>s.changed&&s.scope==='global'));assert.ok(Object.values(initial()).every(s=>s.cache==='never'));
}));

test('unverified Remotion resolver versions fail closed',()=>withProject(({put,initial,result})=>{
  const old=initial();put('node_modules/@remotion/bundler/package.json','{"version":"4.0.551"}');assert.ok(result(old).every(s=>s.changed&&s.scope==='global'));
}));


test('canonical project containment works through a symlinked root path',()=>withProject(({root,doc,tool})=>{
  const top=fs.mkdtempSync(path.join(os.tmpdir(),'rd-root-alias-'));
  try{
    const alias=path.join(top,'project');fs.symlinkSync(root,alias,'dir');
    assert.ok(plan(doc,alias,tool).every(s=>s.dependencyScope==='auto'));
  }finally{fs.rmSync(top,{recursive:true,force:true});}
}));

test('explicit timeline inputs invalidate on timing and ordering changes, not ordinary edits',()=>withProject(({doc,tool,root,initial})=>{
  doc.scenes[1].timeline=true;
  const old=initial();
  assert.deepEqual(old.B.props.renderDeltaTimeline,{
    index:1,startFrame:24,sceneFrames:24,totalFrames:72,sceneCount:3,
    scenes:[{id:'A',startFrame:0,frames:24},{id:'B',startFrame:24,frames:24},{id:'C',startFrame:48,frames:24}]
  });
  assert.equal(doc.scenes[1].props.renderDeltaTimeline,undefined);
  doc.scenes[0].frames=30;
  const shifted=initial();assert.notEqual(shifted.B.key,old.B.key);assert.equal(shifted.B.props.renderDeltaTimeline.startFrame,30);
  assert.equal(shifted.B.props.renderDeltaTimeline.totalFrames,78);assert.equal(shifted.C.key,old.C.key);
  doc.scenes=[doc.scenes[1],doc.scenes[0],doc.scenes[2]];
  const reordered=initial();assert.notEqual(reordered.B.key,shifted.B.key);assert.equal(reordered.B.props.renderDeltaTimeline.startFrame,0);
  assert.equal(reordered.A.key,shifted.A.key);assert.equal(reordered.C.key,shifted.C.key);
  doc.scenes[1].props={caption:'ordinary edit'};
  const edited=initial();assert.equal(edited.B.key,reordered.B.key);assert.notEqual(edited.A.key,reordered.A.key);
  doc.scenes[0].props.renderDeltaTimeline={startFrame:999};
  assert.throws(()=>plan(doc,root,tool),/reserved input prop/);
  delete doc.scenes[0].props.renderDeltaTimeline;
  doc.transitions=[{from:'B',to:'A',frames:6}];
  assert.throws(()=>plan(doc,root,tool),/unknown or missing manifest field/);
}));
