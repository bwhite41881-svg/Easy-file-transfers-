export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const exp = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, exp);
  const decimals = exp === 0 ? 0 : value >= 100 ? 0 : 1;
  return `${value.toFixed(decimals)} ${units[exp]}`;
}

export function formatRelativeTime(isoDate: string): string {
  const date = new Date(isoDate);
  const diffMs = Date.now() - date.getTime();
  if (Number.isNaN(diffMs)) return '';
  const diffSec = Math.floor(diffMs / 1000);
  if (diffSec < 45) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return date.toLocaleDateString(undefined, {month: 'short', day: 'numeric'});
}

export function formatFullDate(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function getShareUrl(slug: string): string {
  const {protocol, host} = window.location;
  const publicHost = host.startsWith('ais-dev-')
    ? `ais-pre-${host.slice('ais-dev-'.length)}`
    : host;
  const origin = `${protocol}//${publicHost}`;
  if (!slug || slug === 'default') {
    return `${origin}/`;
  }
  return `${origin}/?drop=${encodeURIComponent(slug)}`;
}

export function getMediaStreamUrl(id: string, token: string, download = false): string {
  const params = new URLSearchParams({token});
  if (download) params.set('download', '1');
  return `/api/media/${encodeURIComponent(id)}?${params.toString()}`;
}
