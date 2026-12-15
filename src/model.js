export const DEFAULT_POINTS = [
  { id: 0, name: "Склад", kind: "depot", x: 10, y: 8 },
  { id: 1, name: "Заказ 1", kind: "client", x: 4, y: 3 },
  { id: 2, name: "Заказ 2", kind: "client", x: 5, y: 16 },
  { id: 3, name: "Заказ 3", kind: "client", x: 16, y: 14 },
  { id: 4, name: "Заказ 4", kind: "client", x: 15, y: 4 },
  { id: 5, name: "Заказ 5", kind: "client", x: 7, y: 11 },
  { id: 6, name: "Заказ 6", kind: "client", x: 14, y: 15 }
];

export const DEFAULT_SETTINGS = {
  vehicles: 2,
  speed: 30,
  detour: 1.25
};

export function clonePoints(points) {
  return points.map(function (point) { return { ...point }; });
}

export function travelTimeMatrix(points, speed, detour) {
  if (!Number.isFinite(speed) || speed <= 0) throw new Error("Средняя скорость должна быть больше нуля.");
  if (!Number.isFinite(detour) || detour < 1) throw new Error("Коэффициент объезда не может быть меньше 1.");
  return points.map(function (from) {
    return points.map(function (to) {
      if (from.id === to.id) return 0;
      const distance = Math.hypot(from.x - to.x, from.y - to.y);
      return distance * detour * 60 / speed;
    });
  });
}

export function routeTime(route, matrix) {
  if (!Array.isArray(route) || route.length === 0) return 0;
  let total = matrix[0][route[0]];
  for (let index = 0; index < route.length - 1; index += 1) {
    total += matrix[route[index]][route[index + 1]];
  }
  total += matrix[route[route.length - 1]][0];
  return total;
}

export function evaluatePlan(routes, matrix) {
  const routeTimes = routes.map(function (route) { return routeTime(route, matrix); });
  return {
    routes: routes.map(function (route) { return route.slice(); }),
    routeTimes: routeTimes,
    // Vehicles operate in parallel: completion time is set by the last vehicle.
    totalTime: Math.max.apply(null, routeTimes),
    sumRouteTime: routeTimes.reduce(function (sum, value) { return sum + value; }, 0)
  };
}

export function permutations(values) {
  if (values.length <= 1) return [values.slice()];
  const result = [];
  values.forEach(function (value, index) {
    const rest = values.slice(0, index).concat(values.slice(index + 1));
    permutations(rest).forEach(function (tail) { result.push([value].concat(tail)); });
  });
  return result;
}

export function enumeratePlans(customerCount, maxVehicles) {
  if (!Number.isInteger(customerCount) || customerCount < 1 || customerCount > 6) {
    throw new Error("Для учебного точного перебора выберите от 1 до 6 заказов.");
  }
  if (![1, 2].includes(maxVehicles)) {
    throw new Error("В этой демонстрационной модели предусмотрено от 1 до 2 автомобилей.");
  }
  const clients = Array.from({ length: customerCount }, function (_, index) { return index + 1; });
  const plans = permutations(clients).map(function (route) { return { routes: [route] }; });

  if (maxVehicles === 2 && customerCount >= 2) {
    const subsetLimit = 1 << customerCount;
    for (let mask = 1; mask < subsetLimit - 1; mask += 1) {
      // Customer 1 is always assigned to vehicle 1 to avoid counting the same
      // pair twice with the vehicle labels exchanged.
      if ((mask & 1) === 0) continue;
      const firstGroup = [];
      const secondGroup = [];
      clients.forEach(function (client, index) {
        if (mask & (1 << index)) firstGroup.push(client);
        else secondGroup.push(client);
      });
      const firstOrders = permutations(firstGroup);
      const secondOrders = permutations(secondGroup);
      firstOrders.forEach(function (firstRoute) {
        secondOrders.forEach(function (secondRoute) {
          plans.push({ routes: [firstRoute, secondRoute] });
        });
      });
    }
  }
  return plans;
}

export function nearestNeighbourPlan(customerCount, matrix) {
  const remaining = new Set(Array.from({ length: customerCount }, function (_, index) { return index + 1; }));
  const route = [];
  let current = 0;
  while (remaining.size) {
    let best = null;
    let bestTime = Infinity;
    remaining.forEach(function (client) {
      if (matrix[current][client] < bestTime) {
        best = client;
        bestTime = matrix[current][client];
      }
    });
    route.push(best);
    remaining.delete(best);
    current = best;
  }
  return evaluatePlan([route], matrix);
}

export function cheapestInsertionPlan(customerCount, matrix) {
  const remaining = new Set(Array.from({ length: customerCount }, function (_, index) { return index + 1; }));
  if (customerCount < 2) return nearestNeighbourPlan(customerCount, matrix);

  let farthest = 1;
  for (let client = 2; client <= customerCount; client += 1) {
    if (matrix[0][client] > matrix[0][farthest]) farthest = client;
  }
  remaining.delete(farthest);

  let secondSeed = null;
  let seedDistance = -Infinity;
  remaining.forEach(function (client) {
    const distance = matrix[farthest][client];
    if (distance > seedDistance) {
      seedDistance = distance;
      secondSeed = client;
    }
  });
  remaining.delete(secondSeed);
  const routes = [[farthest], [secondSeed]];

  while (remaining.size) {
    let best = null;
    remaining.forEach(function (client) {
      routes.forEach(function (route, routeIndex) {
        for (let position = 0; position <= route.length; position += 1) {
          const previous = position === 0 ? 0 : route[position - 1];
          const next = position === route.length ? 0 : route[position];
          const added = matrix[previous][client] + matrix[client][next] - matrix[previous][next];
          if (!best || added < best.added) {
            best = { client: client, routeIndex: routeIndex, position: position, added: added };
          }
        }
      });
    });
    routes[best.routeIndex].splice(best.position, 0, best.client);
    remaining.delete(best.client);
  }
  return evaluatePlan(routes, matrix);
}

export function heuristicPlan(customerCount, maxVehicles, matrix) {
  const oneVehicle = nearestNeighbourPlan(customerCount, matrix);
  if (maxVehicles === 1 || customerCount < 2) {
    return { ...oneVehicle, method: "Ближайший сосед" };
  }
  const twoVehicles = cheapestInsertionPlan(customerCount, matrix);
  if (oneVehicle.totalTime <= twoVehicles.totalTime) {
    return { ...oneVehicle, method: "Ближайший сосед" };
  }
  return { ...twoVehicles, method: "Дешёвая вставка" };
}

export function validatePlan(plan, customerCount, maxVehicles) {
  const served = plan.routes.flat();
  const unique = new Set(served);
  return (
    plan.routes.length >= 1 &&
    plan.routes.length <= maxVehicles &&
    served.length === customerCount &&
    unique.size === customerCount &&
    Array.from({ length: customerCount }, function (_, index) { return unique.has(index + 1); }).every(Boolean)
  );
}

export function formatNumber(value, digits) {
  if (!Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("ru-RU", {
    minimumFractionDigits: 0,
    maximumFractionDigits: digits === undefined ? 1 : digits
  }).format(value);
}