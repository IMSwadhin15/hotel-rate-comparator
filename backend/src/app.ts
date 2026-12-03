import { randomUUID } from 'node:crypto';
import express, { type Express } from 'express';
import { config } from './config';
import { createSupplierRouter } from './suppliers/router';
import { SearchAlreadyRunningError, SearchTimeoutError, type SearchService } from './temporal/client';
import { validateSearchBody } from './validation';

export interface AppOptions {
  searchService: SearchService;
  supplierRouter?: express.Router;
}

const PREFIX = 'hotel-search-';
const workflowIdFor = (searchId: string) => `${PREFIX}${searchId}`;

export function createApp(opts: AppOptions): Express {
  const app = express();
  app.use(express.json());
  app.use(opts.supplierRouter ?? createSupplierRouter({ defaultMode: config.supplierDefaultMode }));

  app.get('/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/search-hotels', async (req, res) => {
    const v = validateSearchBody(req.body);
    if (!v.ok) {
      res.status(400).json({ status: 'ERROR', message: v.errors.join('; '), errors: v.errors });
      return;
    }
    const workflowId = workflowIdFor(v.searchId ?? randomUUID());
    try {
      const result = await opts.searchService.search(workflowId, v.input);
      // SUCCESS / NO_HOTELS / CANCELLED -> 200. All suppliers failed -> 502.
      res.status(result.status === 'ERROR' ? 502 : 200).json({ workflowId, ...result });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unexpected error';
      const code = err instanceof SearchAlreadyRunningError ? 409 : err instanceof SearchTimeoutError ? 504 : 500;
      res.status(code).json({ status: 'ERROR', workflowId, message });
    }
  });

  app.post('/api/search-hotels/:workflowId/cancel', async (req, res) => {
    const raw = req.params.workflowId;
    const id = raw.startsWith(PREFIX) ? raw : workflowIdFor(raw);
    try {
      const found = await opts.searchService.cancel(id);
      if (!found) {
        res.status(404).json({ status: 'ERROR', message: `No search found with id ${raw}` });
        return;
      }
      res.status(202).json({ workflowId: id, status: 'CANCEL_REQUESTED' });
    } catch (err) {
      res.status(500).json({ status: 'ERROR', message: err instanceof Error ? err.message : 'Unexpected error' });
    }
  });

  return app;
}
