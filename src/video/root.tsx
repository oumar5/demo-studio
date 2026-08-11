import React from 'react';
import {Composition} from 'remotion';
import type {DemoProps} from './demo.js';
import {DemoVideo} from './demo.js';

const defaultProps: DemoProps = {
  timeline: {
    journeyId: 'preview',
    title: 'Demo Studio',
    language: 'en',
    width: 1920,
    height: 1080,
    fps: 30,
    durationMs: 10_000,
    events: [],
    theme: {
      background: '#102a43',
      accent: '#2f80ed',
      text: '#ffffff',
      overlay: 'rgba(8, 25, 40, 0.88)',
      logoText: 'Demo Studio',
    },
  },
  narration: {provider: 'none', language: 'en', segments: []},
};

export const VideoRoot: React.FC = () => <Composition
  id="DemoStudio"
  component={DemoVideo}
  width={1920}
  height={1080}
  fps={30}
  durationInFrames={300}
  defaultProps={defaultProps}
  calculateMetadata={({props}) => ({
    width: props.timeline.width,
    height: props.timeline.height,
    fps: props.timeline.fps,
    durationInFrames: Math.max(30, Math.ceil(Math.max(
      props.timeline.durationMs,
      ...props.narration.segments.map((segment) => segment.endMs),
    ) / 1000 * props.timeline.fps)),
  })}
/>;
