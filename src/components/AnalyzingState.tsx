import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { PosterEdgeMotion } from './PosterEdgeMotion';

const STAGES = [
  'Reading your pasted request as a whole',
  'Separating Confirmed, Unclear, and Missing details',
  'Verifying every quote against the exact source text',
  'Drafting deliverables and prioritised client questions',
];

export function AnalyzingState() {
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev < STAGES.length - 1 ? prev + 1 : prev));
    }, 650);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <main className="relative min-h-[calc(100vh-4rem)] flex items-center justify-center bg-poster-red px-4 py-12 sm:px-10 sm:py-16 overflow-hidden">
      <PosterEdgeMotion tone="red" />

      <motion.div
        initial={{ opacity: 0, scale: 0.92, y: 24 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 260, damping: 22 }}
        className="relative z-10 w-full max-w-[740px] overflow-hidden rounded-xl border-2 border-espresso bg-cream-card poster-shadow"
      >
        <div className="border-b-2 border-espresso bg-cobalt px-6 py-5 text-cream sm:px-8">
          <div className="flex items-center gap-4">
            <motion.div
              animate={{ rotate: 360 }}
              transition={{ duration: 1.2, repeat: Infinity, ease: 'linear' }}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 border-cream border-t-poster-red"
              aria-hidden="true"
            />
            <div>
              <h1 className="font-serif italic text-2xl font-bold leading-tight text-cream sm:text-3xl">
                Drafting your brief...
              </h1>
              <p className="mt-0.5 text-xs font-medium text-cream/85">
                Checking every detail strictly against your pasted words.
              </p>
            </div>
          </div>
        </div>

        <ol className="divide-y-2 divide-dashed divide-poster-red/35 px-6 py-2 sm:px-8">
          {STAGES.map((stage, idx) => {
            const isCurrent = idx === activeIndex;
            const isDone = idx < activeIndex;
            return (
              <motion.li
                key={stage}
                initial={{ opacity: 0, x: -16 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: idx * 0.08, type: 'spring', stiffness: 260, damping: 24 }}
                className={`flex items-center justify-between gap-4 py-4 text-sm sm:text-[15px] ${
                  isCurrent
                    ? 'font-bold text-espresso'
                    : isDone
                      ? 'font-medium text-cobalt'
                      : 'text-espresso-faint'
                }`}
              >
                <span className="flex items-center gap-3">
                  <span className="font-mono text-xs font-bold tabular-nums">0{idx + 1}</span>
                  <span>{stage}</span>
                </span>
                <span className="font-mono text-xs font-bold uppercase tracking-wider shrink-0">
                  {isDone ? 'Done' : isCurrent ? 'Working' : 'Next'}
                </span>
              </motion.li>
            );
          })}
        </ol>

        <div className="bg-cream-deep px-6 py-3.5 sm:px-8">
          <div className="h-3 overflow-hidden rounded-full border-2 border-espresso bg-cream-card">
            <motion.div
              className="h-full bg-poster-red"
              initial={{ width: '14%' }}
              animate={{ width: `${((activeIndex + 1) / STAGES.length) * 100}%` }}
              transition={{ type: 'spring', stiffness: 120, damping: 20 }}
            />
          </div>
        </div>
      </motion.div>
    </main>
  );
}
