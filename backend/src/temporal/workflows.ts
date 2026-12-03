import {
  ActivityCancellationType,
  CancellationScope,
  isCancellation,
  proxyActivities,
} from '@temporalio/workflow';
// Type-only import: a value import would pull Node code into the workflow sandbox.
import type { Activities } from './activities';
import { pickCheapest } from './pickCheapest';
import type { Hotel, SearchInput, SearchResult, SupplierRequest } from '../types';

const { fetchSupplierA, fetchSupplierB } = proxyActivities<Activities>({
  startToCloseTimeout: '5s',
  // Activities heartbeat every second. Setting this also makes the SDK flush heartbeats promptly,
  // which is how a running activity learns that it was cancelled.
  heartbeatTimeout: '3s',
  retry: {
    maximumAttempts: 3,
    initialInterval: '500ms',
    backoffCoefficient: 2,
    maximumInterval: '2s',
  },
  // Wait until the activity has actually stopped after a cancel request
  // (the real activity heartbeats, which is how it learns about the cancel).
  cancellationType: ActivityCancellationType.WAIT_CANCELLATION_COMPLETED,
});

export async function searchHotelsWorkflow(input: SearchInput): Promise<SearchResult> {
  const base = { city: input.city, checkIn: input.checkIn, checkOut: input.checkOut };
  const reqA: SupplierRequest = { ...base, mode: input.supplierModes?.A };
  const reqB: SupplierRequest = { ...base, mode: input.supplierModes?.B };

  // Cancellable scope: cancelling the workflow cancels both pending activities.
  const settled = await CancellationScope.cancellable(() =>
    Promise.allSettled([fetchSupplierA(reqA), fetchSupplierB(reqB)]),
  );

  // Workflow cancelled -> end gracefully, whatever the individual supplier outcomes were.
  const cancelled = settled.some((r) => r.status === 'rejected' && isCancellation(r.reason));
  if (cancelled || CancellationScope.current().consideredCancelled) {
    return { status: 'CANCELLED', message: 'Search was cancelled' };
  }

  const hotels: Hotel[] = [];
  let failures = 0;
  for (const r of settled) {
    if (r.status === 'fulfilled') hotels.push(...r.value);
    else failures++; // failed after retries or timed out -> no result from that supplier
  }

  if (failures === settled.length) {
    return { status: 'ERROR', message: 'All suppliers failed. Please try again later.' };
  }
  const best = pickCheapest(hotels);
  if (!best) return { status: 'NO_HOTELS', message: 'No hotels found' };
  return { status: 'SUCCESS', hotel: best };
}
