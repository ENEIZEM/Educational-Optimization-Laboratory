import {
  cloneScenario,
  validateScenario,
  responseReach,
  responseConversions,
  marginalReach,
  objectiveCoefficients,
  solveOptimization,
  gridSearch,
  budgetSweep,
  formatNumber,
  objectiveLabel
} from "./model.js";

const COLORS = ["#4c7de0", "#8a70d6", "#25a382"];
const DEFAULT_SCENARIO = {
  budget: 300,
  mode: "conversions",
  balanceWeight: 0.5,
  channels: [
    { name: "Социальная сеть A", scale: 30, sensitivity: 0.035, rate: 0.025, min: 10, max: 160 },
    { name: "Социальная сеть B", scale: 25, sensitivity: 0.05, rate: 0.032, min: 10, max: 150 },
    { name: "Социальная сеть C", scale: 22, sensitivity: 0.065, rate: 0.04, min: 10, max: 130 }
  ]
};

let scenario = cloneScenario(DEFAULT_SCENARIO);
let currentResult = null;
let comparisonResult = null;
let currentStep = 0;
let autoTimer = null;
let lastSweep = null;

const $ = function (selector) { return document.querySelector(selector); };
const $$ = function (selector) { return Array.from(document.querySelectorAll(selector)); };

function money(value, digits) {
  return formatNumber(value, digits === undefined ? 1 : digits);
}
function number(value, digits) {
  return formatNumber(value, digits === undefined ? 2 : digits);
}
function typeset(element) {
  if (window.MathJax && typeof window.MathJax.typesetPromise === "function") {
    window.MathJax.typesetPromise(element ? [element] : undefined).catch(function () {});
  }
}
function setStatus(text, ready) {
  const node = $("#runStatus");
  node.innerHTML = "<span></span> " + text;
  node.classList.toggle("is-ready", Boolean(ready));
}
function toast(message) {
  const node = $("#toast");
  node.textContent = message;
  node.classList.add("show");
  window.clearTimeout(toast.timer);
  toast.timer = window.setTimeout(function () { node.classList.remove("show"); }, 2600);
}
function sumLimits(field) {
  return scenario.channels.reduce(function (sum, channel) { return sum + channel[field]; }, 0);
}
function renderChannelEditor() {
  const editor = $("#channelEditor");
  editor.innerHTML = scenario.channels.map(function (channel, index) {
    return '<article class="channel-card">' +
      '<div class="channel-card-head"><span class="channel-dot" style="background:' + COLORS[index] + '"></span>' +
      '<span class="channel-name">' + channel.name + '</span><span class="channel-caption">Канал ' + (index + 1) + '</span></div>' +
      '<div class="channel-fields">' +
      miniField(index, "scale", "A · масштаб", channel.scale, "0.1") +
      miniField(index, "sensitivity", "b · отклик", channel.sensitivity, "0.001") +
      miniField(index, "rate", "p · конверсия, %", channel.rate * 100, "0.1") +
      miniField(index, "min", "Мин., тыс. ₽", channel.min, "1") +
      miniField(index, "max", "Макс., тыс. ₽", channel.max, "1") +
      "</div></article>";
  }).join("");
}
function miniField(index, field, label, value, step) {
  return '<div class="mini-field"><label for="channel-' + index + '-' + field + '">' + label + '</label>' +
    '<input id="channel-' + index + '-' + field + '" type="number" step="' + step + '" data-index="' + index +
    '" data-field="' + field + '" value="' + value + '" inputmode="decimal"></div>';
}
function readScenarioFromInputs() {
  scenario.budget = Number($("#budgetInput").value);
  scenario.mode = $("#objectiveInput").value;
  scenario.balanceWeight = Number($("#balanceInput").value) / 100;
  $$("#channelEditor input[data-field]").forEach(function (input) {
    const index = Number(input.dataset.index);
    const field = input.dataset.field;
    let value = Number(input.value);
    if (field === "rate") value /= 100;
    scenario.channels[index][field] = value;
  });
  return cloneScenario(scenario);
}
function updateFormSummary() {
  const budget = Number($("#budgetInput").value);
  $("#summaryBudget").textContent = money(budget, 1) + " тыс. ₽";
  $("#summaryObjective").textContent = objectiveLabel($("#objectiveInput").value);
  $("#inputBudgetLabel").textContent = money(budget, 1) + " тыс. ₽";
  $("#minBudgetLabel").textContent = money(sumLimits("min"), 1) + " тыс. ₽";
  $("#maxBudgetLabel").textContent = money(sumLimits("max"), 1) + " тыс. ₽";
  $("#balanceControl").hidden = $("#objectiveInput").value !== "balanced";
  $("#balanceValue").textContent = $("#balanceInput").value + "%";
  const minimum = sumLimits("min");
  const maximum = sumLimits("max");
  const valid = Number.isFinite(budget) && budget + 1e-9 >= minimum && budget > 0;
  $("#constraintState").classList.toggle("is-invalid", !valid);
  $("#constraintState").innerHTML = '<span class="state-dot"></span><span>' +
    (valid ? (budget >= maximum ? "Все каналы могут быть профинансированы до предела" : "Условия допустимы") : "Бюджет меньше суммы минимальных расходов") +
    "</span>";
}
function invalidateResult() {
  currentResult = null;
  comparisonResult = null;
  lastSweep = null;
  $("#resultsContent").hidden = true;
  $("#resultPlaceholder").hidden = false;
  $("#sweepChart").innerHTML = '<div class="empty-state">Запустите серию экспериментов, чтобы построить график.</div>';
  $("#sweepLegend").innerHTML = "";
  $("#sweepTable").innerHTML = '<tr><td colspan="6" class="empty-cell">Данные появятся после запуска серии.</td></tr>';
  $("#validationMessage").textContent = "";
  setStatus("Параметры изменены · требуется расчёт", false);
  renderModel();
  updateFormSummary();
}
function showView(name) {
  const names = {
    scenario: "Параметры задачи",
    model: "Математическая модель",
    solution: "Ход решения",
    results: "Результаты",
    experiments: "Эксперименты"
  };
  $$(".view").forEach(function (view) { view.classList.toggle("active", view.id === "view-" + name); });
  $$(".nav-link").forEach(function (button) { button.classList.toggle("active", button.dataset.view === name); });
  $("#currentSection").textContent = names[name] || "Практическая работа";
  if (name === "model") renderModel();
  if (name === "solution" && currentResult) renderStep();
  if (name === "results" && currentResult) renderResults();
  window.scrollTo({ top: 0, behavior: "smooth" });
}
function renderModel() {
  if (!$("#modelObjectiveFormula")) return;
  const mode = scenario.mode;
  const terms = scenario.channels.map(function (channel, index) {
    if (mode === "reach") return "A_" + (index + 1) + "\\ln(1+b_" + (index + 1) + "x_" + (index + 1) + ")";
    if (mode === "conversions") return "1000p_" + (index + 1) + "A_" + (index + 1) + "\\ln(1+b_" + (index + 1) + "x_" + (index + 1) + ")";
    return "a_" + (index + 1) + "\\ln(1+b_" + (index + 1) + "x_" + (index + 1) + ")";
  });
  let objective = "\\[\\max Z=" + terms.join("+") + "\\]";
  let explanation = "Для максимизации " + (mode === "reach" ? "суммарного охвата" : "ожидаемых конверсий") +
    " алгоритм использует соответствующий масштабный коэффициент каждого канала. Параметры берутся из формы исходных данных.";
  if (mode === "balanced") {
    objective = "\\[\\max Z=w\\frac{R(x)}{R_0}+(1-w)\\frac{L(x)}{L_0}\\]";
    explanation = "Здесь w = " + number(scenario.balanceWeight * 100, 0) +
      "% — вес охвата, а оставшаяся часть веса отводится конверсиям. R₀ и L₀ — нормирующие значения, рассчитанные по текущему бюджету.";
  }
  $("#modelObjectiveFormula").innerHTML = objective;
  $("#modelObjectiveExplanation").textContent = explanation;
  const constraints = ["x_1+x_2+x_3\\leq " + number(scenario.budget, 1)];
  scenario.channels.forEach(function (channel, index) {
    constraints.push(number(channel.min, 1) + "\\leq x_" + (index + 1) + "\\leq " + number(channel.max, 1));
  });
  $("#modelConstraintsFormula").innerHTML = "\\[\\begin{aligned}" + constraints.join("\\\\") + "\\end{aligned}\\]";
  typeset($("#view-model"));
}
function activateScenarioFromForm() {
  readScenarioFromInputs();
  updateFormSummary();
  invalidateResult();
}
function handleSolve() {
  const inputScenario = readScenarioFromInputs();
  const errors = validateScenario(inputScenario);
  if (errors.length) {
    $("#validationMessage").textContent = errors.join(" ");
    $("#constraintState").classList.add("is-invalid");
    toast("Проверьте исходные данные");
    return;
  }
  try {
    currentResult = solveOptimization(inputScenario);
    comparisonResult = gridSearch(inputScenario, 5);
    currentStep = 0;
    $("#validationMessage").textContent = "";
    setStatus("Расчёт выполнен", true);
    renderModel();
    renderStep();
    renderResults();
    showView("solution");
    toast("Оптимальное распределение рассчитано");
  } catch (error) {
    $("#validationMessage").textContent = error.message;
    toast("Не удалось выполнить расчёт");
  }
}

function selectedObjectiveFormula() {
  const mode = scenario.mode;
  if (mode === "reach") return "Z=\\sum_{i=1}^{3}A_i\\ln(1+b_i x_i)\\rightarrow\\max";
  if (mode === "balanced") return "Z=w\\frac{R(x)}{R_0}+(1-w)\\frac{L(x)}{L_0}\\rightarrow\\max";
  return "Z=\\sum_{i=1}^{3}1000p_iA_i\\ln(1+b_i x_i)\\rightarrow\\max";
}
function channelValuesLine(channel, index) {
  return "Канал " + (index + 1) + ": A=" + number(channel.scale, 2) +
    ", b=" + number(channel.sensitivity, 3) + ", p=" + number(channel.rate * 100, 2) +
    "%, x∈[" + number(channel.min, 1) + "; " + number(channel.max, 1) + "] тыс. ₽.";
}
function buildSteps() {
  if (!currentResult) return [];
  const result = currentResult;
  const s = result.scenario;
  const totalMin = s.channels.reduce(function (sum, c) { return sum + c.min; }, 0);
  const target = result.targetSpend;
  const coeffLines = result.coefficients.map(function (value, index) {
    return "a_" + (index + 1) + " = " + number(value, 6);
  });
  const reachLines = result.summary.channels.map(function (channel, index) {
    return "R_" + (index + 1) + " = " + number(channel.reach, 3) + " тыс. контактов";
  });
  const conversionLines = result.summary.channels.map(function (channel, index) {
    return "L_" + (index + 1) + " = " + number(channel.conversions, 1) + " конверсий";
  });
  const lowTrace = result.iterations.length ? result.iterations[0] : null;
  const lastTrace = result.iterations.length ? result.iterations[result.iterations.length - 1] : null;
  const spendText = result.status === "all-upper-bounds"
    ? "Запрошенный бюджет не меньше суммарной ёмкости каналов. Все расходы достигли верхних границ; оставшаяся часть бюджета не может быть использована в заданной модели."
    : "Так как целевая функция возрастает, при наличии свободной ёмкости бюджет используется полностью.";
  const stepData = [
    {
      title: "Определение переменных",
      description: "Сначала переводим условие рекламной кампании на язык математики. Решение задачи — это три числа, которые показывают расходы на каждый рекламный канал.",
      equation: "x_1, x_2, x_3\\geq 0,\\qquad x_i\\text{ — бюджет канала }i",
      calculation: s.channels.map(function (channel, index) { return '<span class="calc-line">' + channelValuesLine(channel, index) + "</span>"; }).join(""),
      conclusion: "Вектор решения x = (x₁, x₂, x₃) полностью задаёт распределение рекламного бюджета.",
      meaning: "Мы ищем не один общий бюджет, а оптимальное сочетание расходов по трём каналам. Именно эти значения алгоритм будет менять.",
      illustration: illustrationBars([0.75, 0.55, 0.4], false)
    },
    {
      title: "Построение функций отклика",
      description: "Для каждого канала задаём связь между расходами и ожидаемым охватом. Выбрана логарифмическая зависимость: она отражает эффект насыщения аудитории.",
      equation: "R_i(x_i)=A_i\\ln(1+b_i x_i),\\qquad L_i(x_i)=1000p_iR_i(x_i)",
      calculation: s.channels.map(function (channel, index) {
        return '<span class="calc-line">R_' + (index + 1) + '(x) = ' + number(channel.scale, 2) + ' · ln(1 + ' +
          number(channel.sensitivity, 3) + 'x); p=' + number(channel.rate * 100, 2) + '%.</span>';
      }).join(""),
      conclusion: "Увеличение бюджета повышает охват и конверсии, но отдача каждого следующего вложенного рубля снижается.",
      meaning: "Параметр A задаёт масштаб отклика, b — скорость насыщения, p — долю контактов, которые превращаются в целевое действие.",
      illustration: illustrationCurves(s.channels)
    },
    {
      title: "Выбор целевой функции",
      description: "В зависимости от выбранного критерия формируем единый показатель Z. Для всех режимов он имеет вид суммы логарифмических функций с положительными коэффициентами aᵢ.",
      equation: selectedObjectiveFormula(),
      calculation: coeffLines.map(function (line) { return '<span class="calc-line calc-emphasis">' + line + "</span>"; }).join("") +
        '<span class="calc-line">Критерий: ' + objectiveLabel(s.mode) + (s.mode === "balanced" ? "; вес охвата = " + number(s.balanceWeight * 100, 0) + "%." : ".") + "</span>",
      conclusion: "Получена вогнутая целевая функция Z(x). Её максимум и будет оптимальным решением для выбранного критерия.",
      meaning: s.mode === "reach" ? "В этом сценарии каждый канал оценивается по приросту охвата." :
        s.mode === "balanced" ? "Два показателя предварительно нормируются, затем объединяются с заданными весами." :
          "В этом сценарии охват каждого канала умножается на его коэффициент конверсии, поэтому оптимизируется количество целевых действий.",
      illustration: illustrationObjective(s.mode)
    },
    {
      title: "Формирование ограничений",
      description: "Определяем допустимую область: расходы не могут превысить общий бюджет, а каждый канал должен соблюдать собственные границы.",
      equation: "x_1+x_2+x_3\\leq B,\\qquad l_i\\leq x_i\\leq u_i",
      calculation: '<span class="calc-line">Бюджет B = ' + number(s.budget, 1) + ' тыс. ₽.</span>' +
        s.channels.map(function (channel, index) {
          return '<span class="calc-line">' + number(channel.min, 1) + ' ≤ x_' + (index + 1) + ' ≤ ' + number(channel.max, 1) + ' тыс. ₽.</span>';
        }).join("") +
        '<span class="calc-line">Сумма минимумов = ' + number(totalMin, 1) + '; сумма максимумов = ' + number(sumChannelField(s.channels, "max"), 1) + ' тыс. ₽.</span>',
      conclusion: "Заданный бюджет допустим: он не меньше суммы минимальных расходов. В модели учитываются все три ограничения по каналам.",
      meaning: "Ограничения не позволяют алгоритму предложить невозможный план — например, потратить больше доступных средств или нарушить установленный минимум.",
      illustration: illustrationLimits(s.channels, s.budget)
    },
    {
      title: "Условия оптимальности KKT",
      description: "Поскольку целевая функция вогнута, а ограничения линейны, применяем условия Каруша — Куна — Таккера. Для каналов внутри границ предельная отдача должна совпасть.",
      equation: "\\mathcal{L}(x,\\lambda,\\mu,\\nu)=\\sum_{i=1}^{3}a_i\\ln(1+b_i x_i)+\\lambda\\left(B-\\sum_{i=1}^{3}x_i\\right)+\\sum_{i=1}^{3}\\mu_i(x_i-l_i)+\\sum_{i=1}^{3}\\nu_i(u_i-x_i)",
      calculation: result.summary.channels.map(function (channel, index) {
        return '<span class="calc-line">f′_' + (index + 1) + ' = ' + number(result.coefficients[index], 5) + ' · ' +
          number(s.channels[index].sensitivity, 4) + ' / (1 + ' + number(s.channels[index].sensitivity, 4) +
          ' · x_' + (index + 1) + ').</span>';
      }).join("") + '<span class="calc-line">Стационарность: f′_i − λ + μ_i − ν_i = 0.</span>' +
        '<span class="calc-line">Комплементарность: λ(B − Σxᵢ) = 0; μᵢ(xᵢ − lᵢ) = 0; νᵢ(uᵢ − xᵢ) = 0.</span>',
      conclusion: "В оптимуме дополнительная единица бюджета не должна давать больший прирост в одном свободном канале, чем в другом. Для каналов на границах действует условие неравенства.",
      meaning: "Если предельная отдача канала выше, чем у остальных, часть бюджета выгодно перенести туда. Баланс достигается при равенстве предельных отдач свободных каналов.",
      illustration: illustrationMarginals(result)
    },
    {
      title: "Преобразование условия KKT",
      description: "Из равенства предельной отдачи выражаем расходы через λ. После учёта минимальных и максимальных расходов получаем функцию распределения бюджета.",
      equation: "x_i(\\lambda)=\\min\\!\\left(u_i,\\max\\!\\left(l_i,\\frac{a_i}{\\lambda}-\\frac{1}{b_i}\\right)\\right)",
      calculation: '<span class="calc-line">Уравнение для поиска λ:</span><span class="calc-line calc-emphasis">g(λ) = x₁(λ) + x₂(λ) + x₃(λ) − ' + number(target, 1) + ' = 0.</span>' +
        '<span class="calc-line">Функция g(λ) монотонно убывает, поэтому её корень можно искать методом бисекции.</span>',
      conclusion: "Вместо поиска трёх бюджетов одновременно задача сводится к поиску одного числа λ.",
      meaning: "Это ключевой шаг: благодаря separable-структуре целевой функции и единственному бюджетному ограничению расходы каждого канала можно выразить через один множитель.",
      illustration: illustrationLambda()
    },
    {
      title: "Численный поиск методом бисекции",
      description: "Начинаем с интервала для λ. На каждой итерации берём середину и вычисляем сумму расходов. Если сумма выше бюджета, λ увеличиваем; если ниже — уменьшаем.",
      equation: "\\lambda_m=\\frac{\\lambda_{\\min}+\\lambda_{\\max}}{2}",
      calculation: lowTrace && lastTrace
        ? '<span class="calc-line">Первая итерация: λ = ' + number(lowTrace.lambda, 8) + ', расходы = ' + number(lowTrace.spend, 6) + ' тыс. ₽.</span>' +
          '<span class="calc-line">Последняя итерация: λ = ' + number(lastTrace.lambda, 10) + ', расходы = ' + number(lastTrace.spend, 8) + ' тыс. ₽.</span>' +
          '<span class="calc-line">Итераций выполнено: ' + result.iterationCount + '.</span>'
        : '<span class="calc-line">' + spendText + '</span><span class="calc-line">Численный поиск не потребовался, поскольку все переменные достигли граничных значений.</span>',
      conclusion: lowTrace ? "Интервал поиска сужен до требуемой точности. Полученное значение λ обеспечивает соблюдение бюджетного ограничения." : spendText,
      meaning: "Бисекция не перебирает все возможные сочетания расходов. Она последовательно сужает интервал для единственного множителя, пока сумма бюджетов не совпадёт с заданной.",
      illustration: illustrationBisection(result)
    },
    {
      title: "Оптимальный план и проверка",
      description: "Подставляем найденное λ в выражения для расходов, вычисляем охват и конверсии каждого канала, затем проверяем ограничения и условия KKT.",
      equation: "x^*=(x_1^*,x_2^*,x_3^*),\\qquad \\sum_i x_i^*=\\min(B,\\sum_i u_i)",
      calculation: result.summary.channels.map(function (channel, index) {
        return '<span class="calc-line calc-emphasis">x_' + (index + 1) + ' = ' + number(channel.budget, 4) +
          ' тыс. ₽; R_' + (index + 1) + ' = ' + number(channel.reach, 3) +
          '; L_' + (index + 1) + ' = ' + number(channel.conversions, 1) + '.</span>';
      }).join("") +
        '<span class="calc-line">Итого: охват = ' + number(result.summary.reach, 3) + ' тыс.; конверсии = ' +
        number(result.summary.conversions, 1) + '.</span>',
      conclusion: result.kkt.allValid
        ? "Проверка пройдена: бюджет и условия KKT выполнены. Благодаря вогнутости целевой функции это глобальный оптимум построенной модели."
        : "Распределение рассчитано. Отдельные активные ограничения и условия оптимальности отображены в итоговой проверке.",
      meaning: "Последний шаг превращает найденный математический оптимум в понятный производственный план: сколько потратить в каждом канале и какой результат ожидается по модели.",
      illustration: illustrationBars(result.allocations.map(function (x, index) { return x / Math.max(s.budget, 1); }), true)
    }
  ];
  return stepData;
}
function sumChannelField(channels, field) {
  return channels.reduce(function (sum, channel) { return sum + channel[field]; }, 0);
}
function renderStep() {
  if (!currentResult) return;
  const steps = buildSteps();
  const step = steps[currentStep];
  $("#stepTitle").textContent = step.title;
  $("#stepNumber").textContent = String(currentStep + 1).padStart(2, "0");
  $("#stepTotal").textContent = "/ " + String(steps.length).padStart(2, "0");
  $("#stepProgress").style.width = ((currentStep + 1) / steps.length * 100) + "%";
  $("#stepDescription").textContent = step.description;
  $("#stepEquation").innerHTML = "\\[" + step.equation + "\\]";
  $("#stepCalculation").innerHTML = step.calculation;
  $("#stepConclusion").textContent = step.conclusion;
  $("#stepMeaning").textContent = step.meaning;
  $("#stepIllustration").innerHTML = step.illustration;
  $("#prevStep").disabled = currentStep === 0;
  $("#prevStep").style.opacity = currentStep === 0 ? ".45" : "1";
  $("#nextStep").textContent = currentStep === steps.length - 1 ? "К результатам →" : "Следующий шаг →";
  renderIterationTable();
  typeset($("#stepEquation"));
}
function moveStep(delta) {
  const total = buildSteps().length;
  if (currentStep + delta >= total) {
    stopAutoSteps();
    showView("results");
    return;
  }
  currentStep = Math.max(0, Math.min(total - 1, currentStep + delta));
  renderStep();
}
function startAutoSteps() {
  if (autoTimer) {
    stopAutoSteps();
    return;
  }
  $("#autoSteps").textContent = "Ⅱ Пауза";
  $("#autoStatus").textContent = "Автопоказ включён";
  autoTimer = window.setInterval(function () {
    if (currentStep >= buildSteps().length - 1) {
      stopAutoSteps();
      return;
    }
    moveStep(1);
  }, 2500);
}
function stopAutoSteps() {
  if (autoTimer) window.clearInterval(autoTimer);
  autoTimer = null;
  $("#autoSteps").textContent = "▶ Автопоказ";
  $("#autoStatus").textContent = "Ручное управление";
}
function renderIterationTable() {
  const tbody = $("#iterationTable");
  const iterations = currentResult.iterations;
  $("#iterationCount").textContent = iterations.length + " итераций";
  if (!iterations.length) {
    tbody.innerHTML = '<tr><td colspan="4" class="empty-cell">Все каналы находятся на границах расходов; бисекция не потребовалась.</td></tr>';
    return;
  }
  const visible = iterations.length <= 9
    ? iterations
    : iterations.slice(0, 4).concat([{ omitted: true }], iterations.slice(-3));
  tbody.innerHTML = visible.map(function (item) {
    if (item.omitted) return '<tr><td colspan="4" class="empty-cell">··· промежуточные итерации ···</td></tr>';
    return "<tr><td>" + item.iteration + "</td><td>" + number(item.lambda, 9) + "</td><td>" +
      item.allocations.map(function (x) { return number(x, 2); }).join(" / ") + "</td><td>" +
      number(item.difference, 8) + "</td></tr>";
  }).join("");
}
function renderResults() {
  if (!currentResult) return;
  const result = currentResult;
  $("#resultPlaceholder").hidden = true;
  $("#resultsContent").hidden = false;
  $("#metricSpend").textContent = money(result.summary.totalBudget, 2) + " тыс. ₽";
  $("#metricSpendFoot").textContent = "из " + money(result.scenario.budget, 1) + " тыс. ₽";
  $("#metricReach").textContent = number(result.summary.reach, 2);
  $("#metricConversions").textContent = number(result.summary.conversions, 0);
  $("#metricLambda").textContent = result.lambda === null ? "не активен" : number(result.lambda, 6);
  renderAllocationChart(result);
  renderResponseChart(result);
  $("#resultTable").innerHTML = result.summary.channels.map(function (channel, index) {
    return "<tr><td><strong>" + channel.name + "</strong></td><td>" + money(channel.budget, 2) +
      "</td><td>" + number(channel.share * 100, 1) + "%</td><td>" + number(channel.reach, 2) +
      "</td><td>" + number(channel.conversions, 0) + "</td><td>" + number(channel.marginal, 6) + "</td></tr>";
  }).join("");
  renderKktChecks(result);
  renderAlgorithmComparison(result, comparisonResult);
}
function renderAllocationChart(result) {
  const channels = result.summary.channels;
  const width = 720;
  const height = 190;
  const left = 130;
  const chartWidth = 500;
  const rowGap = 48;
  const max = Math.max(result.scenario.budget, 1);
  let svg = '<svg viewBox="0 0 ' + width + ' ' + height + '" role="img" aria-label="Горизонтальная диаграмма распределения бюджета">';
  [0, .25, .5, .75, 1].forEach(function (ratio) {
    const x = left + ratio * chartWidth;
    svg += '<line x1="' + x + '" y1="13" x2="' + x + '" y2="157" stroke="#edf0f5" stroke-dasharray="3 4"/>';
    svg += '<text x="' + x + '" y="177" fill="#9aa5b4" font-size="10" text-anchor="middle">' + number(max * ratio, 0) + "</text>";
  });
  channels.forEach(function (channel, index) {
    const y = 33 + index * rowGap;
    const barWidth = Math.max(0, channel.budget / max * chartWidth);
    svg += '<text x="0" y="' + (y + 4) + '" fill="#68768b" font-size="11">' + channel.name.replace("Социальная сеть ", "") + "</text>";
    svg += '<rect x="' + left + '" y="' + (y - 10) + '" width="' + chartWidth + '" height="19" rx="6" fill="#f1f3f7"/>';
    svg += '<rect x="' + left + '" y="' + (y - 10) + '" width="' + barWidth + '" height="19" rx="6" fill="' + COLORS[index] + '"/>';
    svg += '<text x="' + (left + barWidth + 8) + '" y="' + (y + 4) + '" fill="#4a5870" font-size="10" font-weight="700">' + number(channel.budget, 1) + "</text>";
  });
  svg += "</svg>";
  $("#allocationChart").innerHTML = svg;
  $("#allocationLegend").innerHTML = channels.map(function (channel, index) {
    return '<span class="legend-item"><i class="legend-swatch" style="background:' + COLORS[index] + '"></i>' +
      channel.name + " · " + number(channel.share * 100, 1) + "%</span>";
  }).join("");
}
function renderResponseChart(result) {
  const channels = result.scenario.channels;
  const summary = result.summary.channels;
  const width = 720;
  const height = 220;
  const left = 48;
  const top = 14;
  const plotWidth = 625;
  const plotHeight = 155;
  const maxX = Math.max.apply(null, channels.map(function (c) { return c.max; }));
  const maxY = Math.max.apply(null, channels.map(function (c) { return responseReach(c, c.max); })) * 1.15;
  let svg = '<svg viewBox="0 0 ' + width + ' ' + height + '" role="img" aria-label="Кривые охвата в зависимости от расходов">';
  for (let tick = 0; tick <= 4; tick += 1) {
    const y = top + plotHeight - tick * plotHeight / 4;
    svg += '<line x1="' + left + '" y1="' + y + '" x2="' + (left + plotWidth) + '" y2="' + y + '" stroke="#edf0f5"/>';
    svg += '<text x="' + (left - 8) + '" y="' + (y + 3) + '" text-anchor="end" fill="#9aa5b4" font-size="9">' + number(maxY * tick / 4, 0) + "</text>";
  }
  svg += '<line x1="' + left + '" y1="' + (top + plotHeight) + '" x2="' + (left + plotWidth) + '" y2="' + (top + plotHeight) + '" stroke="#dfe4ec"/>';
  svg += '<text x="' + (left + plotWidth / 2) + '" y="210" text-anchor="middle" fill="#9aa5b4" font-size="9">Расходы на канал, тыс. ₽</text>';
  channels.forEach(function (channel, index) {
    const points = [];
    for (let sample = 0; sample <= 50; sample += 1) {
      const x = channel.max * sample / 50;
      const y = responseReach(channel, x);
      const px = left + x / maxX * plotWidth;
      const py = top + plotHeight - y / maxY * plotHeight;
      points.push((sample === 0 ? "M" : "L") + px.toFixed(2) + "," + py.toFixed(2));
    }
    svg += '<path d="' + points.join(" ") + '" fill="none" stroke="' + COLORS[index] + '" stroke-width="2.5" stroke-linecap="round"/>';
    const budget = summary[index].budget;
    const px = left + budget / maxX * plotWidth;
    const py = top + plotHeight - summary[index].reach / maxY * plotHeight;
    svg += '<circle cx="' + px + '" cy="' + py + '" r="5" fill="#fff" stroke="' + COLORS[index] + '" stroke-width="2.5"><title>' +
      channel.name + ": x=" + number(budget, 1) + ", охват=" + number(summary[index].reach, 2) + "</title></circle>";
  });
  svg += "</svg>";
  $("#responseChart").innerHTML = svg;
}
function renderKktChecks(result) {
  const kkt = result.kkt;
  let html = '<div class="check-row"><span>Бюджетное ограничение</span><strong class="' + (kkt.budgetValid ? "check-pass" : "") + '">' +
    (kkt.budgetValid ? "✓ выполнено" : "Не выполнено") + "</strong></div>";
  kkt.channels.forEach(function (item) {
    html += '<div class="check-row"><span>' + item.name + " · " + item.condition + '</span><strong class="' +
      (item.valid ? "check-pass" : "") + '">' + (item.valid ? "✓" : "Проверить") + "</strong></div>";
  });
  html += '<div class="check-row"><span>Итоговая проверка KKT</span><strong class="' + (kkt.allValid ? "check-pass" : "") + '">' +
    (kkt.allValid ? "✓ пройдена" : "Есть отклонение") + "</strong></div>";
  $("#kktChecks").innerHTML = html;
}
function renderAlgorithmComparison(exact, grid) {
  if (!grid) {
    $("#algorithmComparison").innerHTML = '<p class="comparison-note">Сравнение появится после расчёта.</p>';
    return;
  }
  const gap = Math.max(0, (exact.summary.objective - grid.score) / Math.max(Math.abs(exact.summary.objective), 1e-12) * 100);
  const html = '<div class="comparison-note">Сеточный перебор проверяет варианты с шагом ' + number(grid.step, 1) +
    ' тыс. ₽ по первым двум переменным, третья переменная определяется как остаток бюджета.</div>' +
    '<div class="comparison-value">' + number(grid.tested, 0) + ' проверенных комбинаций</div>' +
    '<div class="comparison-note">Отклонение значения целевой функции от решения методом бисекции: ' + number(gap, 5) + '%.</div>' +
    '<div class="check-row"><span>Метод бисекции</span><strong class="check-pass">Численное решение KKT</strong></div>' +
    '<div class="check-row"><span>Сеточный перебор</span><strong>' + (grid.fallback ? "Резервный расчёт" : "Приближённое решение") + "</strong></div>";
  $("#algorithmComparison").innerHTML = html;
}

function renderExperiments() {
  if (!lastSweep) return;
  const results = lastSweep;
  renderSweepChart(results);
  $("#sweepTable").innerHTML = results.map(function (item) {
    return "<tr><td><strong>" + number(item.budget, 1) + "</strong></td>" +
      item.allocations.map(function (value) { return "<td>" + number(value, 1) + "</td>"; }).join("") +
      "<td>" + number(item.reach, 2) + "</td><td>" + number(item.conversions, 0) + "</td></tr>";
  }).join("");
}
function runBudgetExperiments() {
  try {
    readScenarioFromInputs();
    const errors = validateScenario(scenario);
    if (errors.length) {
      toast(errors[0]);
      showView("scenario");
      return;
    }
    const min = sumLimits("min");
    const max = Math.min(scenario.budget * 1.4, sumLimits("max"));
    const mode = $("#sweepRange").value;
    let budgets;
    if (mode === "full") {
      const fullMax = sumLimits("max");
      budgets = [min, min + (fullMax - min) * .25, min + (fullMax - min) * .5, min + (fullMax - min) * .75, fullMax];
    } else {
      const lowFactor = mode === "narrow" ? .8 : .6;
      const highFactor = mode === "narrow" ? 1.2 : 1.4;
      budgets = [scenario.budget * lowFactor, scenario.budget * (lowFactor + highFactor) / 2, scenario.budget, scenario.budget * highFactor];
      budgets = budgets.map(function (value) { return Math.min(sumLimits("max"), Math.max(min, value)); });
    }
    budgets = Array.from(new Set(budgets.map(function (value) { return Math.round(value * 100) / 100; }))).sort(function (a, b) { return a - b; });
    lastSweep = budgetSweep(scenario, budgets);
    renderExperiments();
    toast("Серия из " + lastSweep.length + " сценариев рассчитана");
  } catch (error) {
    toast(error.message);
  }
}
function renderSweepChart(results) {
  const width = 760;
  const height = 250;
  const left = 55;
  const top = 16;
  const plotWidth = 665;
  const plotHeight = 180;
  const maxBudget = Math.max.apply(null, results.map(function (r) { return r.budget; }));
  const maxAllocation = Math.max.apply(null, results.map(function (r) { return r.allocations.reduce(function (a, b) { return a + b; }, 0); })) * 1.08;
  let svg = '<svg viewBox="0 0 ' + width + ' ' + height + '" role="img" aria-label="Столбчатая диаграмма распределения бюджета при разных сценариях">';
  for (let tick = 0; tick <= 4; tick += 1) {
    const y = top + plotHeight - tick * plotHeight / 4;
    svg += '<line x1="' + left + '" y1="' + y + '" x2="' + (left + plotWidth) + '" y2="' + y + '" stroke="#edf0f5"/>';
    svg += '<text x="' + (left - 9) + '" y="' + (y + 3) + '" text-anchor="end" fill="#9aa5b4" font-size="9">' + number(maxAllocation * tick / 4, 0) + "</text>";
  }
  const groupWidth = plotWidth / results.length;
  const barWidth = Math.min(64, groupWidth * .5);
  results.forEach(function (item, index) {
    const x = left + groupWidth * index + (groupWidth - barWidth) / 2;
    let y = top + plotHeight;
    item.allocations.forEach(function (value, channelIndex) {
      const heightPart = value / maxAllocation * plotHeight;
      y -= heightPart;
      svg += '<rect x="' + x + '" y="' + y + '" width="' + barWidth + '" height="' + heightPart + '" fill="' + COLORS[channelIndex] + '" rx="2"><title>' +
        "Бюджет " + number(item.budget, 1) + " · " + item.allocations.map(function (v) { return number(v, 1); }).join(" / ") + "</title></rect>";
    });
    svg += '<text x="' + (x + barWidth / 2) + '" y="' + (top + plotHeight + 17) + '" text-anchor="middle" fill="#8592a5" font-size="9">' + number(item.budget, 0) + "</text>";
  });
  svg += '<text x="' + (left + plotWidth / 2) + '" y="243" text-anchor="middle" fill="#9aa5b4" font-size="9">Общий бюджет, тыс. ₽</text></svg>';
  $("#sweepChart").innerHTML = svg;
  $("#sweepLegend").innerHTML = scenario.channels.map(function (channel, index) {
    return '<span class="legend-item"><i class="legend-swatch" style="background:' + COLORS[index] + '"></i>' + channel.name + "</span>";
  }).join("");
}

function illustrationBars(values, optimized) {
  const width = 250;
  const height = 112;
  let svg = '<svg viewBox="0 0 ' + width + ' ' + height + '" aria-hidden="true">';
  const labels = ["A", "B", "C"];
  values.forEach(function (value, index) {
    const x = 20 + index * 78;
    const barHeight = Math.max(6, Math.min(72, value * 72));
    svg += '<rect x="' + x + '" y="' + (82 - barHeight) + '" width="40" height="' + barHeight + '" rx="5" fill="' + COLORS[index] + '" opacity="' + (optimized ? "1" : ".62") + '"/>';
    svg += '<text x="' + (x + 20) + '" y="99" text-anchor="middle" fill="#8592a5" font-size="10">' + labels[index] + "</text>";
  });
  svg += '<line x1="10" y1="83" x2="240" y2="83" stroke="#dce3ee"/>';
  svg += "</svg>";
  return svg;
}
function illustrationCurves(channels) {
  const width = 250;
  const height = 120;
  let svg = '<svg viewBox="0 0 ' + width + ' ' + height + '" aria-hidden="true"><line x1="20" y1="96" x2="238" y2="96" stroke="#dce3ee"/><line x1="20" y1="12" x2="20" y2="96" stroke="#dce3ee"/>';
  channels.forEach(function (channel, index) {
    let path = "";
    for (let i = 0; i <= 30; i += 1) {
      const x = channel.max * i / 30;
      const y = channel.scale * Math.log1p(channel.sensitivity * x);
      const px = 20 + i / 30 * 218;
      const py = 95 - y / (channel.scale * Math.log1p(channel.sensitivity * channel.max) * 1.12) * 75;
      path += (i === 0 ? "M" : "L") + px + "," + py + " ";
    }
    svg += '<path d="' + path + '" fill="none" stroke="' + COLORS[index] + '" stroke-width="2.4" stroke-linecap="round"/>';
  });
  svg += "</svg>";
  return svg;
}
function illustrationObjective(mode) {
  const labels = mode === "reach" ? ["R", "R", "R"] : mode === "balanced" ? ["R", "L", "w"] : ["L", "L", "L"];
  let svg = '<svg viewBox="0 0 250 110" aria-hidden="true">';
  labels.forEach(function (label, index) {
    const x = 18 + index * 81;
    svg += '<rect x="' + x + '" y="20" width="57" height="43" rx="8" fill="' + ["#edf3ff", "#f1edfc", "#eaf8f3"][index] + '"/>';
    svg += '<text x="' + (x + 28.5) + '" y="47" text-anchor="middle" fill="' + COLORS[index] + '" font-size="16" font-weight="700">' + label + "</text>";
    if (index < 2) svg += '<path d="M' + (x + 61) + ' 42 h15 m-5 -4 l5 4 -5 4" fill="none" stroke="#aab5c5" stroke-width="1.5"/>';
  });
  svg += '<text x="125" y="89" text-anchor="middle" fill="#8190a4" font-size="10">Единая целевая функция Z</text></svg>';
  return svg;
}
function illustrationLimits(channels, budget) {
  const totalMin = sumChannelField(channels, "min");
  const totalMax = sumChannelField(channels, "max");
  const used = Math.min(budget, totalMax);
  let svg = '<svg viewBox="0 0 250 120" aria-hidden="true"><text x="125" y="14" text-anchor="middle" fill="#8190a4" font-size="9">Допустимый бюджетный интервал</text>';
  svg += '<rect x="18" y="42" width="214" height="14" rx="7" fill="#e9edf4"/>';
  svg += '<rect x="18" y="42" width="' + (214 * Math.min(1, totalMin / Math.max(totalMax, 1))) + '" height="14" rx="7" fill="#d9e3f5"/>';
  svg += '<line x1="' + (18 + 214 * used / Math.max(totalMax, 1)) + '" y1="31" x2="' + (18 + 214 * used / Math.max(totalMax, 1)) + '" y2="66" stroke="#4778e6" stroke-width="2"/>';
  svg += '<text x="18" y="80" fill="#8491a4" font-size="9">' + number(totalMin, 0) + " min</text>";
  svg += '<text x="232" y="80" text-anchor="end" fill="#8491a4" font-size="9">' + number(totalMax, 0) + " max</text>";
  svg += '<text x="125" y="103" text-anchor="middle" fill="#4778e6" font-size="10" font-weight="700">Бюджет: ' + number(budget, 0) + " тыс. ₽</text></svg>";
  return svg;
}
function illustrationMarginals(result) {
  const marginals = result.summary.channels.map(function (channel) { return channel.marginal; });
  const maximum = Math.max.apply(null, marginals) * 1.2;
  let svg = '<svg viewBox="0 0 250 115" aria-hidden="true">';
  marginals.forEach(function (value, index) {
    const y = 16 + index * 31;
    const bar = value / Math.max(maximum, 1e-12) * 170;
    svg += '<text x="4" y="' + (y + 10) + '" fill="#8090a5" font-size="9">' + ["A", "B", "C"][index] + "</text>";
    svg += '<rect x="23" y="' + y + '" width="170" height="13" rx="6" fill="#eff2f7"/>';
    svg += '<rect x="23" y="' + y + '" width="' + bar + '" height="13" rx="6" fill="' + COLORS[index] + '"/>';
    svg += '<text x="199" y="' + (y + 10) + '" fill="#64738b" font-size="9">' + number(value, 3) + "</text>";
  });
  svg += "</svg>";
  return svg;
}
function illustrationLambda() {
  return '<svg viewBox="0 0 250 110" aria-hidden="true">' +
    '<path d="M20 17 V88 H232" fill="none" stroke="#d9e1ec" stroke-width="1.4"/>' +
    '<path d="M30 24 C67 29 82 43 112 57 S174 76 220 83" fill="none" stroke="#4c7de0" stroke-width="2.7" stroke-linecap="round"/>' +
    '<line x1="127" y1="16" x2="127" y2="88" stroke="#9eacd0" stroke-dasharray="3 4"/>' +
    '<circle cx="127" cy="63" r="4.5" fill="#fff" stroke="#4c7de0" stroke-width="2"/>' +
    '<text x="134" y="17" fill="#7c8aa0" font-size="9">λ*</text>' +
    '<text x="125" y="104" text-anchor="middle" fill="#8996a9" font-size="9">монотонная функция g(λ)</text></svg>';
}
function illustrationBisection(result) {
  const first = result.iterations[0];
  const last = result.iterations[result.iterations.length - 1];
  if (!first || !last) return illustrationBars([1, 1, 1], true);
  const spreadStart = first.high - first.low;
  const spreadEnd = last.high - last.low;
  const ratio = Math.max(.03, Math.min(1, spreadEnd / Math.max(spreadStart, 1e-12)));
  const x = 20 + 210 * (1 - ratio);
  return '<svg viewBox="0 0 250 110" aria-hidden="true">' +
    '<line x1="20" y1="42" x2="230" y2="42" stroke="#d5ddea" stroke-width="5" stroke-linecap="round"/>' +
    '<line x1="' + x + '" y1="42" x2="230" y2="42" stroke="#4c7de0" stroke-width="5" stroke-linecap="round"/>' +
    '<circle cx="' + x + '" cy="42" r="6" fill="#fff" stroke="#4c7de0" stroke-width="2.5"/>' +
    '<text x="20" y="65" fill="#8d99aa" font-size="9">Начальный интервал</text>' +
    '<text x="230" y="65" text-anchor="end" fill="#8d99aa" font-size="9">Уточнённая граница</text>' +
    '<text x="125" y="92" text-anchor="middle" fill="#4778e6" font-size="10" font-weight="700">' + result.iterationCount + " итераций</text></svg>";
}

function bindEvents() {
  $$(".nav-link").forEach(function (button) {
    button.addEventListener("click", function () { showView(button.dataset.view); });
  });
  $$("[data-go]").forEach(function (button) {
    button.addEventListener("click", function () { showView(button.dataset.go); });
  });
  $("#budgetInput").addEventListener("input", activateScenarioFromForm);
  $("#objectiveInput").addEventListener("change", activateScenarioFromForm);
  $("#balanceInput").addEventListener("input", activateScenarioFromForm);
  $("#channelEditor").addEventListener("input", activateScenarioFromForm);
  $("#solveButton").addEventListener("click", handleSolve);
  $("#resetButton").addEventListener("click", function () {
    stopAutoSteps();
    scenario = cloneScenario(DEFAULT_SCENARIO);
    $("#budgetInput").value = scenario.budget;
    $("#objectiveInput").value = scenario.mode;
    $("#balanceInput").value = scenario.balanceWeight * 100;
    renderChannelEditor();
    updateFormSummary();
    invalidateResult();
    toast("Исходные параметры восстановлены");
  });
  $("#prevStep").addEventListener("click", function () { stopAutoSteps(); moveStep(-1); });
  $("#nextStep").addEventListener("click", function () { stopAutoSteps(); moveStep(1); });
  $("#autoSteps").addEventListener("click", startAutoSteps);
  $("#runSweepButton").addEventListener("click", runBudgetExperiments);
}
function initialize() {
  bindEvents();
  renderChannelEditor();
  updateFormSummary();
  renderModel();
  try {
    currentResult = solveOptimization(scenario);
    comparisonResult = gridSearch(scenario, 5);
    setStatus("Демонстрационный расчёт готов", true);
    renderStep();
    renderResults();
  } catch (error) {
    setStatus("Проверьте исходные параметры", false);
    $("#validationMessage").textContent = error.message;
  }
}
initialize();
window.addEventListener("load", function () { typeset(); });