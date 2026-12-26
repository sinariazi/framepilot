import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

test("complete external direction survives review with planning disabled and a duplicate title", async ({
  page,
}) => {
  const file =
    "content/the-human-paradox/overthinking-longform-v1/storyboard.json";
  const request = JSON.parse(readFileSync(file, "utf8"));
  const unexpected: string[] = [];
  let reads = 0;
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (
      req.method() !== "GET" ||
      url.pathname !== "/api/v1/creator-channels/the-human-paradox/projects"
    ) {
      unexpected.push(req.method() + " " + url.pathname);
      return route.abort();
    }
    reads++;
    const time = "2026-12-26T00:00:00.000Z";
    return route.fulfill({
      json: {
        projects: [
          {
            schemaVersion: 1,
            id: "existing",
            title: request.title,
            createdAt: time,
            updatedAt: time,
          },
        ],
        nextCursor: null,
      },
    });
  });
  await page.goto("/projects/new/editorial");
  const input = page.getByLabel("Authored request JSON");
  await input.setInputFiles("apps/studio/lib/editorial-draft-fixture.json");
  await expect(
    page.getByRole("alert").filter({ hasText: "Local planning is disabled" }),
  ).toBeVisible();
  await input.setInputFiles(file);
  await expect(
    page.getByRole("heading", { name: "Supplied directions" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /Ollama/ })).toHaveCount(0);
  const decisions = JSON.parse(
    await page.locator("section.panel pre").first().innerText(),
  );
  expect(decisions.map((d: { sceneId: string }) => d.sceneId)).toEqual(
    request.authoredStoryboard.scenes.map((s: { id: string }) => s.id),
  );
  const create = page.getByRole("button", {
    name: "Create reviewed draft project",
  });
  await expect(create).toBeDisabled();
  await page.getByRole("checkbox", { name: /reviewed the draft/ }).check();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save reviewed draft JSON" }).click();
  expect(
    JSON.parse(readFileSync(await (await download).path(), "utf8")),
  ).toEqual(request);
  expect(reads).toBe(0);
  await create.click();
  await expect(
    page.getByRole("alert").filter({ hasText: "This title already exists" }),
  ).toBeVisible();
  expect(reads).toBe(1);
  expect(unexpected).toEqual([]);
});

test("server offers authored review without a planning control", async ({
  request,
}) => {
  const response = await request.get("/projects/new/editorial");
  expect(response.status()).toBe(200);
  const html = await response.text();
  expect(html).toContain("Authored request JSON");
  expect(html).not.toContain("Plan missing directions with local Ollama");
});
