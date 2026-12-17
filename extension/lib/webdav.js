const URL_ERROR = 'WebDAV 地址必须是完整的 HTTP(S) 目录或 JSON 文件地址，且不能包含用户名、密码、查询参数或片段。';
const MAX_TIMEOUT_MS = 2 ** 31 - 1;
const MAX_COLLECTION_DEPTH = 32;

/** Resolve the file URL used both for sync and for requesting host permissions. */
export function resolveWebDavUrl(rawUrl) {
  if (typeof rawUrl !== 'string') throw new Error(URL_ERROR);
  const input = rawUrl.trim();
  let url;
  try {
    url = new URL(input);
  } catch {
    throw new Error(URL_ERROR);
  }
  if (
    !/^https?:\/\//i.test(input) ||
    !['http:', 'https:'].includes(url.protocol) ||
    url.username || url.password ||
    /^https?:\/\/[^/?#]*@/i.test(input) ||
    input.includes('?') || input.includes('#')
  ) {
    throw new Error(URL_ERROR);
  }
  // Nutstore's service root is a mount point, not an application directory.
  // Keep explicit file URLs and existing custom directories at their old paths.
  if (url.hostname === 'dav.jianguoyun.com' && /^\/dav\/?$/.test(url.pathname)) {
    url.pathname = '/dav/SaveTab/';
  }
  if (!/\.json$/i.test(url.pathname)) {
    url.pathname += `${url.pathname.endsWith('/') ? '' : '/'}savetab.json`;
  }
  return url.href;
}

function basicAuthorization(username, password) {
  // btoa alone only handles Latin-1; TextEncoder is available in MV3 workers.
  const bytes = new TextEncoder().encode(`${username}:${password}`);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `Basic ${btoa(binary)}`;
}

function validatedState(value, validate, label) {
  try {
    const state = validate(value);
    if (!state || typeof state !== 'object' || Array.isArray(state)) throw new Error();
    return state;
  } catch {
    // Validator errors may include private data. Only expose our own messages.
    throw new Error(`${label}数据格式或版本无效，已停止同步，请检查数据。`);
  }
}

function httpError(status, method) {
  switch (status) {
    case 401:
      return new Error('WebDAV 认证失败（HTTP 401），请检查用户名和密码。');
    case 403:
      return new Error('WebDAV 权限不足（HTTP 403），请检查文件和目录的读写权限。');
    case 409:
      return new Error('WebDAV 同步空间无法写入（HTTP 409），请检查服务器地址和读写权限后重试。');
    case 404:
      return new Error('WebDAV 同步空间不可用（HTTP 404），请检查服务器地址和读写权限后重试。');
    default:
      return new Error(`WebDAV ${{ GET: '下载', PUT: '上传', MKCOL: '准备同步目录' }[method]}失败（HTTP ${status}），请检查服务器配置后重试。`);
  }
}

function isUsableEtag(value, allowUnquoted) {
  // Nutstore returns its opaque entity tag without the quotes required by
  // RFC 9110. It is still a single opaque token and works as an If-Match
  // value, so accept that provider-compatible form while rejecting weak,
  // wildcard, comma-separated and whitespace-containing values.
  return /^"[\x21\x23-\x7e\x80-\xff]*"$/.test(value) || (
    allowUnquoted && /^[!#$%&'+\-.^_`|~0-9A-Za-z]+$/.test(value)
  );
}

async function request(url, init, fetchImpl, timeoutMs) {
  const controller = new AbortController();
  let timedOut = false;
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
      reject(new Error());
    }, timeoutMs);
  });
  try {
    return await Promise.race([
      (async () => {
        const response = await fetchImpl(url, {
          ...init,
          cache: 'no-store',
          credentials: 'omit',
          redirect: 'error',
          signal: controller.signal,
        });
        const result = {
          status: response.status,
          etag: response.headers.get('ETag'),
          text: null,
        };
        if (init.method === 'GET' && response.status === 200) {
          // Keep body consumption inside the deadline, not just fetch().
          result.text = await response.text();
        } else {
          // Write and error bodies are not needed and can be arbitrarily large.
          await response.body?.cancel();
        }
        return result;
      })(),
      deadline,
    ]);
  } catch {
    // Never propagate fetch messages, URLs, response text or credential causes.
    throw new Error(timedOut
      ? 'WebDAV 请求超时，请检查网络或稍后重试。'
      : '无法连接 WebDAV 服务器，请检查网络、地址和站点权限。');
  } finally {
    clearTimeout(timer);
  }
}

async function prepareDirectory(fileUrl, headers, fetchImpl, timeoutMs) {
  async function create(directory, depth) {
    if (directory.pathname === '/' || depth >= MAX_COLLECTION_DEPTH) {
      throw new Error('WebDAV 无法自动准备同步目录，请检查服务器地址、目录层级和读写权限。');
    }
    const init = { method: 'MKCOL', headers };
    let result = await request(directory.href, init, fetchImpl, timeoutMs);
    if (result.status === 404 || result.status === 409) {
      // MKCOL does not create missing ancestors. Only walk upward when needed,
      // and never attempt to create the origin root or follow a redirect.
      await create(new URL('../', directory), depth + 1);
      result = await request(directory.href, init, fetchImpl, timeoutMs);
    }
    // 405 may mean another device created this collection. The caller must
    // reread the file and use a conditional write to determine if it is usable.
    if ((result.status < 200 || result.status >= 300) && result.status !== 405) {
      throw httpError(result.status, 'MKCOL');
    }
  }
  await create(new URL('.', fileUrl), 0);
}

/**
 * Synchronize using conditional writes only. A missing file uploads local state
 * directly, preparing missing parent directories on demand. validate returns
 * normalized state or throws; merge must be pure.
 * maxRetries counts additional GET/PUT attempts after a PUT precondition fails.
 * The returned ETag belongs to the PUT response and is null if it was omitted.
 */
export async function syncWebDav(config, localState, {
  merge,
  validate,
  fetchImpl = globalThis.fetch,
  maxRetries = 3,
  timeoutMs = 12000,
} = {}) {
  if (!config || typeof config !== 'object') throw new Error('WebDAV 配置无效。');
  const url = resolveWebDavUrl(config.url);
  const nutstore = new URL(url).hostname === 'dav.jianguoyun.com';
  const username = config.username ?? '';
  const password = config.password ?? '';
  if (
    typeof username !== 'string' || typeof password !== 'string' ||
    typeof merge !== 'function' || typeof validate !== 'function' || typeof fetchImpl !== 'function' ||
    !Number.isSafeInteger(maxRetries) || maxRetries < 0 ||
    !Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > MAX_TIMEOUT_MS
  ) {
    throw new Error('WebDAV 配置、合并或校验函数、请求参数无效。');
  }
  const local = validatedState(localState, validate, '本地');
  const headers = { Authorization: basicAuthorization(username, password), Accept: 'application/json' };
  let preparedDirectory = false;
  let conflicts = 0;

  for (;;) {
    const downloaded = await request(url, { method: 'GET', headers }, fetchImpl, timeoutMs);
    let remote = null;
    let condition;
    const missingFile = downloaded.status === 404 || (nutstore && downloaded.status === 409);
    if (missingFile) {
      condition = { 'If-None-Match': '*' };
    } else if (downloaded.status === 200) {
      let parsed;
      try {
        parsed = JSON.parse(downloaded.text);
      } catch {
        throw new Error('WebDAV 远端文件不是有效的 JSON，已停止同步，请先修复远端文件。');
      }
      remote = validatedState(parsed, validate, '远端');
      // Accept standard quoted tags and Nutstore's unquoted opaque tokens.
      if (!isUsableEtag(downloaded.etag ?? '', nutstore)) {
        throw new Error('WebDAV 服务器未提供可用于并发保护的 ETag，无法安全同步，请检查服务器配置。');
      }
      condition = { 'If-Match': downloaded.etag };
    } else {
      throw httpError(downloaded.status, 'GET');
    }

    let merged;
    try {
      // Always remerge the original local snapshot with the latest remote data.
      merged = remote === null ? local : merge(local, remote);
    } catch {
      throw new Error('合并本地与远端数据失败，已停止同步，请检查数据。');
    }
    const state = validatedState(merged, validate, '合并后的');
    let body;
    try {
      body = JSON.stringify(state);
    } catch {
      throw new Error('合并后的数据无法转换为 JSON，已停止同步，请检查数据。');
    }
    const uploaded = await request(url, {
      method: 'PUT',
      headers: { ...headers, ...condition, 'Content-Type': 'application/json; charset=utf-8' },
      body,
    }, fetchImpl, timeoutMs);
    if (missingFile && [404, 409].includes(uploaded.status) && !preparedDirectory) {
      preparedDirectory = true;
      await prepareDirectory(url, headers, fetchImpl, timeoutMs);
      // Another device may have initialized the file during directory setup.
      // Restart from GET/validate/merge instead of retrying the previous body.
      continue;
    }
    if (uploaded.status === 412) {
      if (conflicts === maxRetries) {
        throw new Error('WebDAV 同步冲突，已达到重试次数，请稍后重试。');
      }
      conflicts += 1;
      continue;
    }
    if (uploaded.status < 200 || uploaded.status >= 300) throw httpError(uploaded.status, 'PUT');
    return { state, etag: uploaded.etag };
  }
}
