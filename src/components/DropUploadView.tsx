import React, {useEffect, useRef, useState} from 'react';
import {
  CheckCircle2,
  Film,
  Image as ImageIcon,
  Inbox,
  Plus,
  Send,
  UploadCloud,
  X,
} from 'lucide-react';
import type {PublicDropInfo} from '../types.ts';
import {formatBytes} from '../utils/format.ts';

interface QueuedFile {
  localId: string;
  file: File;
  previewUrl: string;
  mediaType: 'image' | 'video';
}

interface DeliveredFile {
  id: string;
  originalName: string;
  mediaType: 'image' | 'video';
  sizeBytes: number;
  createdAt: string;
}

interface DropUploadViewProps {
  dropSlug: string;
  isOwner: boolean;
  onOpenInbox: () => void;
}

export const DropUploadView: React.FC<DropUploadViewProps> = ({
  dropSlug,
  isOwner,
  onOpenInbox,
}) => {
  const [dropInfo, setDropInfo] = useState<PublicDropInfo | null>(null);
  const [loadingInfo, setLoadingInfo] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [senderName, setSenderName] = useState('');
  const [senderNote, setSenderNote] = useState('');
  const [queuedFiles, setQueuedFiles] = useState<QueuedFile[]>([]);
  const [isDragging, setIsDragging] = useState(false);

  const [uploading, setUploading] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [uploadedBytes, setUploadedBytes] = useState(0);
  const [totalBytes, setTotalBytes] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [delivered, setDelivered] = useState<DeliveredFile[] | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);
  const queuedRef = useRef<QueuedFile[]>([]);
  queuedRef.current = queuedFiles;

  useEffect(() => {
    let cancelled = false;
    setLoadingInfo(true);
    setLoadError(null);
    fetch(`/api/drop/${encodeURIComponent(dropSlug)}`)
      .then(async (res) => {
        const data = (await res.json()) as PublicDropInfo & {error?: string};
        if (!res.ok) {
          throw new Error(data.error || 'Upload link not found.');
        }
        if (!cancelled) {
          setDropInfo(data);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Unable to load upload link.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingInfo(false);
      });

    return () => {
      cancelled = true;
    };
  }, [dropSlug]);

  useEffect(() => {
    const preventWindowFileNav = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault();
      }
    };
    window.addEventListener('dragover', preventWindowFileNav);
    window.addEventListener('drop', preventWindowFileNav);
    return () => {
      window.removeEventListener('dragover', preventWindowFileNav);
      window.removeEventListener('drop', preventWindowFileNav);
      for (const item of queuedRef.current) {
        URL.revokeObjectURL(item.previewUrl);
      }
    };
  }, []);

  const addFiles = (fileList: FileList | File[] | null) => {
    if (!fileList || fileList.length === 0) return;
    setUploadError(null);
    setDelivered(null);

    const maxMb = dropInfo?.maxFileSizeMb || 1024;
    const maxBytes = maxMb * 1024 * 1024;
    const limitLabel = maxMb >= 1024 ? `${(maxMb / 1024).toFixed(maxMb % 1024 === 0 ? 0 : 1)} GB` : `${maxMb} MB`;
    const accepted: QueuedFile[] = [];
    const rejectedMessages: string[] = [];

    const existingKeys = new Set(
      queuedRef.current.map((q) => `${q.file.name}:${q.file.size}:${q.file.lastModified}`),
    );

    Array.from(fileList).forEach((file) => {
      const lower = file.name.toLowerCase();
      const isImage =
        file.type.startsWith('image/') ||
        /\.(jpg|jpeg|png|gif|webp|avif|heic|heif|bmp)$/.test(lower);
      const isVideo =
        file.type.startsWith('video/') ||
        /\.(mp4|mov|webm|m4v|mkv|avi|3gp|ogv)$/.test(lower);

      if (!isImage && !isVideo) {
        rejectedMessages.push(`${file.name} (unsupported type)`);
        return;
      }
      if (file.size > maxBytes) {
        rejectedMessages.push(`${file.name} (over ${limitLabel})`);
        return;
      }
      const key = `${file.name}:${file.size}:${file.lastModified}`;
      if (existingKeys.has(key)) {
        return;
      }
      existingKeys.add(key);

      accepted.push({
        localId: `${file.name}-${file.size}-${Math.random().toString(36).slice(2)}`,
        file,
        previewUrl: URL.createObjectURL(file),
        mediaType: isVideo ? 'video' : 'image',
      });
    });

    const availableSlots = Math.max(0, 10 - queuedRef.current.length);
    const toAdd = accepted.slice(0, availableSlots);
    const overflowCount = accepted.length - toAdd.length;
    if (overflowCount > 0) {
      rejectedMessages.push(`${overflowCount} file${overflowCount === 1 ? '' : 's'} skipped (max 10 per transfer)`);
    }

    if (rejectedMessages.length > 0) {
      setUploadError(`Skipped: ${rejectedMessages.join(', ')}`);
    }

    if (toAdd.length > 0) {
      setQueuedFiles((prev) => [...prev, ...toAdd]);
    }
  };

  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      if (uploading || delivered || !dropInfo?.active) return;
      const files = e.clipboardData?.files;
      if (files && files.length > 0) {
        addFiles(files);
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  });

  const removeFile = (localId: string) => {
    setQueuedFiles((prev) => {
      const target = prev.find((f) => f.localId === localId);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((f) => f.localId !== localId);
    });
  };

  const resetFormForMore = () => {
    setDelivered(null);
    setUploadError(null);
    setProgressPct(0);
    setUploadedBytes(0);
    setTotalBytes(0);
    setSenderNote('');
  };

  const handleUpload = (e: React.FormEvent) => {
    e.preventDefault();
    if (queuedFiles.length === 0 || uploading) return;

    setUploading(true);
    setUploadError(null);
    setProgressPct(0);

    const formData = new FormData();
    formData.append('dropSlug', dropSlug);
    formData.append('senderName', senderName.trim() || 'Anonymous');
    formData.append('senderNote', senderNote.trim());
    for (const item of queuedFiles) {
      formData.append('files', item.file);
    }

    const total = queuedFiles.reduce((acc, f) => acc + f.file.size, 0);
    setTotalBytes(total);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/upload');

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        setUploadedBytes(event.loaded);
        setTotalBytes(event.total);
        setProgressPct(Math.min(99, Math.round((event.loaded / event.total) * 100)));
      }
    };

    xhr.onload = () => {
      setUploading(false);
      try {
        const res = JSON.parse(xhr.responseText) as {
          uploads?: DeliveredFile[];
          error?: string;
        };
        if (xhr.status >= 200 && xhr.status < 300 && res.uploads) {
          setProgressPct(100);
          for (const item of queuedFiles) {
            URL.revokeObjectURL(item.previewUrl);
          }
          setQueuedFiles([]);
          setDelivered(res.uploads);
        } else {
          setUploadError(res.error || 'Upload failed. Please try again.');
        }
      } catch {
        setUploadError('Unexpected server response during upload.');
      }
    };

    xhr.onerror = () => {
      setUploading(false);
      setUploadError('Network error while uploading. Please check your connection and try again.');
    };

    xhr.send(formData);
  };

  if (loadingInfo) {
    return (
      <div className="mx-auto max-w-6xl px-6 py-16">
        <div className="grid gap-10 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-5">
            <div className="h-4 w-40 rounded bg-zinc-200" />
            <div className="h-10 w-4/5 rounded bg-zinc-200" />
            <div className="h-20 w-full rounded bg-zinc-200" />
          </div>
          <div className="h-96 rounded-2xl border border-zinc-200 bg-white lg:col-span-7" />
        </div>
      </div>
    );
  }

  if (loadError || !dropInfo) {
    return (
      <div className="mx-auto max-w-xl px-6 py-24 text-center">
        <div className="rounded-2xl border border-zinc-200 bg-white p-10">
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
            Upload link unavailable
          </h1>
          <p className="mt-2 text-sm text-zinc-600">
            {loadError || 'This upload link could not be found.'}
          </p>
        </div>
      </div>
    );
  }

  if (!dropInfo.active) {
    return (
      <div className="mx-auto max-w-xl px-6 py-24 text-center">
        <div className="rounded-2xl border border-zinc-200 bg-white p-10">
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
            This upload link is currently paused
          </h1>
          <p className="mt-2 text-sm text-zinc-600">
            {dropInfo.ownerName === 'Me' ? 'The recipient' : dropInfo.ownerName} has paused new submissions for "{dropInfo.title}".
          </p>
        </div>
      </div>
    );
  }

  const recipientLabel = dropInfo.ownerName === 'Me' ? 'Recipient' : dropInfo.ownerName;
  const maxMb = dropInfo.maxFileSizeMb || 1024;
  const limitLabel = maxMb >= 1024 ? `${(maxMb / 1024).toFixed(maxMb % 1024 === 0 ? 0 : 1)} GB` : `${maxMb} MB`;
  const queueTotalBytes = queuedFiles.reduce((acc, f) => acc + f.file.size, 0);

  return (
    <div>
      {/* Main Upload Hero Split */}
      <section className="mx-auto max-w-6xl px-6 py-10 md:py-16">
        <form onSubmit={handleUpload} className="grid items-stretch gap-10 lg:grid-cols-12">
          {/* Left Column: Context & Sender Details */}
          <div className="flex flex-col justify-between lg:col-span-5">
            <div>
              <p className="text-xs font-medium text-zinc-500">
                To {recipientLabel} · Photos & videos · Up to {limitLabel} per file
              </p>

              <h1 className="mt-3 text-3xl font-bold tracking-tight text-zinc-900 md:text-4xl text-balance">
                {dropInfo.title}
              </h1>

              <p className="mt-3 text-base leading-relaxed text-zinc-600">
                {dropInfo.description}
              </p>

              <div className="mt-8 space-y-4">
                <div>
                  <label
                    htmlFor="sender-name"
                    className="block text-sm font-medium text-zinc-800"
                  >
                    Your name
                  </label>
                  <input
                    id="sender-name"
                    type="text"
                    value={senderName}
                    onChange={(e) => setSenderName(e.target.value)}
                    placeholder="e.g. Maya Chen"
                    maxLength={60}
                    disabled={uploading}
                    className="mt-1.5 w-full rounded-lg border border-zinc-200 bg-white px-3.5 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 disabled:opacity-60"
                  />
                </div>

                <div>
                  <label
                    htmlFor="sender-note"
                    className="block text-sm font-medium text-zinc-800"
                  >
                    Note or caption (optional)
                  </label>
                  <textarea
                    id="sender-note"
                    rows={3}
                    value={senderNote}
                    onChange={(e) => setSenderNote(e.target.value)}
                    placeholder="Add context about the photo or video you are sending..."
                    maxLength={500}
                    disabled={uploading}
                    className="mt-1.5 w-full resize-none rounded-lg border border-zinc-200 bg-white px-3.5 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 disabled:opacity-60"
                  />
                </div>
              </div>
            </div>

            <div className="mt-8 border-t border-zinc-200 pt-5 text-xs text-zinc-500">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>Original resolution preserved</span>
                <span aria-hidden="true">·</span>
                <span>No account required to send</span>
                <span aria-hidden="true">·</span>
                <span>Delivered straight to {recipientLabel}</span>
              </div>
            </div>
          </div>

          {/* Right Column: Dominant Interactive Dropzone / Confirmation */}
          <div className="flex flex-col lg:col-span-7">
            {delivered ? (
              <div className="flex h-full flex-col justify-between rounded-2xl border border-zinc-200 bg-white p-8">
                <div>
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                    <CheckCircle2 className="h-6 w-6" />
                  </div>
                  <h2 className="mt-5 text-2xl font-semibold tracking-tight text-zinc-900">
                    {delivered.length === 1
                      ? 'Your file was sent'
                      : `${delivered.length} files were sent`}
                  </h2>
                  <p className="mt-2 text-sm text-zinc-600">
                    Delivered to {recipientLabel}&rsquo;s private inbox at original quality.
                  </p>

                  <div className="mt-6 divide-y divide-zinc-100 rounded-xl border border-zinc-200 bg-zinc-50/70">
                    {delivered.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-4 px-4 py-3 text-sm"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          {item.mediaType === 'video' ? (
                            <Film className="h-4 w-4 text-zinc-500 shrink-0" />
                          ) : (
                            <ImageIcon className="h-4 w-4 text-zinc-500 shrink-0" />
                          )}
                          <span className="truncate font-medium text-zinc-900">
                            {item.originalName}
                          </span>
                        </div>
                        <span className="text-xs text-zinc-500 tabular-nums shrink-0">
                          {formatBytes(item.sizeBytes)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="mt-8 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={resetFormForMore}
                    className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-700 whitespace-nowrap shrink-0"
                  >
                    <Plus className="h-4 w-4" />
                    Send more files
                  </button>

                  {isOwner && (
                    <button
                      type="button"
                      onClick={onOpenInbox}
                      className="inline-flex items-center gap-2 rounded-lg border border-zinc-200 bg-white px-4 py-2.5 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-50 whitespace-nowrap shrink-0"
                    >
                      <Inbox className="h-4 w-4" />
                      View in Owner Inbox
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div
                onDragEnter={(e) => {
                  if (!e.dataTransfer?.types?.includes('Files') || uploading) return;
                  e.preventDefault();
                  e.stopPropagation();
                  dragDepthRef.current += 1;
                  setIsDragging(true);
                }}
                onDragOver={(e) => {
                  if (!e.dataTransfer?.types?.includes('Files') || uploading) return;
                  e.preventDefault();
                  e.stopPropagation();
                  e.dataTransfer.dropEffect = 'copy';
                  if (!isDragging) setIsDragging(true);
                }}
                onDragLeave={(e) => {
                  if (!e.dataTransfer?.types?.includes('Files')) return;
                  e.preventDefault();
                  e.stopPropagation();
                  dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
                  if (dragDepthRef.current === 0) {
                    setIsDragging(false);
                  }
                }}
                onDrop={(e) => {
                  if (!e.dataTransfer?.types?.includes('Files')) return;
                  e.preventDefault();
                  e.stopPropagation();
                  dragDepthRef.current = 0;
                  setIsDragging(false);
                  if (!uploading) {
                    addFiles(e.dataTransfer.files);
                  }
                }}
                className={`flex h-full flex-col justify-between rounded-2xl border bg-white p-6 md:p-8 transition-colors ${
                  isDragging ? 'border-blue-600 ring-2 ring-blue-600/20' : 'border-zinc-200'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*,video/*,.heic,.heif,.mov,.mp4,.webm"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    addFiles(e.target.files);
                    e.target.value = '';
                  }}
                />

                {/* Drag & Drop Surface */}
                <div
                  role="button"
                  tabIndex={0}
                  aria-label="Upload photos or videos by dropping files or clicking to browse"
                  onClick={() => !uploading && fileInputRef.current?.click()}
                  onKeyDown={(e) => {
                    if ((e.key === 'Enter' || e.key === ' ') && !uploading) {
                      e.preventDefault();
                      fileInputRef.current?.click();
                    }
                  }}
                  className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 text-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                    queuedFiles.length === 0 ? 'min-h-[290px] py-10' : 'py-6'
                  } ${
                    isDragging
                      ? 'border-blue-600 bg-blue-50/70'
                      : 'border-zinc-200 bg-zinc-50/60 hover:border-zinc-300 hover:bg-zinc-50'
                  }`}
                >
                  <div
                    className={`pointer-events-none flex h-12 w-12 items-center justify-center rounded-xl transition-colors ${
                      isDragging ? 'bg-blue-600 text-white' : 'bg-white text-zinc-700 border border-zinc-200'
                    }`}
                  >
                    <UploadCloud className="h-5 w-5" />
                  </div>
                  <p className="pointer-events-none mt-4 text-base font-semibold text-zinc-900">
                    {isDragging
                      ? 'Release to add photos or videos'
                      : queuedFiles.length === 0
                        ? 'Drop photos or videos here'
                        : 'Drop or click to add more files'}
                  </p>
                  <p className="pointer-events-none mt-1 text-sm text-zinc-500">
                    Drag files from your computer, paste, or click to browse (up to 10 files at once)
                  </p>
                </div>

                {/* Queued Previews */}
                {queuedFiles.length > 0 && (
                  <div className="mt-5 space-y-2.5">
                    <div className="flex items-center justify-between text-xs text-zinc-500">
                      <span>
                        {queuedFiles.length} {queuedFiles.length === 1 ? 'file' : 'files'} ready
                      </span>
                      <span className="font-mono tabular-nums">{formatBytes(queueTotalBytes)}</span>
                    </div>

                    <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                      {queuedFiles.map((item) => (
                        <div
                          key={item.localId}
                          className="flex items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-zinc-50/70 p-2.5"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="h-12 w-16 overflow-hidden rounded-lg bg-zinc-900 shrink-0 flex items-center justify-center">
                              {item.mediaType === 'video' ? (
                                <video
                                  src={item.previewUrl}
                                  muted
                                  playsInline
                                  preload="metadata"
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <img
                                  src={item.previewUrl}
                                  alt={item.file.name}
                                  className="h-full w-full object-cover"
                                />
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium text-zinc-900">
                                {item.file.name}
                              </p>
                              <p className="text-xs text-zinc-500 tabular-nums">
                                {item.mediaType === 'video' ? 'Video' : 'Photo'} · {formatBytes(item.file.size)}
                              </p>
                            </div>
                          </div>

                          {!uploading && (
                            <button
                              type="button"
                              onClick={() => removeFile(item.localId)}
                              aria-label={`Remove ${item.file.name}`}
                              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-zinc-200/70 hover:text-zinc-800 shrink-0"
                            >
                              <X className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Progress Bar */}
                {uploading && (
                  <div className="mt-5 space-y-2">
                    <div className="flex items-center justify-between text-xs font-medium text-zinc-700 tabular-nums">
                      <span>Sending to {recipientLabel}...</span>
                      <span>
                        {progressPct}% · {formatBytes(uploadedBytes)} / {formatBytes(totalBytes)}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-100">
                      <div
                        className="h-full bg-blue-600 transition-transform duration-150 ease-out origin-left"
                        style={{transform: `scaleX(${Math.max(0.03, progressPct / 100)})`}}
                      />
                    </div>
                  </div>
                )}

                {uploadError && (
                  <p
                    className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
                    role="alert"
                  >
                    {uploadError}
                  </p>
                )}

                {/* Submit Action */}
                <div className="mt-6 flex items-center justify-between gap-4 border-t border-zinc-100 pt-5">
                  <span className="text-xs text-zinc-500">
                    MP4, MOV, WebM, JPG, PNG, WebP, HEIC
                  </span>
                  <button
                    type="submit"
                    disabled={queuedFiles.length === 0 || uploading}
                    className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-zinc-200 disabled:text-zinc-500 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
                  >
                    <Send className="h-4 w-4" />
                    {uploading
                      ? 'Sending...'
                      : queuedFiles.length > 0
                        ? `Send ${queuedFiles.length} ${queuedFiles.length === 1 ? 'File' : 'Files'}`
                        : 'Select files to send'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </form>
      </section>

      {/* Clean Reference Section Below Fold */}
      <section
        id="how-it-works"
        className="border-t border-zinc-200 bg-white"
      >
        <div className="mx-auto max-w-6xl px-6 py-14">
          <div className="grid gap-10 md:grid-cols-3">
            <div>
              <p className="text-xs font-medium text-zinc-400 tabular-nums">01</p>
              <h2 className="mt-2 text-base font-semibold text-zinc-900">
                Share one link with anyone
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-zinc-600">
                Send your Easy File Transfer link over text, email, or chat. Friends and clients can upload straight from their camera roll with zero sign-up.
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-zinc-400 tabular-nums">02</p>
              <h2 className="mt-2 text-base font-semibold text-zinc-900">
                Full-quality photos and video
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-zinc-600">
                Files transfer directly without messaging-app compression. Send MP4, MOV, WebM clips and JPG, PNG, WebP, or HEIC images up to {limitLabel} each.
              </p>
            </div>
            <div id="formats">
              <p className="text-xs font-medium text-zinc-400 tabular-nums">03</p>
              <h2 className="mt-2 text-base font-semibold text-zinc-900">
                Lands in your private inbox
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-zinc-600">
                Every upload arrives immediately in your passcode-protected Owner Inbox for instant video playback, inspection, and original-file download.
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
