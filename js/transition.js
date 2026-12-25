/*
  transition.js: tells the stylesheet how to bring in the next page: opening out of the
  spot where the little robot opened a link, or sliding the way you moved along the menu.
  Loaded in the head because it has to run before the page is first drawn.
*/
(function () {
  "use strict";
  const root = document.documentElement;
  const KEY = "last-page";
  // same order as the menu
  const ORDER = ["index", "simulator", "gerald", "robotics"];
  const here = ORDER.indexOf(location.pathname.split("/").pop().replace(".html", "") || "index");

  // where the robot opened the link to this page, if it did so just now
  function opened() {
    try {
      const spot = JSON.parse(sessionStorage.getItem("open"));
      sessionStorage.removeItem("open");
      return spot && Date.now() - spot[2] < 10000 ? spot : null;
    } catch (e) { return null; /* storage is off */ }
  }

  function direction() {
    const spot = opened();
    if (spot) {
      root.style.setProperty("--open-x", spot[0] + "px");
      root.style.setProperty("--open-y", spot[1] + "px");
      root.dataset.go = "open";
      return;
    }
    let last = null;
    try { last = sessionStorage.getItem(KEY); } catch (e) { /* storage is off */ }
    if (last === null || Number(last) === here) delete root.dataset.go;
    else root.dataset.go = Number(last) < here ? "forward" : "back";
  }
  addEventListener("pagehide", () => {
    try { sessionStorage.setItem(KEY, here); } catch (e) { /* storage is off */ }
  });

  if ("onpagereveal" in window) addEventListener("pagereveal", direction);
  else {
    // no transitions between pages in this browser: the new page slides in by itself
    direction();
    root.classList.add("enter");
  }
})();
