import { expect, test } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import {
  APPROVED_LOCAL_MODEL,
  StoredChannelProfileSchema,
  CreateChannelDraftResponseSchema,
  StoredCreatorChannelV1Schema,
  ProjectListResponseSchema,
} from "../packages/schemas/src/index";
import techInput from "../examples/channel-systems-of-tomorrow.json" with { type: "json" };
import humanInput from "../examples/channel-the-human-paradox.json" with { type: "json" };

const origin = "http://127.0.0.1:3102";
test("actual creator library and shared saved-theme draft form", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin === origin
      ? route.continue()
      : route.abort(),
  );
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Main navigation" });
  if (process.env.FP060_CHANNEL_BROWSER_MODE === "disabled") {
    await expect(
      nav.getByRole("link", { name: "Standalone videos" }),
    ).toHaveCount(0);
    expect((await page.goto("/standalone"))?.status()).toBe(404);
    expect((await page.request.get("/api/v1/creator-channels")).status()).toBe(
      404,
    );
    expect(errors).toEqual([]);
    return;
  }
  const profiles = [];
  for (const input of [techInput, humanInput]) {
    const response = await page.request.post("/api/v1/channel-profiles", {
      data: {
        profile: {
          ...input,
          channel: {
            ...input.channel,
            preferredVisualModel: APPROVED_LOCAL_MODEL,
          },
        },
      },
    });
    expect(response.status()).toBe(201);
    profiles.push(StoredChannelProfileSchema.parse(await response.json()));
  }
  const [tech, human] = profiles;
  if (!tech || !human) throw Error("Missing profiles");
  await nav.getByRole("link", { name: "Channels", exact: true }).click();
  await page.getByRole("button", { name: "New channel", exact: true }).click();
  await page
    .getByLabel("Channel name", { exact: true })
    .fill("Systems and stories");
  await page.getByLabel("Channel ID", { exact: true }).fill("systems");
  for (const profile of profiles) {
    await page
      .getByLabel("Available saved themes")
      .selectOption(
        profile.profile.theme.id +
          ":" +
          profile.profile.revision +
          ":" +
          profile.sha256,
      );
    await page.getByRole("button", { name: "Add or update theme" }).click();
  }
  await page.getByLabel("Default theme").selectOption(human.profile.theme.id);
  const save = page.waitForResponse(
    (r) =>
      r.request().method() === "POST" &&
      new URL(r.url()).pathname === "/api/v1/creator-channels",
  );
  await page.getByRole("button", { name: "Save channel", exact: true }).click();
  const saved = await save;
  expect(saved.status()).toBe(201);
  const group = StoredCreatorChannelV1Schema.parse(await saved.json());
  expect(group.channel.themes).toHaveLength(2);
  expect(group.channel.defaultPresetId).toBe(human.profile.theme.id);
  await expect(page.getByText("Channel saved.", { exact: true })).toBeVisible();
  // A successor must not change the pinned channel selection; standalone
  // reuse must still offer the historical pinned version as well as v2.
  const successor = await page.request.post(
    "/api/v1/channel-profiles/" + human.profile.theme.id + "/versions",
    {
      data: {
        expectedVersion: 1,
        profile: {
          ...human.profile,
          revision: 2,
          theme: { ...human.profile.theme, accent: "#123456" },
        },
      },
    },
  );
  expect(successor.status()).toBe(201);
  const next = StoredChannelProfileSchema.parse(await successor.json());
  expect(next.sha256).not.toBe(human.sha256);
  await page.reload();
  await page
    .getByRole("button", { name: "Systems and stories", exact: true })
    .click();
  await page.getByRole("link", { name: "Create video draft" }).click();
  const theme = page.getByLabel("Saved theme");
  await expect(theme).toHaveValue(
    human.profile.theme.id + ":1:" + human.sha256,
  );
  await expect(
    page.getByRole("heading", { name: "The Human Paradox · v1" }),
  ).toBeVisible();
  await page.getByLabel("Project name").fill("Grouped psychology draft");
  await page.getByLabel("Video topic").fill("Why starting is difficult");
  await page.getByLabel("Target duration (seconds)").fill("75");
  await page.getByLabel("Aspect ratio").selectOption("portrait");
  const groupedResponse = page.waitForResponse(
    (r) =>
      r.request().method() === "POST" &&
      new URL(r.url()).pathname === "/api/v1/creator-channels/systems/drafts",
  );
  await page.getByRole("button", { name: "Create locked draft" }).click();
  const grouped = await groupedResponse;
  expect(grouped.status()).toBe(201);
  const groupedDraft = CreateChannelDraftResponseSchema.parse(
    await grouped.json(),
  );
  expect(groupedDraft.binding).toEqual(human);
  await page.waitForURL("**/projects/" + groupedDraft.projectId);
  await nav
    .getByRole("link", { name: "Standalone videos", exact: true })
    .click();
  await expect(
    page.getByRole("link", { name: /Grouped psychology draft/ }),
  ).toHaveCount(0);
  await page.getByRole("link", { name: "Reuse a saved theme" }).click();
  await expect(
    page.getByLabel("Saved theme").locator("option", {
      hasText: "The Human Paradox · v2",
    }),
  ).toHaveCount(1);
  await page
    .getByLabel("Saved theme")
    .selectOption(human.profile.theme.id + ":1:" + human.sha256);
  await expect(
    page.getByRole("heading", { name: "The Human Paradox · v1" }),
  ).toBeVisible();
  await page.getByLabel("Project name").fill("Standalone psychology draft");
  await page.getByLabel("Video topic").fill("How habits form");
  const standaloneResponse = page.waitForResponse(
    (r) =>
      r.request().method() === "POST" &&
      new URL(r.url()).pathname === "/api/v1/channel-drafts",
  );
  await page.getByRole("button", { name: "Create locked draft" }).click();
  const standalone = await standaloneResponse;
  expect(standalone.status()).toBe(201);
  const standaloneDraft = CreateChannelDraftResponseSchema.parse(
    await standalone.json(),
  );
  expect(standaloneDraft.binding).toEqual(human);
  await page.waitForURL("**/projects/" + standaloneDraft.projectId);
  await nav
    .getByRole("link", { name: "Standalone videos", exact: true })
    .click();
  await expect(
    page.getByRole("link", { name: /Standalone psychology draft/ }),
  ).toBeVisible();
  expect(
    ProjectListResponseSchema.parse(
      await (
        await page.request.get("/api/v1/creator-standalone-projects")
      ).json(),
    ).projects.map((p) => p.id),
  ).toEqual([standaloneDraft.projectId]);
  expect(
    ProjectListResponseSchema.parse(
      await (
        await page.request.get("/api/v1/creator-channels/systems/projects")
      ).json(),
    ).projects.map((p) => p.id),
  ).toEqual([groupedDraft.projectId]);
  await nav.getByRole("link", { name: "Channels", exact: true }).click();
  await page
    .getByRole("button", { name: "Systems and stories", exact: true })
    .click();
  await expect(
    page.getByRole("link", { name: /Grouped psychology draft/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: /Standalone psychology draft/ }),
  ).toHaveCount(0);
  await page.screenshot({
    path: info.outputPath("creator-channel.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "Edit channel", exact: true }).click();
  await page.getByLabel("Default theme").selectOption(tech.profile.theme.id);
  const patch = page.waitForResponse(
    (r) =>
      r.request().method() === "PATCH" &&
      new URL(r.url()).pathname === "/api/v1/creator-channels/systems",
  );
  await page.getByRole("button", { name: "Save channel" }).click();
  expect((await patch).status()).toBe(200);
  expect(
    StoredChannelProfileSchema.parse(
      await (
        await page.request.get(
          "/api/v1/revisions/" + groupedDraft.revisionId + "/channel-profile",
        )
      ).json(),
    ),
  ).toEqual(human);
  expect(
    (
      await page.request.post(
        "/api/v1/revisions/" + groupedDraft.revisionId + "/jobs",
        { data: { kind: "generate-storyboard" } },
      )
    ).status(),
  ).toBe(409);
  expect(errors).toEqual([]);
  await writeFile(
    info.outputPath("creator-browser-report.json"),
    JSON.stringify(
      {
        passed: true,
        channel: group.channel.id,
        grouped: groupedDraft.projectId,
        standalone: standaloneDraft.projectId,
        exactTheme: human.sha256,
        legacyJobsBlocked: true,
        browserErrors: errors,
      },
      null,
      2,
    ),
  );
});
