// Loopback-only development and diagnostics server. Classroom sessions use the Online launcher.
import { randomInt } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { startGameServer } from './net/server.ts';

const value = process.env.PORT ?? '8080';
const port = Number(value);
if (!/^\d+$/.test(value) || !Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535.');
}
const server = await startGameServer({
  port,
  host: '127.0.0.1',
  pin: process.env.TEACHER_PIN?.trim() || String(randomInt(1000, 10000)),
  staticDir: process.env.STATIC_DIR || fileURLToPath(new URL('../../client/dist', import.meta.url)),
});
console.log('Classroom Empires development server running');
console.log('TEACHER: http://127.0.0.1:' + server.port + '/teacher');
