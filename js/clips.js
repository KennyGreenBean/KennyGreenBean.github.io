/*
  clips.js: swaps the browser's video player bars for a click on the picture.
  Without this file the videos keep their normal controls.
*/
(function () {
  "use strict";
  const clips = [...document.querySelectorAll(".clip")].map((clip) => {
    const video = clip.querySelector("video");
    const button = document.createElement("button");
    const name = video.getAttribute("aria-label");
    button.type = "button";
    video.controls = false;
    video.loop = true;
    video.tabIndex = -1;

    const show = () => {
      clip.classList.toggle("playing", !video.paused);
      button.setAttribute("aria-label", (video.paused ? "Play. " : "Pause. ") + name);
    };
    button.addEventListener("click", () => {
      if (!video.paused) { video.pause(); return; }
      clips.forEach((other) => { if (other.video !== video) other.video.pause(); });
      video.play().catch(show);
    });
    video.addEventListener("play", show);
    video.addEventListener("pause", show);
    show();
    clip.append(button);
    return { clip, video };
  });

  // don't keep playing off screen
  const watch = new IntersectionObserver((entries) => {
    entries.forEach((e) => { if (!e.isIntersecting) e.target.querySelector("video").pause(); });
  });
  clips.forEach(({ clip }) => watch.observe(clip));
})();
