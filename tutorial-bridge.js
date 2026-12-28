/* Connect the Blogger guide to visible controls in the database frame. */
(() => {
  if (window.parent === window || document.documentElement.classList.contains("game-card-embed")) return;
  const allowed = new Set(["https://www.keldricgaming.com", "https://keldricgaming.com"]);
  const mobile = () => matchMedia("(max-width:760px)").matches;
  const targets = () => ({
    search: ["#global-search"],
    filters: mobile() ? [".mobile-filter-launch"] : [".tabulator-header .column-filter-choices"],
    release: mobile() ? [".mobile-quick-views select"] : ["#release-order-filter", "#release-game-type-filter"],
    quick: mobile() ? [".mobile-quick-views select"] : ["#surprise-me-button", "#newest-game-button", "#free-games-button", "#steam-deck-verified-button"],
    columns: mobile() ? [".mobile-result-bar"] : ["#column-picker-toggle"],
    compare: mobile() ? [".mobile-quick-views select"] : ["#comparison-game-filter"],
    cards: mobile() ? [".mobile-game-name"] : ['.tabulator-row .tabulator-cell[tabulator-field="c0"]'],
    calendar: mobile() ? [".mobile-quick-views select"] : ["#rogue-calendar-launch"],
    submit: ['.page-header .intro a[href*="forms.gle"]'],
    definitions: ['.page-header .intro a[href*="/definitions"]']
  });
  const layer = document.createElement("div");
  layer.setAttribute("aria-hidden", "true");
  layer.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483646;overflow:hidden";
  document.documentElement.append(layer);
  let elements = [], active = "", pending = 0;
  function paint() {
    pending = 0;
    layer.replaceChildren();
    for (const el of elements) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const box = document.createElement("div");
      box.style.cssText = "position:absolute;box-sizing:border-box;pointer-events:none;border:4px solid #ffdf00;border-radius:0;box-shadow:0 0 0 2px #201900,0 0 0 4px rgba(255,223,0,.45);";
      Object.assign(box.style, {left:(r.left-5)+"px", top:(r.top-5)+"px", width:(r.width+10)+"px", height:(r.height+10)+"px"});
      layer.append(box);
    }
  }
  function schedule() { if (active && !pending) pending = requestAnimationFrame(paint); }
  function clear() {
    active = ""; elements = []; layer.replaceChildren();
    if (pending) cancelAnimationFrame(pending);
    pending = 0;
  }
  window.addEventListener("scroll", schedule, true);
  window.addEventListener("resize", schedule);
  window.addEventListener("message", event => {
    if (event.source !== window.parent || !allowed.has(event.origin)) return;
    const data = event.data;
    if (!data || data.type !== "pr-tutorial") return;
    if (data.action === "identify") {
      event.source.postMessage({type:"pr-tutorial-ready"}, event.origin);
      return;
    }
    clear();
    if (data.action !== "show") return;
    const groups = targets()[data.target];
    if (!Array.isArray(groups)) return;
    elements = [...new Set(groups.flatMap(selector => Array.from(document.querySelectorAll(selector))))]
      .filter(el => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
      });
    if (data.target === "filters" || data.target === "cards") elements = elements.slice(0, 1);
    if (!elements.length) return;
    active = data.target;
    elements[0].scrollIntoView({block:"center",inline:"nearest",behavior:"instant"});
    paint();
    event.source.postMessage({type:"pr-tutorial-position",top:elements[0].getBoundingClientRect().top}, event.origin);
  });
})();
