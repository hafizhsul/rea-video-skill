import { Download, Menu, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import type { ActiveView } from '../types/reavideo';

interface TopBarProps {
  activeView: ActiveView;
  onNavigate: (view: ActiveView) => void;
  onOpenExport: () => void;
}

const NAV_ITEMS: { id: ActiveView; label: string }[] = [
  { id: 'upload', label: 'Upload' },
  { id: 'deconstructor', label: 'Deconstructor' },
  { id: 'builder', label: 'Skill Builder' },
  { id: 'try-agent', label: 'Try Agent' },
];

function BrandEmblem({ size = 'md' }: { size?: 'sm' | 'md' }) {
  const dims = size === 'sm' ? 'w-8 h-8' : 'w-10 h-10';
  return (
    <span
      aria-hidden="true"
      className={`${dims} rounded-full bg-[#0A0D12] text-white inline-flex items-center justify-center shrink-0`}
    >
      <svg viewBox="0 0 20 20" fill="none" className="w-4 h-4">
        <path
          d="M4.2 5.2h5.3c1.9 0 3.1 1 3.1 2.7 0 1.2-.7 2.1-1.9 2.5l2.3 4.2h-2.5l-2-3.8H6.5v3.8H4.2V5.2zm2.3 1.9v2.1h2.8c.7 0 1.1-.4 1.1-1.05 0-.65-.4-1.05-1.1-1.05H6.5z"
          fill="currentColor"
        />
        <circle cx="15.3" cy="14" r="1.7" fill="#34D399" />
      </svg>
    </span>
  );
}

export function TopBar({ activeView, onNavigate, onOpenExport }: TopBarProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleNav = (view: ActiveView) => {
    onNavigate(view);
    setMobileMenuOpen(false);
  };

  return (
    <header className="sticky top-0 z-40 pt-3.5 pb-2 px-3.5 sm:px-6 lg:px-8 pointer-events-none">
      {/* Desktop 3-Capsule Reference Layout (md+) */}
      <div className="hidden md:flex max-w-7xl mx-auto items-center justify-between gap-8">
        {/* Zone 1: Left tactile white capsule */}
        <motion.button
          type="button"
          whileHover={{ y: -1 }}
          whileTap={{ scale: 0.97 }}
          transition={{ duration: 0.14 }}
          onClick={() => handleNav('upload')}
          className="pointer-events-auto tactile-pill inline-flex items-center gap-2 px-4 py-2 rounded-full text-sm font-semibold text-[#0A0D12] hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1B7D52]"
        >
          <span>ReaVideo Skills</span>
        </motion.button>

        {/* Zone 2: Centered floating white capsule with dark emblem + clean text nav links */}
        <nav
          aria-label="Primary navigation"
          className="pointer-events-auto tactile-pill inline-flex items-center gap-5 pl-2 pr-6 py-1.5 rounded-full"
        >
          <motion.button
            type="button"
            whileHover={{ rotate: -6, scale: 1.06 }}
            whileTap={{ scale: 0.95 }}
            transition={{ type: 'spring', stiffness: 420, damping: 24 }}
            onClick={() => handleNav('upload')}
            aria-label="Go to Upload home"
            className="rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1B7D52]"
          >
            <BrandEmblem size="sm" />
          </motion.button>

          <div className="flex items-center gap-6">
            {NAV_ITEMS.map((item) => {
              const isActive = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNav(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`relative py-1 text-sm font-semibold whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1B7D52] rounded-sm ${
                    isActive
                      ? 'text-[#0A0D12]'
                      : 'text-[#0A0D12]/70 hover:text-[#0A0D12]'
                  }`}
                >
                  {item.label}
                  {isActive && (
                    <motion.span
                      layoutId="topbar-active-underline"
                      transition={{ type: 'spring', stiffness: 480, damping: 34 }}
                      aria-hidden="true"
                      className="absolute inset-x-0 -bottom-0.5 h-[2px] rounded-full bg-[#1B7D52]"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </nav>

        {/* Zone 3: Right tactile white action capsule */}
        <motion.button
          type="button"
          whileHover={{ y: -1 }}
          whileTap={{ scale: 0.97 }}
          transition={{ duration: 0.14 }}
          onClick={onOpenExport}
          className="pointer-events-auto tactile-pill inline-flex items-center gap-2 px-4 py-2 rounded-full text-sm font-semibold text-[#0A0D12] hover:bg-[#1B7D52] hover:text-white hover:border-[#14603e] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1B7D52]"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Export Skill Pack</span>
        </motion.button>
      </div>

      {/* Mobile Unified Floating White Pill Bar matching mobile reference */}
      <div className="md:hidden relative max-w-md mx-auto">
        <div className="pointer-events-auto tactile-pill rounded-full pl-2 pr-2 py-1.5 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => handleNav('upload')}
            className="inline-flex items-center gap-2.5 min-w-0 focus-visible:outline-2 focus-visible:outline-[#1B7D52] rounded-full"
          >
            <BrandEmblem size="md" />
            <span className="font-display text-base font-extrabold tracking-tight text-[#0A0D12] whitespace-nowrap">
              ReaVideo
            </span>
          </button>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenExport}
              className="tactile-emerald-btn px-4 py-2 rounded-full text-xs font-bold whitespace-nowrap"
            >
              Export ZIP
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
              className="w-10 h-10 rounded-full bg-[#0A0D12] text-white inline-flex items-center justify-center hover:bg-slate-800 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1B7D52]"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Floating Right-Aligned White Rounded Popover Card matching mobile reference */}
        <AnimatePresence>
          {mobileMenuOpen && (
            <motion.nav
              aria-label="Mobile navigation"
              initial={{ opacity: 0, y: -8, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.94 }}
              transition={{ type: 'spring', stiffness: 440, damping: 30 }}
              style={{ transformOrigin: 'top right' }}
              className="pointer-events-auto absolute right-0 mt-3 w-[230px] rounded-[28px] bg-white border border-slate-200/80 shadow-[0_20px_48px_rgba(14,34,64,0.22)] py-6 px-5 flex flex-col items-center gap-4"
            >
              {NAV_ITEMS.map((item) => {
                const isActive = activeView === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNav(item.id)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`w-full text-center py-1.5 rounded-xl text-base font-bold transition-colors ${
                      isActive
                        ? 'text-[#1B7D52] underline decoration-2 underline-offset-4'
                        : 'text-[#0A0D12] hover:text-[#1B7D52]'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </motion.nav>
          )}
        </AnimatePresence>
      </div>
    </header>
  );
}
