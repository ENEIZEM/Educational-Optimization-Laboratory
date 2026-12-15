import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_POINTS,
  DEFAULT_VEHICLES,
  clonePoints,
  cloneVehicles,
  distanceBetween,
  travelTimeMatrix,
  buildTravelMatrices,
  routeTime,
  evaluatePlan,
  solveExact,
  solveClarkeWright,
  teachingExample,
  validatePlan,
  validateScenario
} from "../src/model.js";

const points5 = [DEFAULT_POINTS[0], ...clonePoints(DEFAULT_POINTS.slice(1, 6))];
const vehicles2 = cloneVehicles(DEFAULT_VEHICLES.slice(0, 2));

test("travel time uses direct coordinate distance, per-vehicle coefficient and speed", function () {
  const localPoints = [
    { id: 0, name: "Склад", kind: "depot", x: 0, y: 0 },
    { id: 1, name: "Клиент", kind: "client", x: 3, y: 4 }
  ];
  const matrix = travelTimeMatrix(localPoints, { speed: 30, detour: 1.5 });
  assert.equal(distanceBetween(localPoints[0], localPoints[1]), 5);
  assert.ok(Math.abs(matrix[0][1] - 15) < 1e-10);
  assert.equal(matrix[0][0], 0);
});

test("each vehicle gets its own time matrix", function () {
  const matrices = buildTravelMatrices(points5, vehicles2);
  assert.equal(matrices.length, 2);
  assert.notEqual(matrices[0][0][1], matrices[1][0][1]);
  for (const matrix of matrices) {
    for (let i = 0; i < matrix.length; i += 1) {
      assert.equal(matrix[i][i], 0);
      for (let j = 0; j < matrix.length; j += 1) {
        assert.ok(matrix[i][j] >= 0);
        assert.ok(Math.abs(matrix[i][j] - matrix[j][i]) < 1e-10);
      }
    }
  }
});

test("route time includes depot departure, all customer legs and depot return", function () {
  const matrix = [
    [0, 5, 6],
    [5, 0, 3],
    [6, 3, 0]
  ];
  assert.equal(routeTime([1, 2], matrix), 14);
  assert.equal(routeTime([2, 1], matrix), 14);
});

test("completion time is the maximum route duration for parallel vehicles", function () {
  const matrices = [
    [[0, 2, 3, 3],[2, 0, 5, 5],[3, 5, 0, 4],[3, 5, 4, 0]],
    [[0, 2, 3, 3],[2, 0, 5, 5],[3, 5, 0, 4],[3, 5, 4, 0]]
  ];
  const result = evaluatePlan([[1], [2, 3]], matrices);
  assert.deepEqual(result.routeTimes, [4, 10]);
  assert.equal(result.completionTime, 10);
  assert.equal(result.totalDrivingTime, 14);
});

test("Held-Karp dynamic programming returns a feasible exact solution", async function () {
  const result = await solveExact(points5, vehicles2);
  const routes = result.routes.filter(function (route) { return route.length > 0; });
  assert.equal(validatePlan(routes, 5, 2), true);
  assert.ok(result.completionTime > 0);
  assert.equal(result.routeTables.length, 2);
  assert.equal(result.assignmentValues.length, 3);
  assert.ok(result.stats.routeStates > 0);
  assert.ok(result.stats.partitionTransitions > 0);
});

test("dynamic programming agrees with an independent exhaustive reference on five orders", async function () {
  const result = await solveExact(points5, vehicles2);
  const matrices = buildTravelMatrices(points5, vehicles2);
  const n = points5.length - 1;
  let best = Infinity;

  function permutations(values) {
    if (values.length <= 1) return [values.slice()];
    const output = [];
    values.forEach(function (value, index) {
      permutations(values.filter(function (_, current) { return current !== index; }))
        .forEach(function (tail) { output.push([value].concat(tail)); });
    });
    return output;
  }

  function routeCost(route, matrix) {
    return routeTime(route, matrix);
  }

  // Independent reference: assign every non-empty subset to car 1 and
  // its complement to car 2, then enumerate the order within each subset.
  for (let mask = 0; mask < (1 << n); mask += 1) {
    const first = Array.from({ length: n }, function (_, index) { return index + 1; })
      .filter(function (id) { return mask & (1 << (id - 1)); });
    const second = Array.from({ length: n }, function (_, index) { return index + 1; })
      .filter(function (id) { return !(mask & (1 << (id - 1))); });
    const firstOrders = first.length ? permutations(first) : [[]];
    const secondOrders = second.length ? permutations(second) : [[]];
    for (const route1 of firstOrders) {
      for (const route2 of secondOrders) {
        best = Math.min(best, Math.max(routeCost(route1, matrices[0]), routeCost(route2, matrices[1])));
      }
    }
  }
  assert.ok(Math.abs(result.completionTime - best) < 1e-8);
});

test("exact dynamic programming is no worse than Clarke-Wright Savings", async function () {
  const matrices = buildTravelMatrices(points5, vehicles2);
  const exact = await solveExact(points5, vehicles2);
  const heuristic = solveClarkeWright(points5, vehicles2, matrices);
  assert.ok(validatePlan(heuristic.routes.filter(function (route) { return route.length > 0; }), 5, 2));
  assert.ok(heuristic.completionTime + 1e-9 >= exact.completionTime);
  assert.equal(heuristic.merges.length, 3);
  assert.ok(heuristic.savings.length > 0);
  assert.ok(heuristic.method.includes("Кларка"));
});

test("Clarke-Wright merge trace has strictly decreasing route count", function () {
  const matrices = buildTravelMatrices(points5, vehicles2);
  const heuristic = solveClarkeWright(points5, vehicles2, matrices);
  heuristic.merges.forEach(function (merge, index) {
    assert.equal(merge.routesAfter, merge.routesBefore - 1);
    assert.equal(merge.step, index + 1);
  });
  assert.equal(heuristic.routes.filter(function (route) { return route.length; }).length, 2);
});

test("exact solver supports ten orders and four heterogeneous vehicles", async function () {
  const tenOrders = clonePoints(DEFAULT_POINTS);
  const fourVehicles = cloneVehicles(DEFAULT_VEHICLES);
  const result = await solveExact(tenOrders, fourVehicles);
  assert.equal(result.routes.length, 4);
  assert.ok(validatePlan(result.routes.filter(function (route) { return route.length; }), 10, 4));
  assert.ok(result.routeTimes.every(Number.isFinite));
});

test("teaching example links matrix values to route DP and vehicle allocation", async function () {
  const result = await solveExact(points5, vehicles2);
  const example = teachingExample(result);
  assert.ok(example.t01 > 0);
  assert.ok(example.d12To2 > example.t01);
  assert.ok(example.bestPairTour > 0);
  assert.equal(example.assignmentCandidates.length, 4);
  assert.ok(example.assignmentExampleBest.completion > 0);
});

test("invalid vehicle speed and detour coefficient are rejected", function () {
  assert.throws(function () { travelTimeMatrix(points5, { speed: 0, detour: 1.25 }); }, /скорость/i);
  assert.throws(function () { travelTimeMatrix(points5, { speed: 30, detour: .8 }); }, /не может быть меньше/i);
});

test("scenario validation enforces 5-10 orders and 1-4 vehicles", function () {
  const invalidFew = [DEFAULT_POINTS[0]].concat(clonePoints(DEFAULT_POINTS.slice(1, 4)));
  assert.match(validateScenario(invalidFew, vehicles2).join(" "), /от 5 до 10/);
  assert.match(validateScenario(points5, []).join(" "), /от 1 до 4/);
});

test("Held-Karp progress callback reports lastCustomer for every route batch", async function () {
  const progressEvents = [];
  const result = await solveExact(points5, vehicles2, function (progress) {
    if (progress.phase === "routes") {
      assert.ok(Number.isInteger(progress.lastCustomer));
      assert.ok(progress.lastCustomer >= 1 && progress.lastCustomer <= points5.length - 1);
      progressEvents.push(progress);
    }
  });
  assert.ok(progressEvents.length > 0);
  assert.ok(result.completionTime > 0);
});