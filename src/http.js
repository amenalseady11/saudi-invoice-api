'use strict';
// Small HTTP helpers: JSON bodies, responses, errors and a tiny router.

class HttpError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function readJson(req, limitBytes) {
  return new Promise((resolve, reject) => {
    const type = String(req.headers['content-type'] || '');
    if (!/^application\/json\b/i.test(type)) {
      reject(new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Send the body as application/json.'));
      req.resume();
      return;
    }
    let size = 0, tooLarge = false;
    const chunks = [];
    req.on('data', chunk => {
      if (tooLarge) return; // keep draining so the 413 response can be delivered
      size += chunk.length;
      if (size > limitBytes) {
        tooLarge = true;
        chunks.length = 0;
        const e = new HttpError(413, 'PAYLOAD_TOO_LARGE', `The body is larger than ${limitBytes} bytes.`);
        e.headers = { connection: 'close' };
        reject(e);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) return;
      const text = Buffer.concat(chunks).toString('utf8');
      if (!text.trim()) return reject(new HttpError(400, 'EMPTY_BODY', 'The request body is empty.'));
      try { resolve(JSON.parse(text)); } catch (e) { reject(new HttpError(400, 'INVALID_JSON', 'The body is not valid JSON.')); }
    });
    req.on('error', reject);
  });
}

function send(res, status, body, headers) {
  if (res.headersSent) return;
  const isText = typeof body === 'string' || Buffer.isBuffer(body);
  const payload = body === undefined ? '' : isText ? body : JSON.stringify(body);
  res.writeHead(status, Object.assign({
    'content-type': isText ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload)
  }, headers));
  res.end(payload);
}

function sendError(res, err) {
  const status = err.status || 500;
  const body = { error: { code: err.code || 'INTERNAL_ERROR', message: status === 500 ? 'Something went wrong on the server.' : err.message } };
  if (err.details) body.error.details = err.details;
  send(res, status, body, err.headers);
}

/** Router with ":param" segments. Handlers get (req, res, ctx) where ctx.params and ctx.query are filled in. */
class Router {
  constructor() { this.routes = []; }
  add(method, path, handler) {
    const keys = [];
    const pattern = new RegExp('^' + path.replace(/\//g, '\\/').replace(/\./g, '\\.').replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
    this.routes.push({ method, pattern, keys, handler });
    return this;
  }
  match(method, pathname) {
    let pathMatched = false;
    for (const r of this.routes) {
      const m = r.pattern.exec(pathname);
      if (!m) continue;
      pathMatched = true;
      if (r.method !== method && !(method === 'HEAD' && r.method === 'GET')) continue;
      const params = {};
      r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
      return { handler: r.handler, params };
    }
    return pathMatched ? { methodNotAllowed: true } : null;
  }
}

module.exports = { HttpError, readJson, send, sendError, Router };
