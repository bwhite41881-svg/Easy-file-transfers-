import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Film,
  Image as ImageIcon,
  LayoutGrid,
  Link2,
  List,
  Lock,
  Pause,
  Play,
  Plus,
  Search,
  Star,
  Trash2,
} from 'lucide-react';
import type {DropLink, OwnerSettings, OwnerUploadsResponse, UploadRecord} from '../types.ts';
import {
  formatBytes,
  formatRelativeTime,
  getMediaStreamUrl,
  getShareUrl,
} from '../utils/format.ts';
import {MediaLightbox} from './MediaLightbox.tsx';

export type InboxSubTab = 'inbox' | 'links' | 'settings';

interface OwnerInboxViewProps {
  token: string;
  activeTab: InboxSubTab;
  onTabChange: (tab: InboxSubTab) => void;
  onPreviewDrop: (slug: string) => void;
  onLockInbox: () => void;
  onOwnerNameUpdated: (name: string) => void;
}

type MediaFilter = 'all' | 'video' | 'image' | 'unread' | 'starred';

export const OwnerInboxView: React.FC<OwnerInboxViewProps> = ({
  token,
  activeTab,
  onTabChange,
  onPreviewDrop,
  onLockInbox,
  onOwnerNameUpdated,
}) => {
  const [uploads, setUploads] = useState<UploadRecord[]>([]);
  const [stats, setStats] = useState<OwnerUploadsResponse['stats']>({
    totalCount: 0,
    videoCount: 0,
    photoCount: 0,
    unreadCount: 0,
    totalBytes: 0,
  });
  const [links, setLinks] = useState<DropLink[]>([]);
  const [settings, setSettings] = useState<OwnerSettings>({ownerName: 'Me', webhookUrl: ''});
  const [sharePublished, setSharePublished] = useState(true);
  const [loading, setLoading] = useState(true);

  const [filter, setFilter] = useState<MediaFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);
  const [selectedUploadId, setSelectedUploadId] = useState<string | null>(null);

  // New drop link form
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [creatingLink, setCreatingLink] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);

  // Settings form
  const [settingsName, setSettingsName] = useState('');
  const [settingsWebhook, setSettingsWebhook] = useState('');
  const [newPasscode, setNewPasscode] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsFeedback, setSettingsFeedback] = useState<string | null>(null);

  const authHeaders = useMemo(
    () => ({
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    }),
    [token],
  );

  const fetchAll = useCallback(async () => {
    try {
      const [uploadsRes, linksRes, settingsRes] = await Promise.all([
        fetch('/api/owner/uploads', {headers: {Authorization: `Bearer ${token}`}}),
        fetch('/api/owner/links', {headers: {Authorization: `Bearer ${token}`}}),
        fetch('/api/owner/settings', {headers: {Authorization: `Bearer ${token}`}}),
      ]);

      if (uploadsRes.status === 401) {
        onLockInbox();
        return;
      }

      if (uploadsRes.ok) {
        const uData = (await uploadsRes.json()) as OwnerUploadsResponse;
        setUploads(uData.uploads);
        setStats(uData.stats);
      }
      if (linksRes.ok) {
        const lData = (await linksRes.json()) as {links: DropLink[]};
        setLinks(lData.links);
      }
      if (settingsRes.ok) {
        const sData = (await settingsRes.json()) as OwnerSettings;
        setSettings(sData);
        setSettingsName(sData.ownerName);
        setSettingsWebhook(sData.webhookUrl);
      }
    } finally {
      setLoading(false);
    }
  }, [onLockInbox, token]);

  useEffect(() => {
    void fetchAll();
    fetch('/api/owner/share-check', {headers: {Authorization: `Bearer ${token}`}})
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as {published?: boolean};
        if (typeof data.published === 'boolean') {
          setSharePublished(data.published);
        }
      })
      .catch(() => {});
  }, [fetchAll, token]);

  // Real-time SSE listener for instant arrivals
  useEffect(() => {
    const source = new EventSource(`/api/events?token=${encodeURIComponent(token)}`);
    source.addEventListener('new-upload', () => {
      void fetchAll();
    });
    return () => {
      source.close();
    };
  }, [fetchAll, token]);

  const copyShareUrl = async (slug: string) => {
    const url = getShareUrl(slug);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedSlug(slug);
      setTimeout(() => setCopiedSlug(null), 2000);
    } catch {
      // Fallback not needed in modern browsers
    }
  };

  const handleOpenUpload = async (upload: UploadRecord) => {
    setSelectedUploadId(upload.id);
    if (!upload.seen) {
      setUploads((prev) =>
        prev.map((u) => (u.id === upload.id ? {...u, seen: true} : u)),
      );
      setStats((prev) => ({...prev, unreadCount: Math.max(0, prev.unreadCount - 1)}));
      await fetch(`/api/owner/uploads/${encodeURIComponent(upload.id)}`, {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({seen: true}),
      });
    }
  };

  const handleToggleStar = async (upload: UploadRecord) => {
    const next = !upload.starred;
    setUploads((prev) =>
      prev.map((u) => (u.id === upload.id ? {...u, starred: next} : u)),
    );
    await fetch(`/api/owner/uploads/${encodeURIComponent(upload.id)}`, {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({starred: next}),
    });
  };

  const handleDeleteUpload = async (upload: UploadRecord) => {
    const res = await fetch(`/api/owner/uploads/${encodeURIComponent(upload.id)}`, {
      method: 'DELETE',
      headers: {Authorization: `Bearer ${token}`},
    });
    if (res.ok) {
      setSelectedUploadId(null);
      void fetchAll();
    }
  };

  const handleMarkAllRead = async () => {
    setUploads((prev) => prev.map((u) => ({...u, seen: true})));
    setStats((prev) => ({...prev, unreadCount: 0}));
    await fetch('/api/owner/uploads/mark-all-seen', {
      method: 'POST',
      headers: {Authorization: `Bearer ${token}`},
    });
  };

  const handleCreateLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setLinkError(null);
    if (!newTitle.trim()) {
      setLinkError('Please enter a title for this upload link.');
      return;
    }
    setCreatingLink(true);
    try {
      const res = await fetch('/api/owner/links', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({title: newTitle.trim(), description: newDesc.trim()}),
      });
      const data = (await res.json()) as {link?: DropLink; error?: string};
      if (!res.ok) {
        setLinkError(data.error || 'Could not create drop link.');
        return;
      }
      setNewTitle('');
      setNewDesc('');
      void fetchAll();
    } finally {
      setCreatingLink(false);
    }
  };

  const handleToggleLinkActive = async (link: DropLink) => {
    await fetch(`/api/owner/links/${encodeURIComponent(link.id)}`, {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({active: !link.active}),
    });
    void fetchAll();
  };

  const handleDeleteLink = async (link: DropLink) => {
    await fetch(`/api/owner/links/${encodeURIComponent(link.id)}`, {
      method: 'DELETE',
      headers: {Authorization: `Bearer ${token}`},
    });
    void fetchAll();
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setSettingsFeedback(null);
    try {
      const res = await fetch('/api/owner/settings', {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({
          ownerName: settingsName.trim() || 'Me',
          webhookUrl: settingsWebhook.trim(),
          newPasscode: newPasscode.trim() || undefined,
        }),
      });
      const data = (await res.json()) as OwnerSettings & {error?: string};
      if (!res.ok) {
        setSettingsFeedback(data.error || 'Could not update settings.');
        return;
      }
      setSettings(data);
      setNewPasscode('');
      onOwnerNameUpdated(data.ownerName);
      setSettingsFeedback('Settings saved.');
    } finally {
      setSavingSettings(false);
    }
  };

  const filteredUploads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return uploads.filter((u) => {
      if (filter === 'video' && u.mediaType !== 'video') return false;
      if (filter === 'image' && u.mediaType !== 'image') return false;
      if (filter === 'unread' && u.seen) return false;
      if (filter === 'starred' && !u.starred) return false;
      if (!q) return true;
      return (
        u.originalName.toLowerCase().includes(q) ||
        u.senderName.toLowerCase().includes(q) ||
        u.senderNote.toLowerCase().includes(q) ||
        u.dropTitle.toLowerCase().includes(q)
      );
    });
  }, [filter, searchQuery, uploads]);

  const selectedIndex = useMemo(
    () => filteredUploads.findIndex((u) => u.id === selectedUploadId),
    [filteredUploads, selectedUploadId],
  );
  const selectedUpload = selectedIndex >= 0 ? filteredUploads[selectedIndex] : null;
  const primaryShareUrl = getShareUrl('default');

  return (
    <div className="mx-auto max-w-6xl px-6 py-8 md:py-10">
      {/* Share Link Strip */}
      <div className="flex flex-col gap-4 rounded-2xl border border-zinc-200 bg-white p-5 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-medium text-zinc-500">
            Your shareable upload link · Anyone with this link can send photos & videos to {settings.ownerName === 'Me' ? 'you' : settings.ownerName}
          </p>
          <p className="mt-1 truncate font-mono text-sm text-zinc-900">
            {primaryShareUrl}
          </p>
          {!sharePublished && (
            <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              This share link is not live yet (currently returning 404). Use AI Studio&rsquo;s <strong>Share</strong> or <strong>Deploy</strong> button in the top bar to publish the app before texting this link to someone.
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => void copyShareUrl('default')}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-blue-600 px-4 text-xs font-medium text-white transition-colors hover:bg-blue-700 whitespace-nowrap shrink-0"
          >
            {copiedSlug === 'default' ? (
              <>
                <Check className="h-4 w-4" />
                Copied link
              </>
            ) : (
              <>
                <Copy className="h-4 w-4" />
                Copy link
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => onPreviewDrop('default')}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-zinc-200 bg-white px-4 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-50 whitespace-nowrap shrink-0"
          >
            <ExternalLink className="h-4 w-4" />
            Test upload page
          </button>
        </div>
      </div>

      {/* Sub-navigation + Summary Row */}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-b border-zinc-200 pb-4">
        <div className="flex items-center gap-1 rounded-lg bg-zinc-100 p-1">
          {(
            [
              {id: 'inbox', label: `Inbox (${stats.totalCount})`},
              {id: 'links', label: `Drop Links (${links.length})`},
              {id: 'settings', label: 'Settings'},
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange(tab.id)}
              className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeTab === tab.id
                  ? 'bg-white text-zinc-900 shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="text-xs text-zinc-500 tabular-nums">
          {stats.videoCount} {stats.videoCount === 1 ? 'video' : 'videos'} · {stats.photoCount}{' '}
          {stats.photoCount === 1 ? 'photo' : 'photos'} · {formatBytes(stats.totalBytes)}
          {stats.unreadCount > 0 ? ` · ${stats.unreadCount} unread` : ''}
        </div>
      </div>

      {/* INBOX TAB */}
      {activeTab === 'inbox' && (
        <div className="mt-6">
          {/* Filters & Search Toolbar */}
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-zinc-100 p-1">
              {(
                [
                  {id: 'all', label: 'All'},
                  {id: 'video', label: 'Videos'},
                  {id: 'image', label: 'Photos'},
                  {id: 'unread', label: 'Unread'},
                  {id: 'starred', label: 'Starred'},
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setFilter(item.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    filter === item.id
                      ? 'bg-white text-zinc-900 shadow-xs'
                      : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2.5">
              <div className="relative flex-1 md:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search sender or filename..."
                  className="h-9 w-full rounded-lg border border-zinc-200 bg-white pl-9 pr-3 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-blue-600 focus:outline-none"
                />
              </div>

              {stats.unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => void handleMarkAllRead()}
                  className="h-9 rounded-lg border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-700 hover:bg-zinc-50 whitespace-nowrap shrink-0"
                >
                  Mark all read
                </button>
              )}

              <div className="flex items-center rounded-lg border border-zinc-200 bg-white p-0.5 shrink-0">
                <button
                  type="button"
                  aria-label="Grid view"
                  onClick={() => setViewMode('grid')}
                  className={`inline-flex h-8 w-8 items-center justify-center rounded-md transition-colors ${
                    viewMode === 'grid' ? 'bg-zinc-100 text-zinc-900' : 'text-zinc-500 hover:text-zinc-800'
                  }`}
                >
                  <LayoutGrid className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  aria-label="List view"
                  onClick={() => setViewMode('list')}
                  className={`inline-flex h-8 w-8 items-center justify-center rounded-md transition-colors ${
                    viewMode === 'list' ? 'bg-zinc-100 text-zinc-900' : 'text-zinc-500 hover:text-zinc-800'
                  }`}
                >
                  <List className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Content States */}
          {loading ? (
            <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="h-64 rounded-2xl border border-zinc-200 bg-white p-4"
                />
              ))}
            </div>
          ) : filteredUploads.length === 0 ? (
            <div className="mt-8 rounded-2xl border border-zinc-200 bg-white px-6 py-16 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-zinc-100 text-zinc-600">
                <Link2 className="h-5 w-5" />
              </div>
              <h2 className="mt-4 text-lg font-semibold text-zinc-900">
                {uploads.length === 0
                  ? 'Waiting for your first upload'
                  : 'No uploads match this filter'}
              </h2>
              <p className="mx-auto mt-1.5 max-w-md text-sm text-zinc-600">
                {uploads.length === 0
                  ? 'Copy your upload link above and send it to someone. Any photo or video they drop will show up right here.'
                  : 'Try clearing your search or switching back to All.'}
              </p>
              {uploads.length === 0 && (
                <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => void copyShareUrl('default')}
                    className="inline-flex h-10 items-center gap-2 rounded-lg bg-blue-600 px-4 text-xs font-medium text-white hover:bg-blue-700 whitespace-nowrap"
                  >
                    <Copy className="h-4 w-4" />
                    Copy Share Link
                  </button>
                  <button
                    type="button"
                    onClick={() => onPreviewDrop('default')}
                    className="inline-flex h-10 items-center gap-2 rounded-lg border border-zinc-200 bg-white px-4 text-xs font-medium text-zinc-700 hover:bg-zinc-50 whitespace-nowrap"
                  >
                    Send a Test File
                  </button>
                </div>
              )}
            </div>
          ) : viewMode === 'grid' ? (
            <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {filteredUploads.map((item) => {
                const streamUrl = getMediaStreamUrl(item.id, token, false);
                const downloadUrl = getMediaStreamUrl(item.id, token, true);
                return (
                  <article
                    key={item.id}
                    className="group flex flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white transition-colors hover:border-zinc-300"
                  >
                    <button
                      type="button"
                      onClick={() => void handleOpenUpload(item)}
                      className="relative aspect-[16/10] w-full overflow-hidden bg-zinc-950 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600"
                    >
                      {item.mediaType === 'video' ? (
                        <>
                          <video
                            src={streamUrl}
                            muted
                            playsInline
                            preload="metadata"
                            className="h-full w-full object-cover opacity-90 transition-transform duration-200 group-hover:scale-[1.02]"
                          />
                          <div className="absolute inset-0 flex items-center justify-center bg-black/20">
                            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white/90 text-zinc-900 shadow-sm">
                              <Play className="h-4 w-4 fill-zinc-900 ml-0.5" />
                            </span>
                          </div>
                        </>
                      ) : (
                        <img
                          src={streamUrl}
                          alt={item.originalName}
                          referrerPolicy="no-referrer"
                          loading="lazy"
                          className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                        />
                      )}
                    </button>

                    <div className="flex flex-1 flex-col justify-between p-4">
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => void handleOpenUpload(item)}
                            className="min-w-0 text-left"
                          >
                            <h3 className="truncate text-sm font-semibold text-zinc-900 hover:text-blue-600">
                              {item.originalName}
                            </h3>
                          </button>
                          {!item.seen && (
                            <span className="text-xs font-semibold text-blue-600 shrink-0">
                              New
                            </span>
                          )}
                        </div>

                        <p className="mt-1 text-xs text-zinc-500 tabular-nums">
                          {item.senderName} · {item.mediaType === 'video' ? 'Video' : 'Photo'} ·{' '}
                          {formatBytes(item.sizeBytes)} · {formatRelativeTime(item.createdAt)}
                        </p>

                        {item.senderNote && (
                          <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-zinc-700">
                            &ldquo;{item.senderNote}&rdquo;
                          </p>
                        )}
                      </div>

                      <div className="mt-4 flex items-center justify-between border-t border-zinc-100 pt-3">
                        <span className="truncate text-xs text-zinc-400">
                          {item.dropTitle}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleToggleStar(item)}
                            aria-label={item.starred ? 'Remove star' : 'Star upload'}
                            className={`inline-flex h-8 w-8 items-center justify-center rounded-md transition-colors ${
                              item.starred
                                ? 'text-amber-500 hover:bg-amber-50'
                                : 'text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700'
                            }`}
                          >
                            <Star className={`h-4 w-4 ${item.starred ? 'fill-amber-400' : ''}`} />
                          </button>
                          <a
                            href={downloadUrl}
                            download={item.originalName}
                            aria-label={`Download ${item.originalName}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900"
                          >
                            <Download className="h-4 w-4" />
                          </a>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="mt-6 overflow-x-auto rounded-2xl border border-zinc-200 bg-white">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-zinc-200 text-xs font-medium text-zinc-500">
                  <tr>
                    <th className="px-4 py-3">File</th>
                    <th className="px-4 py-3">Sender</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3 text-right">Size</th>
                    <th className="px-4 py-3 text-right">Received</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {filteredUploads.map((item) => {
                    const downloadUrl = getMediaStreamUrl(item.id, token, true);
                    return (
                      <tr key={item.id} className="hover:bg-zinc-50/80">
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => void handleOpenUpload(item)}
                            className="flex items-center gap-2.5 text-left font-medium text-zinc-900 hover:text-blue-600"
                          >
                            {item.mediaType === 'video' ? (
                              <Film className="h-4 w-4 text-zinc-500 shrink-0" />
                            ) : (
                              <ImageIcon className="h-4 w-4 text-zinc-500 shrink-0" />
                            )}
                            <span className="max-w-xs truncate">{item.originalName}</span>
                            {!item.seen && (
                              <span className="text-xs font-semibold text-blue-600">New</span>
                            )}
                          </button>
                        </td>
                        <td className="px-4 py-3 text-zinc-700">{item.senderName}</td>
                        <td className="px-4 py-3 text-zinc-500">
                          {item.mediaType === 'video' ? 'Video' : 'Photo'}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs text-zinc-600 tabular-nums">
                          {formatBytes(item.sizeBytes)}
                        </td>
                        <td className="px-4 py-3 text-right text-xs text-zinc-500 tabular-nums">
                          {formatRelativeTime(item.createdAt)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleToggleStar(item)}
                              aria-label={item.starred ? 'Remove star' : 'Star upload'}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-zinc-400 hover:bg-zinc-100 hover:text-amber-500"
                            >
                              <Star
                                className={`h-4 w-4 ${
                                  item.starred ? 'fill-amber-400 text-amber-500' : ''
                                }`}
                              />
                            </button>
                            <a
                              href={downloadUrl}
                              download={item.originalName}
                              aria-label={`Download ${item.originalName}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
                            >
                              <Download className="h-4 w-4" />
                            </a>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* DROP LINKS TAB */}
      {activeTab === 'links' && (
        <div className="mt-6 grid gap-8 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <form
              onSubmit={handleCreateLink}
              className="rounded-2xl border border-zinc-200 bg-white p-6"
            >
              <h2 className="text-base font-semibold text-zinc-900">Create a custom drop link</h2>
              <p className="mt-1 text-xs leading-relaxed text-zinc-500">
                Make dedicated upload links for specific people, events, or projects so incoming files stay organized.
              </p>

              <div className="mt-5 space-y-4">
                <div>
                  <label htmlFor="link-title" className="block text-xs font-medium text-zinc-700">
                    Link title
                  </label>
                  <input
                    id="link-title"
                    type="text"
                    required
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="e.g. Saturday Party Clips"
                    maxLength={80}
                    className="mt-1.5 w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-900 focus:border-blue-600 focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="link-desc" className="block text-xs font-medium text-zinc-700">
                    Instructions for sender (optional)
                  </label>
                  <textarea
                    id="link-desc"
                    rows={3}
                    value={newDesc}
                    onChange={(e) => setNewDesc(e.target.value)}
                    placeholder="Drop your best vertical videos or photos here..."
                    maxLength={240}
                    className="mt-1.5 w-full resize-none rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-900 focus:border-blue-600 focus:bg-white focus:outline-none"
                  />
                </div>

                {linkError && (
                  <p className="text-xs text-red-600" role="alert">
                    {linkError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={creatingLink}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
                >
                  <Plus className="h-4 w-4" />
                  {creatingLink ? 'Creating...' : 'Create Drop Link'}
                </button>
              </div>
            </form>
          </div>

          <div className="space-y-3 lg:col-span-7">
            {links.map((link) => {
              const url = getShareUrl(link.slug);
              return (
                <div
                  key={link.id}
                  className="flex flex-col justify-between gap-4 rounded-2xl border border-zinc-200 bg-white p-5 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2.5">
                      <h3 className="truncate text-sm font-semibold text-zinc-900">{link.title}</h3>
                      <span className="text-xs text-zinc-400 tabular-nums shrink-0">
                        · {link.active ? 'Active' : 'Paused'} · {link.uploadCount || 0} uploads
                      </span>
                    </div>
                    <p className="mt-1 truncate font-mono text-xs text-zinc-500">{url}</p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void copyShareUrl(link.slug)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-700 hover:bg-zinc-50 whitespace-nowrap"
                    >
                      {copiedSlug === link.slug ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          Copy
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => onPreviewDrop(link.slug)}
                      aria-label={`Open ${link.title}`}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleToggleLinkActive(link)}
                      aria-label={link.active ? 'Pause link' : 'Resume link'}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50"
                    >
                      {link.active ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    </button>

                    {link.id !== 'default' && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteLink(link)}
                        aria-label={`Delete ${link.title}`}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-500 hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* SETTINGS TAB */}
      {activeTab === 'settings' && (
        <div className="mt-6 max-w-xl">
          <form
            onSubmit={handleSaveSettings}
            className="space-y-5 rounded-2xl border border-zinc-200 bg-white p-6"
          >
            <div>
              <h2 className="text-base font-semibold text-zinc-900">Inbox & Delivery Settings</h2>
              <p className="mt-1 text-xs text-zinc-500">
                Customize how your upload page addresses you and optionally trigger instant alerts when new files arrive.
              </p>
            </div>

            <div>
              <label htmlFor="settings-name" className="block text-xs font-medium text-zinc-700">
                Display name shown to senders
              </label>
              <input
                id="settings-name"
                type="text"
                value={settingsName}
                onChange={(e) => setSettingsName(e.target.value)}
                maxLength={40}
                className="mt-1.5 w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-2 text-sm text-zinc-900 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="settings-webhook" className="block text-xs font-medium text-zinc-700">
                Notification webhook URL (optional)
              </label>
              <input
                id="settings-webhook"
                type="url"
                value={settingsWebhook}
                onChange={(e) => setSettingsWebhook(e.target.value)}
                placeholder="https://discord.com/api/webhooks/... or Slack / ntfy URL"
                className="mt-1.5 w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
              <p className="mt-1 text-xs text-zinc-500">
                Whenever someone uploads a photo or video, Easy File Transfer sends a notification payload here automatically.
              </p>
            </div>

            <div>
              <label htmlFor="settings-passcode" className="block text-xs font-medium text-zinc-700">
                Change owner passcode (leave blank to keep current)
              </label>
              <input
                id="settings-passcode"
                type="password"
                minLength={4}
                value={newPasscode}
                onChange={(e) => setNewPasscode(e.target.value)}
                placeholder="Enter new 4+ character passcode"
                className="mt-1.5 w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
            </div>

            {settingsFeedback && (
              <p className="text-xs font-medium text-zinc-700" role="status">
                {settingsFeedback}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-100 pt-4">
              <button
                type="button"
                onClick={onLockInbox}
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-zinc-200 bg-white px-4 text-xs font-medium text-zinc-700 hover:bg-zinc-50 whitespace-nowrap"
              >
                <Lock className="h-3.5 w-3.5" />
                Lock Inbox on This Device
              </button>

              <button
                type="submit"
                disabled={savingSettings}
                className="inline-flex h-10 items-center rounded-lg bg-blue-600 px-5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
              >
                {savingSettings ? 'Saving...' : 'Save Settings'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Lightbox Viewer */}
      {selectedUpload && (
        <MediaLightbox
          upload={selectedUpload}
          token={token}
          hasPrev={selectedIndex > 0}
          hasNext={selectedIndex < filteredUploads.length - 1}
          onPrev={() => {
            if (selectedIndex > 0) {
              void handleOpenUpload(filteredUploads[selectedIndex - 1]);
            }
          }}
          onNext={() => {
            if (selectedIndex < filteredUploads.length - 1) {
              void handleOpenUpload(filteredUploads[selectedIndex + 1]);
            }
          }}
          onClose={() => setSelectedUploadId(null)}
          onToggleStar={(u) => void handleToggleStar(u)}
          onDelete={(u) => void handleDeleteUpload(u)}
        />
      )}
    </div>
  );
};
