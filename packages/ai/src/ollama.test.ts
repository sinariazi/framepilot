import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { OllamaProvider, parseStructuredContent } from "./index.ts";
import { schemaIssueSummary } from "./ollama.ts";

const validator = z.strictObject({ answer: z.string().min(1) });
const input = {
  messages: [{ role: "user" as const, content: "Answer in JSON." }],
  jsonSchema: z.toJSONSchema(validator),
  validator,
};
const response = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });
const envelope = (content = '{"answer":"yes"}') => ({
  model: "gemma4:12b",
  done: true,
  done_reason: "stop",
  message: { role: "assistant", content },
  total_duration: 2e9,
  eval_count: 20,
  eval_duration: 1e9,
});
const setup = (fetchImpl: typeof fetch) =>
  new OllamaProvider({
    baseUrl: "http://127.0.0.1:11434",
    model: "gemma4:12b",
    fetchImpl,
  });

describe("Ollama adapter", () => {
  it("discovers installed models", async () => {
    const mock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        response({ models: [{ name: "gemma4:12b", size: 2500 }] }),
      );
    expect(await setup(mock).listModels()).toEqual([
      { name: "gemma4:12b", sizeBytes: 2500, digest: undefined },
    ]);
    expect(mock.mock.calls[0]?.[0]).toBe("http://127.0.0.1:11434/api/tags");
  });
  it("sends schema-constrained non-streaming chat and returns typed data and metrics", async () => {
    const mock = vi.fn<typeof fetch>().mockResolvedValue(response(envelope()));
    const result = await setup(mock).generate(input);
    expect(result.data).toEqual({ answer: "yes" });
    expect(result.metrics.tokensPerSecond).toBe(20);
    expect(result.metrics.serverTotalMs).toBe(2000);
    expect(JSON.parse(String(mock.mock.calls[0]?.[1]?.body))).toMatchObject({
      model: "gemma4:12b",
      format: input.jsonSchema,
      stream: false,
      think: false,
      keep_alive: 0,
    });
  });
  it("captures opt-in parsed JSON and domain issues before rejection without exposing reasoning in evidence", async () => {
    const raw = { answer: "no" };
    const mock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        response({
          ...envelope(JSON.stringify(raw)),
          message: {
            ...envelope(JSON.stringify(raw)).message,
            thinking: "private reasoning",
          },
        }),
      );
    const observe = vi.fn();
    const constrained = validator.superRefine((_value, ctx) =>
      ctx.addIssue({
        code: "custom",
        path: ["answer"],
        message: "Expected approved answer.",
      }),
    );
    await expect(
      setup(mock).generate({
        ...input,
        validator: constrained,
        onStructuredResponse: observe,
      }),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
    expect(mock).toHaveBeenCalledTimes(1);
    expect(observe).toHaveBeenCalledExactlyOnceWith({
      model: "gemma4:12b",
      value: raw,
      validation: {
        passed: false,
        issues: [
          {
            path: ["answer"],
            code: "custom",
            message: "Expected approved answer.",
          },
        ],
      },
    });
    expect(JSON.stringify(observe.mock.calls)).not.toContain(
      "private reasoning",
    );
    expect(
      JSON.parse(String(mock.mock.calls[0]?.[1]?.body)),
    ).not.toHaveProperty("onStructuredResponse");
  });
  it("captures raw accepted JSON independently of validation transforms", async () => {
    const mock = vi.fn<typeof fetch>().mockResolvedValue(response(envelope()));
    const observe = vi.fn();
    const result = await setup(mock).generate({
      ...input,
      validator: validator.transform((value) => ({
        answer: value.answer.toUpperCase(),
      })),
      onStructuredResponse: observe,
    });
    expect(result.data).toEqual({ answer: "YES" });
    expect(observe).toHaveBeenCalledExactlyOnceWith({
      model: "gemma4:12b",
      value: { answer: "yes" },
      validation: { passed: true },
    });
  });
  it("supports opt-in reasoning without exposing reasoning text", async () => {
    const mock = vi.fn<typeof fetch>().mockResolvedValue(
      response({
        ...envelope(),
        message: {
          ...envelope().message,
          thinking: "internal reasoning text",
        },
      }),
    );

    const result = await setup(mock).generate({
      ...input,
      think: true,
    });

    const body = JSON.parse(String(mock.mock.calls[0]?.[1]?.body));

    expect(body.think).toBe(true);
    expect(result.data).toEqual({ answer: "yes" });
    expect(result.metrics.reasoningRemoved).toBe(true);
    expect(JSON.stringify(result)).not.toContain("internal reasoning text");
  });

  it("supports bounded opt-in context without changing defaults", async () => {
    const mock = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => response(envelope()));
    const provider = setup(mock);
    await provider.generate(input);
    await provider.generate({ ...input, contextTokens: 12288 });
    expect(
      JSON.parse(String(mock.mock.calls[0]?.[1]?.body)).options.num_ctx,
    ).toBeUndefined();
    expect(
      JSON.parse(String(mock.mock.calls[1]?.[1]?.body)).options.num_ctx,
    ).toBe(12288);
    await expect(
      provider.generate({ ...input, contextTokens: 2048 }),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    expect(mock).toHaveBeenCalledTimes(2);
  });

  it("rejects retired Qwen before any network request", async () => {
    const mock = vi.fn<typeof fetch>();
    await expect(
      setup(mock).generate({ ...input, model: "qwen3:4b" }),
    ).rejects.toThrow("Select the approved Ollama model.");
    expect(mock).not.toHaveBeenCalled();
  });

  it("honors an explicit model", async () => {
    const mock = vi.fn<typeof fetch>().mockResolvedValue(response(envelope()));
    await setup(mock).generate({ ...input, model: "gemma4:12b" });
    expect(JSON.parse(String(mock.mock.calls[0]?.[1]?.body)).model).toBe(
      "gemma4:12b",
    );
  });
  it("rejects unapproved defaults, overrides and changed response identities", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const provider = new OllamaProvider({
      baseUrl: "http://127.0.0.1:11434",
      model: "other:latest",
      fetchImpl,
    });
    await expect(provider.generate(input)).rejects.toMatchObject({
      code: "INVALID_REQUEST",
    });
    await expect(
      setup(fetchImpl).generate({ ...input, model: "other:latest" }),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    expect(fetchImpl).not.toHaveBeenCalled();

    fetchImpl.mockResolvedValueOnce(
      response({ ...envelope(), model: "other:latest" }),
    );
    await expect(setup(fetchImpl).generate(input)).rejects.toMatchObject({
      code: "INVALID_RESPONSE",
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
  it("handles unavailable servers without exposing raw errors", async () => {
    const mock = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new Error("private connection data"));
    await expect(setup(mock).generate(input)).rejects.toMatchObject({
      code: "UNAVAILABLE",
      message:
        "Cannot reach Ollama. Check the local service and configured URL.",
    });
  });
  it("reports a missing model", async () => {
    await expect(
      setup(
        vi
          .fn<typeof fetch>()
          .mockResolvedValue(response({ error: "private" }, 404)),
      ).generate(input),
    ).rejects.toMatchObject({ code: "MODEL_NOT_FOUND" });
  });
  it("rejects malformed model lists", async () => {
    await expect(
      setup(
        vi.fn<typeof fetch>().mockResolvedValue(response({ models: [{}] })),
      ).listModels(),
    ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
  });
  it("rejects malformed HTTP JSON", async () => {
    await expect(
      setup(
        vi.fn<typeof fetch>().mockResolvedValue(new Response("not-json")),
      ).generate(input),
    ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
  });
  it("rejects malformed generated JSON", async () => {
    await expect(
      setup(
        vi
          .fn<typeof fetch>()
          .mockResolvedValue(response(envelope('{"answer":'))),
      ).generate(input),
    ).rejects.toMatchObject({ code: "INVALID_JSON" });
  });
  it("rejects structurally invalid JSON", async () => {
    await expect(
      setup(
        vi
          .fn<typeof fetch>()
          .mockResolvedValue(response(envelope('{"answer":3}'))),
      ).generate(input),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
  });
  it("reports bounded validation paths without echoing model values", async () => {
    const schema = z.strictObject({
      scenes: z.array(z.strictObject({ id: z.string() })),
    });
    const data = { scenes: [{ id: 5 }] };
    const mock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(response(envelope(JSON.stringify(data))));
    await expect(
      setup(mock).generate({
        ...input,
        validator: schema,
        jsonSchema: z.toJSONSchema(schema),
      }),
    ).rejects.toMatchObject({
      code: "SCHEMA_INVALID",
      message: expect.stringContaining("scenes.0.id (invalid_type)"),
    });
    const dynamic = z.record(z.string(), z.number()).safeParse({
      "untrusted instruction": "secret value",
    });
    if (dynamic.success) throw Error("Expected invalid data");
    expect(schemaIssueSummary(dynamic.error)).toBe("? (invalid_type)");
  });
  it("rejects truncated generations even if JSON looks valid", async () => {
    await expect(
      setup(
        vi
          .fn<typeof fetch>()
          .mockResolvedValue(
            response({ ...envelope(), done_reason: "length" }),
          ),
      ).generate(input),
    ).rejects.toMatchObject({
      code: "GENERATION_FAILED",
      completionReason: "length",
      message: expect.stringContaining("output tokens: 20"),
    });
  });
  it("handles legacy reasoning without returning it", async () => {
    const result = await setup(
      vi
        .fn<typeof fetch>()
        .mockResolvedValue(
          response(
            envelope('<think>private reasoning</think>{"answer":"yes"}'),
          ),
        ),
    ).generate(input);
    expect(result.data).toEqual({ answer: "yes" });
    expect(result.metrics.reasoningRemoved).toBe(true);
    expect(JSON.stringify(result)).not.toContain("private reasoning");
  });
  it("supports a closing-only reasoning marker and fenced JSON", () => {
    expect(
      parseStructuredContent(
        "reasoning</think>\n" +
          "\x60\x60\x60json\n" +
          '{"answer":"yes"}' +
          "\n\x60\x60\x60",
      ),
    ).toEqual({ value: { answer: "yes" }, reasoningRemoved: true });
    expect(
      parseStructuredContent('{"answer":"literal </think>"}').value,
    ).toEqual({ answer: "literal </think>" });
    expect(() =>
      parseStructuredContent('extra text {"answer":"yes"}'),
    ).toThrow();
  });
  it("handles cancellation before a request", async () => {
    const mock = vi.fn<typeof fetch>();
    const controller = new AbortController();
    controller.abort();
    await expect(
      setup(mock).generate({ ...input, signal: controller.signal }),
    ).rejects.toMatchObject({ code: "ABORTED" });
    expect(mock).not.toHaveBeenCalled();
  });
  const waitingFetch: typeof fetch = (_url, init) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener(
        "abort",
        () => reject(new Error("aborted")),
        { once: true },
      );
    });
  it("handles cancellation during a request", async () => {
    const controller = new AbortController();
    const promise = setup(waitingFetch).generate({
      ...input,
      signal: controller.signal,
    });
    controller.abort();
    await expect(promise).rejects.toMatchObject({ code: "ABORTED" });
  });
  it("enforces the inference timeout", async () => {
    // AbortSignal.timeout uses an unref'ed timer; keep the test process alive until it fires.
    const keepAlive = setInterval(() => undefined, 100);
    try {
      await expect(
        setup(waitingFetch).generate({ ...input, timeoutMs: 10 }),
      ).rejects.toMatchObject({ code: "TIMEOUT" });
    } finally {
      clearInterval(keepAlive);
    }
  });
  it("bounds explicit transient HTTP retries", async () => {
    const mock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(response({}, 503))
      .mockResolvedValueOnce(response(envelope()));
    expect(
      (await setup(mock).generate({ ...input, maxAttempts: 2 })).metrics
        .attempts,
    ).toBe(2);
    expect(mock).toHaveBeenCalledTimes(2);
  });
  it("does not retry malformed model output", async () => {
    const mock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(response(envelope("broken")));
    await expect(
      setup(mock).generate({ ...input, maxAttempts: 2 }),
    ).rejects.toMatchObject({ code: "INVALID_JSON" });
    expect(mock).toHaveBeenCalledTimes(1);
  });
  it("rejects oversized responses", async () => {
    const mock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("x".repeat(2 * 1024 * 1024 + 1)));
    await expect(setup(mock).generate(input)).rejects.toMatchObject({
      code: "INVALID_RESPONSE",
    });
  });
  it("does not unload unrelated running models", async () => {
    const mock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(response({ models: [{ name: "other:latest" }] }));
    expect(await setup(mock).releaseIfRunning()).toBe("not-loaded");
    expect(mock).toHaveBeenCalledTimes(1);
    expect(mock.mock.calls[0]?.[0]).toBe("http://127.0.0.1:11434/api/ps");
  });
  it("releases the configured model and checks the running list again", async () => {
    const mock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        response({
          models: [{ name: "gemma4:12b" }, { name: "other:latest" }],
        }),
      )
      .mockResolvedValueOnce(response({ done: true, done_reason: "unload" }))
      .mockResolvedValueOnce(response({ models: [{ name: "other:latest" }] }));
    expect(await setup(mock).releaseIfRunning()).toBe("released");
    expect(JSON.parse(String(mock.mock.calls[1]?.[1]?.body))).toMatchObject({
      model: "gemma4:12b",
      keep_alive: 0,
    });
    expect(mock).toHaveBeenCalledTimes(3);
  });
  it("does not claim release while the model remains loaded", async () => {
    const mock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(response({ models: [{ name: "gemma4:12b" }] }))
      .mockResolvedValueOnce(response({ done: true, done_reason: "unload" }))
      .mockResolvedValueOnce(response({ models: [{ name: "gemma4:12b" }] }));
    expect(await setup(mock).releaseIfRunning()).toBe("unconfirmed");
  });
  it("handles malformed running model discovery", async () => {
    const mock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(response({ models: [{}] }));
    await expect(setup(mock).releaseIfRunning()).rejects.toMatchObject({
      code: "INVALID_RESPONSE",
    });
    expect(mock).toHaveBeenCalledTimes(1);
  });
  it("requests explicit model unloading", async () => {
    const mock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(response({ done: true, done_reason: "unload" }));
    await setup(mock).unload();
    expect(mock.mock.calls[0]?.[0]).toBe("http://127.0.0.1:11434/api/generate");
    expect(JSON.parse(String(mock.mock.calls[0]?.[1]?.body))).toMatchObject({
      model: "gemma4:12b",
      keep_alive: 0,
    });
  });
  it("rejects credentialed or path-bearing base URLs", () => {
    expect(
      () =>
        new OllamaProvider({
          baseUrl: "http://user:password@localhost:11434",
          model: "gemma4:12b",
        }),
    ).toThrow();
  });
});

describe("Ollama response stream boundary", () => {
  it("cancels an oversized streamed response without trusting Content-Length", async () => {
    const cancel = vi.fn();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(1024 * 1024));
        controller.enqueue(new Uint8Array(1024 * 1024));
        controller.enqueue(new Uint8Array(1));
      },
      cancel,
    });
    const mock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(stream, {
        headers: { "content-length": "1" },
      }),
    );
    await expect(setup(mock).listModels()).rejects.toMatchObject({
      code: "INVALID_RESPONSE",
    });
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("preserves Unicode split across HTTP response chunks and disallows redirects", async () => {
    const bytes = new TextEncoder().encode(
      JSON.stringify(envelope('{"answer":"café"}')),
    );
    const split = bytes.indexOf(0xc3) + 1;
    expect(split).toBeGreaterThan(0);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.subarray(0, split));
        controller.enqueue(bytes.subarray(split));
        controller.close();
      },
    });
    const mock = vi.fn<typeof fetch>().mockResolvedValue(new Response(stream));
    expect((await setup(mock).generate(input)).data).toEqual({
      answer: "café",
    });
    expect(mock.mock.calls[0]?.[1]?.redirect).toBe("error");
  });
});

describe("Ollama privacy boundary", () => {
  it("rejects remote destinations before fetch even if a caller bypasses runtime config", () => {
    const fetchImpl = vi.fn<typeof fetch>();
    for (const baseUrl of [
      "https://remote.example",
      "http://192.168.1.20:11434",
      "http://host.docker.internal:11434",
    ]) {
      expect(
        () => new OllamaProvider({ baseUrl, model: "gemma4:12b", fetchImpl }),
      ).toThrow("FRAMEPILOT_ALLOW_REMOTE_OLLAMA=1");
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("accepts the exact host bridge only with permission and refuses remote cleartext", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(response({ models: [] }));
    const provider = new OllamaProvider({
      baseUrl: "http://host.docker.internal:11434",
      model: "gemma4:12b",
      access: { allowHostBridge: true },
      fetchImpl,
    });
    await provider.listModels();
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      "http://host.docker.internal:11434/api/tags",
    );
    expect(
      () =>
        new OllamaProvider({
          baseUrl: "http://remote.example",
          model: "gemma4:12b",
          access: { allowRemote: true },
          fetchImpl,
        }),
    ).toThrow("requires HTTPS");
  });

  it("sends explicitly consented HTTPS inference to the configured origin only", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(response(envelope()));
    const provider = new OllamaProvider({
      baseUrl: "https://remote.example",
      model: "gemma4:12b",
      access: { allowRemote: true },
      fetchImpl,
    });
    expect((await provider.generate(input)).data).toEqual({ answer: "yes" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      "https://remote.example/api/chat",
    );
    expect(fetchImpl.mock.calls[0]?.[1]?.redirect).toBe("error");
  });

  it("blocks cloud configuration and per-request overrides including explicit release", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    expect(
      () =>
        new OllamaProvider({
          baseUrl: "http://127.0.0.1:11434",
          model: "example:cloud",
          fetchImpl,
        }),
    ).toThrow("Cloud model selection requires");
    const provider = setup(fetchImpl);
    await expect(
      provider.generate({ ...input, model: "example:cloud" }),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    await expect(provider.unload("example-cloud:latest")).rejects.toMatchObject(
      { code: "INVALID_REQUEST" },
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("copies the explicit policy so later caller mutation cannot grant consent", async () => {
    const access = { allowRemote: false };
    const fetchImpl = vi.fn<typeof fetch>();
    const provider = new OllamaProvider({
      baseUrl: "http://localhost:11434",
      model: "gemma4:12b",
      access,
      fetchImpl,
    });
    access.allowRemote = true;
    await expect(
      provider.generate({ ...input, model: "example:cloud" }),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
