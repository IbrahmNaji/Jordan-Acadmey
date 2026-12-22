import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const prismaCli = path.join(serverDir, 'node_modules', 'prisma', 'build', 'index.js');
const transientPattern = /P1001|P1002|P1017|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|Can't reach database server|server has closed the connection/i;
const maxAttempts = 5;

function runMigration() {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [prismaCli, 'migrate', 'deploy'], {
      cwd: serverDir,
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.on('data', (chunk) => {
      const value = chunk.toString();
      output += value;
      process.stdout.write(value);
    });
    child.stderr.on('data', (chunk) => {
      const value = chunk.toString();
      output += value;
      process.stderr.write(value);
    });
    child.on('error', (error) => resolve({ code: 1, output: `${output}\n${error.message}` }));
    child.on('close', (code) => resolve({ code: code ?? 1, output }));
  });
}

for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
  const result = await runMigration();
  if (result.code === 0) process.exit(0);

  const transient = transientPattern.test(result.output);
  if (!transient || attempt === maxAttempts) process.exit(result.code || 1);

  const delayMs = Math.min(20_000, 2_000 * 2 ** (attempt - 1));
  console.warn(`Database connection appears temporarily unavailable; migration retry ${attempt + 1}/${maxAttempts} in ${delayMs / 1000}s.`);
  await new Promise((resolve) => setTimeout(resolve, delayMs));
}
