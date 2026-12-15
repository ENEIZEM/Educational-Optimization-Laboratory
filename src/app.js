import {
  DEFAULT_POINTS,
  DEFAULT_VEHICLES,
  DEFAULT_SETTINGS,
  clonePoints,
  cloneVehicles,
  validateScenario,
  distanceBetween,
  buildTravelMatrices,
  routeTime,
  solveExact,
  solveClarkeWright,
  teachingExample,
  subsetCustomers,
  subsetLabel,
  validatePlan,
  formatNumber
} from "./model.js";

const ROUTE_COLORS = ["#2566a8", "#be713d", "#28836c", "#8062a8"];
const $ = function (selector) { return document.querySelector(selector); };
const $$ = function (selector) { return Array.from(document.querySelectorAll(selector)); };

let points = [DEFAULT_POINTS[0]].concat(clonePoints(DEFAULT_POINTS.slice(1, DEFAULT_SETTINGS.ordersCount + 1)));
let vehicles = cloneVehicles(DEFAULT_VEHICLES.slice(0, DEFAULT_SETTINGS.vehiclesCount));
let settings = { ...DEFAULT_SETTINGS };
let matrices = [];
let exactResult = null;
let heuristicResult = null;
let currentStage = 0;
let unlockedStage = 0;
let matrixVehicleIndex = 0;
let searchRunning = false;
let dragIndex = null;

function fmt(value, digits) {
  return formatNumber(value, digits === undefined ? 2 : digits);
}
function typeset(element) {
  if (window.MathJax && typeof window.MathJax.typesetPromise === "function") {
    window.MathJax.typesetPromise(element ? [element] : undefined).catch(function () {});
  }
}
function notify(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  window.clearTimeout(notify.timer);
  notify.timer = window.setTimeout(function () { toast.classList.remove("show"); }, 2600);
}

function xPixel(point) { return 60 + point.x * 38; }
function yPixel(point) { return 430 - point.y * 24; }

function renderMap(id, routes, editable) {
  const svg = $("#" + id);
  const items = [];
  for (let x = 70; x <= 750; x += 68) {
    items.push('<line x1="' + x + '" y1="18" x2="' + x + '" y2="455" stroke="#e1e4dc" stroke-width="1"/>');
  }
  for (let y = 44; y <= 440; y += 55) {
    items.push('<line x1="25" y1="' + y + '" x2="775" y2="' + y + '" stroke="#e1e4dc" stroke-width="1"/>');
  }
  items.push('<path d="M25 455H775" stroke="#d4d9d2" stroke-width="2"/>');
  items.push('<path d="M25 18V455" stroke="#d4d9d2" stroke-width="2"/>');

  (routes || []).forEach(function (route, index) {
    if (!route || !route.length) return;
    const sequence = [0].concat(route).concat([0]);
    const path = sequence.map(function (pointId, position) {
      const point = points[pointId];
      return (position === 0 ? "M" : "L") + xPixel(point) + "," + yPixel(point);
    }).join(" ");
    items.push('<path d="' + path + '" fill="none" stroke="' + ROUTE_COLORS[index % ROUTE_COLORS.length] +
      '" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" opacity=".92"/>');
  });

  points.forEach(function (point) {
    const x = xPixel(point);
    const y = yPixel(point);
    const isDepot = point.kind === "depot";
    const fill = isDepot ? "#273e47" : "#587f91";
    const radius = isDepot ? 18 : 15;
    const label = isDepot ? "С" : String(point.id);
    items.push('<g data-point-index="' + point.id + '" transform="translate(' + x + " " + y + ')" ' +
      (editable && !isDepot ? 'class="drag-point"' : "") + '>');
    if (editable && !isDepot) items.push('<circle r="23" fill="transparent"/>');
    items.push('<circle r="' + radius + '" fill="' + fill + '" stroke="#fffefa" stroke-width="3"/>');
    items.push('<text x="0" y="5" text-anchor="middle" fill="#ffffff" font-size="' + (isDepot ? 13 : 14) +
      '" font-weight="800">' + label + "</text>");
    items.push('<text x="0" y="' + (radius + 18) + '" text-anchor="middle" fill="#34454c" font-size="12" font-weight="700">' +
      (isDepot ? "СКЛАД" : "Заказ " + point.id) + "</text>");
    items.push("</g>");
  });
  svg.innerHTML = items.join("");
}

function renderVehicleEditor() {
  $("#vehiclesEditor").innerHTML = vehicles.map(function (vehicle, index) {
    return '<div class="vehicle-edit-row">' +
      '<div class="vehicle-edit-name"><i class="vehicle-color" style="background:' + ROUTE_COLORS[index] + '"></i>' + vehicle.name + "</div>" +
      '<div class="vehicle-edit-field"><label for="vehicle-speed-' + index + '">Скорость, км/ч</label>' +
      '<input id="vehicle-speed-' + index + '" type="number" min="5" max="120" step="1" value="' + vehicle.speed +
      '" data-vehicle="' + index + '" data-field="speed"></div>' +
      '<div class="vehicle-edit-field"><label for="vehicle-detour-' + index + '">Коэффициент α</label>' +
      '<input id="vehicle-detour-' + index + '" type="number" min="1" max="2.5" step="0.05" value="' + vehicle.detour +
      '" data-vehicle="' + index + '" data-field="detour"></div></div>';
  }).join("");
  $$(".choice-button").forEach(function (button) {
    button.classList.toggle("selected", Number(button.dataset.vehicles) === vehicles.length);
  });
}

function resizeOrders(count) {
  const depot = points[0] || { ...DEFAULT_POINTS[0] };
  const existing = clonePoints(points.slice(1));
  const next = [depot];
  for (let index = 0; index < count; index += 1) {
    const defaultPoint = DEFAULT_POINTS[index + 1];
    const current = existing[index] || defaultPoint;
    next.push({ ...current, id: index + 1, name: "Заказ " + (index + 1), kind: "client" });
  }
  points = next;
  settings.ordersCount = count;
}

function renderMatrixTabs() {
  $("#matrixVehicleTabs").innerHTML = vehicles.map(function (vehicle, index) {
    return '<button class="matrix-tab' + (index === matrixVehicleIndex ? " active" : "") +
      '" data-matrix-vehicle="' + index + '" type="button">' + vehicle.name + "</button>";
  }).join("");
  $$("#matrixVehicleTabs button").forEach(function (button) {
    button.addEventListener("click", function () {
      matrixVehicleIndex = Number(button.dataset.matrixVehicle);
      renderMatrix();
    });
  });
}

function renderMatrix() {
  if (!matrices.length) return;
  matrixVehicleIndex = Math.min(matrixVehicleIndex, vehicles.length - 1);
  renderMatrixTabs();
  const vehicle = vehicles[matrixVehicleIndex];
  const matrix = matrices[matrixVehicleIndex];
  $("#matrixVehicleInfo").textContent =
    vehicle.name + ": скорость " + fmt(vehicle.speed, 0) + " км/ч; коэффициент непрямолинейности α = " + fmt(vehicle.detour, 2) + ".";
  const headers = ["Склад"].concat(points.slice(1).map(function (point) { return point.id; }));
  let html = "<thead><tr><th>Откуда ↓ / Куда →</th>" +
    headers.map(function (header) { return "<th>" + header + "</th>"; }).join("") + "</tr></thead><tbody>";
  matrix.forEach(function (row, rowIndex) {
    html += "<tr><th>" + (rowIndex === 0 ? "Склад" : "Заказ " + rowIndex) + "</th>";
    row.forEach(function (value, columnIndex) {
      html += '<td' + (rowIndex === columnIndex ? ' class="diagonal"' : "") + ">" +
        (rowIndex === columnIndex ? "—" : fmt(value, 1)) + "</td>";
    });
    html += "</tr>";
  });
  $("#timeMatrix").innerHTML = html;
}

function renderScenarioPreview() {
  if (!matrices.length) return;
  const vehicle = vehicles[0];
  const matrix = matrices[0];
  const depot = points[0];
  const customer = points[1];
  const distance = distanceBetween(depot, customer);
  const estimatedRoadDistance = distance * vehicle.detour;
  const time = matrix[0][1];
  $("#timeExample").innerHTML =
    '<strong>Числовой пример для ' + vehicle.name + ': склад → заказ 1.</strong>' +
    '<span class="calc-line">1. Прямое расстояние по координатам: d = ' + fmt(distance, 2) + " км.</span>" +
    '<span class="calc-line">2. Условная оценка длины пути: d · α = ' + fmt(distance, 2) + " · " + fmt(vehicle.detour, 2) +
    " = " + fmt(estimatedRoadDistance, 2) + " км.</span>" +
    '<span class="calc-line">3. Время: t = 60 · ' + fmt(estimatedRoadDistance, 2) + " / " + fmt(vehicle.speed, 0) +
    " = <strong>" + fmt(time, 2) + " минуты.</strong></span>" +
    '<span class="calc-line">Именно это число попадёт в строку «Склад», столбец «Заказ 1» матрицы времени.</span>';

  const t01 = matrix[0][1];
  const t12 = matrix[1][2];
  const t20 = matrix[2][0];
  $("#routeExample").innerHTML =
    '<strong>Пример маршрута: Склад → Заказ 1 → Заказ 2 → Склад.</strong>' +
    '<span class="calc-line">Берём из матрицы три значения: t₀₁ = ' + fmt(t01, 2) +
    ", t₁₂ = " + fmt(t12, 2) + ", t₂₀ = " + fmt(t20, 2) + " минуты.</span>" +
    '<span class="calc-line">Подставляем в формулу маршрута: T = ' + fmt(t01, 2) + " + " + fmt(t12, 2) +
    " + " + fmt(t20, 2) + " = <strong>" + fmt(t01 + t12 + t20, 2) + " минуты.</strong></span>" +
    '<span class="calc-line">Алгоритм будет сравнивать такие значения для разных порядков посещения и наборов заказов.</span>';
}

function buildScenario() {
  const errors = validateScenario(points, vehicles);
  if (errors.length) throw new Error(errors[0]);
  matrices = buildTravelMatrices(points, vehicles);
  return matrices;
}

function updateStageNavigation() {
  $$(".stage-link").forEach(function (button) {
    const index = Number(button.dataset.stage);
    button.classList.toggle("active", index === currentStage);
    button.classList.toggle("done", index < currentStage);
    button.disabled = index > unlockedStage;
  });
}
function goToStage(nextStage) {
  if (nextStage > unlockedStage || nextStage < 0 || nextStage > 3) return;
  currentStage = nextStage;
  $$(".stage").forEach(function (view, index) { view.classList.toggle("active", index === currentStage); });
  updateStageNavigation();
  if (currentStage === 1) {
    renderMatrix();
    renderScenarioPreview();
    typeset($("#stage-1"));
  }
  if (currentStage === 2) renderTeachingExamples();
  const target = $("#stage-" + currentStage);
  const navigationHeight = $("#stepNavigation").offsetHeight;
  const top = window.scrollY + target.getBoundingClientRect().top - navigationHeight - 14;
  window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
}

function resetDerivedState(showNotice) {
  exactResult = null;
  heuristicResult = null;
  matrices = [];
  unlockedStage = 0;
  currentStage = 0;
  searchRunning = false;
  updateStageNavigation();
  $$(".stage").forEach(function (view, index) { view.classList.toggle("active", index === 0); });
  $("#toResultButton").disabled = true;
  $("#startExactButton").disabled = false;
  $("#startExactButton").textContent = "Запустить динамическое программирование →";
  $("#dpRunTitle").textContent = "Готовы заполнить таблицы динамического программирования?";
  $("#dpRunStatus").textContent = "Ожидание";
  $("#dpRunStatus").className = "run-status";
  $("#routeDpProgress").style.width = "0%";
  $("#assignDpProgress").style.width = "0%";
  $("#routeDpCount").textContent = "0";
  $("#assignDpCount").textContent = "0";
  $("#dpLiveState").textContent = "Здесь будет показано, какое подмножество и для какой машины сейчас рассчитывается.";
  $("#savingsPreview").innerHTML = "<p>Таблица экономии и шаги объединения появятся после запуска точного алгоритма.</p>";
  $("#resultTotal").textContent = "—";
  $("#routeDetails").innerHTML = "";
  $("#resultConclusion").textContent = "";
  if (showNotice) notify("Исходные данные изменены. Пересчитайте модель.");
}

function toModel() {
  try {
    buildScenario();
    renderMatrixTabs();
    renderMatrix();
    renderScenarioPreview();
    unlockedStage = Math.max(unlockedStage, 1);
    goToStage(1);
  } catch (error) {
    notify(error.message);
  }
}

function toAlgorithm() {
  if (!matrices.length) {
    try { buildScenario(); } catch (error) { notify(error.message); return; }
  }
  renderTeachingExamples();
  unlockedStage = Math.max(unlockedStage, 2);
  goToStage(2);
}

function renderTeachingExamples() {
  if (!exactResult) {
    $("#heldKarpExample").innerHTML =
      '<strong>Мини-пример: набор из двух первых заказов для автомобиля 1.</strong>' +
      '<p>После запуска алгоритма здесь появятся реальные значения из матрицы времени: сначала \\(D_1(\{1\},1)\\), затем \\(D_1(\{1,2\},2)\\), и наконец время замкнутого маршрута \\(T_1(\{1,2\})\\).</p>';
    $("#assignmentExample").innerHTML =
      '<strong>Следующий этап.</strong><p>Здесь сравним, какой набор заказов оставить первой машине, а какой передать второй, и покажем численные значения \\(F_2(\{1,2\})\\).</p>';
    typeset($("#stage-2"));
    return;
  }
  const example = teachingExample(exactResult);
  $("#heldKarpExample").innerHTML =
    '<strong>Подстановка чисел из матрицы — ' + example.vehicleName + '.</strong>' +
    '<span class="calc-line">Матрица даёт: t₀₁ = ' + fmt(example.t01, 2) + '; t₀₂ = ' + fmt(example.t02, 2) +
    '; t₁₂ = t₂₁ = ' + fmt(example.t12, 2) + '; t₁₀ = ' + fmt(example.t10, 2) +
    '; t₂₀ = ' + fmt(example.t20, 2) + ' мин.</span>' +
    '<span class="calc-line">Для одного заказа: D₁({1},1) = t₀₁ = <strong>' + fmt(example.t01, 2) + '</strong>.</span>' +
    '<span class="calc-line">Для двух заказов и последней точки 2: D₁({1,2},2) = D₁({1},1) + t₁₂ = ' +
    fmt(example.t01, 2) + ' + ' + fmt(example.t12, 2) + ' = <strong>' + fmt(example.d12To2, 2) + '</strong>.</span>' +
    '<span class="calc-line">В обратном порядке: D₁({1,2},1) = D₁({2},2) + t₂₁ = ' +
    fmt(example.t02, 2) + ' + ' + fmt(example.t12, 2) + ' = <strong>' + fmt(example.d12To1, 2) + '</strong>.</span>' +
    '<span class="calc-line">Возвращаемся на склад: min(' + fmt(example.d12To2, 2) + ' + ' + fmt(example.t20, 2) +
    '; ' + fmt(example.d12To1, 2) + ' + ' + fmt(example.t10, 2) + ') = ' +
    '<strong>' + fmt(example.bestPairTour, 2) + ' мин.</strong></span>' +
    '<span class="calc-line">Значит, \\(T_1(\{1,2\})\\) — ' + fmt(example.bestPairTour, 2) +
    ' мин. Это значение сохраняется в таблице подмножеств и будет использовано при распределении заказов между машинами.</span>';

  if (example.assignmentCandidates.length) {
    const best = example.assignmentExampleBest;
    const rows = example.assignmentCandidates.map(function (candidate, index) {
      return '<tr' + (index === 0 ? ' class="best-row"' : "") + '><td>' + candidate.vehicle1Set +
        '</td><td>' + candidate.vehicle2Set + '</td><td>' + fmt(candidate.time1, 2) +
        '</td><td>' + fmt(candidate.time2, 2) + '</td><td><strong>' + fmt(candidate.completion, 2) + '</strong></td></tr>';
    }).join("");
    $("#assignmentExample").innerHTML =
      '<strong>Пример работы второго DP — распределяем первые два заказа между двумя машинами.</strong>' +
      '<p>Для каждого разбиения берём готовые значения \\(T_1(S)\\) и \\(T_2(S)\\) из первого этапа. Затем считаем максимум двух времён: машины едут одновременно.</p>' +
      '<div class="table-scroll"><table class="data-table"><thead><tr><th>Набор машине 1</th><th>Набор машине 2</th><th>Время 1, мин.</th><th>Время 2, мин.</th><th>Максимум, мин.</th></tr></thead><tbody>' +
      rows + '</tbody></table></div>' +
      '<p class="calc-line">Для этого маленького набора лучший вариант: машина 1 получает ' + best.vehicle1Set +
      ', машина 2 получает ' + best.vehicle2Set + '. Значение \\(F_2(\{1,2\})\\) = <strong>' +
      fmt(best.completion, 2) + ' мин.</strong></p>' +
      '<p class="calc-line">В полном расчёте тот же принцип применяется к каждому подмножеству из всех заказов и ко всем доступным машинам. В конце получаем \\(F_K(N)\\).</p>';
  } else {
    $("#assignmentExample").innerHTML =
      '<strong>Доступен один автомобиль.</strong><p>Распределять заказы между машинами не требуется: \\(F_1(S)=T_1(S)\\). Для всех заказов ответ равен \\(F_1(N)=T_1(N)=<strong>' +
      fmt(exactResult.completionTime, 2) + ' мин.</strong></p>';
  }
  typeset($("#stage-2"));
}

async function startExact() {
  if (searchRunning) return;
  try {
    buildScenario();
  } catch (error) {
    notify(error.message);
    goToStage(0);
    return;
  }
  searchRunning = true;
  $("#startExactButton").disabled = true;
  $("#dpRunStatus").textContent = "Вычисление";
  $("#dpRunStatus").className = "run-status running";
  $("#dpRunTitle").textContent = "Заполняем таблицы динамического программирования";
  $("#dpLiveState").textContent = "Этап A: рассчитываем кратчайшие маршруты для всех подмножеств заказов отдельно для каждого автомобиля.";
  const routeTotal = vehicles.length * points.slice(1).length * (1 << (points.length - 2));
  const assignmentTotal = vehicles.length * (1 << (points.length - 1));
  try {
    exactResult = await solveExact(points, vehicles, function (progress) {
      if (progress.phase === "routes") {
        $("#routeDpCount").textContent = fmt(progress.done, 0) + " / " + fmt(progress.total, 0);
        $("#routeDpProgress").style.width = (progress.done / progress.total * 100) + "%";
        $("#dpLiveState").textContent = "Этап A · " + progress.vehicleIndex + " из " + progress.vehicleCount +
          " машин. Рассчитываем D для набора " + progress.subset +
          " с последней точкой " + progress.lastCustomer + ". Значения для меньших наборов уже рассчитаны и используются здесь.";
      } else {
        $("#assignDpCount").textContent = fmt(progress.done, 0) + " / " + fmt(progress.total, 0);
        $("#assignDpProgress").style.width = (progress.done / progress.total * 100) + "%";
        $("#dpLiveState").textContent = "Этап B · распределение. Рассматриваем набор " + progress.subset +
          " при использовании первых " + progress.vehicleIndex + " машин. Проверено разбиений: " +
          fmt(progress.transitionCount, 0) + ".";
      }
    });
    heuristicResult = solveClarkeWright(points, vehicles, exactResult.matrices);
    $("#routeDpCount").textContent = fmt(exactResult.stats.routeStates, 0) + " / " + fmt(exactResult.stats.routeStates, 0);
    $("#assignDpCount").textContent = fmt(exactResult.stats.assignmentStates, 0) + " / " + fmt(exactResult.stats.assignmentStates, 0);
    $("#routeDpProgress").style.width = "100%";
    $("#assignDpProgress").style.width = "100%";
    $("#dpRunStatus").textContent = "Готово";
    $("#dpRunStatus").className = "run-status complete";
    $("#dpRunTitle").textContent = "Оптимальное решение найдено";
    $("#dpLiveState").textContent =
      "Этап A готов: рассчитано " + fmt(exactResult.stats.routeStates, 0) +
      " состояний маршрутов. Этап B готов: рассмотрено " +
      fmt(exactResult.stats.partitionTransitions, 0) +
      " разбиений. Получено минимальное время завершения " + fmt(exactResult.completionTime, 2) + " мин.";
    $("#startExactButton").textContent = "Расчёт завершён ✓";
    $("#toResultButton").disabled = false;
    unlockedStage = 3;
    renderTeachingExamples();
    renderSavingsPreview();
    renderResults();
    notify("Динамическое программирование завершено.");
  } catch (error) {
    $("#dpRunStatus").textContent = "Ошибка";
    $("#dpRunStatus").className = "run-status";
    $("#dpLiveState").textContent = error.message;
    $("#startExactButton").disabled = false;
    $("#startExactButton").textContent = "Повторить расчёт →";
    notify(error.message);
  } finally {
    searchRunning = false;
  }
}

function renderSavingsPreview() {
  if (!heuristicResult) return;
  const merges = heuristicResult.merges;
  if (!merges.length) {
    $("#savingsPreview").innerHTML = "<p>При выбранных параметрах не потребовалось объединять отдельные маршруты.</p>";
    return;
  }
  $("#savingsPreview").innerHTML =
    "<strong>Эвристика построила " + merges.length + " объединений.</strong> " +
    "Первым выбрано соединение заказов " + merges[0].i + " и " + merges[0].j +
    " с экономией " + fmt(merges[0].saving, 2) + " мин. Ниже показана вся последовательность.";
}

function renderRouteMap(routes, elementId) {
  const svg = $("#" + elementId);
  const markup = [];
  for (let x = 70; x <= 750; x += 68) {
    markup.push('<line x1="' + x + '" y1="18" x2="' + x + '" y2="455" stroke="#e1e4dc" stroke-width="1"/>');
  }
  for (let y = 44; y <= 440; y += 55) {
    markup.push('<line x1="25" y1="' + y + '" x2="775" y2="' + y + '" stroke="#e1e4dc" stroke-width="1"/>');
  }
  routes.forEach(function (route, index) {
    if (!route || !route.length) return;
    const sequence = [0].concat(route).concat([0]);
    const path = sequence.map(function (id, pointIndex) {
      return (pointIndex === 0 ? "M" : "L") + xPixel(points[id]) + "," + yPixel(points[id]);
    }).join(" ");
    markup.push('<path d="' + path + '" fill="none" stroke="' + ROUTE_COLORS[index % ROUTE_COLORS.length] +
      '" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>');
  });
  points.forEach(function (point) {
    const depot = point.kind === "depot";
    const x = xPixel(point);
    const y = yPixel(point);
    const color = depot ? "#273e47" : "#587f91";
    markup.push('<g transform="translate(' + x + " " + y + ')">');
    markup.push('<circle r="' + (depot ? 18 : 15) + '" fill="' + color + '" stroke="#fffefa" stroke-width="3"/>');
    markup.push('<text x="0" y="5" text-anchor="middle" fill="#fff" font-size="13" font-weight="800">' +
      (depot ? "С" : point.id) + "</text>");
    markup.push('<text x="0" y="32" text-anchor="middle" fill="#34454c" font-size="12" font-weight="700">' +
      (depot ? "СКЛАД" : "Заказ " + point.id) + "</text></g>");
  });
  svg.innerHTML = markup.join("");
}

function routeNames(route) {
  return ["Склад"].concat(route.map(function (pointId) { return "Заказ " + pointId; })).concat(["Склад"]);
}

function renderResults() {
  if (!exactResult || !heuristicResult) return;
  renderRouteMap(exactResult.routes, "resultMap");
  $("#resultTotal").textContent = fmt(exactResult.completionTime, 1);
  $("#resultStates").textContent = fmt(exactResult.stats.routeStates + exactResult.stats.assignmentStates, 0);
  $("#resultLegend").innerHTML = vehicles.map(function (vehicle, index) {
    if (!exactResult.routes[index] || !exactResult.routes[index].length) return "";
    return '<span><i class="legend-swatch" style="background:' + ROUTE_COLORS[index] + '"></i>' + vehicle.name + "</span>";
  }).join("");

  $("#routeDetails").innerHTML = exactResult.routes.map(function (route, index) {
    const vehicle = vehicles[index];
    if (!route.length) {
      return '<article class="route-card"><div class="route-card-heading"><h3><i class="route-color" style="background:' +
        ROUTE_COLORS[index] + '"></i>' + vehicle.name + '</h3><strong class="route-card-time">Не используется</strong></div>' +
        '<div class="route-order">Все заказы распределены между другими машинами.</div></article>';
    }
    const mask = route.reduce(function (current, id) { return current | (1 << (id - 1)); }, 0);
    return '<article class="route-card"><div class="route-card-heading"><h3><i class="route-color" style="background:' +
      ROUTE_COLORS[index] + '"></i>' + vehicle.name + '</h3><strong class="route-card-time">' +
      fmt(exactResult.routeTimes[index], 1) + ' мин.</strong></div><div class="route-order">' +
      routeNames(route).join(" → ") + '</div><div class="route-subset">Набор заказов: ' +
      subsetLabel(mask, points.length - 1) + " · скорость " + fmt(vehicle.speed, 0) +
      " км/ч · α = " + fmt(vehicle.detour, 2) + "</div></article>";
  }).join("");

  const activeTimes = exactResult.routeTimes.filter(function (time, index) { return exactResult.routes[index].length > 0; });
  const maxTime = Math.max.apply(null, activeTimes);
  const activeVehicles = exactResult.routes.map(function (route, index) {
    if (!route.length) return null;
    const mask = exactResult.selectedMasks[index];
    return {
      vehicle: vehicles[index].name,
      subset: subsetLabel(mask, points.length - 1),
      route: route,
      time: exactResult.routeTimes[index]
    };
  }).filter(Boolean);
  $("#finalDpExplanation").innerHTML =
    activeVehicles.map(function (item, index) {
      return '<span class="calc-line">' + (index + 1) + ". " + item.vehicle + " получил набор " + item.subset +
        " и лучший порядок " + routeNames(item.route).join(" → ") + ". DP нашёл T = " +
        fmt(item.time, 2) + " мин.</span>";
    }).join("") +
    '<span class="calc-line"><strong>Последняя машина возвращается через max(' +
    activeTimes.map(function (time) { return fmt(time, 2); }).join("; ") +
    ') = ' + fmt(maxTime, 2) + ' мин.</strong></span>' +
    '<span class="calc-line">Именно это значение равно \\(F_K(N)\\) — итоговому состоянию таблицы распределения.</span>';

  renderSavingsTable();
  const heuristicCompletion = heuristicResult.completionTime;
  const difference = Math.max(0, heuristicCompletion - exactResult.completionTime);
  const percent = difference / Math.max(exactResult.completionTime, 1e-9) * 100;
  $("#exactComparison").textContent = fmt(exactResult.completionTime, 2) + " мин.";
  $("#heuristicComparison").textContent = fmt(heuristicCompletion, 2) + " мин.";
  $("#differenceComparison").textContent = fmt(difference, 2) + " мин. (" + fmt(percent, 1) + "%)";
  const valid = validatePlan(exactResult.routes.filter(function (route) { return route.length > 0; }), points.length - 1, vehicles.length);
  $("#resultConclusion").textContent = valid
    ? "Проверка пройдена: каждый из " + (points.length - 1) +
      " заказов назначен ровно одной машине, число маршрутов не превышает " + vehicles.length +
      ". Динамическое программирование проверило все состояния задачи и нашло глобальный минимум для выбранной математической модели. Эвристика дала " +
      (difference < 1e-8 ? "такой же" : "приближённый") + " результат."
    : "Проверка распределения не пройдена. Измените условия и запустите расчёт повторно.";
}

function renderSavingsTable() {
  const merges = heuristicResult.merges;
  $("#savingsTable").innerHTML = merges.map(function (merge) {
    return "<tr><td>" + merge.step + "</td><td>" + merge.i + " и " + merge.j +
      "</td><td>" + fmt(merge.saving, 2) + "</td><td>" +
      merge.mergedRoute.map(function (id) { return id; }).join(" → ") + "</td></tr>";
  }).join("");
  $("#heuristicRoutes").innerHTML = heuristicResult.routes.map(function (route, index) {
    if (!route.length) return "";
    return '<div class="heuristic-route-item"><strong>' + vehicles[index].name + ":</strong> " +
      routeNames(route).join(" → ") + " · " + fmt(heuristicResult.routeTimes[index], 2) + " мин.</div>";
  }).join("");
}

function resetPointsOnly() {
  points = [DEFAULT_POINTS[0]].concat(clonePoints(DEFAULT_POINTS.slice(1, settings.ordersCount + 1)));
  renderMap("editableMap", [], true);
  resetDerivedState(true);
}

function bindMapDragging() {
  const svg = $("#editableMap");
  svg.addEventListener("pointerdown", function (event) {
    const group = event.target.closest("[data-point-index]");
    if (!group) return;
    const index = Number(group.dataset.pointIndex);
    if (index === 0) return;
    dragIndex = index;
    svg.setPointerCapture(event.pointerId);
  });
  svg.addEventListener("pointermove", function (event) {
    if (dragIndex === null) return;
    const rect = svg.getBoundingClientRect();
    const px = (event.clientX - rect.left) / rect.width * 800;
    const py = (event.clientY - rect.top) / rect.height * 480;
    const point = points[dragIndex];
    point.x = Math.round(Math.max(1, Math.min(18.5, (px - 60) / 38)) * 10) / 10;
    point.y = Math.round(Math.max(1, Math.min(16.5, (430 - py) / 24)) * 10) / 10;
    const group = svg.querySelector('[data-point-index="' + dragIndex + '"]');
    if (group) group.setAttribute("transform", "translate(" + xPixel(point) + " " + yPixel(point) + ")");
  });
  function release() {
    if (dragIndex === null) return;
    dragIndex = null;
    renderMap("editableMap", [], true);
    resetDerivedState(true);
  }
  svg.addEventListener("pointerup", release);
  svg.addEventListener("pointercancel", release);
}

function bindEvents() {
  $$(".stage-link").forEach(function (button) {
    button.addEventListener("click", function () { goToStage(Number(button.dataset.stage)); });
  });
  $$("[data-back]").forEach(function (button) {
    button.addEventListener("click", function () { goToStage(Number(button.dataset.back)); });
  });
  $$(".choice-button").forEach(function (button) {
    button.addEventListener("click", function () {
      const count = Number(button.dataset.vehicles);
      vehicles = Array.from({ length: count }, function (_, index) {
        return { ...(vehicles[index] || DEFAULT_VEHICLES[index]) };
      });
      settings.vehiclesCount = count;
      renderVehicleEditor();
      resetDerivedState(true);
    });
  });
  $("#ordersInput").addEventListener("change", function () {
    resizeOrders(Number($("#ordersInput").value));
    renderMap("editableMap", [], true);
    resetDerivedState(true);
  });
  $("#vehiclesEditor").addEventListener("change", function (event) {
    const input = event.target.closest("input[data-vehicle]");
    if (!input) return;
    const index = Number(input.dataset.vehicle);
    const field = input.dataset.field;
    vehicles[index][field] = Number(input.value);
    resetDerivedState(true);
  });
  $("#resetPointsButton").addEventListener("click", resetPointsOnly);
  $("#toModelButton").addEventListener("click", toModel);
  $("#toAlgorithmButton").addEventListener("click", toAlgorithm);
  $("#startExactButton").addEventListener("click", startExact);
  $("#toResultButton").addEventListener("click", function () {
    if (exactResult && heuristicResult && !searchRunning) goToStage(3);
  });
  $("#newExperimentButton").addEventListener("click", function () {
    resetDerivedState(false);
    goToStage(0);
  });
}

function initialize() {
  bindEvents();
  bindMapDragging();
  renderVehicleEditor();
  renderMap("editableMap", [], true);
  updateStageNavigation();
  typeset();
}
initialize();