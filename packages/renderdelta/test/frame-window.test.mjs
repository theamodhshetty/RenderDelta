import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sceneWindow} from './frame-window.mjs';

const records=(first,count)=>Array.from({length:count},(_,i)=>{
  const n=first+i, md5=(i+1).toString(16).padStart(32,'0');
  return [n,n,1,115200,md5].join(',');
});
test('relocated scene has identical pixels at the new timestamps, while malformed timing fails',()=>{
  const before=[...records(0,24),...records(24,24)];
  const after=[...records(0,24),...records(24,24)];
  assert.notDeepEqual(before.slice(0,24),after.slice(24,48));
  assert.deepEqual(sceneWindow(before,0,24),sceneWindow(after,24,24));
  assert.throws(()=>sceneWindow(after,24,25),/scene frame count/);
  const invalid=[...after];
  invalid[24]=invalid[24].replace('24,24,1','24,23,1');
  assert.throws(()=>sceneWindow(invalid,24,24),/scene PTS/);
  invalid[24]=after[24].replace('24,24,1','24,24,2');
  assert.throws(()=>sceneWindow(invalid,24,24),/frame duration/);
  invalid[24]=after[24].replace(/.$/,'f');
  assert.notDeepEqual(sceneWindow(before,0,24),sceneWindow(invalid,24,24));
});
