import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");

test("all direct JavaScript id selectors exist in the HTML", function () {
  const ids = new Set(Array.from(html.matchAll(/\bid="([A-Za-z0-9_-]+)"/g), function (match) { return match[1]; }));
  const selectors = Array.from(app.matchAll(/\$\("#([A-Za-z0-9_-]+)"\)/g), function (match) { return match[1]; });
  const missing = Array.from(new Set(selectors.filter(function (id) { return !ids.has(id); })));
  assert.deepEqual(missing, [], "Missing HTML ids: " + missing.join(", "));
});

test("the guided interface contains exactly four stages", function () {
  const stages = Array.from(html.matchAll(/\bid="stage-[0-3]"/g));
  const links = Array.from(html.matchAll(/data-stage="[0-3]"/g));
  assert.equal(stages.length, 4);
  assert.equal(links.length, 4);
});

test("the user-facing copy is about delivery routing, not marketing metrics", function () {
  assert.match(html, /достав/iu);
  assert.match(html, /маршрут/iu);
  assert.doesNotMatch(html + app + readme, /конверси|таргетинг|CTR|ROI|рекламн.{0,12}кампан/iu);
});

test("the interface makes the exact search and heuristic comparison explicit", function () {
  assert.match(html, /Полный перебор допустимых маршрутов/iu);
  assert.match(html, /Эвристический метод/iu);
  assert.match(app, /enumeratePlans/);
  assert.match(app, /heuristicPlan/);
});

test("the map can be edited directly by pointer input", function () {
  assert.match(html, /editableMap/);
  assert.match(app, /pointerdown/);
  assert.match(app, /pointermove/);
  assert.match(app, /pointerup/);
});

test("the styles use readable text sizes and responsive layouts", function () {
  assert.match(css, /font-size:\s*17px/);
  assert.match(css, /font-size:\s*32px/);
  assert.match(css, /max-width:\s*650px/);
  assert.match(css, /prefers-reduced-motion/);
  assert.doesNotMatch(css, /fonts\.googleapis\.com/);
});

test("the page includes clear assumptions and the mathematical objective", function () {
  assert.match(html, /начинается и заканчивается на складе/iu);
  assert.match(html, /время завершения/iu);
  assert.match(html, /все машины начинают движение одновременно/iu);
  assert.match(html, /Кейс 05/);
});

test("moving from the problem statement unlocks the mathematical model", function () {
  assert.match(app, /unlockedStage = Math\.max\(unlockedStage, 1\)/);
  assert.match(html, /id="toModelButton"/);
  assert.match(html, /id="toSearchButton"/);
});

test("the route-selection integer model is visible in the mathematical stage", function () {
  assert.match(html, /z_r/);
  assert.ok(html.includes(String.raw`T_{\mathrm{завершения}}`));
  assert.match(html, /r\\ni i/);
  assert.match(html, /currentCandidateTime/);
});