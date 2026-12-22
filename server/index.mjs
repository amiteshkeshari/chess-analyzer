// Minimal Express server for the production build. All chess work happens in
// the browser, so the backend only serves static files.
import express from 'express';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = join(dirname(fileURLToPath(import.meta.url)), '../dist');
if (!existsSync(join(dist, 'index.html'))) {
  console.error('No build found. Run "npm run build" first.');
  process.exit(1);
}
const app = express();
app.disable('x-powered-by');
app.use(express.static(dist, {
  setHeaders(res, path) {
    if (path.includes('/assets/')) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  },
}));
const port = Number(process.env.PORT) || 4173;
app.listen(port, () => console.log(`Chess Game Analyzer: http://localhost:${port}`));
