import { loadRootEnv } from './load-env.js';

loadRootEnv();

import { json } from 'express';
import { NestFactory } from '@nestjs/core';
import { AppModule, ObserveInstrument } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    instrument: ObserveInstrument,
    bodyParser: false,
  });
  // Anexos base64 no POST /orders (até ~24 MB úteis).
  app.use(json({ limit: '32mb' }));
  app.enableCors({
    origin: true,
  });
  const port = Number(process.env.API_PORT ?? process.env.PORT ?? 3001);
  await app.listen(port);
  console.log(`API listening on http://127.0.0.1:${port}`);
}
await bootstrap();
