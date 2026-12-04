import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import router from './routes.js';

export function createApp({ serveClient = true } = {}) {
  const app = express();
  app.use(express.json({ limit: '1mb' }));//This is middleware: it runs on every request before your routes.
  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.use('/api', router);

  // In production, serve the built React app from client/dist.
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist');
  //import.meta.url: this file's location, as a URL =>file:///Users/akshalraina/Desktop/Task-Access/server/src/app.js
  //fileURLToPath(...): URL → normal file path	=>/Users/akshalraina/Desktop/Task-Access/server/src/app.js
  //path.dirname(...): drop the file name, keep the folder	=> /Users/akshalraina/Desktop/Task-Access/server/src
  // path.resolve(folder, '../../client/dist'): go up two folders, then into client/dist	

  if (serveClient && fs.existsSync(dist)) {//check if the client/dist folder exists
    app.use(express.static(dist));//serve the static files from the client/dist folder
    app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));//It doesn't fetch or filter data. It's the page fallback: for any URL not starting with /api, it sends index.html, the React app.
  }
  return app;
}
