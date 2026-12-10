import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  analyzeVideoFromBody,
  formatApiError,
  trySkillFromBody,
} from './src/server/handlers';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

const app = express();
app.use(express.json({ limit: '24mb' }));

// POST /api/analyze-video — Reverse-engineer an uploaded short video into a 100%-faithful rea-video VIDEO.md blueprint
app.post('/api/analyze-video', async (req, res) => {
  try {
    const result = await analyzeVideoFromBody((req.body ?? {}) as Record<string, unknown>);
    res.json(result);
  } catch (err) {
    const { status, message } = formatApiError(err);
    res.status(status).json({ error: message });
  }
});

// POST /api/try-skill — Execute the compiled SKILL.md inside a live agent runner to produce code + runnable HTML preview
app.post('/api/try-skill', async (req, res) => {
  try {
    const result = await trySkillFromBody((req.body ?? {}) as Record<string, unknown>);
    res.json(result);
  } catch (err) {
    const { status, message } = formatApiError(err);
    res.status(status).json({ error: message });
  }
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  const disableHmr = process.env.DISABLE_HMR === 'true';
  const httpServer = http.createServer(app);

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : { server: httpServer },
        ws: disableHmr ? false : { server: httpServer },
      },
      appType: 'spa',
    });

    if (disableHmr) {
      app.get('/@vite/client', async (_req, res, next) => {
        try {
          const result = await vite.transformRequest('/@vite/client');
          if (!result?.code) {
            next();
            return;
          }
          const patched = result.code.replace(
            /transport\.connect\([^;]*\);/g,
            '/* HMR WebSocket disabled via DISABLE_HMR=true */'
          );
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          res.send(patched);
        } catch (err) {
          next(err);
        }
      });
    }

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`ReaVideo Skills server running at http://localhost:${PORT}`);
  });
}

startServer();
