export type ShotClass =
  | 'coded-motion'
  | 'screen-recording'
  | '3d-render'
  | 'ai-generated'
  | 'live-action';

export type VideoEngine = 'remotion' | 'hyperframes' | 'hybrid';

export type AgentRuntime = 'antigravity' | 'claude-code' | 'codex' | 'cursor' | 'universal';

export type AspectPreset = '1920x1080' | '1080x1920' | '1080x1080' | '3840x2160';

export type ActiveView = 'upload' | 'deconstructor' | 'builder' | 'try-agent';

export interface VisualStyleTokens {
  backgroundHex: string;
  foregroundHex: string;
  accentHex: string;
  typographyStyle: string;
  layoutRhythm: string;
  transitionStyle: string;
}

export type TransitionType =
  | 'hard_cut'
  | 'dissolve'
  | 'fade'
  | 'slide'
  | 'zoom'
  | 'whip'
  | 'flash';

export interface ShotItem {
  id: string;
  index: number;
  title: string;
  startSec: number;
  endSec: number;
  shotClass: ShotClass;
  cadenceFps: number;
  cameraMotion: string;
  onScreenText: string;
  visualPrompt: string;
  audioCue: string;
  hasVoice: boolean;
  hasMusic: boolean;
  hasSfx: boolean;
  recommendedEngine: 'remotion' | 'hyperframes';
  confidence?: number;
  evidence?: string;
  transitionType?: TransitionType;
  needsReview?: boolean;
}

export interface AudioStemProfile {
  bpm: number;
  musicalKey: string;
  voiceStyle: string;
  musicBed: string;
  sfxNotes: string;
}

export interface VideoBlueprint {
  id: string;
  title: string;
  sourceFile: string;
  summary: string;
  aspectRatio: string;
  sourceFps: number;
  verdict?: string;
  castAndScenes?: string;
  realAssetsNeeded?: string[];
  uncertainPoints?: string[];
  visualStyle: VisualStyleTokens;
  audio: AudioStemProfile;
  shots: ShotItem[];
}

export interface PipelineStageToggles {
  runReaVideoSplit: boolean;
  parseVideoMdSchema: boolean;
  generateEngineCode: boolean;
  verifyPreviewFrames: boolean;
  muxSeparatedAudio: boolean;
}

export interface SkillConfig {
  skillName: string;
  description: string;
  engine: VideoEngine;
  runtime: AgentRuntime;
  resolution: AspectPreset;
  fps: 24 | 30 | 60;
  brandAccent: string;
  includeSampleData: boolean;
  stages: PipelineStageToggles;
}

export interface GeneratedSkillFile {
  path: string;
  language: 'markdown' | 'bash' | 'tsx' | 'html' | 'json';
  content: string;
  description: string;
}

export interface SavedSkillRecord {
  id: string;
  savedAt: string;
  blueprintId: string;
  blueprintTitle: string;
  shotCount: number;
  durationSec: number;
  config: SkillConfig;
}

export interface WorkflowStep {
  id: string;
  order: number;
  title: string;
  actor: 'rea-video' | 'AI Agent' | 'Renderer' | 'FFmpeg';
  command: string;
  artifact: string;
  summary: string;
}

export interface WorkflowBlueprint {
  id: string;
  title: string;
  engine: VideoEngine;
  runtime: AgentRuntime;
  audience: string;
  turnaround: string;
  summary: string;
  agentPrompt: string;
  installCmd: string;
  steps: WorkflowStep[];
}

export interface UploadedVideoInfo {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  durationSec: number;
  width: number;
  height: number;
  objectUrl: string;
}

export interface AgentExecutionStep {
  step: number;
  tool: string;
  action: string;
  result: string;
}

export interface AgentRunResult {
  summary: string;
  fidelityNotes: string[];
  executionSteps: AgentExecutionStep[];
  codeLanguage: 'tsx' | 'html';
  generatedCode: string;
  previewHtml: string;
  modelUsed?: string;
}
