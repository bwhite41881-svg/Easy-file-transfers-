import React, {useEffect, useState} from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Film,
  Image as ImageIcon,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type {UploadRecord} from '../types.ts';
import {formatBytes, formatFullDate, getMediaStreamUrl} from '../utils/format.ts';

interface MediaLightboxProps {
  upload: UploadRecord;
  token: string;
  hasPrev: boolean;
  hasNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
  onToggleStar: (upload: UploadRecord) => void;
  onDelete: (upload: UploadRecord) => void;
}

export const MediaLightbox: React.FC<MediaLightboxProps> = ({
  upload,
  token,
  hasPrev,
  hasNext,
  onPrev,
  onNext,
  onClose,
  onToggleStar,
  onDelete,
}) => {
  const [imgError, setImgError] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setImgError(false);
    setConfirmDelete(false);
  }, [upload.id]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft' && hasPrev) onPrev();
      if (e.key === 'ArrowRight' && hasNext) onNext();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [hasPrev, hasNext, onClose, onPrev, onNext]);

  const streamUrl = getMediaStreamUrl(upload.id, token, false);
  const downloadUrl = getMediaStreamUrl(upload.id, token, true);

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-zinc-950/95 text-white backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={upload.originalName}
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-4 border-b border-white/10 px-6 py-4">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-white">{upload.originalName}</p>
          <p className="mt-0.5 text-xs text-zinc-400 tabular-nums">
            From {upload.senderName} · {formatBytes(upload.sizeBytes)} · {formatFullDate(upload.createdAt)}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onToggleStar(upload)}
            aria-label={upload.starred ? 'Remove star' : 'Star file'}
            className={`inline-flex h-10 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              upload.starred
                ? 'border-amber-400/40 bg-amber-400/15 text-amber-300'
                : 'border-white/15 bg-white/5 text-zinc-200 hover:bg-white/10'
            }`}
          >
            <Star className={`h-4 w-4 ${upload.starred ? 'fill-amber-300' : ''}`} />
            {upload.starred ? 'Starred' : 'Star'}
          </button>

          <a
            href={downloadUrl}
            download={upload.originalName}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-blue-600 px-4 text-xs font-medium text-white transition-colors hover:bg-blue-700 whitespace-nowrap shrink-0"
          >
            <Download className="h-4 w-4" />
            Download
          </a>

          {confirmDelete ? (
            <button
              type="button"
              onClick={() => onDelete(upload)}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-red-600 px-3 text-xs font-medium text-white hover:bg-red-700 whitespace-nowrap shrink-0"
            >
              Confirm Delete
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              aria-label="Delete upload"
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-zinc-300 transition-colors hover:border-red-400/50 hover:bg-red-500/20 hover:text-red-300 shrink-0"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label="Close viewer"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-zinc-200 transition-colors hover:bg-white/15 shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Main Media Viewport */}
      <div className="relative flex flex-1 items-center justify-center overflow-hidden p-4 md:p-8">
        {hasPrev && (
          <button
            type="button"
            onClick={onPrev}
            aria-label="Previous file"
            className="absolute left-4 z-10 inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-zinc-900/80 text-white transition-colors hover:bg-zinc-800"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        )}

        <div className="flex max-h-full max-w-5xl items-center justify-center">
          {upload.mediaType === 'video' ? (
            <video
              key={upload.id}
              src={streamUrl}
              controls
              autoPlay
              playsInline
              className="max-h-[75vh] max-w-full rounded-xl bg-black shadow-2xl"
            />
          ) : !imgError ? (
            <img
              key={upload.id}
              src={streamUrl}
              alt={upload.originalName}
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className="max-h-[75vh] max-w-full rounded-xl object-contain shadow-2xl"
            />
          ) : (
            <div className="flex h-72 w-96 flex-col items-center justify-center rounded-xl border border-white/10 bg-zinc-900 p-6 text-center">
              <ImageIcon className="h-8 w-8 text-zinc-400" />
              <p className="mt-3 text-sm font-medium text-zinc-200">{upload.originalName}</p>
              <p className="mt-1 text-xs text-zinc-400">
                Preview unavailable for this image format ({upload.mimeType}). Use Download to open the original file.
              </p>
            </div>
          )}
        </div>

        {hasNext && (
          <button
            type="button"
            onClick={onNext}
            aria-label="Next file"
            className="absolute right-4 z-10 inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-zinc-900/80 text-white transition-colors hover:bg-zinc-800"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        )}
      </div>

      {/* Bottom Details Strip */}
      <div className="border-t border-white/10 px-6 py-3.5">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 text-xs text-zinc-400">
          <div className="flex items-center gap-2 min-w-0">
            {upload.mediaType === 'video' ? (
              <Film className="h-4 w-4 text-zinc-400 shrink-0" />
            ) : (
              <ImageIcon className="h-4 w-4 text-zinc-400 shrink-0" />
            )}
            <span className="truncate text-zinc-200">
              {upload.senderNote ? `"${upload.senderNote}"` : 'No note attached'}
            </span>
          </div>
          <div className="flex items-center gap-3 tabular-nums shrink-0">
            <span>Link: {upload.dropTitle}</span>
            <span aria-hidden="true">·</span>
            <span>{upload.mimeType}</span>
          </div>
        </div>
      </div>
    </div>
  );
};
