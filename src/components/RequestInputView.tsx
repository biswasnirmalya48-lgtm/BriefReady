import { useRef } from 'react';
import { motion, useScroll, useTransform } from 'framer-motion';
import { ArrowDown, ArrowRight, FilePlus2 } from 'lucide-react';
import { BriefPosterFolio, PosterTicker, RotatingBriefSeal } from './PosterArt';
import { PosterEdgeMotion } from './PosterEdgeMotion';

interface RequestInputViewProps {
  value: string;
  error: string | null;
  onChange: (next: string) => void;
  onAnalyze: () => void;
  onCreateBlank: () => void;
}

const RULE_CARDS = [
  {
    num: '01',
    title: 'Confirmed',
    summary: 'Explicitly stated inside the client message, linked back to the exact words.',
    accent: 'text-poster-red',
    badgeBg: 'bg-poster-red text-cream',
  },
  {
    num: '02',
    title: 'Unclear',
    summary: 'Present in the request, yet vague or subjective — flagged instead of guessed.',
    accent: 'text-cobalt',
    badgeBg: 'bg-cobalt text-cream',
  },
  {
    num: '03',
    title: 'Missing',
    summary: 'Absent from the message altogether — turned into prioritised questions to send.',
    accent: 'text-espresso',
    badgeBg: 'bg-espresso text-cream',
  },
];

export function RequestInputView({
  value,
  error,
  onChange,
  onAnalyze,
  onCreateBlank,
}: RequestInputViewProps) {
  const inputSectionRef = useRef<HTMLElement>(null);
  const heroRef = useRef<HTMLElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const { scrollYProgress } = useScroll({
    target: heroRef,
    offset: ['start start', 'end start'],
  });
  const wordmarkY = useTransform(scrollYProgress, [0, 1], [0, 68]);
  const folioY = useTransform(scrollYProgress, [0, 1], [0, -34]);
  const folioRotate = useTransform(scrollYProgress, [0, 1], [0, 4]);

  const scrollToInput = () => {
    inputSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    window.setTimeout(() => {
      textareaRef.current?.focus();
    }, 450);
  };

  return (
    <main className="overflow-x-clip">
      {/* POSTER 01 — Monumental Warm Cream Hero */}
      <section
        ref={heroRef}
        className="relative overflow-hidden"
      >
        <PosterEdgeMotion tone="cream" />
        <div className="relative z-10 mx-auto max-w-[1280px] px-4 pt-6 pb-10 sm:px-10 sm:pt-8 sm:pb-14">
        {/* Monumental stacked poster headline + floating 4K emblem */}
        <div className="relative flex flex-col items-center justify-center py-2 sm:py-4">
          <motion.div
            style={{ y: wordmarkY }}
            initial={{ opacity: 0, scale: 0.9, y: 24 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ type: 'spring', stiffness: 180, damping: 20 }}
            className="w-full text-center select-none pointer-events-none"
          >
            <h1
              className="font-poster uppercase leading-[0.86] tracking-[-0.015em] text-poster-red"
              style={{ fontSize: 'clamp(4.4rem, 16vw, 13.5rem)' }}
            >
              BRIEFREADY
            </h1>
          </motion.div>

          {/* Focal 4K SVG folio overlapping the monumental red typography */}
          <motion.div
            style={{ y: folioY, rotate: folioRotate }}
            initial={{ opacity: 0, y: 48, scale: 0.85, rotate: -6 }}
            animate={{ opacity: 1, y: 0, scale: 1, rotate: 0 }}
            transition={{ type: 'spring', stiffness: 200, damping: 18, delay: 0.12 }}
            className="relative z-10 -mt-10 sm:-mt-20 md:-mt-28 w-full max-w-[420px]"
          >
            <BriefPosterFolio onClick={scrollToInput} />
          </motion.div>
        </div>

        {/* Editorial Cobalt Italic Tagline + Actions + Rotating Stamp */}
        <div className="mt-4 grid grid-cols-1 items-end gap-8 md:mt-2 md:grid-cols-12">
          <motion.div
            initial={{ opacity: 0, x: -24 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ type: 'spring', stiffness: 220, damping: 22, delay: 0.22 }}
            className="md:col-span-8"
          >
            <p className="font-serif italic text-[clamp(1.9rem,3.6vw,3rem)] font-bold leading-[1.08] tracking-[-0.02em] text-cobalt text-balance">
              Clarity before the first line of code.
            </p>
            <p className="mt-3 max-w-[56ch] text-base leading-relaxed text-espresso-muted sm:text-[17px]">
              Paste a raw client chat, email, or note. Separate explicitly stated facts from vague
              wording and missing details — then export an editable brief and client questions.
            </p>

            <div className="mt-6 flex flex-wrap items-center gap-3.5">
              <motion.button
                type="button"
                onClick={scrollToInput}
                whileHover={{ y: -3, scale: 1.03 }}
                whileTap={{ y: 2, scale: 0.96 }}
                className="inline-flex items-center gap-2.5 rounded-full border-2 border-espresso bg-cobalt px-6 py-3 text-sm font-bold tracking-wide text-cream poster-shadow-cobalt cursor-pointer transition-colors hover:bg-cobalt-dark whitespace-nowrap shrink-0"
              >
                <span>Open Analyzer</span>
                <ArrowDown className="h-4 w-4" aria-hidden="true" />
              </motion.button>

              <motion.button
                type="button"
                onClick={onCreateBlank}
                whileHover={{ y: -3, scale: 1.03 }}
                whileTap={{ y: 2, scale: 0.96 }}
                className="inline-flex items-center gap-2 rounded-full border-2 border-espresso bg-cream-card px-5 py-3 text-sm font-bold text-espresso poster-card-shadow cursor-pointer transition-colors hover:bg-cream-deep whitespace-nowrap shrink-0"
              >
                <FilePlus2 className="h-4 w-4 text-poster-red" aria-hidden="true" />
                <span>Blank Brief</span>
              </motion.button>
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, scale: 0.7, rotate: -20 }}
            animate={{ opacity: 1, scale: 1, rotate: 0 }}
            transition={{ type: 'spring', stiffness: 200, damping: 16, delay: 0.3 }}
            className="flex md:col-span-4 md:justify-end"
          >
            <RotatingBriefSeal onClick={scrollToInput} />
          </motion.div>
        </div>
        </div>
      </section>

      {/* Infinite Animated Marquee Strip */}
      <PosterTicker />

      {/* POSTER 02 — Bold Vermilion Red Request Studio (zero sample/testing data) */}
      <section
        ref={inputSectionRef}
        id="request-studio"
        aria-label="Project request analyzer"
        className="relative overflow-hidden bg-poster-red px-4 py-14 sm:px-10 sm:py-20"
      >
        <PosterEdgeMotion tone="red" />
        <div className="relative z-10 mx-auto max-w-[1040px]">
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.25 }}
            transition={{ type: 'spring', stiffness: 220, damping: 24 }}
            className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between"
          >
            <div>
              <span className="font-mono text-xs font-semibold tracking-[0.18em] text-cream/85">
                01 · START HERE
              </span>
              <h2 className="mt-1 font-serif italic text-[clamp(2rem,4vw,3.1rem)] font-bold leading-none text-cream">
                Paste your project request
              </h2>
            </div>
            <span className="font-mono text-xs font-semibold tabular-nums text-cream/90">
              {value.length.toLocaleString()} / 20,000 chars
            </span>
          </motion.div>

          {/* Perforated Cream Ticket Input Card */}
          <motion.div
            initial={{ opacity: 0, y: 36, scale: 0.97 }}
            whileInView={{ opacity: 1, y: 0, scale: 1 }}
            viewport={{ once: true, amount: 0.2 }}
            transition={{ type: 'spring', stiffness: 200, damping: 22, delay: 0.08 }}
            className="mt-7 overflow-hidden rounded-xl border-2 border-espresso bg-cream-card poster-shadow"
            style={{ '--notch-bg': '#D82B1E' } as React.CSSProperties}
          >
            <div className="ticket-notch-left ticket-notch-right border-b-2 border-dashed border-poster-red/45 px-5 py-4 sm:px-7">
              <div className="flex items-center justify-between gap-4">
                <label
                  htmlFor="project-request-input"
                  className="font-display text-sm font-bold tracking-wide text-cobalt uppercase"
                >
                  Client message, email, or note
                </label>
                {value.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onChange('')}
                    className="text-xs font-bold text-poster-red underline underline-offset-4 hover:text-espresso transition-colors cursor-pointer"
                  >
                    Clear text
                  </button>
                )}
              </div>
              <textarea
                ref={textareaRef}
                id="project-request-input"
                rows={7}
                maxLength={20000}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                placeholder="Paste the exact client chat, email, or project note here..."
                className="mt-3 w-full resize-y bg-transparent text-[15px] leading-relaxed text-espresso placeholder:text-espresso-faint/80 focus:outline-none sm:text-base"
              />
            </div>

            <div className="flex flex-col gap-4 bg-cream-card px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-7">
              <p className="text-xs leading-relaxed text-espresso-muted sm:max-w-[46ch]">
                Every quote extracted by the analyzer is checked verbatim against your pasted text.
                Nothing is invented or pre-filled.
              </p>

              <motion.button
                type="button"
                onClick={onAnalyze}
                whileHover={{ y: -3, scale: 1.04 }}
                whileTap={{ y: 2, scale: 0.96 }}
                className="inline-flex items-center justify-center gap-2.5 rounded-full border-2 border-espresso bg-cobalt px-7 py-3.5 text-sm font-bold tracking-wide text-cream poster-shadow-cobalt cursor-pointer transition-colors hover:bg-cobalt-dark whitespace-nowrap shrink-0"
              >
                <span>Analyze Request</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </motion.button>
            </div>
          </motion.div>

          {error && (
            <motion.div
              role="alert"
              initial={{ opacity: 0, y: 10, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ type: 'spring', stiffness: 320, damping: 24 }}
              className="mt-5 flex flex-col gap-3 rounded-xl border-2 border-espresso bg-cream-card px-5 py-4 text-sm font-medium text-espresso poster-card-shadow sm:flex-row sm:items-center sm:justify-between"
            >
              <span className="text-poster-red-dark font-semibold">{error}</span>
              <button
                type="button"
                onClick={onCreateBlank}
                className="self-start rounded-full border-2 border-espresso bg-cream px-4 py-1.5 text-xs font-bold text-espresso hover:bg-cobalt hover:text-cream transition-colors whitespace-nowrap shrink-0 cursor-pointer sm:self-auto"
              >
                Create blank brief
              </button>
            </motion.div>
          )}

          {/* Perforated 3-Bucket Rules Card */}
          <motion.div
            initial={{ opacity: 0, y: 30 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.2 }}
            transition={{ type: 'spring', stiffness: 200, damping: 22, delay: 0.14 }}
            className="mt-12 grid grid-cols-1 gap-4 md:grid-cols-3"
          >
            {RULE_CARDS.map((card, i) => (
              <motion.div
                key={card.num}
                initial={{ opacity: 0, y: 24 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{
                  type: 'spring',
                  stiffness: 240,
                  damping: 20,
                  delay: 0.08 * i,
                }}
                whileHover={{ y: -6, rotate: i === 1 ? 0 : i === 0 ? -1 : 1 }}
                className="rounded-xl border-2 border-espresso bg-cream-card p-6 poster-card-shadow"
              >
                <div className="flex items-center justify-between">
                  <span className={`font-mono text-xs font-bold ${card.accent}`}>
                    {card.num}
                  </span>
                  <span
                    className={`rounded-full px-3 py-0.5 font-mono text-[11px] font-bold uppercase tracking-wider ${card.badgeBg}`}
                  >
                    {card.title}
                  </span>
                </div>
                <p className="mt-4 text-sm leading-relaxed text-espresso-muted">
                  {card.summary}
                </p>
              </motion.div>
            ))}
          </motion.div>
        </div>
      </section>

      {/* Deep Cobalt Bottom Poster Strip */}
      <div className="border-t-2 border-espresso bg-cobalt px-4 py-4 text-cream sm:px-8">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-3 font-mono text-xs font-semibold tracking-[0.12em]">
          <span>UNDERSTAND FIRST · ASSUME NOTHING</span>
          <span>✦</span>
          <span>BRIEFREADY · NISHACHOR.SH</span>
        </div>
      </div>
    </main>
  );
}
