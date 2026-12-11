import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { DeconstructorView } from './components/DeconstructorView';
import { ExportModal } from './components/ExportModal';
import { SkillBuilderView } from './components/SkillBuilderView';
import { TopBar } from './components/TopBar';
import { TryAgentView } from './components/TryAgentView';
import { UploadAnalyzeView } from './components/UploadAnalyzeView';
import { VectorGroundScene } from './components/VectorGroundScene';
import { DEFAULT_SKILL_CONFIG, PRESET_BLUEPRINTS } from './data/presets';
import type {
  ActiveView,
  AspectPreset,
  SavedSkillRecord,
  SkillConfig,
  UploadedVideoInfo,
  VideoBlueprint,
  VideoEngine,
  WorkflowBlueprint,
} from './types/reavideo';
import {
  DEFAULT_LOCAL_ENDPOINT,
  DEFAULT_LOCAL_MODEL,
  type UserEngineMode,
} from './utils/localVideoAnalyzer';
import { generateSkillBundle, sanitizeSkillSlug } from './utils/skillGenerator';
import { getBlueprintDuration } from './utils/videoMdParser';
import { createZipArchive } from './utils/zip';

const SAVED_SKILLS_STORAGE_KEY = 'reavideo_skills_saved_v1';
const USER_ENGINE_STORAGE_KEY = 'reavideo_user_engine_v1';

interface UserEnginePref {
  mode: UserEngineMode;
  localEndpoint: string;
  localModel: string;
}

function readInitialUserEnginePref(): UserEnginePref {
  try {
    const raw = window.localStorage.getItem(USER_ENGINE_STORAGE_KEY);
    if (!raw) {
      return {
        mode: 'browser',
        localEndpoint: DEFAULT_LOCAL_ENDPOINT,
        localModel: DEFAULT_LOCAL_MODEL,
      };
    }
    const parsed = JSON.parse(raw);
    const mode: UserEngineMode =
      parsed?.mode === 'browser' || parsed?.mode === 'local-llm' || parsed?.mode === 'byo-prompt'
        ? parsed.mode
        : 'browser';
    return {
      mode,
      localEndpoint:
        typeof parsed?.localEndpoint === 'string' && parsed.localEndpoint.trim()
          ? parsed.localEndpoint
          : DEFAULT_LOCAL_ENDPOINT,
      localModel:
        typeof parsed?.localModel === 'string' && parsed.localModel.trim()
          ? parsed.localModel
          : DEFAULT_LOCAL_MODEL,
    };
  } catch {
    return {
      mode: 'browser',
      localEndpoint: DEFAULT_LOCAL_ENDPOINT,
      localModel: DEFAULT_LOCAL_MODEL,
    };
  }
}

function readInitialSavedSkills(): SavedSkillRecord[] {
  try {
    const raw = window.localStorage.getItem(SAVED_SKILLS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function getInitialView(): ActiveView {
  const params = new URLSearchParams(window.location.search);
  const viewParam = params.get('view');
  if (
    viewParam === 'upload' ||
    viewParam === 'deconstructor' ||
    viewParam === 'builder' ||
    viewParam === 'try-agent'
  ) {
    return viewParam;
  }
  if (params.get('autostart') === '1') {
    return 'builder';
  }
  return 'upload';
}

function mapAspectToResolution(aspectRatio: VideoBlueprint['aspectRatio']): AspectPreset {
  if (aspectRatio === '9:16') return '1080x1920';
  if (aspectRatio === '1:1') return '1080x1080';
  return '1920x1080';
}

function mapFpsToPreset(fps: number): 24 | 30 | 60 {
  if (fps <= 26) return 24;
  if (fps >= 48) return 60;
  return 30;
}

export default function App() {
  const [activeView, setActiveView] = useState<ActiveView>(getInitialView);
  const [blueprint, setBlueprint] = useState<VideoBlueprint>(() =>
    structuredClone(PRESET_BLUEPRINTS[0])
  );
  const [config, setConfig] = useState<SkillConfig>(() => structuredClone(DEFAULT_SKILL_CONFIG));
  const [uploadedVideo, setUploadedVideo] = useState<UploadedVideoInfo | null>(null);
  const [savedSkills, setSavedSkills] = useState<SavedSkillRecord[]>(readInitialSavedSkills);
  const [exportOpen, setExportOpen] = useState(false);
  const [enginePref, setEnginePref] = useState<UserEnginePref>(readInitialUserEnginePref);

  const objectUrlRef = useRef<string | null>(null);

  useEffect(() => {
    const previousUrl = objectUrlRef.current;
    const nextUrl = uploadedVideo?.objectUrl ?? null;
    if (previousUrl && previousUrl !== nextUrl) {
      URL.revokeObjectURL(previousUrl);
    }
    objectUrlRef.current = nextUrl;
  }, [uploadedVideo]);

  useEffect(() => {
    return () => {
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
      }
    };
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(SAVED_SKILLS_STORAGE_KEY, JSON.stringify(savedSkills));
    } catch {
      // Ignore storage quota restrictions
    }
  }, [savedSkills]);

  useEffect(() => {
    try {
      window.localStorage.setItem(USER_ENGINE_STORAGE_KEY, JSON.stringify(enginePref));
    } catch {
      // Ignore storage quota restrictions
    }
  }, [enginePref]);

  const compiledFiles = useMemo(
    () => generateSkillBundle(blueprint, config),
    [blueprint, config]
  );

  const triggerZipDownload = (targetBlueprint: VideoBlueprint, targetConfig: SkillConfig) => {
    const bundleFiles = generateSkillBundle(targetBlueprint, targetConfig);
    const archiveBytes = createZipArchive(
      bundleFiles.map((f) => ({ path: f.path, content: f.content }))
    );
    const slug = sanitizeSkillSlug(targetConfig.skillName) || 'rea-video-skill';
    const blob = new Blob([archiveBytes], { type: 'application/zip' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${slug}.zip`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleNavigate = (view: ActiveView) => {
    setActiveView(view);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleAnalysisComplete = (
    analyzedBlueprint: VideoBlueprint,
    videoInfo: UploadedVideoInfo
  ) => {
    setBlueprint(analyzedBlueprint);
    setUploadedVideo(videoInfo);
    const derivedSlug =
      sanitizeSkillSlug(`rea-video-${analyzedBlueprint.title}`) || 'rea-video-exact-recreator';
    setConfig((prev) => ({
      ...prev,
      skillName: derivedSlug,
      description: `Recreate "${analyzedBlueprint.title}" (${analyzedBlueprint.shots.length} shots, ${analyzedBlueprint.aspectRatio}) with 100%-match palette, typography, and pacing.`,
      resolution: mapAspectToResolution(analyzedBlueprint.aspectRatio),
      fps: mapFpsToPreset(analyzedBlueprint.sourceFps),
      brandAccent: analyzedBlueprint.visualStyle.accentHex || prev.brandAccent,
    }));
  };

  const handleSelectSamplePreset = (preset: VideoBlueprint) => {
    const cloned = structuredClone(preset);
    setBlueprint(cloned);
    setConfig((prev) => ({
      ...prev,
      skillName: sanitizeSkillSlug(`rea-video-${cloned.title}`) || prev.skillName,
      resolution: mapAspectToResolution(cloned.aspectRatio),
      fps: mapFpsToPreset(cloned.sourceFps),
      brandAccent: cloned.visualStyle.accentHex || prev.brandAccent,
    }));
  };

  const handleStartWithEngine = (engine: VideoEngine) => {
    const nextSlug =
      engine === 'hyperframes'
        ? 'rea-video-hyperframes-builder'
        : engine === 'hybrid'
          ? 'rea-video-hybrid-router'
          : 'rea-video-remotion-builder';
    setConfig((prev) => ({
      ...prev,
      engine,
      skillName: nextSlug,
    }));
    handleNavigate('builder');
  };

  const handleSaveSkill = () => {
    const normalizedSlug = sanitizeSkillSlug(config.skillName) || 'rea-video-skill';
    const nextConfig: SkillConfig = {
      ...structuredClone(config),
      skillName: normalizedSlug,
    };
    const record: SavedSkillRecord = {
      id: `skill-${Date.now()}`,
      savedAt: new Date().toISOString(),
      blueprintId: blueprint.id,
      blueprintTitle: blueprint.title,
      shotCount: blueprint.shots.length,
      durationSec: getBlueprintDuration(blueprint),
      config: nextConfig,
    };

    setSavedSkills((prev) => [
      record,
      ...prev.filter((item) => item.config.skillName !== normalizedSlug),
    ]);
    setConfig(nextConfig);
  };

  const handleLoadSavedSkill = (record: SavedSkillRecord) => {
    const matchedPreset = PRESET_BLUEPRINTS.find((p) => p.id === record.blueprintId);
    if (matchedPreset) {
      setBlueprint(structuredClone(matchedPreset));
    }
    setConfig(structuredClone(record.config));
    handleNavigate('builder');
  };

  const handleDownloadSavedSkill = (record: SavedSkillRecord) => {
    const matchedPreset =
      PRESET_BLUEPRINTS.find((p) => p.id === record.blueprintId) ?? blueprint;
    triggerZipDownload(matchedPreset, record.config);
  };

  const handleDeleteSavedSkill = (id: string) => {
    setSavedSkills((prev) => prev.filter((item) => item.id !== id));
  };

  const handleApplyWorkflowTemplate = (engine: VideoEngine, workflow: WorkflowBlueprint) => {
    setConfig((prev) => ({
      ...prev,
      engine,
      runtime: workflow.runtime,
      skillName: sanitizeSkillSlug(workflow.id.replace(/^wf-/, 'rea-video-')),
      description: workflow.summary,
    }));
    handleNavigate('builder');
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative min-h-screen flex flex-col sky-page-canvas text-[#0E1117] overflow-x-clip">
        {/* Layered Vector Meadow Horizon with drifting clouds, swaying wildflowers & depth parallax */}
        <VectorGroundScene />

        <TopBar
          activeView={activeView}
          onNavigate={handleNavigate}
          onOpenExport={() => setExportOpen(true)}
        />

        <main className="relative z-10 flex-1 w-full">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeView}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            >
              {activeView === 'upload' && (
                <UploadAnalyzeView
                  activeBlueprint={blueprint}
                  uploadedVideo={uploadedVideo}
                  engineMode={enginePref.mode}
                  localEndpoint={enginePref.localEndpoint}
                  localModel={enginePref.localModel}
                  onChangeEngineMode={(mode) => setEnginePref((prev) => ({ ...prev, mode }))}
                  onChangeLocalEndpoint={(localEndpoint) =>
                    setEnginePref((prev) => ({ ...prev, localEndpoint }))
                  }
                  onChangeLocalModel={(localModel) => setEnginePref((prev) => ({ ...prev, localModel }))}
                  onSetUploadedVideo={setUploadedVideo}
                  onAnalysisComplete={handleAnalysisComplete}
                  onSelectSamplePreset={handleSelectSamplePreset}
                  onNavigate={handleNavigate}
                  onStartWithEngine={handleStartWithEngine}
                />
              )}

              {activeView === 'deconstructor' && (
                <DeconstructorView
                  blueprint={blueprint}
                  uploadedVideo={uploadedVideo}
                  onUpdateBlueprint={setBlueprint}
                  onSendToBuilder={() => handleNavigate('builder')}
                />
              )}

              {activeView === 'builder' && (
                <SkillBuilderView
                  blueprint={blueprint}
                  config={config}
                  files={compiledFiles}
                  savedCount={savedSkills.length}
                  onUpdateConfig={setConfig}
                  onSaveSkill={handleSaveSkill}
                  onEditBlueprint={() => handleNavigate('deconstructor')}
                  onTryInAgent={() => handleNavigate('try-agent')}
                />
              )}

              {activeView === 'try-agent' && (
                <TryAgentView
                  blueprint={blueprint}
                  config={config}
                  files={compiledFiles}
                  uploadedVideo={uploadedVideo}
                  savedSkills={savedSkills}
                  engineMode={enginePref.mode}
                  localEndpoint={enginePref.localEndpoint}
                  localModel={enginePref.localModel}
                  onChangeEngineMode={(mode) => setEnginePref((prev) => ({ ...prev, mode }))}
                  onChangeLocalEndpoint={(localEndpoint) =>
                    setEnginePref((prev) => ({ ...prev, localEndpoint }))
                  }
                  onChangeLocalModel={(localModel) => setEnginePref((prev) => ({ ...prev, localModel }))}
                  onUpdateConfig={setConfig}
                  onLoadSavedSkill={handleLoadSavedSkill}
                  onDownloadSavedSkill={handleDownloadSavedSkill}
                  onDeleteSavedSkill={handleDeleteSavedSkill}
                  onApplyWorkflowTemplate={handleApplyWorkflowTemplate}
                  onOpenBuilder={() => handleNavigate('builder')}
                  onOpenExport={() => setExportOpen(true)}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </main>

        <footer className="relative z-10 mt-auto px-4 sm:px-6 lg:px-8 pt-28 sm:pt-36 pb-8 sm:pb-12">
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.2 }}
            transition={{ duration: 0.36, ease: [0.16, 1, 0.3, 1] }}
            className="max-w-6xl mx-auto stitched-pocket-grid bg-white/92 backdrop-blur-md rounded-[28px] border border-white/80 shadow-[0_18px_46px_rgba(14,42,28,0.22)] px-6 sm:px-8 py-4 sm:py-5"
          >
            <div className="rounded-[20px] border-2 border-dashed border-slate-300/85 px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-600">
              <div className="font-display text-sm font-extrabold text-[#0A0D12]">ReaVideo Skills</div>
              <div className="flex flex-wrap items-center gap-6 font-semibold">
                <button
                  type="button"
                  onClick={() => handleNavigate('upload')}
                  className="hover:text-[#0A0D12] transition-colors"
                >
                  Upload
                </button>
                <button
                  type="button"
                  onClick={() => handleNavigate('deconstructor')}
                  className="hover:text-[#0A0D12] transition-colors"
                >
                  Deconstructor
                </button>
                <button
                  type="button"
                  onClick={() => handleNavigate('builder')}
                  className="hover:text-[#0A0D12] transition-colors"
                >
                  Skill Builder
                </button>
                <button
                  type="button"
                  onClick={() => handleNavigate('try-agent')}
                  className="hover:text-[#0A0D12] transition-colors"
                >
                  Try Agent
                </button>
              </div>
              <div>Shot-to-skill studio for rea-video, Antigravity, Remotion, and HyperFrames.</div>
            </div>
          </motion.div>
        </footer>

        <ExportModal
          open={exportOpen}
          config={config}
          files={compiledFiles}
          onClose={() => setExportOpen(false)}
          onDownloadZip={() => triggerZipDownload(blueprint, config)}
        />
      </div>
    </MotionConfig>
  );
}
