const fs = require('fs');
const path = require('path');

let webpush = null;
try {
  webpush = require('web-push');
} catch {
  webpush = null;
}

const DEFAULT_BRANCH = 'main';
const SUBS_FILE_PATH = 'data/subscriptions.json';
const DEFAULT_SUBJECT = 'mailto:notif@pencatat-gerakan-janin.local';

function getGitHubConfig() {
  const token = process.env.GITHUB_TOKEN?.trim();
  const owner = process.env.GITHUB_OWNER?.trim();
  const repo = process.env.GITHUB_REPO?.trim();
  const branch = process.env.GITHUB_BRANCH?.trim() || DEFAULT_BRANCH;

  if (token && owner && repo) {
    return { enabled: true, token, owner, repo, branch, filePath: SUBS_FILE_PATH };
  }
  return { enabled: false, filePath: SUBS_FILE_PATH };
}

function getVapidConfig() {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim() || '';
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim() || '';
  const subject = process.env.VAPID_SUBJECT?.trim() || DEFAULT_SUBJECT;
  return {
    configured: Boolean(webpush && publicKey && privateKey),
    publicKey,
    privateKey,
    subject,
  };
}

function githubHeaders(token) {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'pencatat-gerakan-janin',
    'Content-Type': 'application/json',
  };
}

async function readSubsFromGitHub(cfg) {
  const encodedPath = cfg.filePath.split('/').map(encodeURIComponent).join('/');
  const url = `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/contents/${encodedPath}?ref=${encodeURIComponent(cfg.branch)}`;

  const res = await fetch(url, {
    headers: githubHeaders(cfg.token),
    cache: 'no-store',
  });
  if (res.status === 404) {
    return { subs: [], sha: null };
  }
  if (!res.ok) {
    throw new Error(`GitHub read subs failed (${res.status})`);
  }

  const data = await res.json();
  const decoded = Buffer.from(data.content || '', 'base64').toString('utf8').trim();
  let subs = [];
  if (decoded) {
    const parsed = JSON.parse(decoded);
    if (Array.isArray(parsed)) subs = parsed;
  }
  return { subs, sha: data.sha || null };
}

async function writeSubsToGitHub(cfg, subs, sha, message) {
  const encodedPath = cfg.filePath.split('/').map(encodeURIComponent).join('/');
  const url = `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/contents/${encodedPath}`;

  const body = {
    message,
    content: Buffer.from(JSON.stringify(subs, null, 2) + '\n', 'utf8').toString('base64'),
    branch: cfg.branch,
  };
  if (sha) body.sha = sha;

  const res = await fetch(url, {
    method: 'PUT',
    headers: githubHeaders(cfg.token),
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = new Error(`GitHub write subs failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
}

function readSubsFromLocal(filePath) {
  const fullPath = path.join(process.cwd(), filePath);
  if (!fs.existsSync(fullPath)) return { subs: [], sha: null };
  const raw = fs.readFileSync(fullPath, 'utf8').trim();
  if (!raw) return { subs: [], sha: null };
  const parsed = JSON.parse(raw);
  return { subs: Array.isArray(parsed) ? parsed : [], sha: null };
}

function writeSubsToLocal(filePath, subs) {
  const fullPath = path.join(process.cwd(), filePath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, JSON.stringify(subs, null, 2) + '\n', 'utf8');
}

async function readSubs(cfg) {
  return cfg.enabled ? readSubsFromGitHub(cfg) : readSubsFromLocal(cfg.filePath);
}

async function mutateSubs(cfg, mutator, message) {
  if (!cfg.enabled) {
    const { subs } = readSubsFromLocal(cfg.filePath);
    const nextSubs = mutator(subs);
    writeSubsToLocal(cfg.filePath, nextSubs);
    return nextSubs;
  }

  for (let attempt = 0; attempt < 2; attempt++) {
    const { subs, sha } = await readSubsFromGitHub(cfg);
    const nextSubs = mutator(subs);
    try {
      await writeSubsToGitHub(cfg, nextSubs, sha, message);
      return nextSubs;
    } catch (err) {
      if (err.status === 409 && attempt === 0) continue;
      throw err;
    }
  }
}

function isValidSubscription(sub) {
  return Boolean(
    sub &&
      typeof sub === 'object' &&
      typeof sub.endpoint === 'string' &&
      sub.endpoint.startsWith('https://') &&
      sub.keys &&
      typeof sub.keys.p256dh === 'string' &&
      typeof sub.keys.auth === 'string'
  );
}

async function sendPushPayload(subscription, payloadObj) {
  const vapid = getVapidConfig();
  if (!vapid.configured) return { sent: false, reason: 'not-configured' };

  webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
  await webpush.sendNotification(subscription, JSON.stringify(payloadObj), {
    TTL: 60 * 60,
    urgency: 'high',
  });
  return { sent: true };
}

async function sendMovementPush({ babyName = '', item, excludeEndpoint = '' }) {
  const vapid = getVapidConfig();
  if (!vapid.configured || !item) {
    return { sent: 0, skipped: true };
  }

  try {
    const cfg = getGitHubConfig();
    const { subs } = await readSubs(cfg);
    if (!subs.length) return { sent: 0 };

    webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);

    const namePart = babyName ? babyName : 'Janin';
    const intensityLabel = item.intensity
      ? item.intensity.charAt(0).toUpperCase() + item.intensity.slice(1)
      : 'Sedang';
    const notePart = item.note ? ` · ${item.note}` : '';
    const payload = JSON.stringify({
      title: `Gerakan Baru ${namePart}`,
      body: `Pukul ${item.time} · ${item.count} gerakan (${intensityLabel})${notePart}`,
      url: '/',
      tag: `movement-${item.date}`,
    });

    const targets = subs.filter(
      (s) => isValidSubscription(s) && (!excludeEndpoint || s.endpoint !== excludeEndpoint)
    );
    if (!targets.length) return { sent: 0 };

    const expiredEndpoints = new Set();
    let sentCount = 0;

    await Promise.all(
      targets.map(async (sub) => {
        try {
          await webpush.sendNotification(sub, payload, {
            TTL: 60 * 60,
            urgency: 'high',
          });
          sentCount++;
        } catch (err) {
          if (err && (err.statusCode === 404 || err.statusCode === 410)) {
            expiredEndpoints.add(sub.endpoint);
          } else {
            console.error('[api/push] Send failed:', err.statusCode || err.message);
          }
        }
      })
    );

    // Bersihkan langganan perangkat yang sudah kadaluarsa
    if (expiredEndpoints.size > 0) {
      await mutateSubs(
        cfg,
        (current) => current.filter((s) => !expiredEndpoints.has(s.endpoint)),
        'Bersihkan langganan notifikasi kadaluarsa [skip ci]'
      ).catch(() => {});
    }

    return { sent: sentCount };
  } catch (err) {
    console.error('[api/push] Broadcast error:', err.message);
    return { sent: 0, error: err.message };
  }
}

async function parseJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string' && req.body.trim()) return JSON.parse(req.body);
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 50_000) reject(new Error('Payload terlalu besar'));
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Format JSON tidak valid'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.end(JSON.stringify(payload));
}

async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.setHeader('Allow', 'GET, POST, OPTIONS');
    res.end();
    return;
  }

  const vapid = getVapidConfig();
  const cfg = getGitHubConfig();

  try {
    if (req.method === 'GET') {
      const urlObj = new URL(req.url, 'http://localhost');
      const action = (req.query?.action || urlObj.searchParams.get('action') || '').trim();

      // Helper sekali pakai untuk membuat kunci VAPID tanpa perlu terminal lokal
      if (action === 'generate-keys') {
        if (!webpush) {
          return sendJson(res, 500, { error: 'Package web-push belum terpasang.' });
        }
        if (vapid.configured) {
          return sendJson(res, 403, {
            error: 'Kunci VAPID sudah terpasang di Vercel. Hapus terlebih dahulu jika ingin membuat ulang.',
          });
        }
        const keys = webpush.generateVAPIDKeys();
        return sendJson(res, 200, {
          petunjuk: 'Salin kedua nilai berikut ke Vercel -> Settings -> Environment Variables, lalu Redeploy.',
          VAPID_PUBLIC_KEY: keys.publicKey,
          VAPID_PRIVATE_KEY: keys.privateKey,
        });
      }

      return sendJson(res, 200, {
        configured: vapid.configured,
        publicKey: vapid.configured ? vapid.publicKey : null,
      });
    }

    if (req.method === 'POST') {
      if (!vapid.configured) {
        return sendJson(res, 503, {
          error: 'Notifikasi belum dikonfigurasi. Tambahkan VAPID_PUBLIC_KEY dan VAPID_PRIVATE_KEY di Vercel.',
        });
      }

      const body = await parseJsonBody(req);
      const action = typeof body.action === 'string' ? body.action.trim() : '';

      if (action === 'subscribe') {
        const sub = body.subscription;
        if (!isValidSubscription(sub)) {
          return sendJson(res, 400, { error: 'Data langganan notifikasi tidak valid.' });
        }
        const cleanSub = {
          endpoint: sub.endpoint,
          keys: {
            p256dh: sub.keys.p256dh,
            auth: sub.keys.auth,
          },
          createdAt: new Date().toISOString(),
        };

        await mutateSubs(
          cfg,
          (subs) => [cleanSub, ...subs.filter((s) => s.endpoint !== cleanSub.endpoint)],
          'Aktifkan notifikasi perangkat [skip ci]'
        );

        return sendJson(res, 200, { ok: true, subscribed: true });
      }

      if (action === 'unsubscribe') {
        const endpoint = typeof body.endpoint === 'string' ? body.endpoint.trim() : '';
        if (!endpoint) {
          return sendJson(res, 400, { error: 'Endpoint wajib diisi.' });
        }
        await mutateSubs(
          cfg,
          (subs) => subs.filter((s) => s.endpoint !== endpoint),
          'Nonaktifkan notifikasi perangkat [skip ci]'
        );
        return sendJson(res, 200, { ok: true, subscribed: false });
      }

      if (action === 'test') {
        const sub = body.subscription;
        if (!isValidSubscription(sub)) {
          return sendJson(res, 400, { error: 'Data perangkat tidak valid.' });
        }
        await sendPushPayload(sub, {
          title: 'Notifikasi Aktif',
          body: 'Perangkat ini siap menerima notifikasi setiap ada catatan gerakan baru.',
          url: '/',
          tag: 'test-notif',
        });
        return sendJson(res, 200, { ok: true, sent: true });
      }

      return sendJson(res, 400, { error: 'Action tidak dikenali.' });
    }

    res.setHeader('Allow', 'GET, POST, OPTIONS');
    return sendJson(res, 405, { error: 'Method tidak didukung.' });
  } catch (err) {
    console.error('[api/push] Error:', err);
    return sendJson(res, 500, {
      error: 'Gagal memproses notifikasi.',
      detail: err.message,
    });
  }
}

handler.sendMovementPush = sendMovementPush;
module.exports = handler;
