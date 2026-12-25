import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { hostname } from 'node:os';
import { AppModule } from './app.module.js';

const token = process.env.API_TOKEN;
if (!token && process.env.LOCAL_DEMO !== 'true') {
  throw new Error('API_TOKEN is required unless LOCAL_DEMO=true');
}

const app = await NestFactory.create(AppModule);
app.enableShutdownHooks();
app.use((req: IncomingMessage, res: ServerResponse, next: () => void) => {
  res.setHeader('X-Replica', hostname());
  res.setHeader('Cache-Control', 'no-store');
  if (
    token &&
    req.url !== '/ready' &&
    req.headers.authorization !== `Bearer ${token}`
  ) {
    res.writeHead(401).end();
    return;
  }
  next();
});
await app.listen(Number(process.env.PORT ?? 3917));
