"use strict";

const MOBILE_DATABASE = window.matchMedia("(max-width: 760px)");
const MOBILE_RESULT_BATCH = 60;

function mobileElement(tag, className, label) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (label) element.textContent = label;
  return element;
}

function mobileButton(label, action, className) {
  const button = mobileElement("button", className, label);
  button.type = "button";
  button.addEventListener("click", action);
  return button;
}

function mobileSelect(label, options) {
  const select = document.createElement("select");
  select.setAttribute("aria-label", label);
  options.forEach(([value, text]) => select.add(new Option(text, value)));
  return select;
}

function makeMobileFilterButtonDraggable(button) {
  const storageKey = "projectRogueMobileFilterPosition";
  let drag = null;
  let suppressClick = false;
  let suppressTimer = 0;
  let hasSavedPosition = false;

  function clamp(value, minimum, maximum) {
    return Math.max(minimum, Math.min(value, Math.max(minimum, maximum)));
  }

  function setPosition(left, top) {
    const rect = button.getBoundingClientRect();
    const x = clamp(left, 8, window.innerWidth - rect.width - 8);
    const y = clamp(top, 8, window.innerHeight - rect.height - 8);
    button.style.position = "fixed";
    button.style.left = x + "px";
    button.style.top = y + "px";
    button.style.right = "auto";
    button.style.bottom = "auto";
    return { left: x, top: y };
  }

  function savePosition() {
    const rect = button.getBoundingClientRect();
    const position = setPosition(rect.left, rect.top);
    try {
      localStorage.setItem(storageKey, JSON.stringify(position));
      hasSavedPosition = true;
    } catch (_error) {}
  }

  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || "null");
    if (saved && Number.isFinite(saved.left) && Number.isFinite(saved.top)) {
      setPosition(saved.left, saved.top);
      hasSavedPosition = true;
    }
  } catch (_error) {}

  button.addEventListener("pointerdown", event => {
    if (!event.isPrimary || (event.pointerType === "mouse" && event.button !== 0)) return;
    const rect = button.getBoundingClientRect();
    drag = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, left: rect.left, top: rect.top, moved: false };
    try { button.setPointerCapture(event.pointerId); } catch (_error) {}
  });

  button.addEventListener("pointermove", event => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < 7) return;
    drag.moved = true;
    button.classList.add("is-dragging");
    setPosition(drag.left + dx, drag.top + dy);
    event.preventDefault();
  });

  function finishDrag(event) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const didMove = drag.moved;
    drag = null;
    button.classList.remove("is-dragging");
    if (!didMove) return;
    savePosition();
    suppressClick = true;
    window.clearTimeout(suppressTimer);
    suppressTimer = window.setTimeout(() => { suppressClick = false; }, 700);
  }

  button.addEventListener("pointerup", finishDrag);
  button.addEventListener("pointercancel", finishDrag);
  button.addEventListener("click", event => {
    if (!suppressClick) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    suppressClick = false;
    window.clearTimeout(suppressTimer);
  }, true);

  window.addEventListener("resize", () => {
    if (!hasSavedPosition || drag) return;
    const rect = button.getBoundingClientRect();
    const position = setPosition(rect.left, rect.top);
    try { localStorage.setItem(storageKey, JSON.stringify(position)); } catch (_error) {}
  });
}

function mobileGameThumbnail(row) {
  const frame = mobileElement("span", "mobile-game-art");
  const url = cleanGameValue(row.url2);
  if (!/^https?:\/\//i.test(url)) return frame;
  const link = { url, label: row.c2, kind: getSurpriseLinkKind(url, row.c2) };
  const image = createGameLinkThumbnail(link, row.c0, unavailable => unavailable.remove());
  if (image) frame.append(image);
  return frame;
}

function mobileFilterValueLabel(field, value) {
  if (RELEASE_TYPE_FIELDS.includes(field)) return value.replace(/^\*/, "").trim();
  if (field === FREE_TO_PLAY_FIELD && /^[YN]$/i.test(value)) {
    return value.toUpperCase() === "Y" ? "Free to Play" : "Paid";
  }
  return value;
}

function applyMobileColumnFilter(field) {
  const state = getColumnFilterState(field);
  const control = columnFilterControls.get(field);
  const filterValue = {
    query: state.query,
    selectedValues: state.selectedValues.slice(),
    ignoredValues: state.ignoredValues.slice(),
    notesOnly: state.notesOnly,
  };
  if (control) {
    control.input.value = state.query;
    control.success(filterValue);
    updateChoicesButton(control.button, state, field);
  } else {
    table.setHeaderFilterValue(field, filterValue);
  }
  if (field === comparisonFilterField && comparisonFilterSelect) {
    const match = COMPARISON_FILTER_OPTIONS.find(option => option.abbreviation === state.query);
    comparisonFilterSelect.value = match ? match.abbreviation : "";
  }
  updateDuplicateFilterWarning();
  updateFilteredCardsButton();
  scheduleColumnFilterUsage(field, databaseHeaders[Number(field.slice(1))], state);
}

function installMobileDatabase() {
  if (IS_GAME_CARD_EMBED || document.querySelector(".mobile-results")) return;

  const shell = document.querySelector(".page-shell");
  const track = document.querySelector(".table-frame");
  const actions = document.querySelector(".header-actions");
  const headingAnchor = document.querySelector(".page-header h1") || document.querySelector(".page-header > div:first-child");
  const nav = mobileElement("details", "mobile-site-menu");
  const navToggle = mobileElement("summary", "", "☰");
  navToggle.setAttribute("aria-label", "Site menu");
  const navLinks = mobileElement("nav");
  [["Submit a Game or Correction", SUBMISSION_FORM_URL],
    ["Homepage", "https://www.keldricgaming.com/"],
    ["Definitions", "https://www.keldricgaming.com/p/definitions.html"],
  ].forEach(([label, url]) => {
    const link = mobileElement("a", "", label);
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    navLinks.append(link);
  });
  navLinks.append(mobileButton("Toggle full screen", () => {
    nav.open = false;
    toggleFullscreen();
  }));
  nav.append(navToggle, navLinks);
  headingAnchor.append(nav);

  const quick = mobileSelect("Quick Views", [
    ["browse", "Browse All"],
    ["free", "Free Games"],
    ["verified", "Steam Deck Verified"],
    ["favorites", "Want to play"],
    ["surprise", "Surprise me"],
    ["newest", "Newest Games"],
    ["calendar", "7 Day Release Calendar"],
  ]);
  const quickLabel = mobileElement("label", "", "Quick Views");
  quickLabel.append(quick);
  quickLabel.className = "mobile-quick-views";
  actions.prepend(quickLabel);

  const section = mobileElement("section", "mobile-results");
  section.setAttribute("aria-label", "Game results");
  const scroll = mobileElement("div", "mobile-results-scroll");
  const results = mobileElement("table", "mobile-games");
  const header = results.createTHead().insertRow();
  ["Game Name", "Game Type"].forEach(label => {
    const cell = mobileElement("th", "", label);
    cell.scope = "col";
    header.append(cell);
  });
  const rows = results.createTBody();
  const empty = mobileElement("p", "mobile-empty", "No games match these filters.");
  const more = mobileButton("Show more games", () => appendResults(), "mobile-show-more");
  const observer = new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) appendResults();
  }, { root: scroll, rootMargin: "300px" });
  scroll.append(results, empty, more);

  const fields = databaseHeaders.map((label, index) => ["c" + index, label]);
  const labels = new Map(fields);
  const groups = new Map(UNORDERED_FILTER_GROUPS.map(group => [group.fields[0], group]));
  groups.forEach((group, field) => labels.set(field, group.name));
  labels.set(FREE_TO_PLAY_FIELD, "Free to Play");

  const sort = mobileSelect("Sort", [
    ["default", "Default"],
    ["c0:asc", "Game name A–Z"],
    ["c0:desc", "Game name Z–A"],
    [RELEASE_DATE_NEWEST_SORT_FIELD + ":desc", "Release date · newest"],
    [RELEASE_DATE_OLDEST_SORT_FIELD + ":asc", "Release date · oldest"],
    ["c6:asc", "Game type A–Z"],
    ["c6:desc", "Game type Z–A"],
    ...fields.filter(([field]) => !["c0", "c4", "c6"].includes(field)).flatMap(([field, label]) => [
      [field + ":asc", label + " · ascending"],
      [field + ":desc", label + " · descending"],
    ]),
  ]);
  const sortLabel = mobileElement("label", "", "Sort");
  sortLabel.append(sort);
  const resultCount = mobileElement("span", "mobile-result-count");
  const controls = mobileElement("div", "mobile-result-bar");
  controls.append(sortLabel, resultCount);
  const chips = mobileElement("div", "mobile-filter-chips");
  chips.setAttribute("aria-label", "Applied filters");
  section.append(controls, chips, scroll);
  track.after(section);

  const dialog = mobileElement("dialog", "mobile-filter-dialog");
  dialog.setAttribute("aria-label", "Filters");
  const title = mobileElement("h2", "", "Filters");
  const filterButton = mobileButton("Filters", () => {
    renderFilterField();
    dialog.showModal();
  }, "mobile-filter-launch");
  filterButton.setAttribute("aria-haspopup", "dialog");
  shell.append(filterButton);
  makeMobileFilterButtonDraggable(filterButton);
  const fieldPicker = mobileSelect("Filter by", fields.map(([field, label]) => [field, labels.get(field) || label]));
  if (labels.has("c6")) fieldPicker.value = "c6";
  const filterFieldLabel = mobileElement("label", "", "Filter by");
  filterFieldLabel.append(fieldPicker);
  const fieldSearch = mobileElement("input");
  fieldSearch.type = "search";
  fieldSearch.setAttribute("aria-label", "Filter values by text");
  fieldSearch.placeholder = "Filter values by text";
  const optionSearch = mobileElement("input");
  optionSearch.type = "search";
  optionSearch.setAttribute("aria-label", "Find a choice");
  optionSearch.placeholder = "Find a choice";
  const options = mobileElement("div", "mobile-filter-options");
  const notes = mobileButton("With notes only", () => {
    const field = fieldPicker.value;
    const state = getColumnFilterState(field);
    state.notesOnly = !state.notesOnly;
    notes.setAttribute("aria-pressed", String(state.notesOnly));
    applyMobileColumnFilter(field);
  });
  const filterBar = mobileElement("div", "mobile-filter-footer");
  const reset = mobileButton("Clear filters", () => {
    clearButton.click();
    renderFilterField();
  });
  const show = mobileButton("Show Results", () => dialog.close());
  filterBar.append(reset, show);
  const shortcuts = mobileElement("details", "mobile-filter-shortcuts");
  shortcuts.append(mobileElement("summary", "", "Release and comparison shortcuts"));
  // Mirror the existing shortcut selects so their desktop listeners and shared state still apply.
  const shortcutSelects = [releaseOrderSelect, releaseTypeSelect, comparisonFilterSelect].map(original => {
    const mirror = original.cloneNode(true);
    mirror.removeAttribute("id");
    mirror.addEventListener("change", () => {
      original.value = mirror.value;
      original.dispatchEvent(new Event("change", { bubbles: true }));
      renderFilterField();
    });
    shortcuts.append(mirror);
    return [original, mirror];
  });
  dialog.append(title, filterFieldLabel, shortcuts, fieldSearch, notes, optionSearch, options, filterBar);
  document.body.append(dialog);

  let cachedOptions = [];
  let activeRows = [];
  let displayedRows = 0;
  let activeSortField = "";
  let lastSort = "";
  let scheduled = false;

  function appendResults() {
    const fragment = document.createDocumentFragment();
    const last = Math.min(activeRows.length, displayedRows + MOBILE_RESULT_BATCH);
    for (; displayedRows < last; displayedRows += 1) {
      const game = activeRows[displayedRows];
      const row = document.createElement("tr");
      const name = row.insertCell();
      const type = row.insertCell();
      const label = mobileElement("span", "", cleanGameValue(game.c0) || "Untitled game");
      const button = mobileButton("", () => openGameCard(game), "mobile-game-name");
      button.append(mobileGameThumbnail(game), label);
      const sortField = activeSortField.startsWith("_releaseDate") ? "c4" : activeSortField;
      if (sortField && sortField !== "c0" && sortField !== "c6" && game[sortField]) {
        label.append(mobileElement("small", "mobile-sort-value", game[sortField]));
      }
      name.append(button);
      type.textContent = mobileFilterValueLabel("c6", cleanGameValue(game.c6)) || "—";
      fragment.append(row);
    }
    rows.append(fragment);
    more.hidden = displayedRows >= activeRows.length;
  }

  function addChip(label, field, remove) {
    const chip = mobileButton(label + " ×", () => {
      remove(getColumnFilterState(field));
      applyMobileColumnFilter(field);
    });
    chip.setAttribute("aria-label", "Remove " + label);
    chips.append(chip);
  }

  function renderChips() {
    chips.replaceChildren();
    columnFilterStates.forEach((state, field) => {
      const label = labels.get(field) || field;
      if (state.query.trim()) addChip(label + ": " + state.query, field, value => { value.query = ""; });
      if (state.notesOnly) addChip("With notes", field, value => { value.notesOnly = false; });
      [["selectedValues", "✓"], ["ignoredValues", "✕"]].forEach(([key, mark]) => {
        state[key].forEach(value => addChip(mark + " " + label + ": " + (mobileFilterValueLabel(field, value) || "Blank"), field, filter => {
          filter[key] = filter[key].filter(entry => entry !== value);
        }));
      });
    });
    chips.hidden = !chips.childElementCount;
  }

  function renderResults() {
    scheduled = false;
    if (!MOBILE_DATABASE.matches) return;
    const mode = freeGamesModeActive ? "free" : steamDeckVerifiedModeActive ? "verified" : wantToPlayModeActive ? "favorites" : "browse";
    quick.value = mode;
    const sorter = currentTableSorters()[0];
    activeSortField = sorter ? sorter.column : "";
    const sortValue = sorter ? sorter.column + ":" + sorter.dir : "default";
    sort.value = Array.from(sort.options).some(option => option.value === sortValue) ? sortValue : "default";
    const nextRows = table.getData("active");
    resultCount.textContent = nextRows.length.toLocaleString() + " games";
    empty.hidden = nextRows.length > 0;
    renderChips();
    const unchanged = sortValue === lastSort && nextRows.length === activeRows.length &&
      nextRows.every((row, index) => row === activeRows[index]);
    if (unchanged) return;
    lastSort = sortValue;
    activeRows = nextRows;
    displayedRows = 0;
    rows.replaceChildren();
    scroll.scrollTop = 0;
    appendResults();
  }

  function refresh() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(renderResults);
  }

  function renderOptions() {
    const field = fieldPicker.value;
    const state = getColumnFilterState(field);
    const query = optionSearch.value.trim().toLocaleLowerCase();
    const matches = cachedOptions.filter(value => optionLabel(value).toLocaleLowerCase().includes(query));
    const fragment = document.createDocumentFragment();
    function appendChoices(offset) {
      const existingMore = options.querySelector(".mobile-more-choices");
      if (existingMore) existingMore.remove();
      matches.slice(offset, offset + 60).forEach(value => {
        const choice = mobileButton("", () => {
          const included = state.selectedValues.includes(value);
          const excluded = state.ignoredValues.includes(value);
          state.selectedValues = state.selectedValues.filter(entry => entry !== value);
          state.ignoredValues = state.ignoredValues.filter(entry => entry !== value);
          if (included) state.ignoredValues.push(value);
          else if (!excluded) state.selectedValues.push(value);
          updateOption(choice, state, value);
          applyMobileColumnFilter(field);
          refresh();
        });
        updateOption(choice, state, value);
        fragment.append(choice);
      });
      if (offset + 60 < matches.length) {
        fragment.append(mobileButton("Show more choices", () => appendChoices(offset + 60), "mobile-more-choices"));
      }
      options.append(fragment);
    }
    options.replaceChildren();
    appendChoices(0);
  }

  function optionLabel(value) {
    return mobileFilterValueLabel(fieldPicker.value, value) || "Blank";
  }

  function updateOption(button, state, value) {
    const sign = state.selectedValues.includes(value) ? "include" : state.ignoredValues.includes(value) ? "exclude" : "";
    const label = optionLabel(value);
    button.dataset.selection = sign;
    button.textContent = (sign === "include" ? "✓ " : sign === "exclude" ? "✕ " : "") + label;
    button.setAttribute("aria-label", label + (sign ? ", " + (sign === "include" ? "included" : "excluded") : ", unrestricted"));
  }

  function renderFilterField() {
    const field = fieldPicker.value;
    const state = getColumnFilterState(field);
    fieldSearch.value = state.query;
    notes.hidden = field !== "c0";
    notes.setAttribute("aria-pressed", String(state.notesOnly));
    optionSearch.value = "";
    const sourceFields = groups.get(field)?.fields || [field];
    const values = sourceFields.flatMap(sourceField => getColumnValueOptions(sourceField).map(choice => choice.value));
    cachedOptions = [...new Set(values)].sort((a, b) => {
      if (!a || !b) return Number(!a) - Number(!b);
      return optionLabel(a).localeCompare(optionLabel(b), undefined, { sensitivity: "base" });
    });
    shortcutSelects.forEach(([original, mirror]) => {
      mirror.value = original.value;
      mirror.disabled = original.disabled;
    });
    renderOptions();
  }

  fieldPicker.addEventListener("change", renderFilterField);
  optionSearch.addEventListener("input", renderOptions);
  fieldSearch.addEventListener("input", () => {
    const field = fieldPicker.value;
    getColumnFilterState(field).query = fieldSearch.value;
    applyMobileColumnFilter(field);
    refresh();
  });
  quick.addEventListener("change", () => {
    const view = quick.value;
    const actionIds = { surprise: "surprise-me-button", newest: "newest-game-button", calendar: "rogue-calendar-launch" };
    if (actionIds[view]) {
      const button = document.getElementById(actionIds[view]);
      if (button) button.click();
      refresh();
      return;
    }
    if (gemstationModeActive) {
      searchElement.value = "";
      leaveGemstationMode();
    }
    freeGamesModeActive = view === "free";
    steamDeckVerifiedModeActive = view === "verified";
    wantToPlayModeActive = view === "favorites";
    freeGamesButton.setAttribute("aria-pressed", String(freeGamesModeActive));
    steamDeckVerifiedButton.setAttribute("aria-pressed", String(steamDeckVerifiedModeActive));
    updateWantToPlayButton();
    applyGlobalSearch();
    refresh();
  });
  sort.addEventListener("change", () => {
    if (sort.value === "default") table.clearSort();
    else {
      const [field, direction] = sort.value.split(":");
      table.setSort(field, direction);
    }
    refresh();
  });
  table.on("dataFiltered", refresh);
  table.on("dataSorted", refresh);
  MOBILE_DATABASE.addEventListener("change", () => {
    if (!MOBILE_DATABASE.matches && dialog.open) dialog.close();
    refresh();
  });
  observer.observe(more);
  refresh();
}
