import React from 'react';
import {Composition, registerRoot} from 'remotion';
import A from './A';
import B from './B';
import C from './C';

const Root = () => <>
  <Composition id="A" component={A} width={320} height={240} fps={12} durationInFrames={24}/>
  <Composition id="B" component={B} width={320} height={240} fps={12} durationInFrames={24}/>
  <Composition id="C" component={C} width={320} height={240} fps={12} durationInFrames={24}/>
</>;
registerRoot(Root);
