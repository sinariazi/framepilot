import { expect, test } from "./studio-fixture";

test("diagnostics show unverified host resources without claiming readiness", async ({
  page,
}) => {
  await page.route("**/api/health", (route) =>
    route.fulfill({
      json: {
        checkedAt: "2026-12-02T12:00:00Z",
        status: "degraded",
        checks: [
          {
            id: "storage",
            label: "Container-visible storage",
            status: "warning",
            detail:
              "5005.0 GiB free reported by the container-visible data filesystem. Physical host capacity is not verified. On the host, run df -h .",
          },
          {
            id: "memory",
            label: "Container process memory",
            status: "ok",
            detail:
              "Node reports a 2.0 GiB process memory constraint. Not physical host memory or the Worker budget.",
          },
        ],
      },
    }),
  );
  await page.goto("/diagnostics");
  const health = page.getByRole("region", { name: "System health" });
  await expect(
    health.getByText("Some local checks require attention"),
  ).toBeVisible();
  const storage = health
    .getByRole("listitem")
    .filter({ hasText: "Container-visible storage" });
  await expect(storage.getByText("Warning", { exact: true })).toBeVisible();
  await expect(
    storage.getByText(/Physical host capacity is not verified/),
  ).toBeVisible();
  await expect(
    health.getByText(/2.0 GiB process memory constraint/),
  ).toBeVisible();
  await expect(health.getByText("Measured runtime checks passed")).toHaveCount(
    0,
  );
  await health.getByRole("button", { name: "Refresh" }).click();
  await expect(storage.getByText("Warning", { exact: true })).toBeVisible();
});
