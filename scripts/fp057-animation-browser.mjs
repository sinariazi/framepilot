import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import { readFile, realpath, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const out = await realpath(process.env.FP057_CAPTURE_DIR ?? "");
assert.equal(dirname(out), await realpath(resolve(root, "tmp")));
assert.match(basename(out), /^fp057-slice4b-[a-zA-Z0-9_-]+$/);

const browser = await chromium.launch({ headless: true });
const results = [];
let blockedRequests = 0;
const errors = [];

try {
  for (const fixture of ["agent", "distributed"]) {
    for (const orientation of ["landscape", "portrait"]) {
      const name = fixture + "-" + orientation;
      const path = join(out, name + ".json");
      const data = JSON.parse(await readFile(path, "utf8"));
      const { width, height } = data.format;
      assert.equal(width, orientation === "landscape" ? 1920 : 1080);
      assert.equal(height, orientation === "landscape" ? 1080 : 1920);
      assert.deepEqual(
        data.records.map((state) => state.frame),
        [0, 37, 45, 59, 74, 89, 105, 149],
      );
      const context = await browser.newContext({
        viewport: { width, height },
        deviceScaleFactor: 1,
        serviceWorkers: "block",
        reducedMotion: "reduce",
      });
      try {
        await context.route("**/*", (route) => {
          blockedRequests++;
          return route.abort();
        });
        const page = await context.newPage();
        page.on("pageerror", (error) => errors.push(error.message));
        const captures = new Map();
        async function inspect(state, repeat = false) {
          const stem = name + "-" + state.frame;
          await page.setContent(
            await readFile(join(out, stem + ".html"), "utf8"),
          );
          await page.evaluate(() => document.fonts.ready);
          const report = await page.evaluate(
            ({ state, groupCount }) => {
              const svg = document.querySelector("[data-object-diagram]");
              if (!svg || svg.getAttribute("data-animation-plan") !== "1")
                throw new Error("Missing explicit animation SVG");
              const near = (a, b) => Math.abs(a - b) < 0.02;
              const fail = (message) => {
                throw new Error(message);
              };
              const rect = svg.getBoundingClientRect();
              const inViewport = (box) =>
                box.left >= -1 &&
                box.top >= -1 &&
                box.right <= innerWidth + 1 &&
                box.bottom <= innerHeight + 1;
              const select = (attr, id) =>
                svg.querySelector("[" + attr + '="' + CSS.escape(id) + '"]');
              const groups = svg.querySelectorAll("[data-diagram-group]");
              if (groups.length !== groupCount) fail("Group count");
              const nodes = svg.querySelectorAll("[data-diagram-node]");
              const edges = svg.querySelectorAll("[data-diagram-edge]");
              if (nodes.length !== state.nodes.length) fail("Node count");
              if (edges.length !== state.edges.length) fail("Edge count");
              for (const node of state.nodes) {
                const g = select("data-diagram-node", node.id);
                if (!g) fail("Missing node " + node.id);
                if (!near(Number(getComputedStyle(g).opacity), node.opacity))
                  fail("Node opacity " + node.id);
                const card = g.querySelector("rect");
                for (const key of ["x", "y", "width", "height"]) {
                  if (!near(Number(card.getAttribute(key)), node.rect[key]))
                    fail("Node geometry " + node.id);
                }
                if (!inViewport(card.getBoundingClientRect()))
                  fail("Card outside viewport " + node.id);
                const emphasized = g.querySelector("[data-object-highlight]");
                if (!!emphasized !== node.emphasis > 0)
                  fail("Node emphasis " + node.id);
              }
              let packets = 0;
              let mutedEdges = 0;
              const packetPositions = [];
              const focused = state.edges.some(
                (edge) =>
                  edge.opacity > 0 &&
                  (!!edge.packet || (edge.progress > 0 && edge.progress < 1)),
              );
              for (const edge of state.edges) {
                const g = select("data-diagram-edge", edge.id);
                if (!g) fail("Missing edge " + edge.id);
                if (!near(Number(getComputedStyle(g).opacity), edge.opacity))
                  fail("Edge opacity " + edge.id);
                const route = select("data-active-route", edge.id);
                const isActive =
                  edge.opacity > 0 &&
                  (!!edge.packet || (edge.progress > 0 && edge.progress < 1));
                if (!!route !== isActive) fail("Active path " + edge.id);
                const muted = focused && !isActive;
                if (muted) mutedEdges++;
                const line = g.querySelector("polyline");
                if (
                  (g.getAttribute("data-route-muted") === "true") !== muted ||
                  !near(
                    Number(getComputedStyle(line).strokeOpacity),
                    muted ? 0.35 : 1,
                  )
                )
                  fail("Inactive path emphasis " + edge.id);
                const arrow = g.querySelector("polygon");
                if (
                  arrow &&
                  !near(
                    Number(getComputedStyle(arrow).fillOpacity),
                    muted ? 0.35 : 1,
                  )
                )
                  fail("Inactive arrow emphasis " + edge.id);
                if (!edge.packet || edge.opacity === 0) continue;
                packets++;
                const marker = select(
                  "data-object-packet",
                  edge.packet.eventId,
                );
                if (!marker) fail("Missing packet " + edge.id);
                const circle = marker.querySelector("circle");
                const path = g.querySelector("polyline");
                const p = path.getPointAtLength(
                  path.getTotalLength() * edge.packet.progress,
                );
                const x = Number(circle.getAttribute("cx"));
                const y = Number(circle.getAttribute("cy"));
                if (
                  !near(x, p.x) ||
                  !near(y, p.y) ||
                  !near(x, edge.packet.position.x) ||
                  !near(y, edge.packet.position.y)
                )
                  fail("Packet route position " + edge.id);
                const box = circle.getBoundingClientRect();
                if (!inViewport(box) || box.width <= 0 || box.height <= 0)
                  fail("Packet outside viewport " + edge.id);
                const hit = document.elementFromPoint(
                  box.left + box.width / 2,
                  box.top + box.height / 2,
                );
                if (!hit || !marker.contains(hit))
                  fail("Packet obscured or clipped " + edge.id);
                packetPositions.push({
                  id: edge.packet.eventId,
                  edge: edge.id,
                  x,
                  y,
                  diameterPx: box.width,
                });
              }
              if (
                svg.querySelectorAll("[data-object-packet]").length !== packets
              )
                fail("Packet count");
              const labels = svg.querySelectorAll("[data-diagram-label]");
              let minimumFontPx = Infinity;
              for (const label of labels) {
                if (
                  label.scrollWidth > label.clientWidth + 2 ||
                  label.scrollHeight > label.clientHeight + 2
                )
                  fail("Clipped label: " + label.textContent);
                const box = label.getBoundingClientRect();
                if (!inViewport(box)) fail("Label outside viewport");
                const logical = label.getBoundingClientRect().width;
                const font = parseFloat(getComputedStyle(label).fontSize);
                const scaled = (font * logical) / label.clientWidth;
                minimumFontPx = Math.min(minimumFontPx, scaled);
              }
              return {
                frame: state.frame,
                nodes: nodes.length,
                groups: groups.length,
                edges: edges.length,
                labels: labels.length,
                packets,
                mutedEdges,
                packetPositions,
                minimumFontPx,
                svgWidth: rect.width,
                svgHeight: rect.height,
              };
            },
            { state, groupCount: data.groups },
          );
          assert.ok(report.svgWidth > 0 && report.svgHeight > 0);
          assert.equal(report.labels, report.nodes + report.groups);
          assert.ok(Number.isFinite(report.minimumFontPx));
          const png = await page.screenshot({
            animations: "disabled",
            scale: "device",
          });
          assert.equal(png.readUInt32BE(16), width);
          assert.equal(png.readUInt32BE(20), height);
          if (repeat) {
            assert.deepEqual(png, captures.get(state.frame));
            return;
          }
          if (state.frame === 59) captures.set(state.frame, png);
          await writeFile(join(out, stem + ".png"), png, { flag: "wx" });
          results.push({ name, ...report });
        }
        for (const state of data.records) await inspect(state);
        await inspect(data.records[3], true);
        console.log(name + ": 8 frames and repeat capture passed");
      } finally {
        await context.close();
      }
    }
  }
  assert.equal(results.length, 32);
  assert.equal(blockedRequests, 0);
  assert.deepEqual(errors, []);
  const report = {
    passed: true,
    cases: 4,
    frames: results.length,
    repeatCaptures: 4,
    blockedRequests,
    errors,
    results,
  };
  await writeFile(
    join(out, "browser-report.json"),
    JSON.stringify(report, null, 2) + "\n",
    { flag: "wx" },
  );
  console.log("FP-057 CHROMIUM FRAME QUALIFICATION PASSED");
} finally {
  await browser.close();
}
