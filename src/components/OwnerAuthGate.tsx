import React, {useState} from 'react';
import {ArrowLeft, KeyRound, Lock, ShieldCheck} from 'lucide-react';

interface OwnerAuthGateProps {
  isClaimed: boolean;
  initialOwnerName: string;
  onAuthenticated: (token: string, ownerName: string) => void;
  onBackToUpload: () => void;
}

export const OwnerAuthGate: React.FC<OwnerAuthGateProps> = ({
  isClaimed,
  initialOwnerName,
  onAuthenticated,
  onBackToUpload,
}) => {
  const [passcode, setPasscode] = useState('');
  const [ownerName, setOwnerName] = useState(
    initialOwnerName && initialOwnerName !== 'Me' ? initialOwnerName : '',
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (passcode.trim().length < 4) {
      setError('Passcode must be at least 4 characters.');
      return;
    }

    setLoading(true);
    try {
      const endpoint = isClaimed ? '/api/owner/unlock' : '/api/owner/setup';
      const payload = isClaimed
        ? {passcode: passcode.trim()}
        : {passcode: passcode.trim(), ownerName: ownerName.trim() || 'Me'};

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        token?: string;
        ownerName?: string;
        error?: string;
      };
      if (!res.ok || !data.token) {
        setError(data.error || 'Unable to verify passcode.');
        return;
      }
      onAuthenticated(data.token, data.ownerName || 'Me');
    } catch {
      setError('Connection error. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-md px-6 py-16 md:py-24">
      <button
        type="button"
        onClick={onBackToUpload}
        className="mb-8 inline-flex items-center gap-2 text-sm font-medium text-zinc-600 transition-colors hover:text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded-md px-1 py-0.5"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to upload page
      </button>

      <div className="rounded-2xl border border-zinc-200 bg-white p-8">
        <div className="mb-6 flex h-11 w-11 items-center justify-center rounded-xl bg-zinc-100 text-zinc-900">
          {isClaimed ? <Lock className="h-5 w-5" /> : <ShieldCheck className="h-5 w-5 text-blue-600" />}
        </div>

        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 text-balance">
          {isClaimed ? 'Unlock your media inbox' : 'Claim your private inbox'}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-zinc-600">
          {isClaimed
            ? 'Enter your owner passcode to view, play, and download photos and videos sent to you.'
            : 'Set a quick passcode so only you can view incoming photos and videos. Anyone with your link can still upload without signing in.'}
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          {!isClaimed && (
            <div>
              <label
                htmlFor="owner-name"
                className="block text-sm font-medium text-zinc-800"
              >
                Your name or handle (shown to senders)
              </label>
              <input
                id="owner-name"
                type="text"
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                placeholder="e.g. Jordan"
                maxLength={40}
                className="mt-1.5 w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15"
              />
            </div>
          )}

          <div>
            <label
              htmlFor="owner-passcode"
              className="block text-sm font-medium text-zinc-800"
            >
              {isClaimed ? 'Owner passcode' : 'Create owner passcode (4+ characters)'}
            </label>
            <div className="relative mt-1.5">
              <input
                id="owner-passcode"
                type="password"
                autoFocus
                required
                minLength={4}
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder={isClaimed ? 'Enter passcode' : 'Choose a passcode'}
                className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 pr-10 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15"
              />
              <KeyRound className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
            </div>
          </div>

          {error && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700" role="alert">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 whitespace-nowrap"
          >
            {loading
              ? 'Verifying...'
              : isClaimed
                ? 'Unlock Inbox'
                : 'Create Inbox & Get Share Link'}
          </button>
        </form>
      </div>
    </div>
  );
};
