import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import { resolveWebDavUrl, syncWebDav } from '../extension/lib/webdav.js';

// Deliberately independent of the model module being built in parallel.
const localState = Object.freeze({
  schemaVersion: 1,
  records: Object.freeze(['local']),
});

function validate(value) {
  if (
    value === null ||
    typeof value !== 'object' ||
    value.schemaVersion !== 1 ||
    !Array.isArray(value.records) ||
    value.records.some((record) => typeof record !== 'string')
  ) {
    throw new Error('Invalid test schema');
  }
  return value;
}

function merge(local, remote) {
  return {
    schemaVersion: 1,
    records: [...new Set([...local.records, ...(remote?.records ?? [])])].sort(),
  };
}

function options(overrides = {}) {
  return { merge, validate, ...overrides };
}

function config(url, overrides = {}) {
  return { url, username: 'user', password: 'private-password', ...overrides };
}

async function serve(t, handler) {
  const requests = [];
  const errors = [];
  const server = createServer((request, response) => {
    const entry = {
      method: request.method,
      url: request.url,
      headers: request.headers,
      body: '',
    };
    requests.push(entry);
    void (async () => {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      entry.body = Buffer.concat(chunks).toString('utf8');
      await handler(entry, response, requests);
    })().catch((error) => {
      errors.push(error);
      if (!response.destroyed) response.writeHead(500).end();
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    const closed = new Promise((resolve) => server.close(resolve));
    server.closeAllConnections();
    await closed;
    assert.deepEqual(errors, [], 'The HTTP server handler must not fail');
  });
  return { url: `http://127.0.0.1:${server.address().port}`, requests };
}

function sendState(response, state, etag = '"version-1"') {
  const headers = { 'Content-Type': 'application/json' };
  if (etag !== null) headers.ETag = etag;
  response.writeHead(200, headers).end(JSON.stringify(state));
}

test('resolveWebDavUrl appends the filename to directories and preserves explicit JSON files', () => {
  const cases = [
    ['https://example.com', 'https://example.com/savetab.json'],
    ['https://example.com/dav', 'https://example.com/dav/savetab.json'],
    ['https://example.com/dav/', 'https://example.com/dav/savetab.json'],
    ['https://example.com/archive.v1', 'https://example.com/archive.v1/savetab.json'],
    ['https://example.com/custom.json', 'https://example.com/custom.json'],
    ['https://example.com/custom.JSON', 'https://example.com/custom.JSON'],
    ['https://example.com/folder.json/', 'https://example.com/folder.json/savetab.json'],
    ['http://localhost:8080/a%20b/', 'http://localhost:8080/a%20b/savetab.json'],
    ['  https://EXAMPLE.com/dav/  ', 'https://example.com/dav/savetab.json'],
  ];
  for (const [input, expected] of cases) {
    assert.equal(resolveWebDavUrl(input), expected, input);
  }
});

test('resolveWebDavUrl rejects unsafe or ambiguous URLs without echoing credentials', () => {
  for (const url of [
    undefined, null, 42, '', '   ', '/dav/', 'example.com/dav',
    'ftp://example.com/dav', 'file:///dav/', 'javascript:alert(1)',
    'https:example.com/dav',
    'https://user:private-password@example.com/dav/',
    'https://user@example.com/dav/', 'https://@example.com/dav/',
    'https://example.com/dav?token=private-password',
    'https://example.com/dav?', 'https://example.com/dav#private-password',
    'https://example.com/dav#',
  ]) {
    assert.throws(() => resolveWebDavUrl(url), (error) => {
      assert.match(error.message, /地址|URL/);
      assert.ok(!error.message.includes('private-password'));
      return true;
    });
  }
});

test('GET 404 creates a file with If-None-Match and UTF-8 Basic authentication', async (t) => {
  const expectedAuth = `Basic ${Buffer.from('用户:密碼🔐', 'utf8').toString('base64')}`;
  const { url, requests } = await serve(t, (request, response) => {
    assert.equal(request.url, '/dav/savetab.json');
    assert.equal(request.headers.authorization, expectedAuth);
    if (request.method === 'GET') {
      response.writeHead(404).end();
    } else {
      assert.equal(request.method, 'PUT');
      assert.equal(request.headers['if-none-match'], '*');
      assert.equal(request.headers['if-match'], undefined);
      assert.match(request.headers['content-type'], /^application\/json/i);
      assert.deepEqual(JSON.parse(request.body), localState);
      response.writeHead(201, { ETag: '"created"' }).end();
    }
  });
  const fetchCalls = [];
  const mergeCalls = [];
  const result = await syncWebDav(config(`${url}/dav`, { username: '用户', password: '密碼🔐' }), localState, options({
    merge(local, remote) {
      mergeCalls.push({ local, remote });
      return merge(local, remote);
    },
    fetchImpl(target, init) {
      fetchCalls.push({ target, init });
      return fetch(target, init);
    },
  }));
  assert.deepEqual(result, { state: localState, etag: '"created"' });
  assert.equal(mergeCalls.length, 0, 'A missing file has no remote state to merge');
  assert.deepEqual(requests.map((request) => request.method), ['GET', 'PUT']);
  for (const { target, init } of fetchCalls) {
    assert.equal(target, `${url}/dav/savetab.json`);
    assert.equal(init.cache, 'no-store');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.redirect, 'error');
    assert.ok(init.signal instanceof AbortSignal);
  }
});

test('existing JSON is validated and merged before an If-Match update', async (t) => {
  const remote = { schemaVersion: 1, records: ['remote'] };
  const merged = merge(localState, remote);
  const events = [];
  const { url, requests } = await serve(t, (request, response) => {
    if (request.method === 'GET') {
      sendState(response, remote);
    } else {
      assert.equal(request.headers['if-match'], '"version-1"');
      assert.equal(request.headers['if-none-match'], undefined);
      assert.deepEqual(JSON.parse(request.body), merged);
      response.writeHead(204, { ETag: '"version-2"' }).end();
    }
  });
  const result = await syncWebDav(config(`${url}/custom.json`), localState, options({
    validate(value) {
      events.push({ type: 'validate', value });
      return validate(value);
    },
    merge(local, downloaded) {
      assert.ok(events.some((event) => event.type === 'validate' && event.value === downloaded));
      events.push({ type: 'merge', value: downloaded });
      assert.deepEqual(downloaded, remote);
      return merge(local, downloaded);
    },
  }));
  assert.deepEqual(result, { state: merged, etag: '"version-2"' });
  assert.ok(requests.every((request) => request.url === '/custom.json'));
  assert.deepEqual(localState.records, ['local']);
});

test('a successful PUT without an ETag returns null instead of the stale GET ETag', async (t) => {
  const { url } = await serve(t, (request, response) => {
    if (request.method === 'GET') sendState(response, localState);
    else response.writeHead(204).end();
  });
  const result = await syncWebDav(config(url), localState, options());
  assert.deepEqual(result, { state: localState, etag: null });
});

for (const creating of [false, true]) {
  test(`PUT 412 rereads and preserves a newly added remote record after ${creating ? 'creation' : 'update'} races`, async (t) => {
    let getCount = 0;
    let putCount = 0;
    const before = { schemaVersion: 1, records: ['remote'] };
    const after = { schemaVersion: 1, records: ['remote', 'new-from-other-device'] };
    const { url, requests } = await serve(t, (request, response) => {
      if (request.method === 'GET') {
        getCount += 1;
        if (getCount === 1 && creating) response.writeHead(404).end();
        else sendState(response, getCount === 1 ? before : after, getCount === 1 ? '"old"' : '"raced"');
      } else {
        putCount += 1;
        if (putCount === 1) {
          assert.equal(request.headers[creating ? 'if-none-match' : 'if-match'], creating ? '*' : '"old"');
          response.writeHead(412).end();
        } else {
          assert.equal(request.headers['if-match'], '"raced"');
          assert.equal(request.headers['if-none-match'], undefined);
          assert.deepEqual(JSON.parse(request.body), merge(localState, after));
          response.writeHead(200, { ETag: '"saved"' }).end();
        }
      }
    });
    const result = await syncWebDav(config(url), localState, options());
    assert.deepEqual(result, { state: merge(localState, after), etag: '"saved"' });
    assert.deepEqual(requests.map((request) => request.method), ['GET', 'PUT', 'GET', 'PUT']);
  });
}

for (const maxRetries of [undefined, 0, 1]) {
  test(`repeated 412 responses stop after ${maxRetries ?? 3} retries`, async (t) => {
    const { url, requests } = await serve(t, (request, response) => {
      if (request.method === 'GET') sendState(response, localState);
      else response.writeHead(412).end();
    });
    const overrides = maxRetries === undefined ? {} : { maxRetries };
    await assert.rejects(syncWebDav(config(url), localState, options(overrides)), /冲突|重试/);
    const attempts = (maxRetries ?? 3) + 1;
    assert.equal(requests.filter((request) => request.method === 'GET').length, attempts);
    assert.equal(requests.filter((request) => request.method === 'PUT').length, attempts);
    assert.ok(requests.filter((request) => request.method === 'PUT').every((request) => request.headers['if-match'] === '"version-1"'));
  });
}

for (const [description, body] of [
  ['malformed JSON', '{"schemaVersion":1,'],
  ['an unsupported schema version', JSON.stringify({ schemaVersion: 2, records: [] })],
  ['a malformed schema', JSON.stringify({ schemaVersion: 1, records: 'invalid' })],
  ['a null document', 'null'],
]) {
  test(`does not merge or overwrite ${description}`, async (t) => {
    let mergeCalls = 0;
    const { url, requests } = await serve(t, (_request, response) => {
      response.writeHead(200, { ETag: '"bad-data"' }).end(body);
    });
    await assert.rejects(syncWebDav(config(url), localState, options({
      merge(local) {
        mergeCalls += 1;
        return local;
      },
    })), /JSON|格式|版本|数据/);
    assert.equal(mergeCalls, 0, 'Invalid remote data must never reach merge');
    assert.deepEqual(requests.map((request) => request.method), ['GET']);
    assert.deepEqual(localState.records, ['local']);
  });
}

test('a validator that explicitly returns false prevents an overwrite', async (t) => {
  const { url, requests } = await serve(t, (_request, response) => {
    sendState(response, { schemaVersion: 2, records: [] });
  });
  await assert.rejects(syncWebDav(config(url), localState, options({
    validate(value) {
      return value.schemaVersion === 1 ? value : false;
    },
  })), /格式|版本|数据/);
  assert.equal(requests.length, 1);
});

test('a corrupt reread after a 412 stops without a second PUT', async (t) => {
  const { url, requests } = await serve(t, (request, response, history) => {
    if (request.method === 'PUT') response.writeHead(412).end();
    else if (history.length === 1) sendState(response, localState);
    else response.writeHead(200, { ETag: '"corrupt"' }).end('not-json');
  });
  await assert.rejects(syncWebDav(config(url), localState, options()), /JSON|格式|数据/);
  assert.deepEqual(requests.map((request) => request.method), ['GET', 'PUT', 'GET']);
});

for (const etag of [null, 'W/"weak"', 'w/"weak"', '*', 'unquoted', '"one", "two"', '"has space"']) {
  test(`an existing file with ETag ${JSON.stringify(etag)} is never overwritten`, async (t) => {
    const { url, requests } = await serve(t, (_request, response) => {
      sendState(response, localState, etag);
    });
    await assert.rejects(syncWebDav(config(url), localState, options()), /ETag/);
    assert.deepEqual(requests.map((request) => request.method), ['GET']);
  });
}

test('an empty quoted strong ETag is usable as an If-Match condition', async (t) => {
  const { url } = await serve(t, (request, response) => {
    if (request.method === 'GET') sendState(response, localState, '""');
    else {
      assert.equal(request.headers['if-match'], '""');
      response.writeHead(204).end();
    }
  });
  assert.equal((await syncWebDav(config(url), localState, options())).etag, null);
});

for (const status of [401, 403]) {
  for (const phase of ['GET', 'PUT']) {
    test(`${phase} ${status} returns a clear Chinese error without credentials or response details`, async (t) => {
      const { url, requests } = await serve(t, (request, response) => {
        if (request.method === phase) response.writeHead(status, 'private-password').end('private-password');
        else sendState(response, localState);
      });
      await assert.rejects(syncWebDav(config(url), localState, options()), (error) => {
        assert.match(error.message, status === 401 ? /认证|用户名|密码/ : /权限|拒绝/);
        assert.ok(error.message.includes(String(status)));
        assert.ok(!error.message.includes('private-password'));
        return true;
      });
      assert.equal(requests.length, phase === 'GET' ? 1 : 2);
    });
  }
}

test('PUT 409 asks the user to precreate the remote directory without retrying', async (t) => {
  const { url, requests } = await serve(t, (request, response) => {
    response.writeHead(request.method === 'GET' ? 404 : 409).end();
  });
  await assert.rejects(syncWebDav(config(`${url}/missing/`), localState, options()), (error) => {
    assert.match(error.message, /409/);
    assert.match(error.message, /创建.*目录|目录.*创建/);
    return true;
  });
  assert.deepEqual(requests.map((request) => request.method), ['GET', 'PUT']);
});

for (const phase of ['GET headers', 'GET body', 'PUT headers']) {
  test(`the request deadline aborts stalled ${phase}`, async (t) => {
    const { url, requests } = await serve(t, (request, response) => {
      if (phase === 'PUT headers' && request.method === 'GET') {
        sendState(response, localState);
      } else if (phase === 'GET body') {
        response.writeHead(200, { ETag: '"slow"', 'Content-Type': 'application/json' });
        response.write('{"schemaVersion":1,');
      }
      // Intentionally leave the response open until the client aborts.
    });
    const started = performance.now();
    await assert.rejects(syncWebDav(config(url), localState, options({ timeoutMs: 150 })), (error) => {
      assert.match(error.message, /超时/);
      assert.ok(!error.message.includes('private-password'));
      return true;
    });
    assert.ok(performance.now() - started < 2000, 'A stalled request must have a bounded deadline');
    assert.equal(requests.length, phase.startsWith('PUT') ? 2 : 1);
  });
}

test('the deadline also bounds an injected fetch that ignores abort', async () => {
  let signal;
  await assert.rejects(syncWebDav(config('https://example.com/dav'), localState, options({
    timeoutMs: 20,
    fetchImpl(_url, init) {
      signal = init.signal;
      return new Promise(() => {});
    },
  })), /超时/);
  assert.equal(signal.aborted, true);
});

test('successful PUT response bodies are canceled instead of hanging or being parsed', async (t) => {
  const { url } = await serve(t, (request, response) => {
    if (request.method === 'GET') sendState(response, localState);
    else {
      response.writeHead(200, { ETag: '"saved"' });
      response.write('not JSON and never ending');
    }
  });
  const result = await syncWebDav(config(url), localState, options({ timeoutMs: 300 }));
  assert.deepEqual(result, { state: localState, etag: '"saved"' });
});

test('redirects fail without sending credentials to the destination', async (t) => {
  const destination = await serve(t, (_request, response) => sendState(response, localState));
  const source = await serve(t, (_request, response) => {
    response.writeHead(302, { Location: `${destination.url}/stolen.json` }).end();
  });
  await assert.rejects(syncWebDav(config(source.url), localState, options()), /网络|连接|重定向/);
  assert.equal(source.requests.length, 1);
  assert.equal(destination.requests.length, 0);
});

test('network failures never expose fetch exception messages or causes', async () => {
  await assert.rejects(syncWebDav(config('https://example.com/dav'), localState, options({
    fetchImpl() {
      throw new Error('private-password', { cause: new Error('private-password') });
    },
  })), (error) => {
    assert.match(error.message, /网络|连接/);
    assert.ok(!String(error.stack).includes('private-password'));
    assert.equal(error.cause, undefined);
    return true;
  });
});

test('invalid local state fails before sending any request', async (t) => {
  const { url, requests } = await serve(t, (_request, response) => response.writeHead(404).end());
  await assert.rejects(syncWebDav(config(url), { schemaVersion: 2 }, options()), /本地.*数据|本地.*格式/);
  assert.equal(requests.length, 0);
});

test('invalid merge output cannot be uploaded', async (t) => {
  const { url, requests } = await serve(t, (_request, response) => sendState(response, localState));
  await assert.rejects(syncWebDav(config(url), localState, options({
    merge: () => ({ schemaVersion: 2 }),
  })), /合并.*数据|合并.*格式/);
  assert.deepEqual(requests.map((request) => request.method), ['GET']);
});

test('validator normalization is applied to the uploaded and returned state', async (t) => {
  const remote = { schemaVersion: 1, records: ['remote', 'remote'] };
  const { url } = await serve(t, (request, response) => {
    if (request.method === 'GET') sendState(response, remote);
    else {
      assert.deepEqual(JSON.parse(request.body), { schemaVersion: 1, records: ['local', 'remote'] });
      response.writeHead(204).end();
    }
  });
  const result = await syncWebDav(config(url), localState, options({
    validate(value) {
      validate(value);
      return { ...value, records: [...new Set(value.records)].sort() };
    },
    merge(local, downloaded) {
      assert.deepEqual(downloaded.records, ['remote']);
      return { schemaVersion: 1, records: [...local.records, ...downloaded.records, 'local'] };
    },
  }));
  assert.deepEqual(result.state, { schemaVersion: 1, records: ['local', 'remote'] });
});

test('unexpected server errors do not retry or expose response text', async (t) => {
  const { url, requests } = await serve(t, (_request, response) => response.writeHead(500).end('private-password'));
  await assert.rejects(syncWebDav(config(url), localState, options()), (error) => {
    assert.match(error.message, /500/);
    assert.match(error.message, /[\u4e00-\u9fff]/u);
    assert.ok(!error.message.includes('private-password'));
    return true;
  });
  assert.equal(requests.length, 1);
});

test('invalid request bounds and missing dependencies fail before fetch', async () => {
  let calls = 0;
  const fetchImpl = () => { calls += 1; throw new Error('Unexpected request'); };
  for (const overrides of [
    { maxRetries: -1 }, { maxRetries: 0.5 }, { maxRetries: Infinity }, { maxRetries: NaN },
    { timeoutMs: 0 }, { timeoutMs: -1 }, { timeoutMs: Infinity }, { timeoutMs: 2 ** 31 },
    { merge: undefined }, { validate: undefined }, { fetchImpl: null },
  ]) {
    await assert.rejects(syncWebDav(config('https://example.com/dav'), localState, options({ fetchImpl, ...overrides })), /参数|配置|函数/);
  }
  assert.equal(calls, 0);
});
