import {
  ArrowRight,
  BookmarkPlus,
  Check,
  Copy,
  Download,
  RotateCcw,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { DEFAULT_SKILL_CONFIG } from '../data/presets';
import type {
  AgentRuntime,
  AspectPreset,
  GeneratedSkillFile,
  PipelineStageToggles,
  SkillConfig,
  VideoBlueprint,
  VideoEngine,
} from '../types/reavideo';
import {
  getInstallCommand,
  sanitizeSkillSlug,
  validateSkillConfig,
} from '../utils/skillGenerator';
import { calculateBlueprintStats } from '../utils/videoMdParser';
import { MotionPreviewPlayer } from './MotionPreviewPlayer';

interface SkillBuilderViewProps {
  blueprint: VideoBlueprint;
  config: SkillConfig;
  files: GeneratedSkillFile[];
  savedCount: number;
  onUpdateConfig: (next: SkillConfig) => void;
  onSaveSkill: () => void;
  onEditBlueprint: () => void;
  onTryInAgent: () => void;
}

const RUNTIME_OPTIONS: { id: AgentRuntime; label: string }[] = [
  { id: 'antigravity', label: 'Antigravity' },
  { id: 'claude-code', label: 'Claude Code' },
  { id: 'codex', label: 'Codex' },
  { id: 'cursor', label: 'Cursor' },
  { id: 'universal', label: 'Universal' },
];

const ENGINE_OPTIONS: { id: VideoEngine; label: string; note: string }[] = [
  { id: 'remotion', label: 'Remotion', note: 'React + TSX' },
  { id: 'hyperframes', label: 'HyperFrames', note: 'HTML + GSAP' },
  { id: 'hybrid', label: 'Hybrid', note: 'Auto-Route' },
];

const ACCENT_SWATCHES = [
  { label: 'Forest Emerald', value: '#1B7B50' },
  { label: 'Obsidian Ink', value: '#0F172A' },
  { label: 'Cinema Cobalt', value: '#1D4ED8' },
  { label: 'Studio Ochre', value: '#B45309' },
];

const STAGE_ITEMS: { key: keyof PipelineStageToggles; label: string; detail: string }[] = [
  {
    key: 'runReaVideoSplit',
    label: 'Run rea-video analysis',
    detail: 'Shot boundary split & audio stem separation',
  },
  {
    key: 'parseVideoMdSchema',
    label: 'Validate VIDEO.md schema',
    detail: 'Load shot-schema.json frame offsets & visual tokens',
  },
  {
    key: 'generateEngineCode',
    label: 'Generate renderer code',
    detail: 'Write Remotion TSX or HyperFrames HTML/GSAP',
  },
  {
    key: 'verifyPreviewFrames',
    label: 'Capture verification stills',
    detail: 'Inspect keyframe PNGs before full MP4 encode',
  },
  {
    key: 'muxSeparatedAudio',
    label: 'Mux separated audio stems',
    detail: 'Merge voice/music/SFX at -14 LUFS via FFmpeg',
  },
];

export function SkillBuilderView({
  blueprint,
  config,
  files,
  savedCount,
  onUpdateConfig,
  onSaveSkill,
  onEditBlueprint,
  onTryInAgent,
}: SkillBuilderViewProps) {
  const [activeFilePath, setActiveFilePath] = useState<string>(files[0]?.path ?? 'SKILL.md');
  const [copiedFile, setCopiedFile] = useState(false);
  const [copiedInstall, setCopiedInstall] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);

  // Keep active tab valid when switching engines (e.g. Composition.tsx <-> index.html)
  useEffect(() => {
    if (!files.some((f) => f.path === activeFilePath)) {
      setActiveFilePath(files[0]?.path ?? 'SKILL.md');
    }
  }, [files, activeFilePath]);

  const activeFile = files.find((f) => f.path === activeFilePath) ?? files[0];
  const stats = useMemo(
    () => calculateBlueprintStats(blueprint, config.fps),
    [blueprint, config.fps]
  );
  const installCmd = useMemo(() => getInstallCommand(config), [config]);

  const handleToggleStage = (key: keyof PipelineStageToggles) => {
    onUpdateConfig({
      ...config,
      stages: {
        ...config.stages,
        [key]: !config.stages[key],
      },
    });
  };

  const handleSaveClick = () => {
    const errors = validateSkillConfig(config);
    setValidationErrors(errors);
    if (errors.length > 0) {
      setSaveNotice(null);
      return;
    }
    onSaveSkill();
    setSaveNotice(`Saved "${sanitizeSkillSlug(config.skillName)}" to Saved Skills Library.`);
    window.setTimeout(() => setSaveNotice(null), 3000);
  };

  const handleReset = () => {
    onUpdateConfig(structuredClone(DEFAULT_SKILL_CONFIG));
    setValidationErrors([]);
    setSaveNotice(null);
  };

  const handleCopyFile = async () => {
    if (!activeFile) return;
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopiedFile(true);
      window.setTimeout(() => setCopiedFile(false), 1800);
    } catch {
      setCopiedFile(false);
    }
  };

  const handleCopyInstall = async () => {
    try {
      await navigator.clipboard.writeText(installCmd);
      setCopiedInstall(true);
      window.setTimeout(() => setCopiedInstall(false), 1800);
    } catch {
      setCopiedInstall(false);
    }
  };

  const handleDownloadSingleFile = () => {
    if (!activeFile) return;
    const blob = new Blob([activeFile.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = activeFile.path.split('/').pop() ?? 'SKILL.md';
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
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-[#0A0D12]/75">
              Active Blueprint: {blueprint.title} · {stats.shotCount} shots ·{' '}
              {stats.durationSec.toFixed(1)}s · {stats.totalFrames} frames @ {config.fps} fps
            </p>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#000000]">
              AI Agent Skill Compiler
            </h1>
            <p className="text-sm sm:text-base text-[#0A0D12]/80 max-w-2xl">
              Configure your target coding agent and video engine to compile a complete,
              100%-match <span className="font-mono font-semibold text-[#000000]">SKILL.md</span>{' '}
              package ready for Antigravity, Claude Code, Codex, or Cursor.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onEditBlueprint}
              className="tactile-pill px-4 py-2 text-sm font-bold text-[#0A0D12] hover:bg-slate-50 rounded-full transition-colors whitespace-nowrap"
            >
              Edit Shots ({stats.shotCount})
            </button>
            <button
              type="button"
              onClick={handleSaveClick}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-bold text-white bg-[#0A0D12] hover:bg-slate-800 rounded-full transition-colors whitespace-nowrap"
            >
              <BookmarkPlus className="w-4 h-4" />
              Save Skill ({savedCount})
            </button>
            <button
              type="button"
              onClick={onTryInAgent}
              className="tactile-emerald-btn inline-flex items-center gap-1.5 px-5 py-2 text-sm font-bold rounded-full transition-all whitespace-nowrap"
            >
              Try in Agent
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 space-y-6">
        {validationErrors.length > 0 && (
          <div role="alert" className="bg-red-50 border border-red-200 rounded-2xl p-4 space-y-1">
            <p className="text-xs font-semibold text-red-800">
              Fix configuration errors before saving:
            </p>
            <ul className="list-disc list-inside text-xs text-red-700 space-y-0.5">
              {validationErrors.map((err) => (
                <li key={err}>{err}</li>
              ))}
            </ul>
          </div>
        )}

        {saveNotice && (
          <div
            role="status"
            className="bg-emerald-50 border border-emerald-200 rounded-2xl px-4 py-3 text-xs font-semibold text-emerald-900"
          >
            {saveNotice}
          </div>
        )}

        {/* Main Two-Column Workbench */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left Column: Configuration Form */}
          <section
            aria-label="Skill configuration"
            className="lg:col-span-5 bg-white border border-slate-200/90 rounded-2xl p-6 space-y-6"
          >
            <div className="flex items-center justify-between gap-2 pb-4 border-b border-slate-200">
              <h2 className="text-base font-bold text-[#0E1117]">Skill Specification</h2>
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-[#0E1117] transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Defaults
              </button>
            </div>

            {/* Skill Identity */}
            <div className="space-y-4">
              <div>
                <label
                  htmlFor="skill-name-input"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Skill Identifier (kebab-case)
                </label>
                <input
                  id="skill-name-input"
                  type="text"
                  value={config.skillName}
                  onChange={(e) => onUpdateConfig({ ...config, skillName: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono text-[#0E1117] focus:border-[#1B7B50] focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-slate-500 font-mono">
                  Slug: {sanitizeSkillSlug(config.skillName) || 'invalid-slug'}
                </p>
              </div>

              <div>
                <label
                  htmlFor="skill-desc-input"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Skill Trigger Description
                </label>
                <textarea
                  id="skill-desc-input"
                  rows={3}
                  value={config.description}
                  onChange={(e) => onUpdateConfig({ ...config, description: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-[#0E1117] focus:border-[#1B7B50] focus:outline-none"
                />
              </div>
            </div>

            {/* Video Engine Selector */}
            <div className="space-y-2">
              <span className="block text-xs font-medium text-slate-700">Target Video Engine</span>
              <div role="group" aria-label="Target video engine" className="grid grid-cols-3 gap-2">
                {ENGINE_OPTIONS.map((opt) => {
                  const active = config.engine === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onUpdateConfig({ ...config, engine: opt.id })}
                      className={`px-3 py-2.5 rounded-xl border text-left transition-colors focus-visible:outline-2 focus-visible:outline-[#1B7B50] ${
                        active
                          ? 'bg-[#1B7B50] text-white border-[#1B7B50]'
                          : 'bg-[#F8FBFE] text-[#0E1117] border-slate-200 hover:border-slate-400'
                      }`}
                    >
                      <div className="text-xs font-semibold whitespace-nowrap">{opt.label}</div>
                      <div
                        className={`text-[11px] mt-0.5 whitespace-nowrap ${
                          active ? 'text-emerald-100' : 'text-slate-500'
                        }`}
                      >
                        {opt.note}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Agent Runtime Selector (includes Antigravity) */}
            <div className="space-y-2">
              <span className="block text-xs font-medium text-slate-700">Target Coding Agent</span>
              <div
                role="group"
                aria-label="Target coding agent runtime"
                className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-1 p-1 bg-slate-100 rounded-2xl sm:rounded-full border border-slate-200"
              >
                {RUNTIME_OPTIONS.map((rt) => {
                  const active = config.runtime === rt.id;
                  return (
                    <button
                      key={rt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onUpdateConfig({ ...config, runtime: rt.id })}
                      className={`px-2.5 py-1.5 text-[11px] font-semibold rounded-full transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-white text-[#0E1117] shadow-xs'
                          : 'text-slate-600 hover:text-[#0E1117]'
                      }`}
                    >
                      {rt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Resolution & FPS */}
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="output-resolution"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Output Resolution
                </label>
                <select
                  id="output-resolution"
                  value={config.resolution}
                  onChange={(e) =>
                    onUpdateConfig({ ...config, resolution: e.target.value as AspectPreset })
                  }
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-[#0E1117] focus:border-[#1B7B50] focus:outline-none"
                >
                  <option value="1920x1080">1920x1080 (16:9)</option>
                  <option value="1080x1920">1080x1920 (9:16)</option>
                  <option value="1080x1080">1080x1080 (1:1)</option>
                  <option value="3840x2160">3840x2160 (4K)</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="output-fps"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Frame Rate
                </label>
                <select
                  id="output-fps"
                  value={config.fps}
                  onChange={(e) =>
                    onUpdateConfig({ ...config, fps: Number(e.target.value) as 24 | 30 | 60 })
                  }
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-[#0E1117] focus:border-[#1B7B50] focus:outline-none"
                >
                  <option value={24}>24 fps (Cinema)</option>
                  <option value={30}>30 fps (Standard)</option>
                  <option value={60}>60 fps (UI Smooth)</option>
                </select>
              </div>
            </div>

            {/* Brand Accent Swatches */}
            <div className="space-y-2">
              <span className="block text-xs font-medium text-slate-700">
                Composition Accent Token
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {ACCENT_SWATCHES.map((swatch) => {
                  const selected = config.brandAccent === swatch.value;
                  return (
                    <button
                      key={swatch.value}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => onUpdateConfig({ ...config, brandAccent: swatch.value })}
                      className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs rounded-full border transition-colors ${
                        selected
                          ? 'border-[#0E1117] bg-slate-100 text-[#0E1117] font-semibold'
                          : 'border-slate-200 bg-white text-slate-600 hover:border-slate-400'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="w-3 h-3 rounded-full shrink-0"
                        style={{ backgroundColor: swatch.value }}
                      />
                      {swatch.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Pipeline Automation Stages */}
            <fieldset className="space-y-3 pt-2 border-t border-slate-200">
              <legend className="text-xs font-bold text-[#0E1117]">
                Automated Pipeline Stages
              </legend>
              <div className="space-y-2.5">
                {STAGE_ITEMS.map((stage) => (
                  <label
                    key={stage.key}
                    className="flex items-start gap-3 text-sm text-slate-800 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={config.stages[stage.key]}
                      onChange={() => handleToggleStage(stage.key)}
                      className="mt-1 rounded border-slate-300 accent-[#1B7B50]"
                    />
                    <span>
                      <span className="block text-xs font-semibold text-[#0E1117]">
                        {stage.label}
                      </span>
                      <span className="block text-xs text-slate-500">{stage.detail}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          </section>

          {/* Right Column: Motion Preview + Multi-File Code Inspector */}
          <div className="lg:col-span-7 space-y-6">
            <MotionPreviewPlayer blueprint={blueprint} config={config} />

            {/* Generated Skill Bundle Inspector */}
            <section
              aria-label="Generated skill bundle files"
              className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden"
            >
              {/* Single-row File Tabs */}
              <div className="px-3 pt-2.5 border-b border-slate-200 bg-[#F8FBFE] flex items-center justify-between gap-3">
                <div
                  role="tablist"
                  aria-label="Generated skill files"
                  className="flex items-center gap-1 overflow-x-auto flex-nowrap min-w-0"
                >
                  {files.map((file) => {
                    const isActive = activeFile?.path === file.path;
                    const shortName = file.path.split('/').pop() ?? file.path;
                    return (
                      <button
                        key={file.path}
                        type="button"
                        role="tab"
                        title={file.path}
                        aria-selected={isActive}
                        onClick={() => setActiveFilePath(file.path)}
                        className={`px-3 py-2 text-xs font-mono rounded-t-xl border-x border-t transition-colors whitespace-nowrap shrink-0 ${
                          isActive
                            ? 'bg-white text-[#0E1117] border-slate-200 font-semibold -mb-px'
                            : 'bg-transparent text-slate-600 border-transparent hover:text-[#0E1117]'
                        }`}
                      >
                        {shortName}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2 pb-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleCopyFile}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:border-slate-400 rounded-full transition-colors whitespace-nowrap"
                  >
                    {copiedFile ? (
                      <Check className="w-3.5 h-3.5 text-[#1B7B50]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedFile ? 'Copied' : 'Copy'}
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadSingleFile}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:border-slate-400 rounded-full transition-colors whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download
                  </button>
                </div>
              </div>

              {activeFile && (
                <>
                  <div className="px-4 py-2.5 border-b border-slate-100 bg-white text-xs text-slate-500 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold text-[#0E1117]">
                        {activeFile.path}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{activeFile.description}</span>
                    </div>
                    <span className="font-mono tabular-nums shrink-0">
                      {activeFile.content.split('\n').length} lines
                    </span>
                  </div>
                  <pre
                    data-testid="skill-code-viewer"
                    className="p-4 text-xs font-mono leading-relaxed text-slate-800 bg-[#F8FBFE]/70 overflow-auto max-h-[440px]"
                  >
                    <code>{activeFile.content}</code>
                  </pre>
                </>
              )}

              {/* Install Command Footer */}
              <div className="px-4 py-3 border-t border-slate-200 bg-[#F6E2B3]/35 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-semibold text-[#0E1117]/70">
                    Install Command ({config.runtime})
                  </div>
                  <code className="block text-xs font-mono text-[#0E1117] truncate mt-0.5">
                    {installCmd}
                  </code>
                </div>
                <button
                  type="button"
                  onClick={handleCopyInstall}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[#0E1117] bg-white border border-[#0E1117]/15 hover:border-[#1B7B50] hover:text-[#1B7B50] rounded-full transition-colors whitespace-nowrap shrink-0"
                >
                  {copiedInstall ? (
                    <Check className="w-3.5 h-3.5 text-[#1B7B50]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copiedInstall ? 'Copied' : 'Copy Command'}
                </button>
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
