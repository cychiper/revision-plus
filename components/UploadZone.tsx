'use client';

import { useCallback, useState, useMemo, useEffect } from 'react';
import { useDropzone } from 'react-dropzone';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { Camera, X, UploadCloud, Sparkles } from 'lucide-react';
import type { Subject } from '@/types';
import { compressImage } from '@/lib/image';

const MAX_IMAGES = 6;

interface UploadZoneProps {
  subject: Subject;
  onGenerated: (id: string) => void;
  onError?: (msg: string) => void;
}

export default function UploadZone({ subject, onGenerated, onError }: UploadZoneProps) {
  const reduceMotion = useReducedMotion();
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  // Derive object-URL previews from files; revoke on change
  const previews = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews]);

  const addFiles = useCallback(
    (incoming: File[]) => {
      const imgs = incoming.filter((f) => f.type.startsWith('image/'));
      if (imgs.length < incoming.length) {
        setNote('Only photos, please.');
      }
      setFiles((prev) => {
        const room = MAX_IMAGES - prev.length;
        if (room <= 0) {
          setNote(`You can add up to ${MAX_IMAGES} photos.`);
          return prev;
        }
        if (imgs.length > room) setNote(`Capped at ${MAX_IMAGES} photos.`);
        return [...prev, ...imgs].slice(0, MAX_IMAGES);
      });
    },
    [],
  );

  const onDrop = useCallback(
    (accepted: File[], rejections: { errors: { message: string }[] }[]) => {
      if (rejections.length > 0) {
        setNote('Only photos, please.');
      }
      addFiles(accepted);
    },
    [addFiles],
  );

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    accept: { 'image/*': [] },
    multiple: true,
    onDrop: onDrop as never,
  });

  const removeFile = (idx: number) => {
    setFiles((prev) => prev.filter((_, i) => i !== idx));
  };

  const canSubmit = files.length >= 1 && !busy && subject;

  const handleGenerate = async () => {
    if (!canSubmit) return;
    setBusy(true);
    setNote(null);
    try {
      const dataUris = await Promise.all(
        files.map((f) => compressImage(f, 1024, 0.8)),
      );
      const res = await fetch('/api/generate-quiz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ images: dataUris, subject }),
      });
      const data = (await res.json()) as { id?: string; error?: string; details?: string };
      if (!res.ok || !data.id) {
        const msg = data.error || `Request failed (${res.status})`;
        onError?.(msg);
        setNote(msg);
        return;
      }
      onGenerated(data.id);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Something went wrong. Please try again.';
      onError?.(msg);
      setNote(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Camera capture — <label> wraps the input for native association
          (programmatic click() on a hidden input is unreliable on iOS Safari
          and Chrome Android; a label is robust). capture="environment"
          requests the rear camera. multiple is intentionally omitted on the
          camera input (Android + capture + multiple is buggy); the user can
          tap again to add more photos. */}
      <label
        htmlFor="camera-input"
        aria-label="Take a photo of the worksheet"
        className="flex min-h-32 w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-3xl bg-primary/5 text-primary ring-1 ring-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 md:min-h-14 md:flex-row md:gap-3"
      >
        <Camera className="h-12 w-12 md:h-6 md:w-6" aria-hidden />
        <span className="text-base font-semibold md:text-sm">Take a photo</span>
        <input
          id="camera-input"
          type="file"
          accept="image/*"
          capture="environment"
          className="sr-only"
          onChange={(e) => {
            const list = e.target.files;
            if (list) addFiles(Array.from(list));
            e.target.value = '';
          }}
        />
      </label>

      {/* Desktop dropzone */}
      <div
        {...getRootProps()}
        className={[
          'flex min-h-32 cursor-pointer flex-col items-center justify-center gap-2 rounded-3xl border-2 border-dashed p-6 text-center transition-colors lg:min-h-48',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2',
          isDragActive ? 'border-primary bg-primary/5 ring-2 ring-primary' : 'border-border bg-background hover:bg-muted/40',
        ].join(' ')}
      >
        <input {...getInputProps()} />
        <UploadCloud className="h-10 w-10 text-muted-foreground" aria-hidden />
        <p className="text-base font-medium text-foreground">
          {isDragActive ? 'Drop your photos here…' : 'Drag & drop worksheet photos'}
        </p>
        <p className="text-sm text-muted-foreground">
          or tap to browse — up to {MAX_IMAGES} photos
        </p>
      </div>

      {/* Inline note (gentle toast-style) */}
      <AnimatePresence>
        {note && (
          <motion.p
            initial={reduceMotion ? false : { opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            role="status"
            className="rounded-xl bg-danger/10 p-3 text-sm text-danger ring-1 ring-danger/30"
          >
            {note}
          </motion.p>
        )}
      </AnimatePresence>

      {/* Preview grid */}
      {previews.length > 0 && (
        <div className="grid grid-cols-3 gap-2 md:grid-cols-4 lg:grid-cols-5">
          <AnimatePresence>
            {previews.map((url, idx) => (
              <motion.div
                key={url}
                initial={reduceMotion ? false : { opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.9 }}
                className="relative aspect-square overflow-hidden rounded-xl ring-1 ring-border"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={url}
                  alt={`Worksheet page ${idx + 1}`}
                  className="h-full w-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => removeFile(idx)}
                  aria-label="Remove this photo"
                  className="absolute right-0 top-0 flex h-12 w-12 items-center justify-center rounded-bl-xl rounded-tr-xl bg-black/60 text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                >
                  <X className="h-4 w-4" aria-hidden />
                </button>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      )}

      {/* Generate button */}
      <motion.button
        type="button"
        onClick={handleGenerate}
        disabled={!canSubmit}
        whileTap={reduceMotion ? undefined : { scale: 0.97 }}
        className={[
          'flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl text-base font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2',
          canSubmit
            ? 'bg-primary text-primary-foreground'
            : 'cursor-not-allowed bg-muted text-muted-foreground',
        ].join(' ')}
      >
        <Sparkles className="h-5 w-5" aria-hidden />
        {busy ? 'Building your quiz…' : 'Generate exercises'}
      </motion.button>
    </div>
  );
}