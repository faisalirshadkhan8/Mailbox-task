import "dotenv/config";
import { hostname } from "node:os";
import { readWorkerEnv } from "@/lib/env";
import { createProviderRegistry } from "@/providers/registry";
import { processNextOrder, reapExpiredLeases } from "@/services/provisioningService";

const POLL_INTERVAL_MS = 1000;
const CALL_TIMEOUT_MS = 5000;

const env = readWorkerEnv();
const workerId = `worker-${hostname()}-${process.pid}`;
const providers = createProviderRegistry({ delayMs: env.providerDelayMs, failureRate: env.providerFailureRate });
const log = (message: string) => console.log(`${new Date().toISOString()} [${workerId}] ${message}`);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let stopping = false;
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    if (stopping) process.exit(1);
    stopping = true;
    log(`${signal} received; finishing the current mailbox, then exiting (press again to force)`);
  });
}

async function main(): Promise<void> {
  log(
    `started: delay ${env.providerDelayMs}ms, failure rate ${env.providerFailureRate}, lease ${env.leaseSeconds}s, call timeout ${CALL_TIMEOUT_MS}ms`,
  );
  while (!stopping) {
    try {
      const reaped = await reapExpiredLeases(workerId);
      for (const orderId of reaped) log(`${orderId} -> FAILED (lease expired)`);

      const result = await processNextOrder({
        workerId,
        leaseSeconds: env.leaseSeconds,
        callTimeoutMs: CALL_TIMEOUT_MS,
        providers,
        shouldStop: () => stopping,
        log,
      });
      if (result.kind === "idle") await sleep(POLL_INTERVAL_MS);
    } catch (err) {
      console.error(`${new Date().toISOString()} [${workerId}] loop error`, err);
      await sleep(POLL_INTERVAL_MS);
    }
  }
  log("stopped");
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
