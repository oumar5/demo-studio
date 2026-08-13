import React from 'react';
import {Audio} from '@remotion/media';
import {
  AbsoluteFill,
  Easing,
  Img,
  interpolate,
  OffthreadVideo,
  Sequence,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import type {NarrationManifest} from '../narration.js';
import type {CaptureManifest, TimelineEvent} from '../schema.js';

export type DemoProps = {timeline: CaptureManifest; narration: NarrationManifest};

function activeEvent(events: TimelineEvent[], milliseconds: number) {
  return [...events].reverse().find((event) => event.atMs <= milliseconds);
}

function presenterMouthAssetForShape(shape: string, presenter: CaptureManifest['presenter']) {
  if (!presenter?.asset || !presenter.mouthAssets) return undefined;
  if (shape === 'F') return presenter.mouthAssets.round;
  if (shape === 'D' || shape === 'E') return presenter.mouthAssets.wide;
  if (['B', 'C', 'G', 'H'].includes(shape)) return presenter.mouthAssets.small;
  return undefined;
}

function Presenter({timeline, narrating, shape, milliseconds}: {timeline: CaptureManifest; narrating: boolean; shape: string; milliseconds: number}) {
  const presenter = timeline.presenter;
  if (!presenter || presenter.visibility === 'never' || (presenter.visibility === 'narration' && !narrating)) return null;
  const onLeft = presenter.placement === 'bottom-left';
  const talking = narrating && shape !== 'X';
  const mouthAsset = presenterMouthAssetForShape(shape, presenter);
  return <div style={{
    position: 'absolute',
    bottom: 126,
    [onLeft ? 'left' : 'right']: 44,
    width: 176,
    height: 176,
    borderRadius: '50%',
    overflow: 'hidden',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: timeline.theme.text,
    fontSize: 48,
    fontWeight: 850,
    background: timeline.theme.accent,
    border: `6px solid ${timeline.theme.text}`,
    boxShadow: '0 14px 38px rgba(0,0,0,.3)',
    transform: `translateY(${talking ? Math.sin(milliseconds / 170) * 1.5 : 0}px)`,
  }} aria-label={presenter.name}>
    {presenter.asset
      ? <><Img src={staticFile(presenter.asset)} style={{width: '100%', height: '100%', objectFit: 'cover'}} />
        {mouthAsset && <Img src={staticFile(mouthAsset)} style={{position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover'}} />}</>
      : presenter.initials}
  </div>;
}

export const DemoVideo: React.FC<DemoProps> = ({timeline, narration}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const milliseconds = frame / fps * 1000;
  const event = activeEvent(timeline.events, milliseconds);
  const focus = event?.focus && event.box;
  const progress = event ? interpolate(milliseconds, [event.atMs, event.atMs + 420], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  }) : 0;
  const scale = focus ? interpolate(progress, [0, 1], [1, 1.1]) : 1;
  const originX = focus ? `${(event.box!.x + event.box!.width / 2) * 100}%` : '50%';
  const originY = focus ? `${(event.box!.y + event.box!.height / 2) * 100}%` : '50%';
  const subtitle = narration.segments.find(
    (segment) => segment.startMs <= milliseconds && segment.endMs >= milliseconds,
  );
  const relativeNarrationMs = subtitle ? milliseconds - subtitle.startMs : 0;
  const mouthShape = subtitle?.mouthCues?.find((cue) => cue.startMs <= relativeNarrationMs && cue.endMs >= relativeNarrationMs)?.value ?? 'X';
  const soundtrack = timeline.soundtrack;
  const compositionDurationMs = Math.max(timeline.durationMs, ...narration.segments.map((segment) => segment.endMs));
  const musicVolume = soundtrack ? (() => {
    const gain = 10 ** (soundtrack.gainDb / 20);
    const ducking = subtitle ? 10 ** (soundtrack.duckingDb / 20) : 1;
    const fadeIn = soundtrack.fadeInMs > 0 ? Math.min(1, milliseconds / soundtrack.fadeInMs) : 1;
    const remaining = compositionDurationMs - milliseconds;
    const fadeOut = soundtrack.fadeOutMs > 0
      ? Math.min(1, Math.max(0, remaining) / soundtrack.fadeOutMs)
      : 1;
    return gain * ducking * fadeIn * fadeOut;
  })() : 0;

  return <AbsoluteFill style={{
    backgroundColor: timeline.theme.background,
    fontFamily: 'Arial, sans-serif',
    overflow: 'hidden',
  }}>
    {(event?.snapshot || timeline.video) && <AbsoluteFill style={{
      transform: `scale(${scale})`,
      transformOrigin: `${originX} ${originY}`,
    }}>
      {event?.snapshot
        ? <Img src={staticFile(event.snapshot)} style={{width: '100%', height: '100%', objectFit: 'cover'}} />
        : <OffthreadVideo src={staticFile(timeline.video!)} muted />}
    </AbsoluteFill>}
    {event?.pointer && <div style={{
      position: 'absolute',
      left: `${event.pointer.x * 100}%`,
      top: `${event.pointer.y * 100}%`,
      width: 30,
      height: 30,
      borderRadius: '50%',
      border: `4px solid ${timeline.theme.text}`,
      background: timeline.theme.accent,
      boxShadow: '0 8px 24px rgba(0,0,0,.28)',
      transform: 'translate(-50%, -50%)',
    }} />}
    {event?.caption && <div style={{
      position: 'absolute',
      top: 52,
      left: 64,
      padding: '16px 24px',
      borderRadius: 18,
      background: timeline.theme.overlay,
      color: timeline.theme.text,
      fontSize: 30,
      fontWeight: 700,
    }}>{event.caption}</div>}
    <Presenter timeline={timeline} narrating={Boolean(subtitle)} shape={mouthShape} milliseconds={milliseconds} />
    {subtitle && <div style={{
      position: 'absolute',
      left: '12%',
      right: '12%',
      bottom: 54,
      padding: '18px 28px',
      borderRadius: 18,
      background: timeline.theme.overlay,
      color: timeline.theme.text,
      textAlign: 'center',
      fontSize: 32,
      fontWeight: 650,
      lineHeight: 1.3,
    }}>{subtitle.text}</div>}
    <div style={{
      position: 'absolute',
      right: 42,
      top: 34,
      color: timeline.theme.text,
      fontSize: 25,
      fontWeight: 850,
      textShadow: '0 2px 12px rgba(0,0,0,.4)',
    }}>{timeline.theme.logoText}</div>
    {narration.segments.filter((segment) => segment.audio).map((segment) => (
      <Sequence key={segment.chapterId} from={Math.round(segment.startMs / 1000 * fps)}>
        <Audio src={staticFile(segment.audio!)} />
      </Sequence>
    ))}
    {soundtrack && <Audio
      src={staticFile(soundtrack.asset)}
      loop={soundtrack.loop}
      volume={() => musicVolume}
    />}
  </AbsoluteFill>;
};
