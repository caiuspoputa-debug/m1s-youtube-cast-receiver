import http from 'node:http';

import { readFileSync } from 'node:fs';
const SETTINGS_PAGE = readFileSync(new URL('./settings.html',import.meta.url),'utf8');

function isIngressRequest(req) {
  const ingressPath = String(req.headers['x-ingress-path'] || '');
  return ingressPath.startsWith('/api/hassio_ingress/');
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req, limit = 65536) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error('Request body is too large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

export function createFriendlyNameSettingsServer({
  catalog, onSaved = () => {}, logger = () => {}, ingressAddress = '172.30.32.2'
}) {
  return http.createServer(async (req, res) => {
    const rawUrl = String(req.url || '/').replace(/^\/{2,}/, '/');
    const parsed = new URL(rawUrl, 'http://localhost');
    const route = parsed.pathname.replace(/\/{2,}/g, '/');
    const isPage = route === '/' || route === '/settings' || route === '/settings/';
    const isApi = route === '/api/names' || route === '/settings/api/names';

    if (!isPage && !isApi) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    if (!isIngressRequest(req) || req.socket.remoteAddress?.replace(/^::ffff:/,'') !== ingressAddress) {
      res.writeHead(403);
      res.end('Home Assistant Ingress required');
      return;
    }

    if (isPage && req.method === 'GET') {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'self'",
        'X-Content-Type-Options': 'nosniff'
      });
      res.end(SETTINGS_PAGE);
      return;
    }

    if (isApi && ['GET','POST'].includes(req.method)) {
      try {
        const save = req.method === 'POST';
        if (save && !req.headers['content-type']?.startsWith('application/json')) throw Error('Se așteaptă JSON.');
        const result = await catalog.settings(save ? await readJsonBody(req) : undefined);
        sendJson(res,200,result);
        if (save) onSaved();
      } catch (error) {
        logger('warn','Cast settings unavailable.',error.message);
        sendJson(res,400,{error:error.message});
      }
      return;
    }

    res.writeHead(405, { Allow: 'GET, POST' });
    res.end('Method not allowed');
  });
}
