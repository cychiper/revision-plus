'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { GraduationCap, AlertTriangle, X } from 'lucide-react';
import UploadZone from '@/components/UploadZone';
import type { Subject } from '@/types';

const SUBJECTS: Subject[] = ['Mathematics', 'General Studies', 'English', 'Chinese'];

const STAGED_TEXT = [
  'Reading your worksheet…',
  'Finding key ideas…',
  'Building your quiz…',
];

export default function HomePage() {
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const [subject, setSubject] = useState<Subject>('Mathematics');
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stage, setStage] = useState(0);
  const [prevGenerating, setPrevGenerating] = useState(false);

  // Reset staged text when generating flips on (render-time adjustment)
  if (generating !== prevGenerating) {
    setPrevGenerating(generating);
    if (generating) setStage(0);
  }

  // Cycle staged status text while generating
  useEffect(() => {
    if (!generating) return;
    const t = setInterval(() => {
      setStage((s) => (s + 1) % STAGED_TEXT.length);
    }, 2500);
    return () => clearInterval(t);
  }, [generating]);

  const handleGenerated = useCallback(
    (id: string) => {
      setGenerating(false);
      router.push(`/review?id=${encodeURIComponent(id)}`);
    },
    [router],
  );

  const handleError = useCallback((msg: string) => {
    setGenerating(false);
    setError(msg);
  }, []);

  return (
    <main className="container-app flex min-h-dvh flex-col gap-6 py-6 sm:py-10">
      {/* Header */}
      <header className="flex items-center gap-3">
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <GraduationCap className="h-7 w-7" aria-hidden />
        </span>
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">
            Revision+
          </h1>
          <p className="text-sm text-muted-foreground">
            HK primary exam revision from your worksheets
          </p>
        </div>
      </header>

      {/* Subject selector */}
      <section aria-label="Choose a subject">
        <p className="mb-2 text-sm font-semibold text-muted-foreground">Subject</p>
        <div role="radiogroup" aria-label="Subject" className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {SUBJECTS.map((s) => {
            const active = subject === s;
            return (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setSubject(s)}
                className={[
                  'min-h-12 rounded-2xl text-base font-semibold transition-colors md:text-lg',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2',
                  active
                    ? 'bg-primary text-primary-foreground ring-2 ring-primary'
                    : 'bg-muted text-foreground ring-1 ring-border hover:bg-muted/70',
                ].join(' ')}
              >
                {s}
              </button>
            );
          })}
        </div>
      </section>

      {/* Hero (empty state) */}
      <section className="mb-1">
        <h2 className="text-xl font-bold text-foreground sm:text-2xl">
          Turn a worksheet into a quiz in 2 minutes
        </h2>
        <p className="mt-1 text-base text-muted-foreground">
          Snap a photo of a worksheet or textbook page. We&apos;ll read it and
          build a 3-tier practice session.
        </p>
      </section>

      {/* Upload zone */}
      <section aria-label="Upload worksheets">
        <UploadZone
          subject={subject}
          onGenerated={handleGenerated}
          onError={handleError}
        />
      </section>

      {/* Error card */}
      <AnimatePresence>
        {error && (
          <motion.div
            initial={reduceMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            role="alert"
            className="flex flex-col gap-3 rounded-3xl bg-danger/10 p-5 ring-1 ring-danger/30"
          >
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-danger" aria-hidden />
              <div>
                <p className="font-semibold text-danger">Couldn&apos;t build the quiz</p>
                <p className="text-sm text-danger">Try again — or use a clearer photo.</p>
              </div>
            </div>
            <details className="text-sm text-danger">
              <summary className="cursor-pointer font-medium">Technical details</summary>
              <p className="mt-2 rounded-lg bg-danger/20 p-2">{error}</p>
            </details>
            <button
              type="button"
              onClick={() => setError(null)}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-background text-base font-semibold text-danger ring-1 ring-danger/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
            >
              <X className="h-5 w-5" aria-hidden />
              Dismiss
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Loading overlay with staged text */}
      <AnimatePresence>
        {generating && (
          <motion.div
            className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-background/90 backdrop-blur"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            role="status"
            aria-live="polite"
          >
            <motion.div
              className="h-12 w-12 rounded-full border-4 border-muted border-t-primary"
              animate={reduceMotion ? {} : { rotate: 360 }}
              transition={reduceMotion ? { duration: 0 } : { repeat: Infinity, duration: 1, ease: 'linear' }}
            />
            <p className="text-lg font-semibold text-foreground">{STAGED_TEXT[stage]}</p>
            <p className="text-sm text-muted-foreground">This can take up to a minute.</p>
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  );
}