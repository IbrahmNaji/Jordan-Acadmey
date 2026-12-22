import { app, setDatabaseReady } from './app';
import { env } from './config/env';
import { logger } from './utils/logger';
import { prisma } from './config/prisma';

let server: ReturnType<typeof app.listen> | undefined;
let shuttingDown = false;

async function connectDatabaseWithRetry() {
  let attempt = 0;
  while (!shuttingDown) {
    try {
      await prisma.$connect();
      setDatabaseReady(true);
      logger.info('✅ Database connected');
      return;
    } catch (err) {
      setDatabaseReady(false);
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code: unknown }).code)
          : '';
      const message = err instanceof Error ? err.message : String(err);
      const transient =
        ['P1001', 'P1002', 'P1017'].includes(code) ||
        /ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|Can't reach database server|server has closed the connection/i.test(message);
      if (!transient) {
        logger.error('Database connection failed; API remains unavailable.', {
          code: code || 'DATABASE_CONNECTION_ERROR',
        });
        return;
      }

      attempt += 1;
      const delayMs = Math.min(30_000, 1_000 * 2 ** Math.min(attempt - 1, 5));
      logger.warn('Database is temporarily unavailable; retrying connection.', {
        code: code || 'CONNECTION_ERROR',
        attempt,
        delayMs,
      });
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

function main() {
  server = app.listen(env.PORT, '0.0.0.0', () => {
    logger.info(`🚀 Server listening on port ${env.PORT}`);
    logger.info(`🌍 Environment: ${env.NODE_ENV}`);
  });
  void connectDatabaseWithRetry();
}

async function shutdown(signal: NodeJS.Signals) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info(`Received ${signal}; shutting down gracefully...`);

  const forceExit = setTimeout(() => {
    logger.error('Graceful shutdown timed out.');
    process.exit(1);
  }, 25_000);
  forceExit.unref();

  const finish = async (error?: Error) => {
    if (error) logger.error('HTTP server shutdown failed:', error);
    clearTimeout(forceExit);
    try {
      await prisma.$disconnect();
      process.exit(error ? 1 : 0);
    } catch (disconnectError) {
      logger.error('Database disconnect failed:', disconnectError);
      process.exit(1);
    }
  };

  if (server) server.close((error) => void finish(error));
  else await finish();
}

process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));

main();
