export const DEFAULT_POINTS = [
  { id: 0, name: "Склад", kind: "depot", x: 10, y: 10 },
  { id: 1, name: "Заказ 1", kind: "client", x: 3, y: 4 },
  { id: 2, name: "Заказ 2", kind: "client", x: 6, y: 16 },
  { id: 3, name: "Заказ 3", kind: "client", x: 17, y: 15 },
  { id: 4, name: "Заказ 4", kind: "client", x: 17, y: 4 },
  { id: 5, name: "Заказ 5", kind: "client", x: 7, y: 12 },
  { id: 6, name: "Заказ 6", kind: "client", x: 13, y: 17 },
  { id: 7, name: "Заказ 7", kind: "client", x: 2, y: 13 },
  { id: 8, name: "Заказ 8", kind: "client", x: 18, y: 10 },
  { id: 9, name: "Заказ 9", kind: "client", x: 11, y: 3 },
  { id: 10, name: "Заказ 10", kind: "client", x: 14, y: 7 }
];

export const DEFAULT_VEHICLES = [
  { id: 1, name: "Автомобиль 1", speed: 34, detour: 1.20 },
  { id: 2, name: "Автомобиль 2", speed: 30, detour: 1.25 },
  { id: 3, name: "Автомобиль 3", speed: 38, detour: 1.15 },
  { id: 4, name: "Автомобиль 4", speed: 27, detour: 1.30 }
];

export const DEFAULT_SETTINGS = { ordersCount: 8, vehiclesCount: 3 };

export function clonePoints(points) {
  return points.map(function (point) { return { ...point }; });
}

export function cloneVehicles(vehicles) {
  return vehicles.map(function (vehicle) { return { ...vehicle }; });
}

export function validateScenario(points, vehicles) {
  const errors = [];
  const orderCount = points.length - 1;
  if (orderCount < 5 || orderCount > 10) errors.push("Количество заказов должно быть от 5 до 10.");
  if (!vehicles.length || vehicles.length > 4) errors.push("Количество автомобилей должно быть от 1 до 4.");
  vehicles.forEach(function (vehicle) {
    if (!Number.isFinite(vehicle.speed) || vehicle.speed < 5 || vehicle.speed > 120) {
      errors.push(vehicle.name + ": скорость должна быть от 5 до 120 км/ч.");
    }
    if (!Number.isFinite(vehicle.detour) || vehicle.detour < 1 || vehicle.detour > 2.5) {
      errors.push(vehicle.name + ": коэффициент непрямолинейности должен быть от 1 до 2,5.");
    }
  });
  return errors;
}

export function distanceBetween(from, to) {
  return Math.hypot(from.x - to.x, from.y - to.y);
}

export function travelTimeMatrix(points, vehicle) {
  if (!Number.isFinite(vehicle.speed) || vehicle.speed <= 0) throw new Error("Скорость автомобиля должна быть больше нуля.");
  if (!Number.isFinite(vehicle.detour) || vehicle.detour < 1) throw new Error("Коэффициент непрямолинейности не может быть меньше 1.");
  return points.map(function (from) {
    return points.map(function (to) {
      if (from.id === to.id) return 0;
      const directDistance = distanceBetween(from, to);
      const estimatedRoadDistance = directDistance * vehicle.detour;
      return estimatedRoadDistance * 60 / vehicle.speed;
    });
  });
}

export function buildTravelMatrices(points, vehicles) {
  return vehicles.map(function (vehicle) { return travelTimeMatrix(points, vehicle); });
}

export function routeTime(route, matrix) {
  if (!Array.isArray(route) || route.length === 0) return 0;
  let total = matrix[0][route[0]];
  for (let index = 0; index < route.length - 1; index += 1) {
    total += matrix[route[index]][route[index + 1]];
  }
  return total + matrix[route[route.length - 1]][0];
}

export function evaluatePlan(routesByVehicle, matrices) {
  const routeTimes = routesByVehicle.map(function (route, index) {
    return routeTime(route, matrices[index]);
  });
  return {
    routes: routesByVehicle.map(function (route) { return route.slice(); }),
    routeTimes: routeTimes,
    completionTime: Math.max.apply(null, routeTimes),
    totalDrivingTime: routeTimes.reduce(function (sum, value) { return sum + value; }, 0)
  };
}

function yieldToBrowser() {
  return new Promise(function (resolve) { setTimeout(resolve, 0); });
}

function popcount(value) {
  let count = 0;
  while (value) {
    value &= value - 1;
    count += 1;
  }
  return count;
}

export function subsetCustomers(mask, customerCount) {
  const result = [];
  for (let index = 0; index < customerCount; index += 1) {
    if (mask & (1 << index)) result.push(index + 1);
  }
  return result;
}

export function subsetLabel(mask, customerCount) {
  const values = subsetCustomers(mask, customerCount);
  return values.length ? "{" + values.join(", ") + "}" : "∅";
}

function reconstructRoute(table, mask, last) {
  const result = [];
  let currentMask = mask;
  let currentLast = last;
  while (currentMask) {
    result.push(currentLast + 1);
    const previous = table.previous[currentMask * table.customerCount + currentLast];
    currentMask ^= (1 << currentLast);
    currentLast = previous;
  }
  return result.reverse();
}

function routeFromMask(table, mask) {
  if (!mask) return [];
  return reconstructRoute(table, mask, table.bestLast[mask]);
}

function subsetIterator(mask) {
  const result = [];
  let subset = mask;
  while (true) {
    result.push(subset);
    if (subset === 0) break;
    subset = (subset - 1) & mask;
  }
  return result;
}

/**
 * Exact heterogeneous-fleet VRP solver.
 *
 * Stage 1: Held-Karp dynamic programming computes T_k(S), the shortest
 * closed route for every vehicle k and every customer subset S.
 *
 * Stage 2: a second dynamic program partitions customers between vehicles
 * and minimizes the maximum route duration (parallel completion time).
 */
export async function solveExact(points, vehicles, onProgress) {
  const errors = validateScenario(points, vehicles);
  if (errors.length) throw new Error(errors[0]);

  const customerCount = points.length - 1;
  const fullMask = (1 << customerCount) - 1;
  const matrixList = buildTravelMatrices(points, vehicles);
  const routeTables = [];
  const routeStatesTotal = vehicles.length * customerCount * (1 << (customerCount - 1));
  let routeStatesDone = 0;
  let routeProgressTicks = 0;

  for (let vehicleIndex = 0; vehicleIndex < vehicles.length; vehicleIndex += 1) {
    const matrix = matrixList[vehicleIndex];
    const stateCount = 1 << customerCount;
    const dp = new Float64Array(stateCount * customerCount);
    dp.fill(Infinity);
    const previous = new Int16Array(stateCount * customerCount);
    previous.fill(-1);

    for (let mask = 1; mask <= fullMask; mask += 1) {
      let remaining = mask;
      let lastProcessed = -1;
      while (remaining) {
        const bit = remaining & -remaining;
        const last = 31 - Math.clz32(bit);
        lastProcessed = last;
        const stateIndex = mask * customerCount + last;

        if (mask === bit) {
          dp[stateIndex] = matrix[0][last + 1];
        } else {
          const previousMask = mask ^ bit;
          let candidates = previousMask;
          let bestCost = Infinity;
          let bestPrevious = -1;
          while (candidates) {
            const previousBit = candidates & -candidates;
            const prior = 31 - Math.clz32(previousBit);
            const candidate = dp[previousMask * customerCount + prior] + matrix[prior + 1][last + 1];
            if (candidate < bestCost) {
              bestCost = candidate;
              bestPrevious = prior;
            }
            candidates ^= previousBit;
          }
          dp[stateIndex] = bestCost;
          previous[stateIndex] = bestPrevious;
        }
        routeStatesDone += 1;
        remaining ^= bit;
      }

      if ((mask & 15) === 0) {
        routeProgressTicks += 1;
        if (onProgress) onProgress({
          phase: "routes",
          done: routeStatesDone,
          total: routeStatesTotal,
          vehicleIndex: vehicleIndex + 1,
          vehicleCount: vehicles.length,
          mask: mask,
          subset: subsetLabel(mask, customerCount),
          lastCustomer: lastProcessed + 1
        });
        await yieldToBrowser();
      }
    }

    const times = new Float64Array(stateCount);
    times.fill(Infinity);
    times[0] = 0;
    const bestLast = new Int16Array(stateCount);
    bestLast.fill(-1);
    for (let mask = 1; mask <= fullMask; mask += 1) {
      let remaining = mask;
      let bestCost = Infinity;
      let bestEnd = -1;
      while (remaining) {
        const bit = remaining & -remaining;
        const last = 31 - Math.clz32(bit);
        const candidate = dp[mask * customerCount + last] + matrix[last + 1][0];
        if (candidate < bestCost) {
          bestCost = candidate;
          bestEnd = last;
        }
        remaining ^= bit;
      }
      times[mask] = bestCost;
      bestLast[mask] = bestEnd;
    }

    routeTables.push({
      customerCount: customerCount,
      dp: dp,
      previous: previous,
      times: times,
      bestLast: bestLast,
      matrix: matrix
    });
  }

  if (onProgress) onProgress({
    phase: "assignment",
    done: 0,
    total: vehicles.length * (1 << customerCount),
    transitionCount: 0,
    subset: "{}",
    vehicleIndex: 0
  });
  await yieldToBrowser();

  const stateCount = 1 << customerCount;
  const values = Array.from({ length: vehicles.length + 1 }, function () {
    const layer = new Float64Array(stateCount);
    layer.fill(Infinity);
    return layer;
  });
  const choices = Array.from({ length: vehicles.length + 1 }, function () {
    const layer = new Int32Array(stateCount);
    layer.fill(-1);
    return layer;
  });
  values[0][0] = 0;

  let assignmentStatesDone = 0;
  let transitionCount = 0;

  for (let vehicleCount = 1; vehicleCount <= vehicles.length; vehicleCount += 1) {
    const routeTimes = routeTables[vehicleCount - 1].times;
    for (let mask = 0; mask <= fullMask; mask += 1) {
      let subset = mask;
      let best = Infinity;
      let bestAssigned = -1;
      while (true) {
        const remaining = mask ^ subset;
        const prior = values[vehicleCount - 1][remaining];
        if (Number.isFinite(prior)) {
          const candidate = Math.max(prior, routeTimes[subset]);
          if (candidate < best) {
            best = candidate;
            bestAssigned = subset;
          }
        }
        transitionCount += 1;
        if (subset === 0) break;
        subset = (subset - 1) & mask;
      }
      values[vehicleCount][mask] = best;
      choices[vehicleCount][mask] = bestAssigned;
      assignmentStatesDone += 1;

      if ((mask & 15) === 15) {
        if (onProgress) onProgress({
          phase: "assignment",
          done: assignmentStatesDone,
          total: vehicles.length * stateCount,
          transitionCount: transitionCount,
          subset: subsetLabel(mask, customerCount),
          vehicleIndex: vehicleCount
        });
        await yieldToBrowser();
      }
    }
  }

  const routes = Array.from({ length: vehicles.length }, function () { return []; });
  const selectedMasks = new Int32Array(vehicles.length);
  let remainingMask = fullMask;
  for (let vehicleCount = vehicles.length; vehicleCount >= 1; vehicleCount -= 1) {
    const assigned = choices[vehicleCount][remainingMask];
    if (assigned < 0) throw new Error("Не удалось восстановить распределение заказов.");
    selectedMasks[vehicleCount - 1] = assigned;
    routes[vehicleCount - 1] = routeFromMask(routeTables[vehicleCount - 1], assigned);
    remainingMask ^= assigned;
  }

  const evaluated = evaluatePlan(routes, matrixList);
  const routeTablesForUi = routeTables.map(function (table, index) {
    return {
      times: Array.from(table.times),
      bestRoutes: Array.from({ length: stateCount }, function (_, mask) {
        return routeFromMask(table, mask);
      }),
      matrix: matrixList[index]
    };
  });

  return {
    points: clonePoints(points),
    vehicles: cloneVehicles(vehicles),
    matrices: matrixList,
    routes: evaluated.routes,
    routeTimes: evaluated.routeTimes,
    completionTime: evaluated.completionTime,
    totalDrivingTime: evaluated.totalDrivingTime,
    routeTables: routeTablesForUi,
    selectedMasks: Array.from(selectedMasks),
    assignmentValues: values.map(function (layer) { return Array.from(layer); }),
    assignmentChoices: choices.map(function (layer) { return Array.from(layer); }),
    stats: {
      routeStates: routeStatesTotal,
      assignmentStates: vehicles.length * stateCount,
      partitionTransitions: transitionCount,
      totalRouteSubsets: vehicles.length * (stateCount - 1)
    }
  };
}

function orientRouteToEnd(route, customer) {
  if (route[route.length - 1] === customer) return route.slice();
  if (route[0] === customer) return route.slice().reverse();
  return null;
}
function orientRouteToStart(route, customer) {
  if (route[0] === customer) return route.slice();
  if (route[route.length - 1] === customer) return route.slice().reverse();
  return null;
}

function permutations(values) {
  if (values.length <= 1) return [values.slice()];
  const result = [];
  values.forEach(function (value, index) {
    const tail = values.slice(0, index).concat(values.slice(index + 1));
    permutations(tail).forEach(function (suffix) { result.push([value].concat(suffix)); });
  });
  return result;
}

function assignHeuristicRoutes(routes, matrices) {
  const vehicleCount = matrices.length;
  const routeCount = routes.length;
  let best = null;

  function visit(routeIndex, used, assignment) {
    if (routeIndex === routeCount) {
      const arranged = Array.from({ length: vehicleCount }, function () { return []; });
      assignment.forEach(function (vehicleIndex, index) {
        arranged[vehicleIndex] = routes[index].slice();
      });
      const evaluated = evaluatePlan(arranged, matrices);
      if (!best || evaluated.completionTime < best.completionTime) {
        best = {
          routes: evaluated.routes,
          routeTimes: evaluated.routeTimes,
          completionTime: evaluated.completionTime,
          totalDrivingTime: evaluated.totalDrivingTime,
          vehicleAssignments: assignment.slice()
        };
      }
      return;
    }
    for (let vehicleIndex = 0; vehicleIndex < vehicleCount; vehicleIndex += 1) {
      if (used.has(vehicleIndex)) continue;
      used.add(vehicleIndex);
      assignment.push(vehicleIndex);
      visit(routeIndex + 1, used, assignment);
      assignment.pop();
      used.delete(vehicleIndex);
    }
  }
  visit(0, new Set(), []);
  return best;
}

/**
 * Parallel Clarke-Wright savings heuristic.
 * Savings are computed on the mean travel-time matrix because vehicle
 * speeds/route factors differ. Final route-to-vehicle assignment is then
 * selected using each vehicle's own matrix.
 */
export function solveClarkeWright(points, vehicles, matrices) {
  const errors = validateScenario(points, vehicles);
  if (errors.length) throw new Error(errors[0]);
  const customerCount = points.length - 1;
  const vehicleCount = vehicles.length;
  const meanMatrix = points.map(function (_, from) {
    return points.map(function (_, to) {
      return matrices.reduce(function (sum, matrix) { return sum + matrix[from][to]; }, 0) / matrices.length;
    });
  });

  const savings = [];
  for (let i = 1; i <= customerCount; i += 1) {
    for (let j = i + 1; j <= customerCount; j += 1) {
      savings.push({
        i: i,
        j: j,
        value: meanMatrix[0][i] + meanMatrix[0][j] - meanMatrix[i][j]
      });
    }
  }
  savings.sort(function (a, b) { return b.value - a.value; });

  let routes = Array.from({ length: customerCount }, function (_, index) { return [index + 1]; });
  const merges = [];

  for (const saving of savings) {
    if (routes.length <= vehicleCount) break;
    let firstIndex = routes.findIndex(function (route) { return route.includes(saving.i); });
    let secondIndex = routes.findIndex(function (route) { return route.includes(saving.j); });
    if (firstIndex === secondIndex || firstIndex < 0 || secondIndex < 0) continue;

    const first = orientRouteToEnd(routes[firstIndex], saving.i);
    const second = orientRouteToStart(routes[secondIndex], saving.j);
    if (!first || !second) continue;

    const before = routes.length;
    const merged = first.concat(second);
    routes = routes.filter(function (_, index) { return index !== firstIndex && index !== secondIndex; });
    routes.push(merged);
    merges.push({
      i: saving.i,
      j: saving.j,
      saving: saving.value,
      mergedRoute: merged.slice(),
      routesBefore: before,
      routesAfter: routes.length
    });
  }

  if (routes.length > vehicleCount) {
    throw new Error("Эвристика не смогла объединить маршруты до заданного числа автомобилей.");
  }

  const assigned = assignHeuristicRoutes(routes, matrices);
  const orderedMerges = merges.map(function (merge, index) {
    return { ...merge, step: index + 1 };
  });

  return {
    ...assigned,
    merges: orderedMerges,
    savings: savings.slice(0, Math.min(20, savings.length)),
    allSavingsCount: savings.length,
    meanMatrix: meanMatrix,
    method: "Метод экономии Кларка — Райта"
  };
}

export function validatePlan(routes, customerCount, vehicleCount) {
  const served = routes.flat();
  const unique = new Set(served);
  return (
    routes.length <= vehicleCount &&
    served.length === customerCount &&
    unique.size === customerCount &&
    Array.from({ length: customerCount }, function (_, index) { return unique.has(index + 1); }).every(Boolean)
  );
}

export function teachingExample(result) {
  const points = result.points;
  const vehicle = result.vehicles[0];
  const matrix = result.matrices[0];
  const distance01 = distanceBetween(points[0], points[1]);
  const estimatedRoad01 = distance01 * vehicle.detour;
  const time01 = matrix[0][1];
  const distance02 = distanceBetween(points[0], points[2]);
  const distance12 = distanceBetween(points[1], points[2]);
  const t01 = matrix[0][1];
  const t02 = matrix[0][2];
  const t12 = matrix[1][2];
  const t10 = matrix[1][0];
  const t20 = matrix[2][0];
  const d12To2 = t01 + t12;
  const d12To1 = t02 + t12;
  const tour12Via1 = d12To1 + t10;
  const tour12Via2 = d12To2 + t20;
  const bestPairTour = Math.min(tour12Via1, tour12Via2);
  const bestPairOrder = tour12Via1 <= tour12Via2 ? [2, 1] : [1, 2];

  const pairMask = 0b11;
  const assignmentCandidates = [];
  if (result.vehicles.length >= 2) {
    for (let vehicle2Mask = 0; vehicle2Mask <= pairMask; vehicle2Mask += 1) {
      const vehicle1Mask = pairMask ^ vehicle2Mask;
      const time1 = result.routeTables[0].times[vehicle1Mask];
      const time2 = result.routeTables[1].times[vehicle2Mask];
      assignmentCandidates.push({
        vehicle1Set: subsetLabel(vehicle1Mask, points.length - 1),
        vehicle2Set: subsetLabel(vehicle2Mask, points.length - 1),
        time1: time1,
        time2: time2,
        completion: Math.max(time1, time2)
      });
    }
  }
  assignmentCandidates.sort(function (a, b) { return a.completion - b.completion; });

  return {
    vehicleName: vehicle.name,
    speed: vehicle.speed,
    detour: vehicle.detour,
    distance01: distance01,
    estimatedRoad01: estimatedRoad01,
    time01: time01,
    distance02: distance02,
    distance12: distance12,
    t01: t01,
    t02: t02,
    t12: t12,
    t10: t10,
    t20: t20,
    d12To2: d12To2,
    d12To1: d12To1,
    tour12Via1: tour12Via1,
    tour12Via2: tour12Via2,
    bestPairTour: bestPairTour,
    bestPairOrder: bestPairOrder,
    assignmentCandidates: assignmentCandidates,
    assignmentExampleBest: assignmentCandidates[0] || null,
    finalMakespan: result.completionTime,
    finalRoutes: result.routes.map(function (route, index) {
      return {
        vehicle: result.vehicles[index].name,
        subset: subsetLabel(route.reduce(function (mask, id) { return mask | (1 << (id - 1)); }, 0), points.length - 1),
        route: route.slice(),
        time: result.routeTimes[index]
      };
    })
  };
}

export function formatNumber(value, digits) {
  if (!Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("ru-RU", {
    minimumFractionDigits: 0,
    maximumFractionDigits: digits === undefined ? 2 : digits
  }).format(value);
}