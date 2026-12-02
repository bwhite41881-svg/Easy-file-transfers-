import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import type {NextFunction, Request, Response} from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import type {DropLink, MediaType, UploadRecord} from './src/types.ts';

dotenv.config();

if (!process.env.DISABLE_HMR) {
  process.env.DISABLE_HMR = 'true';
}

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(process.cwd(), 'data');
const FILES_DIR = path.join(DATA_DIR, 'files');
const STORE_PATH = path.join(DATA_DIR, 'store.json');
const MAX_FILE_SIZE_BYTES = 1024 * 1024 * 1024; // 1 GB per file

fs.mkdirSync(FILES_DIR, {recursive: true});

interface StoreData {
  sessionSecret: string;
  salt: string;
  ownerPasscodeHash: string | null;
  ownerName: string;
  webhookUrl: string;
  dropLinks: DropLink[];
  uploads: UploadRecord[];
}

function createInitialStore(): StoreData {
  return {
    sessionSecret: crypto.randomBytes(32).toString('hex'),
    salt: crypto.randomBytes(16).toString('hex'),
    ownerPasscodeHash: null,
    ownerName: 'Me',
    webhookUrl: '',
    dropLinks: [
      {
        id: 'default',
        slug: 'default',
        title: 'Send me a photo or video',
        description:
          'Drop your video clips or pictures here and they will land straight in my private inbox.',
        active: true,
        createdAt: new Date().toISOString(),
      },
    ],
    uploads: [],
  };
}

function loadStore(): StoreData {
  if (!fs.existsSync(STORE_PATH)) {
    const initial = createInitialStore();
    fs.writeFileSync(STORE_PATH, JSON.stringify(initial, null, 2), 'utf8');
    return initial;
  }
  try {
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoreData>;
    const defaults = createInitialStore();
    return {
      sessionSecret: parsed.sessionSecret || defaults.sessionSecret,
      salt: parsed.salt || defaults.salt,
      ownerPasscodeHash: parsed.ownerPasscodeHash ?? null,
      ownerName: parsed.ownerName || 'Me',
      webhookUrl: parsed.webhookUrl || '',
      dropLinks:
        Array.isArray(parsed.dropLinks) && parsed.dropLinks.length > 0
          ? parsed.dropLinks
          : defaults.dropLinks,
      uploads: Array.isArray(parsed.uploads) ? parsed.uploads : [],
    };
  } catch {
    const fallback = createInitialStore();
    fs.writeFileSync(STORE_PATH, JSON.stringify(fallback, null, 2), 'utf8');
    return fallback;
  }
}

let store: StoreData = loadStore();

function saveStore(): void {
  const tempPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tempPath, STORE_PATH);
}

function hashPasscode(passcode: string, salt: string): string {
  return crypto.scryptSync(passcode, salt, 64).toString('hex');
}

function signOwnerToken(): string {
  const issuedAt = Date.now().toString();
  const sig = crypto
    .createHmac('sha256', store.sessionSecret)
    .update(`owner:${issuedAt}`)
    .digest('hex');
  return `${issuedAt}.${sig}`;
}

function verifyOwnerToken(token: string | undefined): boolean {
  if (!token || !store.ownerPasscodeHash) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [issuedAt, providedSig] = parts;
  if (!issuedAt || !providedSig) return false;
  const expectedSig = crypto
    .createHmac('sha256', store.sessionSecret)
    .update(`owner:${issuedAt}`)
    .digest('hex');
  try {
    const a = Buffer.from(providedSig, 'hex');
    const b = Buffer.from(expectedSig, 'hex');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

function extractToken(req: Request): string | undefined {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const queryToken = req.query.token;
  if (typeof queryToken === 'string' && queryToken.length > 0) {
    return queryToken;
  }
  return undefined;
}

function requireOwner(req: Request, res: Response, next: NextFunction): void {
  const token = extractToken(req);
  if (!verifyOwnerToken(token)) {
    res.status(401).json({error: 'Owner authentication required.'});
    return;
  }
  next();
}

const IMAGE_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.gif',
  '.webp',
  '.avif',
  '.heic',
  '.heif',
  '.bmp',
  '.svg',
]);

const VIDEO_EXTENSIONS = new Set([
  '.mp4',
  '.mov',
  '.webm',
  '.m4v',
  '.mkv',
  '.avi',
  '.3gp',
  '.ogv',
]);

function inferMediaInfo(
  originalName: string,
  mimeType: string,
): {mediaType: MediaType; safeMime: string} | null {
  const ext = path.extname(originalName).toLowerCase();
  const normalizedMime = (mimeType || '').toLowerCase();

  if (normalizedMime.startsWith('image/') || IMAGE_EXTENSIONS.has(ext)) {
    let safeMime = normalizedMime.startsWith('image/') ? normalizedMime : 'image/jpeg';
    if (ext === '.heic') safeMime = 'image/heic';
    if (ext === '.heif') safeMime = 'image/heif';
    if (ext === '.png') safeMime = 'image/png';
    if (ext === '.webp') safeMime = 'image/webp';
    return {mediaType: 'image', safeMime};
  }

  if (normalizedMime.startsWith('video/') || VIDEO_EXTENSIONS.has(ext)) {
    let safeMime = normalizedMime.startsWith('video/') ? normalizedMime : 'video/mp4';
    if (ext === '.mov') safeMime = 'video/quicktime';
    if (ext === '.webm') safeMime = 'video/webm';
    if (ext === '.mp4' || ext === '.m4v') safeMime = 'video/mp4';
    return {mediaType: 'video', safeMime};
  }

  return null;
}

function sanitizeSlug(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, FILES_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase().replace(/[^a-z0-9.]/g, '');
    const id = crypto.randomUUID();
    cb(null, `${id}${ext}`);
  },
});

const uploadMiddleware = multer({
  storage,
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
    files: 10,
  },
  fileFilter: (_req, file, cb) => {
    const info = inferMediaInfo(file.originalname, file.mimetype);
    if (!info) {
      cb(new Error(`Unsupported file type "${file.originalname}". Only photos and videos are accepted.`));
      return;
    }
    cb(null, true);
  },
});

// Connected SSE owner clients
const sseClients = new Set<Response>();

function broadcastToOwners(event: string, data: unknown): void {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(payload);
    } catch {
      sseClients.delete(client);
    }
  }
}

async function notifyWebhook(uploads: UploadRecord[]): Promise<void> {
  const url = store.webhookUrl.trim();
  if (!url) return;
  try {
    const first = uploads[0];
    const sender = first.senderName || 'Someone';
    const summary =
      uploads.length === 1
        ? `${sender} sent a ${first.mediaType} (${first.originalName})`
        : `${sender} sent ${uploads.length} files via Easy File Transfer`;
    const noteLine = first.senderNote ? `\nNote: "${first.senderNote}"` : '';
    const appUrl = process.env.APP_URL || '';
    const inboxHint = appUrl ? `\nOpen Inbox: ${appUrl.replace(/\/$/, '')}/?view=inbox` : '';
    const text = `${summary}${noteLine}${inboxHint}`;

    await fetch(url, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        text,
        content: text,
        sender,
        count: uploads.length,
        files: uploads.map((u) => ({
          id: u.id,
          name: u.originalName,
          type: u.mediaType,
          sizeBytes: u.sizeBytes,
        })),
      }),
    });
  } catch {
    // Non-blocking webhook notification
  }
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({limit: '1mb'}));

  // Public status check
  app.get('/api/status', (req, res) => {
    const token = extractToken(req);
    res.json({
      isClaimed: Boolean(store.ownerPasscodeHash),
      ownerName: store.ownerName,
      isOwner: verifyOwnerToken(token),
    });
  });

  // First-time owner claim
  app.post('/api/owner/setup', (req, res) => {
    if (store.ownerPasscodeHash) {
      res.status(409).json({error: 'Inbox passcode is already configured. Please unlock instead.'});
      return;
    }
    const {passcode, ownerName} = req.body as {passcode?: string; ownerName?: string};
    if (!passcode || typeof passcode !== 'string' || passcode.trim().length < 4) {
      res.status(400).json({error: 'Passcode must be at least 4 characters.'});
      return;
    }
    store.ownerPasscodeHash = hashPasscode(passcode.trim(), store.salt);
    if (ownerName && typeof ownerName === 'string' && ownerName.trim().length > 0) {
      store.ownerName = ownerName.trim().slice(0, 40);
    }
    saveStore();
    const token = signOwnerToken();
    res.json({token, ownerName: store.ownerName});
  });

  // Owner unlock
  app.post('/api/owner/unlock', (req, res) => {
    if (!store.ownerPasscodeHash) {
      res.status(400).json({error: 'Inbox has not been claimed yet.'});
      return;
    }
    const {passcode} = req.body as {passcode?: string};
    if (!passcode || typeof passcode !== 'string') {
      res.status(400).json({error: 'Passcode is required.'});
      return;
    }
    const candidate = hashPasscode(passcode.trim(), store.salt);
    const a = Buffer.from(candidate, 'hex');
    const b = Buffer.from(store.ownerPasscodeHash, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      res.status(401).json({error: 'Incorrect passcode.'});
      return;
    }
    const token = signOwnerToken();
    res.json({token, ownerName: store.ownerName});
  });

  // Public drop link info
  app.get('/api/drop/:slug', (req, res) => {
    const slug = (req.params.slug || 'default').toLowerCase();
    const link = store.dropLinks.find((l) => l.slug.toLowerCase() === slug);
    if (!link) {
      res.status(404).json({error: 'This upload link does not exist.'});
      return;
    }
    res.json({
      slug: link.slug,
      title: link.title,
      description: link.description,
      ownerName: store.ownerName,
      active: link.active,
      maxFileSizeMb: 1024,
    });
  });

  // Public upload endpoint (supports multiple photos/videos)
  app.post('/api/upload', (req, res) => {
    uploadMiddleware.array('files', 10)(req, res, (err) => {
      if (err) {
        const message =
          err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE'
            ? 'A file exceeds the 1 GB upload limit.'
            : err.message || 'Upload failed.';
        res.status(400).json({error: message});
        return;
      }

      const files = (req.files as Express.Multer.File[] | undefined) || [];
      if (files.length === 0) {
        res.status(400).json({error: 'Please select at least one photo or video to send.'});
        return;
      }

      const body = req.body as {dropSlug?: string; senderName?: string; senderNote?: string};
      const slug = (body.dropSlug || 'default').toLowerCase();
      const link = store.dropLinks.find((l) => l.slug.toLowerCase() === slug);

      if (!link || !link.active) {
        for (const f of files) {
          fs.unlink(f.path, () => {});
        }
        res.status(403).json({error: 'This upload link is paused or no longer active.'});
        return;
      }

      const senderName =
        typeof body.senderName === 'string' && body.senderName.trim().length > 0
          ? body.senderName.trim().slice(0, 60)
          : 'Anonymous';
      const senderNote =
        typeof body.senderNote === 'string' ? body.senderNote.trim().slice(0, 500) : '';

      const createdRecords: UploadRecord[] = files.map((file) => {
        const inferred = inferMediaInfo(file.originalname, file.mimetype);
        return {
          id: crypto.randomUUID(),
          dropSlug: link.slug,
          dropTitle: link.title,
          senderName,
          senderNote,
          originalName: file.originalname,
          storedName: file.filename,
          mimeType: inferred?.safeMime || file.mimetype || 'application/octet-stream',
          mediaType: inferred?.mediaType || 'image',
          sizeBytes: file.size,
          createdAt: new Date().toISOString(),
          seen: false,
          starred: false,
        };
      });

      store.uploads.unshift(...createdRecords);
      saveStore();

      broadcastToOwners('new-upload', {uploads: createdRecords});
      void notifyWebhook(createdRecords);

      res.status(201).json({
        uploads: createdRecords.map((u) => ({
          id: u.id,
          originalName: u.originalName,
          mediaType: u.mediaType,
          sizeBytes: u.sizeBytes,
          createdAt: u.createdAt,
        })),
      });
    });
  });

  // Owner SSE real-time stream
  app.get('/api/events', requireOwner, (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    res.write('event: connected\ndata: {"ok":true}\n\n');

    sseClients.add(res);
    const keepAlive = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(keepAlive);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAlive);
      sseClients.delete(res);
    });
  });

  // Owner uploads list
  app.get('/api/owner/uploads', requireOwner, (_req, res) => {
    const uploads = store.uploads;
    const stats = {
      totalCount: uploads.length,
      videoCount: uploads.filter((u) => u.mediaType === 'video').length,
      photoCount: uploads.filter((u) => u.mediaType === 'image').length,
      unreadCount: uploads.filter((u) => !u.seen).length,
      totalBytes: uploads.reduce((acc, u) => acc + u.sizeBytes, 0),
    };
    res.json({uploads, stats});
  });

  // Owner update upload (seen / starred)
  app.patch('/api/owner/uploads/:id', requireOwner, (req, res) => {
    const target = store.uploads.find((u) => u.id === req.params.id);
    if (!target) {
      res.status(404).json({error: 'Upload not found.'});
      return;
    }
    const {seen, starred} = req.body as {seen?: boolean; starred?: boolean};
    if (typeof seen === 'boolean') target.seen = seen;
    if (typeof starred === 'boolean') target.starred = starred;
    saveStore();
    res.json({upload: target});
  });

  // Mark all seen
  app.post('/api/owner/uploads/mark-all-seen', requireOwner, (_req, res) => {
    for (const u of store.uploads) {
      u.seen = true;
    }
    saveStore();
    res.json({ok: true});
  });

  // Delete upload
  app.delete('/api/owner/uploads/:id', requireOwner, (req, res) => {
    const index = store.uploads.findIndex((u) => u.id === req.params.id);
    if (index === -1) {
      res.status(404).json({error: 'Upload not found.'});
      return;
    }
    const [removed] = store.uploads.splice(index, 1);
    saveStore();
    const filePath = path.join(FILES_DIR, removed.storedName);
    fs.unlink(filePath, () => {});
    res.json({ok: true});
  });

  // Owner media streaming & download (supports HTTP Range for video scrubbing)
  app.get('/api/media/:id', requireOwner, (req, res) => {
    const record = store.uploads.find((u) => u.id === req.params.id);
    if (!record) {
      res.status(404).json({error: 'File not found.'});
      return;
    }
    const filePath = path.join(FILES_DIR, path.basename(record.storedName));
    if (!fs.existsSync(filePath)) {
      res.status(404).json({error: 'Media file is missing on disk.'});
      return;
    }

    const stat = fs.statSync(filePath);
    const fileSize = stat.size;
    const isDownload = req.query.download === '1';

    if (isDownload) {
      const safeName = record.originalName.replace(/["\r\n]/g, '_');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
      res.setHeader('Content-Type', record.mimeType);
      res.setHeader('Content-Length', fileSize);
      fs.createReadStream(filePath).pipe(res);
      return;
    }

    const range = req.headers.range;
    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
      if (Number.isNaN(start) || Number.isNaN(end) || start > end || end >= fileSize) {
        res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
        return;
      }
      const chunkSize = end - start + 1;
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunkSize,
        'Content-Type': record.mimeType,
      });
      fs.createReadStream(filePath, {start, end}).pipe(res);
    } else {
      res.writeHead(200, {
        'Content-Length': fileSize,
        'Content-Type': record.mimeType,
        'Accept-Ranges': 'bytes',
      });
      fs.createReadStream(filePath).pipe(res);
    }
  });

  // Owner drop links management
  app.get('/api/owner/links', requireOwner, (_req, res) => {
    const links = store.dropLinks.map((link) => ({
      ...link,
      uploadCount: store.uploads.filter((u) => u.dropSlug === link.slug).length,
    }));
    res.json({links});
  });

  app.post('/api/owner/links', requireOwner, (req, res) => {
    const {title, description, slug} = req.body as {
      title?: string;
      description?: string;
      slug?: string;
    };
    if (!title || typeof title !== 'string' || title.trim().length === 0) {
      res.status(400).json({error: 'Link title is required.'});
      return;
    }
    let cleanSlug = slug ? sanitizeSlug(slug) : sanitizeSlug(title);
    if (!cleanSlug) {
      cleanSlug = `drop-${crypto.randomBytes(3).toString('hex')}`;
    }
    if (store.dropLinks.some((l) => l.slug === cleanSlug)) {
      cleanSlug = `${cleanSlug}-${crypto.randomBytes(2).toString('hex')}`;
    }
    const newLink: DropLink = {
      id: crypto.randomUUID(),
      slug: cleanSlug,
      title: title.trim().slice(0, 80),
      description:
        typeof description === 'string' && description.trim().length > 0
          ? description.trim().slice(0, 240)
          : 'Drop your photos or videos here to send them directly to my inbox.',
      active: true,
      createdAt: new Date().toISOString(),
    };
    store.dropLinks.push(newLink);
    saveStore();
    res.status(201).json({link: {...newLink, uploadCount: 0}});
  });

  app.patch('/api/owner/links/:id', requireOwner, (req, res) => {
    const link = store.dropLinks.find((l) => l.id === req.params.id);
    if (!link) {
      res.status(404).json({error: 'Drop link not found.'});
      return;
    }
    const {title, description, active} = req.body as {
      title?: string;
      description?: string;
      active?: boolean;
    };
    if (typeof title === 'string' && title.trim()) {
      link.title = title.trim().slice(0, 80);
    }
    if (typeof description === 'string') {
      link.description = description.trim().slice(0, 240);
    }
    if (typeof active === 'boolean') {
      link.active = active;
    }
    saveStore();
    res.json({link});
  });

  app.delete('/api/owner/links/:id', requireOwner, (req, res) => {
    if (req.params.id === 'default') {
      res.status(400).json({error: 'The primary default link cannot be deleted.'});
      return;
    }
    const idx = store.dropLinks.findIndex((l) => l.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({error: 'Drop link not found.'});
      return;
    }
    store.dropLinks.splice(idx, 1);
    saveStore();
    res.json({ok: true});
  });

  // Owner settings
  app.get('/api/owner/settings', requireOwner, (_req, res) => {
    res.json({
      ownerName: store.ownerName,
      webhookUrl: store.webhookUrl,
    });
  });

  app.patch('/api/owner/settings', requireOwner, (req, res) => {
    const {ownerName, webhookUrl, newPasscode} = req.body as {
      ownerName?: string;
      webhookUrl?: string;
      newPasscode?: string;
    };
    if (typeof ownerName === 'string' && ownerName.trim().length > 0) {
      store.ownerName = ownerName.trim().slice(0, 40);
    }
    if (typeof webhookUrl === 'string') {
      const trimmed = webhookUrl.trim();
      if (trimmed && !/^https?:\/\//i.test(trimmed)) {
        res.status(400).json({error: 'Webhook URL must start with http:// or https://.'});
        return;
      }
      store.webhookUrl = trimmed;
    }
    if (typeof newPasscode === 'string' && newPasscode.trim().length > 0) {
      if (newPasscode.trim().length < 4) {
        res.status(400).json({error: 'New passcode must be at least 4 characters.'});
        return;
      }
      store.ownerPasscodeHash = hashPasscode(newPasscode.trim(), store.salt);
    }
    saveStore();
    res.json({
      ownerName: store.ownerName,
      webhookUrl: store.webhookUrl,
    });
  });

  // Check whether the shared ais-pre-* URL is published/live (vs Google Frontend 404)
  app.get('/api/owner/share-check', requireOwner, async (req, res) => {
    const forwarded =
      typeof req.headers['x-forwarded-host'] === 'string'
        ? req.headers['x-forwarded-host']
        : '';
    const host = (forwarded || req.headers.host || '').toLowerCase();
    if (!host.startsWith('ais-dev-')) {
      res.json({published: true});
      return;
    }
    const shareOrigin = `https://ais-pre-${host.slice('ais-dev-'.length)}`;
    try {
      const probe = await fetch(`${shareOrigin}/`, {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(3000),
      });
      res.json({published: probe.status !== 404, shareOrigin});
    } catch {
      res.json({published: true, shareOrigin});
    }
  });

  app.set('trust proxy', true);

  // Vite dev middleware or static dist serving
  const distDir = path.resolve(process.cwd(), 'dist');
  const distIndex = path.join(distDir, 'index.html');
  if (!fs.existsSync(distIndex)) {
    const {build} = await import('vite');
    await build();
  }
  const staticDist = express.static(distDir);

  if (process.env.NODE_ENV !== 'production') {
    const {createServer: createViteServer} = await import('vite');

    // For shared preview links (ais-pre-*), serve the compiled dist bundle directly
    // so external browsers load fast without dev module waterfalls.
    app.use((req, res, next) => {
      const forwarded =
        typeof req.headers['x-forwarded-host'] === 'string'
          ? req.headers['x-forwarded-host']
          : '';
      const host = (forwarded || req.headers.host || '').toLowerCase();
      if (host.startsWith('ais-pre-') && fs.existsSync(distIndex)) {
        if (req.path.startsWith('/assets/')) {
          staticDist(req, res, () => {
            res.status(404).end();
          });
          return;
        }
        if (
          req.method === 'GET' &&
          !req.path.startsWith('/api/') &&
          !req.path.startsWith('/@') &&
          !req.path.startsWith('/src/') &&
          !req.path.startsWith('/node_modules/')
        ) {
          res.setHeader('Cache-Control', 'no-store');
          res.sendFile(distIndex);
          return;
        }
      }
      next();
    });

    // When HMR is disabled, serve a clean no-WebSocket /@vite/client shim so
    // Vite 8 middlewareMode does not attempt a wss://...:24678 connection that fails.
    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(`export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    decline() {},
    on() {},
    off() {},
    send() {},
  };
}
export function updateStyle(id, content) {
  let style = document.querySelector(\`style[data-vite-dev-id="\${id}"]\`);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('data-vite-dev-id', id);
    document.head.appendChild(style);
  }
  style.textContent = content;
}
export function removeStyle(id) {
  const style = document.querySelector(\`style[data-vite-dev-id="\${id}"]\`);
  if (style) style.remove();
}
export function injectQuery(url) {
  return url;
}
export class ErrorOverlay {}
`);
    });

    const vite = await createViteServer({
      server: {middlewareMode: true, allowedHosts: true, hmr: false, ws: false},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use('/assets', express.static(path.join(distDir, 'assets')), (_req, res) => {
      res.status(404).end();
    });
    app.use(express.static(distDir, {index: false}));
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      res.sendFile(distIndex);
    });
  }

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Easy File Transfer server running on http://0.0.0.0:${PORT}`);
  });
  httpServer.requestTimeout = 30 * 60 * 1000;
}

void startServer();
