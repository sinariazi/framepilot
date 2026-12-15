import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { AiError } from "./types.ts";
import {
  GatewayProvider,
  GatewayReservationError,
  GATEWAY_MODEL,
  PREMIUM_GATEWAY_MODEL,
  DEEPSEEK_DIRECTOR_MODEL,
  GPT5_DIRECTOR_MODEL,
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

function setup(overrides: Partial<GatewayOptions> = {}) {
  const fetchImpl = vi.fn<typeof fetch>();
  const recordUsage = vi.fn<GatewayOptions["recordUsage"]>();
  const options: GatewayOptions = {
    authorized: true,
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
  it("uses fixed HTTPS, exact model routing and structured output", async () => {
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

  it.each([
    GATEWAY_MODEL,
    PREMIUM_GATEWAY_MODEL,
    DEEPSEEK_DIRECTOR_MODEL,
  ] as const)(
    "rejects retired transport identity %s before recording usage",
    (model) => {
      const fetchImpl = vi.fn<typeof fetch>();
      const recordUsage = vi.fn<GatewayOptions["recordUsage"]>();
      expect(
        () =>
          new GatewayProvider({
            authorized: true,
            apiKey: "test-key-not-real",
            model,
            rates: {
              inputNanoUsd: 2000,
              outputNanoUsd: 14000,
              verifiedDate: new Date().toISOString().slice(0, 10),
            },
            budgetNanoUsd: 100_000_000,
            recordUsage,
            fetchImpl,
          }),
      ).toThrow("approved hosted model");
      expect(recordUsage).not.toHaveBeenCalled();
      expect(fetchImpl).not.toHaveBeenCalled();
    },
  );

  it("uses JSON mode in the first request for nested optional fields and still validates", async () => {
    const { provider, fetchImpl, recordUsage } = setup();
    const validator = z.strictObject({
      scene: z.strictObject({ text: z.string(), label: z.string().optional() }),
    });
    const jsonSchema = z.toJSONSchema(validator);
    fetchImpl.mockResolvedValueOnce(reply());
    await expect(
      provider.generate({ ...request, validator, jsonSchema }),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const body = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    expect(body.response_format).toEqual({ type: "json_object" });
    expect(body.messages[0].content).toContain(JSON.stringify(jsonSchema));
    expect(recordUsage).toHaveBeenCalledTimes(2);
  });

  it("refuses a request before network access if the budget cannot cover it", async () => {
    const { provider, fetchImpl, recordUsage } = setup({ budgetNanoUsd: 1 });
    expect(provider.canFundMinimumRequests(2048, 1)).toBe(false);
    const failure = provider.generate(request);
    await expect(failure).rejects.toBeInstanceOf(GatewayReservationError);
    await expect(failure).rejects.toMatchObject({
      code: "INVALID_REQUEST",
      requiredNanoUsd: 12_288_000,
      remainingNanoUsd: 1,
    });
    await expect(failure).rejects.toThrow("budget");
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(recordUsage).not.toHaveBeenCalled();
    expect(provider.summary().reservedNanoUsd).toBe(0);
  });

  it("continues global request numbering and never renews a restored budget", async () => {
    const first = setup({ budgetNanoUsd: 25_000_000 });
    first.fetchImpl.mockResolvedValueOnce(reply());
    await first.provider.generate(request);
    const journal = first.recordUsage.mock.calls
      .map(([event]) => JSON.stringify(event) + "\n")
      .join("");
    const next = setup({
      budgetNanoUsd: 25_000_000,
      retainedUsageJournal: journal,
    });
    expect(next.provider.summary()).toEqual(first.provider.summary());
    next.fetchImpl.mockResolvedValueOnce(reply());
    await next.provider.generate(request);
    expect(next.recordUsage.mock.calls[0]?.[0]).toMatchObject({
      event: "reserved",
      request: 2,
    });
    expect(next.provider.summary().requests).toBe(2);
    expect(next.provider.summary().estimatedReportedUsageNanoUsd).toBe(130_000);
    await expect(next.provider.generate(request)).rejects.toThrow("budget");
    expect(next.fetchImpl).toHaveBeenCalledTimes(1);
    expect(() =>
      setup({
        retainedUsageJournal:
          journal +
          JSON.stringify({ event: "unknown", request: 2, code: "TIMEOUT" }) +
          "\n",
      }),
    ).toThrow();
  });

  it("retains the entire recorded timeout reservation and never renews the cap", async () => {
    const original = setup({ budgetNanoUsd: 25_000_000 });
    original.fetchImpl.mockRejectedValueOnce(
      new AiError("TIMEOUT", "Lost response."),
    );
    await expect(original.provider.generate(request)).rejects.toMatchObject({
      code: "TIMEOUT",
    });
    const journal = original.recordUsage.mock.calls
      .map(([event]) => JSON.stringify(event) + "\n")
      .join("");
    expect(() => setup({ retainedUsageJournal: journal })).toThrow();
    expect(() =>
      setup({
        retainedTimeoutUsageJournal: journal.replace("TIMEOUT", "UNAVAILABLE"),
      }),
    ).toThrow();
    expect(() =>
      setup({
        retainedTimeoutUsageJournal: journal,
        retainedUsageJournal: journal,
      }),
    ).toThrow();
    const next = setup({
      budgetNanoUsd: 25_000_000,
      retainedTimeoutUsageJournal: journal,
    });
    expect(next.provider.summary()).toMatchObject({
      requests: 1,
      unknownRequests: 1,
      reservedNanoUsd: original.provider.summary().reservedNanoUsd,
      estimatedReportedUsageNanoUsd: 0,
      blocked: false,
    });
    next.fetchImpl.mockResolvedValueOnce(reply());
    await next.provider.generate(request);
    expect(next.recordUsage.mock.calls[0]?.[0]).toMatchObject({
      event: "reserved",
      request: 2,
    });
    expect(next.provider.summary()).toMatchObject({
      requests: 2,
      unknownRequests: 1,
      estimatedReportedUsageNanoUsd: 65_000,
      budgetNanoUsd: 25_000_000,
    });
    await expect(next.provider.generate(request)).rejects.toThrow("budget");
    expect(next.fetchImpl).toHaveBeenCalledTimes(1);
    await expect(original.provider.generate(request)).rejects.toThrow(
      "blocked",
    );
    expect(original.fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("does not refund reservations for a successful response", async () => {
    const { provider, fetchImpl } = setup({ budgetNanoUsd: 13_000_000 });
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

describe("explicit premium gateway qualification adapter", () => {
  function options() {
    return {
      authorized: true as const,
      purpose: "director" as const,
      premiumAuthorized: true as const,
      apiKey: "test-key-not-real",
      model: GPT52_DIRECTOR_MODEL as typeof GPT52_DIRECTOR_MODEL,
      rates: {
        inputNanoUsd: 1750,
        outputNanoUsd: 14000,
        verifiedDate: new Date().toISOString().slice(0, 10),
      },
      budgetNanoUsd: 300_000_000,
      recordUsage: vi.fn<GatewayOptions["recordUsage"]>(),
      fetchImpl: vi.fn<typeof fetch>(),
    };
  }

  it("uses an explicitly authorized exact model with premium accounting", async () => {
    const config = options();
    const provider = new GatewayProvider(config);
    config.fetchImpl.mockResolvedValueOnce(
      reply({ model: GPT52_DIRECTOR_MODEL }),
    );
    await expect(
      provider.generate({
        ...request,
        model: GPT52_DIRECTOR_MODEL,
        think: true,
        maxTokens: 8192,
      }),
    ).resolves.toMatchObject({ model: GPT52_DIRECTOR_MODEL });
    const body = JSON.parse(String(config.fetchImpl.mock.calls[0]![1]?.body));
    expect(body).toMatchObject({
      model: GPT52_DIRECTOR_MODEL,
      max_tokens: 8192,
      reasoning: { effort: "medium" },
    });
    expect(body).not.toHaveProperty("temperature");
    expect(provider.summary()).toMatchObject({
      model: GPT52_DIRECTOR_MODEL,
      upstream: "gateway-default",
      requests: 1,
      reservedNanoUsd: 172_032_000,
      estimatedReportedUsageNanoUsd: 455_000,
    });
    await expect(provider.generate(request)).rejects.toMatchObject({
      code: "INVALID_REQUEST",
    });
    expect(config.fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("rejects absent authorization, underpriced rates and prior journals", () => {
    const config = options();
    for (const invalid of [
      { ...config, premiumAuthorized: undefined },
      { ...config, purpose: undefined },
      { ...config, retainedUsageJournal: "" },
    ])
      expect(() => new GatewayProvider(invalid)).toThrow(/premium/i);
    expect(
      () =>
        new GatewayProvider({
          ...config,
          rates: { ...config.rates, inputNanoUsd: 60 },
        }),
    ).toThrow(/rates/i);
    expect(config.fetchImpl).not.toHaveBeenCalled();
  });

  it("blocks further premium execution on unknown HTTP outcomes", async () => {
    const config = options();
    const provider = new GatewayProvider(config);
    config.fetchImpl.mockResolvedValueOnce(new Response("", { status: 503 }));
    const selected = { ...request, model: GPT52_DIRECTOR_MODEL };
    await expect(provider.generate(selected)).rejects.toMatchObject({
      code: "HTTP_ERROR",
      status: 503,
    });
    await expect(provider.generate(selected)).rejects.toThrow("blocked");
    expect(provider.summary().unknownRequests).toBe(1);
    expect(config.fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe("explicit GPT-OSS JSON-mode qualification", () => {
  it("preserves JSON mode, reasoning removal and bounded local schema validation", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const recordUsage = vi.fn<GatewayOptions["recordUsage"]>();
    const provider = new GatewayProvider({
      authorized: true,
      purpose: "director",
      premiumAuthorized: true,
      apiKey: "test-key-not-real",
      model: GPT_OSS_DIRECTOR_MODEL,
      rates: {
        inputNanoUsd: 350,
        outputNanoUsd: 750,
        verifiedDate: new Date().toISOString().slice(0, 10),
      },
      budgetNanoUsd: 100_000_000,
      fetchImpl,
      recordUsage,
    });
    fetchImpl.mockResolvedValueOnce(
      reply({
        model: GPT_OSS_DIRECTOR_MODEL,
        choices: [
          {
            finish_reason: "stop",
            message: {
              role: "assistant",
              content: '{"text":"ok"}',
              reasoning_content: "private reasoning",
            },
          },
        ],
      }),
    );
    await expect(
      provider.generate({
        ...request,
        model: GPT_OSS_DIRECTOR_MODEL,
        maxTokens: 8000,
        think: true,
      }),
    ).resolves.toMatchObject({
      model: GPT_OSS_DIRECTOR_MODEL,
      data: { text: "ok" },
      metrics: { reasoningRemoved: true },
    });
    const body = JSON.parse(String(fetchImpl.mock.calls[0]![1]?.body));
    expect(body).toMatchObject({
      model: GPT_OSS_DIRECTOR_MODEL,
      max_tokens: 8000,
      reasoning: { effort: "medium" },
      response_format: { type: "json_object" },
    });
    expect(body).not.toHaveProperty("providerOptions");
    expect(body.messages[0].content).toContain(
      JSON.stringify(request.jsonSchema),
    );
    expect(recordUsage.mock.invocationCallOrder[0]).toBeLessThan(
      fetchImpl.mock.invocationCallOrder[0]!,
    );
    await expect(
      provider.generate({
        ...request,
        model: GPT_OSS_DIRECTOR_MODEL,
        maxTokens: 8192,
      }),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe("access-qualified OpenAI model choices", () => {
  for (const model of [
    GPT5_DIRECTOR_MODEL,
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
          purpose: "director" as const,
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
