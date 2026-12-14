/* ==========================================================================
   M Studio — interactive NLE timeline demo (hero)
   --------------------------------------------------------------------------
   A small but real editing model:
     • 5 tools (Auto Edit, Silence Cut, Captions, Hooks, SFX)
     • each tool has its own frame composition, inspector, and layered timeline
     • edits (add layer, accent, motion, visibility) go on an undo/redo stack
     • Space plays/pauses, arrows scrub, 1–5 switch tools, Ctrl/⌘+Z undoes
   Frame overlays are sized with container query units (cqw) so the composition
   holds together from 320px phones up to wide desktops.
   ========================================================================== */
(function () {
  'use strict';

  const DATA = window.MSTUDIO_DATA;
  const DURATION = 12;      // seconds in the demo sequence
  const FPS = 24;
  const MAX_INSERTED = 4;

  const ACCENTS = [
    { id: 'orange', label: 'Signal orange', value: '#ff4b1f' },
    { id: 'acid', label: 'Acid lime', value: '#d7ff45' },
    { id: 'cream', label: 'Warm white', value: '#f2eee4' }
  ];

  const SHADES = {
    auto: 'left',
    silence: 'left',
    captions: 'bottom',
    hooks: 'left',
    sfx: 'bottom'
  };

  const els = {};
  let tools = [];
  let state = null;
  let undoStack = [];
  let redoStack = [];
  let playing = false;
  let time = 0;
  let rafId = 0;
  let lastTs = 0;
  let savedTimer = 0;
  let initialized = false;
  let reducedMotion = false;

  function $(id) { return document.getElementById(id); }
  function pad(n) { return String(n).padStart(2, '0'); }
  function esc(value) {
    return String(value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }
  function toolById(id) {
    for (let i = 0; i < tools.length; i += 1) if (tools[i].id === id) return tools[i];
    return tools[0];
  }
  function accentValue(id) {
    for (let i = 0; i < ACCENTS.length; i += 1) if (ACCENTS[i].id === id) return ACCENTS[i].value;
    return ACCENTS[0].value;
  }
  function notify(message) {
    if (window.MStudio && typeof window.MStudio.toast === 'function') window.MStudio.toast(message);
  }
  function freshState(toolId, carry) {
    return {
      tool: toolId || 'captions',
      accent: (carry && carry.accent) || 'orange',
      animate: carry ? carry.animate : true,
      inserted: [],
      hidden: {}
    };
  }
  function snapshot() {
    return JSON.parse(JSON.stringify(state));
  }

  /* ---------- boot ---------- */
  function init() {
    if (initialized) return;
    els.root = $('nleDemo');
    if (!els.root) return;
    els.frame = $('nleFrame');
    els.tabs = $('nleTabs');
    els.panel = $('nlePanel');
    els.tracks = $('nleTracks');
    els.ruler = $('nleRuler');
    els.timeline = $('nleTimeline');
    els.playhead = $('nlePlayhead');
    els.play = $('nlePlay');
    els.playIcon = $('nlePlayIcon');
    els.tc = $('nleTimecode');
    els.undo = $('nleUndo');
    els.redo = $('nleRedo');
    els.saved = $('nleSaved');
    if (!els.frame || !els.tabs) return;

    tools = (DATA.tools || []).filter(function (t) { return t.preview; });
    reducedMotion = Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    state = freshState('captions', { accent: 'orange', animate: !reducedMotion });

    buildRuler();
    bindEvents();
    renderAll();
    setPlaying(!reducedMotion);
    initialized = true;
  }

  /* ---------- rendering ---------- */
  function renderAll() {
    applyAccent();
    renderTabs();
    renderPanel();
    renderFrame();
    renderTracks();
    updateUndoButtons();
    updatePlayhead();
    applyPlayClasses();
  }

  function applyAccent() {
    els.root.style.setProperty('--demo-accent', accentValue(state.accent));
  }

  function renderTabs() {
    const html = tools.map(function (tool, index) {
      const active = tool.id === state.tool;
      return (
        '<button type="button" class="nle__tab' + (active ? ' is-active' : '') + '"' +
        ' role="tab" id="nle-tab-' + tool.id + '" data-nle-tool="' + tool.id + '"' +
        ' aria-selected="' + (active ? 'true' : 'false') + '"' +
        ' aria-controls="nlePanel" tabindex="' + (active ? '0' : '-1') + '">' +
          '<span class="nle__tab-num">' + pad(index + 1) + '</span>' +
          '<span>' + esc(tool.tab) + '</span>' +
          '<svg class="icon nle__tab-arrow" aria-hidden="true"><use href="#icon-arrow"></use></svg>' +
        '</button>'
      );
    }).join('');
    els.tabs.innerHTML = html;
    const active = toolById(state.tool);
    els.panel.setAttribute('aria-labelledby', 'nle-tab-' + active.id);
  }

  function panelHintText() {
    const n = state.inserted.length;
    return n + ' added layer' + (n === 1 ? '' : 's') + ' · Undo with Ctrl/⌘+Z';
  }

  function renderPanel() {
    const tool = toolById(state.tool);
    const swatches = ACCENTS.map(function (a) {
      const active = state.accent === a.id;
      return '<button type="button" class="nle-swatch nle-swatch--' + a.id + (active ? ' is-active' : '') + '"' +
        ' data-nle-accent="' + a.id + '" aria-label="' + a.label + ' accent" aria-pressed="' + (active ? 'true' : 'false') + '"></button>';
    }).join('');

    els.panel.innerHTML =
      '<div class="nle-panel__kicker">' + esc(tool.num) + ' / ' + esc(tool.name) + '</div>' +
      '<div class="nle-panel__title">' + esc(tool.kicker) + '</div>' +
      '<p class="nle-panel__desc">' + esc(tool.panelNote) + '</p>' +
      '<div class="nle-controls">' +
        '<div class="nle-control">' +
          '<span class="nle-control__label">Accent</span>' +
          '<div class="nle-swatches" role="group" aria-label="Accent color">' + swatches + '</div>' +
        '</div>' +
        '<div class="nle-control">' +
          '<span class="nle-control__label">Motion</span>' +
          '<button type="button" class="nle-switch" role="switch" aria-checked="' + (state.animate ? 'true' : 'false') + '" aria-label="Toggle layer motion" data-nle-motion></button>' +
        '</div>' +
      '</div>' +
      '<button type="button" class="nle-add" data-nle-add>' +
        '<svg class="icon" aria-hidden="true"><use href="#icon-plus"></use></svg>' +
        'Add editable layer' +
      '</button>' +
      '<div class="nle-panel__hint" data-nle-hint>' + panelHintText() + '</div>';
  }

  function renderFrame() {
    const tool = toolById(state.tool);
    const shade = SHADES[tool.id] || 'left';
    const layers = tool.layers.map(function (layer) {
      return '<div class="fr-slot" data-layer-slot="' + layer.key + '">' + layer.html + '</div>';
    }).join('');

    els.frame.innerHTML =
      '<img class="fr-bg" src="' + tool.img + '" alt="' + esc(tool.alt) + '" draggable="false" style="object-position:' + tool.bgPos + '">' +
      '<div class="fr-shade fr-shade--' + shade + '" aria-hidden="true"></div>' +
      layers +
      '<div class="fr-inserted" data-fr-inserted aria-hidden="true"></div>' +
      '<span class="fr-safemark fr-safemark--tl" aria-hidden="true"></span>' +
      '<span class="fr-safemark fr-safemark--tr" aria-hidden="true"></span>' +
      '<span class="fr-safemark fr-safemark--bl" aria-hidden="true"></span>' +
      '<span class="fr-safemark fr-safemark--br" aria-hidden="true"></span>';

    renderInserted();
    syncVisibility();
  }

  function renderInserted() {
    const holder = els.frame.querySelector('[data-fr-inserted]');
    if (!holder) return;
    holder.innerHTML = state.inserted.map(function (tag) {
      return '<span class="fr-chip">' + esc(tag) + '</span>';
    }).join('');
  }

  function syncVisibility() {
    els.frame.querySelectorAll('.fr-slot').forEach(function (slot) {
      slot.classList.toggle('is-hidden', Boolean(state.hidden[slot.getAttribute('data-layer-slot')]));
    });
    const holder = els.frame.querySelector('[data-fr-inserted]');
    if (holder) holder.classList.toggle('is-hidden', Boolean(state.hidden.__inserted));
  }

  function eyeIcon() {
    return '<svg class="icon" aria-hidden="true"><use href="#icon-eye"></use></svg>';
  }

  function renderTracks() {
    const tool = toolById(state.tool);
    let rows = '';

    if (state.inserted.length) {
      const off = Boolean(state.hidden.__inserted);
      const clips = state.inserted.map(function (tag, i) {
        const start = 8 + i * 17;
        const width = 15 + (i % 2) * 2;
        return '<button type="button" class="clip clip--inserted" data-clip-start="' + start + '" style="left:' + start + '%;width:' + width + '%" title="' + esc(tag) + '">' + esc(tag) + '</button>';
      }).join('');
      rows +=
        '<div class="track track--inserted' + (off ? ' is-off' : '') + '">' +
          '<button type="button" class="track__label" data-track-toggle="__inserted" aria-pressed="' + (!off) + '" title="Show or hide added layers">' +
            '<span class="track__eye">' + eyeIcon() + '</span><span class="track__key">V4</span><span class="track__name">ADDED</span>' +
          '</button>' +
          '<div class="track__lane">' + clips + '</div>' +
        '</div>';
    }

    tool.tracks.forEach(function (tr) {
      const hiddenKey = tr.layer || ('track:' + tr.key);
      const off = Boolean(state.hidden[hiddenKey]);
      const clips = tr.clips.map(function (c) {
        return '<button type="button" class="clip clip--' + tr.color + '" data-clip-start="' + c.s + '" style="left:' + c.s + '%;width:' + c.w + '%" title="' + esc(c.l || tr.name) + '">' + esc(c.l || '') + '</button>';
      }).join('');
      rows +=
        '<div class="track' + (off ? ' is-off' : '') + '">' +
          '<button type="button" class="track__label" data-track-toggle="' + hiddenKey + '" aria-pressed="' + (!off) + '" title="' + (tr.layer ? 'Show or hide the ' + tr.name + ' layer' : 'Dim the ' + tr.name + ' track') + '">' +
            '<span class="track__eye">' + eyeIcon() + '</span><span class="track__key">' + esc(tr.key) + '</span><span class="track__name">' + esc(tr.name) + '</span>' +
          '</button>' +
          '<div class="track__lane">' + clips + '</div>' +
        '</div>';
    });

    els.tracks.innerHTML = rows;
  }

  function buildRuler() {
    let html = '';
    for (let i = 0; i <= DURATION; i += 1) {
      const major = i % 3 === 0;
      const left = (i / DURATION) * 100;
      html += '<span class="ruler-tick' + (major ? ' ruler-tick--major' : '') + '" style="left:' + left + '%">' +
        (major ? '<span>0:' + pad(i) + '</span>' : '') +
      '</span>';
    }
    els.ruler.innerHTML = html;
  }

  function formatTimecode(seconds) {
    const total = Math.max(0, seconds);
    const frames = Math.floor((total % 1) * FPS);
    const whole = Math.floor(total);
    const secs = whole % 60;
    const mins = Math.floor(whole / 60);
    return '00:' + pad(mins) + ':' + pad(secs) + ':' + pad(frames);
  }

  function updatePlayhead() {
    const ratio = Math.max(0, Math.min(1, time / DURATION));
    els.timeline.style.setProperty('--pos', ratio.toFixed(5));
    if (els.tc) els.tc.textContent = formatTimecode(time);
  }

  function updateUndoButtons() {
    if (els.undo) els.undo.disabled = undoStack.length === 0;
    if (els.redo) els.redo.disabled = redoStack.length === 0;
  }

  function applyPlayClasses() {
    if (!els.root) return;
    els.root.classList.toggle('is-playing', playing);
    els.frame.classList.toggle('is-playing', playing);
    els.frame.classList.toggle('is-animated', Boolean(state.animate));
    if (els.play) {
      els.play.setAttribute('aria-pressed', String(playing));
      els.play.setAttribute('aria-label', playing ? 'Pause preview' : 'Play preview');
    }
    if (els.playIcon) els.playIcon.innerHTML = '<use href="#icon-' + (playing ? 'pause' : 'play') + '"></use>';
  }

  /* ---------- playback ---------- */
  function tick(ts) {
    if (!playing) return;
    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.1, (ts - lastTs) / 1000);
    lastTs = ts;
    time += dt;
    if (time >= DURATION) time = time % DURATION;
    updatePlayhead();
    rafId = window.requestAnimationFrame(tick);
  }

  function setPlaying(next) {
    playing = Boolean(next);
    window.cancelAnimationFrame(rafId);
    applyPlayClasses();
    if (playing) {
      lastTs = 0;
      rafId = window.requestAnimationFrame(tick);
    }
  }

  function seek(seconds) {
    time = Math.max(0, Math.min(DURATION, seconds));
    updatePlayhead();
  }

  /* ---------- saved indicator ---------- */
  function flashSaved(text) {
    if (!els.saved) return;
    window.clearTimeout(savedTimer);
    els.saved.textContent = text;
    els.saved.classList.add('is-saving');
    savedTimer = window.setTimeout(function () {
      els.saved.textContent = 'Saved';
      els.saved.classList.remove('is-saving');
    }, 1200);
  }

  /* ---------- edits + undo stack ---------- */
  function pushUndo(label) {
    undoStack.push({ state: snapshot(), label: label });
    if (undoStack.length > 40) undoStack.shift();
    redoStack = [];
    updateUndoButtons();
  }

  function applyState() {
    applyAccent();
    renderTabs();
    renderPanel();
    renderFrame();
    renderTracks();
    updateUndoButtons();
    updatePlayhead();
    applyPlayClasses();
    if (!document.activeElement || document.activeElement === document.body) {
      els.root.focus({ preventScroll: true });
    }
  }

  function undo() {
    if (!undoStack.length) return;
    const entry = undoStack.pop();
    redoStack.push({ state: snapshot(), label: entry.label });
    state = entry.state;
    applyState();
    flashSaved('Undone');
    notify('Undone: ' + entry.label);
  }

  function redo() {
    if (!redoStack.length) return;
    const entry = redoStack.pop();
    undoStack.push({ state: snapshot(), label: entry.label });
    state = entry.state;
    applyState();
    flashSaved('Redone');
    notify('Redone: ' + entry.label);
  }

  function selectTool(id, opts) {
    const tool = toolById(id);
    if (!tool) return;
    const options = opts || {};
    const carry = { accent: state.accent, animate: state.animate };
    state = freshState(tool.id, carry);
    undoStack = [];
    redoStack = [];
    time = 0;
    renderAll();
    flashSaved('Tool: ' + tool.name);
    if (options.focusTab) {
      const tab = els.tabs.querySelector('[data-nle-tool="' + tool.id + '"]');
      if (tab) tab.focus({ preventScroll: true });
    }
  }

  function setAccent(id) {
    if (state.accent === id) return;
    pushUndo('Accent change');
    state.accent = id;
    applyAccent();
    els.panel.querySelectorAll('[data-nle-accent]').forEach(function (btn) {
      const active = btn.getAttribute('data-nle-accent') === id;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    flashSaved('Accent updated');
  }

  function toggleMotion() {
    pushUndo(state.animate ? 'Motion off' : 'Motion on');
    state.animate = !state.animate;
    applyPlayClasses();
    const sw = els.panel.querySelector('[data-nle-motion]');
    if (sw) sw.setAttribute('aria-checked', String(state.animate));
    flashSaved(state.animate ? 'Motion on' : 'Motion off');
  }

  function addLayer() {
    const tool = toolById(state.tool);
    if (state.inserted.length >= MAX_INSERTED) {
      notify('Demo stack is full (4 added layers). Undo one to add another.');
      return;
    }
    pushUndo('Add layer');
    const suffix = state.inserted.length ? ' ' + (state.inserted.length + 1) : '';
    state.inserted.push(tool.insertedTag + suffix);
    renderInserted();
    renderTracks();
    syncVisibility();
    const hint = els.panel.querySelector('[data-nle-hint]');
    if (hint) hint.textContent = panelHintText();
    flashSaved('Layer added');
  }

  function toggleVisibility(key, label) {
    const willHide = !state.hidden[key];
    pushUndo((willHide ? 'Hide ' : 'Show ') + label);
    if (willHide) state.hidden[key] = true;
    else delete state.hidden[key];
    renderTracks();
    syncVisibility();
    flashSaved(willHide ? 'Layer hidden' : 'Layer shown');
  }

  function toggleClipSelection(clip) {
    els.tracks.querySelectorAll('.clip.is-selected').forEach(function (c) { c.classList.remove('is-selected'); });
    clip.classList.add('is-selected');
    const start = Number(clip.getAttribute('data-clip-start'));
    if (!isNaN(start)) seek((start / 100) * DURATION);
  }

  /* ---------- events ---------- */
  function scrubFromEvent(e) {
    const rect = els.ruler.getBoundingClientRect();
    if (!rect.width) return;
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    seek(ratio * DURATION);
  }

  function bindEvents() {
    // Tabs: click + roving arrow keys
    els.tabs.addEventListener('click', function (e) {
      const btn = e.target.closest('[data-nle-tool]');
      if (!btn) return;
      selectTool(btn.getAttribute('data-nle-tool'), { focusTab: true });
    });
    els.tabs.addEventListener('keydown', function (e) {
      const keys = ['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft', 'Home', 'End'];
      if (keys.indexOf(e.key) === -1) return;
      e.preventDefault();
      e.stopPropagation();
      let index = tools.findIndex(function (t) { return t.id === state.tool; });
      if (e.key === 'Home') index = 0;
      else if (e.key === 'End') index = tools.length - 1;
      else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') index = (index + 1) % tools.length;
      else index = (index - 1 + tools.length) % tools.length;
      selectTool(tools[index].id, { focusTab: true });
    });

    // Inspector controls
    els.panel.addEventListener('click', function (e) {
      const swatch = e.target.closest('[data-nle-accent]');
      if (swatch) { setAccent(swatch.getAttribute('data-nle-accent')); return; }
      const motion = e.target.closest('[data-nle-motion]');
      if (motion) { toggleMotion(); return; }
      const add = e.target.closest('[data-nle-add]');
      if (add) { addLayer(); }
    });

    // Transport
    els.play.addEventListener('click', function () { setPlaying(!playing); });
    els.undo.addEventListener('click', function () { undo(); });
    els.redo.addEventListener('click', function () { redo(); });

    // Timeline: track visibility + clip selection
    els.tracks.addEventListener('click', function (e) {
      const toggle = e.target.closest('[data-track-toggle]');
      if (toggle) {
        const key = toggle.getAttribute('data-track-toggle');
        const labelEl = toggle.querySelector('.track__name');
        toggleVisibility(key, labelEl ? labelEl.textContent : 'Layer');
        return;
      }
      const clip = e.target.closest('.clip');
      if (clip) {
        toggleClipSelection(clip);
        els.root.focus({ preventScroll: true });
      }
    });

    // Ruler scrubbing (mouse, touch, pen)
    let dragging = false;
    els.ruler.addEventListener('pointerdown', function (e) {
      dragging = true;
      try { els.ruler.setPointerCapture(e.pointerId); } catch (err) { /* older browsers */ }
      scrubFromEvent(e);
      e.preventDefault();
    });
    els.ruler.addEventListener('pointermove', function (e) {
      if (dragging) scrubFromEvent(e);
    });
    function endDrag(e) {
      dragging = false;
      try { els.ruler.releasePointerCapture(e.pointerId); } catch (err) { /* noop */ }
    }
    els.ruler.addEventListener('pointerup', endDrag);
    els.ruler.addEventListener('pointercancel', endDrag);

    // Keyboard shortcuts scoped to the demo
    els.root.addEventListener('keydown', function (e) {
      if (e.defaultPrevented) return;
      const target = e.target;
      const onControl = Boolean(target.closest && target.closest('button, a, input, textarea, select'));
      const mod = e.ctrlKey || e.metaKey;

      if (mod && !e.altKey && (e.key === 'z' || e.key === 'Z')) {
        e.preventDefault();
        if (e.shiftKey) redo(); else undo();
        return;
      }
      if (mod && !e.altKey && (e.key === 'y' || e.key === 'Y')) {
        e.preventDefault();
        redo();
        return;
      }
      if (e.altKey) return;

      if (e.key === ' ' || e.code === 'Space') {
        if (onControl) return; // let Space activate buttons
        e.preventDefault();
        setPlaying(!playing);
        return;
      }
      if (/^[1-5]$/.test(e.key)) {
        e.preventDefault();
        const tool = tools[Number(e.key) - 1];
        if (tool) selectTool(tool.id, { focusTab: true });
        return;
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        seek(time + (e.key === 'ArrowRight' ? 0.5 : -0.5));
      }
    });
  }

  // Page-level Ctrl/⌘+Z works whenever no modal/drawer is open and you're not typing.
  document.addEventListener('keydown', function (e) {
    if (!initialized || e.defaultPrevented) return;
    const mod = e.ctrlKey || e.metaKey;
    if (!mod || e.altKey) return;
    const key = (e.key || '').toLowerCase();
    if (key !== 'z' && key !== 'y') return;
    const target = e.target;
    if (target && target.closest && target.closest('input, textarea, select, [contenteditable="true"]')) return;
    if (document.querySelector('.overlay:not([hidden])')) return;
    e.preventDefault();
    if (key === 'y' || e.shiftKey) redo(); else undo();
  });

  window.MStudioPreview = {
    init: init,
    activate: function (toolId) {
      if (!initialized) init();
      if (!tools.some(function (t) { return t.id === toolId; })) return false;
      selectTool(toolId);
      return true;
    },
    undo: undo,
    redo: redo
  };
})();
