/* Optional connection between the Blogger walkthrough and this database frame. */
(() => {
  if (window.parent === window || document.documentElement.classList.contains("game-card-embed")) return;
  const allowed = new Set(["https://www.keldricgaming.com", "https://keldricgaming.com"]);
  const targets = {
    search: ["#global-search"],
    filters: [".mobile-filter-launch", ".tabulator-header .tabulator-header-filter", ".table-frame"],
    sort: [".mobile-quick-views", "#release-order-filter", ".tabulator-col-sorter", ".page-header"],
    quick: [".mobile-quick-views", "#free-games-button", ".header-actions"],
    columns: ["#column-picker-toggle", ".mobile-result-bar", ".table-frame"],
    compare: ["#comparison-game-filter", ".mobile-quick-views", ".table-frame"],
    cards: [".mobile-game-name", ".tabulator-row .tabulator-cell", ".table-frame"],
    saved: ["#want-to-play-filter", ".mobile-quick-views", ".table-frame"],
    calendar: ["#rogue-calendar-launch", ".mobile-quick-views", ".header-actions"],
    submit: [".page-header .intro a"]
  };
  let marked = null, timer;
  function clear() {
    if (marked) marked.classList.remove("pr-tutorial-mark");
    marked = null;
    clearTimeout(timer);
  }
  const style = document.createElement("style");
  style.textContent = ".pr-tutorial-mark{outline:4px solid #ffe13d!important;outline-offset:5px!important;border-radius:0!important;box-shadow:0 0 0 8px rgba(255,225,61,.28)!important;}";
  document.head.append(style);
  window.addEventListener("message", event => {
    if (event.source !== window.parent || !allowed.has(event.origin)) return;
    const data = event.data;
    if (!data || data.type !== "pr-tutorial") return;
    if (data.action === "identify") {
      event.source.postMessage({type:"pr-tutorial-ready"}, event.origin);
      return;
    }
    clear();
    if (data.action === "clear") return;
    if (data.action !== "show" || !Object.hasOwn(targets, data.target)) return;
    const element = targets[data.target].flatMap(selector => Array.from(document.querySelectorAll(selector)))
      .find(el => el.getClientRects().length && getComputedStyle(el).visibility !== "hidden");
    if (!element) return;
    marked = element;
    marked.classList.add("pr-tutorial-mark");
    marked.scrollIntoView({block:"center", inline:"nearest", behavior:"smooth"});
    timer = setTimeout(clear, 120000);
    event.source.postMessage({type:"pr-tutorial-position", top: marked.getBoundingClientRect().top}, event.origin);
  });
})();
