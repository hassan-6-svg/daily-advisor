/*!
 * SmartCity Budget AI — app.js (v2.0)
 * Offline-first personal budgeting PWA for renters in a new city.
 * Vanilla JS + Canvas 2D. No build step, no external runtime dependencies.
 *
 * Sections:
 *   1. Constants & small helpers
 *   2. State / storage & migration
 *   3. Cycle & Budget engine (payday cycle, Smart Pace, weekend-boosted daily plan)
 *   4. Rule-based smart offline advisor
 *   5. Comprehensive monthly items & essentials generator
 *   6. Rendering: dashboard / daily plan / monthly items / log / AI advisor
 *   7. Charts (Canvas 2D)
 *   8. Wizard (onboarding + edit budget)
 *   9. Event wiring (settings, bills, transactions, items, day overrides, backup)
 *  10. Thinking AI Manager (Gemini 3.8/4 + OpenAI/Groq/OpenRouter/Custom)
 *  11. Theme, install prompt, service worker, boot
 */
(function () {
  "use strict";

  /* ======================= 1. CONSTANTS & HELPERS ======================= */

  const STORAGE_KEY = "scba_state_v1";
  const AI_KEY_STORAGE = "scba_gemini_key";
  const DEFAULT_AI_CONFIG = {
    provider: "gemini",
    model: "gemini-3.8-flash",
    thinkingLevel: "HIGH",
    endpoint: "",
  };

  const PROVIDER_ENDPOINTS = {
    openai: "https://api.openai.com/v1/chat/completions",
    groq: "https://api.groq.com/openai/v1/chat/completions",
    openrouter: "https://openrouter.ai/api/v1/chat/completions",
  };

  const PROVIDER_DEFAULT_MODELS = {
    gemini: "gemini-3.8-flash",
    openai: "o3-mini",
    groq: "deepseek-r1-distill-llama-70b",
    openrouter: "deepseek/deepseek-r1:free",
    custom: "gpt-4o-mini",
  };

  const CURRENCY_SYMBOLS = { PKR: "Rs", USD: "$", INR: "₹", AED: "AED", EUR: "€" };

  const CATEGORY_META = {
    groceries: { label: "Groceries & Kitchen", icon: "icon-cart", group: "variable" },
    commute: { label: "Commute & Transport", icon: "icon-bus", group: "variable" },
    household: { label: "Cleaning & Household", icon: "icon-wallet", group: "variable" },
    health: { label: "Personal Care & Health", icon: "icon-shield", group: "variable" },
    lifestyle: { label: "Dining, Snacks & Lifestyle", icon: "icon-coffee", group: "variable" },
    rent: { label: "Rent & Maintenance", icon: "icon-home-key", group: "fixed" },
    utilities: { label: "Utility Bills", icon: "icon-plug", group: "fixed" },
    education: { label: "Education & Career", icon: "icon-book", group: "fixed" },
    savings: { label: "Savings Contribution", icon: "icon-shield", group: "fixed" },
    other: { label: "Other", icon: "icon-wallet", group: "other" },
  };
  const VARIABLE_KEYS = ["groceries", "commute", "household", "health", "lifestyle"];
  const FIXED_KEYS = ["rent", "utilities", "education", "savings"];
  const ALL_CATEGORY_KEYS = [...FIXED_KEYS, ...VARIABLE_KEYS, "other"];
  const CHART_SHORT_LABEL = {
    rent: "Rent", utilities: "Utility", education: "Education", savings: "Savings",
    groceries: "Groceries", commute: "Commute", household: "Household", health: "Health", lifestyle: "Lifestyle", other: "Other",
  };

  const ITEM_GROUPS = [
    { name: "Housing & Utilities", category: "utilities" },
    { name: "Daily Food & Kitchen", category: "groceries" },
    { name: "Transportation & Commute", category: "commute" },
    { name: "Education & Career", category: "education" },
    { name: "Cleaning & Household", category: "household" },
    { name: "Personal Care & Health", category: "health" },
    { name: "Lifestyle & Optional", category: "lifestyle" },
  ];

  const PRESETS = {
    milk: { item: "Milk & bread", category: "groceries" },
    veg: { item: "Vegetables", category: "groceries" },
    transit: { item: "Transit / Petrol", category: "commute" },
    snacks: { item: "Chai & snacks", category: "lifestyle" },
    utility: { item: "Utility bill payment", category: "utilities" },
    medicine: { item: "Pharmacy / medicine", category: "health" },
    stationery: { item: "Books / stationery", category: "education" },
  };

  function uid() {
    return "id-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 9);
  }
  function pad2(n) {
    return String(n).padStart(2, "0");
  }
  function toISODate(d) {
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  }
  function todayISO() {
    return toISODate(new Date());
  }
  function parseISO(s) {
    const parts = String(s).split("-").map(Number);
    return new Date(parts[0], (parts[1] || 1) - 1, parts[2] || 1);
  }
  function daysInMonth(year, monthIndex) {
    return new Date(year, monthIndex + 1, 0).getDate();
  }
  function monthKey(d) {
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1);
  }
  function monthLabel(d) {
    return d.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  }
  function shortDateLabel(d) {
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  }
  function sameDay(a, b) {
    return (
      a.getFullYear() === b.getFullYear() &&
      a.getMonth() === b.getMonth() &&
      a.getDate() === b.getDate()
    );
  }
  function dayGroupLabel(dateStr) {
    const d = parseISO(dateStr);
    const today = new Date();
    const yest = new Date();
    yest.setDate(today.getDate() - 1);
    if (sameDay(d, today)) return "Today";
    if (sameDay(d, yest)) return "Yesterday";
    return d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
  }
  function clamp(n, min, max) {
    return Math.max(min, Math.min(max, n));
  }
  function capitalize(s) {
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
  }
  function escapeHTML(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[c]));
  }
  function debounce(fn, ms) {
    let t;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), ms);
    };
  }
  function cssVar(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }
  function fmtMoney(amount, currency, opts) {
    opts = opts || {};
    const value = Number(amount) || 0;
    const intlOpts = { style: "currency", currency: currency || "PKR" };
    if (opts.compact) intlOpts.maximumFractionDigits = 0;
    try {
      return new Intl.NumberFormat(undefined, intlOpts).format(value);
    } catch (e) {
      const sym = CURRENCY_SYMBOLS[currency] || currency || "";
      const val = opts.compact
        ? Math.round(value).toLocaleString()
        : value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      return sym + " " + val;
    }
  }

  /* ======================= 2. STATE / STORAGE ======================= */

  function defaultBills() {
    return [
      { id: uid(), name: "Rent", category: "rent", dueDay: 1, paidMonth: null, custom: false },
      { id: uid(), name: "Electricity", category: "utilities", dueDay: 5, paidMonth: null, custom: false },
      { id: uid(), name: "Gas / LPG", category: "utilities", dueDay: 7, paidMonth: null, custom: false },
      { id: uid(), name: "Water", category: "utilities", dueDay: 8, paidMonth: null, custom: false },
      { id: uid(), name: "Wi-Fi & Mobile", category: "utilities", dueDay: 10, paidMonth: null, custom: false },
      { id: uid(), name: "Education Fees", category: "education", dueDay: 5, paidMonth: null, custom: false },
    ];
  }

  function defaultState() {
    const now = new Date();
    return {
      version: 2,
      onboarded: false,
      profile: {
        currency: "PKR",
        salary: 0,
        situation: "single",
        cityTier: "medium",
        cycleMode: "payday",
        cycleStartDay: now.getDate(),
        priorSpent: 0,
        paceMode: "smart",
        weekendDays: "sat-sun",
        weekendMultiplier: 1.5,
        rent: 0,
        utilities: 0,
        education: 0,
        savings: 0,
      },
      transactions: [],
      bills: defaultBills(),
      checklist: [],
      checklistGeneratedFor: null,
      dayOverrides: {},
      aiConfig: Object.assign({}, DEFAULT_AI_CONFIG),
      aiLastResult: null,
      settings: { theme: "system" },
      meta: { createdAt: now.toISOString(), updatedAt: now.toISOString() },
    };
  }

  function groupForCategory(cat) {
    const found = ITEM_GROUPS.find((g) => g.category === cat);
    return found ? found.name : "Lifestyle & Optional";
  }

  function categoryForGroup(groupName) {
    const found = ITEM_GROUPS.find((g) => g.name === groupName);
    if (found) return found.category;
    if (groupName === "Kitchen & Pantry") return "groceries";
    if (groupName === "Cleaning & Toiletries") return "household";
    if (groupName === "Health & First-Aid") return "health";
    if (groupName === "Household Essentials") return "household";
    return "other";
  }

  function migrateChecklistItem(it) {
    const group = ITEM_GROUPS.some((g) => g.name === it.group)
      ? it.group
      : ITEM_GROUPS.some((g) => g.name === it.category)
        ? it.category
        : groupForCategory(it.category);
    const category = ALL_CATEGORY_KEYS.includes(it.category) ? it.category : categoryForGroup(group);
    return {
      id: it.id || uid(),
      name: it.name || "Item",
      group,
      category,
      priority: it.priority === "optional" ? "optional" : "mandatory",
      frequency: ["Daily", "Weekly", "Monthly"].includes(it.frequency) ? it.frequency : "Monthly",
      estimatedCost: Math.max(0, Number(it.estimatedCost) || 0),
      checked: !!it.checked,
      included: it.included === undefined ? true : !!it.included,
      custom: !!it.custom,
    };
  }

  function migrateState(raw) {
    const d = defaultState();
    const merged = Object.assign({}, d, raw || {});
    const isV1 = !raw || !raw.version || raw.version < 2;
    merged.profile = Object.assign({}, d.profile, (raw && raw.profile) || {});
    if (isV1 && raw && raw.profile && !raw.profile.cycleMode) {
      merged.profile.cycleMode = "calendar";
      merged.profile.cycleStartDay = 1;
    }
    merged.profile.cycleStartDay = clamp(Number(merged.profile.cycleStartDay) || 1, 1, 31);
    merged.profile.weekendMultiplier = Number(merged.profile.weekendMultiplier) || 1.5;
    merged.profile.paceMode = merged.profile.paceMode === "spread" ? "spread" : "smart";
    merged.profile.weekendDays = ["sat-sun", "fri-sat", "fri-sun", "sun"].includes(merged.profile.weekendDays)
      ? merged.profile.weekendDays
      : "sat-sun";
    merged.profile.priorSpent = Math.max(0, Number(merged.profile.priorSpent) || 0);

    merged.settings = Object.assign({}, d.settings, (raw && raw.settings) || {});
    merged.meta = Object.assign({}, d.meta, (raw && raw.meta) || {});
    merged.aiConfig = Object.assign({}, DEFAULT_AI_CONFIG, (raw && raw.aiConfig) || {});
    merged.transactions = Array.isArray(raw && raw.transactions) ? raw.transactions : [];
    merged.bills = Array.isArray(raw && raw.bills) && raw.bills.length ? raw.bills : d.bills;
    merged.checklist = Array.isArray(raw && raw.checklist) ? raw.checklist.map(migrateChecklistItem) : [];
    merged.dayOverrides = (raw && raw.dayOverrides && typeof raw.dayOverrides === "object") ? raw.dayOverrides : {};
    merged.onboarded = !!(raw && raw.onboarded);
    merged.checklistGeneratedFor = (raw && raw.checklistGeneratedFor) || null;
    merged.aiLastResult = (raw && raw.aiLastResult) || null;
    merged.version = 2;
    return merged;
  }

  function loadState() {
    try {
      const rawText = localStorage.getItem(STORAGE_KEY);
      if (!rawText) return defaultState();
      return migrateState(JSON.parse(rawText));
    } catch (e) {
      console.error("SmartCity Budget AI: failed to load saved data, starting fresh.", e);
      return defaultState();
    }
  }

  let state = loadState();

  function saveState() {
    state.meta.updatedAt = new Date().toISOString();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      console.error(e);
      toast("Could not save — your browser storage may be full.");
    }
  }

  /* ======================= 3. CYCLE & BUDGET ENGINE ======================= */

  function getVariableWeights(situation) {
    if (situation === "family") return { groceries: 0.44, commute: 0.16, household: 0.15, health: 0.17, lifestyle: 0.08 };
    if (situation === "couple") return { groceries: 0.38, commute: 0.20, household: 0.15, health: 0.15, lifestyle: 0.12 };
    return { groceries: 0.34, commute: 0.22, household: 0.14, health: 0.15, lifestyle: 0.15 };
  }

  function smartAllocate(salary, situation, cityTier) {
    const tierMult = { low: 0.85, medium: 1.0, high: 1.2 }[cityTier] || 1;
    const rentPct = { low: 0.22, medium: 0.30, high: 0.35 }[cityTier] || 0.30;

    const utilBase = { single: 0.05, couple: 0.065, family: 0.08 }[situation] || 0.05;
    const utilitiesPct = clamp(utilBase * tierMult, 0.04, 0.12);

    let educationPct;
    if (situation === "family") {
      educationPct = { low: 0.08, medium: 0.10, high: 0.13 }[cityTier] || 0.10;
    } else if (situation === "couple") {
      educationPct = 0.03;
    } else {
      educationPct = 0.02;
    }

    const savingsPct = { single: 0.20, couple: 0.18, family: 0.15 }[situation] || 0.18;

    return {
      rent: Math.round(salary * rentPct),
      utilities: Math.round(salary * utilitiesPct),
      education: Math.round(salary * educationPct),
      savings: Math.round(salary * savingsPct),
    };
  }

  function getBudgetCycleWindow(refNow, cycleMode, cycleStartDay) {
    const now = refNow || new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const y = today.getFullYear();
    const m = today.getMonth();

    let start;
    let end;
    if (cycleMode === "calendar") {
      start = new Date(y, m, 1);
      end = new Date(y, m + 1, 0);
    } else {
      const targetDay = clamp(Number(cycleStartDay) || 1, 1, 31);
      const curMonthDay = Math.min(targetDay, daysInMonth(y, m));
      if (today.getDate() >= curMonthDay) {
        start = new Date(y, m, curMonthDay);
        const ny = m === 11 ? y + 1 : y;
        const nm = (m + 1) % 12;
        const nextMonthDay = Math.min(targetDay, daysInMonth(ny, nm));
        const nextStart = new Date(ny, nm, nextMonthDay);
        end = new Date(nextStart.getFullYear(), nextStart.getMonth(), nextStart.getDate() - 1);
      } else {
        const py = m === 0 ? y - 1 : y;
        const pm = m === 0 ? 11 : m - 1;
        const prevMonthDay = Math.min(targetDay, daysInMonth(py, pm));
        start = new Date(py, pm, prevMonthDay);
        end = new Date(y, m, curMonthDay - 1);
      }
    }

    const dates = [];
    const cur = new Date(start.getFullYear(), start.getMonth(), start.getDate());
    while (cur <= end) {
      dates.push(new Date(cur.getFullYear(), cur.getMonth(), cur.getDate()));
      cur.setDate(cur.getDate() + 1);
    }

    const todayISOVal = toISODate(today);
    const startISO = toISODate(start);
    const endISO = toISODate(end);
    const todayIdx = dates.findIndex((d) => toISODate(d) === todayISOVal);
    const dayIndex = todayIdx >= 0 ? todayIdx + 1 : dates.length;
    const daysLeft = todayIdx >= 0 ? dates.length - todayIdx : 0;

    return {
      start,
      end,
      startISO,
      endISO,
      today,
      todayISO: todayISOVal,
      dates,
      totalDays: dates.length,
      dayIndex,
      daysLeft,
      daysLeftTomorrow: Math.max(0, daysLeft - 1),
      label: `${shortDateLabel(start)} – ${shortDateLabel(end)}`,
      cycleKey: startISO.slice(0, 7),
    };
  }

  function isWeekendDate(d, weekendDays) {
    const dow = d.getDay();
    if (weekendDays === "fri-sat") return dow === 5 || dow === 6;
    if (weekendDays === "fri-sun") return dow === 0 || dow === 5 || dow === 6;
    if (weekendDays === "sun") return dow === 0;
    return dow === 0 || dow === 6;
  }

  function computeBudget(s, refNow) {
    const p = s.profile;
    const salary = Number(p.salary) || 0;
    const rent = Number(p.rent) || 0;
    const utilities = Number(p.utilities) || 0;
    const education = Number(p.education) || 0;
    const savings = Number(p.savings) || 0;
    const fixedTotal = rent + utilities + education + savings;
    const disposablePool = salary - fixedTotal;
    const variablePool = Math.max(0, disposablePool);

    const weights = getVariableWeights(p.situation);
    const categoryBudgets = {};
    VARIABLE_KEYS.forEach((k) => (categoryBudgets[k] = Math.round(variablePool * weights[k])));

    const cycle = getBudgetCycleWindow(refNow, p.cycleMode, p.cycleStartDay);
    const cycleTxns = s.transactions.filter(
      (t) => t.date && t.date >= cycle.startISO && t.date <= cycle.endISO
    );

    const spentByCategory = {};
    ALL_CATEGORY_KEYS.forEach((k) => (spentByCategory[k] = 0));

    const variableSpentByDay = {};
    let spentBeforeToday = Math.max(0, Number(p.priorSpent) || 0);
    let spentToday = 0;

    cycleTxns.forEach((t) => {
      const key = Object.prototype.hasOwnProperty.call(spentByCategory, t.category) ? t.category : "other";
      const amt = Number(t.amount) || 0;
      spentByCategory[key] += amt;

      if (!FIXED_KEYS.includes(key)) {
        variableSpentByDay[t.date] = (variableSpentByDay[t.date] || 0) + amt;
        if (t.date < cycle.todayISO) spentBeforeToday += amt;
        else if (t.date === cycle.todayISO) spentToday += amt;
      }
    });

    const variableSpentLogged = VARIABLE_KEYS.reduce((sum, k) => sum + (spentByCategory[k] || 0), 0) + (spentByCategory.other || 0);
    const variableSpent = variableSpentLogged + (Math.max(0, Number(p.priorSpent) || 0));
    const remainingVariableBudget = variablePool - variableSpent;

    const weekendMult = Math.max(1, Number(p.weekendMultiplier) || 1);
    const overrides = s.dayOverrides || {};

    let totalWeight = 0;
    let totalExtra = 0;
    const rawDays = cycle.dates.map((d) => {
      const iso = toISODate(d);
      const isWeekend = isWeekendDate(d, p.weekendDays);
      const weight = isWeekend ? weekendMult : 1.0;
      const ov = overrides[iso] || null;
      const extraAmount = ov ? (Number(ov.extraAmount) || 0) : 0;
      const note = ov && ov.note ? String(ov.note) : "";
      totalWeight += weight;
      totalExtra += extraAmount;
      return { date: d, iso, isWeekend, weight, extraAmount, note };
    });

    const distributable = Math.max(0, variablePool - totalExtra);
    const baseUnitRate = totalWeight > 0 ? distributable / totalWeight : 0;

    let plannedRemainingInclToday = 0;
    let remainingWeight = 0;

    rawDays.forEach((day) => {
      day.baseline = Math.max(0, Math.round(baseUnitRate * day.weight + day.extraAmount));
      day.spent = variableSpentByDay[day.iso] || 0;
      day.isPast = day.iso < cycle.todayISO;
      day.isToday = day.iso === cycle.todayISO;
      day.isFuture = day.iso > cycle.todayISO;
      if (!day.isPast) {
        plannedRemainingInclToday += day.baseline;
        remainingWeight += day.weight;
      }
    });

    const actualRemainingBeforeToday = variablePool - spentBeforeToday;
    let protectedSurplus = 0;

    if (p.paceMode === "smart") {
      if (actualRemainingBeforeToday >= plannedRemainingInclToday) {
        protectedSurplus = Math.max(0, Math.round(actualRemainingBeforeToday - plannedRemainingInclToday));
        rawDays.forEach((day) => {
          day.target = day.baseline;
        });
      } else {
        const scale = plannedRemainingInclToday > 0
          ? Math.max(0, actualRemainingBeforeToday) / plannedRemainingInclToday
          : 0;
        rawDays.forEach((day) => {
          day.target = day.isPast ? day.baseline : Math.round(day.baseline * scale);
        });
      }
    } else {
      const remExtra = rawDays.filter((d) => !d.isPast).reduce((a, d) => a + d.extraAmount, 0);
      const remDist = Math.max(0, actualRemainingBeforeToday - remExtra);
      const remUnit = remainingWeight > 0 ? remDist / remainingWeight : 0;
      rawDays.forEach((day) => {
        day.target = day.isPast ? day.baseline : Math.max(0, Math.round(remUnit * day.weight + day.extraAmount));
      });
    }

    rawDays.forEach((day) => {
      day.remaining = day.target - day.spent;
    });

    const todayPlan = rawDays.find((d) => d.isToday) || rawDays[rawDays.length - 1];
    const tomorrowPlan = rawDays.find((d) => d.isFuture) || null;

    const dailySafeToSpend = todayPlan ? todayPlan.target - spentToday : 0;
    let tomorrowSafeToSpend = null;
    if (tomorrowPlan) {
      if (p.paceMode === "smart") {
        const afterTodayPool = variablePool - spentBeforeToday - Math.max(spentToday, todayPlan ? todayPlan.target : 0);
        const plannedFromTomorrow = rawDays.filter((d) => d.isFuture).reduce((a, d) => a + d.baseline, 0);
        if (afterTodayPool >= plannedFromTomorrow) {
          tomorrowSafeToSpend = tomorrowPlan.baseline;
        } else {
          const factor = plannedFromTomorrow > 0 ? Math.max(0, afterTodayPool) / plannedFromTomorrow : 0;
          tomorrowSafeToSpend = Math.round(tomorrowPlan.baseline * factor);
        }
      } else {
        const afterTodayRem = Math.max(0, remainingVariableBudget);
        const futWeight = rawDays.filter((d) => d.isFuture).reduce((a, d) => a + d.weight, 0);
        tomorrowSafeToSpend = futWeight > 0 ? Math.round((afterTodayRem / futWeight) * tomorrowPlan.weight) : 0;
      }
    }

    const weekdayTypical = Math.round(baseUnitRate * 1.0);
    const weekendTypical = Math.round(baseUnitRate * weekendMult);
    const rentRatio = salary > 0 ? rent / salary : 0;

    return {
      salary, rent, utilities, education, savings, fixedTotal,
      disposablePool, variablePool, categoryBudgets, spentByCategory,
      variableSpent, remainingVariableBudget,
      cycle, daysLeft: cycle.daysLeft, daysLeftTomorrow: cycle.daysLeftTomorrow,
      dailySafeToSpend, tomorrowSafeToSpend,
      todayPlan, tomorrowPlan, dailySchedule: rawDays,
      weekdayTypical, weekendTypical, protectedSurplus,
      spentToday, spentBeforeToday,
      rentRatio, curMonthKey: cycle.cycleKey, monthTxns: cycleTxns,
    };
  }

  /* ======================= 4. RULE-BASED SMART ADVISOR ======================= */

  function getBillsWithStatus(s) {
    const now = new Date();
    const curKey = monthKey(now);
    const todayDay = now.getDate();
    const dim = daysInMonth(now.getFullYear(), now.getMonth());
    return s.bills.map((b) => {
      const paid = b.paidMonth === curKey;
      let status;
      if (paid) {
        status = "paid";
      } else {
        const dueDay = Math.min(b.dueDay, dim);
        const diff = dueDay - todayDay;
        if (diff < 0) status = "overdue";
        else if (diff <= 5) status = "due-soon";
        else status = "upcoming";
      }
      return Object.assign({}, b, { status, paid });
    });
  }

  function detectUtilitySpike(s) {
    const now = new Date();
    const curKey = monthKey(now);
    const prevDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const prevKey = monthKey(prevDate);
    const sumFor = (key) =>
      s.transactions
        .filter((t) => t.category === "utilities" && t.date && t.date.slice(0, 7) === key)
        .reduce((a, t) => a + (Number(t.amount) || 0), 0);
    const current = sumFor(curKey);
    const prev = sumFor(prevKey);
    if (prev <= 0 || current <= 0) return null;
    const pctChange = ((current - prev) / prev) * 100;
    if (pctChange > 20) return { pct: pctChange, prev, current };
    return null;
  }

  function computeItemsTotals(s) {
    const active = (s.checklist || []).filter((it) => it.included !== false);
    const mandatory = active.filter((it) => it.priority !== "optional").reduce((a, it) => a + (Number(it.estimatedCost) || 0), 0);
    const optional = active.filter((it) => it.priority === "optional").reduce((a, it) => a + (Number(it.estimatedCost) || 0), 0);
    return { mandatory, optional, total: mandatory + optional, count: active.length };
  }

  function buildInsights(s, budget) {
    const insights = [];
    if (!s.onboarded) return insights;
    const p = s.profile;
    const itemTotals = computeItemsTotals(s);

    if (budget.protectedSurplus > 0) {
      insights.push({
        tone: "good", icon: "icon-shield",
        title: `Smart Pace protected ${fmtMoney(budget.protectedSurplus, p.currency, { compact: true })}`,
        body: `Instead of dumping unspent earlier-month funds into the last ${budget.daysLeft} day${budget.daysLeft === 1 ? "" : "s"}, Smart Pace locked that surplus for savings while keeping your daily target steady.`,
      });
    }

    if (budget.rentRatio > 0.35) {
      insights.push({
        tone: "bad", icon: "icon-alert", title: "Rent is above the 35% guideline",
        body: `Rent is ${(budget.rentRatio * 100).toFixed(0)}% of your salary. Renter budgets stay healthiest under 35%.`,
      });
    } else if (budget.rentRatio > 0.28) {
      insights.push({
        tone: "caution", icon: "icon-info", title: "Rent is on the higher side",
        body: `Rent is ${(budget.rentRatio * 100).toFixed(0)}% of your salary — workable, but leaves thinner buffer.`,
      });
    } else if (p.rent > 0) {
      insights.push({
        tone: "good", icon: "icon-check-circle", title: "Rent-to-income ratio looks healthy",
        body: `Rent is ${(budget.rentRatio * 100).toFixed(0)}% of your salary, comfortably under the 35% guideline.`,
      });
    }

    if (budget.disposablePool < 0) {
      insights.push({
        tone: "bad", icon: "icon-alert", title: "Fixed commitments exceed your salary",
        body: `Rent, utilities, education and savings add up to more than your take-home pay. Adjust these in Settings → Edit budget setup.`,
      });
    }

    if (budget.salary > 0 && itemTotals.mandatory > budget.salary - (Number(p.savings) || 0)) {
      insights.push({
        tone: "bad", icon: "icon-alert", title: "Mandatory monthly items exceed spendable income",
        body: `Your planned mandatory items total ${fmtMoney(itemTotals.mandatory, p.currency, { compact: true })}. Trim optional items first or adjust mandatory estimates in the Items tab.`,
      });
    } else if (budget.salary > 0 && itemTotals.optional > budget.salary * 0.18) {
      insights.push({
        tone: "caution", icon: "icon-info", title: "Optional lifestyle items are taking a big slice",
        body: `Optional items total ${fmtMoney(itemTotals.optional, p.currency, { compact: true })} (${((itemTotals.optional / budget.salary) * 100).toFixed(0)}% of income). Cutting 2–3 non-essentials boosts your savings fast.`,
      });
    }

    if (budget.variablePool > 0 && budget.variableSpent > budget.variablePool) {
      const over = budget.variableSpent - budget.variablePool;
      insights.push({
        tone: "bad", icon: "icon-alert", title: "Variable spending is over cycle budget",
        body: `You've spent ${fmtMoney(over, p.currency, { compact: true })} above this cycle's variable pool.`,
      });
    }

    const spike = detectUtilitySpike(s);
    if (spike) {
      insights.push({
        tone: "caution", icon: "icon-alert", title: "Utility bills jumped vs. last month",
        body: `Utility spending is up ${spike.pct.toFixed(0)}% (${fmtMoney(spike.prev, p.currency, { compact: true })} → ${fmtMoney(spike.current, p.currency, { compact: true })}).`,
      });
    }

    const savingsRate = budget.salary > 0 ? (Number(p.savings) || 0) / budget.salary : 0;
    if (budget.salary > 0 && savingsRate < 0.10) {
      insights.push({
        tone: "caution", icon: "icon-info", title: "Savings target is thin",
        body: `You're saving ${(savingsRate * 100).toFixed(0)}% of salary. Aim for 10–20% over time.`,
      });
    } else if (budget.salary > 0 && savingsRate >= 0.15) {
      insights.push({
        tone: "good", icon: "icon-check-circle", title: "Solid savings habit",
        body: `You're setting aside ${(savingsRate * 100).toFixed(0)}% of salary every cycle.`,
      });
    }

    const overdue = getBillsWithStatus(s).filter((b) => b.status === "overdue");
    if (overdue.length) {
      insights.push({
        tone: "bad", icon: "icon-alert",
        title: overdue.length === 1 ? `${overdue[0].name} is overdue` : `${overdue.length} bills are overdue`,
        body: `Mark them paid once settled in Dashboard → Bills.`,
      });
    }

    if (budget.todayPlan && budget.dailySafeToSpend < 0) {
      insights.push({
        tone: "caution", icon: "icon-info", title: "Today's spending exceeded today's target",
        body: `You're ${fmtMoney(Math.abs(budget.dailySafeToSpend), p.currency, { compact: true })} over today's allowance. Tomorrow's plan will auto-balance if needed.`,
      });
    }

    if (insights.length === 0) {
      insights.push({
        tone: "good", icon: "icon-check-circle", title: "Everything looks on track",
        body: `Your daily plan (${fmtMoney(budget.weekdayTypical, p.currency, { compact: true })} weekday / ${fmtMoney(budget.weekendTypical, p.currency, { compact: true })} weekend) is balanced for your ${budget.cycle.totalDays}-day cycle.`,
      });
    }
    return insights;
  }

  function computeHealth(s, budget) {
    if (!s.onboarded) return { score: 0, label: "Not set up", cls: "" };
    let score = 100;
    if (budget.disposablePool < 0) score -= 35;
    if (budget.rentRatio > 0.35) score -= 20;
    else if (budget.rentRatio > 0.28) score -= 8;
    if (budget.variablePool > 0 && budget.variableSpent > budget.variablePool) score -= 20;
    const savingsRate = budget.salary > 0 ? (Number(s.profile.savings) || 0) / budget.salary : 0;
    if (budget.salary > 0 && savingsRate < 0.10) score -= 12;
    const overdueCount = getBillsWithStatus(s).filter((b) => b.status === "overdue").length;
    score -= Math.min(20, overdueCount * 10);
    const itemTotals = computeItemsTotals(s);
    if (budget.salary > 0 && itemTotals.mandatory > budget.salary) score -= 15;
    score = clamp(score, 0, 100);

    let label, cls;
    if (score >= 80) { label = "Great"; cls = "good"; }
    else if (score >= 55) { label = "On track"; cls = "good"; }
    else if (score >= 30) { label = "Tight"; cls = "caution"; }
    else { label = "Needs attention"; cls = "bad"; }
    return { score, label, cls };
  }

  function summarizeHealth(budget, health) {
    if (health.score >= 80)
      return `Strong position (${budget.daysLeft} days left in cycle) — Weekday pace ${fmtMoney(budget.weekdayTypical, state.profile.currency, { compact: true })}, Weekend ${fmtMoney(budget.weekendTypical, state.profile.currency, { compact: true })}.`;
    if (health.score >= 55) return `Broadly on track — review any flagged items below.`;
    if (health.score >= 30) return `Budget is tight this cycle. Trimming optional items will open breathing room.`;
    return `Your budget needs attention — check mandatory costs vs income below.`;
  }

  /* ======================= 5. COMPREHENSIVE MONTHLY ITEMS GENERATOR ======================= */

  function buildEssentialChecklist(profile) {
    const p = profile || state.profile;
    const salary = Math.max(1000, Number(p.salary) || 50000);
    const situation = p.situation || "single";
    const cityTier = p.cityTier || "medium";
    const rent = Number(p.rent) || Math.round(salary * 0.28);
    const utilities = Number(p.utilities) || Math.round(salary * 0.06);
    const education = Number(p.education) || Math.round(salary * (situation === "family" ? 0.1 : 0.02));
    const fixedTotal = rent + utilities + education + (Number(p.savings) || 0);
    const varPool = Math.max(salary * 0.25, salary - fixedTotal);
    const w = getVariableWeights(situation);

    const gPool = varPool * w.groceries;
    const cPool = varPool * w.commute;
    const hPool = varPool * w.household;
    const hpPool = varPool * w.health;
    const lPool = varPool * w.lifestyle;

    const items = [];
    const add = (name, group, category, priority, frequency, estimatedCost) => {
      items.push({
        name, group, category, priority, frequency,
        estimatedCost: Math.max(0, Math.round(estimatedCost)),
      });
    };

    // 1. Housing & Utilities (Mandatory)
    add("House rent", "Housing & Utilities", "rent", "mandatory", "Monthly", rent * 0.94);
    add("Building / society maintenance", "Housing & Utilities", "rent", "mandatory", "Monthly", rent * 0.06);
    add("Electricity bill", "Housing & Utilities", "utilities", "mandatory", "Monthly", utilities * 0.42);
    add("Gas / LPG cylinder", "Housing & Utilities", "utilities", "mandatory", "Monthly", utilities * 0.20);
    add("Water supply / filter / tanker", "Housing & Utilities", "utilities", "mandatory", "Monthly", utilities * 0.12);
    add("Wi-Fi / broadband internet", "Housing & Utilities", "utilities", "mandatory", "Monthly", utilities * 0.16);
    add("Mobile balance & data package", "Housing & Utilities", "utilities", "mandatory", "Monthly", utilities * 0.10);

    // 2. Daily Food & Kitchen (Mandatory)
    add("Milk & yogurt", "Daily Food & Kitchen", "groceries", "mandatory", "Daily", gPool * 0.16);
    add("Bread, eggs & breakfast staples", "Daily Food & Kitchen", "groceries", "mandatory", "Daily", gPool * 0.12);
    add("Wheat flour (atta) & rice", "Daily Food & Kitchen", "groceries", "mandatory", "Monthly", gPool * 0.14);
    add("Cooking oil / ghee", "Daily Food & Kitchen", "groceries", "mandatory", "Monthly", gPool * 0.10);
    add("Vegetables & herbs", "Daily Food & Kitchen", "groceries", "mandatory", "Weekly", gPool * 0.14);
    add("Fresh fruits", "Daily Food & Kitchen", "groceries", "mandatory", "Weekly", gPool * 0.08);
    add("Chicken / meat / fish / protein", "Daily Food & Kitchen", "groceries", "mandatory", "Weekly", gPool * 0.14);
    add("Lentils (daal), pulses & beans", "Daily Food & Kitchen", "groceries", "mandatory", "Monthly", gPool * 0.05);
    add("Tea, coffee, sugar & salt", "Daily Food & Kitchen", "groceries", "mandatory", "Monthly", gPool * 0.04);
    add("Spices, masala & condiments", "Daily Food & Kitchen", "groceries", "mandatory", "Monthly", gPool * 0.03);
    if (situation === "family") add("Kids' milk powder / school snacks", "Daily Food & Kitchen", "groceries", "mandatory", "Weekly", gPool * 0.08);

    // 3. Transportation & Commute (Mandatory)
    add("Daily commute (fuel / metro / bus)", "Transportation & Commute", "commute", "mandatory", "Daily", cPool * 0.65);
    add("Ride-hailing / cab / rickshaw buffer", "Transportation & Commute", "commute", "mandatory", "Weekly", cPool * 0.20);
    add("Vehicle maintenance / oil / tyre check", "Transportation & Commute", "commute", "mandatory", "Monthly", cPool * 0.15);
    if (cityTier === "high") add("Parking & toll card top-up", "Transportation & Commute", "commute", "optional", "Monthly", cPool * 0.08);

    // 4. Education & Career (Mandatory)
    add("Tuition / school / college fees", "Education & Career", "education", "mandatory", "Monthly", education * 0.72);
    add("Books, notebooks & stationery", "Education & Career", "education", "mandatory", "Monthly", education * 0.18);
    add("Printing, forms & skill courses", "Education & Career", "education", "optional", "Monthly", education * 0.10);

    // 5. Cleaning & Household (Mandatory)
    add("Laundry detergent & fabric care", "Cleaning & Household", "household", "mandatory", "Monthly", hPool * 0.24);
    add("Dishwashing liquid & sponges", "Cleaning & Household", "household", "mandatory", "Monthly", hPool * 0.14);
    add("Floor, bathroom & glass cleaner", "Cleaning & Household", "household", "mandatory", "Monthly", hPool * 0.18);
    add("Trash bags, broom & home consumables", "Cleaning & Household", "household", "mandatory", "Monthly", hPool * 0.14);
    add("Drinking water bottles / filter refill", "Cleaning & Household", "household", "mandatory", "Weekly", hPool * 0.18);
    add("Light bulbs, batteries & minor repairs", "Cleaning & Household", "household", "mandatory", "Monthly", hPool * 0.12);

    // 6. Personal Care & Health (Mandatory)
    add("Bath soap / body wash & shampoo", "Personal Care & Health", "health", "mandatory", "Monthly", hpPool * 0.20);
    add("Toothpaste, toothbrushes & oral care", "Personal Care & Health", "health", "mandatory", "Monthly", hpPool * 0.10);
    add("Tissues, toilet paper & hygiene", "Personal Care & Health", "health", "mandatory", "Monthly", hpPool * 0.18);
    add("Grooming (razor / deodorant / skincare)", "Personal Care & Health", "health", "mandatory", "Monthly", hpPool * 0.16);
    add("First-aid, painkillers & ORS", "Personal Care & Health", "health", "mandatory", "Monthly", hpPool * 0.14);
    add("Doctor visit / pharmacy buffer", "Personal Care & Health", "health", "mandatory", "Monthly", hpPool * 0.22);
    if (situation === "family") add("Kids' vitamins & thermometer/care", "Personal Care & Health", "health", "mandatory", "Monthly", hpPool * 0.10);

    // 7. Lifestyle & Optional ("Not important, but people also use")
    add("Chai, coffee & street snacks", "Lifestyle & Optional", "lifestyle", "optional", "Daily", lPool * 0.24);
    add("Eating out / fast food / takeaway", "Lifestyle & Optional", "lifestyle", "optional", "Weekly", lPool * 0.28);
    add("Weekend outings & entertainment", "Lifestyle & Optional", "lifestyle", "optional", "Weekly", lPool * 0.18);
    add("Streaming & app subscriptions", "Lifestyle & Optional", "lifestyle", "optional", "Monthly", lPool * 0.08);
    add("Salon / haircut & personal treats", "Lifestyle & Optional", "lifestyle", "optional", "Monthly", lPool * 0.10);
    add("Clothing, shoes & accessories", "Lifestyle & Optional", "lifestyle", "optional", "Monthly", lPool * 0.12);
    add("Charity, gifts & family visits", "Lifestyle & Optional", "lifestyle", "optional", "Monthly", lPool * 0.08);

    return items;
  }

  function regenerateChecklist(preserveExisting) {
    const fresh = buildEssentialChecklist(state.profile);
    const existingByName = new Map(state.checklist.map((it) => [it.name.toLowerCase(), it]));
    const next = fresh.map((f) => {
      const ex = existingByName.get(f.name.toLowerCase());
      return {
        id: ex ? ex.id : uid(),
        name: f.name,
        group: f.group,
        category: f.category,
        priority: ex ? ex.priority : f.priority,
        frequency: ex ? ex.frequency : f.frequency,
        estimatedCost: ex && ex.estimatedCost > 0 ? ex.estimatedCost : f.estimatedCost,
        checked: ex ? ex.checked : false,
        included: ex ? ex.included : true,
        custom: false,
      };
    });
    if (preserveExisting) {
      state.checklist.filter((it) => it.custom).forEach((it) => next.push(it));
    }
    state.checklist = next;
    state.checklistGeneratedFor = `${state.profile.situation}-${state.profile.cityTier}`;
    saveState();
  }

  /* ======================= DOM REFERENCES ======================= */

  const $ = (id) => document.getElementById(id);
  let el = {};
  let currentView = "dashboard";
  let logMonthCursor = new Date();
  let logCategoryFilter = "all";
  let itemsFilter = "all";
  let toastTimer = null;
  let deferredInstallPrompt = null;

  /* ======================= 6. RENDERING ======================= */

  function renderAll() {
    renderDashboard();
    renderPlanView();
    renderChecklist();
    renderLog();
    renderAIPlan();
    updateQACurrencySymbol();
  }

  function renderViewByName(view) {
    if (view === "dashboard") renderDashboard();
    else if (view === "plan") renderPlanView();
    else if (view === "log") renderLog();
    else if (view === "checklist") renderChecklist();
    else if (view === "aiplan") renderAIPlan();
  }

  function switchView(view) {
    document.querySelectorAll(".view").forEach((v) => (v.hidden = v.dataset.view !== view));
    document.querySelectorAll(".nav-btn").forEach((b) => {
      const active = b.dataset.view === view;
      b.classList.toggle("active", active);
      b.setAttribute("aria-current", active ? "page" : "false");
    });
    currentView = view;
    renderViewByName(view);
  }

  function updateQACurrencySymbol() {
    el.qaCurrencySymbol.textContent = CURRENCY_SYMBOLS[state.profile.currency] || state.profile.currency;
  }

  function renderDashboard() {
    const budget = computeBudget(state);
    const currency = state.profile.currency;
    const isTodayWeekend = budget.todayPlan && budget.todayPlan.isWeekend;
    const mult = Number(state.profile.weekendMultiplier) || 1;

    if (state.onboarded) {
      el.heroDayPill.hidden = false;
      el.heroDayPill.textContent = isTodayWeekend && mult > 1
        ? `Weekend +${Math.round((mult - 1) * 100)}%`
        : (isTodayWeekend ? "Weekend" : "Weekday");
      el.heroDayPill.className = "hero-day-pill" + (isTodayWeekend ? " weekend" : "");
    } else {
      el.heroDayPill.hidden = true;
    }

    el.heroAmount.textContent = state.onboarded
      ? fmtMoney(Math.max(0, budget.dailySafeToSpend), currency, { compact: true })
      : "—";

    if (!state.onboarded) {
      el.heroSub.textContent = "Finish setup to see your daily limit";
    } else if (budget.dailySafeToSpend < 0) {
      el.heroSub.textContent = `${fmtMoney(Math.abs(budget.dailySafeToSpend), currency, { compact: true })} over today's plan · ${budget.daysLeft} days left (${budget.cycle.label})`;
    } else {
      el.heroSub.textContent = `${budget.daysLeft} day${budget.daysLeft === 1 ? "" : "s"} left in cycle (${budget.cycle.label})`;
    }

    if (state.onboarded && budget.protectedSurplus > 0) {
      el.heroSurplusNote.hidden = false;
      el.heroSurplusNote.textContent = `Smart Pace: ${fmtMoney(budget.protectedSurplus, currency, { compact: true })} surplus protected as savings/carryover`;
    } else {
      el.heroSurplusNote.hidden = true;
    }

    const isTmrwWeekend = budget.tomorrowPlan && budget.tomorrowPlan.isWeekend;
    el.heroTomorrowLabel.textContent = isTmrwWeekend && mult > 1
      ? "Tomorrow (Weekend boost), if today goes to plan"
      : "Tomorrow, if today goes to plan";
    el.heroTomorrowAmount.textContent = state.onboarded
      ? (budget.tomorrowSafeToSpend != null ? fmtMoney(Math.max(0, budget.tomorrowSafeToSpend), currency, { compact: true }) : "New cycle ahead")
      : "—";

    el.monthProgressLabel.textContent = `Day ${budget.cycle.dayIndex} of ${budget.cycle.totalDays} · ${budget.cycle.label}`;
    el.monthProgressFill.style.width = clamp((budget.cycle.dayIndex / budget.cycle.totalDays) * 100, 0, 100) + "%";

    el.dashWeekdayTarget.textContent = state.onboarded ? fmtMoney(budget.weekdayTypical, currency, { compact: true }) : "—";
    el.dashWeekendLabel.textContent = mult > 1 ? `Weekend (+${Math.round((mult - 1) * 100)}%)` : "Weekend target";
    el.dashWeekendTarget.textContent = state.onboarded ? fmtMoney(budget.weekendTypical, currency, { compact: true }) : "—";
    el.dashPoolLeft.textContent = state.onboarded ? fmtMoney(Math.max(0, budget.remainingVariableBudget), currency, { compact: true }) : "—";

    el.variablePoolTotal.textContent = state.onboarded ? `Pool: ${fmtMoney(budget.variablePool, currency, { compact: true })}` : "";

    el.skylineBars.innerHTML = "";
    VARIABLE_KEYS.forEach((k) => {
      const budgeted = budget.categoryBudgets[k] || 0;
      const spent = budget.spentByCategory[k] || 0;
      const pct = budgeted > 0 ? clamp((spent / budgeted) * 100, 0, 100) : (spent > 0 ? 100 : 0);
      const over = budgeted > 0 && spent > budgeted;
      const group = document.createElement("div");
      group.className = "skyline-bar-group";
      group.setAttribute("role", "listitem");
      group.innerHTML = `
        <div class="skyline-bar-amount">${fmtMoney(spent, currency, { compact: true })}</div>
        <div class="skyline-bar-track"><div class="skyline-bar-fill${over ? " over" : ""}" style="height:${pct}%"></div></div>
        <div class="skyline-bar-label">${CHART_SHORT_LABEL[k]}<br><span class="muted">of ${fmtMoney(budgeted, currency, { compact: true })}</span></div>
      `;
      el.skylineBars.appendChild(group);
    });

    const ratioPct = clamp(budget.rentRatio * 100, 0, 100);
    el.ratioFill.style.left = ratioPct + "%";
    if (!state.onboarded) {
      el.ratioText.textContent = "Finish setup to see this";
    } else if (budget.rentRatio > 0.35) {
      el.ratioText.textContent = `Rent is ${ratioPct.toFixed(0)}% of salary — above the 35% guideline for renters.`;
    } else if (budget.rentRatio > 0.28) {
      el.ratioText.textContent = `Rent is ${ratioPct.toFixed(0)}% of salary — workable, but on the higher side.`;
    } else {
      el.ratioText.textContent = `Rent is ${ratioPct.toFixed(0)}% of salary — a healthy margin under the 35% guideline.`;
    }

    renderBillStrip();
    drawBudgetActualChart();
    drawDistributionChart();

    el.fixedList.innerHTML = FIXED_KEYS.map((k) => {
      const meta = CATEGORY_META[k];
      const amount = Number(state.profile[k]) || 0;
      return `
        <div class="ledger-row">
          <div class="ledger-icon gold"><svg width="18" height="18"><use href="#${meta.icon}"/></svg></div>
          <div class="ledger-main"><div class="ledger-title">${escapeHTML(meta.label)}</div></div>
          <div class="ledger-amount">${fmtMoney(amount, currency, { compact: true })}</div>
        </div>`;
    }).join("");
  }

  function renderPlanView() {
    const budget = computeBudget(state);
    const currency = state.profile.currency;
    const p = state.profile;

    el.planCycleSub.textContent = `Cycle: ${budget.cycle.label} (${budget.daysLeft} of ${budget.cycle.totalDays} days left)`;
    el.planPaceBadge.textContent = p.paceMode === "smart" ? "Smart Pace On" : "Spread All";
    el.planWeekendDays.value = p.weekendDays || "sat-sun";
    el.planWeekendBoost.value = String(p.weekendMultiplier || 1.5);
    el.planPaceMode.value = p.paceMode || "smart";

    const tp = budget.todayPlan;
    if (!state.onboarded || !tp) {
      el.todayPlanDate.textContent = "Not set up yet";
      el.todayPlanAllowance.textContent = "—";
      el.todayPlanSpent.textContent = "—";
      el.todayPlanLeft.textContent = "—";
      el.todaySplitList.innerHTML = "";
      el.dailyPlanList.innerHTML = `<div class="ledger-empty">Finish setup to generate your weekday &amp; weekend daily plan.</div>`;
      return;
    }

    const mult = Number(p.weekendMultiplier) || 1;
    el.todayPlanDate.textContent = `${tp.date.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })} · ${tp.isWeekend ? `Weekend${mult > 1 ? ` (+${Math.round((mult - 1) * 100)}%)` : ""}` : "Weekday"}`;
    el.todayPlanAllowance.textContent = fmtMoney(tp.target, currency, { compact: true });
    el.todayPlanSpent.textContent = fmtMoney(tp.spent, currency, { compact: true });
    el.todayPlanLeft.textContent = fmtMoney(Math.max(0, tp.remaining), currency, { compact: true });

    const weights = getVariableWeights(p.situation);
    el.todaySplitList.innerHTML = VARIABLE_KEYS.map((k) => {
      const share = Math.round(tp.target * weights[k]);
      return `<div class="today-split-chip"><span>${CHART_SHORT_LABEL[k]}</span><strong>${fmtMoney(share, currency, { compact: true })}</strong></div>`;
    }).join("");

    const filter = el.planFilter.value || "remaining";
    const rows = budget.dailySchedule.filter((d) => {
      if (filter === "remaining") return !d.isPast;
      if (filter === "weekends") return d.isWeekend;
      return true;
    });

    if (rows.length === 0) {
      el.dailyPlanList.innerHTML = `<div class="ledger-empty">No days match this filter.</div>`;
      return;
    }

    el.dailyPlanList.innerHTML = rows.map((d) => {
      const dayLabel = d.date.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
      const badges = [];
      if (d.isToday) badges.push(`<span class="badge badge-paid">Today</span>`);
      if (d.isWeekend) badges.push(`<span class="badge badge-weekend">Weekend</span>`);
      if (d.extraAmount !== 0 || d.note) badges.push(`<span class="badge badge-mandatory">Custom</span>`);
      const subParts = [];
      if (d.spent > 0) subParts.push(`Spent ${fmtMoney(d.spent, currency, { compact: true })}`);
      if (d.note) subParts.push(escapeHTML(d.note));
      const diffText = d.isPast
        ? (d.remaining >= 0 ? `Saved ${fmtMoney(d.remaining, currency, { compact: true })}` : `Over ${fmtMoney(Math.abs(d.remaining), currency, { compact: true })}`)
        : (d.isToday ? `${fmtMoney(Math.max(0, d.remaining), currency, { compact: true })} left` : "Target");

      return `
        <div class="ledger-row clickable${d.isToday ? " today-highlight" : ""}" data-plan-date="${d.iso}">
          <div class="ledger-icon ${d.isWeekend ? "gold" : ""}"><svg width="17" height="17"><use href="#icon-calendar"/></svg></div>
          <div class="ledger-main">
            <div class="ledger-title">${dayLabel} ${badges.join(" ")}</div>
            <div class="ledger-subtitle">${subParts.length ? subParts.join(" · ") : (d.isWeekend ? "Higher weekend allowance" : "Standard weekday pace")}</div>
          </div>
          <div style="text-align:right">
            <div class="ledger-amount">${fmtMoney(d.target, currency, { compact: true })}</div>
            <div class="ledger-subtitle">${diffText}</div>
          </div>
        </div>`;
    }).join("");
  }

  function renderBillStrip() {
    const list = getBillsWithStatus(state);
    const order = { overdue: 0, "due-soon": 1, upcoming: 2, paid: 3 };
    list.sort((a, b) => (order[a.status] - order[b.status]) || (a.dueDay - b.dueDay));
    el.billStrip.innerHTML = list.map((b) => `
      <button type="button" class="bill-chip" data-bill-chip="${b.id}">
        <div class="bill-chip-name">${escapeHTML(b.name)}</div>
        <div class="bill-chip-day">Due day ${b.dueDay}</div>
        <span class="badge badge-${b.status}">${statusLabel(b.status)}</span>
      </button>
    `).join("");
    el.billStrip.querySelectorAll("[data-bill-chip]").forEach((btn) => {
      btn.addEventListener("click", () => openBillsModal());
    });
  }

  function statusLabel(s) {
    return { paid: "Paid", "due-soon": "Due soon", overdue: "Overdue", upcoming: "Upcoming" }[s] || s;
  }
  function statusIconClass(s) {
    return { paid: "green", "due-soon": "gold", overdue: "coral", upcoming: "" }[s] || "";
  }

  function renderLog() {
    const currency = state.profile.currency;
    el.logMonthLabel.textContent = monthLabel(logMonthCursor);
    const mk = monthKey(logMonthCursor);

    const filtered = state.transactions
      .filter((t) => t.date && t.date.slice(0, 7) === mk)
      .filter((t) => logCategoryFilter === "all" || t.category === logCategoryFilter)
      .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));

    const total = filtered.reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
    el.logSummary.innerHTML = `<span>Logged: <strong>${fmtMoney(total, currency, { compact: true })}</strong></span><span>${filtered.length} ${filtered.length === 1 ? "entry" : "entries"}</span>`;

    if (filtered.length === 0) {
      el.txnList.innerHTML = "";
      el.txnEmpty.hidden = false;
      return;
    }
    el.txnEmpty.hidden = true;

    let html = "";
    let lastDate = null;
    filtered.forEach((t) => {
      if (t.date !== lastDate) {
        html += `<div class="ledger-group-header">${dayGroupLabel(t.date)}</div>`;
        lastDate = t.date;
      }
      const meta = CATEGORY_META[t.category] || CATEGORY_META.other;
      html += `
        <div class="ledger-row clickable" data-txn-id="${t.id}">
          <div class="ledger-icon${meta.group === "fixed" ? " gold" : ""}"><svg width="18" height="18"><use href="#${meta.icon}"/></svg></div>
          <div class="ledger-main">
            <div class="ledger-title">${escapeHTML(t.item)}</div>
            <div class="ledger-subtitle">${escapeHTML(meta.label)}</div>
          </div>
          <div class="ledger-amount negative">-${fmtMoney(t.amount, currency, { compact: true })}</div>
        </div>`;
    });
    el.txnList.innerHTML = html;
  }

  function renderChecklist() {
    const currency = state.profile.currency;
    const situationLabel = { single: "single", couple: "couple", family: "family with kids" }[state.profile.situation] || "household";
    const tierLabel = { low: "low-cost", medium: "medium-cost", high: "high-cost" }[state.profile.cityTier] || "your";
    el.checklistSub.textContent = state.onboarded
      ? `All mandatory & optional items for ${situationLabel} · ${tierLabel} city`
      : "Finish setup to generate full monthly items";

    const totals = computeItemsTotals(state);
    const salary = Number(state.profile.salary) || 0;
    const savings = Number(state.profile.savings) || 0;
    el.itemsMandatoryTotal.textContent = fmtMoney(totals.mandatory, currency, { compact: true });
    el.itemsOptionalTotal.textContent = fmtMoney(totals.optional, currency, { compact: true });
    el.itemsCombinedTotal.textContent = fmtMoney(totals.total, currency, { compact: true });

    if (!state.onboarded) {
      el.itemsPlanStatus.textContent = "Complete setup to compare items against your salary.";
    } else {
      const spendable = Math.max(0, salary - savings);
      const diff = spendable - totals.total;
      if (diff >= 0) {
        el.itemsPlanStatus.innerHTML = `<span style="color:var(--green-text)">Within budget:</span> ${fmtMoney(diff, currency, { compact: true })} buffer left after savings &amp; all active items.`;
      } else {
        el.itemsPlanStatus.innerHTML = `<span style="color:var(--coral-text)">Over spendable income by ${fmtMoney(Math.abs(diff), currency, { compact: true })}:</span> toggle off optional items or trim estimates.`;
      }
    }

    const groups = {};
    ITEM_GROUPS.forEach((g) => (groups[g.name] = []));
    state.checklist.forEach((item) => {
      if (itemsFilter === "mandatory" && item.priority === "optional") return;
      if (itemsFilter === "optional" && item.priority !== "optional") return;
      if (itemsFilter === "unchecked" && item.checked) return;
      const gName = groups[item.group] ? item.group : "Lifestyle & Optional";
      groups[gName].push(item);
    });

    const colorCycle = ["--indigo", "--teal", "--indigo-strong", "--green-fill", "--gold-fill", "--coral-fill", "--gold-text"];
    let html = "";
    Object.keys(groups).forEach((cat, i) => {
      const items = groups[cat];
      if (items.length === 0) return;
      const groupSum = items.filter((it) => it.included !== false).reduce((a, it) => a + (Number(it.estimatedCost) || 0), 0);
      html += `<div class="checklist-group">
        <div class="checklist-group-head" style="border-left-color:${cssVar(colorCycle[i % colorCycle.length])}">
          <span>${escapeHTML(cat)} <span class="muted small">(${items.filter((it) => it.checked).length}/${items.length})</span></span>
          <span class="tabular small">${fmtMoney(groupSum, currency, { compact: true })}</span>
        </div>`;
      items.forEach((it) => {
        const prioBadge = it.priority === "optional"
          ? `<span class="badge badge-optional">Optional</span>`
          : `<span class="badge badge-mandatory">Mandatory</span>`;
        html += `
          <div class="checklist-item${it.checked ? " checked" : ""}${it.included === false ? " excluded" : ""}">
            <input type="checkbox" data-check-id="${it.id}" ${it.checked ? "checked" : ""} id="chk-${it.id}">
            <label class="checklist-item-main" for="chk-${it.id}">
              <span class="checklist-item-name">${escapeHTML(it.name)}</span>
              <span class="item-meta-row">${prioBadge}<span class="muted small">${escapeHTML(it.frequency)}</span>${it.included === false ? '<span class="muted small">· Excluded</span>' : ""}</span>
            </label>
            <div class="item-actions-col">
              <button type="button" class="item-cost-pill" data-edit-item="${it.id}" title="Tap to edit item or cost">${fmtMoney(it.estimatedCost, currency, { compact: true })}</button>
              <button type="button" class="mini-btn" data-log-item="${it.id}" title="Log expense now">Log</button>
            </div>
          </div>`;
      });
      html += `</div>`;
    });

    if (!html) html = `<p class="empty-state">No items match this filter. Use the form above to manually add any item.</p>`;
    el.checklistGroups.innerHTML = html;
  }

  function renderAIPlan() {
    const budget = computeBudget(state);
    const health = computeHealth(state, budget);
    el.healthBadge.textContent = state.onboarded ? `${health.label} · ${health.score}` : "Not set up";
    el.healthBadge.className = "health-badge " + (health.cls || "");
    el.healthSummary.textContent = state.onboarded ? summarizeHealth(budget, health) : "Finish setup in Settings to get your first read-out.";

    const insights = buildInsights(state, budget);
    if (!state.onboarded) {
      el.insightList.innerHTML = `<div class="ledger-empty">Finish setup to get personalized insights.</div>`;
    } else {
      el.insightList.innerHTML = insights.map((ins) => `
        <div class="ledger-row">
          <div class="ledger-icon ${ins.tone === "bad" ? "coral" : ins.tone === "caution" ? "gold" : "green"}"><svg width="18" height="18"><use href="#${ins.icon}"/></svg></div>
          <div class="ledger-main"><div class="ledger-title">${escapeHTML(ins.title)}</div><div class="ledger-subtitle">${escapeHTML(ins.body)}</div></div>
        </div>`).join("");
    }

    const cfg = state.aiConfig || DEFAULT_AI_CONFIG;
    const hasKey = !!(localStorage.getItem(AI_KEY_STORAGE) || "").trim();
    el.aiActiveStatus.textContent = hasKey
      ? `Active AI: ${capitalize(cfg.provider)} · ${cfg.model}${cfg.provider === "gemini" ? ` · Thinking: ${cfg.thinkingLevel}` : ""}`
      : "No API key set yet — tap API & Model Settings to connect Gemini (3.8 Flash Thinking), OpenAI, Groq, or OpenRouter.";

    if (state.aiLastResult && state.aiLastResult.thoughts) {
      el.aiThoughtsWrap.hidden = false;
      el.aiThoughtsOutput.textContent = state.aiLastResult.thoughts;
    } else {
      el.aiThoughtsWrap.hidden = true;
    }

    if (state.aiLastResult && state.aiLastResult.text) {
      el.aiPlanOutput.hidden = false;
      el.aiPlanOutput.textContent = state.aiLastResult.text;
    } else {
      el.aiPlanOutput.hidden = true;
    }

    el.btnApplyAiPlan.hidden = !(state.aiLastResult && state.aiLastResult.actions);
  }

  /* ======================= 7. CHARTS ======================= */

  function setupCanvas(canvas, cssHeight) {
    const dpr = window.devicePixelRatio || 1;
    const cssWidth = canvas.parentElement.clientWidth || canvas.clientWidth || 300;
    canvas.width = Math.round(cssWidth * dpr);
    canvas.height = Math.round(cssHeight * dpr);
    canvas.style.width = cssWidth + "px";
    canvas.style.height = cssHeight + "px";
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, width: cssWidth, height: cssHeight };
  }

  function drawBudgetActualChart() {
    const canvas = el.chartBudgetActual;
    if (!canvas || canvas.closest(".view").hidden) return;
    const { ctx, width, height } = setupCanvas(canvas, 220);
    ctx.clearRect(0, 0, width, height);

    const budget = computeBudget(state);
    const keys = [...FIXED_KEYS, ...VARIABLE_KEYS];
    const budgetVals = keys.map((k) => (FIXED_KEYS.includes(k) ? Number(state.profile[k]) || 0 : budget.categoryBudgets[k] || 0));
    const actualVals = keys.map((k) => budget.spentByCategory[k] || 0);
    const maxVal = Math.max(1, ...budgetVals, ...actualVals);

    const padding = { top: 22, right: 8, bottom: 48, left: 8 };
    const chartW = width - padding.left - padding.right;
    const chartH = height - padding.top - padding.bottom;
    const groupW = chartW / keys.length;
    const barW = Math.min(13, groupW * 0.26);

    const ink = cssVar("--ink-soft");
    const teal = cssVar("--teal");
    const coral = cssVar("--coral-fill");
    const hairline = cssVar("--hairline");
    const fontFamily = getComputedStyle(document.body).fontFamily;

    ctx.strokeStyle = hairline;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padding.left, padding.top + chartH + 0.5);
    ctx.lineTo(padding.left + chartW, padding.top + chartH + 0.5);
    ctx.stroke();

    keys.forEach((k, i) => {
      const cx = padding.left + groupW * i + groupW / 2;
      const bH = (budgetVals[i] / maxVal) * chartH;
      const aH = (actualVals[i] / maxVal) * chartH;

      ctx.strokeStyle = teal;
      ctx.lineWidth = 1.4;
      ctx.strokeRect(cx - barW - 2, padding.top + chartH - bH + 0.5, barW, Math.max(0, bH - 1));

      ctx.fillStyle = actualVals[i] > budgetVals[i] && budgetVals[i] > 0 ? coral : teal;
      ctx.globalAlpha = 0.9;
      ctx.fillRect(cx + 2, padding.top + chartH - aH, barW, aH);
      ctx.globalAlpha = 1;

      ctx.save();
      ctx.translate(cx, padding.top + chartH + 6);
      ctx.rotate(-Math.PI / 4);
      ctx.fillStyle = ink;
      ctx.font = "10px " + fontFamily;
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillText(CHART_SHORT_LABEL[k] || capitalize(k), 0, 0);
      ctx.restore();
    });

    const legendY = 12;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.font = "10px " + fontFamily;
    ctx.strokeStyle = teal;
    ctx.lineWidth = 1.4;
    ctx.strokeRect(padding.left, legendY - 5, 10, 10);
    ctx.fillStyle = ink;
    ctx.fillText("Budget", padding.left + 15, legendY);
    const actualLegendX = padding.left + 70;
    ctx.fillStyle = teal;
    ctx.fillRect(actualLegendX, legendY - 5, 10, 10);
    ctx.fillStyle = ink;
    ctx.fillText("Actual", actualLegendX + 15, legendY);
  }

  function drawDistributionChart() {
    const canvas = el.chartDistribution;
    if (!canvas || canvas.closest(".view").hidden) return;
    const size = 140;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    canvas.style.width = size + "px";
    canvas.style.height = size + "px";
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);

    const budget = computeBudget(state);
    const data = ALL_CATEGORY_KEYS.map((k) => ({ key: k, val: budget.spentByCategory[k] || 0 })).filter((d) => d.val > 0);
    el.chartDistributionLegend.innerHTML = "";

    if (data.length === 0) {
      ctx.fillStyle = cssVar("--surface-sunken");
      ctx.beginPath();
      ctx.arc(size / 2, size / 2, size / 2 - 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = cssVar("--ink-soft");
      ctx.font = "12px " + getComputedStyle(document.body).fontFamily;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("No spending yet", size / 2, size / 2);
      return;
    }

    const colorVarMap = {
      groceries: "--teal", commute: "--indigo", household: "--gold-fill", health: "--coral-fill", lifestyle: "--indigo-strong",
      rent: "--indigo-strong", utilities: "--gold-text", education: "--green-fill", savings: "--green-text", other: "--ink-soft",
    };
    const colors = {};
    data.forEach((d) => (colors[d.key] = cssVar(colorVarMap[d.key] || "--ink-soft")));

    const total = data.reduce((a, d) => a + d.val, 0);
    const r = size / 2 - 4;
    const inner = r * 0.56;
    let angle = -Math.PI / 2;
    data.forEach((d) => {
      const slice = (d.val / total) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(size / 2, size / 2);
      ctx.arc(size / 2, size / 2, r, angle, angle + slice);
      ctx.closePath();
      ctx.fillStyle = colors[d.key];
      ctx.fill();
      angle += slice;
    });
    ctx.globalCompositeOperation = "destination-out";
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, inner, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = "source-over";

    data.sort((a, b) => b.val - a.val).forEach((d) => {
      const li = document.createElement("li");
      const dot = document.createElement("span");
      dot.className = "legend-dot";
      dot.style.background = colors[d.key];
      const label = document.createElement("span");
      label.textContent = CATEGORY_META[d.key].label;
      const amt = document.createElement("span");
      amt.className = "legend-amount";
      amt.textContent = fmtMoney(d.val, state.profile.currency, { compact: true });
      li.append(dot, label, amt);
      el.chartDistributionLegend.appendChild(li);
    });
  }

  /* ======================= 8. WIZARD ======================= */

  let wizardStep = 1;
  const TOTAL_WIZARD_STEPS = 4;

  function openWizard() {
    wizardStep = 1;
    prefillWizardFromProfile();
    updateWizardStepUI();
    updateWizardCyclePreview();
    el.wizardCloseBtn.hidden = !state.onboarded;
    showOverlay(el.wizard);
  }

  function prefillWizardFromProfile() {
    const p = state.profile;
    el.wCurrency.value = p.currency;
    el.wSalary.value = p.salary || "";
    document.querySelectorAll('input[name="w-cyclemode"]').forEach((r) => (r.checked = r.value === (p.cycleMode || "payday")));
    el.wPayday.value = p.cycleStartDay || new Date().getDate();
    el.wPriorSpent.value = p.priorSpent || "";
    document.querySelectorAll('input[name="w-situation"]').forEach((r) => (r.checked = r.value === p.situation));
    document.querySelectorAll('input[name="w-citytier"]').forEach((r) => (r.checked = r.value === p.cityTier));
    el.wWeekendBoost.value = String(p.weekendMultiplier || 1.5);
    el.wRent.value = p.rent || "";
    el.wUtilities.value = p.utilities || "";
    el.wEducation.value = p.education || "";
    el.wSavings.value = p.savings || "";
  }

  function updateWizardCyclePreview() {
    const mode = (document.querySelector('input[name="w-cyclemode"]:checked') || {}).value || "payday";
    el.wPaydayWrap.hidden = mode === "calendar";
    const day = clamp(Number(el.wPayday.value) || new Date().getDate(), 1, 31);
    const win = getBudgetCycleWindow(new Date(), mode, day);
    el.wCyclePreview.textContent = mode === "payday"
      ? `Cycle: ${win.label} (${win.daysLeft} of ${win.totalDays} days remaining)`
      : `Calendar month: ${win.label} (${win.daysLeft} days left · Smart Pace protects unspent surplus)`;
  }

  function updateWizardStepUI() {
    document.querySelectorAll(".wizard-step").forEach((step) => (step.hidden = Number(step.dataset.step) !== wizardStep));
    document.querySelectorAll("#wizard-dots .dot").forEach((d, i) => d.classList.toggle("active", i === wizardStep - 1));
    el.wizardBackBtn.hidden = wizardStep === 1;
    el.wizardNextBtn.hidden = wizardStep === TOTAL_WIZARD_STEPS;
    el.wizardFinishBtn.hidden = wizardStep !== TOTAL_WIZARD_STEPS;
    clearWizardError();
    if (wizardStep === TOTAL_WIZARD_STEPS) renderWizardReview();
  }

  function clearWizardError() {
    document.querySelectorAll(".field-error").forEach((e) => {
      e.hidden = true;
      e.textContent = "";
    });
  }
  function showWizardError(errId, msg) {
    const e = $(errId);
    e.textContent = msg;
    e.hidden = false;
  }

  function validateWizardStep(step) {
    clearWizardError();
    if (step === 1) {
      const salary = Number(el.wSalary.value);
      if (!el.wSalary.value || isNaN(salary) || salary <= 0) {
        showWizardError("err-step1", "Enter your monthly net salary.");
        return false;
      }
    }
    if (step === 2) {
      const situation = document.querySelector('input[name="w-situation"]:checked');
      const tier = document.querySelector('input[name="w-citytier"]:checked');
      if (!situation || !tier) {
        showWizardError("err-step2", "Pick both your living situation and city cost tier.");
        return false;
      }
    }
    if (step === 3) {
      const vals = [el.wRent.value, el.wUtilities.value, el.wEducation.value, el.wSavings.value];
      if (vals.some((v) => v !== "" && Number(v) < 0)) {
        showWizardError("err-step3", "Amounts can't be negative.");
        return false;
      }
    }
    return true;
  }

  function renderWizardReview() {
    const salary = Number(el.wSalary.value) || 0;
    const rent = Number(el.wRent.value) || 0;
    const utilities = Number(el.wUtilities.value) || 0;
    const education = Number(el.wEducation.value) || 0;
    const savings = Number(el.wSavings.value) || 0;
    const currency = el.wCurrency.value;
    const cycleMode = (document.querySelector('input[name="w-cyclemode"]:checked') || {}).value || "payday";
    const cycleStartDay = clamp(Number(el.wPayday.value) || new Date().getDate(), 1, 31);
    const weekendMult = Number(el.wWeekendBoost.value) || 1.5;

    const previewState = migrateState(state);
    previewState.profile.salary = salary;
    previewState.profile.rent = rent;
    previewState.profile.utilities = utilities;
    previewState.profile.education = education;
    previewState.profile.savings = savings;
    previewState.profile.cycleMode = cycleMode;
    previewState.profile.cycleStartDay = cycleStartDay;
    previewState.profile.weekendMultiplier = weekendMult;
    previewState.profile.priorSpent = Math.max(0, Number(el.wPriorSpent.value) || 0);
    const sim = computeBudget(previewState);

    const rows = [
      ["Monthly salary", salary],
      ["Rent & maintenance", -rent],
      ["Utility bills", -utilities],
      ["Education", -education],
      ["Savings", -savings],
    ];
    let html = rows.map(([label, val]) => `
      <div class="ledger-row">
        <div class="ledger-main"><div class="ledger-title">${escapeHTML(label)}</div></div>
        <div class="ledger-amount ${val < 0 ? "negative" : "positive"}">${val < 0 ? "-" : ""}${fmtMoney(Math.abs(val), currency, { compact: true })}</div>
      </div>`).join("");
    html += `
      <div class="ledger-row">
        <div class="ledger-main"><div class="ledger-title">Remaining variable pool</div><div class="ledger-subtitle">Cycle: ${sim.cycle.label} (${sim.daysLeft} days left)</div></div>
        <div class="ledger-amount ${sim.disposablePool < 0 ? "negative" : "positive"}">${fmtMoney(sim.disposablePool, currency, { compact: true })}</div>
      </div>
      <div class="ledger-row">
        <div class="ledger-main"><div class="ledger-title">Daily plan pace</div><div class="ledger-subtitle">Weekends boosted ${weekendMult}&times;</div></div>
        <div class="ledger-amount">${fmtMoney(sim.weekdayTypical, currency, { compact: true })} / ${fmtMoney(sim.weekendTypical, currency, { compact: true })}</div>
      </div>`;
    if (sim.disposablePool < 0) {
      html += `<div class="ledger-row"><div class="ledger-main"><div class="ledger-subtitle" style="color:var(--coral-text)">Fixed commitments exceed your salary. Consider lowering savings or revisiting rent.</div></div></div>`;
    }
    el.wizardReview.innerHTML = html;
  }

  function finishWizard() {
    if (!validateWizardStep(3)) {
      wizardStep = 3;
      updateWizardStepUI();
      return;
    }
    state.profile.currency = el.wCurrency.value;
    state.profile.salary = Number(el.wSalary.value) || 0;
    state.profile.cycleMode = (document.querySelector('input[name="w-cyclemode"]:checked') || {}).value || "payday";
    state.profile.cycleStartDay = clamp(Number(el.wPayday.value) || new Date().getDate(), 1, 31);
    state.profile.priorSpent = Math.max(0, Number(el.wPriorSpent.value) || 0);
    state.profile.situation = (document.querySelector('input[name="w-situation"]:checked') || {}).value || "single";
    state.profile.cityTier = (document.querySelector('input[name="w-citytier"]:checked') || {}).value || "medium";
    state.profile.weekendMultiplier = Number(el.wWeekendBoost.value) || 1.5;
    state.profile.rent = Number(el.wRent.value) || 0;
    state.profile.utilities = Number(el.wUtilities.value) || 0;
    state.profile.education = Number(el.wEducation.value) || 0;
    state.profile.savings = Number(el.wSavings.value) || 0;

    const wasOnboarded = state.onboarded;
    state.onboarded = true;

    const newChecklistKey = `${state.profile.situation}-${state.profile.cityTier}`;
    if (!state.checklist.length || state.checklistGeneratedFor !== newChecklistKey) {
      regenerateChecklist(true);
    }

    saveState();
    hideOverlay(el.wizard);
    renderAll();
    toast(wasOnboarded ? "Budget setup updated." : "You're all set! Daily plan & full items ready.");
  }

  /* ======================= 9. EVENT WIRING ======================= */

  function showOverlay(overlay) { overlay.hidden = false; }
  function hideOverlay(overlay) { overlay.hidden = true; }

  function toast(msg, ms) {
    el.toast.textContent = msg;
    el.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.toast.hidden = true; }, ms || 2800);
  }

  function confirmDialog(title, body) {
    return new Promise((resolve) => {
      el.confirmTitle.textContent = title;
      el.confirmBody.textContent = body;
      showOverlay(el.modalConfirm);
      function cleanup() {
        hideOverlay(el.modalConfirm);
        el.confirmOk.removeEventListener("click", onOk);
        el.confirmCancel.removeEventListener("click", onCancel);
      }
      function onOk() { cleanup(); resolve(true); }
      function onCancel() { cleanup(); resolve(false); }
      el.confirmOk.addEventListener("click", onOk);
      el.confirmCancel.addEventListener("click", onCancel);
    });
  }

  function populateCategorySelect(selectEl, includeAll) {
    selectEl.innerHTML = "";
    if (includeAll) {
      const o = document.createElement("option");
      o.value = "all";
      o.textContent = "All categories";
      selectEl.appendChild(o);
    }
    ALL_CATEGORY_KEYS.forEach((k) => {
      const o = document.createElement("option");
      o.value = k;
      o.textContent = CATEGORY_META[k].label;
      selectEl.appendChild(o);
    });
  }

  function populateItemGroupSelect(selectEl) {
    selectEl.innerHTML = "";
    ITEM_GROUPS.forEach((g) => {
      const o = document.createElement("option");
      o.value = g.name;
      o.textContent = g.name;
      selectEl.appendChild(o);
    });
  }

  function openBillsModal() {
    renderBillsEditList();
    showOverlay(el.modalBills);
  }

  function renderBillsEditList() {
    const list = getBillsWithStatus(state);
    el.billsEditList.innerHTML = list.map((b) => `
      <div class="ledger-row">
        <div class="ledger-icon ${statusIconClass(b.status)}"><svg width="18" height="18"><use href="#${(CATEGORY_META[b.category] || CATEGORY_META.other).icon}"/></svg></div>
        <div class="ledger-main">
          <div class="ledger-title">${escapeHTML(b.name)}</div>
          <div class="ledger-subtitle">Due day ${b.dueDay} · <span class="badge badge-${b.status}">${statusLabel(b.status)}</span></div>
        </div>
        <div style="display:flex;flex-direction:column;gap:.35rem;align-items:flex-end;">
          <input type="number" min="1" max="31" value="${b.dueDay}" data-bill-day="${b.id}" style="width:4.2rem;padding:.35rem;border-radius:8px;border:1px solid var(--hairline);background:var(--bg);color:var(--ink);text-align:center;">
          <button type="button" class="link-btn" data-bill-toggle="${b.id}">${b.paid ? "Mark unpaid" : "Mark paid"}</button>
        </div>
      </div>`).join("");

    el.billsEditList.querySelectorAll("[data-bill-day]").forEach((inp) => {
      inp.addEventListener("change", () => {
        const bill = state.bills.find((x) => x.id === inp.dataset.billDay);
        if (bill) {
          bill.dueDay = clamp(Number(inp.value) || 1, 1, 31);
          saveState();
          renderDashboard();
        }
      });
    });
    el.billsEditList.querySelectorAll("[data-bill-toggle]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const bill = state.bills.find((x) => x.id === btn.dataset.billToggle);
        if (!bill) return;
        const curKey = monthKey(new Date());
        bill.paidMonth = bill.paidMonth === curKey ? null : curKey;
        saveState();
        renderBillsEditList();
        renderDashboard();
        renderAIPlan();
      });
    });
  }

  function openDayOverrideModal(iso) {
    const ov = (state.dayOverrides && state.dayOverrides[iso]) || { extraAmount: 0, note: "" };
    el.doDate.value = iso;
    el.doDateLabel.textContent = parseISO(iso).toLocaleDateString(undefined, { weekday: "long", year: "numeric", month: "long", day: "numeric" });
    el.doExtra.value = ov.extraAmount || "";
    el.doNote.value = ov.note || "";
    showOverlay(el.modalDayOverride);
  }

  function openItemEditModal(id) {
    const it = state.checklist.find((x) => x.id === id);
    if (!it) return;
    el.ieId.value = it.id;
    el.ieName.value = it.name;
    el.ieGroup.value = it.group;
    el.iePriority.value = it.priority;
    el.ieFrequency.value = it.frequency;
    el.ieCost.value = it.estimatedCost;
    el.ieIncluded.checked = it.included !== false;
    showOverlay(el.modalItemEdit);
  }

  function openTxnEdit(id) {
    const t = state.transactions.find((x) => x.id === id);
    if (!t) return;
    el.teId.value = t.id;
    el.teItem.value = t.item;
    el.teAmount.value = t.amount;
    el.teCategory.value = t.category;
    el.teDate.value = t.date;
    showOverlay(el.modalTxn);
  }

  function exportJSONBackup() {
    downloadBlob(JSON.stringify(state, null, 2), `smartcity-budget-backup-${todayISO()}.json`, "application/json");
  }
  function csvEscape(s) {
    const str = String(s);
    if (/[",\n]/.test(str)) return '"' + str.replace(/"/g, '""') + '"';
    return str;
  }
  function exportCSVTransactions() {
    const header = ["Date", "Item", "Category", "Amount", "Currency"];
    const rows = state.transactions
      .slice()
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((t) => [t.date, csvEscape(t.item), (CATEGORY_META[t.category] || CATEGORY_META.other).label, t.amount, state.profile.currency]);
    downloadBlob([header, ...rows].map((r) => r.join(",")).join("\n"), `smartcity-transactions-${todayISO()}.csv`, "text/csv");
  }
  function downloadBlob(content, filename, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  function syncAIModalFields() {
    const cfg = state.aiConfig || DEFAULT_AI_CONFIG;
    el.aiProvider.value = cfg.provider || "gemini";
    el.aiModel.value = cfg.model || PROVIDER_DEFAULT_MODELS[el.aiProvider.value] || "gemini-3.8-flash";
    el.aiThinkingLevel.value = cfg.thinkingLevel || "HIGH";
    el.aiEndpoint.value = cfg.endpoint || "";
    el.aiKey.value = localStorage.getItem(AI_KEY_STORAGE) || "";
    el.aiEndpointWrap.hidden = el.aiProvider.value !== "custom";
    el.aiThinkingWrap.hidden = el.aiProvider.value !== "gemini";
  }

  function wireEvents() {
    document.querySelectorAll(".nav-btn").forEach((btn) => {
      btn.addEventListener("click", () => switchView(btn.dataset.view));
    });
    el.btnOpenDailyPlan.addEventListener("click", () => switchView("plan"));

    el.btnTheme.addEventListener("click", toggleThemeQuick);
    el.btnSettings.addEventListener("click", () => {
      syncSettingsPanel();
      showOverlay(el.sheetSettings);
    });
    el.btnInstall.addEventListener("click", async () => {
      if (!deferredInstallPrompt) return;
      el.btnInstall.hidden = true;
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
    });

    el.wizardNextBtn.addEventListener("click", () => {
      if (!validateWizardStep(wizardStep)) return;
      wizardStep = Math.min(TOTAL_WIZARD_STEPS, wizardStep + 1);
      updateWizardStepUI();
    });
    el.wizardBackBtn.addEventListener("click", () => {
      wizardStep = Math.max(1, wizardStep - 1);
      updateWizardStepUI();
    });
    el.wizardFinishBtn.addEventListener("click", finishWizard);
    el.wizardCloseBtn.addEventListener("click", () => { if (state.onboarded) hideOverlay(el.wizard); });
    document.querySelectorAll('input[name="w-cyclemode"]').forEach((r) => r.addEventListener("change", updateWizardCyclePreview));
    el.wPayday.addEventListener("input", updateWizardCyclePreview);
    el.btnUseTodayPayday.addEventListener("click", () => {
      const radio = document.querySelector('input[name="w-cyclemode"][value="payday"]');
      if (radio) radio.checked = true;
      el.wPayday.value = new Date().getDate();
      updateWizardCyclePreview();
    });

    el.btnSmartAllocate.addEventListener("click", () => {
      const salary = Number(el.wSalary.value) || 0;
      if (salary <= 0) { toast("Enter your salary first."); return; }
      const situation = (document.querySelector('input[name="w-situation"]:checked') || {}).value || "single";
      const tier = (document.querySelector('input[name="w-citytier"]:checked') || {}).value || "medium";
      const sugg = smartAllocate(salary, situation, tier);
      el.wRent.value = sugg.rent;
      el.wUtilities.value = sugg.utilities;
      el.wEducation.value = sugg.education;
      el.wSavings.value = sugg.savings;
      toast("Suggested split applied — adjust anything you like.");
    });
    el.wizardForm.addEventListener("submit", (e) => e.preventDefault());

    el.planWeekendDays.addEventListener("change", () => {
      state.profile.weekendDays = el.planWeekendDays.value;
      saveState();
      renderDashboard();
      renderPlanView();
    });
    el.planWeekendBoost.addEventListener("change", () => {
      state.profile.weekendMultiplier = Number(el.planWeekendBoost.value) || 1.5;
      saveState();
      renderDashboard();
      renderPlanView();
    });
    el.planPaceMode.addEventListener("change", () => {
      state.profile.paceMode = el.planPaceMode.value;
      saveState();
      renderDashboard();
      renderPlanView();
      renderAIPlan();
    });
    el.planFilter.addEventListener("change", renderPlanView);
    el.dailyPlanList.addEventListener("click", (e) => {
      const row = e.target.closest("[data-plan-date]");
      if (row) openDayOverrideModal(row.dataset.planDate);
    });

    el.dayOvClose.addEventListener("click", () => hideOverlay(el.modalDayOverride));
    el.dayOvForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const iso = el.doDate.value;
      const extraAmount = Number(el.doExtra.value) || 0;
      const note = el.doNote.value.trim();
      if (extraAmount === 0 && !note) delete state.dayOverrides[iso];
      else state.dayOverrides[iso] = { extraAmount, note };
      saveState();
      hideOverlay(el.modalDayOverride);
      renderDashboard();
      renderPlanView();
      toast("Day budget customized.");
    });
    el.doClear.addEventListener("click", () => {
      delete state.dayOverrides[el.doDate.value];
      saveState();
      hideOverlay(el.modalDayOverride);
      renderDashboard();
      renderPlanView();
      toast("Day reset to standard pace.");
    });

    el.settingsCloseBtn.addEventListener("click", () => hideOverlay(el.sheetSettings));
    el.themeSelect.addEventListener("change", () => {
      state.settings.theme = el.themeSelect.value;
      saveState();
      applyTheme();
    });
    el.btnEditBudget.addEventListener("click", () => { hideOverlay(el.sheetSettings); openWizard(); });
    el.btnSettingsAI.addEventListener("click", () => {
      hideOverlay(el.sheetSettings);
      syncAIModalFields();
      el.aiModalOutput.hidden = true;
      showOverlay(el.modalAI);
    });
    el.btnOpenBackup.addEventListener("click", () => { hideOverlay(el.sheetSettings); showOverlay(el.modalBackup); });
    el.btnResetApp.addEventListener("click", async () => {
      const ok = await confirmDialog("Reset all app data?", "This deletes your budget profile, transactions, bills, and items from this device. This can't be undone.");
      if (!ok) return;
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(AI_KEY_STORAGE);
      state = defaultState();
      hideOverlay(el.sheetSettings);
      renderAll();
      toast("App data reset.");
      openWizard();
    });

    el.btnManageBills.addEventListener("click", openBillsModal);
    el.billsCloseBtn.addEventListener("click", () => hideOverlay(el.modalBills));
    el.billAddForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const name = el.billAddName.value.trim();
      const day = clamp(Number(el.billAddDay.value) || 1, 1, 31);
      if (!name) return;
      state.bills.push({ id: uid(), name, category: "other", dueDay: day, paidMonth: null, custom: true });
      saveState();
      el.billAddName.value = "";
      el.billAddDay.value = "";
      renderBillsEditList();
      renderDashboard();
      toast("Bill added.");
    });

    el.quickAddForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const item = el.qaItem.value.trim();
      const amount = Number(el.qaAmount.value);
      if (!item || !amount || amount <= 0) { toast("Enter an item and an amount greater than zero."); return; }
      const date = el.qaDate.value || todayISO();
      state.transactions.push({ id: uid(), date, item, amount, category: el.qaCategory.value });
      saveState();
      el.qaItem.value = "";
      el.qaAmount.value = "";
      el.qaItem.focus();
      renderDashboard();
      renderPlanView();
      renderLog();
      renderAIPlan();
      toast("Added to daily log.");
    });
    el.presetRow.querySelectorAll(".preset-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        const preset = PRESETS[chip.dataset.preset];
        if (!preset) return;
        el.qaItem.value = preset.item;
        el.qaCategory.value = preset.category;
        el.qaAmount.focus();
      });
    });

    el.logPrevMonth.addEventListener("click", () => {
      logMonthCursor = new Date(logMonthCursor.getFullYear(), logMonthCursor.getMonth() - 1, 1);
      renderLog();
    });
    el.logNextMonth.addEventListener("click", () => {
      logMonthCursor = new Date(logMonthCursor.getFullYear(), logMonthCursor.getMonth() + 1, 1);
      renderLog();
    });
    el.logCategoryFilter.addEventListener("change", () => { logCategoryFilter = el.logCategoryFilter.value; renderLog(); });
    el.txnList.addEventListener("click", (e) => {
      const row = e.target.closest("[data-txn-id]");
      if (row) openTxnEdit(row.dataset.txnId);
    });

    el.txnModalCloseBtn.addEventListener("click", () => hideOverlay(el.modalTxn));
    el.txnEditForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const t = state.transactions.find((x) => x.id === el.teId.value);
      if (!t) return;
      t.item = el.teItem.value.trim() || t.item;
      t.amount = Number(el.teAmount.value) || t.amount;
      t.category = el.teCategory.value;
      t.date = el.teDate.value || t.date;
      saveState();
      hideOverlay(el.modalTxn);
      renderDashboard();
      renderPlanView();
      renderLog();
      renderAIPlan();
      toast("Entry updated.");
    });
    el.teDelete.addEventListener("click", async () => {
      const ok = await confirmDialog("Delete this entry?", "This can't be undone.");
      if (!ok) return;
      state.transactions = state.transactions.filter((x) => x.id !== el.teId.value);
      saveState();
      hideOverlay(el.modalTxn);
      renderDashboard();
      renderPlanView();
      renderLog();
      renderAIPlan();
      toast("Entry deleted.");
    });

    el.itemsFilterTabs.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-item-filter]");
      if (!btn) return;
      itemsFilter = btn.dataset.itemFilter;
      el.itemsFilterTabs.querySelectorAll(".pill-tab").forEach((b) => b.classList.toggle("active", b === btn));
      renderChecklist();
    });

    el.checklistGroups.addEventListener("change", (e) => {
      const cb = e.target.closest("[data-check-id]");
      if (!cb) return;
      const item = state.checklist.find((x) => x.id === cb.dataset.checkId);
      if (item) {
        item.checked = cb.checked;
        saveState();
        renderChecklist();
      }
    });

    el.checklistGroups.addEventListener("click", (e) => {
      const editBtn = e.target.closest("[data-edit-item]");
      if (editBtn) { openItemEditModal(editBtn.dataset.editItem); return; }
      const logBtn = e.target.closest("[data-log-item]");
      if (logBtn) {
        const it = state.checklist.find((x) => x.id === logBtn.dataset.logItem);
        if (!it) return;
        const suggestedAmt = it.frequency === "Daily" ? Math.round((it.estimatedCost || 0) / 30) : (it.frequency === "Weekly" ? Math.round((it.estimatedCost || 0) / 4) : (it.estimatedCost || 0));
        switchView("log");
        el.qaItem.value = it.name;
        el.qaCategory.value = ALL_CATEGORY_KEYS.includes(it.category) ? it.category : "other";
        el.qaAmount.value = suggestedAmt > 0 ? suggestedAmt : "";
        el.qaAmount.focus();
        toast(`Ready to log "${it.name}" — confirm amount and tap Add.`);
      }
    });

    el.btnSyncItems.addEventListener("click", async () => {
      if (!state.onboarded) { toast("Finish setup first."); return; }
      const ok = await confirmDialog("Sync fixed commitments from items?", "Updates Rent, Utilities, and Education in your budget profile to match your active items in those sections.");
      if (!ok) return;
      const sumCat = (cat) => state.checklist.filter((it) => it.included !== false && it.category === cat).reduce((a, it) => a + (Number(it.estimatedCost) || 0), 0);
      state.profile.rent = sumCat("rent");
      state.profile.utilities = sumCat("utilities");
      state.profile.education = sumCat("education");
      saveState();
      renderAll();
      toast("Fixed commitments synced from your item estimates.");
    });

    el.btnRegenerateChecklist.addEventListener("click", async () => {
      const ok = await confirmDialog("Refresh full monthly catalog?", "Refreshes suggested mandatory & optional items for your household and city tier. Custom items and checkmarks are kept.");
      if (!ok) return;
      regenerateChecklist(true);
      renderChecklist();
      toast("Monthly items catalog refreshed.");
    });
    el.btnResetChecks.addEventListener("click", async () => {
      const ok = await confirmDialog("Uncheck all items?", "Use this at the start of a new salary cycle.");
      if (!ok) return;
      state.checklist.forEach((i) => (i.checked = false));
      saveState();
      renderChecklist();
      toast("Items unchecked for the new cycle.");
    });

    el.checklistAddForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const name = el.ciName.value.trim();
      if (!name) return;
      const group = el.ciCategory.value;
      const priority = el.ciPriority.value;
      const frequency = el.ciFrequency.value;
      const estimatedCost = Math.max(0, Number(el.ciCost.value) || 0);
      state.checklist.push({
        id: uid(),
        name,
        group,
        category: categoryForGroup(group),
        priority,
        frequency,
        estimatedCost,
        checked: false,
        included: true,
        custom: true,
      });
      saveState();
      el.ciName.value = "";
      el.ciCost.value = "";
      renderChecklist();
      renderAIPlan();
      toast(`Added "${name}" to ${group}.`);
    });

    el.itemEditClose.addEventListener("click", () => hideOverlay(el.modalItemEdit));
    el.itemEditForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const it = state.checklist.find((x) => x.id === el.ieId.value);
      if (!it) return;
      it.name = el.ieName.value.trim() || it.name;
      it.group = el.ieGroup.value;
      it.category = categoryForGroup(it.group);
      it.priority = el.iePriority.value;
      it.frequency = el.ieFrequency.value;
      it.estimatedCost = Math.max(0, Number(el.ieCost.value) || 0);
      it.included = el.ieIncluded.checked;
      saveState();
      hideOverlay(el.modalItemEdit);
      renderChecklist();
      renderAIPlan();
      toast("Item updated.");
    });
    el.ieDelete.addEventListener("click", async () => {
      const ok = await confirmDialog("Remove this item?", "It will be removed from your monthly items list.");
      if (!ok) return;
      state.checklist = state.checklist.filter((x) => x.id !== el.ieId.value);
      saveState();
      hideOverlay(el.modalItemEdit);
      renderChecklist();
      renderAIPlan();
      toast("Item removed.");
    });

    el.btnOpenAI.addEventListener("click", () => {
      syncAIModalFields();
      el.aiFocus.value = "";
      el.aiModalOutput.hidden = true;
      el.aiModalOutput.className = "ai-result";
      showOverlay(el.modalAI);
    });
    el.aiModalCloseBtn.addEventListener("click", () => hideOverlay(el.modalAI));
    el.aiProvider.addEventListener("change", () => {
      const prov = el.aiProvider.value;
      el.aiEndpointWrap.hidden = prov !== "custom";
      el.aiThinkingWrap.hidden = prov !== "gemini";
      el.aiModel.value = PROVIDER_DEFAULT_MODELS[prov] || "gemini-3.8-flash";
    });
    el.btnSaveAiConfig.addEventListener("click", () => {
      saveAIConfigFromModal();
      hideOverlay(el.modalAI);
      renderAIPlan();
      toast("AI provider & key saved locally.");
    });
    el.btnGenerateAI.addEventListener("click", () => {
      saveAIConfigFromModal();
      runAIWorkflow("full", el.aiFocus.value.trim(), true);
    });
    el.btnAiFullPlan.addEventListener("click", () => runAIWorkflow("full", "", false));
    el.btnAiAuditItems.addEventListener("click", () => runAIWorkflow("audit", "", false));
    el.btnAiWeekendPlan.addEventListener("click", () => runAIWorkflow("weekend", "", false));
    el.aiChatForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const q = el.aiChatInput.value.trim();
      if (!q) return;
      runAIWorkflow("ask", q, false);
    });
    el.btnApplyAiPlan.addEventListener("click", applyAIRecommendations);

    el.btnExportJson.addEventListener("click", () => { exportJSONBackup(); toast("Backup downloaded."); });
    el.btnExportCsv.addEventListener("click", () => {
      if (state.transactions.length === 0) { toast("No transactions to export yet."); return; }
      exportCSVTransactions();
      toast("CSV downloaded.");
    });
    el.backupCloseBtn.addEventListener("click", () => hideOverlay(el.modalBackup));
    el.importFile.addEventListener("change", async () => {
      const file = el.importFile.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        if (!parsed || typeof parsed !== "object" || !parsed.profile || !Array.isArray(parsed.transactions)) {
          throw new Error("That file doesn't look like a SmartCity Budget AI backup.");
        }
        const ok = await confirmDialog("Import this backup?", "This replaces all current data on this device. This can't be undone.");
        if (!ok) { el.importFile.value = ""; return; }
        state = migrateState(parsed);
        saveState();
        renderAll();
        hideOverlay(el.modalBackup);
        toast("Backup imported.");
      } catch (err) {
        toast("Could not import that file: " + err.message);
      }
      el.importFile.value = "";
    });

    document.querySelectorAll(".overlay").forEach((overlay) => {
      overlay.addEventListener("click", (e) => {
        if (e.target !== overlay) return;
        if (overlay.id === "wizard" && !state.onboarded) return;
        if (overlay.id === "modal-confirm") { el.confirmCancel.click(); return; }
        hideOverlay(overlay);
      });
    });
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      const open = document.querySelector(".overlay:not([hidden])");
      if (!open) return;
      if (open.id === "wizard" && !state.onboarded) return;
      if (open.id === "modal-confirm") { el.confirmCancel.click(); return; }
      hideOverlay(open);
    });

    window.addEventListener("resize", debounce(() => {
      if (currentView === "dashboard") {
        drawBudgetActualChart();
        drawDistributionChart();
      }
    }, 200));
  }

  /* ======================= 10. THINKING AI MANAGER ======================= */

  function saveAIConfigFromModal() {
    const key = el.aiKey.value.trim();
    if (key) localStorage.setItem(AI_KEY_STORAGE, key);
    state.aiConfig = {
      provider: el.aiProvider.value || "gemini",
      model: el.aiModel.value.trim() || PROVIDER_DEFAULT_MODELS[el.aiProvider.value] || "gemini-3.8-flash",
      thinkingLevel: el.aiThinkingLevel.value || "HIGH",
      endpoint: el.aiEndpoint.value.trim(),
    };
    saveState();
  }

  function buildAIPrompt(mode, extraText) {
    const p = state.profile;
    const budget = computeBudget(state);
    const items = state.checklist.filter((it) => it.included !== false);
    const mandatoryItems = items.filter((it) => it.priority !== "optional");
    const optionalItems = items.filter((it) => it.priority === "optional");
    const itemTotals = computeItemsTotals(state);

    const summarizeItems = (arr) => arr.map((it) => `${it.name} (${fmtMoney(it.estimatedCost, p.currency, { compact: true })}, ${it.frequency})`).join("; ");

    const contextBlock = [
      `USER BUDGET PROFILE:`,
      `- Household: ${p.situation} renting in a ${p.cityTier}-cost city.`,
      `- Monthly Net Salary: ${fmtMoney(p.salary, p.currency)}`,
      `- Cycle: ${budget.cycle.label} (${budget.cycle.totalDays} days total, ${budget.daysLeft} days remaining, Today: ${budget.cycle.todayISO}).`,
      `- Pace Strategy: ${p.paceMode === "smart" ? "Smart Pace (protects unspent early-month surplus)" : "Spread remaining across remaining days"} · Weekends (${p.weekendDays}) boosted ${p.weekendMultiplier}x.`,
      `- Fixed Commitments: Rent ${fmtMoney(p.rent, p.currency)}, Utilities ${fmtMoney(p.utilities, p.currency)}, Education ${fmtMoney(p.education, p.currency)}, Savings ${fmtMoney(p.savings, p.currency)}.`,
      `- Variable Pool: ${fmtMoney(budget.variablePool, p.currency)} total, ${fmtMoney(budget.variableSpent, p.currency)} spent so far, ${fmtMoney(budget.remainingVariableBudget, p.currency)} left.`,
      `- Current Daily Targets: Weekday ${fmtMoney(budget.weekdayTypical, p.currency)}, Weekend ${fmtMoney(budget.weekendTypical, p.currency)}, Today remaining ${fmtMoney(budget.dailySafeToSpend, p.currency)}.`,
      `- Mandatory Items (${fmtMoney(itemTotals.mandatory, p.currency)} total): ${summarizeItems(mandatoryItems) || "None"}.`,
      `- Optional Items (${fmtMoney(itemTotals.optional, p.currency)} total): ${summarizeItems(optionalItems) || "None"}.`,
    ].join("\n");

    let taskPrompt = "";
    if (mode === "audit") {
      taskPrompt = `Perform a deep financial audit of the user's mandatory vs optional monthly items. Identify: (1) any hidden or overlooked monthly costs they should watch out for, (2) exact optional items to reduce or eliminate first to boost savings, (3) realistic cost-trimming strategies for groceries, transport, and utilities without hurting essentials.`;
    } else if (mode === "weekend") {
      taskPrompt = `Design a smart Weekday vs. Weekend spending & meal-prep plan for the remaining ${budget.daysLeft} days (${budget.cycle.label}). Give exact daily spending rules for weekdays vs weekends (${p.weekendDays}), how to handle social/food outings without overspending, and a practical grocery/meal routine.`;
    } else if (mode === "ask") {
      taskPrompt = `Answer the user's specific financial question carefully using their exact salary, cycle, and monthly items above.\nUser Question: "${extraText}"`;
    } else {
      taskPrompt = `Think deeply and create a complete, actionable Monthly & Daily Expense Management Plan for this person:\n1. Mandatory vs Optional Balance: Are mandatory costs safe against salary? Which optional items should be kept vs trimmed?\n2. Daily & Weekend Spending Rules: Concrete rules for staying within ${fmtMoney(budget.weekdayTypical, p.currency)} on weekdays and ${fmtMoney(budget.weekendTypical, p.currency)} on weekends for the remaining ${budget.daysLeft} days.\n3. Practical Meal-Prep & City Saving Tips: Realistic weekly groceries, utilities, and commute tips tailored to a ${p.situation} in a ${p.cityTier}-cost city.${extraText ? `\nSpecial user focus: ${extraText}` : ""}`;
    }

    const jsonSpec = (mode === "full" || mode === "weekend")
      ? `\n\nAt the very end of your response, optionally include a single valid JSON block wrapped in <budget_json>...</budget_json> with recommended adjustments if helpful:\n<budget_json>{"weekendMultiplier": 1.5, "paceMode": "smart", "disableOptionalNames": [], "dayNotes": [{"date": "${budget.cycle.todayISO}", "extraAmount": 0, "note": "short tip"}]}</budget_json>`
      : "";

    return `${contextBlock}\n\nTASK:\n${taskPrompt}\n\nKeep the advice clear, structured in plain text (no heavy markdown asterisks), practical, and grounded in the exact numbers above.${jsonSpec}`;
  }

  function extractThinkingAndJson(rawText, initialThoughts) {
    let thoughts = initialThoughts || "";
    let text = String(rawText || "");

    const thinkMatch = text.match(/<think>([\s\S]*?)<\/think>/i);
    if (thinkMatch) {
      thoughts = (thoughts ? thoughts + "\n\n" : "") + thinkMatch[1].trim();
      text = text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
    }

    let actions = null;
    const jsonMatch = text.match(/<budget_json>([\s\S]*?)<\/budget_json>/i);
    if (jsonMatch) {
      try {
        actions = JSON.parse(jsonMatch[1].trim());
      } catch (e) { /* ignore malformed optional JSON */ }
      text = text.replace(/<budget_json>[\s\S]*?<\/budget_json>/gi, "").trim();
    }

    return { text, thoughts, actions };
  }

  async function callGeminiThinking(cfg, apiKey, promptText) {
    const model = cfg.model || "gemini-3.8-flash";
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const body = {
      contents: [{ parts: [{ text: promptText }] }],
      generationConfig: {},
    };

    if (/gemini-(3|4)/i.test(model)) {
      body.generationConfig.thinkingConfig = {
        thinkingLevel: cfg.thinkingLevel || "HIGH",
        includeThoughts: true,
      };
    } else if (/2\.5/i.test(model)) {
      const budgetMap = { LOW: 1024, MEDIUM: 4096, HIGH: 8192 };
      body.generationConfig.thinkingConfig = {
        thinkingBudget: budgetMap[cfg.thinkingLevel] || 4096,
        includeThoughts: true,
      };
    }

    let res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    if (!res.ok && res.status === 400 && body.generationConfig.thinkingConfig) {
      delete body.generationConfig.thinkingConfig;
      res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    }

    if (!res.ok) {
      let msg = `Request failed (${res.status})`;
      try {
        const errJson = await res.json();
        if (errJson && errJson.error && errJson.error.message) msg = errJson.error.message;
      } catch (e) { /* ignore */ }
      throw new Error(msg);
    }

    const data = await res.json();
    const candidate = data && data.candidates && data.candidates[0];
    const parts = (candidate && candidate.content && candidate.content.parts) || [];
    let thoughtText = "";
    let answerText = "";
    parts.forEach((part) => {
      if (!part || !part.text) return;
      if (part.thought) thoughtText += (thoughtText ? "\n" : "") + part.text;
      else answerText += part.text;
    });

    if (!answerText && thoughtText) {
      answerText = thoughtText;
      thoughtText = "";
    }
    if (!answerText) throw new Error("The API returned an empty response.");
    return extractThinkingAndJson(answerText, thoughtText);
  }

  async function callOpenAICompatible(cfg, apiKey, promptText) {
    const endpoint = cfg.provider === "custom"
      ? (cfg.endpoint || "").trim()
      : PROVIDER_ENDPOINTS[cfg.provider];
    if (!endpoint) throw new Error("Enter a custom chat-completions endpoint URL in API settings.");

    const body = {
      model: cfg.model || PROVIDER_DEFAULT_MODELS[cfg.provider] || "gpt-4o-mini",
      messages: [
        { role: "system", content: "You are SmartCity Budget AI, an expert personal finance & daily expense planner for renters." },
        { role: "user", content: promptText },
      ],
    };

    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      let msg = `Request failed (${res.status})`;
      try {
        const errJson = await res.json();
        if (errJson && errJson.error && errJson.error.message) msg = errJson.error.message;
      } catch (e) { /* ignore */ }
      throw new Error(msg);
    }

    const data = await res.json();
    const msg = data && data.choices && data.choices[0] && data.choices[0].message;
    const rawContent = (msg && msg.content) || "";
    const reasoning = (msg && (msg.reasoning_content || msg.reasoning)) || "";
    if (!rawContent) throw new Error("The API returned an empty response.");
    return extractThinkingAndJson(rawContent, reasoning);
  }

  async function runAIWorkflow(mode, extraText, fromModal) {
    if (!state.onboarded) {
      toast("Complete your budget setup first so AI can see your salary & items.");
      return;
    }
    const key = (localStorage.getItem(AI_KEY_STORAGE) || "").trim();
    if (!key) {
      syncAIModalFields();
      showOverlay(el.modalAI);
      toast("Add your Gemini or AI API key first.");
      return;
    }
    if (!navigator.onLine) {
      toast("You're offline — AI Advisor needs an internet connection.");
      return;
    }

    const cfg = state.aiConfig || DEFAULT_AI_CONFIG;
    const targetOut = fromModal ? el.aiModalOutput : el.aiPlanOutput;
    targetOut.hidden = false;
    targetOut.className = "ai-result loading";
    targetOut.innerHTML = `<span class="spinner"></span><span>${cfg.provider === "gemini" ? "Thinking deeply" : "Analyzing"} with ${escapeHTML(cfg.model)}…</span>`;

    const actionBtns = [el.btnGenerateAI, el.btnAiFullPlan, el.btnAiAuditItems, el.btnAiWeekendPlan, el.btnAiChatSend];
    actionBtns.forEach((b) => { if (b) b.disabled = true; });

    try {
      const prompt = buildAIPrompt(mode, extraText);
      const result = cfg.provider === "gemini"
        ? await callGeminiThinking(cfg, key, prompt)
        : await callOpenAICompatible(cfg, key, prompt);

      state.aiLastResult = {
        text: result.text,
        thoughts: result.thoughts,
        actions: result.actions,
        mode,
        generatedAt: new Date().toISOString(),
      };
      saveState();

      if (fromModal) {
        el.aiModalOutput.className = "ai-result";
        el.aiModalOutput.textContent = result.text;
      }
      if (mode === "ask") el.aiChatInput.value = "";
      renderAIPlan();
      toast("AI analysis ready.");
    } catch (err) {
      targetOut.className = "ai-result";
      targetOut.textContent = "Could not reach AI: " + (err.message || "Check your API key, model name, and internet connection.");
    } finally {
      actionBtns.forEach((b) => { if (b) b.disabled = false; });
    }
  }

  function applyAIRecommendations() {
    const actions = state.aiLastResult && state.aiLastResult.actions;
    if (!actions) return;

    const applied = [];
    if (actions.weekendMultiplier && Number(actions.weekendMultiplier) >= 1 && Number(actions.weekendMultiplier) <= 3) {
      state.profile.weekendMultiplier = Number(actions.weekendMultiplier);
      applied.push(`weekend boost ${state.profile.weekendMultiplier}×`);
    }
    if (actions.paceMode === "smart" || actions.paceMode === "spread") {
      state.profile.paceMode = actions.paceMode;
      applied.push(`pace "${actions.paceMode}"`);
    }
    if (Array.isArray(actions.disableOptionalNames) && actions.disableOptionalNames.length) {
      const lowerSet = new Set(actions.disableOptionalNames.map((n) => String(n).toLowerCase()));
      let disabledCount = 0;
      state.checklist.forEach((it) => {
        if (it.priority === "optional" && lowerSet.has(it.name.toLowerCase())) {
          it.included = false;
          disabledCount++;
        }
      });
      if (disabledCount > 0) applied.push(`paused ${disabledCount} optional item(s)`);
    }
    if (Array.isArray(actions.dayNotes)) {
      actions.dayNotes.forEach((dn) => {
        if (dn && dn.date && /^\d{4}-\d{2}-\d{2}$/.test(dn.date)) {
          state.dayOverrides[dn.date] = {
            extraAmount: Number(dn.extraAmount) || 0,
            note: String(dn.note || "").slice(0, 60),
          };
        }
      });
      if (actions.dayNotes.length) applied.push(`${actions.dayNotes.length} daily note(s)`);
    }

    saveState();
    renderAll();
    toast(applied.length ? `Applied: ${applied.join(", ")}.` : "AI adjustments synced.");
  }

  /* ======================= 11. THEME / INSTALL / SERVICE WORKER / BOOT ======================= */

  function resolveTheme() {
    const t = state.settings.theme;
    if (t === "light" || t === "dark") return t;
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }

  function applyTheme() {
    const resolved = resolveTheme();
    document.documentElement.setAttribute("data-theme", resolved);
    el.themeIconUse.setAttribute("href", resolved === "dark" ? "#icon-moon" : "#icon-sun");
    const metaTheme = document.querySelector(`meta[name="theme-color"]:not([media])`);
    if (metaTheme) metaTheme.setAttribute("content", resolved === "dark" ? "#0b1220" : "#4338CA");
    if (currentView === "dashboard") {
      drawBudgetActualChart();
      drawDistributionChart();
    }
  }

  function toggleThemeQuick() {
    const current = document.documentElement.getAttribute("data-theme");
    state.settings.theme = current === "dark" ? "light" : "dark";
    saveState();
    applyTheme();
  }

  function syncSettingsPanel() {
    el.themeSelect.value = state.settings.theme;
    el.settingsProfileSummary.textContent = state.onboarded
      ? `${fmtMoney(state.profile.salary, state.profile.currency, { compact: true })}/cycle · ${capitalize(state.profile.situation)} · ${capitalize(state.profile.cityTier)} cost · ${state.profile.cycleMode === "payday" ? `Payday ${state.profile.cycleStartDay}` : "Calendar"}`
      : "Not set up yet";
  }

  function setupInstallPrompt() {
    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      el.btnInstall.hidden = false;
    });
    window.addEventListener("appinstalled", () => {
      el.btnInstall.hidden = true;
      deferredInstallPrompt = null;
      toast("App installed.");
    });
  }

  function registerServiceWorker() {
    if (!("serviceWorker" in navigator)) return;
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("sw.js").catch((err) => {
        console.error("Service worker registration failed:", err);
      });
    });
  }

  function cacheDomRefs() {
    el = {
      btnInstall: $("btn-install"), btnTheme: $("btn-theme"), themeIconUse: $("theme-icon-use"), btnSettings: $("btn-settings"),

      heroDayPill: $("hero-day-pill"), heroAmount: $("hero-amount"), heroSub: $("hero-sub"),
      heroSurplusNote: $("hero-surplus-note"), heroTomorrowLabel: $("hero-tomorrow-label"), heroTomorrowAmount: $("hero-tomorrow-amount"),
      monthProgressLabel: $("month-progress-label"), monthProgressFill: $("month-progress-fill"),
      dashWeekdayTarget: $("dash-weekday-target"), dashWeekendLabel: $("dash-weekend-label"),
      dashWeekendTarget: $("dash-weekend-target"), dashPoolLeft: $("dash-pool-left"), btnOpenDailyPlan: $("btn-open-daily-plan"),
      variablePoolTotal: $("variable-pool-total"), skylineBars: $("skyline-bars"),
      ratioFill: $("ratio-fill"), ratioText: $("ratio-text"),
      billStrip: $("bill-strip"), btnManageBills: $("btn-manage-bills"),
      chartBudgetActual: $("chart-budget-actual"), chartDistribution: $("chart-distribution"), chartDistributionLegend: $("chart-distribution-legend"),
      fixedList: $("fixed-list"),

      planCycleSub: $("plan-cycle-sub"), planPaceBadge: $("plan-pace-badge"),
      planWeekendDays: $("plan-weekend-days"), planWeekendBoost: $("plan-weekend-boost"), planPaceMode: $("plan-pace-mode"),
      todayPlanDate: $("today-plan-date"), todayPlanAllowance: $("today-plan-allowance"), todayPlanSpent: $("today-plan-spent"), todayPlanLeft: $("today-plan-left"),
      todaySplitList: $("today-split-list"), planFilter: $("plan-filter"), dailyPlanList: $("daily-plan-list"),

      quickAddForm: $("quick-add-form"), qaItem: $("qa-item"), qaAmount: $("qa-amount"), qaCurrencySymbol: $("qa-currency-symbol"),
      qaCategory: $("qa-category"), qaDate: $("qa-date"), presetRow: $("preset-row"),
      logPrevMonth: $("log-prev-month"), logMonthLabel: $("log-month-label"), logNextMonth: $("log-next-month"),
      logCategoryFilter: $("log-category-filter"), logSummary: $("log-summary"),
      txnList: $("txn-list"), txnEmpty: $("txn-empty"),

      checklistSub: $("checklist-sub"), btnSyncItems: $("btn-sync-items"), btnRegenerateChecklist: $("btn-regenerate-checklist"), btnResetChecks: $("btn-reset-checks"),
      itemsMandatoryTotal: $("items-mandatory-total"), itemsOptionalTotal: $("items-optional-total"), itemsCombinedTotal: $("items-combined-total"), itemsPlanStatus: $("items-plan-status"),
      itemsFilterTabs: $("items-filter-tabs"),
      checklistAddForm: $("checklist-add-form"), ciName: $("ci-name"), ciCategory: $("ci-category"),
      ciPriority: $("ci-priority"), ciFrequency: $("ci-frequency"), ciCost: $("ci-cost"), checklistGroups: $("checklist-groups"),

      healthBadge: $("health-badge"), healthSummary: $("health-summary"), insightList: $("insight-list"),
      btnOpenAI: $("btn-open-ai"), aiActiveStatus: $("ai-active-status"),
      btnAiFullPlan: $("btn-ai-full-plan"), btnAiAuditItems: $("btn-ai-audit-items"), btnAiWeekendPlan: $("btn-ai-weekend-plan"),
      aiChatForm: $("ai-chat-form"), aiChatInput: $("ai-chat-input"), btnAiChatSend: $("btn-ai-chat-send"),
      aiThoughtsWrap: $("ai-thoughts-wrap"), aiThoughtsOutput: $("ai-thoughts-output"),
      aiPlanOutput: $("ai-plan-output"), btnApplyAiPlan: $("btn-apply-ai-plan"),

      wizard: $("wizard"), wizardCloseBtn: $("wizard-close"), wizardForm: $("wizard-form"),
      wCurrency: $("w-currency"), wSalary: $("w-salary"), wPayday: $("w-payday"), wPaydayWrap: $("w-payday-wrap"),
      btnUseTodayPayday: $("btn-use-today-payday"), wCyclePreview: $("w-cycle-preview"), wPriorSpent: $("w-prior-spent"),
      wWeekendBoost: $("w-weekend-boost"), wRent: $("w-rent"), wUtilities: $("w-utilities"),
      wEducation: $("w-education"), wSavings: $("w-savings"), btnSmartAllocate: $("btn-smart-allocate"),
      wizardReview: $("wizard-review"), wizardBackBtn: $("wizard-back"), wizardNextBtn: $("wizard-next"), wizardFinishBtn: $("wizard-finish"),

      sheetSettings: $("sheet-settings"), settingsCloseBtn: $("settings-close"), themeSelect: $("theme-select"),
      settingsProfileSummary: $("settings-profile-summary"), btnEditBudget: $("btn-edit-budget"),
      btnSettingsAI: $("btn-settings-ai"), btnOpenBackup: $("btn-open-backup"), btnResetApp: $("btn-reset-app"),

      modalBills: $("modal-bills"), billsCloseBtn: $("bills-close"), billsEditList: $("bills-edit-list"),
      billAddForm: $("bill-add-form"), billAddName: $("bill-add-name"), billAddDay: $("bill-add-day"),

      modalDayOverride: $("modal-day-override"), dayOvClose: $("day-ov-close"), dayOvForm: $("day-ov-form"),
      doDate: $("do-date"), doDateLabel: $("do-date-label"), doExtra: $("do-extra"), doNote: $("do-note"), doClear: $("do-clear"),

      modalItemEdit: $("modal-item-edit"), itemEditClose: $("item-edit-close"), itemEditForm: $("item-edit-form"),
      ieId: $("ie-id"), ieName: $("ie-name"), ieGroup: $("ie-group"), iePriority: $("ie-priority"),
      ieFrequency: $("ie-frequency"), ieCost: $("ie-cost"), ieIncluded: $("ie-included"), ieDelete: $("ie-delete"),

      modalTxn: $("modal-txn"), txnModalCloseBtn: $("txn-modal-close"), txnEditForm: $("txn-edit-form"),
      teId: $("te-id"), teItem: $("te-item"), teAmount: $("te-amount"), teCategory: $("te-category"), teDate: $("te-date"), teDelete: $("te-delete"),

      modalAI: $("modal-ai"), aiModalCloseBtn: $("ai-modal-close"), aiProvider: $("ai-provider"),
      aiModel: $("ai-model"), aiThinkingWrap: $("ai-thinking-wrap"), aiThinkingLevel: $("ai-thinking-level"),
      aiEndpointWrap: $("ai-endpoint-wrap"), aiEndpoint: $("ai-endpoint"), aiKey: $("ai-key"), aiFocus: $("ai-focus"),
      btnSaveAiConfig: $("btn-save-ai-config"), btnGenerateAI: $("btn-generate-ai"), aiModalOutput: $("ai-modal-output"),

      modalBackup: $("modal-backup"), backupCloseBtn: $("backup-close"), btnExportJson: $("btn-export-json"),
      btnExportCsv: $("btn-export-csv"), importFile: $("import-file"),

      modalConfirm: $("modal-confirm"), confirmTitle: $("confirm-title"), confirmBody: $("confirm-body"),
      confirmCancel: $("confirm-cancel"), confirmOk: $("confirm-ok"),

      toast: $("toast"),
    };
  }

  function init() {
    cacheDomRefs();
    populateCategorySelect(el.qaCategory, false);
    populateCategorySelect(el.logCategoryFilter, true);
    populateCategorySelect(el.teCategory, false);
    populateItemGroupSelect(el.ciCategory);
    populateItemGroupSelect(el.ieGroup);
    el.qaDate.value = todayISO();

    wireEvents();
    applyTheme();

    const mql = window.matchMedia("(prefers-color-scheme: dark)");
    const onSchemeChange = () => {
      if (state.settings.theme === "system") applyTheme();
    };
    if (mql.addEventListener) mql.addEventListener("change", onSchemeChange);
    else if (mql.addListener) mql.addListener(onSchemeChange);

    renderAll();

    const params = new URLSearchParams(location.search);
    const requestedView = params.get("view");
    const validViews = ["dashboard", "plan", "checklist", "log", "aiplan"];
    switchView(validViews.includes(requestedView) ? requestedView : "dashboard");

    if (!state.onboarded) openWizard();

    registerServiceWorker();
    setupInstallPrompt();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
