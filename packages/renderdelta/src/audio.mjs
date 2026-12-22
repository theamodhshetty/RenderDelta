import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {local,requireThat,shaFile,validate} from './plan.mjs';
import {signature,streams,findExe,frames,command} from './media.mjs';

export function mix({manifest,video,plan,output}){
  requireThat(video&&plan&&output,'mix requires --video, --audio-plan and --output');
  const manifestPath=fs.realpathSync(path.resolve(manifest)),doc=validate(JSON.parse(fs.readFileSync(manifestPath,'utf8')),path.dirname(manifestPath));
  const v=doc.video,frameCount=doc.scenes.reduce((n,s)=>n+s.frames,0);
  const source=fs.realpathSync(path.resolve(video)),audioPlan=fs.realpathSync(path.resolve(plan)),root=path.dirname(audioPlan);
  const {tracks,...extra}=JSON.parse(fs.readFileSync(audioPlan,'utf8'));
  requireThat(Object.keys(extra).length===0&&Array.isArray(tracks)&&tracks.length>0&&tracks.length<=32,'audio plan requires 1–32 tracks');
  const ffmpeg=findExe('ffmpeg'),probe=findExe('ffprobe');
  signature(probe,source,v,frameCount,true);
  const samples=Math.round(frameCount*48000/v.fps);
  const inputs=tracks.map(t=>{
    requireThat(t&&Object.keys(t).every(k=>['file','offsetFrames','gainDb'].includes(k))&&Number.isSafeInteger(t.offsetFrames)&&t.offsetFrames>=0&&t.offsetFrames<frameCount&&Number.isFinite(t.gainDb)&&t.gainDb>=-60&&t.gainDb<=12,'invalid audio track (file, nonnegative offsetFrames, gainDb -60 to 12)');
    const file=local(root,t.file);
    requireThat(streams(probe,file).some(s=>s.codec_type==='audio'),'no audio stream: '+t.file);
    return {...t,file,offsetSamples:Math.round(t.offsetFrames*48000/v.fps),sha:shaFile(file)};
  });
  // Fixed sample clock; offsets expressed in video frames and rounded to the nearest sample.
  const graph=inputs.map((t,i)=>'['+(i+1)+':a:0]aformat=sample_rates=48000:channel_layouts=stereo,volume='+t.gainDb+'dB,adelay='+t.offsetSamples+'S:all=1,apad,atrim=end_sample='+samples+'[a'+i+']').join(';')+';'+inputs.map((_,i)=>'[a'+i+']').join('')+'amix=inputs='+inputs.length+':duration=longest:normalize=0,alimiter=limit=0.9:level=0:latency=1,apad,atrim=end_sample='+samples+'[mix]';
  const final=path.resolve(output);const protectedFiles=[source,manifestPath,audioPlan,...inputs.map(t=>t.file)];
  requireThat(final.endsWith('.mp4')&&!protectedFiles.includes(final),'mix output must be a separate .mp4');
  const parent=path.dirname(final);fs.mkdirSync(parent,{recursive:true});
  if(fs.existsSync(final))requireThat(!fs.lstatSync(final).isSymbolicLink()&&!protectedFiles.includes(fs.realpathSync(final)),'mix output must not replace input');
  const temp=path.join(parent,'.renderdelta-mix-'+randomUUID()+'.mp4');
  const sourceHash=shaFile(source),planHash=shaFile(audioPlan);
  try{
    command(ffmpeg,['-v','error','-nostdin','-y','-i',source,...inputs.flatMap(t=>['-i',t.file]),'-filter_complex',graph,'-map','0:v:0','-map','[mix]','-c:v','copy','-c:a','aac','-ar','48000','-ac','2','-b:a','192k','-video_track_timescale',String(v.fps*1000),'-movflags','+faststart+write_colr',temp]);
    const media=streams(probe,temp,true),vid=media.find(s=>s.codec_type==='video'),audio=media.find(s=>s.codec_type==='audio');
    requireThat(media.length===2&&vid&&audio&&Number(vid.nb_read_frames)===frameCount&&audio.codec_name==='aac'&&audio.sample_rate==='48000'&&audio.channels===2,'unexpected mixed stream properties');
    requireThat(audio.time_base==='1/48000'&&Number(audio.start_pts)===0,'mixed audio must start on the video sample clock');
    requireThat(Number.isSafeInteger(Number(audio.duration_ts))&&Math.abs(Number(audio.duration_ts)-samples)<=1024,'mixed audio duration differs by more than one AAC packet');
    const before=frames(ffmpeg,source),after=frames(ffmpeg,temp);
    requireThat(before.length===after.length&&before.every((h,i)=>h===after[i]),'mixed output changed decoded video frames; original preserved');
    requireThat(sourceHash===shaFile(source)&&planHash===shaFile(audioPlan)&&inputs.every(t=>shaFile(t.file)===t.sha),'media changed during audio mix');
    fs.renameSync(temp,final);
    return {output:final,frames:frameCount,videoUnchanged:true,tracks:inputs.length,audioSamples:samples,audioSampleRate:48000};
  }finally{fs.rmSync(temp,{force:true});}
}
