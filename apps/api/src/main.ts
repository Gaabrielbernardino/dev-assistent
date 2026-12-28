import './load-observe-env.js';
import { loadRootEnv } from './load-env.js';

loadRootEnv();

import { json } from 'express';
import { NestFactory } from '@nestjs/core';
import { AppModule, ObserveInstrument } from './app.module.js';
import { createApiCorsOptions, resolveApiHost } from './http-security.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    instrument: ObserveInstrument,
    bodyParser: false,
  });
  // Anexos base64 no POST /orders (até ~24 MB úteis).
  app.use(json({ limit: '32mb' }));
  app.enableCors(createApiCorsOptions());
  const host = resolveApiHost();
  const port = Number(process.env.API_PORT ?? process.env.PORT ?? 3001);
  await app.listen(port, host);
  console.log(`API listening on http://${host}:${port}`);
}
await bootstrap();
