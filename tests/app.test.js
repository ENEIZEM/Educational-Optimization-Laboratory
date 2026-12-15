import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");

test("all direct JavaScript id selectors exist in the HTML", function () {
  const ids = new Set(Array.from(html.matchAll(/\bid="([A-Za-z0-9_-]+)"/g), function (match) { return match[1]; }));
  const selectors = Array.from(app.matchAll(/\$\("#([A-Za-z0-9_-]+)"\)/g), function (match) { return match[1]; });
  const missing = Array.from(new Set(selectors.filter(function (id) { return !ids.has(id); })));
  assert.deepEqual(missing, [], "Missing HTML ids: " + missing.join(", "));
});

test("every navigation item points to an existing view", function () {
  const views = Array.from(html.matchAll(/data-view="([a-z-]+)"/g), function (match) { return match[1]; });
  const destinations = Array.from(html.matchAll(/data-go="([a-z-]+)"/g), function (match) { return match[1]; });
  const allViews = new Set(Array.from(html.matchAll(/\bid="view-([a-z-]+)"/g), function (match) { return match[1]; }));
  for (const view of views.concat(destinations)) {
    assert.ok(allViews.has(view), "Navigation destination does not exist: " + view);
  }
  assert.equal(views.length, 5);
});

test("the page contains accessible labels, dynamic formula regions and all study sections", function () {
  for (const id of ["budgetInput", "objectiveInput", "balanceInput", "channelEditor", "stepEquation", "iterationTable", "allocationChart", "responseChart", "sweepChart"]) {
    assert.ok(html.includes('id="' + id + '"'), "Missing required UI region: " + id);
  }
  assert.ok(html.includes('aria-label="Разделы приложения"'));
  assert.ok(html.includes('aria-live="polite"'));
  assert.ok(app.includes("window.MathJax"));
});

test("styles include responsive breakpoints and reduced-motion handling", function () {
  assert.ok(css.includes("@media (max-width: 850px)"));
  assert.ok(css.includes("@media (max-width: 650px)"));
  assert.ok(css.includes("prefers-reduced-motion"));
  assert.ok(!css.includes("fonts.googleapis.com"));
});

test("the documented local preview command points to the bundled server", function () {
  const packageJson = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(packageJson.scripts.serve, "node scripts/serve.js");
});