import { expect, test } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import {
  APPROVED_LOCAL_MODEL,
  StoredNativeThemeV1Schema,
  StoredBrandPresetSchema,
  nativeBrandPresentationFromPreset,
  CreateNativeVideoResponseSchema,
  AUTHORED_NATIVE_VISUAL_POLICY,
  RevisionDetailResponseSchema,
  StoredChannelProfileSchema,
  CreateChannelDraftResponseSchema,
  StoredCreatorChannelV1Schema,
  ProjectListResponseSchema,
} from "../packages/schemas/src/index";
import brandInput from "../examples/brand-preset.json" with { type: "json" };
import themeInput from "../examples/theme.json" with { type: "json" };
import briefInput from "../examples/creative-brief.json" with { type: "json" };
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
  await expect(nav.getByRole("link")).toHaveCount(5);
  await expect(nav.getByRole("link", { name: "Standalone videos" })).toHaveCount(0);
  // Destructive behavior is exercised before any queued Fast jobs exist and
  // only on disposable drafts created in the isolated browser database.
  for (const title of ["Purge browser one", "Purge browser two", "Purge browser three"]) {
    const created = await page.request.post("/api/v1/projects", { data: { title, theme: themeInput, brief: briefInput } });
    expect(created.status()).toBe(201);
  }
  await nav.getByRole("link", { name: "Videos", exact: true }).click();
  for (const title of ["Purge browser one", "Purge browser two", "Purge browser three"]) {
    await page.getByRole("button", { name: "Delete " + title, exact: true }).click();
    await page.getByRole("button", { name: "Move to Trash", exact: true }).click();
    await expect(page.getByRole("link", { name: new RegExp(title) })).toHaveCount(0);
  }
  await page.getByRole("button", { name: "Trash", exact: true }).click();
  await page.getByRole("button", { name: "Review permanent deletion of Purge browser one", exact: true }).click();
  // The actual confirmation submit is disabled until the exact phrase is entered.
  const label = page.getByLabel("Type DELETE PERMANENTLY to confirm", { exact: true });
  await expect(label).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete permanently", exact: true })).toBeDisabled();
  await label.fill("DELETE PERMANENTLY");
  await page.getByRole("button", { name: "Delete permanently", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Purge browser one", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Empty Trash", exact: true }).click();
  await expect(page.getByText("Permanently delete all 2 videos?", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Permanently delete all", exact: true })).toBeDisabled();
  await page.getByLabel("Type DELETE PERMANENTLY to confirm", { exact: true }).fill("DELETE PERMANENTLY");
  await page.getByRole("button", { name: "Permanently delete all", exact: true }).click();
  await expect(page.getByText("Trash is empty", { exact: true })).toBeVisible();
  await nav.getByRole("link", { name: "Styles & themes", exact: true }).click();
  await expect(page.getByRole("link", { name: "Manage production themes" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Manage brand presets" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Manage legacy profiles" })).toBeVisible();
  await page.getByRole("link", { name: "New video", exact: true }).click();
  await expect(page.getByRole("heading", { name: "New video", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Choose channel" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Use a new visual setup" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Reuse a saved theme" })).toBeVisible();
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
  const styleView = page.getByRole("region", { name: "Channel style bible" });
  await expect(styleView.getByText("Not configured", { exact: true })).toBeVisible();
  expect(await (await page.request.get("/api/v1/creator-channels/systems/editorial-style")).json()).toEqual({status:"missing",editorialStyle:null});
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
  await nav.getByRole("link", { name: "Videos", exact: true }).click();
  await page.getByRole("navigation", { name: "Video library views" }).getByRole("link", { name: "Standalone videos", exact: true }).click();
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
  await nav.getByRole("link", { name: "Videos", exact: true }).click();
  await page.getByRole("navigation", { name: "Video library views" }).getByRole("link", { name: "Standalone videos", exact: true }).click();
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
  // Actual native theme editor, then the existing production form through both
  // origins. No Worker is started: verify the queue contract, not AI output.
  const sourceResponse = await page.request.post("/api/v1/brand-presets", {
    data: { preset: brandInput },
  });
  expect(sourceResponse.status()).toBe(201);
  const source = StoredBrandPresetSchema.parse(await sourceResponse.json());
  await page.goto("/channels/native-themes");
  await page
    .getByRole("button", { name: "Use Minimal Ink", exact: true })
    .click();
  await page
    .getByLabel("Theme name", { exact: true })
    .fill("Native technical test");
  const presentation = page.getByRole("region", {
    name: "Production theme brand presentation",
  });
  await presentation
    .getByRole("combobox", { name: /^Saved preset/ })
    .selectOption(source.preset.theme.id);
  await presentation
    .getByRole("combobox", { name: /^Exact preset version/ })
    .selectOption("1");
  await presentation
    .getByRole("button", { name: "Attach caption and transition style" })
    .click();
  await presentation
    .getByRole("button", { name: "Copy selected brand palette" })
    .click();
  const themeSave = page.waitForResponse(
    (r) =>
      r.request().method() === "POST" &&
      new URL(r.url()).pathname === "/api/v1/creator-native-themes",
  );
  await page
    .getByRole("button", { name: "Save production theme", exact: true })
    .click();
  const nativeSaved = await themeSave;
  expect(nativeSaved.status()).toBe(201);
  const native = StoredNativeThemeV1Schema.parse(await nativeSaved.json());
  await expect(
    page.getByText("Saved production theme version 1.", { exact: true }),
  ).toBeVisible();
  expect(native.preset.theme.brandPresentation).toEqual(
    nativeBrandPresentationFromPreset(source.preset, source.sha256),
  );
  expect(native.preset.theme.background).toBe(source.preset.theme.background);
  const nativeKey = native.preset.theme.id + ":1:" + native.sha256;
  await page.goto("/channels");
  await page
    .getByRole("button", { name: "Systems and stories", exact: true })
    .click();
  await page.getByRole("button", { name: "Edit channel", exact: true }).click();
  await page.getByLabel("Available saved themes").selectOption(nativeKey);
  await page.getByRole("button", { name: "Add or update theme" }).click();
  await page.getByLabel("Default theme").selectOption(native.preset.theme.id);
  const nativePatch = page.waitForResponse(
    (r) =>
      r.request().method() === "PATCH" &&
      new URL(r.url()).pathname === "/api/v1/creator-channels/systems",
  );
  await page.getByRole("button", { name: "Save channel", exact: true }).click();
  expect((await nativePatch).status()).toBe(200);
  const nativeResults = [];
  for (const groupedOrigin of [true, false]) {
    for (const automatic of [false, true]) {
      await page.goto(
        groupedOrigin
          ? "/projects/new?channel=systems"
          : "/projects/new?savedTheme=1",
      );
      if (!groupedOrigin)
        await page.getByLabel("Saved theme").selectOption(nativeKey);
      await expect(
        page.getByRole("heading", {
          name: "Native technical test · v1",
          exact: true,
        }),
      ).toBeVisible();
      if (automatic)
        await page
          .getByRole("checkbox", {
            name: "Create a private video automatically (local AI)",
          })
          .check();
      await page
        .getByLabel("Project name")
        .fill(
          (groupedOrigin ? "Grouped " : "Standalone ") +
            (automatic ? "Fast" : "Manual"),
        );
      await page
        .getByLabel("Video topic")
        .fill("How a queue decouples an API and a worker");
      await page.getByLabel("Target audience").fill("Software engineers");
      await page.getByLabel("Target duration (seconds)").fill("60");
      const submitted = page.waitForResponse(
        (r) =>
          r.request().method() === "POST" &&
          new URL(r.url()).pathname === "/api/v1/creator-native-videos",
      );
      await page
        .getByRole("button", {
          name: automatic ? "Create video" : "Create project",
          exact: true,
        })
        .click();
      const result = await submitted;
      expect(result.status()).toBe(201);
      const project = CreateNativeVideoResponseSchema.parse(
        await result.json(),
      );
      expect(project.binding).toEqual(native);
      await page.waitForURL("**/projects/" + project.projectId);
      const state = RevisionDetailResponseSchema.parse(
        await (
          await page.request.get("/api/v1/revisions/" + project.revisionId)
        ).json(),
      );
      expect(state.theme).toEqual(native.preset.theme);
      expect(state.automaticPrivateExport ?? false).toBe(automatic);
      if (automatic) expect(state.generation?.status).toBe("queued");
      else expect(state.generation).toBeNull();
      expect(
        StoredNativeThemeV1Schema.parse(
          await (
            await page.request.get(
              "/api/v1/projects/" + project.projectId + "/native-theme",
            )
          ).json(),
        ),
      ).toEqual(native);
      nativeResults.push({
        projectId: project.projectId,
        revisionId: project.revisionId,
        groupedOrigin,
        automatic,
        sha256: native.sha256,
      });
    }
  }
  const groupIds = ProjectListResponseSchema.parse(
    await (
      await page.request.get("/api/v1/creator-channels/systems/projects")
    ).json(),
  ).projects.map((p) => p.id);
  const soloIds = ProjectListResponseSchema.parse(
    await (
      await page.request.get("/api/v1/creator-standalone-projects")
    ).json(),
  ).projects.map((p) => p.id);
  expect(new Set(groupIds)).toEqual(
    new Set([
      groupedDraft.projectId,
      ...nativeResults.filter((p) => p.groupedOrigin).map((p) => p.projectId),
    ]),
  );
  expect(new Set(soloIds)).toEqual(
    new Set([
      standaloneDraft.projectId,
      ...nativeResults.filter((p) => !p.groupedOrigin).map((p) => p.projectId),
    ]),
  );
  // Use the same card controls in channel, all and standalone views.
  await nav.getByRole("link", { name: "Channels", exact: true }).click();
  await page.getByRole("button", { name: "Systems and stories", exact: true }).click();
  await page.getByRole("button", {name:"Rename Grouped psychology draft",exact:true}).click();
  await page.getByLabel("Video name", {exact:true}).fill("Renamed grouped video");
  await page.getByRole("button",{name:"Save name",exact:true}).click();
  await expect(page.getByRole("link",{name:/Renamed grouped video/})).toBeVisible();
  await nav.getByRole("link",{name:"Videos",exact:true}).click();
  await expect(page.getByRole("link",{name:/Renamed grouped video/})).toBeVisible();
  await page.getByRole("button",{name:"Delete Renamed grouped video",exact:true}).click();
  await page.getByRole("button",{name:"Cancel",exact:true}).click();
  await expect(page.getByRole("link",{name:/Renamed grouped video/})).toBeVisible();
  await page.getByRole("button",{name:"Delete Renamed grouped video",exact:true}).click();
  await page.getByRole("button",{name:"Move to Trash",exact:true}).click();
  await expect(page.getByRole("link",{name:/Renamed grouped video/})).toHaveCount(0);
  expect((await page.request.get("/api/v1/projects/"+groupedDraft.projectId)).status()).toBe(404);
  expect((await page.request.get("/api/v1/revisions/"+groupedDraft.revisionId)).status()).toBe(404);
  expect(ProjectListResponseSchema.parse(await (await page.request.get("/api/v1/creator-channels/systems/projects")).json()).projects.some(p=>p.id===groupedDraft.projectId)).toBe(false);
  await page.getByRole("button",{name:"Trash",exact:true}).click();
  await page.getByRole("button",{name:"Restore Renamed grouped video",exact:true}).click();
  await expect(page.getByText("Trash is empty",{exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Active videos",exact:true}).click();
  await expect(page.getByRole("link",{name:/Renamed grouped video/})).toBeVisible();
  await nav.getByRole("link",{name:"Channels",exact:true}).click();
  await page.getByRole("button",{name:"Systems and stories",exact:true}).click();
  await page.getByRole("button",{name:"Delete Renamed grouped video",exact:true}).click();
  await page.getByRole("button",{name:"Move to Trash",exact:true}).click();
  await expect(page.getByRole("link",{name:/Renamed grouped video/})).toHaveCount(0);
  await nav.getByRole("link",{name:"Videos",exact:true}).click();
  await page.getByRole("button",{name:"Trash",exact:true}).click();
  await page.getByRole("button",{name:"Restore Renamed grouped video",exact:true}).click();
  await expect(page.getByText("Trash is empty",{exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Active videos",exact:true}).click();
  await page.getByRole("navigation",{name:"Video library views"}).getByRole("link",{name:"Standalone videos",exact:true}).click();
  await page.getByRole("button",{name:"Rename Standalone psychology draft",exact:true}).click();
  await page.getByLabel("Video name",{exact:true}).fill("Renamed standalone video");
  await page.getByRole("button",{name:"Save name",exact:true}).click();
  await expect(page.getByRole("link",{name:/Renamed standalone video/})).toBeVisible();
  await page.getByRole("button",{name:"Delete Renamed standalone video",exact:true}).click();
  await page.getByRole("button",{name:"Move to Trash",exact:true}).click();
  await expect(page.getByRole("link",{name:/Renamed standalone video/})).toHaveCount(0);
  await nav.getByRole("link",{name:"Videos",exact:true}).click();
  await page.getByRole("button",{name:"Trash",exact:true}).click();
  await page.getByRole("button",{name:"Restore Renamed standalone video",exact:true}).click();
  await expect(page.getByText("Trash is empty",{exact:true})).toBeVisible();
  const activeVideo = nativeResults.find(p=>p.automatic && p.groupedOrigin)!;
  const refused = await page.request.post("/api/v1/projects/"+activeVideo.projectId+"/trash",{data:{expectedTitle:"Grouped Fast"}});
  expect(refused.status()).toBe(409);
  expect((await refused.json()).error.message).toMatch(/Cancel or finish active video jobs/);
  // Import through the same public native API used by chat authoring, then
  // review and approve in the actual Studio. No mock or Worker is involved.
  const authoredThemeResponse = await page.request.post("/api/v1/creator-native-themes", {
    data:{preset:{schemaVersion:1,nativeWorkflow:1,revision:1,theme:{
      ...themeInput,id:"portable-browser-theme",name:"Portable browser theme",
    }}},
  });
  expect(authoredThemeResponse.status()).toBe(201);
  const authoredTheme = StoredNativeThemeV1Schema.parse(await authoredThemeResponse.json());
  const authoredRef = {presetId:authoredTheme.preset.theme.id,presetVersion:1,sha256:authoredTheme.sha256};
  const authoredFormat = {width:1080,height:1920,fps:30};
  const authoredTitle = "Portable authored browser fixture";
  const authoredResponse = await page.request.post("/api/v1/creator-native-videos", {
    data:{
      title:authoredTitle,reference:authoredRef,
      brief:{...briefInput,targetDurationSec:60,themeId:authoredRef.presetId,format:authoredFormat,
        documentaryVisualPolicy:AUTHORED_NATIVE_VISUAL_POLICY},
      authoredStoryboard:{schemaVersion:1,title:authoredTitle,themeId:authoredRef.presetId,format:authoredFormat,scenes:[
        {id:"opening",type:"typography",estimatedDurationSec:30,
          narration:"A habit becomes easier when the next action is obvious.",
          props:{headline:"Make the next action obvious",animation:"fade-up"}},
        {id:"evidence",type:"line-chart",estimatedDurationSec:30,
          narration:"These illustrative values represent three practice sessions.",
          props:{title:"Illustrative practice",xLabel:"Session",yLabel:"Illustrative count",
            values:[2,3,4],labels:["A","B","C"],provenance:"illustrative",animation:"draw-line"}},
      ]},
    },
  });
  expect(authoredResponse.status()).toBe(201);
  const authoredProject = CreateNativeVideoResponseSchema.parse(await authoredResponse.json());
  await page.goto("/projects/"+authoredProject.projectId);
  await expect(page.getByText(/Externally authored storyboard imported directly/)).toBeVisible();
  await expect(page.getByRole("button",{name:"Generate storyboard",exact:true})).toHaveCount(0);
  const approval = page.getByRole("region",{name:"Approve storyboard"});
  const approve = approval.getByRole("button",{name:/^Approve saved version/});
  await expect(approve).toBeDisabled();
  await approval.getByRole("checkbox",{name:/I have reviewed this saved storyboard/}).check();
  page.once("dialog", dialog => dialog.accept());
  const approvedResponse = page.waitForResponse(r=>r.request().method()==="POST" &&
    new URL(r.url()).pathname==="/api/v1/revisions/"+authoredProject.revisionId+"/approve");
  await approve.click();
  expect((await approvedResponse).status()).toBe(200);
  const prepare = page.getByRole("button",{name:"Prepare narration and captions",exact:true});
  await expect(prepare).toBeEnabled();
  // Match the native select through its enclosing label, as in studio-media.spec.ts.
  // An exact label-text locator also includes the option text in this markup.
  const narrationSettings = page.getByRole("group", { name: "Narration settings" });
  const voice = narrationSettings.locator("label").filter({hasText: /^Voice/}).locator("select");
  const speed = narrationSettings.getByRole("slider", {name: /^Speech speed/});
  await expect(voice).toBeVisible();
  await expect(voice).toBeDisabled();
  await expect(voice).toHaveValue("af_sarah");
  await expect(speed).toBeDisabled();
  await expect(speed).toHaveValue("1");
  const queuedResponse = page.waitForResponse(r=>r.request().method()==="POST" &&
    new URL(r.url()).pathname==="/api/v1/revisions/"+authoredProject.revisionId+"/jobs");
  await prepare.click();
  expect((await queuedResponse).status()).toBe(202);
  const authoredState = RevisionDetailResponseSchema.parse(await (await page.request.get(
    "/api/v1/revisions/"+authoredProject.revisionId)).json());
  expect(authoredState.revision.status).toBe("approved");
  expect(authoredState.authoredStoryboard).toBe(true);
  expect(authoredState.generation).toBeNull();
  expect(authoredState.media?.status).toBe("queued");
  expect(authoredState.narrationSettings).toEqual({voiceId:"af_sarah",speed:1});
  expect(authoredState.theme).toEqual(authoredTheme.preset.theme);
  await expect(page.getByRole("button",{name:"Cancel preparation",exact:true})).toBeEnabled();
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
        nativeResults,
        nativeTheme: native,
        exactBrandPresentation: true,
        videoLibraryManagement: true,
        authoredNativeBrowser: {projectId:authoredProject.projectId,revisionId:authoredProject.revisionId,approved:true,mediaQueued:true,portrait:true},
        actualAiOrRendering: false,
        browserErrors: errors,
      },
      null,
      2,
    ),
  );
});
