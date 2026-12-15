import { setTimeout as sleep } from "node:timers/promises";
import { describe, expect, it, vi } from "vitest";
import { DurableJobQueue, LeaseLostError } from "@framepilot/storage";
import { runWorker } from "./worker.ts";

const job = {
  id: "f8d321d6-9b83-418f-82d5-7b39bbc432e1",
  leaseToken: "a1b321d6-9b83-418f-82d5-7b39bbc432e1",
  status: "running",
  input: { kind: "generate-storyboard" },
};
function queueFixture() {
  const queue = {
    claim: vi.fn().mockResolvedValue(job),
    heartbeat: vi.fn().mockResolvedValue(job),
    progress: vi.fn().mockResolvedValue(undefined),
    acknowledgeCancellation: vi.fn().mockResolvedValue(false),
    complete: vi.fn().mockResolvedValue(undefined),
    fail: vi.fn().mockResolvedValue(undefined),
  };
  return queue;
}
const options = () => ({
  workerId: "b1b321d6-9b83-418f-82d5-7b39bbc432e1",
  leaseMs: 9000,
  signal: new AbortController().signal,
  once: true,
});

describe("production heartbeat faults", () => {
  it("recovers one transient fault without interrupting the handler", async () => {
    const queue = queueFixture();
    queue.heartbeat.mockRejectedValueOnce(new Error("temporary fault"));
    const handler = vi.fn(async ({ signal }: { signal: AbortSignal }) => {
      await sleep(2500, undefined, { signal });
    });
    await runWorker(
      queue as unknown as DurableJobQueue,
      { "generate-storyboard": handler },
      options(),
    );
    expect(queue.heartbeat).toHaveBeenCalledTimes(2);
    expect(queue.complete).toHaveBeenCalledOnce();
    expect(queue.fail).not.toHaveBeenCalled();
  }, 10000);

  it("aborts immediately on confirmed lease ownership loss", async () => {
    const queue = queueFixture();
    queue.heartbeat.mockRejectedValueOnce(new LeaseLostError());
    const handler = vi.fn(async ({ signal }: { signal: AbortSignal }) => {
      await sleep(5000, undefined, { signal });
    });
    await runWorker(
      queue as unknown as DurableJobQueue,
      { "generate-storyboard": handler },
      options(),
    );
    expect(queue.heartbeat).toHaveBeenCalledOnce();
    expect(queue.complete).not.toHaveBeenCalled();
    expect(queue.fail).not.toHaveBeenCalled();
  }, 10000);
});
