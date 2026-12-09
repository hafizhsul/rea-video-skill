import { Pause, Play, RotateCcw } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { ASSET_PATHS, SHOT_CLASS_LABELS } from '../data/presets';
import type { SkillConfig, VideoBlueprint } from '../types/reavideo';
import {
  formatTimecode,
  getBlueprintDuration,
  getTotalFrames,
  normalizeShots,
} from '../utils/videoMdParser';

interface MotionPreviewPlayerProps {
  blueprint: VideoBlueprint;
  config: SkillConfig;
}

export function MotionPreviewPlayer({ blueprint, config }: MotionPreviewPlayerProps) {
  const shots = useMemo(() => normalizeShots(blueprint.shots), [blueprint.shots]);
  const durationSec = useMemo(() => Math.max(1, getBlueprintDuration(blueprint)), [blueprint]);
  const totalFrames = useMemo(
    () => getTotalFrames(durationSec, config.fps),
    [durationSec, config.fps]
  );

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);

  // Clamp playhead if blueprint duration shrinks
  useEffect(() => {
    if (currentTime > durationSec) {
      setCurrentTime(0);
      setIsPlaying(false);
    }
  }, [durationSec, currentTime]);

  useEffect(() => {
    if (!isPlaying) return;
    let lastTick = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const delta = (now - lastTick) / 1000;
      lastTick = now;
      setCurrentTime((prev) => {
        const next = prev + delta;
        if (next >= durationSec) {
          return 0;
        }
        return next;
      });
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPlaying, durationSec]);

  const activeShot =
    shots.find((shot) => currentTime >= shot.startSec && currentTime < shot.endSec) ??
    shots[shots.length - 1];

  const shotDuration = activeShot ? Math.max(0.1, activeShot.endSec - activeShot.startSec) : 1;
  const localProgress = activeShot
    ? Math.min(1, Math.max(0, (currentTime - activeShot.startSec) / shotDuration))
    : 0;
  const currentFrame = Math.min(totalFrames, Math.round(currentTime * config.fps));

  const routedEngine =
    config.engine === 'hybrid'
      ? activeShot?.recommendedEngine === 'hyperframes'
        ? 'HyperFrames'
        : 'Remotion'
      : config.engine === 'hyperframes'
        ? 'HyperFrames'
        : 'Remotion';

  const previewBackdrop =
    activeShot?.shotClass === 'live-action'
      ? ASSET_PATHS.studioDesk
      : activeShot?.shotClass === '3d-render' || activeShot?.shotClass === 'ai-generated'
        ? ASSET_PATHS.motionFrame
        : null;

  const bgHex = blueprint.visualStyle?.backgroundHex || '#F8FAFC';
  const fgHex = blueprint.visualStyle?.foregroundHex || '#0F172A';
  const accentHex = config.brandAccent || blueprint.visualStyle?.accentHex || '#1B7B50';
  const primaryCopy = activeShot?.onScreenText?.trim() || activeShot?.title || blueprint.title;

  return (
    <section
      aria-label="Deterministic composition preview"
      className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden"
    >
      <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-[#F8FBFE]">
        <div className="text-xs font-semibold text-[#0E1117]">
          Live Composition Preview · {config.resolution} · {config.fps} fps
        </div>
        <div className="font-mono text-xs text-slate-500 tabular-nums">
          Frame {String(currentFrame).padStart(4, '0')} / {totalFrames} ·{' '}
          {formatTimecode(currentTime)} / {formatTimecode(durationSec)}
        </div>
      </div>

      {/* Preview Stage rendered using extracted 100%-match visualStyle tokens */}
      <div className="p-4 bg-slate-100/70">
        <div
          data-testid="motion-preview-stage"
          className="relative w-full aspect-video rounded-xl overflow-hidden border border-slate-200/80 flex flex-col justify-between p-6 sm:p-8"
          style={{
            backgroundColor: bgHex,
            color: fgHex,
          }}
        >
          {previewBackdrop && (
            <>
              <img
                src={previewBackdrop}
                alt=""
                aria-hidden="true"
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover opacity-20 pointer-events-none"
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 pointer-events-none"
                style={{
                  background: `linear-gradient(180deg, ${bgHex}B8 0%, ${bgHex}D8 60%, ${bgHex}F2 100%)`,
                }}
              />
            </>
          )}

          {/* Top Metadata Strip inside Frame */}
          <div className="relative z-10 flex items-center justify-between gap-4 text-xs font-mono opacity-75">
            <span>
              Shot {String(activeShot?.index ?? 1).padStart(2, '0')} ·{' '}
              {activeShot ? SHOT_CLASS_LABELS[activeShot.shotClass].label : 'Motion'}
            </span>
            <span>{routedEngine}</span>
          </div>

          {/* Center Animated On-Screen Copy & Prompt */}
          <div
            className="relative z-10 space-y-2 max-w-xl transition-transform duration-150"
            style={{
              transform: isPlaying
                ? `translateY(${Math.max(0, (1 - Math.min(1, localProgress * 6)) * 10)}px)`
                : 'translateY(0px)',
              opacity: isPlaying ? Math.min(1, 0.45 + localProgress * 5) : 1,
            }}
          >
            <h3 className="text-2xl sm:text-3xl font-extrabold tracking-tight leading-tight">
              {primaryCopy}
            </h3>
            <p className="text-xs sm:text-sm opacity-80 line-clamp-2 leading-relaxed">
              {activeShot?.visualPrompt}
            </p>
          </div>

          {/* Bottom Motion Rule & Audio Stem Readout */}
          <div className="relative z-10 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] opacity-75">
              <span className="truncate max-w-[68%]">{activeShot?.cameraMotion}</span>
              <span className="font-mono tabular-nums">
                Stems:{' '}
                {[
                  activeShot?.hasVoice ? 'Voice' : null,
                  activeShot?.hasMusic ? 'Music' : null,
                  activeShot?.hasSfx ? 'SFX' : null,
                ]
                  .filter(Boolean)
                  .join(' · ') || 'Silent'}
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full overflow-hidden bg-current/15">
              <div
                className="h-full transition-none rounded-full"
                style={{
                  width: `${(localProgress * 100).toFixed(1)}%`,
                  backgroundColor: accentHex,
                }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Transport Controls */}
      <div className="px-4 py-3 border-t border-slate-200 flex flex-wrap items-center gap-4 bg-white">
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setIsPlaying((prev) => !prev)}
            aria-label={isPlaying ? 'Pause composition preview' : 'Play composition preview'}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#0E1117] hover:bg-slate-800 rounded-full transition-colors whitespace-nowrap"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {isPlaying ? 'Pause' : 'Play'}
          </button>
          <button
            type="button"
            onClick={() => {
              setIsPlaying(false);
              setCurrentTime(0);
            }}
            aria-label="Reset preview to start"
            className="inline-flex items-center justify-center w-8 h-8 rounded-full border border-slate-300 text-slate-700 hover:bg-slate-50 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex-1 min-w-[180px] flex items-center gap-3">
          <label htmlFor="preview-scrubber" className="sr-only">
            Timeline scrubber position in seconds
          </label>
          <input
            id="preview-scrubber"
            type="range"
            min={0}
            max={durationSec}
            step={0.05}
            value={currentTime}
            onChange={(e) => setCurrentTime(Number(e.target.value))}
            className="w-full accent-[#1B7B50]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {shots.map((shot) => {
            const active = activeShot?.id === shot.id;
            return (
              <button
                key={shot.id}
                type="button"
                onClick={() => setCurrentTime(shot.startSec)}
                className={`px-2.5 py-1 text-[11px] font-mono tabular-nums rounded-full transition-colors ${
                  active
                    ? 'bg-[#1B7B50] text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                S{String(shot.index).padStart(2, '0')}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
