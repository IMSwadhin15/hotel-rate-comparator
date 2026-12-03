const port = Number(process.env.PORT ?? 3001);

export const config = {
  port,
  /** Base URL the activities use to reach the mock suppliers (default: same server). */
  supplierBaseUrl: process.env.SUPPLIER_BASE_URL ?? `http://localhost:${port}`,
  temporalAddress: process.env.TEMPORAL_ADDRESS ?? 'localhost:7233',
  temporalNamespace: process.env.TEMPORAL_NAMESPACE ?? 'default',
  /** "random" (default) or one of the supplier modes, applied when a request has no `mode`. */
  supplierDefaultMode: process.env.SUPPLIER_DEFAULT_MODE ?? 'random',
};
