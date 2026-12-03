import { Client, Connection, WorkflowFailedError, WorkflowNotFoundError } from '@temporalio/client';
import { config } from '../config';
import { TASK_QUEUE, type SearchInput, type SearchResult } from '../types';

/** What the API needs from Temporal. Lets tests swap in a fake. */
export interface SearchService {
  /** Starts the workflow and waits for its result. */
  search(workflowId: string, input: SearchInput): Promise<SearchResult>;
  /** Requests cancellation. Returns false if no such workflow exists. */
  cancel(workflowId: string): Promise<boolean>;
}

export class SearchAlreadyRunningError extends Error {}
export class TemporalUnavailableError extends Error {}
export class SearchTimeoutError extends Error {}

let clientPromise: Promise<Client> | undefined;

function getClient(): Promise<Client> {
  clientPromise ??= Connection.connect({ address: config.temporalAddress, connectTimeout: '5s' })
    .then((connection) => new Client({ connection, namespace: config.temporalNamespace }))
    .catch((err: unknown) => {
      clientPromise = undefined; // retry on the next request
      throw new TemporalUnavailableError(
        `Cannot reach Temporal at ${config.temporalAddress}: ${err instanceof Error ? err.message : String(err)}`,
      );
    });
  return clientPromise;
}

export function createTemporalSearchService(): SearchService {
  return {
    async search(workflowId, input) {
      const client = await getClient();
      let handle;
      try {
        handle = await client.workflow.start('searchHotelsWorkflow', {
          taskQueue: TASK_QUEUE,
          workflowId,
          args: [input],
          // If no worker is running the search fails instead of hanging forever.
          workflowExecutionTimeout: '45s',
        });
      } catch (err) {
        if (err instanceof Error && err.name === 'WorkflowExecutionAlreadyStartedError') {
          throw new SearchAlreadyRunningError(`A search with id ${workflowId} already exists`);
        }
        throw new TemporalUnavailableError(
          `Temporal is unavailable, could not start the search (is "npm run temporal" running?): ${err instanceof Error ? err.message : String(err)}`,
        );
      }
      try {
        return (await handle.result()) as SearchResult;
      } catch (err) {
        if (err instanceof WorkflowFailedError) {
          throw new SearchTimeoutError(
            'The search did not complete in time. Is the Temporal worker running? (npm run dev:worker)',
          );
        }
        throw new TemporalUnavailableError(
          `Lost contact with Temporal: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    },

    async cancel(workflowId) {
      const client = await getClient();
      // The cancel request can race with workflow start (user hits Cancel right after Search),
      // so give a not-yet-started workflow a moment to appear before reporting "not found".
      for (let attempt = 1; attempt <= 6; attempt++) {
        try {
          await client.workflow.getHandle(workflowId).cancel();
          return true;
        } catch (err) {
          if (!(err instanceof WorkflowNotFoundError)) throw err;
          if (attempt < 6) await new Promise((r) => setTimeout(r, 250));
        }
      }
      return false;
    },
  };
}
