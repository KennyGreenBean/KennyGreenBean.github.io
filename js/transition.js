/*
  transition.js: tells the stylesheet which way to slide when changing page.
  Loaded in the head because it has to run before the page is first drawn.
*/
(function () {
  "use strict";
  const root = document.documentElement;
  const KEY = "last-page";
  // same order as the menu
  const ORDER = ["index", "simulator", "gerald", "robotics"];
  const here = ORDER.indexOf(location.pathname.split("/").pop().replace(".html", "") || "index");

  function direction() {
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
