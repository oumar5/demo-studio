import {randomBytes, timingSafeEqual} from 'node:crypto';
import {createServer, type IncomingMessage, type ServerResponse} from 'node:http';
import {createProjectJobManager} from './engine.js';
import {ProjectRegistry} from './registry.js';

export type AgentOptions = {
  host?: string;
  port?: number;
  registryPath?: string;
  token?: string;
  origin?: string;
};

function json(response: ServerResponse, status: number, value: unknown, headers: Record<string, string> = {}) {
  response.writeHead(status, {'content-type': 'application/json; charset=utf-8', ...headers});
  response.end(`${JSON.stringify(value)}\n`);
}

async function body(request: IncomingMessage) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.from(chunk);
    size += buffer.length;
    if (size > 64_000) throw new Error('Request body is too large.');
    chunks.push(buffer);
  }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown : {};
}

function sameSecret(left: string, right: string) {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

function isLoopback(host: string) {
  return host === '127.0.0.1' || host === '::1' || host === 'localhost';
}

export async function startAgent(options: AgentOptions = {}) {
  const host = options.host ?? '127.0.0.1';
  const port = options.port ?? 4174;
  const token = options.token?.trim() || randomBytes(24).toString('base64url');
  const registry = new ProjectRegistry(options.registryPath);
  const jobs = createProjectJobManager(registry);

  if (!isLoopback(host) && !options.token?.trim()) {
    throw new Error('A fixed --token is required when the agent listens outside the loopback interface.');
  }

  const server = createServer(async (request, response) => {
    const cors: Record<string, string> = options.origin && request.headers.origin === options.origin
      ? {
          'access-control-allow-origin': options.origin,
          'access-control-allow-headers': 'authorization, content-type',
          'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
          'access-control-allow-private-network': 'true',
          vary: 'Origin',
        }
      : {};
    try {
      const url = new URL(request.url ?? '/', `http://${host}:${port}`);
      if (request.method === 'OPTIONS') {
        response.writeHead(options.origin && request.headers.origin !== options.origin ? 403 : 204, cors);
        response.end();
        return;
      }
      if (request.method === 'GET' && url.pathname === '/health') {
        json(response, 200, {name: 'demo-studio-agent', version: 1, status: 'ready'}, cors);
        return;
      }
      const authorization = request.headers.authorization ?? '';
      const presented = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
      if (!sameSecret(presented, token)) {
        json(response, 401, {error: 'Unauthorized'}, cors);
        return;
      }
      if (request.method === 'GET' && url.pathname === '/v1/projects') {
        const projects = (await registry.read()).projects.map(({id, name, lastOpenedAt}) => ({id, name, lastOpenedAt}));
        json(response, 200, {projects}, cors);
        return;
      }
      if (request.method === 'POST' && url.pathname === '/v1/tasks') {
        json(response, 202, {job: jobs.enqueue(await body(request))}, cors);
        return;
      }
      if (request.method === 'GET' && url.pathname === '/v1/jobs') {
        json(response, 200, {jobs: jobs.list()}, cors);
        return;
      }
      const jobMatch = url.pathname.match(/^\/v1\/jobs\/([a-f0-9-]+)$/);
      if (request.method === 'GET' && jobMatch) {
        const job = jobs.get(jobMatch[1]!);
        json(response, job ? 200 : 404, job ? {job} : {error: 'Unknown job'}, cors);
        return;
      }
      if (request.method === 'DELETE' && jobMatch) {
        json(response, 200, {cancelled: await jobs.cancel(jobMatch[1]!)}, cors);
        return;
      }
      json(response, 404, {error: 'Unknown agent route'}, cors);
    } catch (error) {
      json(response, 400, {error: error instanceof Error ? error.message : String(error)}, cors);
    }
  });

  await new Promise<void>((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(port, host, resolveListen);
  });
  const address = server.address();
  const actualPort = address && typeof address === 'object' ? address.port : port;
  return {server, url: `http://${host}:${actualPort}`, token, registry, jobs};
}
