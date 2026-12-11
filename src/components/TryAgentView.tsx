import {
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FolderOpen,
  Loader2,
  Play,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { WORKFLOW_BLUEPRINTS } from '../data/presets';
import type {
  AgentRunResult,
  AgentRuntime,
  GeneratedSkillFile,
  SavedSkillRecord,
  SkillConfig,
  UploadedVideoInfo,
  VideoBlueprint,
  VideoEngine,
  WorkflowBlueprint,
} from '../types/reavideo';
import {
  buildInstantLocalAgentRun,
  runSkillWithLocalLlm,
  USER_ENGINE_OPTIONS,
  type UserEngineMode,
} from '../utils/localVideoAnalyzer';
import {
  getAgentInvocationPrompt,
  getInstallCommand,
  getInstallDirectory,
  sanitizeSkillSlug,
} from '../utils/skillGenerator';

interface TryAgentViewProps {
  blueprint: VideoBlueprint;
  config: SkillConfig;
  files: GeneratedSkillFile[];
  uploadedVideo: UploadedVideoInfo | null;
  savedSkills: SavedSkillRecord[];
  engineMode: UserEngineMode;
  localEndpoint: string;
  localModel: string;
  onChangeEngineMode: (mode: UserEngineMode) => void;
  onChangeLocalEndpoint: (value: string) => void;
  onChangeLocalModel: (value: string) => void;
  onUpdateConfig: (next: SkillConfig) => void;
  onLoadSavedSkill: (record: SavedSkillRecord) => void;
  onDownloadSavedSkill: (record: SavedSkillRecord) => void;
  onDeleteSavedSkill: (id: string) => void;
  onApplyWorkflowTemplate: (engine: VideoEngine, workflow: WorkflowBlueprint) => void;
  onOpenBuilder: () => void;
  onOpenExport: () => void;
}

const AGENT_PERSONAS: { id: AgentRuntime; label: string; folder: string }[] = [
  { id: 'antigravity', label: 'Antigravity', folder: '.agent/skills/' },
  { id: 'claude-code', label: 'Claude Code', folder: '.claude/skills/' },
  { id: 'codex', label: 'Codex', folder: '.agents/skills/' },
  { id: 'cursor', label: 'Cursor', folder: '.cursor/skills/' },
];

export function TryAgentView({
  blueprint,
  config,
  files,
  uploadedVideo,
  savedSkills,
  engineMode,
  localEndpoint,
  localModel,
  onChangeEngineMode,
  onChangeLocalEndpoint,
  onChangeLocalModel,
  onUpdateConfig,
  onLoadSavedSkill,
  onDownloadSavedSkill,
  onDeleteSavedSkill,
  onApplyWorkflowTemplate,
  onOpenBuilder,
  onOpenExport,
}: TryAgentViewProps) {
  const [runMode, setRunMode] = useState<'exact' | 'remake'>('exact');
  const [topicPrompt, setTopicPrompt] = useState(
    'Recreate this exact visual rhythm and pacing to announce our new zero-config developer CLI tool.'
  );
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [runResult, setRunResult] = useState<AgentRunResult | null>(null);
  const [resultTab, setResultTab] = useState<'preview' | 'code' | 'trace'>('preview');
  const [previewKey, setPreviewKey] = useState(0);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Workflow walkthrough state
  const [selectedWorkflowId, setSelectedWorkflowId] = useState<string>(WORKFLOW_BLUEPRINTS[0].id);
  const [activeStepIdx, setActiveStepIdx] = useState<number>(0);

  const activeWorkflow =
    WORKFLOW_BLUEPRINTS.find((w) => w.id === selectedWorkflowId) ?? WORKFLOW_BLUEPRINTS[0];
  const activeStep = activeWorkflow.steps[activeStepIdx] ?? activeWorkflow.steps[0];

  const skillMdFile = useMemo(() => files.find((f) => f.path === 'SKILL.md'), [files]);
  const shotSchemaFile = useMemo(
    () => files.find((f) => f.path === 'references/shot-schema.json'),
    [files]
  );

  const installCmd = useMemo(() => getInstallCommand(config), [config]);
  const installDir = useMemo(
    () => getInstallDirectory(config.runtime, config.skillName),
    [config.runtime, config.skillName]
  );
  const invocationPrompt = useMemo(
    () => getAgentInvocationPrompt(blueprint, config),
    [blueprint, config]
  );

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      setCopiedKey(null);
    }
  };

  const handleRunSkill = async () => {
    if (!skillMdFile) return;
    if (runMode === 'remake' && topicPrompt.trim().length < 5) {
      setRunError('Describe the new topic or product brief before running in Remake mode.');
      return;
    }

    setRunning(true);
    setRunError(null);

    try {
      let result: AgentRunResult;
      if (engineMode === 'local-llm') {
        result = await runSkillWithLocalLlm({
          endpointRaw: localEndpoint,
          modelNameRaw: localModel,
          skillMd: skillMdFile.content,
          shotSchemaJson: shotSchemaFile?.content ?? '{}',
          blueprint,
          config,
          mode: runMode,
          topicPrompt: runMode === 'remake' ? topicPrompt.trim() : '',
        });
      } else {
        result = buildInstantLocalAgentRun(
          blueprint,
          config,
          runMode,
          runMode === 'remake' ? topicPrompt.trim() : ''
        );
      }

      setRunResult(result);
      setResultTab('preview');
      setPreviewKey((k) => k + 1);
    } catch (err) {
      setRunError(
        err instanceof Error ? err.message : 'Unable to run skill right now. Please try again.'
      );
    } finally {
      setRunning(false);
    }
  };

  const handleDownloadGeneratedCode = () => {
    if (!runResult) return;
    const ext = runResult.codeLanguage === 'tsx' ? 'tsx' : 'html';
    const fileName =
      ext === 'tsx'
        ? `${sanitizeSkillSlug(config.skillName) || 'composition'}.tsx`
        : `${sanitizeSkillSlug(config.skillName) || 'scene'}.html`;
    const blob = new Blob([runResult.generatedCode], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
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
              {sanitizeSkillSlug(config.skillName)} · {config.runtime} · {config.engine}
            </p>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#000000]">
              Try Agent Playground
            </h1>
            <p className="text-sm text-[#0A0D12]/75">
              Run your <span className="font-mono font-semibold">SKILL.md</span> live or export to Antigravity, Claude Code, Codex, or Cursor.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onOpenBuilder}
              className="tactile-pill px-4 py-2 text-sm font-bold text-[#0A0D12] hover:bg-slate-50 rounded-full transition-colors whitespace-nowrap"
            >
              Edit SKILL.md
            </button>
            <button
              type="button"
              onClick={onOpenExport}
              className="inline-flex items-center gap-1.5 px-5 py-2 text-sm font-bold text-white bg-[#0A0D12] hover:bg-slate-800 rounded-full transition-colors whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              Download Skill ZIP
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 space-y-14">
      {/* Live Agent Skill Playground */}
      <section aria-labelledby="try-skill-heading" className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left: Runner Controls & External Agent Handoff */}
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white border border-slate-200/90 rounded-2xl p-6 space-y-5">
            <div className="pb-3 border-b border-slate-200">
              <h2 id="try-skill-heading" className="text-base font-bold text-[#0E1117]">
                Live Skill Runner
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Feeds your exact SKILL.md + shot-schema.json into the agent to generate runnable code.
              </p>
            </div>

            {/* Agent Persona Picker */}
            <div className="space-y-2">
              <span className="block text-xs font-medium text-slate-700">Agent Runtime</span>
              <div
                role="group"
                aria-label="Choose AI agent runtime"
                className="grid grid-cols-2 gap-2"
              >
                {AGENT_PERSONAS.map((agent) => {
                  const active = config.runtime === agent.id;
                  return (
                    <button
                      key={agent.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onUpdateConfig({ ...config, runtime: agent.id })}
                      className={`px-3 py-2 rounded-xl border text-left transition-colors ${
                        active
                          ? 'bg-[#1B7B50] text-white border-[#1B7B50]'
                          : 'bg-[#F8FBFE] text-[#0E1117] border-slate-200 hover:border-slate-400'
                      }`}
                    >
                      <div className="text-xs font-semibold">{agent.label}</div>
                      <div
                        className={`text-[11px] font-mono truncate ${
                          active ? 'text-emerald-100' : 'text-slate-500'
                        }`}
                      >
                        {agent.folder}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Run Mode Toggle */}
            <div className="space-y-2">
              <span className="block text-xs font-medium text-slate-700">Generation Mode</span>
              <div
                role="group"
                aria-label="Skill test mode"
                className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-full border border-slate-200"
              >
                <button
                  type="button"
                  aria-pressed={runMode === 'exact'}
                  onClick={() => setRunMode('exact')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-full transition-colors whitespace-nowrap ${
                    runMode === 'exact'
                      ? 'bg-white text-[#0E1117] shadow-xs'
                      : 'text-slate-600 hover:text-[#0E1117]'
                  }`}
                >
                  100% Exact Clone
                </button>
                <button
                  type="button"
                  aria-pressed={runMode === 'remake'}
                  onClick={() => setRunMode('remake')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-full transition-colors whitespace-nowrap ${
                    runMode === 'remake'
                      ? 'bg-white text-[#0E1117] shadow-xs'
                      : 'text-slate-600 hover:text-[#0E1117]'
                  }`}
                >
                  Remake New Topic
                </button>
              </div>
            </div>

            {runMode === 'remake' && (
              <div>
                <label htmlFor="remake-topic-input" className="block text-xs font-medium text-slate-700 mb-1">
                  New Video Topic / Brief (keeps 100% of analyzed style &amp; timing)
                </label>
                <textarea
                  id="remake-topic-input"
                  rows={3}
                  value={topicPrompt}
                  onChange={(e) => setTopicPrompt(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-[#0E1117] focus:border-[#1B7B50] focus:outline-none"
                />
              </div>
            )}

            {/* User-Owned Execution Engine */}
            <div className="space-y-1.5">
              <label htmlFor="playground-model-select" className="block text-xs font-medium text-slate-700">
                Run Engine
              </label>
              <select
                id="playground-model-select"
                value={engineMode}
                onChange={(e) => onChangeEngineMode(e.target.value as UserEngineMode)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-[#0E1117] focus:border-[#1B7B50] focus:outline-none"
              >
                {USER_ENGINE_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
              {engineMode === 'local-llm' && (
                <div className="grid grid-cols-1 gap-1.5 pt-1">
                  <input
                    type="url"
                    aria-label="Local model endpoint URL"
                    value={localEndpoint}
                    onChange={(e) => onChangeLocalEndpoint(e.target.value)}
                    placeholder="http://localhost:11434"
                    className="w-full rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-mono text-[#0E1117] focus:border-[#1B7B50] focus:outline-none"
                  />
                  <input
                    type="text"
                    aria-label="Local model name"
                    value={localModel}
                    onChange={(e) => onChangeLocalModel(e.target.value)}
                    placeholder="gemma3:12b or qwen2.5-coder:7b"
                    className="w-full rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-mono text-[#0E1117] focus:border-[#1B7B50] focus:outline-none"
                  />
                </div>
              )}
            </div>

            {runError && (
              <p role="alert" className="text-xs font-medium text-red-700">
                {runError}
              </p>
            )}

            <button
              type="button"
              disabled={running}
              onClick={handleRunSkill}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#1B7B50] hover:bg-[#156541] disabled:bg-slate-300 disabled:text-slate-500 rounded-full shadow-[0_6px_18px_rgba(27,123,80,0.28)] transition-colors"
            >
              {running ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Executing SKILL.md in Agent...
                </>
              ) : (
                <>
                  <Play className="w-4 h-4" />
                  Run Skill Now
                </>
              )}
            </button>
          </div>

          {/* Direct Install into Antigravity / External Agent */}
          <div className="bg-[#F6E2B3]/45 border border-[#0E1117]/10 rounded-2xl p-6 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-[#0E1117]">
                Use in {AGENT_PERSONAS.find((a) => a.id === config.runtime)?.label ?? config.runtime}
              </h3>
              <p className="text-xs text-[#0E1117]/70 mt-0.5 font-mono">
                Path: {installDir}/SKILL.md
              </p>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#0E1117]">1. Install Skill Pack</span>
                <button
                  type="button"
                  onClick={() => handleCopy('handoff-install', installCmd)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#1B7B50] hover:underline"
                >
                  {copiedKey === 'handoff-install' ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copiedKey === 'handoff-install' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <pre className="p-2.5 rounded-xl bg-white border border-[#0E1117]/10 text-xs font-mono text-slate-800 overflow-x-auto">
                {installCmd}
              </pre>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#0E1117]">2. Paste Prompt in Agent</span>
                <button
                  type="button"
                  onClick={() => handleCopy('handoff-prompt', invocationPrompt)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#1B7B50] hover:underline"
                >
                  {copiedKey === 'handoff-prompt' ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copiedKey === 'handoff-prompt' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <p className="p-2.5 rounded-xl bg-white border border-[#0E1117]/10 text-xs text-slate-700 leading-relaxed">
                {invocationPrompt}
              </p>
            </div>
          </div>
        </div>

        {/* Right: Output Stage (Live Preview / Generated Code / Execution Trace) */}
        <div className="lg:col-span-7 bg-white border border-slate-200/90 rounded-2xl overflow-hidden">
          <div className="px-4 pt-3 border-b border-slate-200 bg-[#F8FBFE] flex flex-wrap items-center justify-between gap-3">
            <div role="tablist" aria-label="Agent output tabs" className="flex items-center gap-1">
              {(
                [
                  { id: 'preview', label: 'Live Preview' },
                  { id: 'code', label: 'Generated Code' },
                  { id: 'trace', label: 'Agent Trace' },
                ] as const
              ).map((tab) => {
                const active = resultTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setResultTab(tab.id)}
                    className={`px-3 py-2 text-xs font-semibold rounded-t-xl border-x border-t transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-white text-[#0E1117] border-slate-200 -mb-px'
                        : 'bg-transparent text-slate-600 border-transparent hover:text-[#0E1117]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {runResult && (
              <div className="flex items-center gap-2 pb-2">
                {resultTab === 'preview' && (
                  <button
                    type="button"
                    onClick={() => setPreviewKey((k) => k + 1)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:border-slate-400 rounded-full"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Replay
                  </button>
                )}
                {resultTab === 'code' && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleCopy('gen-code', runResult.generatedCode)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:border-slate-400 rounded-full"
                    >
                      {copiedKey === 'gen-code' ? (
                        <Check className="w-3.5 h-3.5 text-[#1B7B50]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      {copiedKey === 'gen-code' ? 'Copied' : 'Copy Code'}
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadGeneratedCode}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:border-slate-400 rounded-full"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          {!runResult && !running && (
            <div className="p-10 text-center space-y-4 min-h-[420px] flex flex-col items-center justify-center">
              <div className="space-y-1.5 max-w-md">
                <h3 className="text-base font-bold text-[#0E1117]">
                  Ready to execute {sanitizeSkillSlug(config.skillName)}
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Click <span className="font-semibold text-[#0E1117]">Run Skill Now</span> to watch
                  the agent read your compiled <span className="font-mono">SKILL.md</span>, generate{' '}
                  {config.engine === 'remotion' ? 'Remotion TSX' : 'HyperFrames HTML/GSAP'} code, and
                  render a live animated preview you can compare against your reference video.
                </p>
              </div>
            </div>
          )}

          {running && (
            <div className="p-10 text-center space-y-3 min-h-[420px] flex flex-col items-center justify-center">
              <Loader2 className="w-6 h-6 animate-spin text-[#1B7B50]" />
              <p className="text-sm font-semibold text-[#0E1117]">
                Agent is executing SKILL.md ({config.engine})...
              </p>
              <p className="text-xs text-slate-500 max-w-sm">
                Reading shot-schema.json, locking color &amp; typography tokens, and building your
                recreated animation preview.
              </p>
            </div>
          )}

          {runResult && !running && (
            <div className="p-5 space-y-5">
              <p className="text-sm text-slate-700">{runResult.summary}</p>

              {resultTab === 'preview' && (
                <div className="space-y-4">
                  <div
                    className={`grid gap-4 ${
                      uploadedVideo ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1'
                    }`}
                  >
                    {uploadedVideo && (
                      <div className="space-y-1.5">
                        <div className="text-xs font-medium text-slate-500">
                          Original Uploaded Video
                        </div>
                        <div className="aspect-video rounded-xl overflow-hidden border border-slate-200 bg-[#0E1117]">
                          <video
                            src={uploadedVideo.objectUrl}
                            controls
                            playsInline
                            className="w-full h-full object-contain"
                          />
                        </div>
                      </div>
                    )}
                    <div className="space-y-1.5">
                      <div className="text-xs font-medium text-slate-500">
                        Recreated Output from SKILL.md (Sandboxed Preview)
                      </div>
                      <div className="aspect-video rounded-xl overflow-hidden border border-slate-200 bg-[#0E1117]">
                        <iframe
                          key={previewKey}
                          title="Recreated video preview from SKILL.md"
                          sandbox="allow-scripts"
                          srcDoc={runResult.previewHtml}
                          className="w-full h-full border-0 bg-white"
                        />
                      </div>
                    </div>
                  </div>

                  {runResult.fidelityNotes.length > 0 && (
                    <div className="rounded-xl border border-slate-200 bg-[#F8FBFE] p-4 space-y-2">
                      <div className="text-xs font-bold text-[#0E1117]">
                        1:1 Fidelity Verification Notes
                      </div>
                      <ul className="space-y-1.5 text-xs text-slate-600">
                        {runResult.fidelityNotes.map((note) => (
                          <li key={note} className="flex items-start gap-2">
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#1B7B50] mt-0.5 shrink-0" />
                            <span>{note}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {resultTab === 'code' && (
                <pre className="p-4 rounded-xl border border-slate-200 bg-[#F8FBFE] text-xs font-mono leading-relaxed text-slate-800 overflow-auto max-h-[460px]">
                  <code>{runResult.generatedCode}</code>
                </pre>
              )}

              {resultTab === 'trace' && (
                <ol className="divide-y divide-slate-200 border border-slate-200 rounded-xl bg-[#F8FBFE]">
                  {runResult.executionSteps.map((step) => (
                    <li key={step.step} className="p-4 space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-[#0E1117]">
                          0{step.step}. {step.action}
                        </span>
                        <span className="font-mono text-slate-500">{step.tool}</span>
                      </div>
                      <p className="text-xs text-slate-600">{step.result}</p>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Curated Agent Workflow Blueprints */}
      <section aria-labelledby="workflow-blueprints-heading" className="space-y-6">
        <h2 id="workflow-blueprints-heading" className="text-2xl font-bold text-[#0E1117]">
          Production Workflow Blueprints
        </h2>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 space-y-3">
            {WORKFLOW_BLUEPRINTS.map((wf) => {
              const selected = wf.id === activeWorkflow.id;
              return (
                <button
                  key={wf.id}
                  type="button"
                  onClick={() => {
                    setSelectedWorkflowId(wf.id);
                    setActiveStepIdx(0);
                  }}
                  aria-pressed={selected}
                  className={`w-full text-left p-5 rounded-2xl border transition-colors focus-visible:outline-2 focus-visible:outline-[#1B7B50] ${
                    selected
                      ? 'bg-white border-[#1B7B50] ring-1 ring-[#1B7B50]'
                      : 'bg-white border-slate-200/90 hover:border-slate-400'
                  }`}
                >
                  <div className="text-xs text-slate-500 font-mono">
                    {wf.engine} · {wf.runtime} · {wf.turnaround}
                  </div>
                  <div className="mt-1.5 text-base font-bold text-[#0E1117]">{wf.title}</div>
                  <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">{wf.summary}</p>
                </button>
              );
            })}
          </div>

          <div className="lg:col-span-7 bg-white border border-slate-200/90 rounded-2xl p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
              <div>
                <p className="text-xs text-slate-500">
                  Audience: {activeWorkflow.audience} · {activeWorkflow.turnaround}
                </p>
                <h3 className="text-lg font-bold text-[#0E1117] mt-1">
                  {activeWorkflow.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onApplyWorkflowTemplate(activeWorkflow.engine, activeWorkflow)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1B7B50] hover:bg-[#156541] rounded-full transition-colors whitespace-nowrap"
              >
                Load into Builder
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {activeWorkflow.steps.map((step, idx) => {
                const isCurrent = idx === activeStepIdx;
                return (
                  <button
                    key={step.id}
                    type="button"
                    onClick={() => setActiveStepIdx(idx)}
                    className={`p-3 rounded-xl border text-left transition-colors ${
                      isCurrent
                        ? 'bg-[#1B7B50] text-white border-[#1B7B50]'
                        : 'bg-[#F8FBFE] text-slate-700 border-slate-200 hover:border-slate-400'
                    }`}
                  >
                    <div
                      className={`font-mono text-[11px] tabular-nums whitespace-nowrap ${
                        isCurrent ? 'text-emerald-100' : 'text-slate-500'
                      }`}
                    >
                      0{step.order} · {step.actor}
                    </div>
                    <div className="text-xs font-semibold mt-1 line-clamp-2">{step.title}</div>
                  </button>
                );
              })}
            </div>

            <div className="rounded-xl border border-slate-200 bg-[#F8FBFE] p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-bold text-[#0E1117]">
                  0{activeStep.order}. {activeStep.title}
                </span>
                <span className="font-mono text-xs text-slate-500">Actor: {activeStep.actor}</span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">{activeStep.summary}</p>
              <pre className="p-2.5 rounded-lg bg-white border border-slate-200 text-xs font-mono text-slate-800 overflow-x-auto">
                {activeStep.command}
              </pre>
              <div className="text-xs text-slate-600">
                <span className="font-semibold text-[#0E1117]">Artifact: </span>
                <span className="font-mono text-slate-700">{activeStep.artifact}</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Saved Skills Library */}
      <section aria-labelledby="saved-skills-heading" className="space-y-4">
        <div>
          <h2 id="saved-skills-heading" className="text-2xl font-bold text-[#0E1117]">
            Saved Skills Library
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            {savedSkills.length} {savedSkills.length === 1 ? 'saved skill' : 'saved skills'} stored
            locally in your browser.
          </p>
        </div>

        {savedSkills.length === 0 ? (
          <div className="bg-white border border-slate-200/90 rounded-2xl p-10 text-center space-y-4">
            <FolderOpen className="w-8 h-8 text-slate-400 mx-auto" />
            <div className="space-y-1">
              <h3 className="text-base font-bold text-[#0E1117]">No saved skills yet</h3>
              <p className="text-sm text-slate-600 max-w-md mx-auto">
                Save any analyzed video skill in the Skill Builder to reuse or re-export it here.
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenBuilder}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0E1117] hover:bg-slate-800 rounded-full transition-colors"
            >
              Open Skill Builder
            </button>
          </div>
        ) : (
          <div className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-[#F8FBFE] text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Skill Slug</th>
                    <th className="py-3 px-4">Blueprint</th>
                    <th className="py-3 px-4">Engine / Runtime</th>
                    <th className="py-3 px-4 text-right">Spec</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {savedSkills.map((record) => (
                    <tr key={record.id} className="hover:bg-[#F8FBFE]/80 transition-colors">
                      <td className="py-3.5 px-4 font-mono text-xs font-medium text-[#0E1117]">
                        {record.config.skillName}
                      </td>
                      <td className="py-3.5 px-4 text-slate-700">
                        <div>{record.blueprintTitle}</div>
                        <div className="text-xs text-slate-500 font-mono tabular-nums">
                          {record.shotCount} shots · {record.durationSec.toFixed(1)}s
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-600 font-mono">
                        {record.config.engine} · {record.config.runtime}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-xs text-slate-600 tabular-nums">
                        {record.config.resolution} · {record.config.fps} fps
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onLoadSavedSkill(record)}
                            className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:border-[#1B7B50] hover:text-[#1B7B50] rounded-full transition-colors"
                          >
                            Load
                          </button>
                          <button
                            type="button"
                            onClick={() => onDownloadSavedSkill(record)}
                            aria-label={`Download ZIP for '${record.config.skillName}'`}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:border-slate-400 rounded-full transition-colors"
                          >
                            <Download className="w-3.5 h-3.5" />
                            ZIP
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteSavedSkill(record.id)}
                            aria-label={`Delete '${record.config.skillName}'`}
                            className="inline-flex items-center justify-center w-8 h-8 rounded-full text-red-700 hover:bg-red-50 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
      </div>
    </div>
  );
}
