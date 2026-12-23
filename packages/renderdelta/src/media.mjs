import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {requireThat} from './plan.mjs';
export function command(exe,args,opts={}) {
  const result=spawnSync(exe,args,{encoding:'utf8',maxBuffer:64*1024*1024,...opts});
  if(result.status!==0) throw Error(exe+' failed: '+(result.error?.message??result.stderr??'unknown error').slice(-5000));
  return result.stdout;
}
export function findExe(name) {
  const p=process.env.PATH?.split(path.delimiter).map(d=>path.join(d,name)).find(p=>{try{fs.accessSync(p,fs.constants.X_OK);return fs.statSync(p).isFile();}catch{return false;}});
  requireThat(p,'missing executable: '+name);
  return fs.realpathSync(p);
}
export function streams(probe,file,decode=false) {
  return JSON.parse(command(probe,['-v','error',...(decode?['-count_frames']:[]),'-show_streams','-show_data','-of','json',file])).streams;
}
export function signature(probe,file,v,frames,decode=false) {
  const a=streams(probe,file,decode);requireThat(a.length===1,'silent one-video-stream contract: '+file);
  const s=a[0];
  for(const [k,x] of Object.entries({codec_type:'video',codec_name:'h264',width:v.width,height:v.height,pix_fmt:'yuv420p',color_range:'tv',color_space:'bt709',color_primaries:'bt709',color_transfer:'bt709',has_b_frames:0,avg_frame_rate:v.fps+'/1',time_base:'1/'+(v.fps*1000)}))requireThat(s[k]===x,'stream mismatch '+k+' (got '+s[k]+', expected '+x+'): '+file);
  requireThat(Number(s[decode?'nb_read_frames':'nb_frames'])===frames && Number(s.duration_ts)===frames*1000,'frame count or duration mismatch: '+file);
  return JSON.stringify(Object.fromEntries(['codec_name','width','height','pix_fmt','profile','level','time_base','sample_aspect_ratio','extradata','color_space','color_range','color_primaries','color_transfer'].map(k=>[k,s[k]??null])));
}
export function normalize(ffmpeg,probe,source,out,v,scene) {
  const args=source?['-i',source]:['-f','lavfi','-i','color=c=0x'+scene.color+':s='+v.width+'x'+v.height+':r='+v.fps+',format=rgb24'];
  // Generate synthetic colors in RGB to avoid implicit YUV metadata. For legacy
  // untagged source YUV assume BT.601; explicitly convert known matrices/ranges.
  let inputMatrix='bt601',srgbConversion=null;
  if(source) {
    const s=streams(probe,source,true);
    requireThat(s.length===1&&s[0].codec_type==='video'&&s[0].width===v.width&&s[0].height===v.height&&s[0].avg_frame_rate===v.fps+'/1'&&Number(s[0].nb_read_frames)===scene.frames,'Remotion output must match manifest exactly (silent, dimensions, fps, frames)');
    const {color_primaries:primaries,color_transfer:transfer,color_space:matrix}=s[0];
    const unspecified=value=>value===undefined||value==='unknown'||value==='unspecified';
    requireThat(!['smpte2084','arib-std-b67'].includes(transfer),'HDR source is outside the SDR alpha contract');
    // Swscale converts range/matrix, not transfer curves. Explicit sRGB
    // (same chromaticity as BT.709) uses a real transfer conversion below;
    // all other explicitly different gamuts or curves are rejected.
    requireThat(unspecified(primaries)||primaries==='bt709','non-BT.709 primaries are outside the SDR alpha contract: '+primaries);
    requireThat(unspecified(transfer)||transfer==='bt709'||transfer==='iec61966-2-1','non-BT.709 transfer is outside the SDR alpha contract: '+transfer);
    requireThat(unspecified(matrix)||['bt709','bt470bg','smpte170m'].includes(matrix),'unsupported source color matrix: '+matrix);
    if(matrix==='bt709')inputMatrix='bt709';
    if(transfer==='iec61966-2-1'){
      // The headless shell can emit explicitly sRGB-tagged SDR H.264.
      // colorspace performs the sRGB inverse EOTF and BT.709 OETF (fast=0);
      // do not just relabel these differently encoded sample values.
      requireThat(/^yuvj?(420|422|444)p$/.test(s[0].pix_fmt),'sRGB transfer conversion requires supported 8-bit planar YUV input: '+s[0].pix_fmt);
      requireThat(unspecified(s[0].color_range)||['tv','pc'].includes(s[0].color_range),'unsupported source color range: '+s[0].color_range);
      const sourceRange=s[0].color_range==='pc'||(unspecified(s[0].color_range)&&s[0].pix_fmt.startsWith('yuvj'))?'pc':'tv';
      const sourceMatrix=unspecified(matrix)?'smpte170m':matrix;
      srgbConversion='colorspace=ispace='+sourceMatrix+':iprimaries=bt709:itrc=iec61966-2-1:irange='+sourceRange+':all=bt709:range=tv:format=yuv420p:fast=0';
    }
  }
  const convert=srgbConversion??('scale=in_range=auto:out_range=tv:in_color_matrix='+inputMatrix+':out_color_matrix=bt709');
  command(ffmpeg,['-hide_banner','-v','error','-nostdin','-y',...args,'-map','0:v:0','-an','-sn','-dn','-map_metadata','-1','-vf',convert+',setsar=1,format=yuv420p,setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709','-frames:v',String(scene.frames),'-c:v','libx264','-pix_fmt','yuv420p','-color_range','tv','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-x264-params','colorprim=bt709:transfer=bt709:colormatrix=bt709:fullrange=off','-preset','fast','-crf','18','-threads','2','-bf','0','-g',String(v.fps*2),'-sc_threshold','0','-video_track_timescale',String(v.fps*1000),'-movflags','+faststart+write_colr',out]);
  signature(probe,out,v,scene.frames,true);
}
export function assemble(ffmpeg,probe,files,list,out,v,frames) {
  // The list only uses hex cache file names, relative to its directory.
  fs.writeFileSync(list,files.map(file=>'file '+path.basename(file)).join('\n')+'\n');
  command(ffmpeg,['-hide_banner','-v','error','-nostdin','-y','-f','concat','-safe','1','-i',list,'-map','0:v:0','-c','copy','-map_metadata','-1','-video_track_timescale',String(v.fps*1000),'-movflags','+faststart+write_colr',out]);
  signature(probe,out,v,frames,true);
}
export function frames(ffmpeg,file){
  const lines=command(ffmpeg,['-v','error','-i',file,'-map','0:v:0','-f','framemd5','-']).split('\n').filter(x=>x&&!x.startsWith('#'));
  return lines.map(l=>l.split(',').slice(1).map(x=>x.trim()).join(','));
}
export function compare(ffmpeg,a,b){
  const x=frames(ffmpeg,a),y=frames(ffmpeg,b);
  const count=x.filter((h,i)=>h===y[i]).length,firstDifferences=[];
  for(let i=0;i<Math.max(x.length,y.length)&&firstDifferences.length<20;i++)if(x[i]!==y[i])firstDifferences.push(i);
  return {frames:x.length,cleanFrames:y.length,matched:count,identical:x.length===y.length&&count===x.length,firstDifferences};
}
