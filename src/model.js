export const EPS = 1e-9;

export function cloneScenario(scenario) {
  return {
    budget: Number(scenario.budget),
    mode: scenario.mode,
    balanceWeight: Number(scenario.balanceWeight ?? 0.5),
    channels: scenario.channels.map(function (channel) {
      return {
        name: channel.name,
        scale: Number(channel.scale),
        sensitivity: Number(channel.sensitivity),
        rate: Number(channel.rate),
        min: Number(channel.min),
        max: Number(channel.max)
      };
    })
  };
}

export function validateScenario(scenario) {
  const errors = [];
  if (!Number.isFinite(scenario.budget) || scenario.budget <= 0) {
    errors.push("Общий бюджет должен быть положительным числом.");
  }
  if (!["reach", "conversions", "balanced"].includes(scenario.mode)) {
    errors.push("Выбран неизвестный критерий оптимизации.");
  }
  if (!Array.isArray(scenario.channels) || scenario.channels.length !== 3) {
    errors.push("В модели должно быть ровно три рекламных канала.");
    return errors;
  }
  scenario.channels.forEach(function (channel, index) {
    const prefix = "Канал " + (index + 1) + ": ";
    if (!Number.isFinite(channel.scale) || channel.scale <= 0) errors.push(prefix + "масштаб отклика A должен быть больше нуля.");
    if (!Number.isFinite(channel.sensitivity) || channel.sensitivity <= 0) errors.push(prefix + "чувствительность b должна быть больше нуля.");
    if (!Number.isFinite(channel.rate) || channel.rate <= 0 || channel.rate > 1) errors.push(prefix + "конверсия p должна быть в диапазоне от 0 до 1.");
    if (!Number.isFinite(channel.min) || channel.min < 0) errors.push(prefix + "минимальные расходы не могут быть отрицательными.");
    if (!Number.isFinite(channel.max) || channel.max < channel.min) errors.push(prefix + "максимум расходов должен быть не меньше минимума.");
  });
  if (scenario.channels.length === 3 && scenario.channels.every(function (c) { return Number.isFinite(c.min) && Number.isFinite(c.max); })) {
    const minimum = scenario.channels.reduce(function (sum, c) { return sum + c.min; }, 0);
    if (scenario.budget + EPS < minimum) errors.push("Бюджета недостаточно для соблюдения суммы минимальных расходов (" + formatNumber(minimum, 1) + " тыс. ₽).");
  }
  if (scenario.mode === "balanced" && (!Number.isFinite(scenario.balanceWeight) || scenario.balanceWeight < 0 || scenario.balanceWeight > 1)) {
    errors.push("Вес охвата должен находиться в диапазоне от 0 до 1.");
  }
  return errors;
}

export function responseReach(channel, budget) {
  return channel.scale * Math.log1p(channel.sensitivity * budget);
}

export function responseConversions(channel, budget) {
  return 1000 * channel.rate * responseReach(channel, budget);
}

export function marginalReach(channel, budget) {
  return channel.scale * channel.sensitivity / (1 + channel.sensitivity * budget);
}

export function marginalConversions(channel, budget) {
  return 1000 * channel.rate * marginalReach(channel, budget);
}

export function objectiveCoefficients(scenario) {
  const channels = scenario.channels;
  if (scenario.mode === "reach") {
    return channels.map(function (channel) { return channel.scale; });
  }
  if (scenario.mode === "conversions") {
    return channels.map(function (channel) { return 1000 * channel.rate * channel.scale; });
  }
  const budgetReference = scenario.budget;
  const reachReference = channels.reduce(function (sum, channel) {
    return sum + responseReach(channel, budgetReference);
  }, 0);
  const conversionReference = channels.reduce(function (sum, channel) {
    return sum + responseConversions(channel, budgetReference);
  }, 0);
  const reachWeight = scenario.balanceWeight;
  const conversionWeight = 1 - reachWeight;
  return channels.map(function (channel) {
    const reachPart = reachWeight * channel.scale / Math.max(reachReference, EPS);
    const conversionPart = conversionWeight * 1000 * channel.rate * channel.scale / Math.max(conversionReference, EPS);
    return reachPart + conversionPart;
  });
}

export function objectiveValue(channels, allocations, coefficients) {
  return channels.reduce(function (sum, channel, index) {
    return sum + coefficients[index] * Math.log1p(channel.sensitivity * allocations[index]);
  }, 0);
}

export function allocateAtLambda(channels, coefficients, lambda) {
  return channels.map(function (channel, index) {
    if (lambda <= 0) return channel.max;
    const unconstrained = coefficients[index] / lambda - 1 / channel.sensitivity;
    return Math.min(channel.max, Math.max(channel.min, unconstrained));
  });
}

export function summarizeSolution(scenario, allocations, coefficients) {
  const channels = scenario.channels.map(function (channel, index) {
    const budget = allocations[index];
    const reach = responseReach(channel, budget);
    const conversions = responseConversions(channel, budget);
    const marginal = coefficients[index] * channel.sensitivity / (1 + channel.sensitivity * budget);
    return {
      name: channel.name,
      budget: budget,
      share: budget / scenario.budget,
      reach: reach,
      conversions: conversions,
      marginal: marginal,
      min: channel.min,
      max: channel.max
    };
  });
  return {
    channels: channels,
    totalBudget: channels.reduce(function (sum, channel) { return sum + channel.budget; }, 0),
    reach: channels.reduce(function (sum, channel) { return sum + channel.reach; }, 0),
    conversions: channels.reduce(function (sum, channel) { return sum + channel.conversions; }, 0),
    objective: objectiveValue(scenario.channels, allocations, coefficients)
  };
}

export function solveOptimization(inputScenario, options) {
  const scenario = cloneScenario(inputScenario);
  const errors = validateScenario(scenario);
  if (errors.length) {
    const error = new Error(errors[0]);
    error.validationErrors = errors;
    throw error;
  }

  const coefficients = objectiveCoefficients(scenario);
  const minimum = scenario.channels.reduce(function (sum, c) { return sum + c.min; }, 0);
  const maximum = scenario.channels.reduce(function (sum, c) { return sum + c.max; }, 0);
  const targetSpend = Math.min(scenario.budget, maximum);
  let allocations;
  let lambda = null;
  let iterations = [];
  let status = "budget-limited";

  if (scenario.budget >= maximum - EPS) {
    allocations = scenario.channels.map(function (c) { return c.max; });
    status = "all-upper-bounds";
  } else if (targetSpend <= minimum + EPS) {
    allocations = scenario.channels.map(function (c) { return c.min; });
    lambda = Math.max.apply(null, scenario.channels.map(function (c, i) {
      return coefficients[i] * c.sensitivity / (1 + c.sensitivity * c.min);
    }));
    status = "all-lower-bounds";
  } else {
    let low = 0;
    let high = Math.max.apply(null, scenario.channels.map(function (c, i) {
      return coefficients[i] * c.sensitivity / (1 + c.sensitivity * c.min);
    })) + 1;
    const maxIterations = (options && options.maxIterations) || 100;
    const tolerance = (options && options.tolerance) || 1e-10;

    for (let iteration = 1; iteration <= maxIterations; iteration += 1) {
      const middle = (low + high) / 2;
      const candidate = allocateAtLambda(scenario.channels, coefficients, middle);
      const spend = candidate.reduce(function (sum, value) { return sum + value; }, 0);
      const difference = spend - targetSpend;
      iterations.push({
        iteration: iteration,
        low: low,
        high: high,
        lambda: middle,
        spend: spend,
        difference: difference,
        allocations: candidate
      });
      if (Math.abs(difference) <= tolerance) {
        lambda = middle;
        allocations = candidate;
        break;
      }
      if (difference > 0) low = middle;
      else high = middle;
      lambda = (low + high) / 2;
      allocations = allocateAtLambda(scenario.channels, coefficients, lambda);
    }
    if (!allocations) allocations = allocateAtLambda(scenario.channels, coefficients, lambda);
    status = "budget-limited";
  }

  const summary = summarizeSolution(scenario, allocations, coefficients);
  const budgetSlack = Math.max(0, scenario.budget - summary.totalBudget);
  const kkt = verifyKkt(scenario, allocations, coefficients, lambda, targetSpend);
  return {
    scenario: scenario,
    coefficients: coefficients,
    allocations: allocations,
    lambda: lambda,
    iterations: iterations,
    status: status,
    targetSpend: targetSpend,
    budgetSlack: budgetSlack,
    summary: summary,
    kkt: kkt,
    iterationCount: iterations.length
  };
}

export function verifyKkt(scenario, allocations, coefficients, lambda, targetSpend) {
  const details = scenario.channels.map(function (channel, index) {
    const x = allocations[index];
    const derivative = coefficients[index] * channel.sensitivity / (1 + channel.sensitivity * x);
    const atLower = Math.abs(x - channel.min) <= 1e-6;
    const atUpper = Math.abs(x - channel.max) <= 1e-6;
    let valid;
    let condition;
    if (lambda === null) {
      valid = atUpper;
      condition = "Верхняя граница активна";
    } else if (atLower) {
      valid = derivative <= lambda + 2e-6;
      condition = "Нижняя граница: f′(xᵢ) ≤ λ";
    } else if (atUpper) {
      valid = derivative >= lambda - 2e-6;
      condition = "Верхняя граница: f′(xᵢ) ≥ λ";
    } else {
      valid = Math.abs(derivative - lambda) <= 2e-6;
      condition = "Внутренняя точка: f′(xᵢ) = λ";
    }
    return { name: channel.name, derivative: derivative, condition: condition, valid: valid, atLower: atLower, atUpper: atUpper };
  });
  const spend = allocations.reduce(function (sum, value) { return sum + value; }, 0);
  const budgetValid = spend <= scenario.budget + 1e-6 && Math.abs(spend - targetSpend) <= 1e-5;
  return {
    channels: details,
    budgetValid: budgetValid,
    allValid: budgetValid && details.every(function (item) { return item.valid; }),
    spend: spend
  };
}

export function gridSearch(inputScenario, step) {
  const scenario = cloneScenario(inputScenario);
  const errors = validateScenario(scenario);
  if (errors.length) {
    const error = new Error(errors[0]);
    error.validationErrors = errors;
    throw error;
  }
  const coefficients = objectiveCoefficients(scenario);
  const targetSpend = Math.min(scenario.budget, scenario.channels.reduce(function (sum, c) { return sum + c.max; }, 0));
  const gridStep = Math.max(0.1, Number(step) || 5);
  const first = scenario.channels[0];
  const second = scenario.channels[1];
  const third = scenario.channels[2];
  const values1 = buildGridValues(first.min, first.max, gridStep);
  const values2 = buildGridValues(second.min, second.max, gridStep);
  let best = null;
  let tested = 0;

  values1.forEach(function (x1) {
    values2.forEach(function (x2) {
      const x3 = targetSpend - x1 - x2;
      if (x3 < third.min - EPS || x3 > third.max + EPS) return;
      const allocations = [x1, x2, x3];
      const score = objectiveValue(scenario.channels, allocations, coefficients);
      tested += 1;
      if (!best || score > best.score) best = { allocations: allocations, score: score };
    });
  });
  if (!best) {
    const exact = solveOptimization(scenario);
    return { allocations: exact.allocations, score: exact.summary.objective, tested: 0, step: gridStep, fallback: true, targetSpend: targetSpend };
  }
  return { allocations: best.allocations, score: best.score, tested: tested, step: gridStep, fallback: false, targetSpend: targetSpend };
}

function buildGridValues(minimum, maximum, step) {
  const values = [];
  for (let value = minimum; value <= maximum + EPS; value += step) {
    values.push(Math.min(value, maximum));
  }
  if (!values.length || Math.abs(values[values.length - 1] - maximum) > EPS) values.push(maximum);
  return values;
}

export function budgetSweep(inputScenario, budgets) {
  return budgets.map(function (budget) {
    const scenario = cloneScenario(inputScenario);
    scenario.budget = budget;
    const result = solveOptimization(scenario);
    return {
      budget: budget,
      allocations: result.allocations,
      reach: result.summary.reach,
      conversions: result.summary.conversions,
      objective: result.summary.objective,
      status: result.status
    };
  });
}

export function formatNumber(value, digits) {
  if (!Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("ru-RU", {
    minimumFractionDigits: 0,
    maximumFractionDigits: digits === undefined ? 2 : digits
  }).format(value);
}

export function objectiveLabel(mode) {
  if (mode === "reach") return "Максимум охвата";
  if (mode === "balanced") return "Баланс охвата и конверсий";
  return "Максимум конверсий";
}