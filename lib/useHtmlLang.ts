'use client';

// browser-only hook — call from client components

import { useEffect } from 'react';
import type { ExerciseSession } from '@/types';

/** True if the string contains any CJK Unified Ideographs. */
function containsCJK(text: string): boolean {
  return /[\u4e00-\u9fff]/.test(text);
}

/** Set <html lang> based on the session's subject/content, and restore to
 *  'en' on unmount. Used by both QuizPlayer and SessionReview so a Chinese
 *  session is announced with the correct pronunciation by screen readers. */
export function useHtmlLang(session: ExerciseSession | null): void {
  useEffect(() => {
    if (!session) return;
    const firstQ = session.tier1_fundamentals[0];
    const isChinese =
      session.subject === 'Chinese' ||
      (firstQ ? containsCJK(firstQ.prompt) : false);
    document.documentElement.lang = isChinese ? 'zh-Hant' : 'en';
    return () => {
      document.documentElement.lang = 'en';
    };
  }, [session]);
}