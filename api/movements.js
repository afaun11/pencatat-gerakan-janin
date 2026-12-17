const fs = require('fs');
const path = require('path');
const pushApi = require('./push');

const DEFAULT_BRANCH = 'main';
const DEFAULT_FILE_PATH = 'data/movements.json';
const VALID_INTENSITIES = new Set(['lembut', 'sedang', 'kuat']);
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

function getGitHubConfig() {
  const token = process.env.GITHUB_TOKEN?.trim();
  const owner = process.env.GITHUB_OWNER?.trim();
  const repo = process.env.GITHUB_REPO?.trim();
  const branch = process.env.GITHUB_BRANCH?.trim() || DEFAULT_BRANCH;
  const filePath = process.env.GITHUB_FILE_PATH?.trim() || DEFAULT_FILE_PATH;

  if (token && owner && repo) {
    return { enabled: true, token, owner, repo, branch, filePath };
  }
  return { enabled: false, filePath };
}

function getLocalFilePath(filePath) {
  return path.join(process.cwd(), filePath || DEFAULT_FILE_PATH);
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

function parseStoredPayload(rawText) {
  const trimmed = (rawText || '').trim();
  if (!trimmed) {
    return { babyName: '', items: [] };
  }
  const parsed = JSON.parse(trimmed);
  if (Array.isArray(parsed)) {
    return { babyName: '', items: parsed };
  }
  if (parsed && typeof parsed === 'object') {
    return {
      babyName: typeof parsed.babyName === 'string' ? parsed.babyName.trim().slice(0, 40) : '',
      items: Array.isArray(parsed.items) ? parsed.items : [],
    };
  }
  return { babyName: '', items: [] };
}

function serializeStoredPayload(store) {
  return JSON.stringify(
    {
      babyName: store.babyName || '',
      items: Array.isArray(store.items) ? store.items : [],
    },
    null,
    2
  ) + '\n';
}

async function readFromGitHub(cfg, ifNoneMatch = '') {
  const encodedPath = cfg.filePath.split('/').map(encodeURIComponent).join('/');
  const url = `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/contents/${encodedPath}?ref=${encodeURIComponent(cfg.branch)}`;

  const headers = githubHeaders(cfg.token);
  if (ifNoneMatch) {
    headers['If-None-Match'] = ifNoneMatch;
  }

  const res = await fetch(url, {
    headers,
    cache: 'no-store',
  });
  if (res.status === 304) {
    return { notModified: true, babyName: '', items: [], sha: null, etag: ifNoneMatch };
  }
  if (res.status === 404) {
    return { notModified: false, babyName: '', items: [], sha: null, etag: null };
  }
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`GitHub read failed (${res.status}): ${errText}`);
  }

  const data = await res.json();
  const etag = res.headers.get('etag') || (data.sha ? `"${data.sha}"` : null);
  const decoded = Buffer.from(data.content || '', 'base64').toString('utf8');
  const { babyName, items } = parseStoredPayload(decoded);
  return { notModified: false, babyName, items, sha: data.sha || null, etag };
}

async function writeToGitHub(cfg, store, sha, commitMessage) {
  const encodedPath = cfg.filePath.split('/').map(encodeURIComponent).join('/');
  const url = `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/contents/${encodedPath}`;

  const body = {
    message: commitMessage,
    content: Buffer.from(serializeStoredPayload(store), 'utf8').toString('base64'),
    branch: cfg.branch,
  };
  if (sha) {
    body.sha = sha;
  }

  const res = await fetch(url, {
    method: 'PUT',
    headers: githubHeaders(cfg.token),
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text();
    const err = new Error(`GitHub write failed (${res.status}): ${errText}`);
    err.status = res.status;
    throw err;
  }

  return res.json();
}

function readFromLocal(filePath, ifNoneMatch = '') {
  const fullPath = getLocalFilePath(filePath);
  if (!fs.existsSync(fullPath)) {
    return { notModified: false, babyName: '', items: [], sha: null, etag: '"empty"' };
  }
  const stat = fs.statSync(fullPath);
  const etag = `"local-${stat.mtimeMs}-${stat.size}"`;
  if (ifNoneMatch && ifNoneMatch === etag) {
    return { notModified: true, babyName: '', items: [], sha: null, etag };
  }
  const raw = fs.readFileSync(fullPath, 'utf8');
  const { babyName, items } = parseStoredPayload(raw);
  return { notModified: false, babyName, items, sha: null, etag };
}

function writeToLocal(filePath, store) {
  const fullPath = getLocalFilePath(filePath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, serializeStoredPayload(store), 'utf8');
}

async function readMovements(cfg, ifNoneMatch = '') {
  if (cfg.enabled) {
    return readFromGitHub(cfg, ifNoneMatch);
  }
  return readFromLocal(cfg.filePath, ifNoneMatch);
}

async function mutateStore(cfg, mutator, commitMessage) {
  if (!cfg.enabled) {
    const { babyName, items } = readFromLocal(cfg.filePath);
    const { nextStore, result } = mutator({ babyName, items });
    writeToLocal(cfg.filePath, nextStore);
    return result;
  }

  // Retry once on 409 conflict in case of concurrent GitHub commits
  for (let attempt = 0; attempt < 2; attempt++) {
    const { babyName, items, sha } = await readFromGitHub(cfg);
    const { nextStore, result } = mutator({ babyName, items });
    try {
      await writeToGitHub(cfg, nextStore, sha, commitMessage);
      return result;
    } catch (err) {
      if (err.status === 409 && attempt === 0) {
        continue;
      }
      throw err;
    }
  }
}

function sortMovementsDesc(items) {
  return [...items].sort((a, b) => {
    const keyA = `${a.date || ''}T${a.time || '00:00'}`;
    const keyB = `${b.date || ''}T${b.time || '00:00'}`;
    if (keyA !== keyB) return keyB.localeCompare(keyA);
    return (b.createdAt || '').localeCompare(a.createdAt || '');
  });
}

async function parseJsonBody(req) {
  if (req.body && typeof req.body === 'object') {
    return req.body;
  }
  if (typeof req.body === 'string' && req.body.trim()) {
    return JSON.parse(req.body);
  }
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 100_000) {
        reject(new Error('Payload terlalu besar'));
      }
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

function generateId() {
  const rand = Math.random().toString(36).slice(2, 8);
  return `m_${Date.now()}_${rand}`;
}

function getSheetsWebhookUrl() {
  const url = process.env.GOOGLE_SHEETS_WEBHOOK_URL?.trim();
  return url || null;
}

async function notifyGoogleSheets(webhookUrl, payload) {
  if (!webhookUrl) return { synced: false, skipped: true };
  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      redirect: 'follow',
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout
        ? AbortSignal.timeout(8000)
        : undefined,
    });
    if (!res.ok) {
      const text = await res.text();
      console.error(`[api/movements] Google Sheets HTTP ${res.status}:`, text.slice(0, 200));
      return { synced: false, error: `HTTP ${res.status}` };
    }
    return { synced: true };
  } catch (err) {
    console.error('[api/movements] Google Sheets sync error:', err.message);
    return { synced: false, error: err.message };
  }
}

module.exports = async function handler(req, res) {
  // Handle CORS preflight if needed
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.setHeader('Allow', 'GET, POST, DELETE, OPTIONS');
    res.end();
    return;
  }

  const cfg = getGitHubConfig();
  const storageMode = cfg.enabled ? 'github' : 'local';
  const sheetsWebhookUrl = getSheetsWebhookUrl();
  const sheetsEnabled = Boolean(sheetsWebhookUrl);

  try {
    if (req.method === 'GET') {
      const ifNoneMatch = (req.headers['if-none-match'] || '').trim();
      const result = await readMovements(cfg, ifNoneMatch);
      if (result.notModified) {
        res.statusCode = 304;
        res.setHeader('Cache-Control', 'no-store, max-age=0');
        if (result.etag) res.setHeader('ETag', result.etag);
        res.end();
        return;
      }
      if (result.etag) {
        res.setHeader('ETag', result.etag);
      }
      return sendJson(res, 200, {
        storage: storageMode,
        repo: cfg.enabled ? `${cfg.owner}/${cfg.repo}` : null,
        sheetsEnabled,
        babyName: result.babyName || '',
        items: sortMovementsDesc(result.items),
      });
    }

    if (req.method === 'POST') {
      const body = await parseJsonBody(req);

      // Endpoint ubah nama janin
      if (body.action === 'set-profile') {
        const babyName = typeof body.babyName === 'string'
          ? body.babyName.trim().slice(0, 40)
          : '';
        await mutateStore(
          cfg,
          (store) => ({
            nextStore: { ...store, babyName },
            result: babyName,
          }),
          babyName
            ? `Perbarui nama janin: ${babyName} [skip ci]`
            : `Hapus nama janin [skip ci]`
        );
        return sendJson(res, 200, {
          storage: storageMode,
          sheetsEnabled,
          babyName,
        });
      }

      // Endpoint sinkronisasi seluruh riwayat yang sudah ada ke Google Sheets
      if (body.action === 'sync-sheets') {
        if (!sheetsWebhookUrl) {
          return sendJson(res, 400, {
            error: 'GOOGLE_SHEETS_WEBHOOK_URL belum diatur di environment variables Vercel.',
          });
        }
        const { items } = await readMovements(cfg);
        const sheetResult = await notifyGoogleSheets(sheetsWebhookUrl, {
          action: 'sync',
          items: sortMovementsDesc(items),
        });
        if (!sheetResult.synced) {
          return sendJson(res, 502, {
            error: 'Gagal menyinkronkan ke Google Sheets.',
            detail: sheetResult.error,
          });
        }
        return sendJson(res, 200, {
          storage: storageMode,
          sheetsEnabled,
          sheetSynced: true,
          count: items.length,
        });
      }

      const date = typeof body.date === 'string' ? body.date.trim() : '';
      const time = typeof body.time === 'string' ? body.time.trim() : '';
      const count = Number.parseInt(body.count ?? 1, 10);
      const intensity = typeof body.intensity === 'string' && VALID_INTENSITIES.has(body.intensity)
        ? body.intensity
        : 'sedang';
      const note = typeof body.note === 'string' ? body.note.trim().slice(0, 200) : '';

      if (!DATE_REGEX.test(date)) {
        return sendJson(res, 400, { error: 'Tanggal tidak valid. Gunakan format YYYY-MM-DD.' });
      }
      if (!TIME_REGEX.test(time)) {
        return sendJson(res, 400, { error: 'Jam tidak valid. Gunakan format HH:MM (24 jam).' });
      }
      if (!Number.isInteger(count) || count < 1 || count > 99) {
        return sendJson(res, 400, { error: 'Jumlah gerakan harus antara 1 sampai 99.' });
      }
      if (!note) {
        return sendJson(res, 400, { error: 'Catatan wajib diisi.' });
      }

      const clientId = typeof body.id === 'string' && /^m_\d+_[a-z0-9]{4,12}$/.test(body.id.trim())
        ? body.id.trim()
        : generateId();

      const newItem = {
        id: clientId,
        date,
        time,
        count,
        intensity,
        note,
        createdAt: new Date().toISOString(),
      };

      const senderEndpoint = typeof body.senderEndpoint === 'string' ? body.senderEndpoint.trim() : '';
      let currentBabyName = '';

      const [saved, sheetResult] = await Promise.all([
        mutateStore(
          cfg,
          (store) => {
            currentBabyName = store.babyName || '';
            return {
              nextStore: { ...store, items: [newItem, ...store.items] },
              result: newItem,
            };
          },
          `Catat gerakan janin: ${date} ${time} (${count}x) [skip ci]`
        ),
        notifyGoogleSheets(sheetsWebhookUrl, {
          action: 'add',
          item: newItem,
        }),
      ]);

      // Kirim Web Push ke perangkat lain yang mengaktifkan notifikasi
      const pushResult = await pushApi.sendMovementPush({
        babyName: currentBabyName,
        item: saved,
        excludeEndpoint: senderEndpoint,
      });

      return sendJson(res, 201, {
        storage: storageMode,
        sheetsEnabled,
        sheetSynced: sheetResult.synced,
        pushSent: pushResult.sent || 0,
        item: saved,
      });
    }

    if (req.method === 'DELETE') {
      const urlObj = new URL(req.url, 'http://localhost');
      const id = (req.query?.id || urlObj.searchParams.get('id') || '').trim();

      if (!id) {
        return sendJson(res, 400, { error: 'Parameter id wajib diisi.' });
      }

      let found = false;
      const [, sheetResult] = await Promise.all([
        mutateStore(
          cfg,
          (store) => {
            const filtered = store.items.filter((item) => item.id !== id);
            found = filtered.length !== store.items.length;
            return { nextStore: { ...store, items: filtered }, result: found };
          },
          `Hapus catatan gerakan janin: ${id} [skip ci]`
        ),
        notifyGoogleSheets(sheetsWebhookUrl, {
          action: 'delete',
          id,
        }),
      ]);

      if (!found) {
        return sendJson(res, 404, { error: 'Catatan tidak ditemukan.' });
      }

      return sendJson(res, 200, {
        storage: storageMode,
        sheetsEnabled,
        sheetSynced: sheetResult.synced,
        deletedId: id,
      });
    }

    res.setHeader('Allow', 'GET, POST, DELETE, OPTIONS');
    return sendJson(res, 405, { error: 'Method tidak didukung.' });
  } catch (err) {
    console.error('[api/movements] Error:', err);
    return sendJson(res, 500, {
      error: 'Gagal memproses data. Periksa konfigurasi GitHub di environment variables.',
      detail: err.message,
    });
  }
};
