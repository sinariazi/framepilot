import { setTimeout as sleep } from "node:timers/promises";
import { describe, expect, it, vi } from "vitest";
import { DurableJobQueue, LeaseLostError } from "@framepilot/storage";
import { QwenBatchFailure } from "@framepilot/media";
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
    deferQwen: vi.fn().mockResolvedValue(undefined),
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
  it("defers a Qwen baseline failure without spending a retry, but stops a synthesis failure", async () => {
    const queue = queueFixture();
    queue.claim.mockResolvedValue({
      ...job,
      input: {
        kind: "prepare-media",
        narrationSettings: { voiceId: "sina_clone_v1", speed: 1 },
      },
    });
    const handler = vi.fn(async () => {
      throw new QwenBatchFailure("QWEN_SWAP");
    });
    await runWorker(
      queue as unknown as DurableJobQueue,
      { "prepare-media": handler },
      options(),
    );
    expect(queue.deferQwen).toHaveBeenCalledWith(
      { id: job.id, token: job.leaseToken },
      "QWEN_SWAP",
    );
    expect(queue.fail).not.toHaveBeenCalled();
    handler.mockRejectedValueOnce(new QwenBatchFailure("QWEN_SWAP_GROWTH"));
    await runWorker(
      queue as unknown as DurableJobQueue,
      { "prepare-media": handler },
      options(),
    );
    expect(queue.fail).toHaveBeenCalledWith(
      { id: job.id, token: job.leaseToken },
      "QWEN_SWAP_GROWTH",
      false,
    );
    expect(queue.deferQwen).toHaveBeenCalledTimes(1);
  });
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
