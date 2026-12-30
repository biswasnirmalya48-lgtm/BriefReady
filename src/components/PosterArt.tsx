import { motion } from 'framer-motion';

/**
 * Crisp 4K vector logo mark inspired by the playful circular icon badge in the poster header.
 */
export function BriefReadyMark({ className = 'h-9 w-9' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <circle cx="32" cy="32" r="30" fill="#1C1612" />
      <rect x="19" y="16" width="26" height="32" rx="4" fill="#F9EFC8" />
      <rect x="25" y="12" width="14" height="8" rx="3" fill="#D82B1E" />
      <line x1="25" y1="27" x2="39" y2="27" stroke="#173EA5" strokeWidth="3" strokeLinecap="round" />
      <line x1="25" y1="34" x2="35" y2="34" stroke="#173EA5" strokeWidth="3" strokeLinecap="round" />
      <path d="M25 41L29 45L39 36" stroke="#D82B1E" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * High-resolution layered poster emblem positioned over the giant red BRIEFREADY wordmark.
 * Mirrors the porcelain cup & saucer depth composition from the user's attached poster reference.
 */
export function BriefPosterFolio({ onClick }: { onClick?: () => void }) {
  return (
    <motion.button
      type="button"
      onClick={onClick}
      aria-label="Jump to project request input"
      whileHover={{ scale: 1.04, rotate: -1.5, y: -6 }}
      whileTap={{ scale: 0.96, rotate: 0 }}
      transition={{ type: 'spring', stiffness: 320, damping: 20 }}
      className="group relative mx-auto block cursor-pointer focus-visible:outline-2 focus-visible:outline-cobalt focus-visible:outline-offset-4"
    >
      <svg
        viewBox="0 0 420 280"
        className="w-full max-w-[360px] sm:max-w-[420px] drop-shadow-[0_22px_20px_rgba(28,22,18,0.28)]"
        fill="none"
        aria-hidden="true"
      >
        {/* Tilted ceramic plate / blueprint tray shadow */}
        <ellipse cx="212" cy="218" rx="158" ry="44" fill="#1C1612" fillOpacity="0.16" />

        {/* Outer scalloped/ringed cobalt-bordered tray (echoes saucer silhouette) */}
        <ellipse cx="210" cy="206" rx="156" ry="46" fill="#FFF9E6" stroke="#173EA5" strokeWidth="7" />
        <ellipse cx="210" cy="204" rx="134" ry="34" fill="none" stroke="#173EA5" strokeWidth="2.5" strokeDasharray="8 6" />
        <ellipse cx="210" cy="202" rx="108" ry="23" fill="#F1E3AE" stroke="#D82B1E" strokeWidth="2.5" />

        {/* Stacked structured brief folio (center focal sculpture) */}
        <g transform="translate(105, 42) rotate(-4 105 90)">
          {/* Back folio sheet */}
          <rect x="18" y="14" width="178" height="148" rx="10" fill="#173EA5" stroke="#1C1612" strokeWidth="4" />
          {/* Middle red sheet */}
          <rect x="8" y="6" width="178" height="148" rx="10" fill="#D82B1E" stroke="#1C1612" strokeWidth="4" />
          {/* Top crisp cream brief sheet */}
          <rect x="0" y="0" width="178" height="148" rx="10" fill="#FFF9E6" stroke="#1C1612" strokeWidth="4" />

          {/* Top cobalt header bar inside sheet */}
          <rect x="0" y="0" width="178" height="34" rx="6" fill="#173EA5" />
          <rect x="0" y="22" width="178" height="12" fill="#173EA5" />
          <text
            x="16"
            y="22"
            fill="#F9EFC8"
            fontFamily="'DM Sans', sans-serif"
            fontWeight="700"
            fontSize="12"
            letterSpacing="1.8"
          >
            BRIEFREADY
          </text>
          <circle cx="154" cy="17" r="5" fill="#D82B1E" />

          {/* Three visual classification rows */}
          <rect x="18" y="52" width="16" height="16" rx="3" fill="#D82B1E" />
          <path d="M22 60L25.5 63.5L30.5 57" stroke="#FFF9E6" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          <line x1="44" y1="57" x2="152" y2="57" stroke="#1C1612" strokeWidth="4" strokeLinecap="round" />
          <line x1="44" y1="65" x2="122" y2="65" stroke="#1C1612" strokeOpacity="0.3" strokeWidth="3" strokeLinecap="round" />

          <rect x="18" y="82" width="16" height="16" rx="3" fill="#173EA5" />
          <text x="26" y="94.5" textAnchor="middle" fill="#FFF9E6" fontFamily="'Fraunces', serif" fontWeight="800" fontSize="13">?</text>
          <line x1="44" y1="87" x2="146" y2="87" stroke="#173EA5" strokeWidth="4" strokeLinecap="round" />
          <line x1="44" y1="95" x2="112" y2="95" stroke="#173EA5" strokeOpacity="0.35" strokeWidth="3" strokeLinecap="round" />

          <rect x="18" y="112" width="16" height="16" rx="3" fill="#F1E3AE" stroke="#1C1612" strokeWidth="2.5" strokeDasharray="3 2" />
          <line x1="44" y1="117" x2="132" y2="117" stroke="#786A5D" strokeWidth="4" strokeLinecap="round" strokeDasharray="7 5" />
          <line x1="44" y1="125" x2="96" y2="125" stroke="#786A5D" strokeOpacity="0.4" strokeWidth="3" strokeLinecap="round" />
        </g>

        {/* Bold cobalt diagonal drafting pen */}
        <g transform="translate(274, 62) rotate(32)">
          <rect x="0" y="0" width="22" height="126" rx="6" fill="#173EA5" stroke="#1C1612" strokeWidth="4" />
          <rect x="0" y="14" width="22" height="14" fill="#F9EFC8" stroke="#1C1612" strokeWidth="3" />
          <path d="M2 124L11 148L20 124Z" fill="#FFF9E6" stroke="#1C1612" strokeWidth="3.5" strokeLinejoin="round" />
          <path d="M8.5 141L11 148L13.5 141Z" fill="#D82B1E" />
          <rect x="19" y="20" width="8" height="36" rx="3" fill="#D82B1E" stroke="#1C1612" strokeWidth="2.5" />
        </g>

        {/* Animated sparkle stars around the poster emblem */}
        <motion.path
          d="M66 96L71 109L84 114L71 119L66 132L61 119L48 114L61 109Z"
          fill="#173EA5"
          animate={{ scale: [1, 1.25, 1], rotate: [0, 15, 0] }}
          transition={{ duration: 3.4, repeat: Infinity, ease: 'easeInOut' }}
          style={{ transformOrigin: '66px 114px' }}
        />
        <motion.path
          d="M358 122L361.5 131L370.5 134.5L361.5 138L358 147L354.5 138L345.5 134.5L354.5 131Z"
          fill="#D82B1E"
          animate={{ scale: [1, 1.3, 1], rotate: [0, -18, 0] }}
          transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut', delay: 0.6 }}
          style={{ transformOrigin: '358px 134.5px' }}
        />
        <motion.circle
          cx="342"
          cy="68"
          r="5"
          fill="#173EA5"
          animate={{ y: [0, -6, 0] }}
          transition={{ duration: 2.5, repeat: Infinity, ease: 'easeInOut' }}
        />
      </svg>
    </motion.button>
  );
}

/**
 * Spinning circular cobalt club stamp echoing the "MORI COFFEE CLUB" badge on the reference poster.
 * Clicking it scrolls straight into the request input or creates a new brief.
 */
export function RotatingBriefSeal({ onClick }: { onClick: () => void }) {
  return (
    <motion.button
      type="button"
      onClick={onClick}
      whileHover={{ scale: 1.12 }}
      whileTap={{ scale: 0.92 }}
      transition={{ type: 'spring', stiffness: 400, damping: 18 }}
      aria-label="Start analyzing a project request"
      className="relative h-28 w-28 sm:h-32 sm:w-32 shrink-0 cursor-pointer rounded-full focus-visible:outline-2 focus-visible:outline-poster-red focus-visible:outline-offset-4"
    >
      <svg viewBox="0 0 140 140" className="h-full w-full" aria-hidden="true">
        <defs>
          <path
            id="briefready-seal-circle"
            d="M 70, 70 m -48, 0 a 48,48 0 1,1 96,0 a 48,48 0 1,1 -96,0"
          />
        </defs>
        <g className="animate-seal-spin" style={{ transformOrigin: '70px 70px' }}>
          <text
            fill="#173EA5"
            fontFamily="'DM Sans', sans-serif"
            fontWeight="800"
            fontSize="12.5"
            letterSpacing="2.4"
          >
            <textPath href="#briefready-seal-circle" startOffset="0%">
              BRIEFREADY · ASSUME NOTHING ·
            </textPath>
          </text>
        </g>
        <circle cx="70" cy="70" r="32" fill="#173EA5" />
        <path
          d="M56 71L65 80L85 60"
          stroke="#F9EFC8"
          strokeWidth="6"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
        <circle cx="92" cy="52" r="4" fill="#D82B1E" />
      </svg>
    </motion.button>
  );
}

/**
 * Infinite animated ticker band separating poster sections with real BriefReady rules.
 */
export function PosterTicker() {
  const items = [
    'CONFIRMED FACTS ONLY',
    'FLAG UNCLEAR WORDING',
    'SURFACE MISSING GAPS',
    'EVIDENCE VERIFIED IN SOURCE',
    'PRIORITISED CLIENT QUESTIONS',
    'EXPORTABLE PDF BRIEF',
  ];
  const repeated = [...items, ...items];

  return (
    <div
      aria-hidden="true"
      className="overflow-hidden border-y-2 border-espresso bg-cobalt py-3 text-cream select-none"
    >
      <div className="animate-poster-marquee flex items-center gap-8">
        {repeated.map((label, idx) => (
          <span
            key={`${label}-${idx}`}
            className="flex items-center gap-8 font-mono text-xs font-semibold tracking-[0.18em] whitespace-nowrap"
          >
            <span>{label}</span>
            <span className="text-poster-red text-sm">✦</span>
          </span>
        ))}
      </div>
    </div>
  );
}
