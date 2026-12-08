/* Shared visual runtime: one RAF clock for all persistent visual scenes. */
(function () {
  'use strict';
  const scenes = new Map();
  let frameId = 0;
  let running = false;
  let inFrame = false;

  function stopClock() {
    if (frameId) cancelAnimationFrame(frameId);
    frameId = 0;
    running = false;
  }

  function frame(now) {
    frameId = 0;
    if (document.hidden || scenes.size === 0) { running = false; return; }
    running = true;
    inFrame = true;
    scenes.forEach((scene, name) => {
      if (!scenes.has(name)) return;
      try { scene(now); }
      catch (error) {
        scenes.delete(name);
        console.error('[VisualRuntime] stopped scene "' + name + '" after an error:', error);
      }
    });
    inFrame = false;
    if (scenes.size && !document.hidden) frameId = requestAnimationFrame(frame);
    else running = false;
  }

  function ensureClock() {
    if (document.hidden || frameId || inFrame || scenes.size === 0) return;
    running = true;
    frameId = requestAnimationFrame(frame);
  }

  function start(name, callback) {
    if (typeof name !== 'string' || typeof callback !== 'function') return;
    scenes.set(name, callback);
    ensureClock();
  }

  function stop(name) {
    scenes.delete(name);
    if (scenes.size === 0) stopClock();
  }

  function stopAll() { scenes.clear(); stopClock(); }

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) stopClock();
    else ensureClock();
  });
  window.addEventListener('pagehide', stopClock);
  window.addEventListener('pageshow', ensureClock);

  window.VisualRuntime = Object.freeze({
    start, stop, stopAll,
    get activeScenes() { return Array.from(scenes.keys()); },
    get isRunning() { return running; }
  });
})();
