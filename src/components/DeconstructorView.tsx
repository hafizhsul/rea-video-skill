import {
  ArrowRight,
  Check,
  Copy,
  Download,
  FileInput,
  Plus,
  Trash2,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { PRESET_BLUEPRINTS, SHOT_CLASS_LABELS } from '../data/presets';
import type {
  ShotClass,
  ShotItem,
  UploadedVideoInfo,
  VideoBlueprint,
} from '../types/reavideo';
import {
  calculateBlueprintStats,
  computeMadeMix,
  formatTimecode,
  getBlueprintVerdict,
  getRealAssetsNeeded,
  normalizeShots,
  parseVideoMd,
  serializeCaptionsSrt,
  serializeRemakeMd,
  serializeRhythmMd,
  serializeTimelineMd,
  serializeVideoMd,
} from '../utils/videoMdParser';

interface DeconstructorViewProps {
  blueprint: VideoBlueprint;
  uploadedVideo: UploadedVideoInfo | null;
  onUpdateBlueprint: (next: VideoBlueprint) => void;
  onSendToBuilder: () => void;
}

const SHOT_CLASS_LIST: ShotClass[] = [
  'coded-motion',
  'screen-recording',
  '3d-render',
  'ai-generated',
  'live-action',
];

export function DeconstructorView({
  blueprint,
  uploadedVideo,
  onUpdateBlueprint,
  onSendToBuilder,
}: DeconstructorViewProps) {
  const referenceVideoRef = useRef<HTMLVideoElement | null>(null);
  const [selectedShotId, setSelectedShotId] = useState<string>(blueprint.shots[0]?.id ?? '');
  const [showImportPanel, setShowImportPanel] = useState(false);
  const [importText, setImportText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [copiedMd, setCopiedMd] = useState(false);
  const [activeLayer, setActiveLayer] = useState<
    'VIDEO.md' | 'timeline.md' | 'rhythm.md' | 'remake.md' | 'captions.srt'
  >('VIDEO.md');

  // Add shot form state
  const [newTitle, setNewTitle] = useState('');
  const [newStart, setNewStart] = useState('');
  const [newEnd, setNewEnd] = useState('');
  const [newClass, setNewClass] = useState<ShotClass>('coded-motion');
  const [newEngine, setNewEngine] = useState<'remotion' | 'hyperframes'>('remotion');
  const [newOnScreenText, setNewOnScreenText] = useState('');
  const [newPrompt, setNewPrompt] = useState('');
  const [addError, setAddError] = useState<string | null>(null);

  const stats = useMemo(
    () => calculateBlueprintStats(blueprint, blueprint.sourceFps),
    [blueprint]
  );

  const madeMix = useMemo(() => computeMadeMix(blueprint), [blueprint]);
  const verdict = useMemo(() => getBlueprintVerdict(blueprint), [blueprint]);
  const realAssets = useMemo(() => getRealAssetsNeeded(blueprint), [blueprint]);

  const videoMdText = useMemo(() => serializeVideoMd(blueprint), [blueprint]);
  const activeLayerText = useMemo(() => {
    switch (activeLayer) {
      case 'timeline.md':
        return serializeTimelineMd(blueprint);
      case 'rhythm.md':
        return serializeRhythmMd(blueprint, blueprint.sourceFps);
      case 'remake.md':
        return serializeRemakeMd(blueprint);
      case 'captions.srt':
        return serializeCaptionsSrt(blueprint);
      case 'VIDEO.md':
      default:
        return videoMdText;
    }
  }, [activeLayer, blueprint, videoMdText]);

  const activeShot =
    blueprint.shots.find((s) => s.id === selectedShotId) ?? blueprint.shots[0] ?? null;

  const handleSelectShot = (shot: ShotItem) => {
    setSelectedShotId(shot.id);
    if (referenceVideoRef.current) {
      referenceVideoRef.current.currentTime = shot.startSec;
    }
  };

  const handleSelectPreset = (preset: VideoBlueprint) => {
    onUpdateBlueprint(structuredClone(preset));
    setSelectedShotId(preset.shots[0]?.id ?? '');
    setShowImportPanel(false);
    setImportError(null);
  };

  const handleUpdateShot = (shotId: string, patch: Partial<ShotItem>) => {
    const updatedShots = normalizeShots(
      blueprint.shots.map((shot) => (shot.id === shotId ? { ...shot, ...patch } : shot))
    );
    onUpdateBlueprint({ ...blueprint, shots: updatedShots });
  };

  const handleDeleteShot = (shotId: string) => {
    if (blueprint.shots.length <= 1) return;
    const remaining = normalizeShots(blueprint.shots.filter((s) => s.id !== shotId));
    onUpdateBlueprint({ ...blueprint, shots: remaining });
    if (selectedShotId === shotId) {
      setSelectedShotId(remaining[0]?.id ?? '');
    }
  };

  const handleOpenAddForm = () => {
    const lastEnd = stats.durationSec;
    setNewTitle('');
    setNewStart(lastEnd.toFixed(1));
    setNewEnd((lastEnd + 4).toFixed(1));
    setNewClass('coded-motion');
    setNewEngine('hyperframes');
    setNewOnScreenText('');
    setNewPrompt('');
    setAddError(null);
    setShowAddForm(true);
  };

  const handleAddShotSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const title = newTitle.trim();
    const startSec = Number(newStart);
    const endSec = Number(newEnd);

    if (!title) {
      setAddError('Enter a descriptive shot title.');
      return;
    }
    if (Number.isNaN(startSec) || Number.isNaN(endSec) || startSec < 0 || endSec <= startSec) {
      setAddError('End time must be greater than start time (in seconds).');
      return;
    }

    const created: ShotItem = {
      id: `shot-${Date.now()}`,
      index: blueprint.shots.length + 1,
      title,
      startSec: Number(startSec.toFixed(1)),
      endSec: Number(endSec.toFixed(1)),
      shotClass: newClass,
      cadenceFps: blueprint.sourceFps,
      cameraMotion: 'Smooth spring transition matching blueprint cadence',
      onScreenText: newOnScreenText.trim() || title,
      visualPrompt:
        newPrompt.trim() ||
        `Recreate "${title}" using ${SHOT_CLASS_LABELS[newClass].recreatableWith.toLowerCase()}.`,
      audioCue: 'Aligned with primary timeline beat',
      hasVoice: true,
      hasMusic: true,
      hasSfx: false,
      recommendedEngine: newEngine,
    };

    const nextShots = normalizeShots([...blueprint.shots, created]);
    onUpdateBlueprint({ ...blueprint, shots: nextShots });
    setSelectedShotId(created.id);
    setShowAddForm(false);
    setAddError(null);
  };

  const handleImportSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const { blueprint: parsed, error } = parseVideoMd(importText);
    if (error || !parsed) {
      setImportError(error ?? 'Unable to parse VIDEO.md input.');
      return;
    }
    onUpdateBlueprint(parsed);
    setSelectedShotId(parsed.shots[0]?.id ?? '');
    setImportError(null);
    setShowImportPanel(false);
    setImportText('');
  };

  const handleCopyMd = async () => {
    try {
      await navigator.clipboard.writeText(activeLayerText);
      setCopiedMd(true);
      window.setTimeout(() => setCopiedMd(false), 1800);
    } catch {
      setCopiedMd(false);
    }
  };

  const handleDownloadLayer = () => {
    const blob = new Blob([activeLayerText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = activeLayer;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="pb-16">
      {/* Compact Sky Header Band */}
      <div className="sky-header-band -mt-[76px] pt-[102px] pb-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="space-y-1">
            <p className="text-xs font-mono font-semibold text-[#0A0D12]/70">
              {blueprint.sourceFile} · {stats.shotCount} shots · {stats.durationSec.toFixed(1)}s
            </p>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#000000]">
              VIDEO.md Deconstructor
            </h1>
            <p className="text-sm text-[#0A0D12]/75">
              Edit shots, visual tokens, and layered <span className="font-mono font-semibold">rea-video</span> files.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => {
                setShowImportPanel((prev) => !prev);
                setImportError(null);
              }}
              className="tactile-pill inline-flex items-center gap-2 px-4 py-2 text-sm font-bold text-[#0A0D12] hover:bg-slate-50 rounded-full transition-colors whitespace-nowrap"
            >
              <FileInput className="w-4 h-4" />
              Import VIDEO.md
            </button>
            <button
              type="button"
              onClick={onSendToBuilder}
              className="tactile-emerald-btn inline-flex items-center gap-2 px-5 py-2 text-sm font-bold rounded-full transition-all whitespace-nowrap"
            >
              Send to Skill Builder
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 space-y-6">
        {/* Preset Selector Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div
            role="group"
            aria-label="Sample rea-video analyses"
            className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-full border border-slate-200"
          >
            {PRESET_BLUEPRINTS.map((preset) => {
              const active = blueprint.id === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleSelectPreset(preset)}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-full transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-white text-[#0E1117] shadow-xs'
                      : 'text-slate-600 hover:text-[#0E1117]'
                  }`}
                >
                  {preset.title}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={handleOpenAddForm}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#0E1117] bg-white border border-slate-300 hover:border-[#1B7B50] hover:text-[#1B7B50] rounded-full transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Shot
          </button>
        </div>

        {/* Uploaded Reference Video Scrubber Bar (when user uploaded a clip) */}
        {uploadedVideo && (
          <section
            aria-label="Uploaded reference video player"
            className="bg-white border border-slate-200/90 rounded-2xl p-4 grid grid-cols-1 md:grid-cols-12 gap-4 items-center"
          >
            <div className="md:col-span-4 rounded-xl overflow-hidden border border-slate-200 bg-[#0E1117] aspect-video">
              <video
                ref={referenceVideoRef}
                src={uploadedVideo.objectUrl}
                controls
                playsInline
                className="w-full h-full object-contain"
              />
            </div>
            <div className="md:col-span-8 space-y-1.5">
              <div className="text-xs font-semibold text-[#1B7B50]">
                Synced Reference Clip · Click any shot below to jump the playhead
              </div>
              <div className="font-mono text-sm font-semibold text-[#0E1117]">
                {uploadedVideo.fileName}
              </div>
              <p className="text-xs text-slate-600 font-mono tabular-nums">
                {uploadedVideo.width}x{uploadedVideo.height} · {uploadedVideo.durationSec}s ·{' '}
                {(uploadedVideo.sizeBytes / (1024 * 1024)).toFixed(1)} MB
              </p>
            </div>
          </section>
        )}

        {/* rea-video Verdict, made_mix Share & 100% Fidelity Visual Tokens */}
        <section
          aria-label="rea-video Verdict and Visual Tokens"
          className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-4 shadow-[0_4px_16px_rgba(14,34,64,0.04)]"
        >
          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
            <div className="space-y-1.5 max-w-3xl">
              <div className="text-xs font-mono font-bold text-[#1B7D52]">
                rea-video Verdict · VIDEO.md/1.0 Card
              </div>
              <p className="text-sm sm:text-base font-bold text-[#0A0D12] leading-snug">
                {verdict}
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {madeMix.map((entry) => (
                  <span
                    key={entry.shotClass}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#F6FAFE] border border-slate-200 text-xs font-mono text-[#0A0D12]"
                  >
                    <span className="font-bold">{entry.label}</span>
                    <span className="text-[#1B7D52] font-bold">{entry.percent}%</span>
                    <span className="text-slate-500">({entry.seconds}s)</span>
                  </span>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs font-mono text-[#0A0D12] bg-[#F6DCAA]/45 border border-[#0A0D12]/10 rounded-xl px-4 py-2.5 shrink-0">
              <span className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="w-3.5 h-3.5 rounded-full border border-slate-400/60"
                  style={{ backgroundColor: blueprint.visualStyle.backgroundHex }}
                />
                BG {blueprint.visualStyle.backgroundHex}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="w-3.5 h-3.5 rounded-full border border-slate-400/60"
                  style={{ backgroundColor: blueprint.visualStyle.foregroundHex }}
                />
                FG {blueprint.visualStyle.foregroundHex}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="w-3.5 h-3.5 rounded-full border border-slate-400/60"
                  style={{ backgroundColor: blueprint.visualStyle.accentHex }}
                />
                Accent {blueprint.visualStyle.accentHex}
              </span>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-600">
            <div>
              <span className="font-semibold text-[#0A0D12]">Real assets to supply:</span>{' '}
              {realAssets[0]}
              {realAssets.length > 1 ? ` (+${realAssets.length - 1} more in VIDEO.md)` : ''}
            </div>
            <div className="font-mono text-slate-500 shrink-0">
              {blueprint.audio.bpm} BPM · {blueprint.audio.musicalKey}
            </div>
          </div>
        </section>

        {/* Import VIDEO.md Drawer */}
        {showImportPanel && (
          <form
            onSubmit={handleImportSubmit}
            className="bg-white border border-slate-200/90 rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-bold text-[#0E1117]">Import Custom VIDEO.md</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Paste output generated by <span className="font-mono">rea-video analyze</span>.
                  Shot headers follow{' '}
                  <span className="font-mono">### Shot 01 | 00:00.0 - 00:04.0 | Title</span>.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setImportText(videoMdText)}
                className="text-xs font-semibold text-[#1B7B50] hover:underline whitespace-nowrap"
              >
                Load Current Example
              </button>
            </div>
            <label htmlFor="videomd-import" className="sr-only">
              VIDEO.md Markdown Content
            </label>
            <textarea
              id="videomd-import"
              rows={8}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder="Paste your rea-video VIDEO.md content here..."
              className="w-full rounded-xl border border-slate-300 bg-[#F8FBFE] p-3 font-mono text-xs text-slate-800 focus:border-[#1B7B50] focus:bg-white focus:outline-none"
            />
            {importError && (
              <p role="alert" className="text-xs font-semibold text-red-700">
                {importError}
              </p>
            )}
            <div className="flex items-center gap-3">
              <button
                type="submit"
                className="px-5 py-2 text-xs font-semibold text-white bg-[#1B7B50] hover:bg-[#156541] rounded-full transition-colors"
              >
                Parse &amp; Load Blueprint
              </button>
              <button
                type="button"
                onClick={() => setShowImportPanel(false)}
                className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-[#0E1117]"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {/* Add Shot Form */}
        {showAddForm && (
          <form
            onSubmit={handleAddShotSubmit}
            className="bg-white border border-slate-200/90 rounded-2xl p-6 space-y-4"
          >
            <h2 className="text-base font-bold text-[#0E1117]">Add Shot Segment</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              <div className="sm:col-span-2">
                <label
                  htmlFor="new-shot-title"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Shot Title
                </label>
                <input
                  id="new-shot-title"
                  type="text"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g. Pricing Breakdown Reveal"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-[#0E1117] focus:border-[#1B7B50] focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="new-shot-start"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Start (sec)
                </label>
                <input
                  id="new-shot-start"
                  type="number"
                  step="0.1"
                  min="0"
                  value={newStart}
                  onChange={(e) => setNewStart(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums text-[#0E1117] focus:border-[#1B7B50] focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="new-shot-end"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  End (sec)
                </label>
                <input
                  id="new-shot-end"
                  type="number"
                  step="0.1"
                  min="0.1"
                  value={newEnd}
                  onChange={(e) => setNewEnd(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums text-[#0E1117] focus:border-[#1B7B50] focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="new-shot-class"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Production Class
                </label>
                <select
                  id="new-shot-class"
                  value={newClass}
                  onChange={(e) => setNewClass(e.target.value as ShotClass)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-[#0E1117] focus:border-[#1B7B50] focus:outline-none"
                >
                  {SHOT_CLASS_LIST.map((sc) => (
                    <option key={sc} value={sc}>
                      {SHOT_CLASS_LABELS[sc].label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
              <div className="lg:col-span-2">
                <label
                  htmlFor="new-shot-copy"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  On-Screen Copy
                </label>
                <input
                  id="new-shot-copy"
                  type="text"
                  value={newOnScreenText}
                  onChange={(e) => setNewOnScreenText(e.target.value)}
                  placeholder="Exact headline or caption shown in frame..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-[#0E1117] focus:border-[#1B7B50] focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="new-shot-prompt"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Visual Recreation Prompt
                </label>
                <input
                  id="new-shot-prompt"
                  type="text"
                  value={newPrompt}
                  onChange={(e) => setNewPrompt(e.target.value)}
                  placeholder="Composition & motion details..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-[#0E1117] focus:border-[#1B7B50] focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="new-shot-engine"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Recommended Engine
                </label>
                <select
                  id="new-shot-engine"
                  value={newEngine}
                  onChange={(e) => setNewEngine(e.target.value as 'remotion' | 'hyperframes')}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-[#0E1117] focus:border-[#1B7B50] focus:outline-none"
                >
                  <option value="remotion">Remotion</option>
                  <option value="hyperframes">HyperFrames</option>
                </select>
              </div>
            </div>

            {addError && (
              <p role="alert" className="text-xs font-semibold text-red-700">
                {addError}
              </p>
            )}

            <div className="flex items-center gap-3">
              <button
                type="submit"
                className="px-5 py-2 text-xs font-semibold text-white bg-[#1B7B50] hover:bg-[#156541] rounded-full transition-colors"
              >
                Add Shot to Blueprint
              </button>
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-[#0E1117]"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {/* Visual Shot & Audio Stem Timeline */}
        <section
          aria-label="Shot and audio stem timeline"
          className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span className="font-bold text-[#0E1117]">Timeline &amp; Separated Audio Stems</span>
            <span className="font-mono tabular-nums">
              {blueprint.audio.bpm} BPM · {blueprint.audio.musicalKey} · Total{' '}
              {formatTimecode(stats.durationSec)} ({stats.totalFrames} frames @{' '}
              {blueprint.sourceFps} fps)
            </span>
          </div>

          <div className="overflow-x-auto pb-1">
            {(() => {
              const shotTrackColumns = blueprint.shots
                .map((shot) => `minmax(108px, ${Math.max(0.5, shot.endSec - shot.startSec)}fr)`)
                .join(' ');
              return (
                <div className="min-w-[680px] space-y-2">
                  {/* Video Shot Track */}
                  <div className="grid grid-cols-12 items-center gap-3">
                    <div className="col-span-2 text-xs font-medium text-slate-500">Video Shots</div>
                    <div
                      className="col-span-10 grid gap-1.5"
                      style={{ gridTemplateColumns: shotTrackColumns }}
                    >
                      {blueprint.shots.map((shot) => {
                        const isSelected = activeShot?.id === shot.id;
                        return (
                          <button
                            key={shot.id}
                            type="button"
                            onClick={() => handleSelectShot(shot)}
                            className={`text-left px-3 py-2.5 rounded-xl border transition-colors min-w-0 focus-visible:outline-2 focus-visible:outline-[#1B7B50] ${
                              isSelected
                                ? 'bg-[#1B7B50] text-white border-[#1B7B50]'
                                : 'bg-[#F8FBFE] text-[#0E1117] border-slate-200 hover:border-slate-400'
                            }`}
                          >
                            <div
                              className={`font-mono text-[11px] tabular-nums ${
                                isSelected ? 'text-emerald-100' : 'text-slate-500'
                              }`}
                            >
                              {String(shot.index).padStart(2, '0')} · {formatTimecode(shot.startSec)}
                            </div>
                            <div className="text-xs font-semibold truncate mt-0.5">{shot.title}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Audio Stems Rows */}
                  {(['Voice Stem', 'Music Bed', 'SFX Hits'] as const).map((trackName) => {
                    const key =
                      trackName === 'Voice Stem'
                        ? 'hasVoice'
                        : trackName === 'Music Bed'
                          ? 'hasMusic'
                          : 'hasSfx';
                    return (
                      <div key={trackName} className="grid grid-cols-12 items-center gap-3">
                        <div className="col-span-2 text-xs text-slate-500">{trackName}</div>
                        <div
                          className="col-span-10 grid gap-1.5"
                          style={{ gridTemplateColumns: shotTrackColumns }}
                        >
                          {blueprint.shots.map((shot) => {
                            const active = shot[key];
                            return (
                              <div
                                key={`${trackName}-${shot.id}`}
                                className={`h-5 rounded-md border transition-colors min-w-0 flex items-center px-2 text-[10px] font-mono ${
                                  active
                                    ? 'bg-[#1B7B50]/10 border-[#1B7B50]/30 text-[#156541]'
                                    : 'bg-slate-50/50 border-slate-100 text-slate-300'
                                }`}
                              >
                                {active ? 'Active' : '—'}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        </section>

        {/* Main Split: Left = Shot Inspector & Editor, Right = Live VIDEO.md */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Shot Evidence Editor */}
          <section className="lg:col-span-7 bg-white border border-slate-200/90 rounded-2xl p-6 space-y-5">
            {activeShot ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
                  <div>
                    <div className="text-xs font-mono text-slate-500 tabular-nums">
                      Shot {String(activeShot.index).padStart(2, '0')} ·{' '}
                      {formatTimecode(activeShot.startSec)} – {formatTimecode(activeShot.endSec)} ·{' '}
                      {SHOT_CLASS_LABELS[activeShot.shotClass].label}
                    </div>
                    <h2 className="text-lg font-bold text-[#0E1117] mt-1">{activeShot.title}</h2>
                  </div>
                  <button
                    type="button"
                    disabled={blueprint.shots.length <= 1}
                    onClick={() => handleDeleteShot(activeShot.id)}
                    aria-label={`Delete '${activeShot.title}'`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 rounded-full disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete Shot
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="sm:col-span-2">
                    <label
                      htmlFor="edit-shot-title"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Shot Title
                    </label>
                    <input
                      id="edit-shot-title"
                      type="text"
                      value={activeShot.title}
                      onChange={(e) => handleUpdateShot(activeShot.id, { title: e.target.value })}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-[#0E1117] focus:border-[#1B7B50] focus:outline-none"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label
                      htmlFor="edit-shot-copy"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      On-Screen Copy (exact headline / caption rendered in frame)
                    </label>
                    <input
                      id="edit-shot-copy"
                      type="text"
                      value={activeShot.onScreenText}
                      onChange={(e) =>
                        handleUpdateShot(activeShot.id, { onScreenText: e.target.value })
                      }
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-[#0E1117] focus:border-[#1B7B50] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="edit-shot-start"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Start Time (seconds)
                    </label>
                    <input
                      id="edit-shot-start"
                      type="number"
                      step="0.5"
                      min="0"
                      value={activeShot.startSec}
                      onChange={(e) => {
                        const val = Math.max(0, Number(e.target.value));
                        if (!Number.isNaN(val) && val < activeShot.endSec) {
                          handleUpdateShot(activeShot.id, { startSec: val });
                        }
                      }}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums text-[#0E1117] focus:border-[#1B7B50] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="edit-shot-end"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      End Time (seconds)
                    </label>
                    <input
                      id="edit-shot-end"
                      type="number"
                      step="0.5"
                      min={activeShot.startSec + 0.5}
                      value={activeShot.endSec}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (!Number.isNaN(val) && val > activeShot.startSec) {
                          handleUpdateShot(activeShot.id, { endSec: val });
                        }
                      }}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums text-[#0E1117] focus:border-[#1B7B50] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="edit-shot-class"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Production Class
                    </label>
                    <select
                      id="edit-shot-class"
                      value={activeShot.shotClass}
                      onChange={(e) =>
                        handleUpdateShot(activeShot.id, { shotClass: e.target.value as ShotClass })
                      }
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-[#0E1117] focus:border-[#1B7B50] focus:outline-none"
                    >
                      {SHOT_CLASS_LIST.map((sc) => (
                        <option key={sc} value={sc}>
                          {SHOT_CLASS_LABELS[sc].label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="edit-shot-engine"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Recommended Engine
                    </label>
                    <select
                      id="edit-shot-engine"
                      value={activeShot.recommendedEngine}
                      onChange={(e) =>
                        handleUpdateShot(activeShot.id, {
                          recommendedEngine: e.target.value as 'remotion' | 'hyperframes',
                        })
                      }
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-[#0E1117] focus:border-[#1B7B50] focus:outline-none"
                    >
                      <option value="remotion">Remotion (React / TSX)</option>
                      <option value="hyperframes">HyperFrames (HTML / GSAP)</option>
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <label
                      htmlFor="edit-shot-motion"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Camera &amp; Motion Evidence
                    </label>
                    <input
                      id="edit-shot-motion"
                      type="text"
                      value={activeShot.cameraMotion}
                      onChange={(e) =>
                        handleUpdateShot(activeShot.id, { cameraMotion: e.target.value })
                      }
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-[#0E1117] focus:border-[#1B7B50] focus:outline-none"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label
                      htmlFor="edit-shot-prompt"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Recreation Prompt
                    </label>
                    <textarea
                      id="edit-shot-prompt"
                      rows={3}
                      value={activeShot.visualPrompt}
                      onChange={(e) =>
                        handleUpdateShot(activeShot.id, { visualPrompt: e.target.value })
                      }
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-[#0E1117] focus:border-[#1B7B50] focus:outline-none"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label
                      htmlFor="edit-shot-audio"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Audio Cue Notes
                    </label>
                    <input
                      id="edit-shot-audio"
                      type="text"
                      value={activeShot.audioCue}
                      onChange={(e) =>
                        handleUpdateShot(activeShot.id, { audioCue: e.target.value })
                      }
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-[#0E1117] focus:border-[#1B7B50] focus:outline-none"
                    />
                  </div>

                  <fieldset className="sm:col-span-2 pt-2">
                    <legend className="text-xs font-medium text-slate-700 mb-2">
                      Active Separated Audio Stems
                    </legend>
                    <div className="flex flex-wrap items-center gap-6">
                      <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={activeShot.hasVoice}
                          onChange={(e) =>
                            handleUpdateShot(activeShot.id, { hasVoice: e.target.checked })
                          }
                          className="rounded border-slate-300 accent-[#1B7B50]"
                        />
                        Voice Stem
                      </label>
                      <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={activeShot.hasMusic}
                          onChange={(e) =>
                            handleUpdateShot(activeShot.id, { hasMusic: e.target.checked })
                          }
                          className="rounded border-slate-300 accent-[#1B7B50]"
                        />
                        Music Bed
                      </label>
                      <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={activeShot.hasSfx}
                          onChange={(e) =>
                            handleUpdateShot(activeShot.id, { hasSfx: e.target.checked })
                          }
                          className="rounded border-slate-300 accent-[#1B7B50]"
                        />
                        SFX Transients
                      </label>
                    </div>
                  </fieldset>
                </div>
              </>
            ) : (
              <p className="text-sm text-slate-500">
                Select or add a shot to edit its evidence fields.
              </p>
            )}
          </section>

          {/* Layered VIDEO.md Package Explorer (JuneYaooo/rea-video format) */}
          <section className="lg:col-span-5 bg-white border border-slate-200/90 rounded-2xl overflow-hidden flex flex-col">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2 bg-[#F8FBFE]">
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-[#0E1117] font-mono truncate">
                  {activeLayer === 'VIDEO.md'
                    ? 'VIDEO.md'
                    : activeLayer === 'captions.srt'
                      ? 'packaging/captions.srt'
                      : `video/${activeLayer}`}
                </h2>
                <p className="text-xs text-slate-500">Layered rea-video agent package</p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleCopyMd}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:border-slate-400 rounded-full transition-colors whitespace-nowrap"
                >
                  {copiedMd ? (
                    <Check className="w-3.5 h-3.5 text-[#1B7B50]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copiedMd ? 'Copied' : 'Copy'}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadLayer}
                  aria-label={`Download ${activeLayer}`}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:border-slate-400 rounded-full transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div
              role="tablist"
              aria-label="VIDEO.md package layers"
              className="px-3 py-2 border-b border-slate-200 bg-white flex flex-wrap items-center gap-1.5"
            >
              {(
                ['VIDEO.md', 'timeline.md', 'rhythm.md', 'remake.md', 'captions.srt'] as const
              ).map((layer) => {
                const isActive = activeLayer === layer;
                return (
                  <button
                    key={layer}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => {
                      setActiveLayer(layer);
                      setCopiedMd(false);
                    }}
                    className={`px-2.5 py-1 rounded-full font-mono text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-[#0A0D12] text-white'
                        : 'bg-slate-100 text-slate-600 hover:text-[#0A0D12]'
                    }`}
                  >
                    {layer}
                  </button>
                );
              })}
            </div>

            <pre
              data-testid="videomd-preview"
              className="p-4 text-xs font-mono leading-relaxed text-slate-800 bg-[#F8FBFE]/60 overflow-auto max-h-[560px] whitespace-pre-wrap"
            >
              {activeLayerText}
            </pre>
          </section>
        </div>
      </div>
    </div>
  );
}
