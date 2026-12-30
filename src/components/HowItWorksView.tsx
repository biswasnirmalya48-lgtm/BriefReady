import { motion } from 'framer-motion';
import { ArrowRight } from 'lucide-react';
import { PosterEdgeMotion } from './PosterEdgeMotion';

const WORKFLOW_STEPS = [
  { num: '01', title: 'Input', desc: 'Paste any chat, email, or rough project note.' },
  { num: '02', title: 'Analyze', desc: 'Read the full request as a single document.' },
  { num: '03', title: 'Classify', desc: 'Sort each detail into Confirmed, Unclear, or Missing.' },
  { num: '04', title: 'Verify', desc: 'Check every quote verbatim against the source text.' },
  { num: '05', title: 'Generate', desc: 'Draft the summary, scope items, and deliverables.' },
  { num: '06', title: 'Organize', desc: 'Arrange every item into clear ticket sections.' },
  { num: '07', title: 'Clarify', desc: 'Write prioritised questions ready for the client.' },
  { num: '08', title: 'Export', desc: 'Copy plain text or download a formatted PDF.' },
];

const PRINCIPLES = [
  {
    num: '01',
    title: 'Evidence-first analysis',
    desc: 'Every Confirmed and Unclear line links directly back to the exact words inside your pasted message.',
  },
  {
    num: '02',
    title: 'No invented requirements',
    desc: 'If the request does not say it, BriefReady marks it Missing and asks instead of guessing.',
  },
  {
    num: '03',
    title: 'Human-controlled editing',
    desc: 'Edit wording, reclassify status, approve items, or delete anything before sending.',
  },
  {
    num: '04',
    title: 'Actionable deliverables',
    desc: 'Pages, features, and outputs organized as a checklist you can confirm and tick off.',
  },
  {
    num: '05',
    title: 'Prioritised clarification questions',
    desc: 'Scope, deadline, and budget blockers come first — ready to copy and send.',
  },
];

interface HowItWorksViewProps {
  onStartBrief: () => void;
}

export function HowItWorksView({ onStartBrief }: HowItWorksViewProps) {
  return (
    <main className="overflow-x-clip">
      {/* Cream Poster Header */}
      <section className="relative overflow-hidden">
        <PosterEdgeMotion tone="cream" />
        <div className="relative z-10 mx-auto max-w-[1120px] px-4 pt-12 pb-14 sm:px-10 sm:pt-16">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ type: 'spring', stiffness: 220, damping: 22 }}
          className="max-w-[760px]"
        >
          <span className="font-mono text-xs font-bold tracking-[0.18em] text-poster-red">
            HOW BRIEFREADY WORKS
          </span>
          <h1 className="mt-2 font-serif italic text-[clamp(2.4rem,5vw,4rem)] font-bold leading-[1.03] text-cobalt">
            From a vague message to a clear plan.
          </h1>
          <p className="mt-4 max-w-[60ch] text-base leading-relaxed text-espresso-muted">
            Most project misunderstandings happen when chats and emails leave out pages, deadlines,
            responsibilities, or what counts as done. BriefReady keeps what the client actually said
            separate from what still needs an answer.
          </p>
        </motion.div>

        {/* 8-stage animated grid */}
        <div className="mt-12 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {WORKFLOW_STEPS.map((step, i) => (
            <motion.div
              key={step.num}
              initial={{ opacity: 0, y: 26 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ type: 'spring', stiffness: 230, damping: 22, delay: i * 0.05 }}
              whileHover={{ y: -6, rotate: i % 2 === 0 ? -1 : 1 }}
              className="rounded-xl border-2 border-espresso bg-cream-card p-5 poster-card-shadow"
            >
              <span className="font-poster text-3xl text-poster-red">{step.num}</span>
              <h2 className="mt-1 font-serif text-lg font-bold text-cobalt">{step.title}</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-espresso-muted">{step.desc}</p>
            </motion.div>
          ))}
        </div>
        </div>
      </section>

      {/* Bold Vermilion Red Ticket Section */}
      <section className="relative overflow-hidden bg-poster-red px-4 py-14 sm:px-10 sm:py-16">
        <PosterEdgeMotion tone="red" />
        <div className="relative z-10 mx-auto max-w-[1120px]">
          <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:items-start">
            <div className="lg:col-span-5">
              <h2 className="font-poster text-[clamp(2.4rem,4.5vw,3.6rem)] leading-[0.94] uppercase text-cream">
                Not another writing tool.
              </h2>
              <p className="mt-4 text-sm leading-relaxed text-cream/90 sm:text-base">
                BriefReady is built around structured analysis rather than long generated prose. The
                output stays tied to the request, and you stay in charge of every line.
              </p>
              <motion.button
                type="button"
                onClick={onStartBrief}
                whileHover={{ y: -3, scale: 1.04 }}
                whileTap={{ scale: 0.96 }}
                className="mt-7 inline-flex items-center gap-2 rounded-full border-2 border-espresso bg-cobalt px-6 py-3 text-sm font-bold text-cream poster-shadow-cobalt cursor-pointer hover:bg-cobalt-dark"
              >
                <span>Open Workspace</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </motion.button>
            </div>

            <ol
              className="overflow-hidden rounded-xl border-2 border-espresso bg-cream-card poster-shadow lg:col-span-7"
              style={{ '--notch-bg': '#D82B1E' } as React.CSSProperties}
            >
              {PRINCIPLES.map((item, idx) => (
                <li
                  key={item.num}
                  className={`flex gap-4 px-5 py-4 sm:px-6 ${
                    idx < PRINCIPLES.length - 1
                      ? 'ticket-notch-left ticket-notch-right border-b-2 border-dashed border-poster-red/45'
                      : ''
                  }`}
                >
                  <span className="font-poster text-xl text-poster-red pt-0.5 shrink-0">
                    {item.num}
                  </span>
                  <div>
                    <h3 className="font-serif text-lg font-bold text-cobalt">{item.title}</h3>
                    <p className="mt-1 text-sm text-espresso-muted">{item.desc}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      {/* Cobalt Team Credit Strip */}
      <div className="border-t-2 border-espresso bg-cobalt px-4 py-5 text-cream sm:px-8">
        <div className="mx-auto flex max-w-[1120px] flex-col gap-1.5 font-mono text-xs font-semibold sm:flex-row sm:items-center sm:justify-between">
          <span>BRIEFREADY · NISHACHOR.SH</span>
          <span>SUVADIP MONDAL (TEAM LEADER) · NIRMALYA BISWAS (TEAM MEMBER)</span>
        </div>
      </div>
    </main>
  );
}
