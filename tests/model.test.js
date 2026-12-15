import test from "node:test";
import assert from "node:assert/strict";
import {
  cloneScenario,
  solveOptimization,
  gridSearch,
  objectiveCoefficients,
  responseReach,
  responseConversions,
  validateScenario
} from "../src/model.js";

const baseScenario = {
  budget: 90,
  mode: "reach",
  balanceWeight: 0.5,
  channels: [
    { name: "A", scale: 10, sensitivity: 0.1, rate: 0.02, min: 0, max: 100 },
    { name: "B", scale: 10, sensitivity: 0.1, rate: 0.02, min: 0, max: 100 },
    { name: "C", scale: 10, sensitivity: 0.1, rate: 0.02, min: 0, max: 100 }
  ]
};

test("equal channels receive equal budget at the symmetric optimum", function () {
  const result = solveOptimization(baseScenario);
  result.allocations.forEach(function (value) {
    assert.ok(Math.abs(value - 30) < 1e-6);
  });
  assert.ok(Math.abs(result.summary.totalBudget - 90) < 1e-6);
  assert.equal(result.kkt.allValid, true);
});

test("interior optimum equalizes marginal objective values", function () {
  const scenario = cloneScenario(baseScenario);
  scenario.channels[0].scale = 20;
  scenario.channels[1].scale = 12;
  scenario.channels[2].scale = 8;
  const result = solveOptimization(scenario);
  const marginal = result.kkt.channels.map(function (item) { return item.derivative; });
  assert.ok(Math.max.apply(null, marginal) - Math.min.apply(null, marginal) < 1e-6);
  assert.equal(result.kkt.allValid, true);
});

test("minimum and maximum channel bounds are respected", function () {
  const scenario = cloneScenario(baseScenario);
  scenario.channels[0].min = 15;
  scenario.channels[1].min = 10;
  scenario.channels[2].min = 5;
  scenario.channels[0].max = 22;
  scenario.channels[1].max = 55;
  scenario.channels[2].max = 60;
  const result = solveOptimization(scenario);
  result.allocations.forEach(function (value, index) {
    assert.ok(value >= scenario.channels[index].min - 1e-7);
    assert.ok(value <= scenario.channels[index].max + 1e-7);
  });
  assert.ok(Math.abs(result.summary.totalBudget - 90) < 1e-6);
  assert.equal(result.kkt.allValid, true);
});

test("insufficient budget is rejected with a useful validation error", function () {
  const scenario = cloneScenario(baseScenario);
  scenario.channels.forEach(function (channel) { channel.min = 5; });
  scenario.budget = 9;
  assert.match(validateScenario(scenario).join(" "), /недостаточно/i);
  assert.throws(function () { solveOptimization(scenario); }, /Бюджета недостаточно/i);
});

test("budget above channel capacity leaves the unused remainder unspent", function () {
  const scenario = cloneScenario(baseScenario);
  scenario.budget = 400;
  const result = solveOptimization(scenario);
  assert.deepEqual(result.allocations, [100, 100, 100]);
  assert.equal(result.status, "all-upper-bounds");
  assert.ok(Math.abs(result.budgetSlack - 100) < 1e-8);
  assert.equal(result.kkt.allValid, true);
});

test("objective modes produce positive coefficients and distinct conversion response", function () {
  const reachCoefficients = objectiveCoefficients(baseScenario);
  const conversionScenario = cloneScenario(baseScenario);
  conversionScenario.mode = "conversions";
  const conversionCoefficients = objectiveCoefficients(conversionScenario);
  assert.ok(reachCoefficients.every(function (value) { return value > 0; }));
  assert.ok(conversionCoefficients.every(function (value) { return value > 0; }));
  assert.ok(responseConversions(baseScenario.channels[0], 20) > 0);
  assert.ok(responseReach(baseScenario.channels[0], 20) > 0);
});

test("grid search finds a close approximation to the exact solution", function () {
  const scenario = cloneScenario(baseScenario);
  scenario.channels[0].scale = 20;
  scenario.channels[1].scale = 14;
  scenario.channels[2].scale = 9;
  const exact = solveOptimization(scenario);
  const grid = gridSearch(scenario, 1);
  assert.ok(grid.tested > 0);
  assert.ok(exact.summary.objective + 1e-8 >= grid.score);
  assert.ok(Math.abs(grid.allocations.reduce(function (a, b) { return a + b; }, 0) - scenario.budget) < 1e-7);
});

test("cloneScenario does not mutate the source object", function () {
  const copy = cloneScenario(baseScenario);
  copy.channels[0].scale = 999;
  assert.equal(baseScenario.channels[0].scale, 10);
});

test("the default campaign scenario solves in every optimization mode", function () {
  const scenario = {
    budget: 300,
    mode: "conversions",
    balanceWeight: 0.5,
    channels: [
      { name: "A", scale: 30, sensitivity: 0.035, rate: 0.025, min: 10, max: 160 },
      { name: "B", scale: 25, sensitivity: 0.05, rate: 0.032, min: 10, max: 150 },
      { name: "C", scale: 22, sensitivity: 0.065, rate: 0.04, min: 10, max: 130 }
    ]
  };
  for (const mode of ["reach", "conversions", "balanced"]) {
    const current = cloneScenario(scenario);
    current.mode = mode;
    const result = solveOptimization(current);
    assert.ok(Math.abs(result.summary.totalBudget - 300) < 1e-6);
    assert.ok(result.summary.reach > 0);
    assert.ok(result.summary.conversions > 0);
    assert.equal(result.kkt.allValid, true, "KKT check failed in mode " + mode);
  }
});

test("balanced objective endpoints agree with the corresponding single KPI mode", function () {
  const reach = cloneScenario(baseScenario);
  reach.mode = "reach";
  const reachResult = solveOptimization(reach);
  const reachBalanced = cloneScenario(baseScenario);
  reachBalanced.mode = "balanced";
  reachBalanced.balanceWeight = 1;
  const reachBalancedResult = solveOptimization(reachBalanced);
  reachResult.allocations.forEach(function (value, index) {
    assert.ok(Math.abs(value - reachBalancedResult.allocations[index]) < 1e-6);
  });

  const conversions = cloneScenario(baseScenario);
  conversions.mode = "conversions";
  const conversionResult = solveOptimization(conversions);
  const conversionBalanced = cloneScenario(baseScenario);
  conversionBalanced.mode = "balanced";
  conversionBalanced.balanceWeight = 0;
  const conversionBalancedResult = solveOptimization(conversionBalanced);
  conversionResult.allocations.forEach(function (value, index) {
    assert.ok(Math.abs(value - conversionBalancedResult.allocations[index]) < 1e-6);
  });
});

test("budget sensitivity sweep returns valid allocations for each scenario", function () {
  const results = [30, 45, 60, 75, 90].map(function (budget) {
    const scenario = cloneScenario(baseScenario);
    scenario.budget = budget;
    return solveOptimization(scenario);
  });
  results.forEach(function (result) {
    assert.ok(Math.abs(result.summary.totalBudget - result.scenario.budget) < 1e-6);
    assert.equal(result.kkt.allValid, true);
  });
});