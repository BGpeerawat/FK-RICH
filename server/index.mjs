import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  handleHealth,
  handleSearch,
  handleWatchlist,
  handleAnalyze,
  handleMT5,
} from './handlers.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

const app = express();
const PORT = Number(process.env.PORT || 3456);

app.use(express.json());

app.get('/api/health', handleHealth);
app.get('/api/search', handleSearch);
app.get('/api/watchlist', handleWatchlist);
app.get('/api/analyze', handleAnalyze);
app.all('/api/mt5', handleMT5);

// Serve built React app in production
if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('/{*splat}', (req, res) => {
    if (req.path.startsWith('/api/')) {
      return res.status(404).json({ error: 'API endpoint not found' });
    }
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

app.listen(PORT, '127.0.0.1', () => {
  console.log(`StockSignal Pro server listening at http://localhost:${PORT}`);
});
