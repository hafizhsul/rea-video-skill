import {
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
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
import { AnimatePresence, motion } from 'motion/react';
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
import {
  analyzeVideoWithLocalLlm,
  buildByoAgentPrompt,
  buildLocalVideoBlueprint,
  sampleVideoFramesInBrowser,
  USER_ENGINE_OPTIONS,
  type UserEngineMode,
} from '../utils/localVideoAnalyzer';
import { parseVideoMd } from '../utils/videoMdParser';

interface UploadAnalyzeViewProps {
  activeBlueprint: VideoBlueprint;
  uploadedVideo: UploadedVideoInfo | null;
  engineMode: UserEngineMode;
  localEndpoint: string;
  localModel: string;
  onChangeEngineMode: (mode: UserEngineMode) => void;
  onChangeLocalEndpoint: (value: string) => void;
  onChangeLocalModel: (value: string) => void;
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
  engineMode,
  localEndpoint,
  localModel,
  onChangeEngineMode,
  onChangeLocalEndpoint,
  onChangeLocalModel,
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
  const [errorRetryable, setErrorRetryable] = useState(false);
  const [analysisReady, setAnalysisReady] = useState(false);
  const [lastModelUsed, setLastModelUsed] = useState<string | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [pastedVideoMd, setPastedVideoMd] = useState('');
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

  const handleRunAnalysis = async (overrideMode?: UserEngineMode) => {
    if (!selectedFile || !uploadedVideo) {
      setErrorMsg('Upload a short video file first, or load one of the sample blueprints below.');
      setErrorRetryable(false);
      return;
    }

    const activeMode = overrideMode ?? engineMode;
    if (overrideMode) {
      onChangeEngineMode(overrideMode);
    }

    if (activeMode === 'byo-prompt') {
      const promptText = buildByoAgentPrompt(uploadedVideo);
      try {
        await navigator.clipboard.writeText(promptText);
        setCopiedPrompt(true);
        window.setTimeout(() => setCopiedPrompt(false), 2000);
      } catch {
        // Clipboard unavailable in some frames
      }
      return;
    }

    setErrorMsg(null);
    setErrorRetryable(false);
    setAnalyzing(true);
    setAnalysisStepIdx(0);
    setAnalysisReady(false);

    try {
      setAnalysisStepIdx(0);
      const frames = await sampleVideoFramesInBrowser(
        uploadedVideo.objectUrl,
        uploadedVideo.durationSec,
        {
          sampleCount: activeMode === 'local-llm' ? 10 : 14,
          captureJpeg: activeMode === 'local-llm',
        }
      );

      setAnalysisStepIdx(1);
      let nextBlueprint: VideoBlueprint;
      let usedLabel: string;

      if (activeMode === 'local-llm') {
        setAnalysisStepIdx(2);
        nextBlueprint = await analyzeVideoWithLocalLlm(
          localEndpoint,
          localModel,
          frames,
          uploadedVideo
        );
        usedLabel = `Local AI (${localModel.trim()})`;
      } else {
        setAnalysisStepIdx(2);
        nextBlueprint = buildLocalVideoBlueprint(frames, uploadedVideo);
        usedLabel = 'Browser Local (No API)';
      }

      onAnalysisComplete(nextBlueprint, uploadedVideo);
      setLastModelUsed(usedLabel);
      setAnalysisStepIdx(ANALYSIS_STEPS.length - 1);
      setAnalysisReady(true);
    } catch (err) {
      setErrorRetryable(activeMode === 'local-llm');
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to analyze video right now. Please try again.'
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const handleCopyByoPrompt = async () => {
    const meta = uploadedVideo ?? {
      fileName: activeBlueprint.sourceFile,
      durationSec: 12,
      width: 1920,
      height: 1080,
    };
    try {
      await navigator.clipboard.writeText(buildByoAgentPrompt(meta));
      setCopiedPrompt(true);
      window.setTimeout(() => setCopiedPrompt(false), 2000);
    } catch {
      setCopiedPrompt(false);
    }
  };

  const handleImportPastedVideoMd = () => {
    setErrorMsg(null);
    const result = parseVideoMd(pastedVideoMd);
    if (!result.blueprint) {
      setErrorMsg(result.error || 'Paste valid VIDEO.md markdown from your AI model.');
      return;
    }
    const fallbackVideo: UploadedVideoInfo = uploadedVideo ?? {
      fileName: result.blueprint.sourceFile,
      mimeType: 'video/mp4',
      sizeBytes: 0,
      durationSec: 10,
      width: 1920,
      height: 1080,
      objectUrl: '',
    };
    onAnalysisComplete(result.blueprint, fallbackVideo);
    setLastModelUsed('Your Own AI (VIDEO.md)');
    setAnalysisReady(true);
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
    <div className="pb-12">
      {/* Full-Bleed Sky-Blue Sculpted Cloud Hero + White Stitched Backing & Pocket Stack */}
      <section className="relative overflow-hidden -mt-[76px] pt-[118px] sm:pt-[134px] pb-12 sm:pb-14">
        {/* Photorealistic Volumetric Sky & Cumulus Clouds Backdrop with slow atmospheric drift */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden sky-hero-clouds-mask"
        >
          <img
            src={ASSET_PATHS.skyHeroClouds}
            alt=""
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover object-top select-none animate-sky-pan"
          />
        </div>

        <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          {/* Centered Chunky Pure-Black Hero Statement */}
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.42, ease: [0.16, 1, 0.3, 1] }}
            className="text-center max-w-2xl mx-auto space-y-4"
          >
            <h1 className="font-display text-[40px] sm:text-6xl lg:text-[68px] font-extrabold tracking-[-0.04em] text-[#000000] leading-[1.02]">
              Turn any short video
              <br />
              into an agent skill
            </h1>
            <motion.p
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.42, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
              className="text-base sm:text-lg font-medium text-[#0A0D12]/80 max-w-md mx-auto"
            >
              Upload a clip. Extract VIDEO.md. Run in Antigravity.
            </motion.p>
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.42, delay: 0.14, ease: [0.16, 1, 0.3, 1] }}
              className="pt-2 flex flex-wrap items-center justify-center gap-3"
            >
              <motion.button
                type="button"
                whileHover={{ y: -2, scale: 1.02 }}
                whileTap={{ y: 1, scale: 0.98 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                onClick={handleHeroPrimaryCta}
                className="tactile-emerald-btn inline-flex items-center gap-2 px-8 py-3.5 rounded-full text-sm sm:text-base font-bold transition-colors whitespace-nowrap"
              >
                <Upload className="w-4 h-4" />
                {uploadedVideo ? 'Analyze clip' : 'Upload video'}
              </motion.button>
            </motion.div>
          </motion.div>

          {/* Signature White Stitched Outer Backing Sleeve + Fanned 3-Card Stack */}
          <motion.div
            ref={pocketRef}
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="mt-12 sm:mt-16 max-w-4xl mx-auto relative pt-9 sm:pt-12"
          >
            {/* White Stitched Outer Folder Backing peeking behind the left & right card edges */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 sm:inset-x-1 top-6 sm:top-7 bottom-1 rounded-[34px] bg-white/95 border border-slate-200/90 shadow-[0_-10px_28px_rgba(14,34,64,0.10)] p-2.5"
            >
              <div className="w-full h-full rounded-[26px] border-2 border-dashed border-slate-300/80" />
            </div>

            {/* Back-Left Peeking Card: Slightly Tilted Dark Obsidian "rea-video Lab" */}
            <motion.button
              type="button"
              onClick={() => onNavigate('deconstructor')}
              aria-label="Open VIDEO.md Shot Deconstructor"
              initial={{ opacity: 0, y: 18, rotate: -0.4 }}
              animate={{ opacity: 1, y: 0, rotate: -1 }}
              whileHover={{ y: -8, rotate: -2.2 }}
              whileTap={{ y: -2 }}
              transition={{ type: 'spring', stiffness: 360, damping: 26 }}
              className="hidden sm:flex items-center justify-between gap-4 absolute left-10 right-[41%] top-1 h-28 px-5 pt-3.5 pb-12 rounded-t-[24px] bg-[#11141B] text-white border border-white/15 shadow-[0_-10px_26px_rgba(10,16,28,0.22)] text-left z-[2]"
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
            </motion.button>

            {/* Back-Right Peeking Card: Slightly Tilted Crisp White Studio Card */}
            <motion.button
              type="button"
              onClick={() => onNavigate('builder')}
              aria-label="Open Antigravity SKILL.md Builder"
              initial={{ opacity: 0, y: 18, rotate: 0.6 }}
              animate={{ opacity: 1, y: 0, rotate: 1.4 }}
              whileHover={{ y: -8, rotate: 2.6 }}
              whileTap={{ y: -2 }}
              transition={{ type: 'spring', stiffness: 360, damping: 26 }}
              className="hidden sm:flex items-center justify-between gap-3 absolute right-7 left-[60%] -top-1 h-28 px-5 pt-3.5 pb-12 rounded-t-[24px] bg-white text-[#0A0D12] border border-slate-200 shadow-[0_-10px_26px_rgba(14,34,64,0.14)] text-left z-[4]"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Settings className="w-4 h-4 text-slate-600 shrink-0" />
                <span className="font-display text-sm font-bold truncate">SKILL.md</span>
              </div>
              <div className="flex items-center gap-2 text-slate-600 shrink-0">
                <Palette className="w-4 h-4" />
                <Search className="w-4 h-4" />
              </div>
            </motion.button>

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
                <div className="flex flex-wrap items-center gap-2.5 text-xs font-semibold text-[#0A0D12]/80">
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
                  <label className="inline-flex items-center gap-1.5 bg-[#FBF2DA]/90 border border-[#0A0D12]/20 rounded-full px-2.5 py-1">
                    <span className="text-[11px] font-medium text-[#0A0D12]/70">Run on</span>
                    <select
                      aria-label="User analysis engine"
                      value={engineMode}
                      onChange={(e) => onChangeEngineMode(e.target.value as UserEngineMode)}
                      className="bg-transparent text-[11px] font-bold text-[#0A0D12] focus:outline-none pr-1"
                    >
                      {USER_ENGINE_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.shortLabel}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>

              <AnimatePresence mode="wait" initial={false}>
                {engineMode === 'local-llm' && (
                  <motion.div
                    key="local-llm-config"
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                    className="pb-3 flex flex-wrap items-center gap-2"
                  >
                    <input
                      id="local-llm-endpoint-input"
                      aria-label="Local model endpoint URL"
                      type="url"
                      value={localEndpoint}
                      onChange={(e) => onChangeLocalEndpoint(e.target.value)}
                      placeholder="http://localhost:11434"
                      className="flex-1 min-w-[180px] rounded-full bg-white/95 border border-[#0A0D12]/20 px-3 py-1 text-xs font-mono text-[#0A0D12] placeholder:text-slate-400 focus:border-[#1B7D52] focus:outline-none"
                    />
                    <input
                      id="local-llm-model-input"
                      aria-label="Local model name"
                      type="text"
                      value={localModel}
                      onChange={(e) => onChangeLocalModel(e.target.value)}
                      placeholder="gemma3:12b or qwen2.5vl:7b"
                      className="flex-1 min-w-[160px] rounded-full bg-white/95 border border-[#0A0D12]/20 px-3 py-1 text-xs font-mono text-[#0A0D12] placeholder:text-slate-400 focus:border-[#1B7D52] focus:outline-none"
                    />
                  </motion.div>
                )}

                {engineMode === 'byo-prompt' && (
                  <motion.div
                    key="byo-prompt-config"
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                    className="pb-3 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#0A0D12]/80">
                      <span>Copy prompt for your own AI (ChatGPT, Claude, Antigravity), then paste VIDEO.md:</span>
                      <button
                        type="button"
                        onClick={handleCopyByoPrompt}
                        className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-white border border-[#0A0D12]/25 text-xs font-bold text-[#0A0D12] hover:bg-slate-50"
                      >
                        {copiedPrompt ? <Check className="w-3.5 h-3.5 text-[#1B7D52]" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedPrompt ? 'Copied' : 'Copy Prompt'}
                      </button>
                    </div>
                    <div className="flex gap-2">
                      <textarea
                        aria-label="Paste VIDEO.md from your own AI"
                        rows={2}
                        value={pastedVideoMd}
                        onChange={(e) => setPastedVideoMd(e.target.value)}
                        placeholder="Paste VIDEO.md output from your AI here..."
                        className="flex-1 rounded-xl bg-white/95 border border-[#0A0D12]/20 px-3 py-1.5 text-xs font-mono text-[#0A0D12] placeholder:text-slate-400 focus:border-[#1B7D52] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={handleImportPastedVideoMd}
                        className="px-3.5 py-1.5 rounded-xl bg-[#0A0D12] text-white text-xs font-bold hover:bg-slate-800 whitespace-nowrap self-end"
                      >
                        Import
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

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
                  <motion.div
                    animate={{ scale: dragActive ? 1.015 : 1 }}
                    transition={{ type: 'spring', stiffness: 420, damping: 28 }}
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
                      <motion.div
                        animate={dragActive ? { y: -4, scale: 1.06 } : { y: 0, scale: 1 }}
                        transition={{ type: 'spring', stiffness: 400, damping: 22 }}
                        className="w-12 h-12 rounded-2xl bg-[#F6DCAA]/75 border border-[#0A0D12]/10 flex items-center justify-center text-[#0A0D12] shrink-0"
                      >
                        <Upload className="w-5 h-5" />
                      </motion.div>
                      <div className="space-y-0.5">
                        <h2 className="font-display text-lg sm:text-xl font-extrabold tracking-tight text-[#0A0D12]">
                          Drop a short video clip
                        </h2>
                        <p className="text-xs sm:text-sm text-slate-500">
                          MP4, WebM, or MOV · up to 15 MB
                        </p>
                      </div>
                    </div>
                    <label
                      htmlFor="short-video-upload-input"
                      className="inline-flex items-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-bold text-white bg-[#0A0D12] hover:bg-slate-800 active:scale-[0.98] rounded-full cursor-pointer transition-all whitespace-nowrap shrink-0"
                    >
                      Choose Video
                    </label>
                  </motion.div>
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
                        onClick={() => handleRunAnalysis()}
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

                <AnimatePresence>
                  {analyzing && (
                    <motion.div
                      key="analyzing-bar"
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.2 }}
                      className="rounded-xl border border-slate-200 bg-[#F8FBFE] p-3.5 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-semibold text-[#0A0D12]">
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1B7D52]" />
                          <span>Running rea-video multimodal extraction...</span>
                        </div>
                        <p className="text-xs text-slate-600 font-mono">
                          Step {analysisStepIdx + 1}/{ANALYSIS_STEPS.length}:{' '}
                          {ANALYSIS_STEPS[analysisStepIdx]}
                        </p>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-200/90 overflow-hidden">
                        <motion.div
                          initial={{ scaleX: 0.12 }}
                          animate={{
                            scaleX: (analysisStepIdx + 1) / ANALYSIS_STEPS.length,
                          }}
                          transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
                          style={{ transformOrigin: 'left center' }}
                          className="h-full w-full rounded-full bg-[#1B7D52]"
                        />
                      </div>
                    </motion.div>
                  )}

                  {errorMsg && (
                    <motion.div
                      key="error-banner"
                      role="alert"
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.18 }}
                      className="rounded-xl border border-red-200 bg-red-50/70 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2"
                    >
                      <p className="text-xs font-semibold text-red-700">{errorMsg}</p>
                      {errorRetryable && uploadedVideo && !analyzing && (
                        <button
                          type="button"
                          onClick={() => handleRunAnalysis('browser')}
                          className="px-3 py-1 rounded-full bg-white border border-red-300 text-xs font-bold text-red-800 hover:bg-red-50 whitespace-nowrap"
                        >
                          Run in Browser Instead
                        </button>
                      )}
                    </motion.div>
                  )}

                  {analysisReady && !analyzing && (
                    <motion.div
                      key="ready-banner"
                      role="status"
                      initial={{ opacity: 0, y: 6, scale: 0.99 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                      className="rounded-xl border border-emerald-200 bg-emerald-50/80 p-3.5 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-2 text-xs font-semibold text-emerald-950">
                        <CheckCircle2 className="w-4 h-4 text-[#1B7D52] shrink-0" />
                        <span>
                          Extracted {activeBlueprint.shots.length} shots into VIDEO.md &amp; SKILL.md
                          {lastModelUsed ? ` (${lastModelUsed})` : ''}.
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
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>

            {/* Front Stitched Graph-Paper Pocket closing the folder cleanly on all 4 sides */}
            <div className="relative z-20 -mt-5">
              <div className="stitched-pocket-grid rounded-t-[24px] rounded-b-[32px] border border-slate-200/95 shadow-[0_20px_48px_rgba(14,34,64,0.10),0_-12px_28px_rgba(14,34,64,0.11)] p-2.5 sm:p-3">
                <div className="rounded-[22px] border-2 border-dashed border-slate-300/85 p-3.5 sm:p-5">
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                    <motion.button
                      type="button"
                      whileHover={{ y: -3 }}
                      whileTap={{ scale: 0.98 }}
                      transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                      onClick={handleHeroPrimaryCta}
                      className="text-left bg-white/95 hover:bg-white rounded-2xl border border-dashed border-slate-300/90 hover:border-[#1B7D52]/60 px-3.5 py-2.5 transition-colors"
                    >
                      <div className="text-[11px] font-medium text-slate-500">01 · Upload</div>
                      <div className="mt-0.5 font-mono text-xs sm:text-sm font-bold text-[#0A0D12]">
                        Short Clip
                      </div>
                    </motion.button>
                    <motion.button
                      type="button"
                      whileHover={{ y: -3 }}
                      whileTap={{ scale: 0.98 }}
                      transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                      onClick={() => onNavigate('deconstructor')}
                      className="text-left bg-white/95 hover:bg-white rounded-2xl border border-dashed border-slate-300/90 hover:border-[#1B7D52]/60 px-3.5 py-2.5 transition-colors"
                    >
                      <div className="text-[11px] font-medium text-slate-500">02 · Decompose</div>
                      <div className="mt-0.5 font-mono text-xs sm:text-sm font-bold text-[#0A0D12]">
                        VIDEO.md
                      </div>
                    </motion.button>
                    <motion.button
                      type="button"
                      whileHover={{ y: -3 }}
                      whileTap={{ scale: 0.98 }}
                      transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                      onClick={() => onNavigate('builder')}
                      className="text-left bg-white/95 hover:bg-white rounded-2xl border border-dashed border-slate-300/90 hover:border-[#1B7D52]/60 px-3.5 py-2.5 transition-colors"
                    >
                      <div className="text-[11px] font-medium text-slate-500">03 · Compile</div>
                      <div className="mt-0.5 font-mono text-xs sm:text-sm font-bold text-[#0A0D12]">
                        SKILL.md
                      </div>
                    </motion.button>
                    <motion.button
                      type="button"
                      whileHover={{ y: -3 }}
                      whileTap={{ scale: 0.98 }}
                      transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                      onClick={() => onNavigate('try-agent')}
                      className="text-left bg-white/95 hover:bg-white rounded-2xl border border-dashed border-slate-300/90 hover:border-[#1B7D52]/60 px-3.5 py-2.5 transition-colors"
                    >
                      <div className="text-[11px] font-medium text-slate-500">04 · Run</div>
                      <div className="mt-0.5 font-mono text-xs sm:text-sm font-bold text-[#0A0D12]">
                        Antigravity
                      </div>
                    </motion.button>
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* Main Studio Content Below the Pocket */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 sm:pt-12 space-y-16">
        {/* Sample Blueprints echoing the 3 Hero Card Materials */}
        <section aria-labelledby="sample-clips-heading" className="space-y-6">
          <div className="flex items-end justify-between gap-4">
            <h2
              id="sample-clips-heading"
              className="text-2xl sm:text-3xl font-extrabold tracking-[-0.03em] text-[#0A0D12]"
            >
              Try a sample clip
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {PRESET_BLUEPRINTS.map((preset, idx) => {
              const isSelected = activeBlueprint.id === preset.id;
              const theme = SHOWCASE_CARD_THEMES[idx % SHOWCASE_CARD_THEMES.length];
              return (
                <motion.article
                  key={preset.id}
                  initial={{ opacity: 0, y: 18 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.15 }}
                  whileHover={{ y: -5 }}
                  transition={{
                    duration: 0.34,
                    delay: idx * 0.06,
                    ease: [0.16, 1, 0.3, 1],
                    y: { duration: 0.18, ease: [0.16, 1, 0.3, 1] },
                  }}
                  className={`bg-white rounded-[26px] border overflow-hidden flex flex-col justify-between transition-shadow ${
                    isSelected
                      ? 'border-[#1B7D52] ring-2 ring-[#1B7D52]/20 shadow-[0_14px_32px_rgba(14,34,64,0.12)]'
                      : 'border-slate-200/90 hover:border-slate-300 shadow-[0_6px_18px_rgba(14,34,64,0.06)] hover:shadow-[0_14px_30px_rgba(14,34,64,0.11)]'
                  }`}
                >
                  <div className={`${theme.headerBg} ${theme.headerText} px-5 pt-4 pb-4 space-y-2.5`}>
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
                    <h3 className="text-lg font-extrabold tracking-tight">{preset.title}</h3>
                  </div>

                  <div className="p-5 flex items-center justify-between gap-3">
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
                      className="group inline-flex items-center gap-1 text-xs font-bold text-[#1B7D52] hover:text-[#156541] whitespace-nowrap shrink-0"
                    >
                      Open
                      <ArrowRight className="w-3.5 h-3.5 transition-transform duration-150 group-hover:translate-x-0.5" />
                    </button>
                  </div>
                </motion.article>
              );
            })}
          </div>
        </section>

        {/* Compact Render Engines Picker (Remotion vs HyperFrames) */}
        <section aria-labelledby="engine-compare-heading" className="space-y-6">
          <h2
            id="engine-compare-heading"
            className="text-2xl sm:text-3xl font-extrabold tracking-[-0.03em] text-[#0A0D12]"
          >
            Choose your render engine
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <motion.div
              initial={{ opacity: 0, y: 18 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.15 }}
              whileHover={{ y: -4 }}
              transition={{
                duration: 0.34,
                ease: [0.16, 1, 0.3, 1],
                y: { duration: 0.18, ease: [0.16, 1, 0.3, 1] },
              }}
              className="bg-white border border-slate-200/90 rounded-[26px] p-6 flex flex-col justify-between gap-5 shadow-[0_6px_18px_rgba(14,34,64,0.06)] hover:shadow-[0_14px_30px_rgba(14,34,64,0.11)] transition-shadow"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xl font-extrabold text-[#0A0D12]">Remotion</h3>
                  <span className="font-mono text-xs text-slate-500">React + TSX</span>
                </div>
                <p className="text-sm text-slate-600">
                  Best for data charts, UI mockups, and typed React templates.
                </p>
                <div className="pt-2 font-mono text-xs text-slate-500 bg-[#F6FAFE] rounded-xl px-3.5 py-2 border border-slate-200/80 truncate">
                  {ENGINE_COMPARISON_ROWS[5].remotion}
                </div>
              </div>
              <div>
                <motion.button
                  type="button"
                  whileHover={{ y: -1 }}
                  whileTap={{ scale: 0.98 }}
                  transition={{ duration: 0.14 }}
                  onClick={() => onStartWithEngine('remotion')}
                  className="tactile-pill inline-flex items-center gap-2 px-4 py-2 text-sm font-bold text-[#0A0D12] hover:border-[#1B7D52] hover:text-[#1B7D52] rounded-full transition-colors whitespace-nowrap"
                >
                  <Layers className="w-4 h-4" />
                  Build Remotion Skill
                </motion.button>
              </div>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 18 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.15 }}
              whileHover={{ y: -4 }}
              transition={{
                duration: 0.34,
                delay: 0.06,
                ease: [0.16, 1, 0.3, 1],
                y: { duration: 0.18, ease: [0.16, 1, 0.3, 1] },
              }}
              className="bg-white border border-slate-200/90 rounded-[26px] p-6 flex flex-col justify-between gap-5 shadow-[0_6px_18px_rgba(14,34,64,0.06)] hover:shadow-[0_14px_30px_rgba(14,34,64,0.11)] transition-shadow"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xl font-extrabold text-[#0A0D12]">HyperFrames</h3>
                  <span className="font-mono text-xs text-slate-500">HTML + GSAP · Apache 2.0</span>
                </div>
                <p className="text-sm text-slate-600">
                  Best for kinetic type, motion cards, and zero-bundler agent edits.
                </p>
                <div className="pt-2 font-mono text-xs text-slate-500 bg-[#F6FAFE] rounded-xl px-3.5 py-2 border border-slate-200/80 truncate">
                  {ENGINE_COMPARISON_ROWS[5].hyperframes}
                </div>
              </div>
              <div>
                <motion.button
                  type="button"
                  whileHover={{ y: -1 }}
                  whileTap={{ scale: 0.98 }}
                  transition={{ duration: 0.14 }}
                  onClick={() => onStartWithEngine('hyperframes')}
                  className="tactile-pill inline-flex items-center gap-2 px-4 py-2 text-sm font-bold text-[#0A0D12] hover:border-[#1B7D52] hover:text-[#1B7D52] rounded-full transition-colors whitespace-nowrap"
                >
                  <Terminal className="w-4 h-4" />
                  Build HyperFrames Skill
                </motion.button>
              </div>
            </motion.div>
          </div>
        </section>

        {/* Compact Studio Preview & Try Agent Band */}
        <motion.section
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.15 }}
          transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
          className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch"
        >
          <div className="group lg:col-span-5 rounded-[26px] overflow-hidden border border-slate-200/90 bg-white min-h-[210px] shadow-[0_8px_24px_rgba(14,34,64,0.08)]">
            {heroImgFailed ? (
              <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center bg-[#F6DCAA]/40">
                <Film className="w-8 h-8 text-slate-500 mb-2" />
                <p className="text-xs text-slate-600">rea-video workflow</p>
              </div>
            ) : (
              <img
                src={ASSET_PATHS.heroStudio}
                alt="Frosted acrylic timeline blocks and matte cinema filmstrip reel on a clean drafting surface"
                referrerPolicy="no-referrer"
                onError={() => setHeroImgFailed(true)}
                className="w-full h-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]"
              />
            )}
          </div>
          <div className="lg:col-span-7 bg-[#F6DCAA] border-2 border-[#0A0D12]/10 rounded-[26px] p-7 sm:p-8 flex flex-col justify-between space-y-5 shadow-[0_10px_28px_rgba(14,34,64,0.09)]">
            <div className="space-y-2">
              <p className="text-xs font-bold text-[#0A0D12]/65">
                Antigravity · Claude Code · Codex · Cursor
              </p>
              <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0A0D12]">
                Test your SKILL.md live.
              </h2>
              <p className="text-sm sm:text-base text-[#0A0D12]/80">
                Clone the clip or remix it for a new brief with instant preview.
              </p>
            </div>
            <div>
              <motion.button
                type="button"
                whileHover={{ y: -2, scale: 1.02 }}
                whileTap={{ y: 1, scale: 0.98 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                onClick={() => onNavigate('try-agent')}
                className="tactile-emerald-btn inline-flex items-center gap-2 px-7 py-3 text-sm font-bold rounded-full transition-colors whitespace-nowrap"
              >
                Open Playground
                <ArrowRight className="w-4 h-4" />
              </motion.button>
            </div>
          </div>
        </motion.section>
      </div>
    </div>
  );
}
