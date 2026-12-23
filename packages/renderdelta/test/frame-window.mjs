import assert from 'node:assert/strict';

// Test-only helper for comparing a relocated scene's decoded frames.
// The complete export comparison still uses absolute PTS/DTS and frame hashes.
export function sceneWindow(records,start,count){
  const window=records.slice(start,start+count);
  assert.equal(window.length,count,'scene frame count');
  return window.map((record,index)=>{
    const fields=record.split(',');
    assert.equal(fields.length,5,'framemd5 row shape');
    const [dts,pts,duration,size,md5]=fields;
    assert.equal(Number(dts),start+index,'scene DTS');
    assert.equal(Number(pts),start+index,'scene PTS');
    assert.equal(Number(duration),1,'frame duration');
    assert.ok(Number.isSafeInteger(Number(size))&&Number(size)>0,'decoded frame size');
    assert.match(md5,/^[a-f0-9]{32}$/i,'decoded frame MD5');
    return [index,index,duration,size,md5].join(',');
  });
}
