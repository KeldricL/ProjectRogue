"use strict";

// This endpoint reads the Master worksheet and returns JSONP for the GitHub Pages site.
const API_URL = "https://script.google.com/macros/s/AKfycbw_-kRO0YgDvL3n4VQ3xtepP4AZUzVcLoKX7uZc_CS5rMwfihPdWeNZ5QM2PloVx7Jt/exec";
const SUBMISSION_FORM_URL = "https://forms.gle/Gk2MqGEVbinivR898";
const LINK_COLUMNS = new Set([1, 2]); // B and C only (zero-based indexes)
const GEMSTATION_TRIGGER = "##gemstation";
const GEMSTATION_DATE_FIELD = "c48"; // AW, zero-based column index
const FREE_TO_PLAY_FIELD = "c42"; // AQ, zero-based column index
const STEAM_DECK_STATUS_FIELD = "c43"; // AR, zero-based column index
const RELEASE_TYPE_FIELDS = ["c6", "c7", "c8"];
const RELEASE_TYPE_OPTIONS = ["Action", "Auto-Battler", "Bullet Heaven", "Bullet Hell", "Deckbuilder", "RTS", "Shooter", "Simulator", "Skill", "Tower Defense", "Traditional"];
const RELEASE_DATE_NEWEST_SORT_FIELD = "_releaseDateNewestSort";
const RELEASE_DATE_OLDEST_SORT_FIELD = "_releaseDateOldestSort";
const FAVORITES_STORAGE_KEY = "keldric-gaming-want-to-play-v1";
const GEMSTATION_VISIBLE_FIELDS = new Set(["c0", "c2", "c3", "c4", "c6", "c42", "c43", GEMSTATION_DATE_FIELD]);
const UNORDERED_FILTER_GROUPS = [
  { name: "Game Type", fields: ["c6", "c7", "c8"] }, // G-I
  { name: "Theme", fields: ["c10", "c11"] }, // K-L
];
const COMPARISON_FILTER_OPTIONS = [
  { abbreviation: "Atomicrops-like", phrase: "Atomicrops" },
  { abbreviation: "Brotato-Like", phrase: "Brotato" },
  { abbreviation: "COTL-Like", phrase: "Cult of the Lamb" },
  { abbreviation: "Dead Cells-Like", phrase: "Dead Cells" },
  { abbreviation: "DMD-Like", phrase: "Death Must Die" },
  { abbreviation: "ETG-Like", phrase: "Enter the Gungeon" },
  { abbreviation: "Hades-Like", phrase: "Hades" },
  { abbreviation: "Megabonk-Like", phrase: "Megabonk" },
  { abbreviation: "ROR2-Like", phrase: "Risk of Rain 2" },
  { abbreviation: "Soulstone-like", phrase: "Soulstone Survivors" },
  { abbreviation: "Spelunky-Like", phrase: "Spelunky" },
  { abbreviation: "STS-Like", phrase: "Slay the Spire" },
  { abbreviation: "TBOI-Like", phrase: "Binding of Isaac" },
  { abbreviation: "VS-Like", phrase: "Vampire Survivors" },
  { abbreviation: "Ziggurat-Like", phrase: "Ziggurat" },
];
const statusElement = document.getElementById("status");
const duplicateFilterWarningElement = document.getElementById("duplicate-filter-warning");
const countElement = document.getElementById("record-count");
const searchElement = document.getElementById("global-search");
const clearButton = document.getElementById("clear-filters");
const retryButton = document.getElementById("retry-database");
const fullscreenButton = document.getElementById("fullscreen-toggle");
const COLUMN_PREFERENCES_KEY = "keldric-gaming-hidden-columns-v1";
const ANALYTICS_SEARCH_DEBOUNCE_MS = 1000;
const ANALYTICS_SCRIPT_URL = "https://www.googletagmanager.com/gtag/js?id=G-QFF7PSFS4L";
let analyticsScriptRequested = false;

let table = null;
let searchableFields = [];
let databaseHeaders = [];
let isLoading = false;
let databaseControlsBound = false;
let databaseRows = [];
let hiddenColumnFields = loadHiddenColumns();
let gemstationModeActive = false;
let freeGamesModeActive = false;
let steamDeckVerifiedModeActive = false;
let wantToPlayModeActive = false;
let releaseTypeFilterValue = "";
let releaseTypeSortersBefore = null;
let favoriteGameKeys = loadFavoriteGameKeys();
let selectedCompareRows = [];
let columnPickerToggleButton = null;
let columnPickerMenu = null;
let comparisonFilterSelect = null;
let comparisonFilterField = "";
let filteredCardsButton = document.getElementById("view-filtered-cards");
let compareSelectedButton = document.getElementById("compare-selected-games");
let clearCompareButton = document.getElementById("clear-compare-selection");
let wantToPlayFilterButton = document.getElementById("want-to-play-filter");
let freeGamesButton = null;
let steamDeckVerifiedButton = null;
let releaseOrderSelect = null;
let releaseTypeSelect = null;
let surpriseDialogParts = null;
let cardBrowseMode = "surprise";
let filteredCardRows = [];
let filteredCardIndex = -1;
let surpriseEligibleRows = [];
let surpriseHistory = [];
let surpriseHistoryIndex = -1;
let surpriseDefinitions = new Map();
let surpriseDefinitionsPromise = null;
let compareDialogParts = null;
let shareFilteredViewButton = document.getElementById("share-filtered-view");
let shareLinkFallback = document.getElementById("share-link-fallback");
let shareLinkText = document.getElementById("share-link-text");
let sharedViewRestored = false;
let sharedGameRestored = false;
let syncColumnPickerCheckboxes = function () {};
const columnFilterStates = new Map();
const columnFilterControls = new Map();
const analyticsTimers = new Map();
let activeValueMenu = null;
let valueMenuElement = null;

function loadHiddenColumns() {
  try {
    const stored = JSON.parse(window.localStorage.getItem(COLUMN_PREFERENCES_KEY) || "[]");
    if (!Array.isArray(stored)) return new Set();
    return new Set(stored.filter(function (field) {
      return typeof field === "string" && /^c\d+$/.test(field) && field !== "c0";
    }));
  } catch (_error) {
    return new Set();
  }
}

function favoriteKeyForGame(row) {
  return cleanGameValue(row && row.c0).normalize("NFKC").toLocaleLowerCase();
}

function loadFavoriteGameKeys() {
  try {
    const stored = JSON.parse(window.localStorage.getItem(FAVORITES_STORAGE_KEY) || "[]");
    if (!Array.isArray(stored)) return new Set();
    return new Set(stored.filter(function (key) { return typeof key === "string" && key.trim(); }));
  } catch (_error) {
    return new Set();
  }
}

function saveFavoriteGameKeys() {
  try {
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(Array.from(favoriteGameKeys)));
  } catch (_error) {
    setStatus("Want to play could not be saved in this browser.", true);
  }
}

function saveHiddenColumns() {
  try {
    window.localStorage.setItem(COLUMN_PREFERENCES_KEY, JSON.stringify(Array.from(hiddenColumnFields)));
  } catch (_error) {
    // The chooser still works for this visit if browser storage is unavailable.
  }
}

function setStatus(message, isError) {
  statusElement.textContent = message;
  statusElement.classList.toggle("error", Boolean(isError));
}

function updateDuplicateFilterWarning() {
  if (!duplicateFilterWarningElement) return;

  const warnings = [];

  UNORDERED_FILTER_GROUPS.forEach(function (group) {
    const selectedByValue = new Map();
    const duplicates = new Set();

    group.fields.forEach(function (field) {
      const state = columnFilterStates.get(field);
      if (!state || !Array.isArray(state.selectedValues)) return;

      state.selectedValues.forEach(function (value) {
        const label = String(value == null ? "" : value).trim();
        if (!label) return;
        const key = label.toLocaleLowerCase();
        if (selectedByValue.has(key)) duplicates.add(label);
        else selectedByValue.set(key, field);
      });
    });

    if (duplicates.size) {
      warnings.push("Duplicate " + group.name + " choice" + (duplicates.size > 1 ? "s" : "") + ": " + Array.from(duplicates).join(", ") + ".");
    }
  });

  duplicateFilterWarningElement.textContent = warnings.length
    ? warnings.join(" ") + " Deselect duplicate answers."
    : "";
  duplicateFilterWarningElement.hidden = warnings.length === 0;
}

function sendUsageEvent(eventName, parameters) {
  if (typeof window.gtag !== "function") return;
  window.gtag("event", eventName, Object.assign({ transport_type: "beacon" }, parameters || {}));
  if (analyticsScriptRequested) return;

  analyticsScriptRequested = true;
  const script = document.createElement("script");
  script.async = true;
  script.src = ANALYTICS_SCRIPT_URL;
  script.onerror = function () {
    analyticsScriptRequested = false;
    script.remove();
  };
  document.head.appendChild(script);
}

function safeAnalyticsText(value, maxLength) {
  const text = String(value == null ? "" : value).trim().replace(/\s+/g, " ");
  if (text.length < 2 || /@|https?:\/\/|www\./i.test(text)) return "";
  const digitCount = (text.match(/\d/g) || []).length;
  if (digitCount >= 7) return "";
  return text.slice(0, maxLength || 80);
}

function activeResultCount() {
  if (!table || typeof table.getDataCount !== "function") return 0;
  return table.getDataCount("active");
}

function analyticsDestinationUrl(url) {
  let parsed;
  try {
    parsed = new URL(String(url));
  } catch (_error) {
    return "";
  }

  const hostname = parsed.hostname.toLocaleLowerCase();
  if (hostname === "youtu.be" || hostname === "youtube.com" || hostname.endsWith(".youtube.com")) {
    let videoId = parsed.searchParams.get("v") || "";
    if (!videoId && hostname === "youtu.be") videoId = parsed.pathname.split("/").filter(Boolean)[0] || "";
    if (!videoId) {
      const videoPath = parsed.pathname.match(/^\/(?:shorts|embed|live)\/([A-Za-z0-9_-]+)/i);
      if (videoPath) videoId = videoPath[1];
    }
    if (videoId) return "https://www.youtube.com/watch?v=" + encodeURIComponent(videoId);
  }

  const safeParameters = new URLSearchParams();
  parsed.searchParams.forEach(function (value, key) {
    if (/^(utm_.+|fbclid|gclid|dclid|msclkid|ref|ref_src|si|snr)$/i.test(key)) return;
    if (/email|phone|token|auth|session/i.test(key) || /@|https?:\/\//i.test(value)) return;
    safeParameters.append(key, value);
  });

  const query = safeParameters.toString();
  return parsed.origin + parsed.pathname + (query ? "?" + query : "");
}

function scheduleSearchUsage(scope, field, title, readQuery) {
  const timerKey = "search:" + scope + ":" + field;
  const oldTimer = analyticsTimers.get(timerKey);
  if (oldTimer) window.clearTimeout(oldTimer);

  const rawQuery = String(readQuery() || "").trim();
  if (!rawQuery || rawQuery.toLocaleLowerCase() === GEMSTATION_TRIGGER) return;

  const timer = window.setTimeout(function () {
    analyticsTimers.delete(timerKey);
    const currentQuery = String(readQuery() || "").trim();
    const queryTerm = safeAnalyticsText(currentQuery, 80);
    if (!queryTerm || currentQuery.toLocaleLowerCase() === GEMSTATION_TRIGGER) return;

    const parameters = {
      search_scope: scope,
      search_term: queryTerm,
      result_count: activeResultCount(),
    };
    if (field) parameters.column_name = safeAnalyticsText(title, 60) || "Column";
    sendUsageEvent("database_search", parameters);
  }, ANALYTICS_SEARCH_DEBOUNCE_MS);

  analyticsTimers.set(timerKey, timer);
}

function scheduleColumnFilterUsage(field, title, state) {
  const timerKey = "filter:" + field;
  const oldTimer = analyticsTimers.get(timerKey);
  if (oldTimer) window.clearTimeout(oldTimer);

  const snapshot = {
    query: String(state.query || "").trim(),
    selectedValues: Array.isArray(state.selectedValues) ? state.selectedValues.slice() : [],
    ignoredValues: Array.isArray(state.ignoredValues) ? state.ignoredValues.slice() : [],
    notesOnly: Boolean(state.notesOnly),
  };

  const timer = window.setTimeout(function () {
    analyticsTimers.delete(timerKey);
    const values = snapshot.selectedValues
      .slice(0, 5)
      .map(function (value) { return safeAnalyticsText(value, 24); })
      .filter(Boolean);
    const ignoredValues = snapshot.ignoredValues
      .slice(0, 5)
      .map(function (value) { return safeAnalyticsText(value, 24); })
      .filter(Boolean);
    const filterTypes = [];
    if (snapshot.query) filterTypes.push("text");
    if (snapshot.selectedValues.length) filterTypes.push("selected_values");
    if (snapshot.ignoredValues.length) filterTypes.push("ignored_values");
    if (snapshot.notesOnly) filterTypes.push("notes_only");

    sendUsageEvent("database_filter", {
      column_name: safeAnalyticsText(title, 60) || "Column",
      filter_type: filterTypes.join(",") || "cleared",
      selected_value_count: snapshot.selectedValues.length,
      selected_values: values.join(" | ").slice(0, 100),
      ignored_value_count: snapshot.ignoredValues.length,
      ignored_values: ignoredValues.join(" | ").slice(0, 100),
      notes_only: snapshot.notesOnly,
      result_count: activeResultCount(),
    });
  }, ANALYTICS_SEARCH_DEBOUNCE_MS);

  analyticsTimers.set(timerKey, timer);
}

function loadDatabase() {
  return new Promise(function (resolve, reject) {
    const callbackName = "kgDatabase_" + Date.now() + "_" + Math.random().toString(36).slice(2);
    const script = document.createElement("script");
    let completed = false;

    const timeoutId = window.setTimeout(function () {
      finish(new Error("The database did not respond in time. Please refresh and try again."));
    }, 60000);

    function finish(error, payload) {
      if (completed) return;
      completed = true;
      window.clearTimeout(timeoutId);
      delete window[callbackName];
      script.remove();
      if (error) reject(error);
      else resolve(payload);
    }

    window[callbackName] = function (payload) {
      if (!payload || payload.error) {
        finish(new Error(payload && payload.error ? payload.error : "The database returned no data."));
        return;
      }
      finish(null, payload);
    };

    script.async = true;
    script.onerror = function () {
      finish(new Error("The Apps Script endpoint could not be loaded. Check that the web app deployment is active and accessible."));
    };
    script.src = API_URL + "?callback=" + encodeURIComponent(callbackName) + "&_=" + Date.now();
    document.head.appendChild(script);
  });
}

function makeTextElement(value) {
  const span = document.createElement("span");
  span.textContent = value == null ? "" : String(value);
  return span;
}

function textFormatter(cell) {
  return makeTextElement(cell.getValue());
}

function gameNameFormatter(cell) {
  const gameName = cell.getValue() == null ? "" : String(cell.getValue());
  const row = cell.getRow().getData();
  let note = String(row.note0 || "").trim();
  if (note.toLocaleLowerCase() === "false") note = "";
  const name = document.createElement("span");
  name.className = "game-name-card-trigger";
  name.textContent = gameName;
  name.setAttribute("role", "button");
  name.setAttribute("tabindex", "0");
  name.setAttribute("aria-label", "View game card for " + gameName);
  if (note) name.title = note;
  name.addEventListener("click", function (event) {
    event.preventDefault();
    event.stopPropagation();
    openGameCard(row);
  });
  name.addEventListener("keydown", function (event) {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    event.stopPropagation();
    openGameCard(row);
  });
  if (!note) return name;

  const wrapper = document.createElement("span");
  wrapper.className = "game-name-with-note";

  const indicator = document.createElement("span");
  indicator.className = "game-note-indicator";
  indicator.textContent = "i";
  indicator.title = note;
  indicator.setAttribute("aria-label", "Game note: " + note);

  wrapper.append(name, indicator);
  return wrapper;
}

function linkFormatter(cell) {
  const fieldIndex = Number(cell.getField().slice(1));
  const row = cell.getRow().getData();
  const label = cell.getValue() == null ? "" : String(cell.getValue());
  const destination = row["url" + fieldIndex];

  if (!destination) return makeTextElement(label);

  let safeUrl;
  try {
    safeUrl = new URL(String(destination), window.location.href);
  } catch (_error) {
    return makeTextElement(label);
  }

  if (safeUrl.protocol !== "https:" && safeUrl.protocol !== "http:") {
    return makeTextElement(label);
  }

  const anchor = document.createElement("a");
  anchor.href = safeUrl.href;
  anchor.target = "_blank";
  anchor.rel = "noopener noreferrer";
  anchor.textContent = label || safeUrl.hostname;
  anchor.setAttribute("aria-label", anchor.textContent + " (opens in a new tab)");
  anchor.addEventListener("click", function () {
    sendUsageEvent("database_link_click", {
      game_name: safeAnalyticsText(row.c0, 80),
      column_name: safeAnalyticsText(cell.getColumn().getDefinition().title, 60) || "Link",
      link_domain: safeAnalyticsText(safeUrl.hostname, 100),
      destination_url: analyticsDestinationUrl(safeUrl.href),
    });
  });
  return anchor;
}

function getColumnFilterState(field) {
  if (!columnFilterStates.has(field)) {
    columnFilterStates.set(field, { query: "", selectedValues: [], ignoredValues: [], notesOnly: false });
  }
  const state = columnFilterStates.get(field);
  if (!Array.isArray(state.ignoredValues)) state.ignoredValues = [];
  return state;
}

function createColumnHeaderFilter(cell, _onRendered, success) {
  const column = cell.getColumn();
  const field = column.getField();
  const title = column.getDefinition().title;
  const state = getColumnFilterState(field);

  const wrapper = document.createElement("div");
  wrapper.className = "column-filter-control";

  const input = document.createElement("input");
  input.type = "search";
  input.className = "column-filter-text";
  input.placeholder = "Filter…";
  input.setAttribute("aria-label", "Filter " + title);
  input.autocomplete = "off";
  input.value = state.query;

  const choicesButton = document.createElement("button");
  choicesButton.type = "button";
  choicesButton.className = "column-filter-choices";
  choicesButton.textContent = "▾";
  choicesButton.title = "Choose values for " + title;
  choicesButton.setAttribute("aria-label", "Choose values for " + title);
  choicesButton.setAttribute("aria-haspopup", "dialog");
  choicesButton.setAttribute("aria-expanded", "false");

  function commitFilter() {
    state.query = input.value;
    if (field === comparisonFilterField && comparisonFilterSelect) {
      const matchingOption = COMPARISON_FILTER_OPTIONS.find(function (option) {
        return option.abbreviation.toLocaleLowerCase() === state.query.trim().toLocaleLowerCase();
      });
      comparisonFilterSelect.value = matchingOption ? matchingOption.abbreviation : "";
    }
    success({
      query: state.query,
      selectedValues: state.selectedValues.slice(),
      ignoredValues: state.ignoredValues.slice(),
      notesOnly: state.notesOnly,
    });
    updateChoicesButton(choicesButton, state, field);
    updateDuplicateFilterWarning();
    updateFilteredCardsButton();
    scheduleSearchUsage("column", field, title, function () { return input.value; });
  }

  input.addEventListener("input", commitFilter);
  choicesButton.addEventListener("click", function (event) {
    event.preventDefault();
    event.stopPropagation();
    openColumnValueMenu(field, title, choicesButton, success);
  });

  wrapper.append(input, choicesButton);
  columnFilterControls.set(field, { input: input, button: choicesButton, success: success });
  updateChoicesButton(choicesButton, state, field);
  return wrapper;
}

function combinedColumnHeaderFilter(filterValue, cellValue, rowData, field) {
  if (!filterValue) return true;

  const value = cellValue == null ? "" : String(cellValue);
  const query = String(filterValue.query || "").trim().toLocaleLowerCase();
  const selectedValues = Array.isArray(filterValue.selectedValues) ? filterValue.selectedValues : [];
  const ignoredValues = Array.isArray(filterValue.ignoredValues) ? filterValue.ignoredValues : [];
  const isMultiplayerColumn = isMultiplayerFilterField(field);
  const group = UNORDERED_FILTER_GROUPS.find(function (candidate) {
    return candidate.fields.includes(field);
  });
  const valuesToSearch = isMultiplayerColumn
    ? splitMultiplayerFilterValues(value)
    : (group
      ? group.fields.map(function (groupField) { return String(rowData[groupField] == null ? "" : rowData[groupField]); })
      : [value]);

  if (query && !valuesToSearch.some(function (candidate) { return candidate.toLocaleLowerCase().includes(query); })) return false;
  if (selectedValues.length && !selectedValues.some(function (selected) {
    const selectedText = isMultiplayerColumn ? normalizeMultiplayerFilterValue(selected) : String(selected == null ? "" : selected).trim();
    const expected = selectedText.toLocaleLowerCase();
    return valuesToSearch.some(function (candidate) {
      return candidate.trim().toLocaleLowerCase() === expected;
    });
  })) return false;
  if (ignoredValues.some(function (ignored) {
    const ignoredText = isMultiplayerColumn ? normalizeMultiplayerFilterValue(ignored) : String(ignored == null ? "" : ignored).trim();
    const expected = ignoredText.toLocaleLowerCase();
    return valuesToSearch.some(function (candidate) {
      return candidate.trim().toLocaleLowerCase() === expected;
    });
  })) return false;
  if (filterValue.notesOnly && !String(rowData && rowData.note0 || "").trim()) return false;
  return true;
}

function getColumnValueOptions(field) {
  const counts = new Map();
  const multiplayerLabels = new Map();
  const isMultiplayerColumn = isMultiplayerFilterField(field);
  databaseRows.forEach(function (row) {
    const value = row[field] == null ? "" : String(row[field]);
    if (!isMultiplayerColumn) {
      counts.set(value, (counts.get(value) || 0) + 1);
      return;
    }

    const modes = splitMultiplayerFilterValues(value);
    if (!modes.length) {
      counts.set("", (counts.get("") || 0) + 1);
      return;
    }
    const modesInThisGame = new Set();
    modes.forEach(function (mode) {
      const key = mode.trim().toLocaleLowerCase();
      if (modesInThisGame.has(key)) return;
      modesInThisGame.add(key);
      if (!multiplayerLabels.has(key)) multiplayerLabels.set(key, mode.trim());
      const displayValue = multiplayerLabels.get(key);
      counts.set(displayValue, (counts.get(displayValue) || 0) + 1);
    });
  });

  return Array.from(counts.entries()).map(function (entry) {
    return { value: entry[0], count: entry[1] };
  }).sort(function (a, b) {
    const aIsBlank = !String(a.value || "").trim();
    const bIsBlank = !String(b.value || "").trim();
    if (aIsBlank !== bIsBlank) return aIsBlank ? 1 : -1;
    return String(a.value || "").localeCompare(String(b.value || ""), undefined, { sensitivity: "base" });
  });
}

function isMultiplayerFilterField(field) {
  const match = String(field || "").match(/^c(\d+)$/);
  if (!match) return false;
  const header = cleanGameValue(databaseHeaders[Number(match[1])]);
  return header.replace(/[?]/g, "").replace(/\s+/g, " ").toLocaleLowerCase() === "multiplayer";
}

function splitMultiplayerFilterValues(value) {
  return String(value == null ? "" : value).split(/[,;|\n]+/).map(function (mode) {
    return normalizeMultiplayerFilterValue(mode);
  }).filter(Boolean);
}

function normalizeMultiplayerFilterValue(value) {
  return String(value == null ? "" : value).trim().replace(/\s*\+\s*\d+\s*$/, "").trim();
}

function updateChoicesButton(button, state, field) {
  const active = state.selectedValues.length > 0 || state.ignoredValues.length > 0 || state.notesOnly;
  button.classList.toggle("is-active", active);
  button.setAttribute("aria-pressed", String(active));
  if (active) {
    const selectedMessage = state.selectedValues.length
      ? state.selectedValues.length + " values selected"
      : "";
    const ignoredMessage = state.ignoredValues.length
      ? state.ignoredValues.length + " values ignored"
      : "";
    const notesMessage = state.notesOnly ? "games with notes only" : "";
    button.title = [selectedMessage, ignoredMessage, notesMessage].filter(Boolean).join("; ") + " for " + field + "; change choices";
  } else {
    button.title = "Choose values for " + field;
  }
}

function ensureColumnValueMenu() {
  if (valueMenuElement) return valueMenuElement;

  const menu = document.createElement("div");
  menu.className = "column-value-menu";
  menu.hidden = true;
  menu.setAttribute("role", "dialog");
  menu.setAttribute("aria-label", "Filter column values");

  const headingRow = document.createElement("div");
  headingRow.className = "column-value-menu-heading";
  const title = document.createElement("strong");
  title.className = "column-value-menu-title";
  const closeButton = document.createElement("button");
  closeButton.type = "button";
  closeButton.className = "column-value-menu-close";
  closeButton.textContent = "×";
  closeButton.setAttribute("aria-label", "Close choices");
  headingRow.append(title, closeButton);

  const search = document.createElement("input");
  search.type = "search";
  search.className = "column-value-menu-search";
  search.placeholder = "Find a value…";
  search.setAttribute("aria-label", "Find a value in this column");
  search.autocomplete = "off";

  const notesOnlyLabel = document.createElement("label");
  notesOnlyLabel.className = "column-value-notes-only";
  const notesOnlyCheckbox = document.createElement("input");
  notesOnlyCheckbox.type = "checkbox";
  const notesOnlyText = document.createElement("span");
  notesOnlyText.textContent = "Only games with notes";
  notesOnlyLabel.append(notesOnlyCheckbox, notesOnlyText);

  const actions = document.createElement("div");
  actions.className = "column-value-menu-actions";
  const selectAllButton = document.createElement("button");
  selectAllButton.type = "button";
  selectAllButton.textContent = "Select all";
  const clearChoicesButton = document.createElement("button");
  clearChoicesButton.type = "button";
  clearChoicesButton.textContent = "Clear choices";
  actions.append(selectAllButton, clearChoicesButton);

  const list = document.createElement("div");
  list.className = "column-value-menu-list";
  list.setAttribute("role", "group");

  const message = document.createElement("div");
  message.className = "column-value-menu-message";
  message.setAttribute("aria-live", "polite");

  const footer = document.createElement("div");
  footer.className = "column-value-menu-footer";
  const selectedCount = document.createElement("span");
  selectedCount.className = "column-value-menu-selected-count";
  const doneButton = document.createElement("button");
  doneButton.type = "button";
  doneButton.className = "column-value-menu-done";
  doneButton.textContent = "Done";
  footer.append(selectedCount, doneButton);

  menu.append(headingRow, search, notesOnlyLabel, actions, list, message, footer);
  document.body.appendChild(menu);
  valueMenuElement = menu;

  search.addEventListener("input", renderColumnValueOptions);
  notesOnlyCheckbox.addEventListener("change", function () {
    if (!activeValueMenu) return;
    activeValueMenu.state.notesOnly = notesOnlyCheckbox.checked;
    commitActiveValueMenu();
    renderColumnValueOptions();
  });
  list.addEventListener("click", function (event) {
    const toggle = event.target.closest(".column-value-choice-toggle");
    if (!activeValueMenu || !toggle || !list.contains(toggle)) return;
    const value = toggle.dataset.value;
    const selected = new Set(activeValueMenu.state.selectedValues);
    const ignored = new Set(activeValueMenu.state.ignoredValues);
    const currentState = toggle.dataset.state;
    selected.delete(value);
    ignored.delete(value);
    if (currentState === "unchecked") selected.add(value);
    else if (currentState === "selected") ignored.add(value);
    activeValueMenu.state.selectedValues = Array.from(selected);
    activeValueMenu.state.ignoredValues = Array.from(ignored);
    commitActiveValueMenu();
    renderColumnValueOptions(value);
  });

  selectAllButton.addEventListener("click", function () {
    if (!activeValueMenu) return;
    activeValueMenu.state.selectedValues = activeValueMenu.options.map(function (item) { return item.value; });
    activeValueMenu.state.ignoredValues = [];
    commitActiveValueMenu();
    renderColumnValueOptions();
  });

  clearChoicesButton.addEventListener("click", function () {
    if (!activeValueMenu) return;
    activeValueMenu.state.selectedValues = [];
    activeValueMenu.state.ignoredValues = [];
    commitActiveValueMenu();
    renderColumnValueOptions();
  });

  function close() {
    closeColumnValueMenu(true);
  }
  closeButton.addEventListener("click", close);
  doneButton.addEventListener("click", close);

  document.addEventListener("pointerdown", function (event) {
    if (!activeValueMenu) return;
    if (menu.contains(event.target) || activeValueMenu.button.contains(event.target)) return;
    closeColumnValueMenu(false);
  });

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && activeValueMenu) closeColumnValueMenu(true);
  });

  document.addEventListener("scroll", function (event) {
    if (!activeValueMenu || menu.contains(event.target)) return;
    positionColumnValueMenu();
  }, true);
  window.addEventListener("resize", positionColumnValueMenu);

  return menu;
}

function openColumnValueMenu(field, title, button, success) {
  const menu = ensureColumnValueMenu();
  activeValueMenu = {
    field: field,
    title: title,
    button: button,
    success: success,
    state: getColumnFilterState(field),
    options: getColumnValueOptions(field),
  };

  menu.querySelector(".column-value-menu-title").textContent = "Filter: " + title;
  menu.querySelector(".column-value-menu-search").value = "";
  const notesOnlyLabel = menu.querySelector(".column-value-notes-only");
  const notesOnlyCheckbox = notesOnlyLabel.querySelector("input");
  notesOnlyLabel.hidden = field !== "c0";
  notesOnlyCheckbox.checked = field === "c0" && activeValueMenu.state.notesOnly;
  menu.hidden = false;
  button.setAttribute("aria-expanded", "true");
  renderColumnValueOptions();
  positionColumnValueMenu();
  menu.querySelector(".column-value-menu-search").focus();
}

function renderColumnValueOptions(focusValue) {
  if (!activeValueMenu || !valueMenuElement) return;

  const menu = valueMenuElement;
  const search = menu.querySelector(".column-value-menu-search").value.trim().toLocaleLowerCase();
  const list = menu.querySelector(".column-value-menu-list");
  const message = menu.querySelector(".column-value-menu-message");
  const selected = new Set(activeValueMenu.state.selectedValues);
  const ignored = new Set(activeValueMenu.state.ignoredValues);
  const matches = activeValueMenu.options.filter(function (option) {
    const label = option.value === "" ? "(blank)" : option.value;
    return label.toLocaleLowerCase().includes(search);
  });
  const visible = matches.slice(0, 250);

  list.replaceChildren();
  visible.forEach(function (option) {
    const label = document.createElement("div");
    label.className = "column-value-choice";
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "column-value-choice-toggle";
    toggle.dataset.value = option.value;
    const state = selected.has(option.value) ? "selected" : (ignored.has(option.value) ? "ignored" : "unchecked");
    toggle.dataset.state = state;
    toggle.setAttribute("role", "checkbox");
    toggle.setAttribute("aria-checked", state === "ignored" ? "mixed" : String(state === "selected"));
    const choiceLabel = option.value === "" ? "blank" : option.value;
    toggle.setAttribute("aria-label", choiceLabel + (state === "unchecked" ? ": deselected" : state === "selected" ? ": selected; click to ignore" : ": ignored; click to deselect"));
    toggle.title = state === "unchecked" ? "Click to select; click again to ignore" : state === "selected" ? "Selected; click again to ignore" : "Ignored; click again to clear";
    toggle.textContent = state === "selected" ? "✓" : (state === "ignored" ? "×" : "");
    const text = document.createElement("span");
    text.className = "column-value-choice-label";
    text.textContent = option.value === "" ? "(blank)" : option.value;
    const count = document.createElement("span");
    count.className = "column-value-choice-count";
    count.textContent = option.count.toLocaleString();
    label.append(toggle, text, count);
    list.appendChild(label);
  });

  if (!matches.length) {
    message.textContent = "No values match that search.";
  } else if (matches.length > visible.length) {
    message.textContent = "Showing the first 250 of " + matches.length.toLocaleString() + " values. Search to narrow the list.";
  } else {
    message.textContent = matches.length.toLocaleString() + " values";
  }

  const statusParts = [];
  if (selected.size) statusParts.push(selected.size.toLocaleString() + " selected");
  if (ignored.size) statusParts.push(ignored.size.toLocaleString() + " ignored");
  if (!statusParts.length) statusParts.push("No value filter");
  if (activeValueMenu.state.notesOnly) statusParts.push("notes only");
  menu.querySelector(".column-value-menu-selected-count").textContent = statusParts.join(" · ");
  if (focusValue !== undefined) {
    const focusTarget = Array.from(list.querySelectorAll(".column-value-choice-toggle")).find(function (toggle) {
      return toggle.dataset.value === focusValue;
    });
    if (focusTarget) focusTarget.focus();
  }
}

function commitActiveValueMenu() {
  if (!activeValueMenu) return;
  const state = activeValueMenu.state;
  activeValueMenu.success({
    query: state.query,
    selectedValues: state.selectedValues.slice(),
    ignoredValues: state.ignoredValues.slice(),
    notesOnly: state.notesOnly,
  });
  updateChoicesButton(activeValueMenu.button, state, activeValueMenu.title);
  updateDuplicateFilterWarning();
  updateFilteredCardsButton();
  scheduleColumnFilterUsage(activeValueMenu.field, activeValueMenu.title, state);
}

function positionColumnValueMenu() {
  if (!activeValueMenu || !valueMenuElement || valueMenuElement.hidden) return;
  const menu = valueMenuElement;

  if (window.matchMedia("(max-width: 600px)").matches) {
    menu.style.left = "";
    menu.style.top = "";
    menu.style.transform = "";
    return;
  }

  menu.style.transform = "none";
  const rect = activeValueMenu.button.getBoundingClientRect();
  const width = menu.offsetWidth;
  const height = menu.offsetHeight;
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
  let top = rect.bottom + 6;
  if (top + height > window.innerHeight - 8) top = rect.top - height - 6;
  top = Math.max(8, Math.min(top, window.innerHeight - height - 8));
  menu.style.left = left + "px";
  menu.style.top = top + "px";
}

function closeColumnValueMenu(returnFocus) {
  if (!activeValueMenu || !valueMenuElement) return;
  const button = activeValueMenu.button;
  valueMenuElement.hidden = true;
  button.setAttribute("aria-expanded", "false");
  activeValueMenu = null;
  if (returnFocus) button.focus();
}

function clearColumnFilters() {
  columnFilterStates.forEach(function (state) {
    state.query = "";
    state.selectedValues = [];
    state.ignoredValues = [];
    state.notesOnly = false;
  });
  columnFilterControls.forEach(function (control, field) {
    control.input.value = "";
    updateChoicesButton(control.button, getColumnFilterState(field), field);
  });
  closeColumnValueMenu(false);
  if (comparisonFilterSelect) comparisonFilterSelect.value = "";
  updateDuplicateFilterWarning();
  updateFilteredCardsButton();
}

function normalizeResponse(payload) {
  if (!Array.isArray(payload.headers) || !Array.isArray(payload.rows)) {
    throw new Error("The endpoint response must contain headers and rows arrays.");
  }

  searchableFields = payload.headers.map(function (_header, index) {
    return "c" + index;
  });
  databaseHeaders = payload.headers.map(function (header, index) {
    const label = header == null ? "" : String(header).replace(/\?+/g, "").trim();
    return label || "Column " + (index + 1);
  });
  comparisonFilterField = "";
  payload.headers.some(function (header, index) {
    if (String(header == null ? "" : header).replace(/\?+/g, "").trim().toLocaleLowerCase() !== "comparison") return false;
    comparisonFilterField = "c" + index;
    return true;
  });

  const isPhone = window.matchMedia("(max-width: 600px)").matches;

  // Reserve enough room for the full heading and the sort/hide controls.
  const headerMeasure = document.createElement("canvas").getContext("2d");
  if (headerMeasure) headerMeasure.font = '700 14px "IBM Plex Sans", Arial, sans-serif';
  const columns = payload.headers.map(function (header, index) {
    const normalizedHeader = cleanGameValue(header).replace(/[?]/g, "").replace(/\s+/g, " ").toLocaleLowerCase();
    const definition = {
      title: databaseHeaders[index],
      field: "c" + index,
      visible: index === 0 || (index !== 48 && !hiddenColumnFields.has("c" + index)),
      headerFilter: createColumnHeaderFilter,
      headerFilterFunc: function (filterValue, cellValue, rowData) {
        return combinedColumnHeaderFilter(filterValue, cellValue, rowData, "c" + index);
      },
      headerFilterLiveFilter: false,
      headerSort: true,
      sorter: "string",
      minWidth: index === 0
        ? (isPhone ? 130 : 190)
        : (isPhone ? 90 : 115),
      frozen: index === 0,
      hozAlign: index === 0 ? "left" : "center",
      headerHozAlign: index === 0 ? "left" : "center",
      formatter: index === 0
        ? gameNameFormatter
        : (LINK_COLUMNS.has(index)
          ? linkFormatter
          : (normalizedHeader === "multiplayer"
            ? function (cell) { return formatMultiplayerSummary(cell.getValue()); }
            : textFormatter)),
    };

    if (index === 1) {
      definition.sorter = function (a, b, aRow, bRow) {
        const aData = aRow.getData();
        const bData = bRow.getData();
        const aText = a == null ? "" : String(a).trim();
        const bText = b == null ? "" : String(b).trim();
        const aUrl = String(aData.url1 || "").trim();
        const bUrl = String(bData.url1 || "").trim();
        const aHasData = Boolean(aText || aUrl);
        const bHasData = Boolean(bText || bUrl);

        // This is a grouping sort: rows with Video Links first, blanks last.
        // Return 0 within each group so the secondary Game Name sort can order them.
        if (aHasData === bHasData) return 0;
        return aHasData ? -1 : 1;
      };
    }

    if (index === 48) {
      definition.sorter = function (a, b) {
        const aText = a == null ? "" : String(a).trim();
        const bText = b == null ? "" : String(b).trim();
        const aTime = Date.parse(aText);
        const bTime = Date.parse(bText);
        const aValid = Number.isFinite(aTime);
        const bValid = Number.isFinite(bTime);
        if (aValid && bValid) return aTime - bTime;
        if (aValid !== bValid) return aValid ? 1 : -1;
        return aText.localeCompare(bText, undefined, { numeric: true, sensitivity: "base" });
      };
    }

    if (index >= 3) {
      const title = String(databaseHeaders[index] || "");
      const textWidth = headerMeasure ? headerMeasure.measureText(title).width : title.length * 9;
      definition.minWidth = isPhone ? 80 : 90;
      definition.width = Math.max(definition.minWidth, Math.ceil(textWidth) + 70);
    }
    if (index === 0) definition.width = isPhone ? 150 : 230;
    return definition;
  });

  columns.push({ title: "", field: RELEASE_DATE_NEWEST_SORT_FIELD, visible: false, headerSort: false, sorter: "number" }, {
    title: "", field: RELEASE_DATE_OLDEST_SORT_FIELD, visible: false, headerSort: false, sorter: "number"
  });

  const data = payload.rows.filter(Array.isArray).map(function (row) {
    const record = {};
    payload.headers.forEach(function (_header, index) {
      const cell = row[index];
      const cellObject = cell && typeof cell === "object" ? cell : { text: cell, url: null };
      record["c" + index] = cellObject.text == null ? "" : String(cellObject.text);
      if (LINK_COLUMNS.has(index)) record["url" + index] = cellObject.url || "";
      if (index === 0) record.note0 = String(cellObject.note || "");
    });
    record._searchText = searchableFields.map(function (field) {
      return String(record[field] || "").toLocaleLowerCase();
    }).join("\u0000");
    return record;
  });

  data.forEach(function (record) {
    const timestamp = parseReleaseDateSortTimestamp(record.c4);
    record[RELEASE_DATE_NEWEST_SORT_FIELD] = Number.isFinite(timestamp) ? timestamp : -1;
    record[RELEASE_DATE_OLDEST_SORT_FIELD] = Number.isFinite(timestamp) ? timestamp : Number.MAX_SAFE_INTEGER;
  });

  // Establish the default order before Tabulator initializes. This avoids
  // multi-sort precedence differences: YouTube-linked games first, then names A-Z.
  function videoLinkPriority(record) {
    const label = String(record.c1 || "").trim();
    const url = String(record.url1 || "").trim();
    if (/youtube|youtu\.be/i.test(label + " " + url)) return 0;
    if (label || url) return 1;
    return 2;
  }

  data.sort(function (a, b) {
    const priorityDifference = videoLinkPriority(a) - videoLinkPriority(b);
    if (priorityDifference !== 0) return priorityDifference;
    return String(a.c0 || "").localeCompare(String(b.c0 || ""), undefined, {
      sensitivity: "base",
      numeric: true,
    });
  });

  databaseRows = data;
  return { columns: columns, data: data };
}

const NON_DATA_VALUES = new Set(["n", "none", "na", "n/a"]);

function formatMultiplayerSummary(value) {
  const modes = splitGameTags(value);
  if (!modes.length) return cleanGameValue(value);

  const priority = modes.filter(function (mode) { return /\bMMO\b|\bPvP\b/i.test(mode); });
  const regular = modes.filter(function (mode) { return !/\bMMO\b|\bPvP\b/i.test(mode); });
  const selected = [];
  priority.forEach(function (mode) {
    const label = /\bPvP\b/i.test(mode) ? "PvP" : mode;
    if (!selected.includes(label)) selected.push(label);
  });
  regular.forEach(function (mode) {
    if (selected.length < 2 && !selected.includes(mode)) selected.push(mode);
  });
  const hiddenCount = modes.length - selected.length;
  return selected.join(", ") + (hiddenCount > 0 ? " +" + hiddenCount : "");
}

function cleanGameValue(value) {
  return String(value == null ? "" : value).trim();
}

function parseReleaseDateSortTimestamp(value) {
  const text = cleanGameValue(value);
  if (!text) return NaN;
  const quarter = text.match(/^Q([1-4])\s+(\d{4})$/i);
  if (quarter) return new Date(Number(quarter[2]), (Number(quarter[1]) - 1) * 3 + 1, 15).getTime();
  if (/^\d{4}$/.test(text)) return new Date(Number(text), 0, 1).getTime();
  const timestamp = Date.parse(text);
  return Number.isFinite(timestamp) ? timestamp : NaN;
}

function isMeaningfulGameValue(value) {
  const cleaned = cleanGameValue(value);
  return Boolean(cleaned) && !NON_DATA_VALUES.has(cleaned.toLocaleLowerCase());
}

function findSurpriseCardFields() {
  const normalizedHeaders = databaseHeaders.map(function (header) {
    return cleanGameValue(header).replace(/[?]/g, "").replace(/\s+/g, " ").toLocaleLowerCase();
  });
  const comparison = normalizedHeaders.findIndex(function (header) {
    return header === "comparison";
  });
  let gameTypes = [];
  let themes = [];
  normalizedHeaders.forEach(function (header, index) {
    if (/^(?:main\s+)?game\s+type(?:\s+\d+)?$/.test(header)) gameTypes.push(index);
    if (/^(?:main\s+)?theme(?:\s+\d+)?$/.test(header)) themes.push(index);
  });
  if (!gameTypes.length) gameTypes = [6, 7, 8].filter(function (index) { return index < databaseHeaders.length; });
  if (!themes.length) themes = [42, 43].filter(function (index) { return index < databaseHeaders.length; });
  return { comparison: comparison, gameTypes: gameTypes, themes: themes };
}

function hasAtLeastThreeDataPoints(row) {
  let count = 0;
  const eligibleFields = [];
  for (let index = 5; index <= 38; index += 1) eligibleFields.push("c" + index);
  eligibleFields.push(FREE_TO_PLAY_FIELD, STEAM_DECK_STATUS_FIELD);

  for (const field of eligibleFields) {
    const value = cleanGameValue(row[field]);
    if (!value || NON_DATA_VALUES.has(value.toLocaleLowerCase())) continue;
    count += 1;
    if (count >= 3) return true;
  }
  return false;
}

function normalizeDefinitionTerm(value) {
  return String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function applySurpriseDefinitionTooltip(element, term) {
  if (!element || !term) return;
  try {
    element.dataset.definitionTerm = term;
    const definition = surpriseDefinitions.get(normalizeDefinitionTerm(term));
    if (!definition) return;
    element.title = definition;
    element.tabIndex = 0;
    element.setAttribute("aria-label", term + ". " + definition);
  } catch (_error) {
    // Tooltip support must never prevent the Surprise Me card from opening.
  }
}

const SURPRISE_DEFINITION_ENTRIES = [["Early Access","For sale prior to full 1.0 release for public to play."],["Full Release","Game has been launched as it's 1.0 release or higher."],["Not Released","Not yet available for sale."],["Unlisted Playtest","Game has a playtest running, but cannot be search for by name."],["Delisted","Removed from sale and search. Existing owners may still have access."],["Roguelike","Has no \"out of run\" progression. All upgrades/items/etc are obtained within a run and do not carry over to future. Examples: ADOM, Caves of Qud, Spelunky."],["Roguelite","Has progression outside of the run that affects future runs, and sometimes bonuses that carry over from prior runs. Examples: Vampire Survivors, Hades, The Binding of Isaac."],["Action","Real-time movement and combat where timing and reflexes matter. Can also be a secondary type for most bullet heaven and bullet hell games. Example: Hades, Ravenswatch, Shape of Dreams."],["Arcade/Parlor/Casino","Games build as slot machines, casino style card games, like poker, pachinko, plinko, or pinball. Example: Slots & Daggers, Cloverpit, Balatro, Ballionaire, Ball x Pit, Dungeon Clawler."],["Auto-Battler","Players choose units or upgrades, then combat largely plays out automatically. Example: Eslabong, Necrosmith."],["Beat ’em Up","Close-combat action against groups of enemies, often through staged levels. Example: Absolum, Mexican Ninja, Lost Castle."],["Board Game","Digital play based on board-game rules, turns, or pieces."],["Bullet Heaven","Survivor style game usually against growing hordes of enemies. In Hevean games, the player is the largest source of on-screen attacks. Example: Vampire Survivors, Death Must Die."],["Bullet Hell","A shooter focused on dodging dense patterns of projectiles and attacks. Example: Enter the Gungeon, Nuclear Throne."],["City/Colony","Building or managing a settlement and its people or resources."],["Deckbuilder","Building and improving a deck is a central part of play. Could also include dice and other items similar. Example: Balatro, Slay the Spire, Monster Train."],["Dice","Dice rolls or dice-based choices drive important game actions. Example: Perfect Dice."],["Extraction","Collecting loot or completing an objective, then escaping with it. Example: Hellforged, Tower of Babel: Survivors of Chaos, Riftstorm."],["Factory/Automation","Building systems or production lines that gather, process, and move resources."],["Fighting","Combat centered on character movesets, matchups, and attacks. Example: Trials of Valor"],["Flying","Piloting or flying is central to movement and play. Example: Whisker Squadron Survivor"],["Game Show","Challenges or competitions presented in a game-show style ."],["Management","Planning and overseeing people, resources, or an organization."],["Other","Use when none of the listed base types describes the main gameplay well."],["Platformer","Moving and jumping across platforms and obstacles is central. Example: Dead Cells, Rogue Legacy."],["Puzzle","Solving logic, spatial, or rule-based challenges is central."],["RTS","Real-Time Strategy: players issue orders and manage resources while the action continues in real time. Example: Grit & Valor 1949"],["Shmup","“Shoot ’em up”: a shooter focused on moving through levels while firing at waves of enemies. Most commonly a flying game. Example: Star of Providence, The Void Rains Upon Her Hear"],["Shooter","A game where aiming and ranged attacks are a main part of play. Example: SULFUR, Risk of Rain 2, Returnal."],["Simulator","A game focused on modeling an activity, vehicle, or system."],["Skill","A game focused on precision, timing, or mastering a demanding challenge."],["Sports","A game based on playing or managing a sport. Example: Tape to Tape, RoboDunk, Grit Shot."],["Tower Defense","Players place defenses to stop enemies from reaching a goal. Example: Drill Core, Rogue Tower, Monsters Are Coming!"],["Traditional","A traditional roguelike style, commonly turn-based, grid-based, procedural generation, and permadeath. Example: ADOM, Cogmind, Moonring"],["Turn Based","Players take actions in turns rather than acting continuously in real time. Example: Caves of Qud, ADOM, Dungeons of Dredmor, Into The Breach"],["Vehicle (Boat)","Controlling a boat is a major part of play. Example: Sea of Survivors, Pirate Twist, Fluffy Sailors."],["Vehicle (Ground)","Controlling a ground vehicle is a major part of play. Example: TerraTech Legion, Spinwave Survivors, Wanderburg"],["Hades-Like","Fast action runs with upgrades and a strong progression loop. Usually first classified as an Action roguelite."],["TBOI-Like","Refers to The Binding of Isaac style: room to room maps, unlockable upgrades, and usually bullet hell style combat."],["ETG-Like","Refers to Enter the Gungeon style: room-based shooting and projectile dodging. ."],["VS-Like","Refers to Vampire Survivors style: surviving enemy waves while building up attacks and upgrades."],["Dead Cells-Like","Side-scrolling platformer action runs with responsive combat and lasting unlocks."],["STS-Like","Refers to Slay the Spire style: turn-based combat built around cards and deck choices."],["Ziggurat-Like","First-person action runs using weapons or magic against enemy waves. Usually involves completing a room to get to the next."],["Spelunky-Like","Platforming through dangerous, randomized levels where traps and careful movement matter."],["ROR2-Like","Refers to Risk of Rain 2 style. 3rd action combat versus waves of enemies."],["Brotato-Like","Round based survival runs with waves of enemies and build choices between waves . Contained box map."],["DMD-Like","Refers to Death Must Die style. Isometric bullet heaven with endless map edges and contained boss fights."],["Megabonk-Like","3D bullet heaven action with large enemy groups and run-based builds."],["COTL-Like","A room to room action roguelike. Doesn't have to have the faming/management etc..."],["Alien","Focused on extraterrestrial beings or worlds."],["Angels /Demons","Any theme where these creatures are central to the story or gameplay. Does not have to be both."],["Anime","Uses anime-inspired character design or presentation. Example: Spellbook Demonslayers."],["Cartoony","Uses exaggerated, playful, cartoon-style visuals."],["Cthulhu","Any theme that is similar or borrows from HP Lovecraft themes."],["Cyberpunk","A high-tech world with themes such as corporate control, cybernetics, or urban decay."],["Fantasy","Uses magic, mythical beings, or an invented fantasy world."],["Futuristic","Anything considered past the current Modern day themes, expect if it's considered Post Apocalyptic or Cyberpunk."],["History/History-like","Draws on real historical periods, people, or events. Example: 100 Bodies In The Grass"],["Horror","Aims to create fear, dread, or tension."],["Martial Arts/Fighting","Emphasizes martial arts, hand-to-hand combat, or fighting styles. Example: Karate Survivor."],["Medieval Style","Uses a medieval-inspired world, equipment, or society ."],["Military/Gun","Features military settings, firearms, or combat operations."],["Mining","Centers on extracting or working with underground resources."],["Modern Day","Set in a recognizable present-day world."],["Nordic/Norse","Draws on Nordic settings or Norse mythology. Example: Jotunnslayer: Hordes of Hel."],["Not Applicable","No particular setting or theme is important to the game."],["Pirate","Anything related to pirates."],["Post Apocalyptic","Set during or after a civilization-ending disaster."],["Robot/Mech","Features robots, piloted machines, or mechanical characters. Example: Grit and Valor – 1949."],["Sci-Fi","Uses imagined future technology, space travel, or scientific ideas."],["Space","Anything taking place in, or related to Space, that isn't Sci-Fi."],["Steampunk","Combines historical-inspired settings with steam-powered or clockwork technology. Example: Lost in Random: The Eternal Die."],["Time Travel","Travel between different times is central to the story or gameplay."],["Vampire","Features Vampires as a central threat or subject."],["Zombie","Features zombies as a central threat or subject. ."],["None","No multiplayer play mode."],["Online Co-Op","Players work together over the internet."],["LAN Only","Multiplayer is limited to a local network."],["Couch Co-Op","Players cooperate together on the same device or in the same room."],["Split Screen","The screen is divided so local players can each see their own view."],["Calendar Based Challenges","Any challenge, quest, or mode that changes on a Daily, Weekly, or Monthly Basis"],["Leaderboards","Score tables that let players compare results, globally or with friends."],["1st Person","The view is from the character’s eyes. Example: SULFUR, Barony"],["3rd Person","The camera follows behind or around the character. Example: Risk of Rain 2, GODBREAKERS, Returnal, SWAPMEAT."],["Top down","The camera looks down from above. Example: Neon Chrome."],["Isometric","The world is shown from an angled overhead view. Example: Hades, Sworn, Ravenswatch, Entropy Survivors, Sodaman."],["Flat/Static","A fixed or flat view that does not follow the character in a 3D space. Example: Brotato, NIMRODS"],["Realistic","Aims for lifelike characters, environments, or materials. Example: Jotunnslayer: Hordes of Hel"],["Fantasy Non-Realistic","Uses imaginative fantasy visuals rather than lifelike ones. Example: Astral Ascent."],["Pixel","Uses visible pixel-art shapes and textures. Example: Death Must Die."],["Old School/Retro","Intentionally recalls the look of older games. Example: Karate Survivor."],["Geometric","Builds the visual style around simple geometric shapes. Example: Nova Drift"],["Comic/Anime/Manga","Uses comic-book or anime-inspired art. Example: Void Scrappers, Sworn, Forgive Me Father."],["Futuristic/Cyber","Uses high-tech, futuristic, or cyber-inspired visuals."],["Room to Room","Play moves between separate connected rooms. Example: The Binding of Isaac"],["Endless Edges","The playable area continues or wraps beyond the visible edges. Example: Death Must Die."],["Contained Box/Area","Play takes place within a bounded arena. Example: Karate Survivor, Nuclear Throne, Brotato."],["Guided","The map leads players along a defined route that usually doesn't change."],["Pre-Shaped","Maps use designed layouts rather than being entirely assembled at random. Example: NIMRODS."],["Number of Characters","The count of distinct playable characters or classes."],["Number of Maps","The count of distinct maps or main areas."],["Sub Maps per Main Map","The number of smaller areas associated with each main map. For example, you are in the Snow biome, and there's 5 playable maps in that area."],["Random Maps","Whether the game can generate different map layouts between runs. Example: ADOM."],["DLC","Paid downloadable content released in addition to the base game."],["Deckbuilding","Whether choosing, collecting, or improving a card, dice, or deck of other items is a gameplay feature. Example: Balatro, Monster Train, Slay The Spire"],["Timer","Describes how the game tracks time or run progress: None — No relevant timer."],["Count down","Time decreases toward 0. Can have extended overtime. Example: Jotunnslayer: Hordes of Hel."],["Count up","Timer goes up to a defined ending time."],["Kill Count","Runs completion is based on amount of kills in order to get to a boss. Example: Soulstone Survivors"],["Time Limit","The amount of time in a round. Varied means the limit differs by mode, stage, or run."],["Hyper Mode","An optional mode or setting that changes the speed of the game, both affecting the timer and actual play speed."],["Endless Option","And option or mode to continue after the timer or goal has ended."],["Difficulty Options","Whether players can choose or adjust the challenge level."],["Auto-Fire","Whether attacks can fire automatically without pressing a button. Example: Vampire Survivors."],["Auto-Target","Whether the game automatically chooses a target for attacks. Example: Vampire Survivors."],["Survivor Squad","Gameplay features a squad of units or classes, instead of a single one. Example: Yet Another Zombie Survivors, or I am Legion: Survivors."],["ARPG Loot","Gameplay features randomized loot drops or other unlockables that can be retained and equipped for future runs. Example: Hellforged, or Tower of Babel: Survivors of Chaos."],["Inv Slot Manager","Gameplay features placing items or other unlockables into an inventory in certain patterns to get upgrades. Example: Hell Clock, or God of Weapons"],["Controller Support","If the game has Full, Partial, or no controller support without installing other programs."],["1-Handed","Game can be played 1 handed, without having to move the hand to other devices or to opposite side of the keyboard."],["Apocalyptic","Set during or after a civilization-ending disaster."],["Cartooony","Uses exaggerated, playful, cartoon-style visuals."]];

function loadSurpriseDefinitions() {
  if (!surpriseDefinitionsPromise) {
    try {
      surpriseDefinitions = new Map(SURPRISE_DEFINITION_ENTRIES.map(function (entry) {
        return [normalizeDefinitionTerm(entry[0]), entry[1]];
      }));
      document.querySelectorAll("[data-definition-term]").forEach(function (element) {
        applySurpriseDefinitionTooltip(element, element.dataset.definitionTerm);
      });
    } catch (_error) {
      surpriseDefinitions = new Map();
    }
    surpriseDefinitionsPromise = Promise.resolve(surpriseDefinitions);
  }
  return surpriseDefinitionsPromise;
}

function createSurpriseDialog() {
  if (surpriseDialogParts) return surpriseDialogParts;

  const dialog = document.createElement("dialog");
  dialog.className = "surprise-dialog";
  dialog.setAttribute("aria-label", "Surprise game");

  const layout = document.createElement("div");
  layout.className = "surprise-dialog-layout";

  const previousButton = document.createElement("button");
  previousButton.type = "button";
  previousButton.className = "surprise-nav-button surprise-previous";
  previousButton.setAttribute("aria-label", "Previous surprise game");
  previousButton.title = "Previous game";
  previousButton.textContent = "←";
  previousButton.hidden = true;
  previousButton.addEventListener("click", function () { moveSurpriseHistory(-1); });

  const nextButton = document.createElement("button");
  nextButton.type = "button";
  nextButton.className = "surprise-nav-button surprise-next";
  nextButton.setAttribute("aria-label", "Another random game");
  nextButton.title = "Another random game";
  nextButton.textContent = "→";
  nextButton.addEventListener("click", function () { moveSurpriseHistory(1); });

  const card = document.createElement("article");
  card.className = "surprise-card";

  const cardHeader = document.createElement("header");
  cardHeader.className = "surprise-card-header";
  const heading = document.createElement("div");
  heading.className = "surprise-game-heading";
  const title = document.createElement("h2");
  title.className = "surprise-game-title";
  const note = document.createElement("p");
  note.className = "surprise-game-note";
  note.hidden = true;
  const closeButton = document.createElement("button");
  closeButton.type = "button";
  closeButton.className = "surprise-close";
  closeButton.setAttribute("aria-label", "Close surprise game card");
  closeButton.textContent = "×";
  closeButton.addEventListener("click", function () { dialog.close(); });
  heading.append(title, note);
  cardHeader.append(heading, closeButton);

  const body = document.createElement("div");
  body.className = "surprise-card-body";
  const actions = document.createElement("div");
  actions.className = "surprise-card-actions";
  const favoriteButton = document.createElement("button");
  favoriteButton.type = "button";
  favoriteButton.className = "surprise-favorite-button";
  favoriteButton.addEventListener("click", function () {
    if (surpriseDialogParts && surpriseDialogParts.currentRow) toggleWantToPlay(surpriseDialogParts.currentRow);
  });
  const compareButton = document.createElement("button");
  compareButton.type = "button";
  compareButton.className = "surprise-compare-button";
  compareButton.addEventListener("click", function () {
    if (surpriseDialogParts && surpriseDialogParts.currentRow) toggleCompareSelection(surpriseDialogParts.currentRow);
  });
  const shareButton = document.createElement("button");
  shareButton.type = "button";
  shareButton.className = "surprise-share-button";
  shareButton.textContent = "Share this game card";
  const shareInput = document.createElement("input");
  shareInput.type = "text";
  shareInput.className = "surprise-share-link";
  shareInput.readOnly = true;
  shareInput.hidden = true;
  shareInput.setAttribute("aria-label", "Share link for this game card");
  shareButton.addEventListener("click", function () {
    if (surpriseDialogParts && surpriseDialogParts.currentRow) {
      copyGameCardLink(surpriseDialogParts.currentRow, shareButton, shareInput);
    }
  });
  actions.append(favoriteButton, compareButton, shareButton);
  installDiscordCardActions(actions, function () { return surpriseDialogParts && surpriseDialogParts.currentRow; });
  const primary = document.createElement("section");
  primary.className = "surprise-primary-fields";
  primary.setAttribute("aria-label", "Game summary");
  const tags = document.createElement("section");
  tags.className = "surprise-tags";
  tags.setAttribute("aria-label", "Comparison and themes");
  const details = document.createElement("section");
  details.className = "surprise-details";
  details.setAttribute("aria-label", "Game details");
  const links = document.createElement("section");
  links.className = "surprise-links";
  links.setAttribute("aria-label", "Game links and thumbnails");
  const submitMissingDataLink = document.createElement("a");
  submitMissingDataLink.className = "surprise-submit-missing";
  submitMissingDataLink.href = SUBMISSION_FORM_URL;
  submitMissingDataLink.target = "_blank";
  submitMissingDataLink.rel = "noopener noreferrer";
  submitMissingDataLink.textContent = "Submit missing data for this game!";
  body.append(actions, shareInput, primary, tags, details, links, submitMissingDataLink);
  card.append(cardHeader, body);

  layout.append(previousButton, card, nextButton);
  dialog.appendChild(layout);
  document.body.appendChild(dialog);
  dialog.addEventListener("click", function (event) {
    if (event.target === dialog) dialog.close();
  });

  surpriseDialogParts = {
    dialog: dialog,
    previousButton: previousButton,
    nextButton: nextButton,
    body: body,
    title: title,
    note: note,
    primary: primary,
    tags: tags,
    details: details,
    links: links,
    favoriteButton: favoriteButton,
    compareButton: compareButton,
    shareButton: shareButton,
    shareInput: shareInput,
    currentRow: null,
  };
  return surpriseDialogParts;
}

function updateWantToPlayButton() {
  if (!wantToPlayFilterButton) wantToPlayFilterButton = document.getElementById("want-to-play-filter");
  if (!wantToPlayFilterButton) return;
  const count = favoriteGameKeys.size;
  wantToPlayFilterButton.textContent = "Want to play (" + count.toLocaleString() + ")";
  wantToPlayFilterButton.hidden = count === 0 && !wantToPlayModeActive;
  wantToPlayFilterButton.disabled = count === 0 && !wantToPlayModeActive;
  wantToPlayFilterButton.setAttribute("aria-pressed", String(wantToPlayModeActive));
}

function updateCompareButton() {
  if (!compareSelectedButton) compareSelectedButton = document.getElementById("compare-selected-games");
  if (!clearCompareButton) clearCompareButton = document.getElementById("clear-compare-selection");
  if (!compareSelectedButton) return;
  const count = selectedCompareRows.length;
  compareSelectedButton.textContent = "Compare selected (" + count + "/3)";
  compareSelectedButton.hidden = count === 0;
  compareSelectedButton.disabled = count < 2;
  compareSelectedButton.title = count < 2 ? "Select at least two games to compare." : "Compare the selected games side by side.";
  if (clearCompareButton) {
    clearCompareButton.hidden = count === 0;
    clearCompareButton.title = "Remove all selected games from comparison.";
  }
}

function clearCompareSelection() {
  if (!selectedCompareRows.length) return;
  selectedCompareRows = [];
  updateCompareButton();
  if (surpriseDialogParts && surpriseDialogParts.currentRow) {
    updateSurpriseCardActionButtons(surpriseDialogParts.currentRow);
  }
  if (compareDialogParts) renderCompareCards();
  setStatus("Comparison selection cleared.", false);
}
function updateSurpriseCardActionButtons(row) {
  if (!surpriseDialogParts) return;
  const key = favoriteKeyForGame(row);
  const favorite = favoriteGameKeys.has(key);
  const selected = selectedCompareRows.some(function (candidate) { return favoriteKeyForGame(candidate) === key; });
  surpriseDialogParts.favoriteButton.textContent = favorite ? "♥ Want to play" : "♡ Want to play";
  surpriseDialogParts.favoriteButton.setAttribute("aria-pressed", String(favorite));
  surpriseDialogParts.compareButton.textContent = selected ? "Remove from Compare" : "Add to Compare";
  surpriseDialogParts.compareButton.setAttribute("aria-pressed", String(selected));
  surpriseDialogParts.compareButton.disabled = !selected && selectedCompareRows.length >= 3;
  surpriseDialogParts.currentRow = row;
  surpriseDialogParts.shareInput.value = "";
  surpriseDialogParts.shareInput.hidden = true;
  surpriseDialogParts.shareButton.textContent = "Share this game card";
}

function toggleWantToPlay(row) {
  const key = favoriteKeyForGame(row);
  if (!key) return;
  if (favoriteGameKeys.has(key)) favoriteGameKeys.delete(key);
  else favoriteGameKeys.add(key);
  saveFavoriteGameKeys();
  updateWantToPlayButton();
  updateSurpriseCardActionButtons(row);
  if (wantToPlayModeActive && table) {
    if (!favoriteGameKeys.size) {
      wantToPlayModeActive = false;
      if (wantToPlayFilterButton) wantToPlayFilterButton.setAttribute("aria-pressed", "false");
      applyGlobalSearch();
    } else {
      table.setFilter(globalSearchFilter);
    }
  }
}

function toggleCompareSelection(row) {
  const key = favoriteKeyForGame(row);
  const index = selectedCompareRows.findIndex(function (candidate) { return favoriteKeyForGame(candidate) === key; });
  if (index >= 0) selectedCompareRows.splice(index, 1);
  else if (selectedCompareRows.length >= 3) {
    setStatus("You can compare up to three games at a time. Remove one before adding another.", true);
    return;
  } else selectedCompareRows.push(row);
  updateCompareButton();
  updateSurpriseCardActionButtons(row);
  if (compareDialogParts) renderCompareCards();
}

function appendSurpriseSectionHeading(parent, headingText) {
  const heading = document.createElement("h3");
  heading.className = "surprise-section-heading";
  heading.textContent = headingText;
  parent.appendChild(heading);
}

function getUpcomingOnePointZero(row, headers, today) {
  const statusIndex = headers.findIndex(header => /^1\s*\.\s*0\s+release(?:d)?(?:\s+status)?\s*\??$/i.test(header.trim()));
  const dateIndex = headers.findIndex(header => /^date\s*\??$/i.test(header.trim()));
  if (statusIndex < 0 || dateIndex < 0 || cleanGameValue(row["c" + statusIndex]).toLowerCase() !== "early access") return "";
  const text = cleanGameValue(row["c" + dateIndex]);
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  const named = /^([A-Za-z]+) (\d{1,2}),? (\d{4})$/.exec(text);
  const months = "january february march april may june july august september october november december".split(" ");
  const month = named ? months.findIndex(value => [value, value.slice(0, 3)].includes(named[1].toLowerCase())) + 1 : 0;
  const parts = iso ? [+iso[1], +iso[2], +iso[3]] : us ? [+us[3], +us[1], +us[2]] : month ? [+named[3], month, +named[2]] : [];
  if (!parts.length) return "";
  const [year, monthNumber, day] = parts;
  const date = new Date(Date.UTC(year, monthNumber - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== monthNumber - 1 || date.getUTCDate() !== day) return "";
  const scheduled = date.toISOString().slice(0, 10);
  return scheduled >= today ? scheduled : "";
}

function projectRogueEasternDay() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({type, value}) => [type, value]));
  return values.year + "-" + values.month + "-" + values.day;
}

function appendSurpriseFact(parent, fieldIndex, value, labelOverride) {
  if (!isMeaningfulGameValue(value)) return;
  const fact = document.createElement("div");
  fact.className = "surprise-primary-fact";
  const label = document.createElement("span");
  label.className = "surprise-field-label";
  label.textContent = labelOverride || databaseHeaders[fieldIndex] || "Column " + (fieldIndex + 1);
  const answer = document.createElement("span");
  answer.className = "surprise-field-value";
  answer.textContent = cleanGameValue(value);
  fact.append(label, answer);
  parent.appendChild(fact);
}

function splitGameTags(value) {
  return cleanGameValue(value).split(/[,;|\n]+/).map(function (tag) {
    return tag.trim();
  }).filter(isMeaningfulGameValue);
}

function appendSurpriseTagGroup(parent, fieldIndex, value) {
  if (fieldIndex < 0 || !isMeaningfulGameValue(value)) return;
  const group = document.createElement("div");
  group.className = "surprise-tag-group";
  const label = document.createElement("h3");
  label.className = "surprise-tag-heading";
  label.textContent = databaseHeaders[fieldIndex] || "Tags";
  const chipList = document.createElement("div");
  chipList.className = "surprise-tag-list";
  splitGameTags(value).forEach(function (tagText) {
    const chip = document.createElement("span");
    chip.className = "surprise-tag";
    chip.textContent = tagText;
    applySurpriseDefinitionTooltip(chip, tagText);
    chipList.appendChild(chip);
  });
  if (!chipList.childElementCount) return;
  group.append(label, chipList);
  parent.appendChild(group);
}

function appendSurpriseDetails(parent, row, excludedFields) {
  const detailFields = [];
  const yesFeatures = new Set();
  const alwaysGreenHeaders = new Set(["dlc", "achievements", "workshop"]);
  const alwaysGreenFields = new Set();
  const freeToPlayFields = new Set();
  const visibleDetailFields = new Set();
  databaseHeaders.forEach(function (header, index) {
    const normalizedHeader = cleanGameValue(header).replace(/[?]/g, "").toLocaleLowerCase();
    if (alwaysGreenHeaders.has(normalizedHeader)) alwaysGreenFields.add(index);
    if (normalizedHeader === "free to play") freeToPlayFields.add(index);
    if (normalizedHeader === "steam deck status") visibleDetailFields.add(index);
  });

  for (let index = 6; index < databaseHeaders.length; index += 1) {
    const isAlwaysGreenField = alwaysGreenFields.has(index);
    const isFreeToPlayField = freeToPlayFields.has(index);
    const isVisibleDetailField = visibleDetailFields.has(index);
    if (index > 38 && !isAlwaysGreenField && !isFreeToPlayField && !isVisibleDetailField) continue;
    const field = "c" + index;
    const value = cleanGameValue(row[field]);
    if (excludedFields.has(index)) continue;
    if (cleanGameValue(databaseHeaders[index]).toLocaleLowerCase() === "multiplayer") {
      splitGameTags(value).forEach(function (mode) { yesFeatures.add(mode); });
      continue;
    }
    if (isFreeToPlayField) {
      if (/^y$/i.test(value)) yesFeatures.add(databaseHeaders[index]);
      continue;
    }
    if (isAlwaysGreenField) {
      if (value && value.toLocaleLowerCase() !== "n") yesFeatures.add(databaseHeaders[index]);
      continue;
    }
    if (!isMeaningfulGameValue(value)) continue;
    if (/^(y|yes)$/i.test(value)) {
      yesFeatures.add(databaseHeaders[index]);
      continue;
    }
    detailFields.push({ index: index, value: value });
  }
  if (!detailFields.length && !yesFeatures.size) return;

  appendSurpriseSectionHeading(parent, "Game details");
  if (detailFields.length) {
    const grid = document.createElement("div");
    grid.className = "surprise-detail-grid";
    detailFields.forEach(function (item) {
      const entry = document.createElement("div");
      entry.className = "surprise-detail-item";
      const label = document.createElement("span");
      label.className = "surprise-detail-label";
      label.textContent = databaseHeaders[item.index];
      const separator = document.createElement("span");
      separator.className = "surprise-detail-separator";
      separator.textContent = "—";
      const value = document.createElement("span");
      value.className = "surprise-detail-value";
      value.textContent = item.value;
      entry.append(label, separator, value);
      grid.appendChild(entry);
    });
    parent.appendChild(grid);
  }

  if (yesFeatures.size) {
    const featureSection = document.createElement("div");
    featureSection.className = "surprise-feature-section";
    const featureHeading = document.createElement("h4");
    featureHeading.className = "surprise-feature-heading";
    featureHeading.textContent = "Features";
    const featureList = document.createElement("div");
    featureList.className = "surprise-feature-list";
    yesFeatures.forEach(function (featureTitle) {
      const chip = document.createElement("span");
      chip.className = "surprise-feature-chip";
      chip.textContent = featureTitle;
        applySurpriseDefinitionTooltip(chip, featureTitle);
      featureList.appendChild(chip);
    });
    featureSection.append(featureHeading, featureList);
    parent.appendChild(featureSection);
  }
}

function getSurpriseLinkKind(url, label) {
  let hostname = "";
  try { hostname = new URL(url).hostname.toLocaleLowerCase(); } catch (_error) {}
  const combined = (hostname + " " + label).toLocaleLowerCase();
  if (/youtube|youtu\.be/.test(combined)) return "youtube";
  if (/steampowered|steamcommunity/.test(combined)) return "steam";
  if (/itch\.io/.test(combined)) return "itch";
  return "website";
}

function getYoutubeVideoId(url) {
  try {
    const parsed = new URL(url);
    if (parsed.hostname.toLocaleLowerCase() === "youtu.be") return parsed.pathname.split("/").filter(Boolean)[0] || "";
    const queryId = parsed.searchParams.get("v");
    if (queryId) return queryId;
    const pathMatch = parsed.pathname.match(/^\/(?:shorts|embed|live)\/([A-Za-z0-9_-]+)/i);
    return pathMatch ? pathMatch[1] : "";
  } catch (_error) {
    return "";
  }
}

function getSurpriseThumbnailCandidates(link) {
  const kind = getSurpriseLinkKind(link.url, link.label);
  const candidates = [];
  if (kind === "youtube") {
    const videoId = getYoutubeVideoId(link.url);
    if (videoId) candidates.push("https://img.youtube.com/vi/" + encodeURIComponent(videoId) + "/mqdefault.jpg");
  }
  if (kind === "steam") {
    const appMatch = link.url.match(/(?:store\.steampowered\.com|steamcommunity\.com)\/app\/(\d+)/i);
    if (appMatch) {
      const appId = appMatch[1];
      candidates.push(
        "https://shared.steamstatic.com/store_item_assets/steam/apps/" + appId + "/header.jpg",
        "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/" + appId + "/header.jpg",
        "https://cdn.akamai.steamstatic.com/steam/apps/" + appId + "/header.jpg",
        "https://cdn.akamai.steamstatic.com/steam/apps/" + appId + "/capsule_231x87.jpg"
      );
    }
  }
  try {
    const parsed = new URL(link.url);
    candidates.push("https://www.google.com/s2/favicons?domain_url=" + encodeURIComponent(parsed.origin) + "&sz=128");
  } catch (_error) {
    return candidates;
  }
  return candidates;
}

const steamCoverLookups = new Map();

function lookupSteamCover(steamUrl, title) {
  const appId = (steamUrl || '').match(/\/(?:app|games)\/(\d+)(?:[/?#]|$)/i)?.[1];
  const name = (title || '').trim();
  if (!appId && !name) return Promise.resolve([]);
  const key = appId ? 'app:' + appId : 'title:' + name.toLowerCase();
  if (steamCoverLookups.has(key)) return steamCoverLookups.get(key);
  const request = new Promise(resolve => {
    const callback = 'rogueSteamCover_' + Array.from(crypto.getRandomValues(new Uint32Array(2)), n => n.toString(16)).join('');
    const script = document.createElement('script');
    const url = new URL(API_URL);
    url.searchParams.set('rogueSteamCover', '1');
    url.searchParams.set('callback', callback);
    url.searchParams.set(appId ? 'appId' : 'title', appId || name);
    function finish(result) {
      clearTimeout(timer);
      delete window[callback];
      script.remove();
      resolve(Array.isArray(result) ? result.filter(value => typeof value === 'string' &&
        /^https:\/\/[^/]+\.steamstatic\.com\//i.test(value)) : []);
    }
    const timer = setTimeout(() => finish([]), 12000);
    window[callback] = finish;
    script.onerror = () => finish([]);
    script.onload = () => { if (window[callback]) finish([]); };
    script.src = url.href;
    document.head.append(script);
  });
  steamCoverLookups.set(key, request);
  return request;
}

function createGameLinkThumbnail(link, gameName, onUnavailable) {
  const candidates = getSurpriseThumbnailCandidates(link);
  const isSteam = link.kind === "steam";
  if (!isSteam && !candidates.length) return null;

  const image = document.createElement("img");
  image.alt = "";
  image.loading = "lazy";

  // Try the calendar's Steam metadata artwork before the store favicon.
  const steamLogo = isSteam ? candidates.pop() : null;
  let candidateIndex = 0;
  let checkedSteamMetadata = false;

  async function tryNextThumbnail() {
    if (!image.isConnected) return;
    if (candidateIndex === candidates.length && isSteam && !checkedSteamMetadata) {
      checkedSteamMetadata = true;
      const covers = await lookupSteamCover(link.url, gameName).catch(() => []);
      if (!image.isConnected) return;
      candidates.push(...covers.filter(url => !candidates.includes(url)));
      if (steamLogo) candidates.push(steamLogo);
    }

    if (candidateIndex < candidates.length) image.src = candidates[candidateIndex++];
    else onUnavailable(image);
  }

  image.addEventListener("error", tryNextThumbnail);
  if (candidates.length) image.src = candidates[candidateIndex++];
  else queueMicrotask(tryNextThumbnail);
  return image;
}

let affiliateCatalogPromise = null;

function normalizeAffiliateGameName(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase()
    .replace(/&/g, " and ")
    .replace(/\b(pc|windows)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function loadAffiliateCatalog() {
  if (!affiliateCatalogPromise) {
    affiliateCatalogPromise = fetch("affiliate-links.json?v=20261117-affiliate-thumbnails-1")
      .then(function (response) {
        if (!response.ok) throw new Error("Affiliate catalog unavailable");
        return response.json();
      })
      .catch(function () { return {}; });
  }
  return affiliateCatalogPromise;
}

function trackSurpriseLinkClick(row, link, index) {
  let hostname = "";
  try { hostname = new URL(link.url).hostname; } catch (_error) {}
  sendUsageEvent("database_link_click", {
    game_name: safeAnalyticsText(row.c0, 80),
    column_name: safeAnalyticsText(link.analyticsColumnName || databaseHeaders[index], 60) || "Game link",
    link_domain: safeAnalyticsText(hostname, 100),
    destination_url: analyticsDestinationUrl(link.url),
  });
}

function appendAffiliateLinkCard(parent, row, store, offer) {
  if (!offer || !/^https?:\/\//i.test(offer.url || "")) return;
  const labels = { humble: "Humble Bundle", gmg: "GreenmanGaming" };
  const label = labels[store];
  const link = {
    url: offer.url,
    kind: store,
    analyticsColumnName: store === "humble" ? "Humble affiliate link" : "GreenmanGaming affiliate link",
  };
  const linkCard = document.createElement("div");
  linkCard.className = "surprise-link-card surprise-affiliate-link-card";
  const labelAnchor = document.createElement("a");
  labelAnchor.href = offer.url;
  labelAnchor.target = "_blank";
  labelAnchor.rel = "noopener noreferrer sponsored";
  labelAnchor.className = "surprise-game-link";
  labelAnchor.textContent = label;
  labelAnchor.setAttribute("aria-label", "Shop " + cleanGameValue(row.c0) + " at " + label + " (affiliate link)");
  labelAnchor.addEventListener("click", function () { trackSurpriseLinkClick(row, link); });
  linkCard.appendChild(labelAnchor);

  const thumbnailAnchor = document.createElement("a");
  thumbnailAnchor.href = offer.url;
  thumbnailAnchor.target = "_blank";
  thumbnailAnchor.rel = "noopener noreferrer sponsored";
  thumbnailAnchor.className = "surprise-thumbnail-link";
  thumbnailAnchor.setAttribute("aria-label", "View " + cleanGameValue(row.c0) + " at " + label + " (affiliate link; opens in a new tab)");
  thumbnailAnchor.addEventListener("click", function () { trackSurpriseLinkClick(row, link); });
  if (offer.image && /^https?:\/\//i.test(offer.image)) {
    const image = document.createElement("img");
    image.alt = "";
    image.loading = "lazy";
    image.referrerPolicy = "no-referrer";
    image.addEventListener("error", function () {
      image.remove();
      thumbnailAnchor.classList.add("thumbnail-unavailable");
      thumbnailAnchor.textContent = label;
    });
    image.src = offer.image;
    thumbnailAnchor.appendChild(image);
  } else {
    thumbnailAnchor.classList.add("thumbnail-unavailable");
    thumbnailAnchor.textContent = label;
  }
  linkCard.appendChild(thumbnailAnchor);
  parent.appendChild(linkCard);
}

function appendSurpriseLinks(parent, row) {
  const foundLinks = [1, 2].map(function (index) {
    const url = cleanGameValue(row["url" + index]);
    if (!/^https?:\/\//i.test(url)) return null;
    return {
      index: index,
      url: url,
      label: cleanGameValue(row["c" + index]),
      kind: getSurpriseLinkKind(url, cleanGameValue(row["c" + index])),
    };
  }).filter(Boolean);
  const order = MOBILE_DATABASE.matches
    ? { steam: 0, website: 1, itch: 2, youtube: 3 }
    : { youtube: 0, steam: 1, website: 2, itch: 3 };
  foundLinks.sort(function (a, b) { return order[a.kind] - order[b.kind]; });

  appendSurpriseSectionHeading(parent, "Links");
  const linkCards = document.createElement("div");
  linkCards.className = "surprise-link-cards";
  let noLinksMessage = null;
  if (!foundLinks.length) {
    noLinksMessage = document.createElement("p");
    noLinksMessage.className = "surprise-no-links";
    noLinksMessage.textContent = "No game links are listed.";
    parent.appendChild(noLinksMessage);
  } else {
    foundLinks.forEach(function (link) {
      const kindLabel = { youtube: "YouTube", steam: "Steam", website: "Website", itch: "itch.io" }[link.kind];
      const label = link.label || kindLabel;
      const linkCard = document.createElement("div");
      linkCard.className = "surprise-link-card";
      const anchor = document.createElement("a");
      anchor.href = link.url;
      anchor.target = "_blank";
      anchor.rel = "noopener noreferrer";
      anchor.className = "surprise-game-link";
      anchor.textContent = label;
      anchor.addEventListener("click", function () { trackSurpriseLinkClick(row, link, link.index); });
      linkCard.appendChild(anchor);

      const thumbnailAnchor = document.createElement("a");
      thumbnailAnchor.href = link.url;
      thumbnailAnchor.target = "_blank";
      thumbnailAnchor.rel = "noopener noreferrer";
      thumbnailAnchor.className = "surprise-thumbnail-link";
      thumbnailAnchor.setAttribute("aria-label", label + " thumbnail (opens in a new tab)");
      thumbnailAnchor.addEventListener("click", function () { trackSurpriseLinkClick(row, link, link.index); });
      function showUnavailableThumbnail() {
        thumbnailAnchor.classList.add("thumbnail-unavailable");
        thumbnailAnchor.textContent = kindLabel;
      }

      const image = createGameLinkThumbnail(link, row.c0, showUnavailableThumbnail);
      if (image) thumbnailAnchor.appendChild(image);
      else showUnavailableThumbnail();
      linkCard.appendChild(thumbnailAnchor);
      linkCards.appendChild(linkCard);
    });
    parent.appendChild(linkCards);
  }

  loadAffiliateCatalog().then(function (catalog) {
    const offers = catalog[normalizeAffiliateGameName(row.c0)];
    if (!offers || (!offers.humble && !offers.gmg)) return;
    if (noLinksMessage) noLinksMessage.remove();
    if (!linkCards.isConnected) parent.appendChild(linkCards);
    appendAffiliateLinkCard(linkCards, row, "humble", offers.humble);
    appendAffiliateLinkCard(linkCards, row, "gmg", offers.gmg);
  });
}

function populateGameCardContent(parts, row) {
  parts.title.textContent = cleanGameValue(row.c0) || "Untitled game";
  const gameNote = String(row.note0 || "").trim();
  parts.note.textContent = gameNote;
  parts.note.hidden = !gameNote;
  parts.primary.replaceChildren();
  parts.tags.replaceChildren();
  parts.details.replaceChildren();
  parts.links.replaceChildren();

  [3, 4, 5].forEach(function (index) {
    const upcomingLabel = /^date\s*\??$/i.test(databaseHeaders[index] || "") &&
      getUpcomingOnePointZero(row, databaseHeaders, projectRogueEasternDay()) ? "Upcoming 1.0" : "";
    appendSurpriseFact(parts.primary, index, row["c" + index], upcomingLabel);
  });

  const cardFields = findSurpriseCardFields();
  const tagColumns = document.createElement("div");
  tagColumns.className = "surprise-tag-columns";
  const gameTypeColumn = document.createElement("div");
  gameTypeColumn.className = "surprise-tag-column surprise-game-types-column";
  const categoryColumn = document.createElement("div");
  categoryColumn.className = "surprise-tag-column surprise-category-tags-column";
  cardFields.gameTypes.forEach(function (index) {
    appendSurpriseTagGroup(gameTypeColumn, index, row["c" + index]);
  });
  appendSurpriseTagGroup(categoryColumn, cardFields.comparison, row["c" + cardFields.comparison]);
  cardFields.themes.forEach(function (index) {
    appendSurpriseTagGroup(categoryColumn, index, row["c" + index]);
  });
  if (gameTypeColumn.childElementCount) tagColumns.appendChild(gameTypeColumn);
  if (categoryColumn.childElementCount) tagColumns.appendChild(categoryColumn);
  if (tagColumns.childElementCount === 1) tagColumns.classList.add("single-tag-column");
  if (tagColumns.childElementCount) parts.tags.appendChild(tagColumns);

  const excludedDetailFields = new Set([5, cardFields.comparison].concat(cardFields.themes, cardFields.gameTypes));
  appendSurpriseDetails(parts.details, row, excludedDetailFields);
  appendSurpriseLinks(parts.links, row);
  if (!parts.primary.childElementCount) parts.primary.hidden = true;
  else parts.primary.hidden = false;
  if (!parts.tags.childElementCount) parts.tags.hidden = true;
  else parts.tags.hidden = false;
  if (!parts.details.childElementCount) parts.details.hidden = true;
  else parts.details.hidden = false;
}

function renderSurpriseGame(row) {
  const parts = createSurpriseDialog();
  parts.dialog.setAttribute("aria-label", cardBrowseMode === "newest" ? "Newest submitted game cards" : (cardBrowseMode === "list" ? "Game cards" : "Surprise game"));
  populateGameCardContent(parts, row);
  updateSurpriseCardActionButtons(row);

  if (cardBrowseMode === "newest") {
    parts.previousButton.hidden = filteredCardIndex >= filteredCardRows.length - 1;
    parts.nextButton.hidden = filteredCardIndex <= 0;
    parts.previousButton.title = "Older submitted game";
    parts.nextButton.title = "Newer submitted game";
    parts.previousButton.setAttribute("aria-label", "Older submitted game");
    parts.nextButton.setAttribute("aria-label", "Newer submitted game");
  } else if (cardBrowseMode === "list") {
    parts.previousButton.hidden = filteredCardIndex <= 0;
    parts.nextButton.hidden = filteredCardIndex >= filteredCardRows.length - 1;
    parts.previousButton.title = "Previous matching game";
    parts.nextButton.title = "Next matching game";
    parts.previousButton.setAttribute("aria-label", "Previous matching game");
    parts.nextButton.setAttribute("aria-label", "Next matching game");
  } else {
    parts.previousButton.hidden = surpriseHistoryIndex <= 0;
    parts.nextButton.hidden = false;
    parts.previousButton.title = "Previous game";
    parts.nextButton.title = "Another random game";
    parts.previousButton.setAttribute("aria-label", "Previous surprise game");
    parts.nextButton.setAttribute("aria-label", "Another random game");
  }
  if (!parts.dialog.open) parts.dialog.showModal();
  else parts.body.scrollTop = 0;
}

function createCompareDialog() {
  if (compareDialogParts) return compareDialogParts;
  const dialog = document.createElement("dialog");
  dialog.className = "compare-dialog";
  dialog.setAttribute("aria-label", "Compare selected games");
  const header = document.createElement("header");
  header.className = "compare-dialog-header";
  const title = document.createElement("h2");
  title.textContent = "Compare games";
  const closeButton = document.createElement("button");
  closeButton.type = "button";
  closeButton.className = "surprise-close";
  closeButton.setAttribute("aria-label", "Close comparison");
  closeButton.textContent = "×";
  closeButton.addEventListener("click", function () { dialog.close(); });
  header.append(title, closeButton);
  const grid = document.createElement("div");
  grid.className = "compare-card-grid";
  dialog.append(header, grid);
  dialog.addEventListener("click", function (event) {
    if (event.target === dialog) dialog.close();
  });
  document.body.appendChild(dialog);
  compareDialogParts = { dialog: dialog, grid: grid };
  return compareDialogParts;
}

function createComparisonCard(row) {
  const card = document.createElement("article");
  card.className = "surprise-card compare-game-card";
  const header = document.createElement("header");
  header.className = "surprise-card-header";
  const heading = document.createElement("div");
  heading.className = "surprise-game-heading";
  const title = document.createElement("h3");
  title.className = "surprise-game-title";
  const note = document.createElement("p");
  note.className = "surprise-game-note";
  const removeButton = document.createElement("button");
  removeButton.type = "button";
  removeButton.className = "compare-remove-game";
  removeButton.textContent = "Remove";
  removeButton.setAttribute("aria-label", "Remove " + cleanGameValue(row.c0) + " from comparison");
  removeButton.addEventListener("click", function () {
    const key = favoriteKeyForGame(row);
    selectedCompareRows = selectedCompareRows.filter(function (candidate) { return favoriteKeyForGame(candidate) !== key; });
    updateCompareButton();
    updateSurpriseCardActionButtons(surpriseDialogParts && surpriseDialogParts.currentRow);
    renderCompareCards();
  });
  heading.append(title, note);
  header.append(heading, removeButton);
  const body = document.createElement("div");
  body.className = "surprise-card-body";
  const parts = { title: title, note: note };
  ["primary", "tags", "details", "links"].forEach(function (name) {
    const section = document.createElement("section");
    section.className = name === "primary" ? "surprise-primary-fields" : (name === "tags" ? "surprise-tags" : (name === "details" ? "surprise-details" : "surprise-links"));
    if (name === "primary") section.setAttribute("aria-label", "Game summary");
    if (name === "tags") section.setAttribute("aria-label", "Comparison and themes");
    if (name === "details") section.setAttribute("aria-label", "Game details");
    if (name === "links") section.setAttribute("aria-label", "Game links and thumbnails");
    parts[name] = section;
    body.appendChild(section);
  });
  card.append(header, body);
  populateGameCardContent(parts, row);
  return card;
}

function renderCompareCards() {
  if (selectedCompareRows.length < 2) {
    if (compareDialogParts && compareDialogParts.dialog.open) compareDialogParts.dialog.close();
    return;
  }
  const parts = createCompareDialog();
  parts.grid.replaceChildren();
  selectedCompareRows.forEach(function (row) { parts.grid.appendChild(createComparisonCard(row)); });
}

function openSelectedComparison() {
  if (selectedCompareRows.length < 2) return;
  renderCompareCards();
  const parts = createCompareDialog();
  if (!parts.dialog.open) parts.dialog.showModal();
}

function openSurpriseMe() {
  let stage = "checking the loaded database";
  try {
    if (!table) return;
    cardBrowseMode = "surprise";
    try { loadSurpriseDefinitions(); } catch (_error) {}
    surpriseEligibleRows = databaseRows.filter(hasAtLeastThreeDataPoints);
    if (!surpriseEligibleRows.length) {
      setStatus("No games in the database have at least 3 meaningful data points.", true);
      return;
    }
    const selected = surpriseEligibleRows[Math.floor(Math.random() * surpriseEligibleRows.length)];
    surpriseHistory = [selected];
    surpriseHistoryIndex = 0;
    stage = "building the game card";
    renderSurpriseGame(selected);
  } catch (error) {
    console.error("Surprise Me could not open:", error);
    setStatus("Surprise Me failed while " + stage + ": " + error.message, true);
  }
}

function parseSubmissionTimestamp(value) {
  const text = cleanGameValue(value);
  if (!text) return NaN;

  const usDate = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[,\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?)?$/i);
  if (usDate) {
    const month = Number(usDate[1]);
    const day = Number(usDate[2]);
    const year = Number(usDate[3]);
    let hour = Number(usDate[4] || 0);
    const minute = Number(usDate[5] || 0);
    const second = Number(usDate[6] || 0);
    const meridiem = String(usDate[7] || "").toLocaleUpperCase();
    if (meridiem === "PM" && hour < 12) hour += 12;
    if (meridiem === "AM" && hour === 12) hour = 0;
    const parsed = new Date(year, month - 1, day, hour, minute, second);
    if (parsed.getFullYear() === year && parsed.getMonth() === month - 1 && parsed.getDate() === day) {
      return parsed.getTime();
    }
    return NaN;
  }

  const timestamp = Date.parse(text);
  return Number.isFinite(timestamp) ? timestamp : NaN;
}

function openNewestGame() {
  if (!table) return;
  if (!table.getColumn(GEMSTATION_DATE_FIELD)) {
    setStatus("Newest Games needs the database feed to include the hidden AW submission-date column.", true);
    return;
  }

  const datedRows = table.getData().map(function (row) {
    return { row: row, timestamp: parseSubmissionTimestamp(row[GEMSTATION_DATE_FIELD]) };
  }).filter(function (item) {
    return Number.isFinite(item.timestamp);
  }).sort(function (a, b) {
    return b.timestamp - a.timestamp;
  });

  if (!datedRows.length) {
    setStatus("No games with a valid AW submission date are available.", true);
    return;
  }

  try { loadSurpriseDefinitions(); } catch (_error) {}
  cardBrowseMode = "newest";
  filteredCardRows = datedRows.map(function (item) { return item.row; });
  filteredCardIndex = 0;
  renderSurpriseGame(filteredCardRows[filteredCardIndex]);
}

function openGameCard(row) {
  if (!table || !row) return;
  try {
    try { loadSurpriseDefinitions(); } catch (_error) {}
    filteredCardRows = table.getData("active");
    filteredCardIndex = filteredCardRows.findIndex(function (candidate) {
      return candidate === row;
    });
    if (filteredCardIndex < 0) {
      const gameName = cleanGameValue(row.c0);
      filteredCardIndex = filteredCardRows.findIndex(function (candidate) {
        return cleanGameValue(candidate.c0) === gameName;
      });
    }
    cardBrowseMode = "list";
    renderSurpriseGame(row);
  } catch (error) {
    console.error("Game card could not open:", error);
    setStatus("The game card could not open. Please try again.", true);
  }
}

const IS_GAME_CARD_EMBED = new URL(window.location.href).searchParams.get("embedCard") === "1";
const GAME_CARD_PARENT_ORIGINS = new Set([
  "https://www.keldricgaming.com",
  "https://keldricgaming.com",
]);
let pendingEmbeddedGameName = "";

function openEmbeddedGameCard(gameName) {
  const key = String(gameName || "").normalize("NFKC").trim().toLocaleLowerCase();
  const row = databaseRows.find(function (candidate) {
    return favoriteKeyForGame(candidate) === key;
  });
  if (!row) {
    window.parent.postMessage({ type: "project-rogue-card-error", gameName: gameName }, "*");
    return;
  }
  openGameCard(row);
}

window.addEventListener("message", function (event) {
  if (!IS_GAME_CARD_EMBED || !GAME_CARD_PARENT_ORIGINS.has(event.origin)) return;
  const data = event.data || {};
  if (data.type !== "project-rogue-open-game" || typeof data.gameName !== "string") return;
  if (!table) {
    pendingEmbeddedGameName = data.gameName;
    return;
  }
  openEmbeddedGameCard(data.gameName);
});

function announceEmbeddedGameCardReady() {
  if (!IS_GAME_CARD_EMBED) return;
  window.parent.postMessage({ type: "project-rogue-card-ready" }, "*");
  if (pendingEmbeddedGameName) {
    const gameName = pendingEmbeddedGameName;
    pendingEmbeddedGameName = "";
    openEmbeddedGameCard(gameName);
  }
}

function openFilteredCards() {
  if (!table || !hasActiveUserFilters()) return;
  const activeRows = table.getData("active");
  if (!activeRows.length) {
    setStatus("No games match the current search and filters.", true);
    return;
  }
  try { loadSurpriseDefinitions(); } catch (_error) {}
  cardBrowseMode = "list";
  filteredCardRows = activeRows;
  filteredCardIndex = 0;
  renderSurpriseGame(filteredCardRows[filteredCardIndex]);
}

function moveSurpriseHistory(direction) {
  if (cardBrowseMode === "newest") {
    const nextIndex = filteredCardIndex + (direction < 0 ? 1 : -1);
    if (nextIndex < 0 || nextIndex >= filteredCardRows.length) return;
    filteredCardIndex = nextIndex;
    renderSurpriseGame(filteredCardRows[filteredCardIndex]);
    return;
  }

  if (cardBrowseMode === "list") {
    const nextIndex = filteredCardIndex + direction;
    if (nextIndex < 0 || nextIndex >= filteredCardRows.length) return;
    filteredCardIndex = nextIndex;
    renderSurpriseGame(filteredCardRows[filteredCardIndex]);
    return;
  }

  if (direction < 0) {
    if (surpriseHistoryIndex <= 0) return;
    surpriseHistoryIndex -= 1;
    renderSurpriseGame(surpriseHistory[surpriseHistoryIndex]);
    return;
  }

  if (surpriseHistoryIndex < surpriseHistory.length - 1) {
    surpriseHistoryIndex += 1;
    renderSurpriseGame(surpriseHistory[surpriseHistoryIndex]);
    return;
  }

  if (!surpriseEligibleRows.length) return;
  const currentRow = surpriseHistory[surpriseHistoryIndex];
  const options = surpriseEligibleRows.filter(function (row) { return row !== currentRow; });
  const pool = options.length ? options : surpriseEligibleRows;
  const nextRow = pool[Math.floor(Math.random() * pool.length)];
  surpriseHistory.push(nextRow);
  surpriseHistoryIndex += 1;
  renderSurpriseGame(nextRow);
}

function currentTableSorters() {
  if (!table || typeof table.getSorters !== "function") return [];
  return table.getSorters().map(function (sorter) {
    const column = sorter.column;
    const field = sorter.field || (column && typeof column.getField === "function" ? column.getField() : "");
    return field ? { column: field, dir: sorter.dir } : null;
  }).filter(Boolean);
}

function restoreReleaseTypeSorters() {
  if (!table || releaseTypeSortersBefore === null) return;
  const previousSorters = releaseTypeSortersBefore;
  releaseTypeSortersBefore = null;
  if (previousSorters.length) table.setSort(previousSorters);
  else table.clearSort();
}

function applyReleaseTypeControls() {
  if (!table) return;
  releaseTypeFilterValue = releaseTypeSelect ? releaseTypeSelect.value : "";
  if (releaseTypeFilterValue) {
    if (releaseTypeSortersBefore === null) releaseTypeSortersBefore = currentTableSorters();
    const isNewest = !releaseOrderSelect || releaseOrderSelect.value !== "oldest";
    table.setSort(isNewest ? RELEASE_DATE_NEWEST_SORT_FIELD : RELEASE_DATE_OLDEST_SORT_FIELD, isNewest ? "desc" : "asc");
  } else {
    restoreReleaseTypeSorters();
  }
  applyGlobalSearch();
}

function globalSearchFilter(rowData) {
  if (freeGamesModeActive && String(rowData[FREE_TO_PLAY_FIELD] || "").trim().toLocaleUpperCase() !== "Y") return false;
  if (steamDeckVerifiedModeActive && String(rowData[STEAM_DECK_STATUS_FIELD] || "").trim().toLocaleLowerCase() !== "verified") return false;
  if (wantToPlayModeActive && !favoriteGameKeys.has(favoriteKeyForGame(rowData))) return false;
  if (releaseTypeFilterValue) {
    const expectedType = releaseTypeFilterValue.replace(/^\*/, "").trim().toLocaleLowerCase();
    if (!RELEASE_TYPE_FIELDS.some(function (field) {
      return String(rowData[field] || "").trim().replace(/^\*/, "").toLocaleLowerCase() === expectedType;
    })) return false;
  }
  const query = searchElement.value.trim().toLocaleLowerCase();
  if (!query) return true;

  if (typeof rowData._searchText === "string") {
    return rowData._searchText.includes(query);
  }

  return searchableFields.some(function (field) {
    return String(rowData[field] || "").toLocaleLowerCase().includes(query);
  });
}

function applyGlobalSearch() {
  if (!table) {
    updateFilteredCardsButton();
    return;
  }
  if (searchElement.value.trim().toLocaleLowerCase() === GEMSTATION_TRIGGER) {
    enterGemstationMode();
    updateFilteredCardsButton();
    return;
  }
  if (gemstationModeActive) leaveGemstationMode();

  if (freeGamesModeActive || steamDeckVerifiedModeActive || wantToPlayModeActive || releaseTypeFilterValue || searchElement.value.trim() !== "") {
    table.setFilter(globalSearchFilter);
  } else {
    table.clearFilter(); // Keeps the individual column header filters.
  }
  updateFilteredCardsButton();
}

function hasActiveUserFilters() {
  if (gemstationModeActive || freeGamesModeActive || steamDeckVerifiedModeActive || wantToPlayModeActive || releaseTypeFilterValue || searchElement.value.trim()) return true;
  return Array.from(columnFilterStates.values()).some(function (state) {
    return Boolean(
      String(state.query || "").trim() ||
      (Array.isArray(state.selectedValues) && state.selectedValues.length) ||
      (Array.isArray(state.ignoredValues) && state.ignoredValues.length) ||
      state.notesOnly
    );
  });
}

function encodeSharedView(state) {
  const bytes = new TextEncoder().encode(JSON.stringify(state));
  let binary = "";
  for (let index = 0; index < bytes.length; index += 1) binary += String.fromCharCode(bytes[index]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function decodeSharedView(encoded) {
  const base64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - base64.length % 4) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return JSON.parse(new TextDecoder().decode(bytes));
}

function createSharedViewState() {
  const filters = {};
  columnFilterStates.forEach(function (state, field) {
    const query = String(state.query || "");
    const selectedValues = Array.isArray(state.selectedValues) ? state.selectedValues : [];
    const ignoredValues = Array.isArray(state.ignoredValues) ? state.ignoredValues : [];
    if (query.trim() || selectedValues.length || ignoredValues.length || state.notesOnly) {
      filters[field] = { q: query, v: selectedValues, i: ignoredValues, n: Boolean(state.notesOnly) };
    }
  });
  return {
    v: 1,
    q: searchElement.value,
    mode: freeGamesModeActive ? "free" : (steamDeckVerifiedModeActive ? "verified" : ""),
    filters: filters,
    releaseType: releaseTypeFilterValue,
    releaseOrder: releaseOrderSelect ? releaseOrderSelect.value : "newest",
  };
}

function getShareBaseUrl() {
  const currentFrameUrl = new URL(window.location.href);
  const shareBase = currentFrameUrl.searchParams.get("shareBase");
  return shareBase ? new URL(shareBase) : currentFrameUrl;
}

async function copyFilteredViewLink() {
  if (!shareFilteredViewButton) return;
  const url = getShareBaseUrl();
  url.searchParams.delete("pr");
  url.searchParams.set("pr", encodeSharedView(createSharedViewState()));
  const shareUrl = url.toString();
  if (shareUrl.length > 2000) {
    setStatus("This filter combination makes a long link. Narrow the selections, then copy the link again.", true);
    return;
  }

  let copiedToClipboard = false;
  try {
    await navigator.clipboard.writeText(shareUrl);
    copiedToClipboard = true;
  } catch (_error) {
    if (!shareLinkFallback) shareLinkFallback = document.getElementById("share-link-fallback");
    if (!shareLinkText) shareLinkText = document.getElementById("share-link-text");
    if (shareLinkFallback && shareLinkText) {
      shareLinkText.value = shareUrl;
      shareLinkFallback.hidden = false;
      shareLinkText.focus();
      shareLinkText.select();
      setStatus("Clipboard access is blocked in this embed. The link is selected below; press Ctrl+C to copy it.", true);
    }
  }
  const originalText = "Copy link to these filters";
  shareFilteredViewButton.textContent = copiedToClipboard ? "Link copied!" : "Copy link manually below";
  window.setTimeout(function () {
    if (shareFilteredViewButton && copiedToClipboard) shareFilteredViewButton.textContent = originalText;
  }, 1800);
}

async function copyGameCardLink(row, button, input) {
  const url = getShareBaseUrl();
  url.searchParams.delete("pr");
  url.searchParams.set("game", cleanGameValue(row.c0));
  const shareUrl = url.toString();
  try {
    await navigator.clipboard.writeText(shareUrl);
    button.textContent = "Link copied!";
    window.setTimeout(function () { button.textContent = "Share this game card"; }, 1800);
  } catch (_error) {
    input.value = shareUrl;
    input.hidden = false;
    input.focus();
    input.select();
    button.textContent = "Copy the selected link";
    setStatus("Clipboard access is blocked in this embed. The game link is selected; press Ctrl+C to copy it.", true);
  }
}

function openSharedGameCardFromUrl() {
  if (sharedGameRestored || !table) return;
  sharedGameRestored = true;
  const gameName = new URL(window.location.href).searchParams.get("game");
  if (!gameName) return;
  const key = gameName.normalize("NFKC").trim().toLocaleLowerCase();
  const row = databaseRows.find(function (candidate) {
    return favoriteKeyForGame(candidate) === key;
  });
  if (!row) {
    setStatus("That game card could not be found in the current database.", true);
    return;
  }
  try { loadSurpriseDefinitions(); } catch (_error) {}
  cardBrowseMode = "list";
  filteredCardRows = databaseRows.slice();
  filteredCardIndex = filteredCardRows.indexOf(row);
  renderSurpriseGame(row);
}

function restoreSharedView() {
  if (sharedViewRestored) return;
  sharedViewRestored = true;
  const encoded = new URL(window.location.href).searchParams.get("pr");
  if (!encoded || encoded.length > 12000) return;

  let sharedView;
  try {
    sharedView = decodeSharedView(encoded);
  } catch (_error) {
    setStatus("The shared filter link could not be read. Clear the link parameter and try again.", true);
    return;
  }
  if (!sharedView || sharedView.v !== 1 || typeof sharedView !== "object") return;

  searchElement.value = typeof sharedView.q === "string" ? sharedView.q.slice(0, 500) : "";
  const mode = sharedView.mode === "free" || sharedView.mode === "verified" ? sharedView.mode : "";
  freeGamesModeActive = mode === "free";
  steamDeckVerifiedModeActive = mode === "verified";
  if (freeGamesButton) freeGamesButton.setAttribute("aria-pressed", String(freeGamesModeActive));
  if (steamDeckVerifiedButton) steamDeckVerifiedButton.setAttribute("aria-pressed", String(steamDeckVerifiedModeActive));

  const filters = sharedView.filters && typeof sharedView.filters === "object" ? sharedView.filters : {};
  Object.keys(filters).forEach(function (field) {
    if (!/^c\d+$/.test(field) || Number(field.slice(1)) >= databaseHeaders.length) return;
    const saved = filters[field];
    if (!saved || typeof saved !== "object") return;
    const state = getColumnFilterState(field);
    state.query = typeof saved.q === "string" ? saved.q.slice(0, 500) : "";
    state.selectedValues = Array.isArray(saved.v)
      ? saved.v.filter(function (value) { return typeof value === "string"; }).slice(0, 300)
      : [];
    state.ignoredValues = Array.isArray(saved.i)
      ? saved.i.filter(function (value) { return typeof value === "string"; }).slice(0, 300)
      : [];
    state.notesOnly = Boolean(saved.n);
    const control = columnFilterControls.get(field);
    if (control) {
      control.input.value = state.query;
      control.success({ query: state.query, selectedValues: state.selectedValues.slice(), ignoredValues: state.ignoredValues.slice(), notesOnly: state.notesOnly });
      updateChoicesButton(control.button, state, field);
    }
    if (field === comparisonFilterField && comparisonFilterSelect) {
      const match = COMPARISON_FILTER_OPTIONS.find(function (option) {
        return option.abbreviation.toLocaleLowerCase() === state.query.trim().toLocaleLowerCase();
      });
      comparisonFilterSelect.value = match ? match.abbreviation : "";
    }
  });
  if (releaseTypeSelect) {
    const sharedType = RELEASE_TYPE_OPTIONS.find(function (type) {
      return type.toLocaleLowerCase() === String(sharedView.releaseType || "").replace(/^\*/, "").trim().toLocaleLowerCase();
    });
    releaseTypeSelect.value = sharedType || "";
    releaseTypeFilterValue = releaseTypeSelect.value;
  }
  if (releaseOrderSelect) releaseOrderSelect.value = sharedView.releaseOrder === "oldest" ? "oldest" : "newest";
  if (releaseTypeFilterValue) applyReleaseTypeControls();
  updateDuplicateFilterWarning();
  updateFilteredCardsButton();
}

function updateFilteredCardsButton() {
  if (!filteredCardsButton) filteredCardsButton = document.getElementById("view-filtered-cards");
  if (filteredCardsButton) filteredCardsButton.hidden = !hasActiveUserFilters();
  if (!shareFilteredViewButton) shareFilteredViewButton = document.getElementById("share-filtered-view");
  if (shareFilteredViewButton) shareFilteredViewButton.hidden = !hasActiveUserFilters() || gemstationModeActive || wantToPlayModeActive;
  if (!shareLinkFallback) shareLinkFallback = document.getElementById("share-link-fallback");
  if (shareLinkFallback && (!hasActiveUserFilters() || gemstationModeActive)) shareLinkFallback.hidden = true;
}

function enterGemstationMode() {
  if (!table || gemstationModeActive) return;
  if (!table.getColumn(GEMSTATION_DATE_FIELD)) {
    setStatus("The Gemstation view needs the database feed to include Master columns through AW.", true);
    return;
  }

  gemstationModeActive = true;
  releaseTypeFilterValue = "";
  if (releaseTypeSelect) releaseTypeSelect.value = "";
  restoreReleaseTypeSorters();
  freeGamesModeActive = false;
  steamDeckVerifiedModeActive = false;
  wantToPlayModeActive = false;
  if (freeGamesButton) freeGamesButton.setAttribute("aria-pressed", "false");
  if (steamDeckVerifiedButton) steamDeckVerifiedButton.setAttribute("aria-pressed", "false");
  updateWantToPlayButton();
  clearColumnFilters();
  table.clearFilter(true);
  table.getColumns().forEach(function (column) {
    const field = column.getField();
    if (GEMSTATION_VISIBLE_FIELDS.has(field)) column.show();
    else column.hide();
  });
  if (columnPickerMenu) columnPickerMenu.hidden = true;
  if (columnPickerToggleButton) {
    columnPickerToggleButton.disabled = true;
    columnPickerToggleButton.setAttribute("aria-expanded", "false");
  }
  if (comparisonFilterSelect) comparisonFilterSelect.disabled = true;
  table.setFilter(function (rowData) {
    return Boolean(String(rowData[GEMSTATION_DATE_FIELD] || "").trim());
  });
  table.setSort(GEMSTATION_DATE_FIELD, "desc");
  setStatus("Gemstation view: submitted games, newest first.", false);
  updateFilteredCardsButton();
}

function leaveGemstationMode() {
  if (!gemstationModeActive || !table) return;
  gemstationModeActive = false;
  table.clearFilter(true);
  clearColumnFilters();
  table.clearSort();
  table.getColumns().forEach(function (column) {
    const field = column.getField();
    if (field === "c0" || (field !== GEMSTATION_DATE_FIELD && field !== RELEASE_DATE_NEWEST_SORT_FIELD && field !== RELEASE_DATE_OLDEST_SORT_FIELD && !hiddenColumnFields.has(field))) column.show();
    else column.hide();
  });
  if (columnPickerToggleButton) columnPickerToggleButton.disabled = false;
  if (comparisonFilterSelect) comparisonFilterSelect.disabled = !comparisonFilterField;
  syncColumnPickerCheckboxes();

  const query = searchElement.value.trim();
  if (query || freeGamesModeActive || steamDeckVerifiedModeActive || wantToPlayModeActive || releaseTypeFilterValue) table.setFilter(globalSearchFilter);
  else table.clearFilter();
  updateFilteredCardsButton();
  const count = Number(countElement.textContent.replace(/[^0-9]/g, ""));
  setStatus("Loaded " + (Number.isFinite(count) ? count.toLocaleString() : databaseRows.length.toLocaleString()) + " games from the Master worksheet.", false);
}

function enterFreeGamesMode() {
  if (!table) return;
  if (!table.getColumn(FREE_TO_PLAY_FIELD)) {
    setStatus("Free Games needs the database feed to include the AQ Free To Play column.", true);
    return;
  }
  if (freeGamesModeActive) {
    freeGamesModeActive = false;
    if (freeGamesButton) freeGamesButton.setAttribute("aria-pressed", "false");
    applyGlobalSearch();
    setStatus("Free Games filter cleared.", false);
    return;
  }
  if (gemstationModeActive) {
    searchElement.value = "";
    leaveGemstationMode();
  }

  searchElement.value = "";
  clearColumnFilters();
  table.clearFilter(true);
  steamDeckVerifiedModeActive = false;
  wantToPlayModeActive = false;
  if (steamDeckVerifiedButton) steamDeckVerifiedButton.setAttribute("aria-pressed", "false");
  updateWantToPlayButton();
  freeGamesModeActive = true;
  if (freeGamesButton) freeGamesButton.setAttribute("aria-pressed", "true");
  table.setFilter(globalSearchFilter);
  setStatus("Free Games: showing games marked Y in Free To Play.", false);
  updateFilteredCardsButton();
}

function enterSteamDeckVerifiedMode() {
  if (!table) return;
  if (!table.getColumn(STEAM_DECK_STATUS_FIELD)) {
    setStatus("Steam Deck Verified needs the database feed to include column AR, Steam Deck Status.", true);
    return;
  }
  if (steamDeckVerifiedModeActive) {
    steamDeckVerifiedModeActive = false;
    if (steamDeckVerifiedButton) steamDeckVerifiedButton.setAttribute("aria-pressed", "false");
    applyGlobalSearch();
    setStatus("Steam Deck Verified filter cleared.", false);
    return;
  }

  if (gemstationModeActive) {
    searchElement.value = "";
    leaveGemstationMode();
  }

  searchElement.value = "";
  clearColumnFilters();
  table.clearFilter(true);
  freeGamesModeActive = false;
  wantToPlayModeActive = false;
  if (freeGamesButton) freeGamesButton.setAttribute("aria-pressed", "false");
  updateWantToPlayButton();
  steamDeckVerifiedModeActive = true;
  if (steamDeckVerifiedButton) steamDeckVerifiedButton.setAttribute("aria-pressed", "true");
  table.setFilter(globalSearchFilter);
  setStatus('Steam Deck Verified: showing games marked "Verified".', false);
  sendUsageEvent("database_filter", {
    column_name: "Steam Deck Status",
    filter_type: "button",
    selected_value_count: 1,
    selected_values: "Verified",
    notes_only: false,
    result_count: activeResultCount(),
  });
  updateFilteredCardsButton();
}

function enterWantToPlayMode() {
  if (!table) return;
  if (wantToPlayModeActive) {
    wantToPlayModeActive = false;
    updateWantToPlayButton();
    applyGlobalSearch();
    setStatus("Want to play filter cleared.", false);
    return;
  }
  if (!favoriteGameKeys.size) {
    setStatus("Save games to Want to play from their game cards first.", false);
    return;
  }
  if (gemstationModeActive) {
    searchElement.value = "";
    leaveGemstationMode();
  }
  searchElement.value = "";
  clearColumnFilters();
  table.clearFilter(true);
  freeGamesModeActive = false;
  steamDeckVerifiedModeActive = false;
  if (freeGamesButton) freeGamesButton.setAttribute("aria-pressed", "false");
  if (steamDeckVerifiedButton) steamDeckVerifiedButton.setAttribute("aria-pressed", "false");
  wantToPlayModeActive = true;
  updateWantToPlayButton();
  table.setFilter(globalSearchFilter);
  setStatus("Want to play: showing games saved in this browser.", false);
  updateFilteredCardsButton();
}

async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
      return;
    }

    if (!document.fullscreenEnabled || typeof document.documentElement.requestFullscreen !== "function") {
      setStatus("Full screen is not available in this browser or embed.", true);
      return;
    }

    await document.documentElement.requestFullscreen();
  } catch (error) {
    console.error("Keldric Gaming full-screen error:", error);
    setStatus("Could not enter full screen. Check that the Blogger iframe allows full screen, or press Esc to exit.", true);
  }
}

fullscreenButton.addEventListener("click", toggleFullscreen);

document.addEventListener("fullscreenchange", function () {
  const isFullscreen = Boolean(document.fullscreenElement);
  fullscreenButton.textContent = isFullscreen ? "Exit full screen" : "Full screen";
  fullscreenButton.setAttribute("aria-pressed", String(isFullscreen));
  if (table) window.requestAnimationFrame(function () { table.redraw(true); });
});

function addColumnPicker(columns) {
  const headerActions = document.querySelector(".header-actions");
  if (!headerActions) return;

  const actionRow = document.createElement("div");
  actionRow.className = "header-button-row";
  const surpriseControlsRow = document.createElement("div");
  surpriseControlsRow.className = "header-button-row surprise-controls-row";
  const steamDeckVerifiedRow = document.createElement("div");
  steamDeckVerifiedRow.className = "header-button-row steam-deck-verified-row";
  const releaseTypeFilterRow = document.createElement("div");
  releaseTypeFilterRow.className = "header-button-row release-type-filter-row";
  headerActions.append(actionRow, surpriseControlsRow, steamDeckVerifiedRow, releaseTypeFilterRow);

  const toggleButton = document.createElement("button");
  toggleButton.id = "column-picker-toggle";
  toggleButton.type = "button";
  toggleButton.textContent = "Choose columns";
  toggleButton.setAttribute("aria-expanded", "false");
  toggleButton.setAttribute("aria-controls", "column-picker-menu");
  columnPickerToggleButton = toggleButton;

  const surpriseButton = document.createElement("button");
  surpriseButton.id = "surprise-me-button";
  surpriseButton.type = "button";
  surpriseButton.textContent = "Surprise me";
  surpriseButton.setAttribute("aria-label", "Show a random game matching the current filters");
  surpriseButton.addEventListener("click", openSurpriseMe);

  const newestButton = document.createElement("button");
  newestButton.id = "newest-game-button";
  newestButton.type = "button";
  newestButton.textContent = "NEWEST GAMES";
  newestButton.setAttribute("aria-label", "Show the most recently submitted game and browse older submissions");
  newestButton.addEventListener("click", openNewestGame);

  const freeButton = document.createElement("button");
  freeButton.id = "free-games-button";
  freeButton.className = "free-games-button";
  freeButton.type = "button";
  freeButton.textContent = "FREE GAMES";
  freeButton.title = "Filter the database to games marked Y in the Free To Play column";
  freeButton.setAttribute("aria-label", "Show games marked Y in the Free To Play column");
  freeButton.setAttribute("aria-pressed", "false");
  freeButton.addEventListener("click", enterFreeGamesMode);
  freeGamesButton = freeButton;

  const steamDeckVerified = document.createElement("button");
  steamDeckVerified.id = "steam-deck-verified-button";
  steamDeckVerified.type = "button";
  steamDeckVerified.textContent = "Steam Deck Verified";
  steamDeckVerified.title = 'Filter games to Steam Deck Status "Verified"';
  steamDeckVerified.setAttribute("aria-label", 'Show games with Steam Deck Status "Verified"');
  steamDeckVerified.setAttribute("aria-pressed", "false");
  steamDeckVerified.addEventListener("click", enterSteamDeckVerifiedMode);
  steamDeckVerifiedButton = steamDeckVerified;

  const releaseOrder = document.createElement("select");
  releaseOrder.id = "release-order-filter";
  releaseOrder.className = "release-type-filter-select";
  releaseOrder.setAttribute("aria-label", "Choose newest or oldest releases");
  [{ value: "newest", label: "Newest" }, { value: "oldest", label: "Oldest" }].forEach(function (option) {
    const item = document.createElement("option");
    item.value = option.value;
    item.textContent = option.label;
    releaseOrder.appendChild(item);
  });
  releaseOrder.value = "newest";
  releaseOrderSelect = releaseOrder;

  const releaseType = document.createElement("select");
  releaseType.id = "release-game-type-filter";
  releaseType.className = "release-type-filter-select";
  releaseType.setAttribute("aria-label", "Choose a starred game type");
  const releaseTypePlaceholder = document.createElement("option");
  releaseTypePlaceholder.value = "";
  releaseTypePlaceholder.textContent = "Choose game type…";
  releaseType.appendChild(releaseTypePlaceholder);
  RELEASE_TYPE_OPTIONS.forEach(function (type) {
    const option = document.createElement("option");
    option.value = type;
    option.textContent = type;
    releaseType.appendChild(option);
  });
  releaseTypeSelect = releaseType;
  releaseTypeFilterRow.append(releaseOrder, releaseType);
  releaseOrder.addEventListener("change", applyReleaseTypeControls);
  releaseType.addEventListener("change", applyReleaseTypeControls);

  if (!filteredCardsButton) filteredCardsButton = document.getElementById("view-filtered-cards");
  if (filteredCardsButton && filteredCardsButton.dataset.clickBound !== "true") {
    filteredCardsButton.addEventListener("click", openFilteredCards);
    filteredCardsButton.dataset.clickBound = "true";
  }

  const comparisonSelect = document.createElement("select");
  comparisonSelect.id = "comparison-game-filter";
  comparisonSelect.className = "comparison-filter-select";
  comparisonSelect.setAttribute("aria-label", "Filter Comparison by game");
  const defaultOption = document.createElement("option");
  defaultOption.value = "";
  defaultOption.textContent = "Compare by game…";
  comparisonSelect.appendChild(defaultOption);
  COMPARISON_FILTER_OPTIONS.forEach(function (option) {
    const item = document.createElement("option");
    item.value = option.abbreviation;
    item.textContent = option.phrase;
    comparisonSelect.appendChild(item);
  });
  comparisonFilterSelect = comparisonSelect;
  comparisonSelect.disabled = !comparisonFilterField;
  if (!comparisonFilterField) comparisonSelect.title = "The database feed does not include a Comparison column.";
  actionRow.append(comparisonSelect, toggleButton);
  surpriseControlsRow.append(surpriseButton, newestButton, freeButton);
  steamDeckVerifiedRow.appendChild(steamDeckVerified);

  comparisonSelect.addEventListener("change", function () {
    if (!comparisonFilterField) return;
    const control = columnFilterControls.get(comparisonFilterField);
    if (!control) return;
    const state = getColumnFilterState(comparisonFilterField);
    state.query = comparisonSelect.value;
    state.selectedValues = [];
    state.ignoredValues = [];
    state.notesOnly = false;
    control.input.value = state.query;
    control.success({
      query: state.query,
      selectedValues: [],
      ignoredValues: [],
      notesOnly: false,
    });
    updateChoicesButton(control.button, state, comparisonFilterField);
    updateFilteredCardsButton();
    scheduleSearchUsage("column", comparisonFilterField, "Comparison", function () {
      return state.query;
    });
  });

  const menu = document.createElement("div");
  menu.id = "column-picker-menu";
  menu.className = "column-picker-menu";
  menu.hidden = true;
  menu.setAttribute("role", "dialog");
  menu.setAttribute("aria-label", "Choose visible columns");
  columnPickerMenu = menu;

  const menuHeader = document.createElement("div");
  menuHeader.className = "column-picker-header";

  const menuTitle = document.createElement("strong");
  menuTitle.textContent = "Visible columns";

  const showAllButton = document.createElement("button");
  showAllButton.type = "button";
  showAllButton.className = "column-picker-show-all";
  showAllButton.textContent = "Show all";

  const choiceList = document.createElement("div");
  choiceList.className = "column-picker-list";
  choiceList.setAttribute("role", "group");
  choiceList.setAttribute("aria-label", "Database columns");

  const doneButton = document.createElement("button");
  doneButton.type = "button";
  doneButton.className = "column-picker-done";
  doneButton.textContent = "Done";

  menuHeader.append(menuTitle, showAllButton);
  menu.append(menuHeader, choiceList, doneButton);
  headerActions.appendChild(menu);

  const checkboxes = [];

  function syncCheckboxes() {
    checkboxes.forEach(function (entry) {
      entry.checkbox.checked = entry.field === "c0" || (entry.field !== GEMSTATION_DATE_FIELD && !hiddenColumnFields.has(entry.field));
    });
  }
  syncColumnPickerCheckboxes = syncCheckboxes;

  columns.forEach(function (definition) {
    const field = definition.field;
    if (field === RELEASE_DATE_NEWEST_SORT_FIELD || field === RELEASE_DATE_OLDEST_SORT_FIELD) return;
    const label = document.createElement("label");
    label.className = "column-picker-choice";

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = field === "c0" || (field !== GEMSTATION_DATE_FIELD && !hiddenColumnFields.has(field));
    checkbox.disabled = field === "c0" || field === GEMSTATION_DATE_FIELD;

    const text = document.createElement("span");
    text.textContent = field === "c0"
      ? definition.title + " (always shown)"
      : (field === GEMSTATION_DATE_FIELD ? definition.title + " (Gemstation view only)" : definition.title);

    checkbox.addEventListener("change", function () {
      const column = table.getColumn(field);
      if (!column || field === "c0" || field === GEMSTATION_DATE_FIELD) {
        checkbox.checked = true;
        return;
      }

      if (checkbox.checked) {
        column.show();
        hiddenColumnFields.delete(field);
      } else {
        column.hide();
        hiddenColumnFields.add(field);
      }

      saveHiddenColumns();
      window.requestAnimationFrame(function () {
        table.redraw(true);
      });
    });

    label.append(checkbox, text);
    choiceList.appendChild(label);
    checkboxes.push({ field: field, checkbox: checkbox });
  });

  function closeMenu() {
    menu.hidden = true;
    toggleButton.setAttribute("aria-expanded", "false");
  }

  toggleButton.addEventListener("click", function () {
    menu.hidden = !menu.hidden;
    toggleButton.setAttribute("aria-expanded", String(!menu.hidden));
    if (!menu.hidden) {
      const firstEnabled = choiceList.querySelector("input:not(:disabled)");
      if (firstEnabled) firstEnabled.focus();
    }
  });

  showAllButton.addEventListener("click", function () {
    hiddenColumnFields.clear();
    columns.forEach(function (definition) {
      if (definition.field !== "c0" && definition.field !== GEMSTATION_DATE_FIELD && definition.field !== RELEASE_DATE_NEWEST_SORT_FIELD && definition.field !== RELEASE_DATE_OLDEST_SORT_FIELD) table.showColumn(definition.field);
    });
    saveHiddenColumns();
    syncCheckboxes();
    window.requestAnimationFrame(function () {
      table.redraw(true);
    });
  });

  doneButton.addEventListener("click", function () {
    closeMenu();
    toggleButton.focus();
  });

  document.addEventListener("click", function (event) {
    if (!menu.hidden && !menu.contains(event.target) && !toggleButton.contains(event.target)) {
      closeMenu();
    }
  });

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && !menu.hidden) {
      closeMenu();
      toggleButton.focus();
    }
  });
}

// Size columns from the complete header title and its controls, never from row values.
function sizeColumnsFromHeaderTitles(keepLarger) {
  if (!table) return;
  const measure = document.createElement("canvas").getContext("2d");
  if (!measure) return;
  table.getColumns().forEach(function (column) {
    const field = column.getField();
    const index = /^c(\d+)$/.exec(field || "");
    if (!index || Number(index[1]) < 1) return;
    const element = column.getElement();
    const title = element && element.querySelector(".tabulator-col-title");
    const content = element && element.querySelector(".tabulator-col-content");
    const holder = element && element.querySelector(".tabulator-col-title-holder");
    const sorter = element && element.querySelector(".tabulator-col-sorter");
    if (!title || !content || !holder || !element.getClientRects().length) return;
    const titleStyle = getComputedStyle(title);
    const contentStyle = getComputedStyle(content);
    const holderStyle = getComputedStyle(holder);
    measure.font = titleStyle.font || [
      titleStyle.fontStyle, titleStyle.fontWeight, titleStyle.fontSize, titleStyle.fontFamily
    ].join(" ");
    const text = String(column.getDefinition().title || "");
    const letterSpacing = parseFloat(titleStyle.letterSpacing) || 0;
    const titleWidth = measure.measureText(text).width + Math.max(0, text.length - 1) * letterSpacing;
    const padding = (parseFloat(contentStyle.paddingLeft) || 0) + (parseFloat(contentStyle.paddingRight) || 0);
    const controls = sorter ? Math.max(sorter.scrollWidth, sorter.getBoundingClientRect().width) : 0;
    const gap = controls ? (parseFloat(holderStyle.columnGap) || 0) : 0;
    // Include a small buffer for borders and browser rounding.
    const width = Math.max(90, Math.ceil(titleWidth + padding + controls + gap + 32));
    column.getDefinition().width = width;
    if (keepLarger ? column.getWidth() < width : column.getWidth() !== width) {
      column.setWidth(width);
    }
  });
}

function addColumnHideButtons() {
  if (!table) return;

  databaseHeaders.forEach(function (title, index) {
    const field = "c" + index;
    if (index === 0 || field === GEMSTATION_DATE_FIELD) return;

    const column = table.getColumn(field);
    const columnElement = column && column.getElement();
    if (!columnElement || columnElement.querySelector(".column-hide-button")) return;

    const sorter = columnElement.querySelector(".tabulator-col-sorter");
    if (!sorter) return;

    columnElement.classList.add("has-column-hide-button");
    const hideButton = document.createElement("button");
    hideButton.type = "button";
    hideButton.className = "column-hide-button";
    hideButton.textContent = "×";
    hideButton.title = "Hide " + title + " column";
    hideButton.setAttribute("aria-label", "Hide " + title + " column");
    ["pointerdown", "mousedown", "touchstart"].forEach(function (eventName) {
      hideButton.addEventListener(eventName, function (event) {
        event.stopPropagation();
      });
    });
    hideButton.addEventListener("click", function (event) {
      event.preventDefault();
      event.stopPropagation();

      if (!table || !table.getColumn(field)) return;
      table.getColumn(field).hide();
      hiddenColumnFields.add(field);
      saveHiddenColumns();
      if (typeof syncColumnPickerCheckboxes === "function") syncColumnPickerCheckboxes();
      window.requestAnimationFrame(function () {
        table.redraw(true);
      });
    });
    sorter.appendChild(hideButton);
  });
}

async function startDatabase() {
  if (isLoading) return;
  isLoading = true;
  retryButton.hidden = true;
  retryButton.disabled = true;
  retryButton.textContent = "Reloading…";

  if (typeof window.Tabulator === "undefined") {
    setStatus("The table library did not load. Check your internet connection and refresh.", true);
    retryButton.hidden = false;
    retryButton.disabled = false;
    retryButton.textContent = "Reload database";
    isLoading = false;
    return;
  }

  setStatus("Loading game database…", false);

  try {
    const payload = await loadDatabase();
    const normalized = normalizeResponse(payload);

    table = new window.Tabulator("#game-table", {
      data: normalized.data,
      columns: normalized.columns,
      height: "100%",
      layout: "fitData",
      movableColumns: true,
      movableRows: false,
      placeholder: "No games match these filters.",
    });

    table.on("columnVisibilityChanged", function (_column, visible) {
      if (visible) window.requestAnimationFrame(function () { sizeColumnsFromHeaderTitles(true); });
    });
    table.on("renderComplete", function () {
      window.requestAnimationFrame(function () { sizeColumnsFromHeaderTitles(true); });
    });
    table.on("tableBuilt", function () {
      addColumnHideButtons();
      window.requestAnimationFrame(function () { sizeColumnsFromHeaderTitles(false); });
      if (document.fonts) document.fonts.ready.then(function () {
        window.requestAnimationFrame(function () { sizeColumnsFromHeaderTitles(false); });
      });
    });
    addColumnPicker(normalized.columns);
    window.requestAnimationFrame(addColumnHideButtons);

    if (!databaseControlsBound) {
      searchElement.addEventListener("input", function () {
        applyGlobalSearch();
        updateFilteredCardsButton();
        scheduleSearchUsage("all_columns", "", "", function () { return searchElement.value; });
      });
      clearButton.addEventListener("click", function () {
        const filtersWereActive = hasActiveUserFilters();
        searchElement.value = "";
        releaseTypeFilterValue = "";
        if (releaseTypeSelect) releaseTypeSelect.value = "";
        if (releaseOrderSelect) releaseOrderSelect.value = "newest";
        restoreReleaseTypeSorters();
        if (gemstationModeActive) {
          leaveGemstationMode();
          return;
        }
        freeGamesModeActive = false;
        steamDeckVerifiedModeActive = false;
        wantToPlayModeActive = false;
        if (freeGamesButton) freeGamesButton.setAttribute("aria-pressed", "false");
        if (steamDeckVerifiedButton) steamDeckVerifiedButton.setAttribute("aria-pressed", "false");
        updateWantToPlayButton();
        if (filtersWereActive) sendUsageEvent("database_filters_cleared", { result_count: databaseRows.length });
        clearColumnFilters();
        table.clearFilter(true);
        updateFilteredCardsButton();
      });
      databaseControlsBound = true;
    }

    table.on("tableBuilt", function () {
      installMobileDatabase();
      restoreSharedView();
      applyGlobalSearch();
      openSharedGameCardFromUrl();
      announceEmbeddedGameCardReady();
    });

    const recordCount = Number(payload.totalRecords);
    const shownCount = Number.isFinite(recordCount) ? recordCount : normalized.data.length;
    countElement.textContent = shownCount.toLocaleString() + " games";
    setStatus("Loaded " + shownCount.toLocaleString() + " games from the Master worksheet.", false);
  } catch (error) {
    console.error("Keldric Gaming database error:", error);
    if (table) {
      setStatus("Could not reload the database. The currently loaded data is still shown. " + error.message, true);
    } else {
      countElement.textContent = "";
      setStatus("Could not load the game database. " + error.message, true);
    }
    retryButton.hidden = false;
  } finally {
    retryButton.disabled = false;
    retryButton.textContent = "Reload database";
    isLoading = false;
  }
}

if (shareFilteredViewButton) shareFilteredViewButton.addEventListener("click", copyFilteredViewLink);
if (compareSelectedButton) compareSelectedButton.addEventListener("click", openSelectedComparison);
if (clearCompareButton) clearCompareButton.addEventListener("click", clearCompareSelection);
if (wantToPlayFilterButton) wantToPlayFilterButton.addEventListener("click", enterWantToPlayMode);
updateWantToPlayButton();
updateCompareButton();
retryButton.addEventListener("click", startDatabase);

startDatabase();


;
/* html-to-image 1.11.13
MIT License

Copyright (c) 2017-2025 W.Y.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

*/
!function(t,e){"object"==typeof exports&&"undefined"!=typeof module?e(exports):"function"==typeof define&&define.amd?define(["exports"],e):e((t="undefined"!=typeof globalThis?globalThis:t||self).htmlToImage={})}(this,(function(t){"use strict";function e(t,e,n,r){return new(n||(n=Promise))((function(i,o){function u(t){try{a(r.next(t))}catch(t){o(t)}}function c(t){try{a(r.throw(t))}catch(t){o(t)}}function a(t){var e;t.done?i(t.value):(e=t.value,e instanceof n?e:new n((function(t){t(e)}))).then(u,c)}a((r=r.apply(t,e||[])).next())}))}function n(t,e){var n,r,i,o,u={label:0,sent:function(){if(1&i[0])throw i[1];return i[1]},trys:[],ops:[]};return o={next:c(0),throw:c(1),return:c(2)},"function"==typeof Symbol&&(o[Symbol.iterator]=function(){return this}),o;function c(c){return function(a){return function(c){if(n)throw new TypeError("Generator is already executing.");for(;o&&(o=0,c[0]&&(u=0)),u;)try{if(n=1,r&&(i=2&c[0]?r.return:c[0]?r.throw||((i=r.return)&&i.call(r),0):r.next)&&!(i=i.call(r,c[1])).done)return i;switch(r=0,i&&(c=[2&c[0],i.value]),c[0]){case 0:case 1:i=c;break;case 4:return u.label++,{value:c[1],done:!1};case 5:u.label++,r=c[1],c=[0];continue;case 7:c=u.ops.pop(),u.trys.pop();continue;default:if(!(i=u.trys,(i=i.length>0&&i[i.length-1])||6!==c[0]&&2!==c[0])){u=0;continue}if(3===c[0]&&(!i||c[1]>i[0]&&c[1]<i[3])){u.label=c[1];break}if(6===c[0]&&u.label<i[1]){u.label=i[1],i=c;break}if(i&&u.label<i[2]){u.label=i[2],u.ops.push(c);break}i[2]&&u.ops.pop(),u.trys.pop();continue}c=e.call(t,u)}catch(t){c=[6,t],r=0}finally{n=i=0}if(5&c[0])throw c[1];return{value:c[0]?c[1]:void 0,done:!0}}([c,a])}}}var r,i=(r=0,function(){return r+=1,"u".concat("0000".concat((Math.random()*Math.pow(36,4)<<0).toString(36)).slice(-4)).concat(r)});function o(t){for(var e=[],n=0,r=t.length;n<r;n++)e.push(t[n]);return e}var u=null;function c(t){return void 0===t&&(t={}),u||(u=t.includeStyleProperties?t.includeStyleProperties:o(window.getComputedStyle(document.documentElement)))}function a(t,e){var n=(t.ownerDocument.defaultView||window).getComputedStyle(t).getPropertyValue(e);return n?parseFloat(n.replace("px","")):0}function s(t,e){void 0===e&&(e={});var n,r,i,o=e.width||(r=a(n=t,"border-left-width"),i=a(n,"border-right-width"),n.clientWidth+r+i),u=e.height||function(t){var e=a(t,"border-top-width"),n=a(t,"border-bottom-width");return t.clientHeight+e+n}(t);return{width:o,height:u}}var l=16384;function f(t,e){return void 0===e&&(e={}),t.toBlob?new Promise((function(n){t.toBlob(n,e.type?e.type:"image/png",e.quality?e.quality:1)})):new Promise((function(n){for(var r=window.atob(t.toDataURL(e.type?e.type:void 0,e.quality?e.quality:void 0).split(",")[1]),i=r.length,o=new Uint8Array(i),u=0;u<i;u+=1)o[u]=r.charCodeAt(u);n(new Blob([o],{type:e.type?e.type:"image/png"}))}))}function h(t){return new Promise((function(e,n){var r=new Image;r.onload=function(){r.decode().then((function(){requestAnimationFrame((function(){return e(r)}))}))},r.onerror=n,r.crossOrigin="anonymous",r.decoding="async",r.src=t}))}function d(t){return e(this,void 0,void 0,(function(){return n(this,(function(e){return[2,Promise.resolve().then((function(){return(new XMLSerializer).serializeToString(t)})).then(encodeURIComponent).then((function(t){return"data:image/svg+xml;charset=utf-8,".concat(t)}))]}))}))}function v(t,r,i){return e(this,void 0,void 0,(function(){var e,o,u;return n(this,(function(n){return e="http://www.w3.org/2000/svg",o=document.createElementNS(e,"svg"),u=document.createElementNS(e,"foreignObject"),o.setAttribute("width","".concat(r)),o.setAttribute("height","".concat(i)),o.setAttribute("viewBox","0 0 ".concat(r," ").concat(i)),u.setAttribute("width","100%"),u.setAttribute("height","100%"),u.setAttribute("x","0"),u.setAttribute("y","0"),u.setAttribute("externalResourcesRequired","true"),o.appendChild(u),u.appendChild(t),[2,d(o)]}))}))}var p=function(t,e){if(t instanceof e)return!0;var n=Object.getPrototypeOf(t);return null!==n&&(n.constructor.name===e.name||p(n,e))};function g(t,e,n,r){var i=".".concat(t,":").concat(e),o=n.cssText?function(t){var e=t.getPropertyValue("content");return"".concat(t.cssText," content: '").concat(e.replace(/'|"/g,""),"';")}(n):function(t,e){return c(e).map((function(e){var n=t.getPropertyValue(e),r=t.getPropertyPriority(e);return"".concat(e,": ").concat(n).concat(r?" !important":"",";")})).join(" ")}(n,r);return document.createTextNode("".concat(i,"{").concat(o,"}"))}function m(t,e,n,r){var o=window.getComputedStyle(t,n),u=o.getPropertyValue("content");if(""!==u&&"none"!==u){var c=i();try{e.className="".concat(e.className," ").concat(c)}catch(t){return}var a=document.createElement("style");a.appendChild(g(c,n,o,r)),e.appendChild(a)}}var w="application/font-woff",y="image/jpeg",b={woff:w,woff2:w,ttf:"application/font-truetype",eot:"application/vnd.ms-fontobject",png:"image/png",jpg:y,jpeg:y,gif:"image/gif",tiff:"image/tiff",svg:"image/svg+xml",webp:"image/webp"};function S(t){var e=function(t){var e=/\.([^./]*?)$/g.exec(t);return e?e[1]:""}(t).toLowerCase();return b[e]||""}function E(t){return-1!==t.search(/^(data:)/)}function x(t,e){return"data:".concat(e,";base64,").concat(t)}function C(t,r,i){return e(this,void 0,void 0,(function(){var e,o;return n(this,(function(n){switch(n.label){case 0:return[4,fetch(t,r)];case 1:if(404===(e=n.sent()).status)throw new Error('Resource "'.concat(e.url,'" not found'));return[4,e.blob()];case 2:return o=n.sent(),[2,new Promise((function(t,n){var r=new FileReader;r.onerror=n,r.onloadend=function(){try{t(i({res:e,result:r.result}))}catch(t){n(t)}},r.readAsDataURL(o)}))]}}))}))}var P={};function R(t,r,i){return e(this,void 0,void 0,(function(){var e,o,u,c,a;return n(this,(function(n){switch(n.label){case 0:if(e=function(t,e,n){var r=t.replace(/\?.*/,"");return n&&(r=t),/ttf|otf|eot|woff2?/i.test(r)&&(r=r.replace(/.*\//,"")),e?"[".concat(e,"]").concat(r):r}(t,r,i.includeQueryParams),null!=P[e])return[2,P[e]];i.cacheBust&&(t+=(/\?/.test(t)?"&":"?")+(new Date).getTime()),n.label=1;case 1:return n.trys.push([1,3,,4]),[4,C(t,i.fetchRequestInit,(function(t){var e=t.res,n=t.result;return r||(r=e.headers.get("Content-Type")||""),function(t){return t.split(/,/)[1]}(n)}))];case 2:return u=n.sent(),o=x(u,r),[3,4];case 3:return c=n.sent(),o=i.imagePlaceholder||"",a="Failed to fetch resource: ".concat(t),c&&(a="string"==typeof c?c:c.message),a&&console.warn(a),[3,4];case 4:return P[e]=o,[2,o]}}))}))}function T(t){return e(this,void 0,void 0,(function(){var e;return n(this,(function(n){return"data:,"===(e=t.toDataURL())?[2,t.cloneNode(!1)]:[2,h(e)]}))}))}function A(t,r){return e(this,void 0,void 0,(function(){var e,i,o,u;return n(this,(function(n){switch(n.label){case 0:return t.currentSrc?(e=document.createElement("canvas"),i=e.getContext("2d"),e.width=t.clientWidth,e.height=t.clientHeight,null==i||i.drawImage(t,0,0,e.width,e.height),[2,h(e.toDataURL())]):(o=t.poster,u=S(o),[4,R(o,u,r)]);case 1:return[2,h(n.sent())]}}))}))}function k(t,r){var i;return e(this,void 0,void 0,(function(){return n(this,(function(e){switch(e.label){case 0:return e.trys.push([0,3,,4]),(null===(i=null==t?void 0:t.contentDocument)||void 0===i?void 0:i.body)?[4,I(t.contentDocument.body,r,!0)]:[3,2];case 1:return[2,e.sent()];case 2:return[3,4];case 3:return e.sent(),[3,4];case 4:return[2,t.cloneNode(!1)]}}))}))}var L=function(t){return null!=t.tagName&&"SVG"===t.tagName.toUpperCase()};function N(t,e,n){return p(e,Element)&&(function(t,e,n){var r=e.style;if(r){var i=window.getComputedStyle(t);i.cssText?(r.cssText=i.cssText,r.transformOrigin=i.transformOrigin):c(n).forEach((function(n){var o=i.getPropertyValue(n);if("font-size"===n&&o.endsWith("px")){var u=Math.floor(parseFloat(o.substring(0,o.length-2)))-.1;o="".concat(u,"px")}p(t,HTMLIFrameElement)&&"display"===n&&"inline"===o&&(o="block"),"d"===n&&e.getAttribute("d")&&(o="path(".concat(e.getAttribute("d"),")")),r.setProperty(n,o,i.getPropertyPriority(n))}))}}(t,e,n),function(t,e,n){m(t,e,":before",n),m(t,e,":after",n)}(t,e,n),function(t,e){p(t,HTMLTextAreaElement)&&(e.innerHTML=t.value),p(t,HTMLInputElement)&&e.setAttribute("value",t.value)}(t,e),function(t,e){if(p(t,HTMLSelectElement)){var n=e,r=Array.from(n.children).find((function(e){return t.value===e.getAttribute("value")}));r&&r.setAttribute("selected","")}}(t,e)),e}function I(t,r,i){return e(this,void 0,void 0,(function(){return n(this,(function(u){return i||!r.filter||r.filter(t)?[2,Promise.resolve(t).then((function(t){return function(t,r){return e(this,void 0,void 0,(function(){return n(this,(function(e){return p(t,HTMLCanvasElement)?[2,T(t)]:p(t,HTMLVideoElement)?[2,A(t,r)]:p(t,HTMLIFrameElement)?[2,k(t,r)]:[2,t.cloneNode(L(t))]}))}))}(t,r)})).then((function(i){return function(t,r,i){var u,c;return e(this,void 0,void 0,(function(){var e;return n(this,(function(n){switch(n.label){case 0:return L(r)?[2,r]:(e=[],0===(e=null!=(a=t).tagName&&"SLOT"===a.tagName.toUpperCase()&&t.assignedNodes?o(t.assignedNodes()):p(t,HTMLIFrameElement)&&(null===(u=t.contentDocument)||void 0===u?void 0:u.body)?o(t.contentDocument.body.childNodes):o((null!==(c=t.shadowRoot)&&void 0!==c?c:t).childNodes)).length||p(t,HTMLVideoElement)?[2,r]:[4,e.reduce((function(t,e){return t.then((function(){return I(e,i)})).then((function(t){t&&r.appendChild(t)}))}),Promise.resolve())]);case 1:return n.sent(),[2,r]}var a}))}))}(t,i,r)})).then((function(e){return N(t,e,r)})).then((function(t){return function(t,r){return e(this,void 0,void 0,(function(){var e,i,o,u,c,a,s,l,f,h,d,v,p;return n(this,(function(n){switch(n.label){case 0:if(0===(e=t.querySelectorAll?t.querySelectorAll("use"):[]).length)return[2,t];i={},p=0,n.label=1;case 1:return p<e.length?(o=e[p],(u=o.getAttribute("xlink:href"))?(c=t.querySelector(u),a=document.querySelector(u),c||!a||i[u]?[3,3]:(s=i,l=u,[4,I(a,r,!0)])):[3,3]):[3,4];case 2:s[l]=n.sent(),n.label=3;case 3:return p++,[3,1];case 4:if((f=Object.values(i)).length){for(h="http://www.w3.org/1999/xhtml",(d=document.createElementNS(h,"svg")).setAttribute("xmlns",h),d.style.position="absolute",d.style.width="0",d.style.height="0",d.style.overflow="hidden",d.style.display="none",v=document.createElementNS(h,"defs"),d.appendChild(v),p=0;p<f.length;p++)v.appendChild(f[p]);t.appendChild(d)}return[2,t]}}))}))}(t,r)}))]:[2,null]}))}))}var D=/url\((['"]?)([^'"]+?)\1\)/g,H=/url\([^)]+\)\s*format\((["']?)([^"']+)\1\)/g,M=/src:\s*(?:url\([^)]+\)\s*format\([^)]+\)[,;]\s*)+/g;function F(t,r,i,o,u){return e(this,void 0,void 0,(function(){var e,c,a,s;return n(this,(function(n){switch(n.label){case 0:return n.trys.push([0,5,,6]),e=i?function(t,e){if(t.match(/^[a-z]+:\/\//i))return t;if(t.match(/^\/\//))return window.location.protocol+t;if(t.match(/^[a-z]+:/i))return t;var n=document.implementation.createHTMLDocument(),r=n.createElement("base"),i=n.createElement("a");return n.head.appendChild(r),n.body.appendChild(i),e&&(r.href=e),i.href=t,i.href}(r,i):r,c=S(r),a=void 0,u?[4,u(e)]:[3,2];case 1:return s=n.sent(),a=x(s,c),[3,4];case 2:return[4,R(e,c,o)];case 3:a=n.sent(),n.label=4;case 4:return[2,t.replace((l=r,f=l.replace(/([.*+?^${}()|\[\]\/\\])/g,"\\$1"),new RegExp("(url\\(['\"]?)(".concat(f,")(['\"]?\\))"),"g")),"$1".concat(a,"$3"))];case 5:return n.sent(),[3,6];case 6:return[2,t]}var l,f}))}))}function V(t){return-1!==t.search(D)}function q(t,r,i){return e(this,void 0,void 0,(function(){var e,o;return n(this,(function(n){return V(t)?(e=function(t,e){var n=e.preferredFontFormat;return n?t.replace(M,(function(t){for(;;){var e=H.exec(t)||[],r=e[0],i=e[2];if(!i)return"";if(i===n)return"src: ".concat(r,";")}})):t}(t,i),o=function(t){var e=[];return t.replace(D,(function(t,n,r){return e.push(r),t})),e.filter((function(t){return!E(t)}))}(e),[2,o.reduce((function(t,e){return t.then((function(t){return F(t,e,r,i)}))}),Promise.resolve(e))]):[2,t]}))}))}function U(t,r,i){var o;return e(this,void 0,void 0,(function(){var e,u;return n(this,(function(n){switch(n.label){case 0:return(e=null===(o=r.style)||void 0===o?void 0:o.getPropertyValue(t))?[4,q(e,null,i)]:[3,2];case 1:return u=n.sent(),r.style.setProperty(t,u,r.style.getPropertyPriority(t)),[2,!0];case 2:return[2,!1]}}))}))}function j(t,r){return e(this,void 0,void 0,(function(){var e,i;return n(this,(function(n){switch(n.label){case 0:return[4,U("background",t,r)];case 1:return n.sent()?[3,3]:[4,U("background-image",t,r)];case 2:n.sent(),n.label=3;case 3:return[4,U("mask",t,r)];case 4:return(i=n.sent())?[3,6]:[4,U("-webkit-mask",t,r)];case 5:i=n.sent(),n.label=6;case 6:return(e=i)?[3,8]:[4,U("mask-image",t,r)];case 7:e=n.sent(),n.label=8;case 8:return e?[3,10]:[4,U("-webkit-mask-image",t,r)];case 9:n.sent(),n.label=10;case 10:return[2]}}))}))}function O(t,r){return e(this,void 0,void 0,(function(){var e,i,o;return n(this,(function(n){switch(n.label){case 0:return(e=p(t,HTMLImageElement))&&!E(t.src)||p(t,SVGImageElement)&&!E(t.href.baseVal)?[4,R(i=e?t.src:t.href.baseVal,S(i),r)]:[2];case 1:return o=n.sent(),[4,new Promise((function(n,i){t.onload=n,t.onerror=r.onImageErrorHandler?function(){for(var t=[],e=0;e<arguments.length;e++)t[e]=arguments[e];try{n(r.onImageErrorHandler.apply(r,t))}catch(t){i(t)}}:i;var u=t;u.decode&&(u.decode=n),"lazy"===u.loading&&(u.loading="eager"),e?(t.srcset="",t.src=o):t.href.baseVal=o}))];case 2:return n.sent(),[2]}}))}))}function B(t,r){return e(this,void 0,void 0,(function(){var e,i;return n(this,(function(n){switch(n.label){case 0:return e=o(t.childNodes),i=e.map((function(t){return z(t,r)})),[4,Promise.all(i).then((function(){return t}))];case 1:return n.sent(),[2]}}))}))}function z(t,r){return e(this,void 0,void 0,(function(){return n(this,(function(e){switch(e.label){case 0:return p(t,Element)?[4,j(t,r)]:[3,4];case 1:return e.sent(),[4,O(t,r)];case 2:return e.sent(),[4,B(t,r)];case 3:e.sent(),e.label=4;case 4:return[2]}}))}))}var W={};function $(t){return e(this,void 0,void 0,(function(){var e,r;return n(this,(function(n){switch(n.label){case 0:return null!=(e=W[t])?[2,e]:[4,fetch(t)];case 1:return[4,n.sent().text()];case 2:return r=n.sent(),e={url:t,cssText:r},W[t]=e,[2,e]}}))}))}function G(t,r){return e(this,void 0,void 0,(function(){var i,o,u,c,a=this;return n(this,(function(s){return i=t.cssText,o=/url\(["']?([^"')]+)["']?\)/g,u=i.match(/url\([^)]+\)/g)||[],c=u.map((function(u){return e(a,void 0,void 0,(function(){var e;return n(this,(function(n){return(e=u.replace(o,"$1")).startsWith("https://")||(e=new URL(e,t.url).href),[2,C(e,r.fetchRequestInit,(function(t){var e=t.result;return i=i.replace(u,"url(".concat(e,")")),[u,e]}))]}))}))})),[2,Promise.all(c).then((function(){return i}))]}))}))}function _(t){if(null==t)return[];for(var e=[],n=t.replace(/(\/\*[\s\S]*?\*\/)/gi,""),r=new RegExp("((@.*?keyframes [\\s\\S]*?){([\\s\\S]*?}\\s*?)})","gi");;){if(null===(u=r.exec(n)))break;e.push(u[0])}n=n.replace(r,"");for(var i=/@import[\s\S]*?url\([^)]*\)[\s\S]*?;/gi,o=new RegExp("((\\s*?(?:\\/\\*[\\s\\S]*?\\*\\/)?\\s*?@media[\\s\\S]*?){([\\s\\S]*?)}\\s*?})|(([\\s\\S]*?){([\\s\\S]*?)})","gi");;){var u;if(null===(u=i.exec(n))){if(null===(u=o.exec(n)))break;i.lastIndex=o.lastIndex}else o.lastIndex=i.lastIndex;e.push(u[0])}return e}function J(t,r){return e(this,void 0,void 0,(function(){var e,i;return n(this,(function(n){return e=[],i=[],t.forEach((function(e){if("cssRules"in e)try{o(e.cssRules||[]).forEach((function(t,n){if(t.type===CSSRule.IMPORT_RULE){var o=n+1,u=$(t.href).then((function(t){return G(t,r)})).then((function(t){return _(t).forEach((function(t){try{e.insertRule(t,t.startsWith("@import")?o+=1:e.cssRules.length)}catch(e){console.error("Error inserting rule from remote css",{rule:t,error:e})}}))})).catch((function(t){console.error("Error loading remote css",t.toString())}));i.push(u)}}))}catch(o){var n=t.find((function(t){return null==t.href}))||document.styleSheets[0];null!=e.href&&i.push($(e.href).then((function(t){return G(t,r)})).then((function(t){return _(t).forEach((function(t){n.insertRule(t,n.cssRules.length)}))})).catch((function(t){console.error("Error loading remote stylesheet",t)}))),console.error("Error inlining remote css file",o)}})),[2,Promise.all(i).then((function(){return t.forEach((function(t){if("cssRules"in t)try{o(t.cssRules||[]).forEach((function(t){e.push(t)}))}catch(e){console.error("Error while reading CSS rules from ".concat(t.href),e)}})),e}))]}))}))}function Q(t){return t.filter((function(t){return t.type===CSSRule.FONT_FACE_RULE})).filter((function(t){return V(t.style.getPropertyValue("src"))}))}function X(t,r){return e(this,void 0,void 0,(function(){return n(this,(function(e){switch(e.label){case 0:if(null==t.ownerDocument)throw new Error("Provided element is not within a Document");return[4,J(o(t.ownerDocument.styleSheets),r)];case 1:return[2,Q(e.sent())]}}))}))}function K(t){return t.trim().replace(/["']/g,"")}function Y(t,r){return e(this,void 0,void 0,(function(){var e,i;return n(this,(function(n){switch(n.label){case 0:return[4,X(t,r)];case 1:return e=n.sent(),i=function(t){var e=new Set;return function t(n){(n.style.fontFamily||getComputedStyle(n).fontFamily).split(",").forEach((function(t){e.add(K(t))})),Array.from(n.children).forEach((function(e){e instanceof HTMLElement&&t(e)}))}(t),e}(t),[4,Promise.all(e.filter((function(t){return i.has(K(t.style.fontFamily))})).map((function(t){var e=t.parentStyleSheet?t.parentStyleSheet.href:null;return q(t.cssText,e,r)})))];case 2:return[2,n.sent().join("\n")]}}))}))}function Z(t,r){return e(this,void 0,void 0,(function(){var e,i,o,u,c;return n(this,(function(n){switch(n.label){case 0:return null==r.fontEmbedCSS?[3,1]:(i=r.fontEmbedCSS,[3,5]);case 1:return r.skipFonts?(o=null,[3,4]):[3,2];case 2:return[4,Y(t,r)];case 3:o=n.sent(),n.label=4;case 4:i=o,n.label=5;case 5:return(e=i)&&(u=document.createElement("style"),c=document.createTextNode(e),u.appendChild(c),t.firstChild?t.insertBefore(u,t.firstChild):t.appendChild(u)),[2]}}))}))}function tt(t,r){return void 0===r&&(r={}),e(this,void 0,void 0,(function(){var e,i,o,u;return n(this,(function(n){switch(n.label){case 0:return e=s(t,r),i=e.width,o=e.height,[4,I(t,r,!0)];case 1:return[4,Z(u=n.sent(),r)];case 2:return n.sent(),[4,z(u,r)];case 3:return n.sent(),function(t,e){var n=t.style;e.backgroundColor&&(n.backgroundColor=e.backgroundColor),e.width&&(n.width="".concat(e.width,"px")),e.height&&(n.height="".concat(e.height,"px"));var r=e.style;null!=r&&Object.keys(r).forEach((function(t){n[t]=r[t]}))}(u,r),[4,v(u,i,o)];case 4:return[2,n.sent()]}}))}))}function et(t,r){return void 0===r&&(r={}),e(this,void 0,void 0,(function(){var e,i,o,u,c,a,f,d,v;return n(this,(function(n){switch(n.label){case 0:return e=s(t,r),i=e.width,o=e.height,[4,tt(t,r)];case 1:return[4,h(n.sent())];case 2:return u=n.sent(),c=document.createElement("canvas"),a=c.getContext("2d"),f=r.pixelRatio||function(){var t,e;try{e=process}catch(t){}var n=e&&e.env?e.env.devicePixelRatio:null;return n&&(t=parseInt(n,10),Number.isNaN(t)&&(t=1)),t||window.devicePixelRatio||1}(),d=r.canvasWidth||i,v=r.canvasHeight||o,c.width=d*f,c.height=v*f,r.skipAutoScale||function(t){(t.width>l||t.height>l)&&(t.width>l&&t.height>l?t.width>t.height?(t.height*=l/t.width,t.width=l):(t.width*=l/t.height,t.height=l):t.width>l?(t.height*=l/t.width,t.width=l):(t.width*=l/t.height,t.height=l))}(c),c.style.width="".concat(d),c.style.height="".concat(v),r.backgroundColor&&(a.fillStyle=r.backgroundColor,a.fillRect(0,0,c.width,c.height)),a.drawImage(u,0,0,c.width,c.height),[2,c]}}))}))}t.getFontEmbedCSS=function(t,r){return void 0===r&&(r={}),e(this,void 0,void 0,(function(){return n(this,(function(e){return[2,Y(t,r)]}))}))},t.toBlob=function(t,r){return void 0===r&&(r={}),e(this,void 0,void 0,(function(){return n(this,(function(e){switch(e.label){case 0:return[4,et(t,r)];case 1:return[4,f(e.sent())];case 2:return[2,e.sent()]}}))}))},t.toCanvas=et,t.toJpeg=function(t,r){return void 0===r&&(r={}),e(this,void 0,void 0,(function(){return n(this,(function(e){switch(e.label){case 0:return[4,et(t,r)];case 1:return[2,e.sent().toDataURL("image/jpeg",r.quality||1)]}}))}))},t.toPixelData=function(t,r){return void 0===r&&(r={}),e(this,void 0,void 0,(function(){var e,i,o,u;return n(this,(function(n){switch(n.label){case 0:return e=s(t,r),i=e.width,o=e.height,[4,et(t,r)];case 1:return u=n.sent(),[2,u.getContext("2d").getImageData(0,0,i,o).data]}}))}))},t.toPng=function(t,r){return void 0===r&&(r={}),e(this,void 0,void 0,(function(){return n(this,(function(e){switch(e.label){case 0:return[4,et(t,r)];case 1:return[2,e.sent().toDataURL()]}}))}))},t.toSvg=tt}));
;
// Project Rogue Discord controls. No visible admin entry point.
let projectRogueDiscordAdminToken = "";
let projectRogueDiscordBusy = false;

async function projectRogueDiscordRequest(body) {
  const response = await fetch(API_URL, {
    method: "POST", redirect: "follow",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ ...body, projectRogueDiscord: 1, token: projectRogueDiscordAdminToken })
  });
  const result = await response.json();
  if (!response.ok || !result.ok) throw new Error(result.error || "Discord request failed.");
  return result;
}

// Blogger's sandbox blocks window.prompt/alert/confirm. HTML dialogs work
// within the database frame without changing Blogger's iframe settings.
function projectRogueDiscordDialog(options) {
  return new Promise(resolve => {
    const dialog = document.createElement("dialog");
    dialog.setAttribute("aria-label", options.title);
    dialog.style.cssText = "position:fixed;inset:0;margin:auto;width:min(420px,calc(100vw - 28px));" +
      "max-width:calc(100vw - 28px);box-sizing:border-box;padding:22px;border:1px solid #50615c;" +
      "border-radius:12px;background:#1c2426;color:#edf4f0;font:16px/1.45 system-ui,sans-serif;" +
      "box-shadow:0 12px 40px #0009;z-index:2147483647;";
    const title = document.createElement("h2");
    title.textContent = options.title;
    title.style.cssText = "margin:0 0 10px;color:#b8efc7;font:700 21px/1.2 system-ui,sans-serif;";
    const message = document.createElement("p");
    message.textContent = options.message || "";
    message.style.cssText = "margin:0 0 14px;color:#e3ebe7;";
    dialog.append(title, message);
    let input;
    if (options.input) {
      input = document.createElement("input");
      input.type = "password";
      input.autocomplete = "off";
      input.placeholder = "Admin token";
      input.setAttribute("aria-label", "Discord admin token");
      input.style.cssText = "box-sizing:border-box;width:100%;padding:10px;border:1px solid #52645d;" +
        "border-radius:6px;background:#111719;color:#fff;font:inherit;margin-bottom:14px;";
      dialog.appendChild(input);
    }
    const buttons = document.createElement("div");
    buttons.style.cssText = "display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;";
    const makeButton = (label, primary) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.style.cssText = "padding:8px 14px;border:1px solid #557164;border-radius:7px;" +
        "font:650 14px system-ui,sans-serif;cursor:pointer;background:" +
        (primary ? "#b8efc7;color:#14221b;" : "#283331;color:#edf4f0;");
      buttons.appendChild(button);
      return button;
    };
    const finish = value => {
      dialog.close();
      dialog.remove();
      resolve(value);
    };
    if (options.cancel) makeButton("Cancel", false).addEventListener("click", () => finish(null));
    const accept = makeButton(options.accept || "OK", true);
    const submit = () => {
      if (input && !input.value.trim()) { input.focus(); return; }
      finish(input ? input.value.trim() : true);
    };
    accept.addEventListener("click", submit);
    if (input) input.addEventListener("keydown", event => {
      if (event.key === "Enter") { event.preventDefault(); submit(); }
    });
    dialog.addEventListener("cancel", event => { event.preventDefault(); finish(null); });
    dialog.appendChild(buttons);
    document.body.appendChild(dialog);
    dialog.showModal();
    (input || accept).focus();
  });
}

async function unlockProjectRogueDiscord() {
  if (projectRogueDiscordAdminToken) return;
  let message = "Enter your private Project Rogue Discord admin token.";
  while (!projectRogueDiscordAdminToken) {
    const token = await projectRogueDiscordDialog({
      title:"Discord admin", message, input:true, cancel:true, accept:"Unlock"
    });
    if (!token) return;
    projectRogueDiscordAdminToken = token;
    try {
      await projectRogueDiscordRequest({ action:"verify" });
      document.querySelectorAll("[data-project-rogue-discord]").forEach(el => {
        el.hidden = false; el.style.removeProperty("display");
      });
    } catch (error) {
      projectRogueDiscordAdminToken = "";
      message = "Could not unlock. " + error.message + " Try again or cancel.";
    }
  }
}

function installDiscordCardActions(actions, getRow) {
  ["PR", "GD", "UG"].forEach(destination => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "surprise-share-button";
    button.textContent = "Send to " + destination;
    button.dataset.projectRogueDiscord = destination;
    button.hidden = !projectRogueDiscordAdminToken;
    if (button.hidden) button.style.display = "none";
    button.addEventListener("click", async () => {
      if (projectRogueDiscordBusy || !projectRogueDiscordAdminToken) return;
      const row = getRow();
      if (!row) return;
      const labels = {PR:"Project Rogue", GD:"game-discussion", UG:"upcoming-games"};
      const confirmed = await projectRogueDiscordDialog({
        title:"Send to " + labels[destination],
        message:"Send " + cleanGameValue(row.c0) + " to " + labels[destination] + "?",
        cancel:true, accept:"Send"
      });
      if (!confirmed) return;
      projectRogueDiscordBusy = true;
      const oldText = button.textContent;
      button.textContent = "Sending…";
      try {
        const steamUrl = [row.url1, row.url2].find(value => {
          try {
            const url = new URL(value);
            return url.protocol === "https:" &&
              ["store.steampowered.com", "steamcommunity.com"].includes(url.hostname.toLowerCase());
          } catch (_) { return false; }
        }) || "";
        if (destination !== "PR" && !steamUrl) throw new Error("This database row has no Steam link.");
        const png = await captureProjectRogueDiscordCard(actions.closest(".surprise-card"));
        await projectRogueDiscordRequest({action:"send", destination, name:cleanGameValue(row.c0), png, steamUrl});
        await projectRogueDiscordDialog({title:"Card sent", message:"Sent to " + labels[destination] + "."});
      } catch (error) {
        await projectRogueDiscordDialog({title:"Could not send", message:error.message});
      } finally {
        button.textContent = oldText;
        projectRogueDiscordBusy = false;
      }
    });
    actions.appendChild(button);
  });
}

function initProjectRogueDiscordAdmin() {
  const unlock = () => { unlockProjectRogueDiscord().catch(console.error); };
  if (new URLSearchParams(location.search).get("discordAdmin") === "1") unlock();
  document.addEventListener("keydown", event => {
    if (event.ctrlKey && event.shiftKey && event.code === "KeyD") {
      event.preventDefault(); unlock();
    }
  });
  let taps = 0, timer;
  document.addEventListener("click", event => {
    if (!(event.target instanceof Element) || !event.target.closest(".eyebrow")) return;
    clearTimeout(timer);
    if (++taps >= 5) { taps = 0; unlock(); }
    else timer = setTimeout(() => { taps = 0; }, 5000);
  });
  document.querySelectorAll(".eyebrow").forEach(el => {
    el.style.userSelect = "none";
    el.style.touchAction = "manipulation";
  });
}
initProjectRogueDiscordAdmin();

// Embed the same IBM Plex Sans faces used by the database in exported PNGs.
let projectRogueCardFontCssPromise;
function getProjectRogueCardFontCss() {
  if (!projectRogueCardFontCssPromise) {
    projectRogueCardFontCssPromise = (async function () {
      const link = document.querySelector('link[rel="stylesheet"][href*="database-visual-style.css"]');
      if (!link) throw new Error("The IBM Plex Sans stylesheet is missing. Reload the database.");
      const response = await fetch(link.href);
      if (!response.ok) throw new Error("Could not load the card font.");
      const css = await response.text();
      const faces = (css.match(/@font-face\s*\{[^}]+\}/gi) || [])
        .filter(face => /IBM Plex Sans/i.test(face) && /data:font\/woff2;base64,/i.test(face));
      if (!faces.length) throw new Error("The embedded IBM Plex Sans fonts were not found.");
      await Promise.all([400, 500, 600, 700].map(weight =>
        document.fonts.load(weight + ' 16px "IBM Plex Sans"').then(loaded => {
          if (!loaded.length) throw new Error("IBM Plex Sans could not be loaded.");
        })
      ));
      await document.fonts.ready;
      return faces.join("\n");
    })().catch(error => {
      projectRogueCardFontCssPromise = null;
      throw error;
    });
  }
  return projectRogueCardFontCssPromise;
}

async function captureProjectRogueDiscordCard(card) {
  if (!card || !window.htmlToImage) throw new Error("Card capture is unavailable.");
  const width = Math.round(card.getBoundingClientRect().width);
  if (width < 250) throw new Error("Open the full game card first.");
  const host = document.createElement("dialog");
  host.className = "surprise-dialog";
  host.setAttribute("open", "");
  host.setAttribute("aria-hidden", "true");
  host.style.cssText = "position:fixed!important;left:-100000px!important;top:0!important;margin:0!important;width:" +
    width + "px!important;max-width:none!important;max-height:none!important;height:auto!important;overflow:visible!important;pointer-events:none!important;";
  const fontEmbedCSS = await getProjectRogueCardFontCss();
  const copy = card.cloneNode(true);
  [copy, ...copy.querySelectorAll("*")].forEach(element => {
    if (element.namespaceURI === "http://www.w3.org/2000/svg") return;
    element.style.setProperty("font-family", '"IBM Plex Sans", Arial, sans-serif', "important");
  });
  copy.querySelectorAll("[data-project-rogue-discord]").forEach(el => el.remove());
  copy.style.setProperty("width", width + "px", "important");
  copy.style.setProperty("max-height", "none", "important");
  copy.style.setProperty("height", "auto", "important");
  copy.style.setProperty("overflow", "visible", "important");
  copy.style.setProperty("box-shadow", "none", "important");
  const body = copy.querySelector(".surprise-card-body");
  if (body) {
    body.style.setProperty("overflow", "visible", "important");
    body.style.setProperty("height", "auto", "important");
    body.style.setProperty("max-height", "none", "important");
    body.style.setProperty("flex", "none", "important");
  }
  host.appendChild(copy);
  document.body.appendChild(host);
  try {
    // The site's images may be cross-origin. Fetch only approved artwork through
    // the authenticated Apps Script endpoint and embed it in the capture.
    const images = [...copy.querySelectorAll("img")];
    await Promise.all(images.map(async image => {
      const src = image.currentSrc || image.src;
      if (!src || src.startsWith("data:")) return;
      const result = await projectRogueDiscordRequest({ action: "image", url: src });
      image.removeAttribute("srcset");
      image.loading = "eager";
      image.src = result.data;
      await image.decode();
    }));
    const height = Math.ceil(copy.getBoundingClientRect().height);
    if (height > 6000 || height * width > 7000000) throw new Error("This card is too large to capture.");
    const data = await window.htmlToImage.toPng(copy, {
      width, height, pixelRatio: 1, fontEmbedCSS, skipFonts: false,
      style: { margin: "0", transform: "none" }
    });
    if (!data.startsWith("data:image/png;base64,")) throw new Error("PNG capture failed.");
    if (data.length > 9000000) throw new Error("The card image exceeds the upload limit.");
    return data;
  } finally { host.remove(); }
}


