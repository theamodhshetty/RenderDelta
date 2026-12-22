import React from 'react';
import {AbsoluteFill} from 'remotion';
import {background} from './theme';
import {helper} from './helper';
export default function B(){return <AbsoluteFill style={{backgroundColor:background,color:helper(),fontSize:40}}>Scene B</AbsoluteFill>;}
