import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Menu, X } from 'lucide-react';
import { BriefReadyMark } from './PosterArt';
import type { AppView } from '../types/brief';

interface TopBarProps {
  activeView: AppView;
  savedCount: number;
  onNavigate: (view: AppView) => void;
  onNewBrief: () => void;
}

export function TopBar({ activeView, savedCount, onNavigate, onNewBrief }: TopBarProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  const navItems: { id: AppView; label: string }[] = [
    { id: 'workspace', label: 'Workspace' },
    { id: 'email', label: 'Email' },
    { id: 'saved', label: savedCount > 0 ? `Saved (${savedCount})` : 'Saved' },
    { id: 'how-it-works', label: 'Guide' },
  ];

  const handleNav = (view: AppView) => {
    setMenuOpen(false);
    onNavigate(view);
  };

  return (
    <header className="sticky top-0 z-40 border-b-2 border-espresso bg-cream/95 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-[1280px] items-center justify-between gap-4 px-4 sm:gap-8 sm:px-8">
        {/* Zone 1: Icon mark + Wordmark */}
        <motion.button
          type="button"
          onClick={() => handleNav('workspace')}
          whileHover={{ scale: 1.03 }}
          whileTap={{ scale: 0.96 }}
          className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <BriefReadyMark className="h-8 w-8 sm:h-9 sm:w-9" />
          <span className="font-poster text-xl tracking-[0.04em] text-espresso sm:text-2xl">
            BRIEFREADY
          </span>
        </motion.button>

        {/* Zone 2: Clean single-line nav links with spring sliding indicator */}
        <nav aria-label="Main navigation" className="hidden sm:flex items-center gap-2">
          {navItems.map((item) => {
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative rounded-full px-4 py-1.5 text-sm font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  isActive ? 'text-cream' : 'text-espresso hover:text-cobalt'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="topbar-active-pill"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="absolute inset-0 rounded-full bg-cobalt"
                  />
                )}
                <span className="relative z-10">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary action (+ crisp mobile menu toggle) */}
        <div className="flex items-center gap-2 shrink-0">
          <motion.button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              onNewBrief();
            }}
            whileHover={{ y: -2, scale: 1.03 }}
            whileTap={{ y: 1, scale: 0.96 }}
            className="rounded-full border-2 border-espresso bg-poster-red px-4 py-2 text-xs font-bold tracking-wide text-cream poster-card-shadow whitespace-nowrap shrink-0 cursor-pointer transition-colors hover:bg-poster-red-dark sm:px-5 sm:text-sm"
          >
            New Brief
          </motion.button>

          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={menuOpen}
            className="inline-flex h-10 w-10 items-center justify-center rounded-full border-2 border-espresso bg-cream-card text-espresso hover:bg-cobalt hover:text-cream transition-colors cursor-pointer sm:hidden"
          >
            {menuOpen ? (
              <X className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Menu className="h-5 w-5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Animated mobile dropdown navigation */}
      <AnimatePresence>
        {menuOpen && (
          <motion.nav
            aria-label="Mobile navigation"
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className="border-t-2 border-espresso bg-cream-card px-5 py-3 sm:hidden"
          >
            <div className="flex flex-col gap-2">
              {navItems.map((item) => {
                const isActive = activeView === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNav(item.id)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`rounded-full px-4 py-2.5 text-left text-sm font-bold cursor-pointer transition-colors ${
                      isActive
                        ? 'bg-cobalt text-cream'
                        : 'text-espresso hover:bg-cream-deep'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </motion.nav>
        )}
      </AnimatePresence>
    </header>
  );
}
