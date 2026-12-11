import { Check, Copy, Download, FileCode, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import type { GeneratedSkillFile, SkillConfig } from '../types/reavideo';
import { getInstallCommand, sanitizeSkillSlug } from '../utils/skillGenerator';

interface ExportModalProps {
  open: boolean;
  config: SkillConfig;
  files: GeneratedSkillFile[];
  onClose: () => void;
  onDownloadZip: () => void;
}

export function ExportModal({
  open,
  config,
  files,
  onClose,
  onDownloadZip,
}: ExportModalProps) {
  const [copiedSkillMd, setCopiedSkillMd] = useState(false);
  const [copiedInstall, setCopiedInstall] = useState(false);
  const [downloadedZip, setDownloadedZip] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const slug = sanitizeSkillSlug(config.skillName) || 'rea-video-skill';
  const installCmd = getInstallCommand(config);
  const totalBytes = files.reduce(
    (sum, file) => sum + new TextEncoder().encode(file.content).length,
    0
  );

  const handleCopySkillMd = async () => {
    const skillMd = files.find((f) => f.path === 'SKILL.md');
    if (!skillMd) return;
    try {
      await navigator.clipboard.writeText(skillMd.content);
      setCopiedSkillMd(true);
      window.setTimeout(() => setCopiedSkillMd(false), 1800);
    } catch {
      setCopiedSkillMd(false);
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

  const handleTriggerZip = () => {
    onDownloadZip();
    setDownloadedZip(true);
    window.setTimeout(() => setDownloadedZip(false), 2400);
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="export-modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-[2px]"
          onClick={onClose}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="export-modal-title"
            initial={{ opacity: 0, y: 14, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden"
          >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 id="export-modal-title" className="text-lg font-bold text-[#0E1117]">
              Export AI Agent Skill Pack
            </h2>
            <p className="text-xs text-slate-500 font-mono mt-0.5">
              {slug}.zip · {files.length} files · {(totalBytes / 1024).toFixed(1)} KB
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export dialog"
            className="inline-flex items-center justify-center w-9 h-9 rounded-full text-slate-500 hover:text-[#0E1117] hover:bg-slate-100 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          {/* Manifest List */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-[#0E1117]">Included Bundle Files</div>
            <ul className="divide-y divide-slate-200 border border-slate-200 rounded-xl bg-[#F8FBFE]">
              {files.map((file) => {
                const byteLen = new TextEncoder().encode(file.content).length;
                return (
                  <li
                    key={file.path}
                    className="px-4 py-2.5 flex items-center justify-between gap-4 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <FileCode className="w-4 h-4 text-slate-400 shrink-0" />
                      <div className="min-w-0">
                        <div className="font-mono font-medium text-[#0E1117] truncate">
                          {file.path}
                        </div>
                        <div className="text-slate-500 truncate">{file.description}</div>
                      </div>
                    </div>
                    <span className="font-mono text-slate-500 tabular-nums shrink-0">
                      {(byteLen / 1024).toFixed(1)} KB
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Install Command */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#0E1117]">
                Unzip into {config.runtime} Skills Folder
              </span>
              <button
                type="button"
                onClick={handleCopyInstall}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#1B7B50] hover:underline"
              >
                {copiedInstall ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedInstall ? 'Copied' : 'Copy Command'}
              </button>
            </div>
            <pre className="p-3 rounded-xl bg-[#F8FBFE] border border-slate-200 text-xs font-mono text-slate-800 overflow-x-auto">
              {installCmd}
            </pre>
          </div>
        </div>

        <div className="px-6 py-4 border-t border-slate-200 bg-[#F8FBFE] flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleCopySkillMd}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:border-slate-400 rounded-full transition-colors"
          >
            {copiedSkillMd ? <Check className="w-3.5 h-3.5 text-[#1B7B50]" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedSkillMd ? 'Copied SKILL.md' : 'Copy SKILL.md'}
          </button>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-[#0E1117]"
            >
              Close
            </button>
            <button
              type="button"
              onClick={handleTriggerZip}
              className="inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold text-white bg-[#1B7B50] hover:bg-[#156541] rounded-full shadow-[0_4px_12px_rgba(27,123,80,0.28)] transition-colors"
            >
              {downloadedZip ? <Check className="w-4 h-4" /> : <Download className="w-4 h-4" />}
              {downloadedZip ? 'ZIP Downloaded' : `Download ${slug}.zip`}
            </button>
          </div>
        </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
