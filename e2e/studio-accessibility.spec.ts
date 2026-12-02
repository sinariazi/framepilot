import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./studio-fixture";

async function tabTo(page: Page, target: Locator) {
  await page.keyboard.press("Tab");
  await expect(target).toBeFocused();
}

function luminance(color: string) {
  // Computed opaque sRGB colors from the tested solid-background controls.
  const match = /^rgb\(\s*(\d+),\s*(\d+),\s*(\d+)\s*\)$/.exec(color);
  if (!match) throw new Error("Expected opaque sRGB: " + color);
  const [r, g, b] = match.slice(1).map((part) => {
    const value = Number(part) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(first: string, second: string) {
  const a = luminance(first);
  const b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

for (const viewport of [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]) {
  test(
    "keyboard bypass and focus at width " + viewport.width,
    async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto("/projects");
      const main = page.getByRole("main");
      const skip = page.getByRole("link", { name: "Skip to content" });
      await expect(
        main.getByRole("heading", { name: "Project library" }),
      ).toBeVisible();
      await expect(
        page
          .getByRole("navigation", { name: "Main navigation" })
          .getByRole("link", { name: "Projects" }),
      ).toHaveAttribute("aria-current", "page");
      await tabTo(page, skip);
      await expect(skip).toBeInViewport();
      await expect(skip).toHaveCSS("outline-style", "solid");
      await page.keyboard.press("Enter");
      await expect(main).toBeFocused();
      await expect(page).toHaveURL(/#studio-main$/);
      await page.keyboard.press("Tab");
      await expect
        .poll(() =>
          main.evaluate(
            (element) =>
              element.contains(document.activeElement) &&
              document.activeElement !== element,
          ),
        )
        .toBe(true);
    },
  );
}

test("keyboard creation and visible field boundaries", async ({
  page,
  api,
}) => {
  await page.goto("/projects/new");
  const main = page.getByRole("main");
  await expect(
    main.getByRole("heading", { name: "Define your video" }),
  ).toBeVisible();

  await tabTo(page, page.getByRole("link", { name: "Skip to content" }));
  await page.keyboard.press("Enter");
  await expect(main).toBeFocused();
  await tabTo(
    page,
    main.getByRole("link", { name: "← Projects", exact: true }),
  );

  const title = main.getByLabel("Project name");
  await tabTo(page, title);
  await expect(title).toHaveCSS("outline-style", "solid");
  await expect(title).toHaveCSS("outline-width", "2px");
  const colors = await title.evaluate((element) => {
    const style = getComputedStyle(element);
    const panel = element.closest(".panel");
    if (!panel) throw new Error("Missing field panel");
    return {
      border: style.borderTopColor,
      background: style.backgroundColor,
      text: style.color,
      focus: style.outlineColor,
      surrounding: getComputedStyle(panel).backgroundColor,
    };
  });
  expect(contrast(colors.border, colors.surrounding)).toBeGreaterThanOrEqual(3);
  expect(contrast(colors.border, colors.background)).toBeGreaterThanOrEqual(3);
  expect(contrast(colors.text, colors.background)).toBeGreaterThanOrEqual(4.5);
  expect(contrast(colors.focus, colors.surrounding)).toBeGreaterThanOrEqual(3);

  await page.keyboard.insertText("Keyboard accessibility fixture");
  await tabTo(page, main.getByLabel("Video topic"));
  await page.keyboard.insertText("How daily practice builds skills");
  await tabTo(page, main.getByLabel("Target audience"));
  await page.keyboard.insertText("Beginners");

  const tone = main.getByRole("combobox", { name: /^Tone/ });
  await tabTo(page, tone);
  await tabTo(page, main.getByLabel("Target duration (seconds)"));
  await tabTo(page, main.getByRole("combobox", { name: /^Aspect ratio/ }));
  await tabTo(page, main.getByRole("combobox", { name: /^Language/ }));
  await tabTo(page, main.getByRole("combobox", { name: /^Visual theme/ }));
  await tabTo(page, main.getByLabel(/^Additional instructions/));
  await tabTo(page, main.getByRole("link", { name: "Back to projects" }));
  const submit = main.getByRole("button", {
    name: "Create project",
    exact: true,
  });
  await tabTo(page, submit);
  await expect(submit).toHaveCSS("outline-style", "solid");
  await page.keyboard.press("Enter");

  await expect(page).toHaveURL(/\/projects\/e2e-project-1$/);
  await expect(
    main.getByRole("heading", {
      name: "Keyboard accessibility fixture",
      exact: true,
    }),
  ).toBeVisible();
  expect(api.created).toHaveLength(1);
});
