import { NativeConnection, Worker } from '@temporalio/worker';
import { config } from '../config';
import { TASK_QUEUE } from '../types';
import { createActivities } from './activities';

/** `temporal server start-dev` may still be booting (e.g. under `dev:all`), so retry. */
async function connectWithRetry(): Promise<NativeConnection> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await NativeConnection.connect({ address: config.temporalAddress });
    } catch (err) {
      if (attempt >= 30) throw err;
      console.log(`Temporal not reachable at ${config.temporalAddress} (attempt ${attempt}), retrying in 2s...`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

async function run(): Promise<void> {
  const connection = await connectWithRetry();
  const worker = await Worker.create({
    connection,
    namespace: config.temporalNamespace,
    taskQueue: TASK_QUEUE,
    workflowsPath: require.resolve('./workflows'),
    activities: createActivities(config.supplierBaseUrl),
  });
  console.log(`Worker started on task queue "${TASK_QUEUE}" (suppliers at ${config.supplierBaseUrl})`);
  await worker.run();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
