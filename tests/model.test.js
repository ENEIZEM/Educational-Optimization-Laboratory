import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_POINTS,
  clonePoints,
  travelTimeMatrix,
  routeTime,
  evaluatePlan,
  enumeratePlans,
  heuristicPlan,
  validatePlan
} from "../src/model.js";

test("travel time matrix has zero diagonal and symmetric positive values", function () {
  const matrix = travelTimeMatrix(DEFAULT_POINTS, 30, 1.25);
  assert.equal(matrix.length, 7);
  for (let i = 0; i < matrix.length; i += 1) {
    assert.equal(matrix[i][i], 0);
    for (let j = 0; j < matrix.length; j += 1) {
      assert.ok(matrix[i][j] >= 0);
      assert.ok(Math.abs(matrix[i][j] - matrix[j][i]) < 1e-10);
    }
  }
});

test("travel time uses distance, detour factor and average speed", function () {
  const points = [
    { id: 0, name: "Склад", kind: "depot", x: 0, y: 0 },
    { id: 1, name: "Клиент", kind: "client", x: 3, y: 4 }
  ];
  const matrix = travelTimeMatrix(points, 30, 1.5);
  assert.ok(Math.abs(matrix[0][1] - 15) < 1e-10);
});

test("a plan completion time is the longest route when vehicles operate in parallel", function () {
  const matrix = [
    [0, 2, 3, 3],
    [2, 0, 5, 5],
    [3, 5, 0, 4],
    [3, 5, 4, 0]
  ];
  const plan = evaluatePlan([[1], [2, 3]], matrix);
  assert.deepEqual(plan.routeTimes, [4, 10]);
  assert.equal(plan.totalTime, 10);
  assert.equal(plan.sumRouteTime, 14);
});

test("a route includes the trip from depot and return to depot", function () {
  const matrix = [
    [0, 5, 6],
    [5, 0, 3],
    [6, 3, 0]
  ];
  assert.equal(routeTime([1, 2], matrix), 14);
  assert.equal(routeTime([2, 1], matrix), 14);
});

test("candidate enumeration contains all one-vehicle and two-vehicle plans", function () {
  assert.equal(enumeratePlans(6, 1).length, 720);
  assert.equal(enumeratePlans(6, 2).length, 2520);
  assert.equal(enumeratePlans(3, 2).length, 12);
});

test("exact enumeration always returns a valid plan within the fleet limit", function () {
  const matrix = travelTimeMatrix(DEFAULT_POINTS, 30, 1.25);
  const plans = enumeratePlans(6, 2);
  let best = null;
  plans.forEach(function (candidate) {
    const current = evaluatePlan(candidate.routes, matrix);
    if (!best || current.totalTime < best.totalTime) best = current;
  });
  assert.equal(validatePlan(best, 6, 2), true);
  assert.ok(best.totalTime > 0);
  assert.ok(best.routes.length <= 2);
});

test("the default layout benefits from parallel vehicles and has a known optimum", function () {
  const matrix = travelTimeMatrix(DEFAULT_POINTS, 30, 1.25);
  let best = null;
  enumeratePlans(6, 2).forEach(function (candidate) {
    const plan = evaluatePlan(candidate.routes, matrix);
    if (!best || plan.totalTime < best.totalTime) best = plan;
  });
  assert.equal(best.routes.length, 2);
  assert.ok(Math.abs(best.totalTime - 73.5113499603) < 0.02);
});

test("heuristic plan is feasible and cannot beat the exact global minimum", function () {
  const matrix = travelTimeMatrix(DEFAULT_POINTS, 30, 1.25);
  const candidates = enumeratePlans(6, 2);
  let exact = Infinity;
  candidates.forEach(function (candidate) {
    exact = Math.min(exact, evaluatePlan(candidate.routes, matrix).totalTime);
  });
  const heuristic = heuristicPlan(6, 2, matrix);
  assert.equal(validatePlan(heuristic, 6, 2), true);
  assert.ok(heuristic.totalTime + 1e-9 >= exact);
  assert.ok(heuristic.totalTime > exact + 1);
});

test("every order is visited exactly once in a feasible plan", function () {
  const plan = { routes: [[1, 3], [2, 4, 6, 5]] };
  assert.equal(validatePlan(plan, 6, 2), true);
  assert.equal(validatePlan({ routes: [[1, 2], [2, 3, 4, 5, 6]] }, 6, 2), false);
  assert.equal(validatePlan({ routes: [[1, 2, 3, 4, 5, 6]] }, 6, 0), false);
});

test("moving an address changes travel times but does not mutate default coordinates", function () {
  const points = clonePoints(DEFAULT_POINTS);
  const initial = travelTimeMatrix(points, 30, 1.25);
  points[1].x += 5;
  const changed = travelTimeMatrix(points, 30, 1.25);
  assert.notEqual(changed[0][1], initial[0][1]);
  assert.equal(DEFAULT_POINTS[1].x, 2);
});

test("invalid speed and road detour are rejected", function () {
  assert.throws(function () { travelTimeMatrix(DEFAULT_POINTS, 0, 1.25); }, /скорость/i);
  assert.throws(function () { travelTimeMatrix(DEFAULT_POINTS, 30, .8); }, /объезда/i);
});

test("the exact-search guard limits the demonstration to a manageable number of orders", function () {
  assert.throws(function () { enumeratePlans(9, 2); }, /от 1 до 6 заказов/i);
});