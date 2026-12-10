/**
 * Runs the API on Node's http types: under Vite in development, in the
 * standalone server, and as the Vercel function.
 */

import type { IncomingMessage, ServerResponse } from 'node:http';
import { getContext } from './context';
import { handleApi } from './http';

const MAX_BODY_BYTES = 16 * 1024;

function readBody(req: IncomingMessage): Promise<Buffer | null> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        resolve(null);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

export async function handleNode(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const abort = new AbortController();
  // Fires when the client goes away, and also after a normal end.
  res.on('close', () => abort.abort());

  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    headers.set(name, Array.isArray(value) ? value.join(', ') : value);
  }
  const method = (req.method ?? 'GET').toUpperCase();
  let body: Buffer | null | undefined;
  if (method !== 'GET' && method !== 'HEAD') {
    body = await readBody(req);
    if (body === null) {
      res.writeHead(413, { 'content-type': 'application/json; charset=utf-8' });
      res.end('{"ok":false,"error":"bad_request"}');
      return;
    }
  }

  const request = new Request(`http://${req.headers.host ?? 'localhost'}${req.url ?? '/'}`, {
    method,
    headers,
    body: body && body.length > 0 ? new Uint8Array(body) : undefined,
    signal: abort.signal,
  });
  const response = await handleApi(request, await getContext());

  const out: Record<string, string> = {};
  response.headers.forEach((value, name) => {
    out[name] = value;
  });
  res.writeHead(response.status, out);
  if (!response.body) {
    res.end();
    return;
  }
  // Write each chunk as it arrives so that streams are not held back.
  const reader = response.body.getReader();
  abort.signal.addEventListener('abort', () => void reader.cancel().catch(() => {}));
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      res.write(value);
    }
  } catch {
    // The client went away mid-stream.
  }
  res.end();
}
