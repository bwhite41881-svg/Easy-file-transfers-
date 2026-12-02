import {useCallback, useEffect, useState} from 'react';
import {DropUploadView} from './components/DropUploadView.tsx';
import {OwnerAuthGate} from './components/OwnerAuthGate.tsx';
import {type InboxSubTab, OwnerInboxView} from './components/OwnerInboxView.tsx';
import type {AppStatus} from './types.ts';
import {getShareUrl} from './utils/format.ts';

const TOKEN_STORAGE_KEY = 'dropreel_owner_token';

function readStoredToken(): string {
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

function writeStoredToken(token: string): void {
  try {
    if (token) {
      window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Storage unavailable in restricted browser context
  }
}

type RouteState =
  | {mode: 'drop'; slug: string}
  | {mode: 'inbox'; tab: InboxSubTab};

function parseLocation(): RouteState {
  const params = new URLSearchParams(window.location.search);
  const view = params.get('view');
  if (view === 'inbox') {
    const rawTab = params.get('tab');
    const tab: InboxSubTab =
      rawTab === 'links' || rawTab === 'settings' ? rawTab : 'inbox';
    return {mode: 'inbox', tab};
  }
  const drop = params.get('drop') || 'default';
  return {mode: 'drop', slug: drop};
}

export default function App() {
  const [route, setRoute] = useState<RouteState>(() => parseLocation());
  const [token, setToken] = useState<string>(() => readStoredToken());
  const [status, setStatus] = useState<AppStatus>({
    isClaimed: false,
    ownerName: 'Me',
    isOwner: false,
  });
  const [statusLoaded, setStatusLoaded] = useState(false);
  const [copiedHeaderLink, setCopiedHeaderLink] = useState(false);

  const refreshStatus = useCallback(async (activeToken: string) => {
    try {
      const res = await fetch('/api/status', {
        headers: activeToken ? {Authorization: `Bearer ${activeToken}`} : {},
      });
      if (res.ok) {
        const data = (await res.json()) as AppStatus;
        setStatus(data);
        if (activeToken && !data.isOwner) {
          writeStoredToken('');
          setToken('');
        }
      }
    } catch {
      // Ignore transient network errors on initial status check
    } finally {
      setStatusLoaded(true);
    }
  }, []);

  useEffect(() => {
    void refreshStatus(token);
  }, [refreshStatus, token]);

  useEffect(() => {
    const onPopState = () => {
      setRoute(parseLocation());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateToDrop = (slug = 'default') => {
    const nextUrl = slug === 'default' ? '/' : `/?drop=${encodeURIComponent(slug)}`;
    window.history.pushState({}, '', nextUrl);
    setRoute({mode: 'drop', slug});
    window.scrollTo({top: 0, behavior: 'smooth'});
  };

  const navigateToInbox = (tab: InboxSubTab = 'inbox') => {
    const params = new URLSearchParams({view: 'inbox'});
    if (tab !== 'inbox') params.set('tab', tab);
    window.history.pushState({}, '', `/?${params.toString()}`);
    setRoute({mode: 'inbox', tab});
    window.scrollTo({top: 0, behavior: 'smooth'});
  };

  const handleAuthenticated = (newToken: string, ownerName: string) => {
    writeStoredToken(newToken);
    setToken(newToken);
    setStatus({isClaimed: true, ownerName, isOwner: true});
  };

  const handleLockInbox = () => {
    writeStoredToken('');
    setToken('');
    setStatus((prev) => ({...prev, isOwner: false}));
  };

  const handleCopyHeaderLink = async () => {
    try {
      await navigator.clipboard.writeText(getShareUrl('default'));
      setCopiedHeaderLink(true);
      setTimeout(() => setCopiedHeaderLink(false), 2000);
    } catch {
      // Clipboard blocked
    }
  };

  const isInUnlockedInbox = route.mode === 'inbox' && status.isOwner && Boolean(token);

  return (
    <div className="min-h-screen flex flex-col bg-[#FAFAFA] text-zinc-900">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 border-b border-zinc-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-6 py-4">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => (isInUnlockedInbox ? navigateToInbox('inbox') : navigateToDrop('default'))}
            className="text-lg font-bold tracking-tight text-zinc-900 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded-md"
          >
            Easy File Transfer
          </button>

          {/* Zone 2: Clean single-line text navigation links */}
          {isInUnlockedInbox ? (
            <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-zinc-600">
              <button
                type="button"
                onClick={() => navigateToInbox('inbox')}
                className={`transition-colors hover:text-zinc-900 whitespace-nowrap shrink-0 ${
                  route.mode === 'inbox' && route.tab === 'inbox' ? 'text-zinc-900 underline underline-offset-4' : ''
                }`}
              >
                Inbox
              </button>
              <button
                type="button"
                onClick={() => navigateToInbox('links')}
                className={`transition-colors hover:text-zinc-900 whitespace-nowrap shrink-0 ${
                  route.mode === 'inbox' && route.tab === 'links' ? 'text-zinc-900 underline underline-offset-4' : ''
                }`}
              >
                Drop Links
              </button>
              <button
                type="button"
                onClick={() => navigateToInbox('settings')}
                className={`transition-colors hover:text-zinc-900 whitespace-nowrap shrink-0 ${
                  route.mode === 'inbox' && route.tab === 'settings' ? 'text-zinc-900 underline underline-offset-4' : ''
                }`}
              >
                Settings
              </button>
              <button
                type="button"
                onClick={() => navigateToDrop('default')}
                className="transition-colors hover:text-zinc-900 whitespace-nowrap shrink-0"
              >
                Send Page
              </button>
            </nav>
          ) : (
            <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-zinc-600">
              <a
                href="#how-it-works"
                onClick={(e) => {
                  if (route.mode !== 'drop') {
                    e.preventDefault();
                    navigateToDrop('default');
                  }
                }}
                className="transition-colors hover:text-zinc-900 whitespace-nowrap shrink-0"
              >
                How it works
              </a>
              <a
                href="#formats"
                onClick={(e) => {
                  if (route.mode !== 'drop') {
                    e.preventDefault();
                    navigateToDrop('default');
                  }
                }}
                className="transition-colors hover:text-zinc-900 whitespace-nowrap shrink-0"
              >
                Formats
              </a>
              <button
                type="button"
                onClick={() => navigateToInbox('links')}
                className="transition-colors hover:text-zinc-900 whitespace-nowrap shrink-0"
              >
                Custom Links
              </button>
            </nav>
          )}

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center shrink-0">
            {isInUnlockedInbox ? (
              <button
                type="button"
                onClick={() => void handleCopyHeaderLink()}
                className="rounded-lg bg-zinc-900 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-zinc-800 whitespace-nowrap shrink-0"
              >
                {copiedHeaderLink ? 'Link Copied' : 'Copy Share Link'}
              </button>
            ) : route.mode === 'inbox' ? (
              <button
                type="button"
                onClick={() => navigateToDrop('default')}
                className="rounded-lg border border-zinc-200 bg-white px-4 py-2 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-50 whitespace-nowrap shrink-0"
              >
                Back to Drop
              </button>
            ) : (
              <button
                type="button"
                onClick={() => navigateToInbox('inbox')}
                className="rounded-lg bg-zinc-900 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-zinc-800 whitespace-nowrap shrink-0"
              >
                Owner Inbox
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1">
        {route.mode === 'drop' ? (
          <DropUploadView
            dropSlug={route.slug}
            isOwner={status.isOwner}
            onOpenInbox={() => navigateToInbox('inbox')}
          />
        ) : !statusLoaded ? (
          <div className="mx-auto max-w-md px-6 py-24">
            <div className="h-64 rounded-2xl border border-zinc-200 bg-white" />
          </div>
        ) : status.isOwner && token ? (
          <OwnerInboxView
            token={token}
            activeTab={route.tab}
            onTabChange={(tab) => navigateToInbox(tab)}
            onPreviewDrop={(slug) => navigateToDrop(slug)}
            onLockInbox={handleLockInbox}
            onOwnerNameUpdated={(name) =>
              setStatus((prev) => ({...prev, ownerName: name}))
            }
          />
        ) : (
          <OwnerAuthGate
            isClaimed={status.isClaimed}
            initialOwnerName={status.ownerName}
            onAuthenticated={handleAuthenticated}
            onBackToUpload={() => navigateToDrop('default')}
          />
        )}
      </main>

      {/* Quiet Editorial Footer */}
      <footer className="border-t border-zinc-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-5 text-xs text-zinc-500">
          <span>Easy File Transfer · Private photo & video transfer</span>
          <button
            type="button"
            onClick={() => navigateToInbox('inbox')}
            className="text-zinc-600 hover:text-zinc-900 hover:underline underline-offset-4"
          >
            {status.isOwner ? 'Open Owner Inbox' : 'Owner Inbox'}
          </button>
        </div>
      </footer>
    </div>
  );
}
