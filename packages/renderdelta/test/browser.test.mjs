import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {identify} from '../src/remotion.mjs';
const version='158.0.8127.2-remotion-v3';
test('browser resolver uses project root, never installs and accepts only pinned shell path',()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'rd-browser-test-')),cwd=process.cwd();
  const put=(rel,content,mode=0o644)=>{const full=path.join(root,rel);fs.mkdirSync(path.dirname(full),{recursive:true});fs.writeFileSync(full,content,{mode});return full;};
  try{
    put('package.json','{}');
    for(const pkg of ['remotion','@remotion/bundler','@remotion/renderer']){
      put('node_modules/'+pkg+'/package.json',JSON.stringify({version:'4.0.550',main:'dist/index.js'}));
      put('node_modules/'+pkg+'/dist/index.js','module.exports={};');
    }
    put('node_modules/@remotion/renderer/dist/browser/BrowserFetcher.js',`
      const fs=require('node:fs'),path=require('node:path');
      exports.getPlatform=()=> 'fake';
      exports.getExpectedVersion=()=> '${version}';
      exports.getRevisionInfo=()=>{const folderPath=path.join(process.cwd(),'node_modules/.remotion/shell/fake');
      const executablePath=path.join(folderPath,'headless_shell');
      return {folderPath,executablePath,local:fs.existsSync(executablePath)};};
      exports.downloadBrowser=()=>{throw Error('unexpected download');};
    `);
    assert.throws(()=>identify(root),/Install Remotion's pinned Chrome Headless Shell explicitly/);
    assert.equal(process.cwd(),cwd);
    put('node_modules/.remotion/shell/VERSION',version);
    const shell=put('node_modules/.remotion/shell/fake/headless_shell','#!/bin/sh\nprintf "Chromium 158.0.8127.2\\n"\n',0o755);
    const desktop=put('desktop-chrome','#!/bin/sh\nexit 121\n',0o755);
    const a=identify(root);assert.equal(a.bin,fs.realpathSync(shell));assert.equal(a.identity.browserPin,version);
    assert.equal(identify(root,shell).identity.browserExecutable,a.identity.browserExecutable);
    assert.throws(()=>identify(root,desktop),/must point to Remotion's installed Chrome Headless Shell/);
    fs.appendFileSync(shell,'# changed bytes\n');assert.notEqual(identify(root).identity.browserExecutable,a.identity.browserExecutable);
    put('node_modules/.remotion/shell/VERSION','wrong');assert.throws(()=>identify(root),/installation marker/);
    assert.equal(process.cwd(),cwd);
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});
