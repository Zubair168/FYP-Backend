const app = require('./app');
const env = require('./config/env');
const { connectDB, disconnectDB } = require('./config/db');
const { seedDatabase } = require('./seeds/seedData');
const { closePythonWorker, warmPythonWorker } = require('./modules/ai/pythonRunner');

let server;

async function connectWithRetry(maxAttempts = 5, delayMs = 3000) {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await connectDB();
      return;
    } catch (err) {
      console.error(
        `[InstaGrocery] MongoDB connect attempt ${attempt}/${maxAttempts} failed: ${err.message}`
      );
      if (attempt === maxAttempts) throw err;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

async function startServer() {
  await connectWithRetry();
  if (env.nodeEnv !== 'production') {
    await seedDatabase({ silent: false });
  }

  server = app.listen(env.port, () => {
    console.log(`[InstaGrocery] API running on http://localhost:${env.port}${env.apiPrefix}`);
    console.log(`[InstaGrocery] Swagger UI on http://localhost:${env.port}/api-docs`);
    if (!env.isTest) {
      warmPythonWorker();
    }
  });
}

async function shutdown(signal) {
  console.log(`[InstaGrocery] Received ${signal}. Closing server...`);
  closePythonWorker();
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await disconnectDB();
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', (err) => {
  console.error('[InstaGrocery] Unhandled rejection:', err);
});
process.on('uncaughtException', (err) => {
  console.error('[InstaGrocery] Uncaught exception:', err);
});

startServer().catch((err) => {
  console.error('[InstaGrocery] Failed to start server:', err);
  process.exit(1);
});
