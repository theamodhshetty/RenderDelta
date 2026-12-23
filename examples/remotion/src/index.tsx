import React from 'react';
import {AbsoluteFill, Composition, registerRoot, interpolate, useCurrentFrame} from 'remotion';

type SceneProps = {color: string; accent: string; label: string; duration: number};
const Scene: React.FC<SceneProps> = ({color,accent,label}) => {
  const frame=useCurrentFrame();
  const x=interpolate(frame,[0,24],[40,270],{extrapolateRight:'clamp'});
  return <AbsoluteFill style={{backgroundColor:color,color:'#ffffff',fontFamily:'sans-serif',overflow:'hidden'}}>
    <div style={{position:'absolute',top:30,left:30,fontSize:32,fontWeight:'bold'}}>{label}</div>
    <div style={{position:'absolute',left:x,top:100,width:80,height:80,borderRadius:40,backgroundColor:accent}}/>
    <div style={{position:'absolute',left:30,right:30,bottom:30,height:8,backgroundColor:accent}}/>
  </AbsoluteFill>;
};
const TextStress: React.FC = () => {
  const frame=useCurrentFrame();
  return <AbsoluteFill style={{backgroundColor:'#18212f',color:'#fcf7e8',fontFamily:'sans-serif',padding:20}}>
    <div style={{fontSize:34,fontWeight:800,transform:`translateX(${Math.sin(frame/5)*3.3}px)`}}>RenderDelta — {frame}</div>
    {Array.from({length:8},(_,i)=><div key={i} style={{fontSize:13+i*2,letterSpacing:i*0.12,opacity:0.55+i*0.05,
      transform:`translate(${Math.sin((frame+i)/5)*8.7}px,0)`}}>Scene {i+1} ✓ reused · cache {frame+i} · Aa 123</div>)}
    <div style={{fontSize:21,position:'absolute',bottom:20,right:20,transform:`rotate(${frame/8-1}deg)`,textShadow:'1px 2px 3px #001'}}>exact pixels</div>
  </AbsoluteFill>;
};
const Root: React.FC = () => <>
  <Composition id="TextStress" component={TextStress} width={640} height={360} fps={24} durationInFrames={41}/>
  {['Intro','Diagram','Outro'].map(id=><Composition key={id} id={id} component={Scene} width={320} height={240} fps={12}
    durationInFrames={24} defaultProps={{color:'#244870',accent:'#D8C28A',label:id,duration:24}}
    calculateMetadata={({props})=>({durationInFrames:props.duration})}/>)}
</>;
registerRoot(Root);
