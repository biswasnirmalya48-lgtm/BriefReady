import { motion } from 'framer-motion';

interface PosterEdgeMotionProps {
  tone: 'red' | 'cream';
}

/**
 * Minimal, razor-sharp 4K vector ambient motion framing all 4 edges of poster sections.
 * Pure compositor transforms & opacity — zero clutter over main content, pointer-events-none.
 */
export function PosterEdgeMotion({ tone }: PosterEdgeMotionProps) {
  const isRed = tone === 'red';
  const lineColor = isRed ? 'rgba(249, 239, 200, 0.28)' : 'rgba(23, 62, 165, 0.22)';
  const accentFill = isRed ? '#F9EFC8' : '#173EA5';
  const secondaryFill = isRed ? '#173EA5' : '#D82B1E';
  const textClass = isRed ? 'text-cream/25' : 'text-cobalt/20';

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden select-none"
    >
      {/* Subtle drifting architectural grid lines */}
      <motion.div
        animate={{ backgroundPosition: ['0px 0px', '48px 48px'] }}
        transition={{ duration: 22, repeat: Infinity, ease: 'linear' }}
        className="absolute inset-0 opacity-60"
        style={{
          backgroundImage: `linear-gradient(to right, ${lineColor} 1px, transparent 1px), linear-gradient(to bottom, ${lineColor} 1px, transparent 1px)`,
          backgroundSize: '48px 48px',
        }}
      />

      {/* Left vertical slow-scrolling editorial rail */}
      <div className="hidden lg:flex absolute inset-y-0 left-3 w-7 items-center justify-center overflow-hidden">
        <motion.div
          animate={{ y: ['0%', '-50%'] }}
          transition={{ duration: 28, repeat: Infinity, ease: 'linear' }}
          className={`flex flex-col items-center gap-12 whitespace-nowrap font-mono text-[10px] font-bold tracking-[0.28em] ${textClass}`}
          style={{ writingMode: 'vertical-rl' }}
        >
          {Array.from({ length: 8 }).map((_, i) => (
            <span key={i} className="inline-flex items-center gap-8">
              <span>BRIEFREADY</span>
              <span>✦</span>
              <span>EVIDENCE FIRST</span>
              <span>✦</span>
            </span>
          ))}
        </motion.div>
      </div>

      {/* Right vertical counter-scrolling editorial rail */}
      <div className="hidden lg:flex absolute inset-y-0 right-3 w-7 items-center justify-center overflow-hidden">
        <motion.div
          animate={{ y: ['-50%', '0%'] }}
          transition={{ duration: 30, repeat: Infinity, ease: 'linear' }}
          className={`flex flex-col items-center gap-12 whitespace-nowrap font-mono text-[10px] font-bold tracking-[0.28em] ${textClass}`}
          style={{ writingMode: 'vertical-rl' }}
        >
          {Array.from({ length: 8 }).map((_, i) => (
            <span key={i} className="inline-flex items-center gap-8">
              <span>CONFIRMED</span>
              <span>·</span>
              <span>UNCLEAR</span>
              <span>·</span>
              <span>MISSING</span>
              <span>✦</span>
            </span>
          ))}
        </motion.div>
      </div>

      {/* Top-left spinning dashed geometric ring */}
      <motion.svg
        viewBox="0 0 120 120"
        className="absolute -top-10 -left-10 h-32 w-32 opacity-35 sm:h-40 sm:w-40"
        animate={{ rotate: 360 }}
        transition={{ duration: 28, repeat: Infinity, ease: 'linear' }}
        fill="none"
      >
        <circle cx="60" cy="60" r="46" stroke={accentFill} strokeWidth="2.5" strokeDasharray="8 8" />
        <circle cx="60" cy="60" r="30" stroke={secondaryFill} strokeWidth="2" />
      </motion.svg>

      {/* Bottom-right counter-spinning dashed ring */}
      <motion.svg
        viewBox="0 0 120 120"
        className="absolute -bottom-12 -right-12 h-36 w-36 opacity-35 sm:h-44 sm:w-44"
        animate={{ rotate: -360 }}
        transition={{ duration: 32, repeat: Infinity, ease: 'linear' }}
        fill="none"
      >
        <circle cx="60" cy="60" r="48" stroke={accentFill} strokeWidth="2.5" strokeDasharray="10 7" />
        <circle cx="60" cy="60" r="24" stroke={accentFill} strokeWidth="1.5" strokeDasharray="4 4" />
      </motion.svg>

      {/* Top-right floating registration crosshair */}
      <motion.svg
        viewBox="0 0 40 40"
        className="hidden sm:block absolute top-10 right-14 h-9 w-9 opacity-45"
        animate={{ y: [0, -10, 0], rotate: [0, 90, 180] }}
        transition={{ duration: 9, repeat: Infinity, ease: 'easeInOut' }}
        fill="none"
      >
        <line x1="20" y1="4" x2="20" y2="36" stroke={accentFill} strokeWidth="2.5" strokeLinecap="round" />
        <line x1="4" y1="20" x2="36" y2="20" stroke={accentFill} strokeWidth="2.5" strokeLinecap="round" />
        <circle cx="20" cy="20" r="6" stroke={secondaryFill} strokeWidth="2" />
      </motion.svg>

      {/* Bottom-left floating diamond sparkle */}
      <motion.svg
        viewBox="0 0 40 40"
        className="hidden sm:block absolute bottom-12 left-16 h-8 w-8 opacity-55"
        animate={{ scale: [1, 1.35, 1], rotate: [0, 45, 0], y: [0, -8, 0] }}
        transition={{ duration: 5.5, repeat: Infinity, ease: 'easeInOut' }}
        fill="none"
      >
        <path
          d="M20 2L24.5 15.5L38 20L24.5 24.5L20 38L15.5 24.5L2 20L15.5 15.5Z"
          fill={accentFill}
        />
      </motion.svg>

      {/* Mid-left drifting mini ticket outline */}
      <motion.svg
        viewBox="0 0 64 40"
        className="hidden xl:block absolute top-[44%] left-14 h-10 w-16 opacity-35"
        animate={{ y: [0, -14, 0], rotate: [-12, -4, -12] }}
        transition={{ duration: 6.8, repeat: Infinity, ease: 'easeInOut' }}
        fill="none"
      >
        <rect x="2" y="2" width="60" height="36" rx="6" stroke={accentFill} strokeWidth="2.5" />
        <line x1="12" y1="14" x2="44" y2="14" stroke={accentFill} strokeWidth="2.5" strokeLinecap="round" />
        <line x1="12" y1="24" x2="32" y2="24" stroke={accentFill} strokeWidth="2" strokeLinecap="round" strokeDasharray="5 4" />
      </motion.svg>

      {/* Mid-right drifting check stamp outline */}
      <motion.svg
        viewBox="0 0 56 56"
        className="hidden xl:block absolute top-[38%] right-14 h-14 w-14 opacity-35"
        animate={{ y: [0, 12, 0], rotate: [8, -6, 8] }}
        transition={{ duration: 7.4, repeat: Infinity, ease: 'easeInOut', delay: 0.7 }}
        fill="none"
      >
        <rect x="4" y="4" width="48" height="48" rx="12" stroke={accentFill} strokeWidth="2.5" strokeDasharray="7 5" />
        <path d="M18 28L25 35L39 20" stroke={accentFill} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      </motion.svg>

      {/* Subtle top edge floating dots */}
      <motion.span
        animate={{ x: [0, 18, 0], opacity: [0.35, 0.7, 0.35] }}
        transition={{ duration: 6, repeat: Infinity, ease: 'easeInOut' }}
        className="hidden md:block absolute top-6 left-[28%] h-2.5 w-2.5 rounded-full"
        style={{ backgroundColor: accentFill }}
      />
      <motion.span
        animate={{ x: [0, -16, 0], opacity: [0.25, 0.65, 0.25] }}
        transition={{ duration: 7, repeat: Infinity, ease: 'easeInOut', delay: 0.9 }}
        className="hidden md:block absolute bottom-8 right-[26%] h-2 w-2 rounded-full"
        style={{ backgroundColor: accentFill }}
      />
    </div>
  );
}
