import {
  DEFAULT_POINTS,
  DEFAULT_SETTINGS,
  clonePoints,
  travelTimeMatrix,
  evaluatePlan,
  enumeratePlans,
  heuristicPlan,
  validatePlan,
  formatNumber
} from "./model.js";

const ROUTE_COLORS = ["#2566a8", "#be713d"];
const $ = function (selector) { return document.querySelector(selector); };
const $$ = function (selector) { return Array.from(document.querySelectorAll(selector)); };

let points = clonePoints(DEFAULT_POINTS);
let settings = { ...DEFAULT_SETTINGS };
let matrix = null;
let candidates = [];
let checked = 0;
let bestPlan = null;
let comparisonPlan = null;
let stage = 0;
let unlockedStage = 0;
let batchTimer = null;
let searchRunning = false;
let dragIndex = null;

function fmt(value, digits) {
  return formatNumber(value, digits === undefined ? 1 : digits);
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
  notify.timer = window.setTimeout(function () { toast.classList.remove("show"); }, 2400);
}
function xPixel(point) { return 60 + point.x * 38; }
function yPixel(point) { return 430 - point.y * 24; }
function pointLabel(point) { return point.kind === "depot" ? "Склад" : String(point.id); }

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
    const sequence = [0].concat(route).concat([0]);
    const path = sequence.map(function (pointId, position) {
      const point = points[pointId];
      return (position === 0 ? "M" : "L") + xPixel(point) + "," + yPixel(point);
    }).join(" ");
    items.push('<path d="' + path + '" fill="none" stroke="' + ROUTE_COLORS[index] +
      '" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" opacity=".92"/>');
  });

  points.forEach(function (point) {
    const x = xPixel(point);
    const y = yPixel(point);
    const isDepot = point.kind === "depot";
    const fill = isDepot ? "#273e47" : "#587f91";
    const radius = isDepot ? 18 : 15;
    const label = isDepot ? "С" : String(point.id);
    const cursor = editable && !isDepot ? 'class="drag-point"' : "";
    items.push('<g data-point-index="' + point.id + '" transform="translate(' + x + " " + y + ')" ' + cursor + '>');
    if (editable && !isDepot) items.push('<circle r="23" fill="transparent"/>');
    items.push('<circle r="' + radius + '" fill="' + fill + '" stroke="#fffefa" stroke-width="3"/>');
    items.push('<text x="0" y="5" text-anchor="middle" fill="#ffffff" font-size="' + (isDepot ? 13 : 14) +
      '" font-weight="800">' + label + "</text>");
    items.push('<text x="0" y="' + (radius + 18) + '" text-anchor="middle" fill="#34454c" font-size="13" font-weight="700">' +
      (isDepot ? "СКЛАД" : "Заказ " + point.id) + "</text>");
    items.push("</g>");
  });
  svg.innerHTML = items.join("");
  svg.setAttribute("aria-label", routes && routes.length
    ? "Схема найденных маршрутов: " + routes.length + " автомобиля."
    : "Схема склада и шести адресов доставки.");
}

function renderMatrix() {
  if (!matrix) return;
  const headers = points.map(function (point) {
    return point.kind === "depot" ? "Склад" : point.id;
  });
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
  html += "</tbody>";
  $("#timeMatrix").innerHTML = html;
  const from = points[0];
  const to = points[1];
  const distance = Math.hypot(from.x - to.x, from.y - to.y);
  const time = matrix[0][1];
  $("#timeExample").innerHTML =
    "<strong>Пример расчёта: склад → заказ 1.</strong><br>" +
    "Расстояние по схеме: d = " + fmt(distance, 2) + " км.<br>" +
    "Подставляем: t = 60 × " + fmt(settings.detour, 2) + " × " + fmt(distance, 2) +
    " / " + fmt(settings.speed, 1) + " = <strong>" + fmt(time, 2) + " мин.</strong>";
}

function buildScenario() {
  const speed = Number($("#speedInput").value);
  const detour = Number($("#detourInput").value);
  if (!Number.isFinite(speed) || speed < 5 || speed > 90) {
    throw new Error("Скорость должна быть от 5 до 90 км/ч.");
  }
  if (!Number.isFinite(detour) || detour < 1 || detour > 2.5) {
    throw new Error("Коэффициент объезда должен быть от 1 до 2,5.");
  }
  settings.speed = speed;
  settings.detour = detour;
  matrix = travelTimeMatrix(points, speed, detour);
  return matrix;
}

function invalidateSearch() {
  stopSearch();
  matrix = null;
  candidates = [];
  checked = 0;
  bestPlan = null;
  comparisonPlan = null;
  unlockedStage = 0;
  stage = 0;
  updateStageNavigation();
  $$(".stage").forEach(function (view, index) { view.classList.toggle("active", index === 0); });
  $("#searchProgress").style.width = "0%";
  $("#searchCount").textContent = "0";
  $("#checkedCount").textContent = "0";
  $("#bestSoFar").textContent = "—";
  $("#currentCandidate").textContent = "—";
  $("#currentCandidateTime").textContent = "—";
  $("#searchTitle").textContent = "Готовы проверить варианты?";
  $("#searchExplanation").textContent = "После изменения условий прежний расчёт сброшен. Сначала постройте математическую модель заново.";
  $("#startSearchButton").disabled = false;
  $("#startSearchButton").textContent = "Запустить полный перебор →";
  $("#toResultButton").disabled = true;
  renderMap("searchMap", [], false);
  $("#resultTotal").textContent = "—";
  $("#routeDetails").innerHTML = "";
  $("#resultConclusion").textContent = "";
  notify("Условия изменены. Предыдущий расчёт сброшен.");
}

function updateStageNavigation() {
  $$(".stage-link").forEach(function (button) {
    const index = Number(button.dataset.stage);
    button.classList.toggle("active", index === stage);
    button.classList.toggle("done", index < stage);
    button.disabled = index > unlockedStage;
  });
}
function goToStage(nextStage) {
  if (nextStage > unlockedStage || nextStage < 0 || nextStage > 3) return;
  stage = nextStage;
  $$(".stage").forEach(function (view, index) { view.classList.toggle("active", index === stage); });
  updateStageNavigation();
  window.scrollTo({ top: 0, behavior: "smooth" });
  if (stage === 1) typeset($("#stage-1"));
}
function updateMapCoordinates() {
  renderMap("editableMap", [], true);
}

function setupMapDragging() {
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
    updateMapCoordinates();
    invalidateSearch();
  }
  svg.addEventListener("pointerup", release);
  svg.addEventListener("pointercancel", release);
}

function renderPlanSummary(plan, elementId) {
  const node = $("#" + elementId);
  if (!plan) {
    node.textContent = "—";
    return;
  }
  node.textContent = fmt(plan.totalTime, 2) + " мин.";
}

function toModel() {
  try {
    buildScenario();
    renderMatrix();
    renderMap("editableMap", [], true);
    unlockedStage = Math.max(unlockedStage, 1);
    updateStageNavigation();
    goToStage(1);
  } catch (error) {
    notify(error.message);
  }
}

function toSearch() {
  try {
    buildScenario();
    candidates = enumeratePlans(points.length - 1, settings.vehicles);
    $("#candidateTotal").textContent = fmt(candidates.length, 0);
    $("#searchCount").textContent = "0 / " + fmt(candidates.length, 0);
    $("#searchTitle").textContent = "Готовы проверить варианты?";
    $("#searchExplanation").textContent =
      "Алгоритм составит все допустимые планы. Затем он будет по очереди рассчитывать суммарное время и сохранять наилучший результат.";
    $("#toResultButton").disabled = true;
    unlockedStage = 2;
    goToStage(2);
  } catch (error) {
    notify(error.message);
  }
}

function startSearch() {
  if (searchRunning || !candidates.length) return;
  searchRunning = true;
  checked = 0;
  bestPlan = null;
  $("#startSearchButton").disabled = true;
  $("#startSearchButton").textContent = "Выполняется поиск…";
  $("#searchTitle").textContent = "Проверяем допустимые маршруты";
  $("#searchExplanation").textContent =
    "Для каждого варианта вычисляется длительность каждого маршрута. Время завершения — самый долгий маршрут, так как автомобили движутся параллельно. Если оно меньше предыдущего минимума, вариант становится лучшим.";
  const batchSize = 60;

  function runBatch() {
    const end = Math.min(checked + batchSize, candidates.length);
    let improved = false;
    let lastEvaluated = null;
    while (checked < end) {
      const evaluated = evaluatePlan(candidates[checked].routes, matrix);
      lastEvaluated = evaluated;
      if (!bestPlan || evaluated.totalTime < bestPlan.totalTime) {
        bestPlan = evaluated;
        improved = true;
      }
      checked += 1;
    }
    const progress = checked / candidates.length * 100;
    $("#searchProgress").style.width = progress + "%";
    $("#searchCount").textContent = fmt(checked, 0) + " / " + fmt(candidates.length, 0);
    $("#checkedCount").textContent = fmt(checked, 0);
    $("#currentCandidate").textContent = fmt(checked, 0);
    $("#currentCandidateTime").textContent = lastEvaluated ? fmt(lastEvaluated.totalTime, 1) + " мин." : "—";
    renderPlanSummary(bestPlan, "bestSoFar");
    if (improved && bestPlan) renderMap("searchMap", bestPlan.routes, false);

    if (checked < candidates.length) {
      batchTimer = window.setTimeout(runBatch, 24);
      return;
    }

    searchRunning = false;
    batchTimer = null;
    comparisonPlan = heuristicPlan(points.length - 1, settings.vehicles, matrix);
    $("#searchTitle").textContent = "Все варианты проверены";
    $("#searchExplanation").textContent =
      "Поиск завершён: проверено " + fmt(candidates.length, 0) +
      " вариантов. Наилучший найденный план сохранён. Можно перейти к маршрутам и сравнению методов.";
    $("#startSearchButton").textContent = "Перебор завершён ✓";
    $("#toResultButton").disabled = false;
    unlockedStage = 3;
    renderResults();
    goToStage(3);
  }

  runBatch();
}
function stopSearch() {
  if (batchTimer !== null) window.clearTimeout(batchTimer);
  batchTimer = null;
  searchRunning = false;
}

function renderResults() {
  if (!bestPlan) return;
  renderMap("resultMap", bestPlan.routes, false);
  $("#resultTotal").textContent = fmt(bestPlan.totalTime, 1);
  $("#resultChecked").textContent = fmt(checked, 0);
  $("#resultLegend").innerHTML = bestPlan.routes.map(function (_route, index) {
    return '<span><i class="legend-swatch" style="background:' + ROUTE_COLORS[index] + '"></i>Автомобиль ' + (index + 1) + "</span>";
  }).join("");

  $("#routeDetails").innerHTML = bestPlan.routes.map(function (route, index) {
    const names = route.map(function (pointId) { return points[pointId].name; });
    const sequence = ["Склад"].concat(names).concat(["Склад"]);
    return '<article class="route-card"><div class="route-card-heading"><h3><i class="route-color" style="background:' +
      ROUTE_COLORS[index] + '"></i>Автомобиль ' + (index + 1) + '</h3><strong class="route-card-time">' +
      fmt(bestPlan.routeTimes[index], 1) + ' мин.</strong></div><div class="route-order">' +
      sequence.map(function (name, position) {
        return (position ? " → " : "") + (position === 0 || position === sequence.length - 1 ? "<strong>" + name + "</strong>" : name);
      }).join("") + "</div></article>";
  }).join("");

  const heuristic = comparisonPlan;
  const gap = Math.max(0, heuristic.totalTime - bestPlan.totalTime);
  const gapPercent = gap / Math.max(bestPlan.totalTime, 1e-9) * 100;
  $("#exactComparison").textContent = fmt(bestPlan.totalTime, 2) + " мин.";
  $("#heuristicComparison").textContent = fmt(heuristic.totalTime, 2) + " мин.";
  $("#heuristicMethod").textContent = heuristic.method + ". Строит допустимый вариант, но не гарантирует минимум.";
  $("#differenceComparison").textContent = fmt(gap, 2) + " мин. (" + fmt(gapPercent, 1) + "%)";
  const valid = validatePlan(bestPlan, points.length - 1, settings.vehicles);
  $("#resultConclusion").textContent = valid
    ? "Проверка выполнена: все шесть заказов встречаются ровно один раз, использовано " +
      bestPlan.routes.length + " из " + settings.vehicles + " доступных автомобилей. Каждый маршрут начинается и заканчивается на складе. Среди всех проверенных вариантов найден план с минимальным временем до возвращения последней машины."
    : "Внимание: итоговый план не прошёл проверку ограничений. Перезапустите расчёт.";
}

function resetScenario() {
  stopSearch();
  points = clonePoints(DEFAULT_POINTS);
  settings = { ...DEFAULT_SETTINGS };
  $("#speedInput").value = settings.speed;
  $("#detourInput").value = settings.detour;
  $$(".choice-button").forEach(function (button) {
    button.classList.toggle("selected", Number(button.dataset.vehicles) === settings.vehicles);
  });
  renderMap("editableMap", [], true);
  invalidateSearch();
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
      settings.vehicles = Number(button.dataset.vehicles);
      $$(".choice-button").forEach(function (item) {
        item.classList.toggle("selected", item === button);
      });
      invalidateSearch();
    });
  });
  $("#speedInput").addEventListener("change", invalidateSearch);
  $("#detourInput").addEventListener("change", invalidateSearch);
  $("#toModelButton").addEventListener("click", toModel);
  $("#toSearchButton").addEventListener("click", toSearch);
  $("#startSearchButton").addEventListener("click", startSearch);
  $("#toResultButton").addEventListener("click", function () {
    if (bestPlan && !searchRunning) goToStage(3);
  });
  $("#resetPointsButton").addEventListener("click", function () {
    points = clonePoints(DEFAULT_POINTS);
    updateMapCoordinates();
    invalidateSearch();
  });
  $("#newExperimentButton").addEventListener("click", function () {
    invalidateSearch();
    goToStage(0);
  });
}

function initialize() {
  bindEvents();
  setupMapDragging();
  renderMap("editableMap", [], true);
  renderMap("searchMap", [], false);
  $("#candidateTotal").textContent = fmt(enumeratePlans(points.length - 1, settings.vehicles).length, 0);
  typeset();
}
initialize();