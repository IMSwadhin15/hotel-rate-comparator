import { Context } from '@temporalio/activity';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { Worker, bundleWorkflowCode, type WorkflowBundleWithSourceMap } from '@temporalio/worker';
import { randomUUID } from 'node:crypto';
import type { Activities } from '../src/temporal/activities';
import type { searchHotelsWorkflow } from '../src/temporal/workflows';
import { TASK_QUEUE, type Hotel, type SearchInput, type SearchResult, type SupplierRequest } from '../src/types';

type Handler = (req: SupplierRequest) => Promise<Hotel[]>;

const input: SearchInput = { city: 'Paris', checkIn: '2030-01-10', checkOut: '2030-01-12' };

const hotel = (supplier: 'A' | 'B', price: number, name = `${supplier}-hotel`): Hotel => ({
  hotelId: `${supplier}-1`,
  name,
  price,
  supplier,
});
const returns = (hotels: Hotel[]): Handler => async () => hotels;
const fails = (): Handler => async () => {
  throw new Error('supplier exploded');
};

/** A supplier that never answers by itself; it heartbeats so it can learn about cancellation/timeouts. */
function hangs(probe?: { started: () => void; cancelled: () => void }): Handler {
  return async () => {
    const ctx = Context.current();
    probe?.started();
    try {
      for (let i = 0; i < 120; i++) {
        ctx.heartbeat();
        await ctx.sleep(500);
      }
      return [];
    } catch (err) {
      if (err instanceof Error && err.name === 'CancelledFailure') probe?.cancelled();
      throw err;
    }
  };
}

const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

describe('searchHotelsWorkflow', () => {
  let env: TestWorkflowEnvironment;
  let workflowBundle: WorkflowBundleWithSourceMap;

  beforeAll(async () => {
    env = await TestWorkflowEnvironment.createTimeSkipping();
    workflowBundle = await bundleWorkflowCode({ workflowsPath: require.resolve('../src/temporal/workflows') });
  }, 120_000);

  afterAll(async () => {
    await env?.teardown();
  });

  /** Runs `fn` while a worker with the given mock suppliers is polling. */
  async function withWorker<T>(a: Handler, b: Handler, fn: () => Promise<T>): Promise<T> {
    const activities: Activities = { fetchSupplierA: a, fetchSupplierB: b };
    const worker = await Worker.create({
      connection: env.nativeConnection,
      taskQueue: TASK_QUEUE,
      workflowBundle,
      activities: activities as unknown as Record<string, (...args: unknown[]) => unknown>,
      shutdownGraceTime: '1s',
    });
    return worker.runUntil(fn());
  }

  const startWorkflow = (id = randomUUID()) =>
    env.client.workflow.start<typeof searchHotelsWorkflow>('searchHotelsWorkflow', {
      taskQueue: TASK_QUEUE,
      workflowId: `test-${id}`,
      args: [input],
    });

  const run = (a: Handler, b: Handler): Promise<SearchResult> =>
    withWorker(a, b, async () => (await startWorkflow()).result());

  test('1. Supplier A cheaper -> returns Supplier A result', async () => {
    const result = await run(returns([hotel('A', 100)]), returns([hotel('B', 150)]));
    expect(result).toEqual({ status: 'SUCCESS', hotel: hotel('A', 100) });
  });

  test('2. Supplier B cheaper -> returns Supplier B result', async () => {
    const result = await run(returns([hotel('A', 200)]), returns([hotel('B', 120)]));
    expect(result).toEqual({ status: 'SUCCESS', hotel: hotel('B', 120) });
  });

  test('3. Same price -> Supplier A wins', async () => {
    const result = await run(returns([hotel('A', 99.5)]), returns([hotel('B', 99.5)]));
    expect(result).toEqual({ status: 'SUCCESS', hotel: hotel('A', 99.5) });
  });

  test('4. Supplier A fails, Supplier B succeeds -> returns B result', async () => {
    const result = await run(fails(), returns([hotel('B', 130)]));
    expect(result).toEqual({ status: 'SUCCESS', hotel: hotel('B', 130) });
  });

  test('5. Both suppliers fail -> ERROR', async () => {
    const result = await run(fails(), fails());
    expect(result.status).toBe('ERROR');
    expect((result as { message: string }).message).toMatch(/suppliers failed/i);
  });

  test('6. One supplier returns empty -> the available result is used', async () => {
    const result = await run(returns([]), returns([hotel('B', 180)]));
    expect(result).toEqual({ status: 'SUCCESS', hotel: hotel('B', 180) });
  });

  test('7. Both suppliers return empty -> "No hotels found"', async () => {
    const result = await run(returns([]), returns([]));
    expect(result).toEqual({ status: 'NO_HOTELS', message: 'No hotels found' });
  });

  test('8. Supplier takes more than 5s -> activity times out and the workflow proceeds with the other result', async () => {
    let attempts = 0;
    const slowA = hangs({ started: () => attempts++, cancelled: () => undefined });
    const result = await run(slowA, returns([hotel('B', 140)]));
    expect(result).toEqual({ status: 'SUCCESS', hotel: hotel('B', 140) });
    expect(attempts).toBe(3); // timed out on every one of the 3 attempts
  }, 90_000);

  test('9. Supplier A fails twice then succeeds -> still succeeds within the retry policy', async () => {
    const attemptsSeen: number[] = [];
    const flakyA: Handler = async () => {
      const attempt = Context.current().info.attempt;
      attemptsSeen.push(attempt);
      if (attempt < 3) throw new Error(`transient failure on attempt ${attempt}`);
      return [hotel('A', 90)];
    };
    const result = await run(flakyA, returns([hotel('B', 150)]));
    expect(result).toEqual({ status: 'SUCCESS', hotel: hotel('A', 90) });
    expect(attemptsSeen).toEqual([1, 2, 3]);
  });

  describe('10. User cancels mid-way -> workflow stops gracefully with CANCELLED', () => {
    test('while both suppliers are pending', async () => {
      let startedA!: () => void;
      let startedB!: () => void;
      const bothStarted = Promise.all([new Promise<void>((r) => (startedA = r)), new Promise<void>((r) => (startedB = r))]);
      const cancelled = { A: false, B: false };

      const result = await withWorker(
        hangs({ started: () => startedA(), cancelled: () => (cancelled.A = true) }),
        hangs({ started: () => startedB(), cancelled: () => (cancelled.B = true) }),
        async () => {
          const handle = await startWorkflow();
          await bothStarted;
          await handle.cancel();
          return handle.result();
        },
      );

      expect(result.status).toBe('CANCELLED');
      expect(cancelled).toEqual({ A: true, B: true }); // pending activities really were cancelled
    });

    test('even if one supplier already answered, the other is still pending', async () => {
      let startedB!: () => void;
      const bStarted = new Promise<void>((r) => (startedB = r));
      let bCancelled = false;

      const result = await withWorker(
        returns([hotel('A', 100)]),
        hangs({ started: () => startedB(), cancelled: () => (bCancelled = true) }),
        async () => {
          const handle = await startWorkflow();
          await bStarted;
          await realSleep(200);
          await handle.cancel();
          return handle.result();
        },
      );

      expect(result.status).toBe('CANCELLED');
      expect(bCancelled).toBe(true);
    });
  });
});
