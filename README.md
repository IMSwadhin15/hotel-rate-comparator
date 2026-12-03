# Hotel Rate Comparator (Temporal Workflows)

A full-stack TypeScript app. You search hotels by city and dates. A Temporal workflow calls two mock suppliers in parallel, handles their errors and timeouts, picks the cheapest hotel and returns it. A React page shows the result. Everything runs locally.

## Architecture

```
 Browser (React, Vite :5173)
     │  /api/*  (Vite proxy)
     ▼
 Express API  :3001  ──────────────  also serves the mock suppliers
     │  POST /api/search-hotels          GET /supplierA/hotels
     │  starts workflow + waits          GET /supplierB/hotels
     ▼                                        ▲
 Temporal server :7233  (temporal server start-dev)
     │  task queue "hotel-search"             │ HTTP
     ▼                                        │
 Worker (separate process)                    │
   searchHotelsWorkflow                       │
     ├─ fetchSupplierA ───────────────────────┤  (parallel, 5s timeout, 3 attempts)
     └─ fetchSupplierB ───────────────────────┘
     → pick cheapest (tie → Supplier A) → SUCCESS | NO_HOTELS | ERROR | CANCELLED
```

Code map: `backend/src/suppliers` (mock suppliers), `backend/src/temporal` (activities, workflow, worker, client), `backend/src/app.ts` + `server.ts` (API), `frontend/src` (React).

## Prerequisites

- **Node.js 20.3 or newer** (the Temporal TypeScript SDK requires it; Node 18 will not work) and npm.
- **Temporal CLI**: https://docs.temporal.io/cli (verify with `temporal --version`). Docker is not needed.
- Ports `3001` (API), `5173` (frontend), `7233` (Temporal) and `8233` (Temporal UI) free.

## Setup and run

```bash
npm install                 # installs all workspaces

# Option 1: everything in one terminal
npm run dev:all

# Option 2: one terminal each
npm run temporal            # 1. Temporal dev server (UI: http://localhost:8233)
npm run dev:backend         # 2. API + mock suppliers on :3001
npm run dev:worker          # 3. Temporal worker
npm run dev:frontend        # 4. React app on http://localhost:5173
```

Open http://localhost:5173, enter a city and dates, and press Search. Cancel is available while a search is running.

Other commands: `npm test` (all tests), `npm run typecheck`.

### Configuration (environment variables)

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3001` | API + mock suppliers port |
| `SUPPLIER_BASE_URL` | `http://localhost:$PORT` | Where the worker's activities call the suppliers (set this if you run them elsewhere) |
| `SUPPLIER_DEFAULT_MODE` | `random` | Supplier behaviour when a request has no `mode`: `random`, or one of `normal`, `delay`, `timeout`, `empty`, `error` |
| `TEMPORAL_ADDRESS` | `localhost:7233` | Temporal server |
| `TEMPORAL_NAMESPACE` | `default` | Temporal namespace |
| `BACKEND_URL` | `http://localhost:3001` | Target of the Vite `/api` proxy |

## API

### `POST /api/search-hotels`
Starts the workflow and waits for the result.

Body: `{ "city": "Paris", "checkIn": "2030-01-10", "checkOut": "2030-01-12" }`
Optional fields: `searchId` (8-64 chars `[A-Za-z0-9_-]`; lets you cancel while the request is pending, the UI uses it) and `supplierModes` (`{ "A": "<mode>", "B": "<mode>" }`, forces mock behaviour).

```bash
curl -X POST localhost:3001/api/search-hotels -H 'Content-Type: application/json' \
  -d '{"city":"Paris","checkIn":"2030-01-10","checkOut":"2030-01-12"}'
```

| HTTP | Body |
|---|---|
| 200 | `{ "workflowId", "status": "SUCCESS", "hotel": { "hotelId", "name", "price", "supplier" } }` |
| 200 | `{ "status": "NO_HOTELS", "message": "No hotels found" }` |
| 200 | `{ "status": "CANCELLED", "message": "Search was cancelled" }` |
| 400 | `{ "status": "ERROR", "message", "errors": [...] }` (invalid input) |
| 409 | a search with that `searchId` already exists |
| 502 | `{ "status": "ERROR", "message": "All suppliers failed..." }` |
| 504 | the workflow did not finish in 45s (usually: worker not running) |
| 500 | `{ "status": "ERROR", "message" }` (Temporal unreachable) |

### `POST /api/search-hotels/:workflowId/cancel`
Cancels a running search. `:workflowId` is the `workflowId` from the response, or just the `searchId` you sent. Returns `202 { "workflowId", "status": "CANCEL_REQUESTED" }`, or `404` if unknown. The original search request then returns `200 { "status": "CANCELLED" }`.

```bash
# terminal 1 (both suppliers slow)
curl -X POST localhost:3001/api/search-hotels -H 'Content-Type: application/json' \
  -d '{"city":"Paris","checkIn":"2030-01-10","checkOut":"2030-01-12","searchId":"my-search-001","supplierModes":{"A":"timeout","B":"timeout"}}'
# terminal 2
curl -X POST localhost:3001/api/search-hotels/my-search-001/cancel
```

### Mock suppliers: `GET /supplierA/hotels` and `GET /supplierB/hotels`
Query: `city`, `checkIn`, `checkOut` (all required) and optional `mode`. Returns `[{ "hotelId", "name", "price" }]`.

| `mode` | Behaviour |
|---|---|
| `normal` | returns hotels immediately |
| `delay` | waits 1-3s, then returns hotels |
| `timeout` | waits 10s, then returns hotels (longer than the 5s activity timeout) |
| `empty` | returns `[]` |
| `error` | HTTP 500 |
| *(none)* | random: 60% normal, 15% delay, 10% empty, 10% error, 5% timeout (unless `SUPPLIER_DEFAULT_MODE` is set) |

```bash
curl "localhost:3001/supplierA/hotels?city=Paris&checkIn=2030-01-10&checkOut=2030-01-12&mode=normal"
curl "localhost:3001/supplierB/hotels?city=Paris&checkIn=2030-01-10&checkOut=2030-01-12&mode=delay"
curl "localhost:3001/supplierA/hotels?city=Paris&checkIn=2030-01-10&checkOut=2030-01-12&mode=timeout"
curl "localhost:3001/supplierB/hotels?city=Paris&checkIn=2030-01-10&checkOut=2030-01-12&mode=empty"
curl -i "localhost:3001/supplierA/hotels?city=Paris&checkIn=2030-01-10&checkOut=2030-01-12&mode=error"
```

To drive a full search through a specific mode, pass `supplierModes`, e.g. Supplier A failing and B fine:

```bash
curl -X POST localhost:3001/api/search-hotels -H 'Content-Type: application/json' \
  -d '{"city":"Paris","checkIn":"2030-01-10","checkOut":"2030-01-12","supplierModes":{"A":"error","B":"normal"}}'
```

## Scenario → test mapping

| # | Scenario | Test |
|---|---|---|
| 1 | Supplier A cheaper → A | `backend/test/workflow.test.ts` › "1. Supplier A cheaper…" |
| 2 | Supplier B cheaper → B | `workflow.test.ts` › "2. Supplier B cheaper…" |
| 3 | Same price → Supplier A | `workflow.test.ts` › "3. Same price…" (+ `pickCheapest.test.ts`) |
| 4 | A fails, B succeeds → B | `workflow.test.ts` › "4. …" |
| 5 | Both fail → ERROR | `workflow.test.ts` › "5. …" |
| 6 | One empty → other used | `workflow.test.ts` › "6. …" |
| 7 | Both empty → "No hotels found" | `workflow.test.ts` › "7. …" |
| 8 | Supplier > 5s → timed out, other result used | `workflow.test.ts` › "8. …" (time-skipping environment, ~16s) |
| 9 | A fails twice, then succeeds | `workflow.test.ts` › "9. …" (asserts attempts 1, 2, 3) |
| 10 | User cancels → CANCELLED | `workflow.test.ts` › "10. …" (two cases; asserts the pending activities were cancelled) |
| – | Mock supplier modes | `backend/test/suppliers.test.ts` |
| – | API validation, status mapping, cancel | `backend/test/api.test.ts` |
| – | React form | `frontend/test/SearchForm.test.tsx` |

## Known limitations and assumptions

- **Mock data.** Suppliers return 3 made-up hotels each; prices are derived from a hash of city, dates and supplier, so the same search always returns the same prices. Equal prices across suppliers are possible but rare.
- **Random supplier behaviour.** Without a `mode`, suppliers misbehave randomly (about 40% of calls), so a plain search can show "No hotels found" or an error. Use `supplierModes` or `SUPPLIER_DEFAULT_MODE=normal` for predictable runs.
- **A slow supplier delays the answer by about 16s.** The 5s timeout counts per attempt and timeouts are retried (3 attempts plus 0.5s and 1s backoff). The workflow therefore waits for the retries before proceeding with the other supplier's result. The retry policy is as specified; reduce `maximumAttempts` in `workflows.ts` for a faster answer.
- **Cancellation.** Cancelling cancels both pending activities, which heartbeat each second and abort their HTTP call; the workflow returns `CANCELLED` even if one supplier had already answered (the partial result is discarded). Cancel takes 1-3s to take effect, and a cancel sent before the workflow has started is retried for about 1.5s before returning 404.
- **Slow-test timing.** Test 8 takes about 16s of real time: the time-skipping server does not skip time while an activity is running.
- **Everything is in-memory.** `temporal server start-dev` keeps workflow history in memory, so it is lost when the server stops. Nothing else is stored.
- **One request per search.** `POST /api/search-hotels` waits for the workflow (up to 45s, enforced by a workflow execution timeout). There is no polling endpoint; the client supplies a `searchId` so it can cancel while waiting. Closing the browser tab does not cancel the search.
- **No auth, no rate limiting, no past-date check.** Dates only need to be valid, with check-out after check-in.
- **Tests need internet on first run.** `@temporalio/testing` downloads the Temporal test server once and caches it.
