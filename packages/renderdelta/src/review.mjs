import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {validate,requireThat,within} from './plan.mjs';
import {findExe,signature,frames,command} from './media.mjs';

const xml=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
function still(ffmpeg,file,n,width,height){
  // Select by decoded frame number, not an approximate timestamp.
  const bytes=command(ffmpeg,['-v','error','-i',file,'-map','0:v:0','-vf','select=eq(n\\,'+n+'),scale='+width+':'+height+':flags=lanczos','-frames:v','1','-c:v','png','-f','image2pipe','-'],{encoding:null});
  requireThat(bytes.length>8,'failed to extract review image');
  return 'data:image/png;base64,'+bytes.toString('base64');
}
export function review({manifest,before,after,sheet}){
  requireThat(before&&after,'review requires --before and --after');
  const source=fs.realpathSync(path.resolve(manifest)),root=path.dirname(source);
  const doc=validate(JSON.parse(fs.readFileSync(source,'utf8')),root),v=doc.video;
  const a=fs.realpathSync(path.resolve(before)),b=fs.realpathSync(path.resolve(after));
  const ffmpeg=findExe('ffmpeg'),probe=findExe('ffprobe'),total=doc.scenes.reduce((n,s)=>n+s.frames,0);
  signature(probe,a,v,total,true);signature(probe,b,v,total,true);
  const left=frames(ffmpeg,a),right=frames(ffmpeg,b);
  requireThat(left.length===total&&right.length===total,'decoded frame count does not match manifest');
  let offset=0;
  const scenes=doc.scenes.map(s=>{
    const start=offset,end=offset+s.frames;offset=end;
    let changed=0,first=-1;
    for(let i=start;i<end;i++){if(left[i]!==right[i]){changed++;if(first<0)first=i;}}
    return {id:s.id,startFrame:start,frames:s.frames,changedFrames:changed,firstChangedFrame:first<0?null:first};
  });
  const difference=scenes.filter(s=>s.changedFrames>0);let contactSheet=null;
  if(sheet&&difference.length){
    const full=path.resolve(sheet);requireThat(full.endsWith('.svg'),'contact sheet must end in .svg');
    const inputs=[source,a,b,...(doc.remotion?.globalDeps??[]).map(p=>path.resolve(root,p)),...doc.scenes.flatMap(s=>(s.deps??[]).map(p=>path.resolve(root,p)))];
    requireThat(!inputs.includes(full),'contact sheet cannot replace project input');
    if(doc.remotion)for(const p of [...doc.remotion.roots,'src','public'])requireThat(!within(path.resolve(root,p),full),'contact sheet must be outside source roots');
    const parent=path.dirname(full);fs.mkdirSync(parent,{recursive:true});requireThat(!fs.existsSync(full)||!fs.lstatSync(full).isSymbolicLink(),'contact sheet target is a symlink');
    const samples=difference.slice(0,12),w=360,h=Math.max(1,Math.round(w*v.height/v.width)),row=h+62,svgWidth=w*2+64,svgHeight=104+row*samples.length;
    const images=samples.map((s,i)=>{
      const y=105+i*row,n=s.firstChangedFrame;
      const l=still(ffmpeg,a,n,w,h),r=still(ffmpeg,b,n,w,h);
      return '<text x="24" y="'+(y-10)+'" font-size="17" fill="#e8eef5">'+xml(s.id)+' · frame '+n+' · '+s.changedFrames+'/'+s.frames+' changed</text>'+
        '<image x="24" y="'+y+'" width="'+w+'" height="'+h+'" href="'+l+'"/>'+
        '<image x="'+(40+w)+'" y="'+y+'" width="'+w+'" height="'+h+'" href="'+r+'"/>';
    }).join('');
    const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+svgWidth+'" height="'+svgHeight+'" viewBox="0 0 '+svgWidth+' '+svgHeight+'"><rect width="100%" height="100%" fill="#0b1018"/><g font-family="system-ui,sans-serif"><text x="24" y="34" fill="#ffffff" font-size="24" font-weight="bold">RenderDelta · scene review</text><text x="24" y="64" fill="#94a3b8" font-size="16">BEFORE</text><text x="'+(40+w)+'" y="64" fill="#34d399" font-size="16">AFTER</text>'+images+'</g></svg>';
    const tmp=full+'.'+randomUUID()+'.tmp';try{fs.writeFileSync(tmp,svg,{flag:'wx'});fs.renameSync(tmp,full);contactSheet=full;}finally{fs.rmSync(tmp,{force:true});}
  }
  return {before:a,after:b,frames:total,scenes,changedScenes:difference.length,changedFrames:scenes.reduce((n,s)=>n+s.changedFrames,0),contactSheet,sheetSamples:contactSheet?Math.min(difference.length,12):0};
}
