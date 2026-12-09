import {
  ArrowRight,
  CheckCircle2,
  Film,
  Layers,
  Loader2,
  Palette,
  Search,
  Settings,
  Terminal,
  Upload,
  X,
} from 'lucide-react';
import { useRef, useState } from 'react';
import {
  ASSET_PATHS,
  ENGINE_COMPARISON_ROWS,
  PRESET_BLUEPRINTS,
} from '../data/presets';
import type {
  ActiveView,
  UploadedVideoInfo,
  VideoBlueprint,
  VideoEngine,
} from '../types/reavideo';
import { ALLOWED_VIDEO_MIME_TYPES, MAX_VIDEO_BYTES } from '../utils/analysisNormalizer';

interface UploadAnalyzeViewProps {
  activeBlueprint: VideoBlueprint;
  uploadedVideo: UploadedVideoInfo | null;
  onSetUploadedVideo: (info: UploadedVideoInfo | null) => void;
  onAnalysisComplete: (blueprint: VideoBlueprint, videoInfo: UploadedVideoInfo) => void;
  onSelectSamplePreset: (preset: VideoBlueprint) => void;
  onNavigate: (view: ActiveView) => void;
  onStartWithEngine: (engine: VideoEngine) => void;
}

const ANALYSIS_STEPS = [
  'Reading video frames & audio stems',
  'Detecting shot boundaries & cadence',
  'Extracting exact palette, typography & on-screen copy',
  'Compiling 100%-match VIDEO.md & SKILL.md',
];

const SHOWCASE_CARD_THEMES = [
  {
    headerBg: 'bg-[#F6DCAA]',
    headerText: 'text-[#0A0D12]',
    tagBg: 'bg-[#FBF2DA] border-[#0A0D12]/15 text-[#0A0D12]',
    accentText: 'text-[#1B7D52]',
  },
  {
    headerBg: 'bg-[#11141B]',
    headerText: 'text-white',
    tagBg: 'bg-white/10 border-white/15 text-slate-200',
    accentText: 'text-emerald-400',
  },
  {
    headerBg: 'bg-[#F2F7FC]',
    headerText: 'text-[#0A0D12]',
    tagBg: 'bg-white border-slate-200 text-slate-700',
    accentText: 'text-[#1B7D52]',
  },
] as const;

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read the selected video file.'));
    reader.readAsDataURL(file);
  });
}

function probeVideoMetadata(
  objectUrl: string
): Promise<{ duration: number; width: number; height: number }> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.onloadedmetadata = () => {
      resolve({
        duration: Number.isFinite(video.duration) ? video.duration : 10,
        width: video.videoWidth || 1920,
        height: video.videoHeight || 1080,
      });
    };
    video.onerror = () => {
      resolve({ duration: 10, width: 1920, height: 1080 });
    };
    video.src = objectUrl;
  });
}

export function UploadAnalyzeView({
  activeBlueprint,
  uploadedVideo,
  onSetUploadedVideo,
  onAnalysisComplete,
  onSelectSamplePreset,
  onNavigate,
  onStartWithEngine,
}: UploadAnalyzeViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pocketRef = useRef<HTMLDivElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisStepIdx, setAnalysisStepIdx] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [analysisReady, setAnalysisReady] = useState(false);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const handleFileChosen = async (file: File | undefined) => {
    setErrorMsg(null);
    setAnalysisReady(false);
    if (!file) return;

    if (!ALLOWED_VIDEO_MIME_TYPES.has(file.type)) {
      setErrorMsg('Please upload an MP4, WebM, or MOV short video file.');
      return;
    }
    if (file.size > MAX_VIDEO_BYTES) {
      setErrorMsg(
        `File is ${(file.size / (1024 * 1024)).toFixed(1)} MB. Keep short clips under 15 MB for browser analysis.`
      );
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const meta = await probeVideoMetadata(objectUrl);

    const info: UploadedVideoInfo = {
      fileName: file.name,
      mimeType: file.type,
      sizeBytes: file.size,
      durationSec: Number(meta.duration.toFixed(1)),
      width: meta.width,
      height: meta.height,
      objectUrl,
    };

    setSelectedFile(file);
    onSetUploadedVideo(info);
  };

  const handleRunAnalysis = async () => {
    if (!selectedFile || !uploadedVideo) {
      setErrorMsg('Upload a short video file first, or load one of the sample blueprints below.');
      return;
    }

    setErrorMsg(null);
    setAnalyzing(true);
    setAnalysisStepIdx(0);
    setAnalysisReady(false);

    const progressTimer = window.setInterval(() => {
      setAnalysisStepIdx((prev) => (prev < ANALYSIS_STEPS.length - 1 ? prev + 1 : prev));
    }, 2200);

    try {
      const base64Data = await readFileAsBase64(selectedFile);
      const response = await fetch('/api/analyze-video', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: uploadedVideo.fileName,
          mimeType: uploadedVideo.mimeType,
          base64Data,
          durationSec: uploadedVideo.durationSec,
          width: uploadedVideo.width,
          height: uploadedVideo.height,
        }),
      });

      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload?.error || `Analysis failed with status ${response.status}`);
      }

      onAnalysisComplete(payload.blueprint as VideoBlueprint, uploadedVideo);
      setAnalysisStepIdx(ANALYSIS_STEPS.length - 1);
      setAnalysisReady(true);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to analyze video right now. Please try again.'
      );
    } finally {
      window.clearInterval(progressTimer);
      setAnalyzing(false);
    }
  };

  const handleClearUpload = () => {
    setSelectedFile(null);
    onSetUploadedVideo(null);
    setErrorMsg(null);
    setAnalysisReady(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleHeroPrimaryCta = () => {
    if (uploadedVideo) {
      pocketRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else {
      fileInputRef.current?.click();
    }
  };

  return (
    <div className="pb-20">
      {/* Full-Bleed Sky-Blue Sculpted Cloud Hero + White Stitched Backing & Pocket Stack */}
      <section className="relative overflow-hidden sky-hero-canvas -mt-[76px] pt-[118px] sm:pt-[134px] pb-10 sm:pb-12">
        {/* Sculpted Multi-Lobe Painterly Clouds matching reference */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-28 top-52 sm:top-56 w-[340px] h-[190px]"
        >
          <div className="absolute left-6 top-6 w-48 h-32 rounded-full bg-white/75 blur-xl" />
          <div className="absolute left-28 top-14 w-44 h-28 rounded-full bg-white/65 blur-xl" />
          <div className="absolute left-12 top-20 w-64 h-28 rounded-full bg-sky-100/65 blur-2xl" />
        </div>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 top-36 sm:top-44 w-[380px] h-[220px]"
        >
          <div className="absolute right-10 top-0 w-40 h-20 rounded-full bg-white/55 blur-xl" />
          <div className="absolute right-4 top-20 w-56 h-32 rounded-full bg-white/75 blur-xl" />
          <div className="absolute right-36 top-28 w-44 h-28 rounded-full bg-white/65 blur-xl" />
          <div className="absolute right-14 top-36 w-64 h-24 rounded-full bg-sky-100/60 blur-2xl" />
        </div>

        <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          {/* Centered Chunky Pure-Black Hero Statement */}
          <div className="text-center max-w-3xl mx-auto space-y-5">
            <h1 className="font-display text-[40px] sm:text-6xl lg:text-[68px] font-extrabold tracking-[-0.04em] text-[#000000] leading-[1.02]">
              Turn any short video
              <br />
              into a 100%-match skill
            </h1>
            <p className="text-base sm:text-lg font-medium text-[#0A0D12]/85 leading-relaxed max-w-xl mx-auto">
              Upload a clip, extract shots with rea-video, compile SKILL.md, and run it live in
              Antigravity or any coding agent.
            </p>
            <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={handleHeroPrimaryCta}
                className="tactile-emerald-btn inline-flex items-center gap-2 px-8 py-3.5 rounded-full text-sm sm:text-base font-bold transition-all whitespace-nowrap"
              >
                <Upload className="w-4 h-4" />
                {uploadedVideo ? 'Analyze uploaded clip' : 'Upload short video'}
              </button>
            </div>
          </div>

          {/* Signature White Stitched Outer Backing Sleeve + Fanned 3-Card Stack */}
          <div ref={pocketRef} className="mt-12 sm:mt-16 max-w-4xl mx-auto relative pt-9 sm:pt-12">
            {/* White Stitched Outer Folder Backing peeking behind the left & right card edges */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 sm:inset-x-1 top-6 sm:top-7 bottom-1 rounded-[34px] bg-white/95 border border-slate-200/90 shadow-[0_-10px_28px_rgba(14,34,64,0.10)] p-2.5"
            >
              <div className="w-full h-full rounded-[26px] border-2 border-dashed border-slate-300/80" />
            </div>

            {/* Back-Left Peeking Card: Slightly Tilted Dark Obsidian "rea-video Lab" */}
            <button
              type="button"
              onClick={() => onNavigate('deconstructor')}
              aria-label="Open VIDEO.md Shot Deconstructor"
              className="hidden sm:flex items-center justify-between gap-4 absolute left-10 right-[41%] top-1 h-28 px-5 pt-3.5 pb-12 rounded-t-[24px] bg-[#11141B] text-white border border-white/15 shadow-[0_-10px_26px_rgba(10,16,28,0.22)] -rotate-[1deg] hover:-translate-y-1 transition-transform text-left z-[2]"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Film className="w-4 h-4 text-emerald-400 shrink-0" />
                <span className="font-display text-sm font-bold tracking-tight truncate">
                  rea-video Lab
                </span>
              </div>
              <div className="flex items-center gap-2 text-[11px] font-mono text-slate-300 shrink-0">
                <span className="px-2 py-0.5 rounded-md bg-white/10">VIDEO.md</span>
                <span className="px-2 py-0.5 rounded-md bg-white/10">
                  {activeBlueprint.shots.length} shots
                </span>
              </div>
            </button>

            {/* Back-Right Peeking Card: Slightly Tilted Crisp White Studio Card */}
            <button
              type="button"
              onClick={() => onNavigate('builder')}
              aria-label="Open Antigravity SKILL.md Builder"
              className="hidden sm:flex items-center justify-between gap-3 absolute right-7 left-[60%] -top-1 h-28 px-5 pt-3.5 pb-12 rounded-t-[24px] bg-white text-[#0A0D12] border border-slate-200 shadow-[0_-10px_26px_rgba(14,34,64,0.14)] rotate-[1.4deg] hover:-translate-y-1 transition-transform text-left z-[4]"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Settings className="w-4 h-4 text-slate-600 shrink-0" />
                <span className="font-display text-sm font-bold truncate">SKILL.md</span>
              </div>
              <div className="flex items-center gap-2 text-slate-600 shrink-0">
                <Palette className="w-4 h-4" />
                <Search className="w-4 h-4" />
              </div>
            </button>

            {/* Front Hero Card: Warm Buttercream Sheet holding the Real Video Upload & Analyzer */}
            <div className="relative z-10 mx-2.5 sm:mx-5 rounded-t-[28px] bg-[#F6DCAA] border-t-2 border-x-2 border-[#0A0D12]/10 shadow-[0_-12px_34px_rgba(14,34,64,0.16)] p-4 sm:p-6 pb-9">
              {/* Warm Sheet Top Chrome matching the reference card */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleHeroPrimaryCta}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FBF2DA] border border-[#0A0D12]/70 font-display text-xs font-bold text-[#0A0D12] hover:bg-white transition-colors whitespace-nowrap shrink-0"
                  >
                    ReaVideo
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('try-agent')}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#EE6C4D] border border-[#0A0D12]/70 text-xs font-bold text-[#0A0D12] hover:brightness-95 transition-all whitespace-nowrap shrink-0"
                  >
                    Try in Antigravity
                  </button>
                </div>
                <div className="flex items-center gap-4 text-xs font-semibold text-[#0A0D12]/80">
                  <button
                    type="button"
                    onClick={() => onNavigate('deconstructor')}
                    className="hover:text-[#0A0D12] underline decoration-[#0A0D12]/40 underline-offset-4 whitespace-nowrap"
                  >
                    VIDEO.md
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('builder')}
                    className="hover:text-[#0A0D12] hover:underline underline-offset-4 whitespace-nowrap"
                  >
                    SKILL.md
                  </button>
                  <span className="hidden sm:inline text-[#0A0D12]/65 font-mono text-[11px] whitespace-nowrap">
                    MP4 · WebM · MOV ≤ 15 MB
                  </span>
                </div>
              </div>

              {/* Crisp Inner White Interactive Uploader Surface */}
              <div className="bg-white rounded-2xl border border-[#0A0D12]/10 p-5 sm:p-6 space-y-4">
                <input
                  ref={fileInputRef}
                  id="short-video-upload-input"
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime"
                  onChange={(e) => handleFileChosen(e.target.files?.[0])}
                  className="sr-only"
                />

                {!uploadedVideo ? (
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragActive(true);
                    }}
                    onDragLeave={() => setDragActive(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragActive(false);
                      handleFileChosen(e.dataTransfer.files?.[0]);
                    }}
                    className={`rounded-xl border-2 border-dashed transition-colors p-5 sm:p-7 flex flex-col sm:flex-row items-center justify-between gap-5 ${
                      dragActive
                        ? 'border-[#1B7D52] bg-emerald-50/40'
                        : 'border-slate-300 bg-[#F9FBFD] hover:border-slate-400'
                    }`}
                  >
                    <div className="flex items-center gap-4 text-left">
                      <div className="w-12 h-12 rounded-2xl bg-[#F6DCAA]/75 border border-[#0A0D12]/10 flex items-center justify-center text-[#0A0D12] shrink-0">
                        <Upload className="w-5 h-5" />
                      </div>
                      <div className="space-y-1">
                        <h2 className="font-display text-lg sm:text-xl font-extrabold tracking-tight text-[#0A0D12]">
                          Drop a short reference clip to reverse-engineer it
                        </h2>
                        <p className="text-xs sm:text-sm text-slate-600">
                          Extracts exact shot timings, hex palette, typography, on-screen copy, and
                          audio stems into a 100%-match skill.
                        </p>
                      </div>
                    </div>
                    <label
                      htmlFor="short-video-upload-input"
                      className="inline-flex items-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-bold text-white bg-[#0A0D12] hover:bg-slate-800 rounded-full cursor-pointer transition-colors whitespace-nowrap shrink-0"
                    >
                      Choose Short Video
                    </label>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
                    <div className="md:col-span-6 rounded-xl overflow-hidden border border-slate-200 bg-[#0A0D12] aspect-video">
                      <video
                        src={uploadedVideo.objectUrl}
                        controls
                        playsInline
                        className="w-full h-full object-contain"
                      />
                    </div>
                    <div className="md:col-span-6 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-slate-500">Uploaded Clip</div>
                          <div className="font-mono text-sm font-semibold text-[#0A0D12] truncate">
                            {uploadedVideo.fileName}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={handleClearUpload}
                          aria-label="Remove uploaded video"
                          className="inline-flex items-center justify-center w-8 h-8 rounded-full text-slate-500 hover:text-[#0A0D12] hover:bg-slate-100 shrink-0"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                      <div className="text-xs font-mono text-slate-600 tabular-nums">
                        {uploadedVideo.width}x{uploadedVideo.height} · {uploadedVideo.durationSec}s ·{' '}
                        {(uploadedVideo.sizeBytes / (1024 * 1024)).toFixed(1)} MB
                      </div>
                      <button
                        type="button"
                        disabled={analyzing}
                        onClick={handleRunAnalysis}
                        className="tactile-emerald-btn w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-bold disabled:opacity-50 rounded-full transition-all"
                      >
                        {analyzing ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            Analyzing Short Video...
                          </>
                        ) : (
                          <>
                            Run rea-video Analysis
                            <ArrowRight className="w-4 h-4" />
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}

                {analyzing && (
                  <div className="rounded-xl border border-slate-200 bg-[#F8FBFE] p-3.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#0A0D12]">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1B7D52]" />
                      <span>Running rea-video multimodal extraction...</span>
                    </div>
                    <p className="text-xs text-slate-600 font-mono">
                      Step {analysisStepIdx + 1}/{ANALYSIS_STEPS.length}:{' '}
                      {ANALYSIS_STEPS[analysisStepIdx]}
                    </p>
                  </div>
                )}

                {errorMsg && (
                  <p role="alert" className="text-xs font-semibold text-red-700">
                    {errorMsg}
                  </p>
                )}

                {analysisReady && !analyzing && (
                  <div
                    role="status"
                    className="rounded-xl border border-emerald-200 bg-emerald-50/80 p-3.5 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-2 text-xs font-semibold text-emerald-950">
                      <CheckCircle2 className="w-4 h-4 text-[#1B7D52] shrink-0" />
                      <span>
                        Extracted {activeBlueprint.shots.length} shots and locked visual tokens into
                        VIDEO.md &amp; SKILL.md.
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onNavigate('deconstructor')}
                        className="px-3 py-1.5 text-xs font-semibold text-[#0A0D12] bg-white border border-slate-300 hover:border-slate-400 rounded-full"
                      >
                        Inspect VIDEO.md
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigate('builder')}
                        className="px-3 py-1.5 text-xs font-semibold text-[#0A0D12] bg-white border border-slate-300 hover:border-slate-400 rounded-full"
                      >
                        Review SKILL.md
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigate('try-agent')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-white bg-[#1B7D52] hover:bg-[#166c46] rounded-full"
                      >
                        Try in Antigravity
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Front Stitched Graph-Paper Pocket closing the folder cleanly on all 4 sides */}
            <div className="relative z-20 -mt-5">
              <div className="stitched-pocket-grid rounded-t-[24px] rounded-b-[32px] border border-slate-200/95 shadow-[0_20px_48px_rgba(14,34,64,0.10),0_-12px_28px_rgba(14,34,64,0.11)] p-2.5 sm:p-3">
                <div className="rounded-[22px] border-2 border-dashed border-slate-300/85 p-3.5 sm:p-5">
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                    <div className="bg-white/95 rounded-2xl border border-dashed border-slate-300/90 px-3.5 py-3">
                      <div className="text-xs font-medium text-slate-500">01. Short Video Input</div>
                      <div className="mt-1 font-mono text-xs sm:text-sm font-bold text-[#0A0D12]">
                        MP4 / WebM / MOV
                      </div>
                    </div>
                    <div className="bg-white/95 rounded-2xl border border-dashed border-slate-300/90 px-3.5 py-3">
                      <div className="text-xs font-medium text-slate-500">
                        02. rea-video Extraction
                      </div>
                      <div className="mt-1 font-mono text-xs sm:text-sm font-bold text-[#0A0D12]">
                        Shots · Palette · Stems
                      </div>
                    </div>
                    <div className="bg-white/95 rounded-2xl border border-dashed border-slate-300/90 px-3.5 py-3">
                      <div className="text-xs font-medium text-slate-500">
                        03. 100%-Match Package
                      </div>
                      <div className="mt-1 font-mono text-xs sm:text-sm font-bold text-[#0A0D12]">
                        SKILL.md + Templates
                      </div>
                    </div>
                    <div className="bg-white/95 rounded-2xl border border-dashed border-slate-300/90 px-3.5 py-3">
                      <div className="text-xs font-medium text-slate-500">04. Agent Execution</div>
                      <div className="mt-1 font-mono text-xs sm:text-sm font-bold text-[#0A0D12]">
                        Antigravity · Claude · Codex
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Main Studio Content Below the Pocket */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 sm:pt-12 space-y-20">
        {/* Instant Sample Blueprints echoing the 3 Hero Card Materials (Buttercream, Obsidian, Crisp Paper) */}
        <section aria-labelledby="sample-clips-heading" className="space-y-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-2">
              <h2
                id="sample-clips-heading"
                className="text-3xl sm:text-4xl font-extrabold tracking-[-0.03em] text-[#0A0D12]"
              >
                Or start from a pre-analyzed rea-video clip
              </h2>
              <p className="text-sm sm:text-base text-slate-600 max-w-2xl">
                Load a complete shot-by-shot blueprint with locked hex colors, typography, and audio
                stems to test the Skill Builder and Antigravity runner right away.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {PRESET_BLUEPRINTS.map((preset, idx) => {
              const isSelected = activeBlueprint.id === preset.id;
              const theme = SHOWCASE_CARD_THEMES[idx % SHOWCASE_CARD_THEMES.length];
              return (
                <article
                  key={preset.id}
                  className={`bg-white rounded-[28px] border overflow-hidden flex flex-col justify-between transition-all ${
                    isSelected
                      ? 'border-[#1B7D52] ring-2 ring-[#1B7D52]/20 shadow-[0_12px_28px_rgba(14,34,64,0.08)]'
                      : 'border-slate-200/90 hover:border-slate-300 shadow-[0_4px_16px_rgba(14,34,64,0.04)]'
                  }`}
                >
                  {/* Tactile Card Header echoing the hero card stack */}
                  <div className={`${theme.headerBg} ${theme.headerText} px-6 pt-5 pb-4 space-y-3`}>
                    <div className="flex items-center justify-between gap-2 text-xs font-mono tabular-nums opacity-85">
                      <span>
                        {preset.shots.length} shots · {preset.sourceFps} fps
                      </span>
                      <div className="flex items-center gap-1" aria-label="Extracted palette">
                        <span
                          className="w-3.5 h-3.5 rounded-full border border-black/20"
                          style={{ backgroundColor: preset.visualStyle.backgroundHex }}
                        />
                        <span
                          className="w-3.5 h-3.5 rounded-full border border-black/20"
                          style={{ backgroundColor: preset.visualStyle.foregroundHex }}
                        />
                        <span
                          className="w-3.5 h-3.5 rounded-full border border-black/20"
                          style={{ backgroundColor: preset.visualStyle.accentHex }}
                        />
                      </div>
                    </div>
                    <h3 className="text-xl font-extrabold tracking-tight">{preset.title}</h3>
                  </div>

                  <div className="p-6 flex-1 flex flex-col justify-between space-y-5">
                    <p className="text-sm text-slate-600 leading-relaxed">{preset.summary}</p>
                    <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-3">
                      <span className="font-mono text-xs text-slate-500 truncate">
                        {preset.sourceFile}
                      </span>
                      <button
                        type="button"
                        aria-label={`Load ${preset.title} blueprint`}
                        onClick={() => {
                          onSelectSamplePreset(preset);
                          onNavigate('deconstructor');
                        }}
                        className="inline-flex items-center gap-1 text-xs font-bold text-[#1B7D52] hover:text-[#156541] whitespace-nowrap shrink-0"
                      >
                        Load Blueprint
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* Remotion vs HyperFrames Comparison Matrix */}
        <section aria-labelledby="engine-compare-heading" className="space-y-6">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="max-w-2xl space-y-2">
              <h2
                id="engine-compare-heading"
                className="text-3xl sm:text-4xl font-extrabold tracking-[-0.03em] text-[#0A0D12]"
              >
                Compile into Remotion, HyperFrames, or both
              </h2>
              <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
                Every uploaded short video compiles cleanly to either React-based Remotion or
                zero-bundler Apache 2.0 HyperFrames.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => onStartWithEngine('remotion')}
                className="tactile-pill inline-flex items-center gap-2 px-4 py-2 text-sm font-bold text-[#0A0D12] hover:border-[#1B7D52] hover:text-[#1B7D52] rounded-full transition-colors whitespace-nowrap"
              >
                <Layers className="w-4 h-4" />
                Build Remotion Skill
              </button>
              <button
                type="button"
                onClick={() => onStartWithEngine('hyperframes')}
                className="tactile-pill inline-flex items-center gap-2 px-4 py-2 text-sm font-bold text-[#0A0D12] hover:border-[#1B7D52] hover:text-[#1B7D52] rounded-full transition-colors whitespace-nowrap"
              >
                <Terminal className="w-4 h-4" />
                Build HyperFrames Skill
              </button>
            </div>
          </div>

          <div className="bg-white border border-slate-200/90 rounded-[28px] overflow-hidden shadow-[0_4px_16px_rgba(14,34,64,0.04)]">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-[#F8FBFE]">
                    <th className="py-4 px-6 text-xs font-bold text-slate-600 w-48">
                      Specification
                    </th>
                    <th className="py-4 px-6 text-xs font-bold text-[#0A0D12]">
                      Remotion (React + TypeScript)
                    </th>
                    <th className="py-4 px-6 text-xs font-bold text-[#0A0D12]">
                      HyperFrames (HTML + CSS + GSAP)
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {ENGINE_COMPARISON_ROWS.map((row) => (
                    <tr key={row.dimension} className="hover:bg-[#F8FBFE]/80 transition-colors">
                      <td className="py-4 px-6 font-bold text-[#0A0D12] align-top">
                        {row.dimension}
                      </td>
                      <td
                        className={`py-4 px-6 text-slate-600 align-top ${
                          row.dimension === 'CLI Render Command'
                            ? 'font-mono text-xs text-[#0A0D12]'
                            : ''
                        }`}
                      >
                        {row.remotion}
                      </td>
                      <td
                        className={`py-4 px-6 text-slate-600 align-top ${
                          row.dimension === 'CLI Render Command'
                            ? 'font-mono text-xs text-[#0A0D12]'
                            : ''
                        }`}
                      >
                        {row.hyperframes}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Studio Preview & Try Agent Band */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <div className="lg:col-span-5 rounded-[28px] overflow-hidden border border-slate-200/90 bg-white min-h-[240px] shadow-[0_4px_16px_rgba(14,34,64,0.05)]">
            {heroImgFailed ? (
              <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center bg-[#F6DCAA]/40">
                <Film className="w-8 h-8 text-slate-500 mb-2" />
                <p className="text-xs text-slate-600">rea-video shot-to-skill workflow</p>
              </div>
            ) : (
              <img
                src={ASSET_PATHS.heroStudio}
                alt="Frosted acrylic timeline blocks and matte cinema filmstrip reel on a clean drafting surface"
                referrerPolicy="no-referrer"
                onError={() => setHeroImgFailed(true)}
                className="w-full h-full object-cover"
              />
            )}
          </div>
          <div className="lg:col-span-7 bg-[#F6DCAA] border-2 border-[#0A0D12]/10 rounded-[28px] p-7 sm:p-9 flex flex-col justify-between space-y-6 shadow-[0_8px_26px_rgba(14,34,64,0.06)]">
            <div className="space-y-3">
              <p className="text-xs font-bold text-[#0A0D12]/70">
                Antigravity · Claude Code · Codex · Cursor
              </p>
              <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0A0D12]">
                Test your compiled SKILL.md right here before installing it.
              </h2>
              <p className="text-sm sm:text-base text-[#0A0D12]/80 leading-relaxed">
                Open <span className="font-bold text-[#0A0D12]">Try Agent</span> to run your
                compiled <span className="font-mono font-semibold text-[#0A0D12]">SKILL.md</span>{' '}
                either as a 100% exact clone of your uploaded video or adapted to a brand-new
                product brief—with a live sandboxed animation preview side-by-side.
              </p>
            </div>
            <div>
              <button
                type="button"
                onClick={() => onNavigate('try-agent')}
                className="tactile-emerald-btn inline-flex items-center gap-2 px-7 py-3 text-sm font-bold rounded-full transition-all whitespace-nowrap"
              >
                Open Agent Playground
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
