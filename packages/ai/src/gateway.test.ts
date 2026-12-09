import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  GatewayProvider,
  RETIRED_QWEN4_MODEL,
  RETIRED_SOL_MODEL,
  RETIRED_DEEPSEEK_MODEL,
  GPT52_DIRECTOR_MODEL,
  GPT5_MINI_DIRECTOR_MODEL,
  GPT_OSS_DIRECTOR_MODEL,
  advancedDirectorModels,
  type GatewayOptions,
} from "./gateway.ts";

const validator = z.strictObject({ text: z.string() });
const request = {
  model: GPT5_MINI_DIRECTOR_MODEL,
  messages: [{ role: "user" as const, content: "Return an object." }],
  jsonSchema: z.toJSONSchema(validator),
  validator,
  maxTokens: 2048,
};
const reply = (overrides: Record<string, unknown> = {}) =>
  new Response(
    JSON.stringify({
      model: GPT5_MINI_DIRECTOR_MODEL,
      choices: [
        {
          finish_reason: "stop",
          message: { role: "assistant", content: '{"text":"ok"}' },
        },
      ],
      usage: { prompt_tokens: 100, completion_tokens: 20 },
      ...overrides,
    }),
  );

function setup(
  overrides: Partial<GatewayOptions<typeof GPT5_MINI_DIRECTOR_MODEL>> = {},
) {
  const fetchImpl = vi.fn<typeof fetch>();
  const recordUsage = vi.fn<GatewayOptions["recordUsage"]>();
  const options: GatewayOptions<typeof GPT5_MINI_DIRECTOR_MODEL> = {
    authorized: true,
    premiumAuthorized: true,
    apiKey: "test-key-not-real",
    model: GPT5_MINI_DIRECTOR_MODEL,
    rates: {
      inputNanoUsd: 250,
      outputNanoUsd: 2000,
      verifiedDate: new Date().toISOString().slice(0, 10),
    },
    budgetNanoUsd: 100_000_000,
    recordUsage,
    fetchImpl,
    ...overrides,
  };
  return { provider: new GatewayProvider(options), fetchImpl, recordUsage };
}

describe("explicit hosted qualification adapter", () => {
  it("uses fixed HTTPS, explicit same-model routing and structured output", async () => {
    const { provider, fetchImpl, recordUsage } = setup();
    fetchImpl.mockResolvedValueOnce(reply());
    const result = await provider.generate(request);
    expect(result.data).toEqual({ text: "ok" });
    expect(result.metrics.promptTokens).toBe(100);
    expect(result.metrics.outputTokens).toBe(20);
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("https://ai-gateway.vercel.sh/v1/chat/completions");
    expect(init?.redirect).toBe("error");
    expect(init?.headers).toMatchObject({
      authorization: "Bearer test-key-not-real",
    });
    expect(JSON.parse(String(init?.body))).toMatchObject({
      model: GPT5_MINI_DIRECTOR_MODEL,
      max_tokens: 2048,
      response_format: {
        type: "json_schema",
        json_schema: { strict: true, schema: request.jsonSchema },
      },
      reasoning: { effort: "none" },
    });
    expect(recordUsage.mock.invocationCallOrder[0]).toBeLessThan(
      fetchImpl.mock.invocationCallOrder[0]!,
    );
    expect(provider.summary().estimatedReportedUsageNanoUsd).toBe(65_000);
    expect(JSON.stringify(provider)).not.toContain("test-key");
  });

  it("does not imply catalog access or unload remote weights", async () => {
    const { provider, fetchImpl } = setup();
    expect(await provider.listModels()).toEqual([
      { name: GPT5_MINI_DIRECTOR_MODEL },
    ]);
    await provider.unload();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("refuses a request before network access if the budget cannot cover it", async () => {
    const { provider, fetchImpl, recordUsage } = setup({ budgetNanoUsd: 1 });
    await expect(provider.generate(request)).rejects.toThrow("budget");
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(recordUsage).not.toHaveBeenCalled();
  });

  it("does not reopen retained journals on a new hosted provider", () => {
    expect(() => setup({ retainedUsageJournal: "" })).toThrow(/premium/i);
    expect(() => setup({ retainedTimeoutUsageJournal: "" })).toThrow(
      /premium/i,
    );
    expect(() => setup({ premiumAuthorized: undefined })).toThrow(/premium/i);
  });

  it("does not refund reservations for a successful response", async () => {
    const { provider, fetchImpl } = setup({ budgetNanoUsd: 20_000_000 });
    fetchImpl.mockResolvedValueOnce(reply());
    await provider.generate(request);
    await expect(provider.generate(request)).rejects.toThrow("budget");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("refuses to transmit data if the durable reservation write fails", async () => {
    const { provider, fetchImpl } = setup({
      recordUsage: () => {
        throw new Error("private journal failure");
      },
    });
    await expect(provider.generate(request)).rejects.toMatchObject({
      code: "UNAVAILABLE",
    });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(provider.summary().blocked).toBe(true);
  });

  it.each([401, 403, 404, 429, 503])(
    "maps HTTP %i without logging remote bodies or retrying",
    async (status) => {
      const { provider, fetchImpl, recordUsage } = setup();
      fetchImpl.mockResolvedValueOnce(
        new Response("secret response", { status }),
      );
      await expect(
        provider.generate({ ...request, maxAttempts: 2 }),
      ).rejects.toMatchObject({
        status,
        code: status === 404 ? "MODEL_NOT_FOUND" : "HTTP_ERROR",
      });
      expect(fetchImpl).toHaveBeenCalledTimes(1);
      expect(recordUsage).toHaveBeenLastCalledWith({
        event: "unknown",
        request: 1,
        code: status === 404 ? "MODEL_NOT_FOUND" : "HTTP_ERROR",
      });
      await expect(provider.generate(request)).rejects.toThrow("blocked");
    },
  );

  it("rejects model changes and missing usage without further calls", async () => {
    for (const overrides of [{ model: "different/model" }, { usage: null }]) {
      const { provider, fetchImpl } = setup();
      fetchImpl.mockResolvedValueOnce(reply(overrides));
      await expect(provider.generate(request)).rejects.toMatchObject({
        code: "INVALID_RESPONSE",
      });
      expect(provider.summary().blocked).toBe(true);
    }
  });

  it("rejects invalid domain data but retains its reported usage for a bounded repair", async () => {
    const { provider, fetchImpl, recordUsage } = setup();
    fetchImpl.mockResolvedValueOnce(
      reply({
        choices: [
          {
            finish_reason: "stop",
            message: { role: "assistant", content: "{}" },
          },
        ],
      }),
    );
    await expect(provider.generate(request)).rejects.toMatchObject({
      code: "SCHEMA_INVALID",
    });
    expect(recordUsage).toHaveBeenLastCalledWith(
      expect.objectContaining({ event: "settled", outputTokens: 20 }),
    );
    expect(provider.summary().blocked).toBe(false);
  });

  it("fails closed on truncation and records usage", async () => {
    const { provider, fetchImpl } = setup();
    fetchImpl.mockResolvedValueOnce(
      reply({
        choices: [
          {
            finish_reason: "length",
            message: { role: "assistant", content: "{" },
          },
        ],
      }),
    );
    await expect(provider.generate(request)).rejects.toMatchObject({
      code: "GENERATION_FAILED",
      completionReason: "length",
    });
    expect(provider.summary().estimatedReportedUsageNanoUsd).toBe(65_000);
  });

  it("rejects pre-cancellation and a model override without sending a request", async () => {
    const { provider, fetchImpl } = setup();
    const abort = new AbortController();
    abort.abort();
    await expect(
      provider.generate({ ...request, signal: abort.signal }),
    ).rejects.toMatchObject({
      code: "ABORTED",
    });
    await expect(
      provider.generate({ ...request, model: "other/model" }),
    ).rejects.toMatchObject({
      code: "INVALID_REQUEST",
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("locks the run after an ambiguous transport failure", async () => {
    const { provider, fetchImpl } = setup();
    fetchImpl.mockRejectedValueOnce(new Error("secret transport detail"));
    await expect(provider.generate(request)).rejects.toMatchObject({
      code: "UNAVAILABLE",
    });
    expect(provider.summary().blocked).toBe(true);
    await expect(provider.generate(request)).rejects.toThrow("blocked");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("cancels active requests and retains the uncertain billing reservation", async () => {
    const { provider, fetchImpl, recordUsage } = setup();
    const controller = new AbortController();
    fetchImpl.mockImplementationOnce(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener(
            "abort",
            () => reject(new Error("cancelled transport")),
            { once: true },
          );
        }),
    );
    const running = provider.generate({
      ...request,
      signal: controller.signal,
    });
    controller.abort();
    await expect(running).rejects.toMatchObject({ code: "ABORTED" });
    expect(recordUsage).toHaveBeenLastCalledWith({
      event: "unknown",
      request: 1,
      code: "ABORTED",
    });
    expect(provider.summary().unknownRequests).toBe(1);
    expect(provider.summary().reservedNanoUsd).toBeGreaterThan(0);
    expect(provider.summary().blocked).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("blocks further calls when reported usage exceeds the allowance", async () => {
    const { provider, fetchImpl, recordUsage } = setup();
    fetchImpl.mockResolvedValueOnce(
      reply({ usage: { prompt_tokens: 100, completion_tokens: 2049 } }),
    );
    await expect(provider.generate(request)).rejects.toThrow("allowance");
    expect(recordUsage).toHaveBeenLastCalledWith(
      expect.objectContaining({ event: "settled", outputTokens: 2049 }),
    );
    expect(provider.summary().blocked).toBe(true);
    expect(provider.summary().unknownRequests).toBe(0);
    await expect(provider.generate(request)).rejects.toThrow("blocked");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("sends a bounded reasoning request only when explicitly requested", async () => {
    const { provider, fetchImpl } = setup();
    fetchImpl.mockResolvedValueOnce(reply());
    await provider.generate({
      ...request,
      think: true,
      maxTokens: 8192,
      contextTokens: 12288,
    });
    expect(JSON.parse(String(fetchImpl.mock.calls[0]![1]?.body))).toMatchObject(
      {
        max_tokens: 8192,
        reasoning: { effort: "medium" },
      },
    );
  });

  it("requires nonempty credentials and current positive rates", () => {
    expect(() => setup({ apiKey: "" })).toThrow("authorization");
    expect(() =>
      setup({
        rates: {
          inputNanoUsd: 250,
          outputNanoUsd: 2000,
          verifiedDate: "2020-01-01",
        },
      }),
    ).toThrow("verified");
    expect(() =>
      setup({
        rates: {
          inputNanoUsd: 0,
          outputNanoUsd: 2000,
          verifiedDate: new Date().toISOString().slice(0, 10),
        },
      }),
    ).toThrow("rate");
  });
});

describe("historical models are not executable", () => {
  it.each([
    RETIRED_QWEN4_MODEL,
    RETIRED_SOL_MODEL,
    RETIRED_DEEPSEEK_MODEL,
    "minimax/minimax-m2.7",
  ])("rejects %s before reserving or transmitting", (model) => {
    const fetchImpl = vi.fn<typeof fetch>();
    const recordUsage = vi.fn();
    expect(
      () =>
        new GatewayProvider({
          authorized: true,
          premiumAuthorized: true,
          model: model as typeof RETIRED_QWEN4_MODEL,
          apiKey: "test-key-not-real",
          rates: {
            inputNanoUsd: 2000,
            outputNanoUsd: 10000,
            verifiedDate: new Date().toISOString().slice(0, 10),
          },
          budgetNanoUsd: 500_000_000,
          fetchImpl,
          recordUsage,
        }),
    ).toThrow("retired or not on the active allowlist");
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(recordUsage).not.toHaveBeenCalled();
  });
});

describe("access-qualified OpenAI model choices", () => {
  for (const model of [
    GPT52_DIRECTOR_MODEL,
    GPT5_MINI_DIRECTOR_MODEL,
    GPT_OSS_DIRECTOR_MODEL,
  ] as const) {
    it(
      "uses explicit identity, default gateway routing and local validation for " +
        model,
      async () => {
        const config = advancedDirectorModels[model];
        const fetchImpl = vi.fn<typeof fetch>();
        const recordUsage = vi.fn<GatewayOptions["recordUsage"]>();
        const options = {
          authorized: true as const,
          premiumAuthorized: true as const,
          model,
          apiKey: "test-key-not-real",
          rates: {
            inputNanoUsd: config.inputNanoUsd,
            outputNanoUsd: config.outputNanoUsd,
            verifiedDate: new Date().toISOString().slice(0, 10),
          },
          budgetNanoUsd: 1_000_000_000,
          fetchImpl,
          recordUsage,
        };
        expect(
          () =>
            new GatewayProvider({
              ...options,
              rates: {
                ...options.rates,
                inputNanoUsd: config.inputNanoUsd - 1,
              },
            }),
        ).toThrow();
        const provider = new GatewayProvider(options);
        fetchImpl.mockResolvedValueOnce(reply({ model }));
        await expect(
          provider.generate({
            ...request,
            model,
            maxTokens: config.directorOutputTokens,
            think: true,
          }),
        ).resolves.toMatchObject({ model, data: { text: "ok" } });
        const body = JSON.parse(String(fetchImpl.mock.calls[0]![1]?.body));
        expect(body).toMatchObject({
          model,
          max_tokens: config.directorOutputTokens,
          reasoning: { effort: "medium" },
          response_format: {
            type: config.jsonMode ? "json_object" : "json_schema",
          },
        });
        expect(body).not.toHaveProperty("providerOptions");
        expect(body).not.toHaveProperty("temperature");
        if (config.jsonMode)
          expect(body.messages[0].content).toContain(
            JSON.stringify(request.jsonSchema),
          );
        expect(provider.summary()).toMatchObject({
          upstream: "gateway-default",
          model,
          requests: 1,
        });
        expect(recordUsage.mock.invocationCallOrder[0]).toBeLessThan(
          fetchImpl.mock.invocationCallOrder[0]!,
        );
        fetchImpl.mockResolvedValueOnce(
          reply({
            model,
            choices: [
              {
                finish_reason: "stop",
                message: { role: "assistant", content: '{"unexpected":true}' },
              },
            ],
          }),
        );
        await expect(
          provider.generate({
            ...request,
            model,
            maxTokens: config.directorOutputTokens,
          }),
        ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
        expect(fetchImpl).toHaveBeenCalledTimes(2);
      },
    );
  }
});
