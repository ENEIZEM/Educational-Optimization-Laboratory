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
  assert.equal(Array.from(html.matchAll(/\bid="stage-[0-3]"/g)).length, 4);
  assert.equal(Array.from(html.matchAll(/data-stage="[0-3]"/g)).length, 4);
});

test("the current page is about vehicle routing and no longer contains marketing terms", function () {
  assert.match(html, /достав/iu);
  assert.match(html, /маршрут/iu);
  assert.doesNotMatch(html + readme, /конверси|таргетинг|\bCTR\b|\bROI\b|рекламн.{0,12}кампан/iu);
});

test("the exact method and named heuristic are clearly visible", function () {
  assert.match(html, /Беллмана — Хелда — Карпа/iu);
  assert.match(html, /Кларка — Райта/iu);
  assert.match(app, /solveExact/);
  assert.match(app, /solveClarkeWright/);
});

test("the interface exposes four vehicles and an order selector from five to ten", function () {
  for (const count of [1, 2, 3, 4]) assert.ok(html.includes('data-vehicles="' + count + '"'));
  for (const count of [5, 6, 7, 8, 9, 10]) assert.ok(html.includes('<option value="' + count + '"'));
  assert.match(app, /data-field="speed"/);
  assert.match(app, /data-field="detour"/);
});

test("the route factor is explained as an abstract correction, not real street data", function () {
  assert.match(html, /условная поправка/iu);
  assert.match(html, /не описание реальных улиц/iu);
  assert.match(html, /Условные координаты, км/iu);
});

test("the page explains the calculation flow from time matrix to final DP answer", function () {
  assert.match(html, /Матрицы времени/iu);
  assert.match(html, /Лучший маршрут/iu);
  assert.match(html, /Распределение/iu);
  assert.ok(html.includes("T_k(S)"));
  assert.ok(html.includes("F_k(S)"));
  assert.match(app, /D₁\(\{1,2\},2\)/);
});

test("the stage progress navigation remains sticky and the secondary headings are compact", function () {
  assert.match(css, /\.step-navigation\s*\{[^}]*position:\s*sticky/s);
  assert.match(css, /\.compact-heading/);
  assert.match(app, /navigationHeight/);
});

test("the map can be edited directly by pointer input", function () {
  assert.match(html, /editableMap/);
  assert.match(app, /pointerdown/);
  assert.match(app, /pointermove/);
  assert.match(app, /pointerup/);
});

test("the layout uses readable typography and responsive sizing", function () {
  assert.match(css, /font-size:\s*17px/);
  assert.match(css, /font-size:\s*32px/);
  assert.match(css, /max-width:\s*720px/);
  assert.match(css, /prefers-reduced-motion/);
  assert.doesNotMatch(css, /fonts\.googleapis\.com/);
});

test("README documents the new algorithms and input ranges", function () {
  assert.match(readme, /динамическ/iu);
  assert.match(readme, /Кларка/iu);
  assert.match(readme, /5 до 10/iu);
  assert.match(readme, /1 до 4/iu);
});

test("changing fleet size retains existing per-vehicle parameters", function () {
  assert.match(app, /vehicles = Array\.from\(\{ length: count \}, function \(_, index\)/);
  assert.match(app, /\.\.\.\(vehicles\[index\] \|\| DEFAULT_VEHICLES\[index\]\)/);
});

test("the Held-Karp recurrence includes a base case and allocation DP initial states", function () {
  const slash = String.fromCharCode(92);
  assert.ok(html.includes("D_k(" + slash + "{j" + slash + "},j)=t_{0j}^{(k)}"));
  assert.ok(html.includes("F_0(" + slash + "varnothing)=0"));
  assert.ok(html.includes("F_0(S)=" + slash + "infty"));
  assert.match(app, /lastCustomer/);
});
