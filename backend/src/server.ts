import { config } from './config';
import { createApp } from './app';
import { createTemporalSearchService } from './temporal/client';

const app = createApp({ searchService: createTemporalSearchService() });

app.listen(config.port, () => {
  console.log(`API + mock suppliers listening on http://localhost:${config.port}`);
  console.log(`Supplier base URL: ${config.supplierBaseUrl}  |  Temporal: ${config.temporalAddress}`);
});
