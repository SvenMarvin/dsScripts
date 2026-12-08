// ==UserScript==
// @name         DS → AM Farm Auto Clicker
// @namespace    speckmich.amfarm
// @version      0.1.3
// @description  Auto-Klick für Farm-Assistent (A/B) mit UI + DSGuards
// @match        https://*.die-staemme.de/game.php?*&screen=am_farm*
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  /* -------------------- CONTEXT GATE -------------------- */
  const params = new URL(location.href).searchParams;
  if (params.get('screen') !== 'am_farm') return;

  /* -------------------- DS GUARDS -------------------- */
  const { guardAction } = window.DSGuards || {};

  if (!guardAction) {
    console.warn('[AMFarm] DSGuards fehlen – Script läuft UNGESCHÜTZT.');
  }

  /* -------------------- STATE -------------------- */
  const state = {
    enabled: JSON.parse(localStorage.getItem('amfarm_enabled')) ?? false,
    delay: parseInt(localStorage.getItem('amfarm_delay'), 10) || 300,
    reload: parseInt(localStorage.getItem('amfarm_reload'), 10) || 5000,
    button: localStorage.getItem('amfarm_button') || 'a', // a | b
    fallback: JSON.parse(localStorage.getItem('amfarm_fallback')) ?? true, // use other button if preferred cannot be clicked
    maxDist: parseFloat(localStorage.getItem('amfarm_maxdist')) || 0, // 0 = keine Grenze
  };

  let clickTimer = null;
  let reloadTimer = null;

  function saveState() {
    localStorage.setItem('amfarm_enabled', JSON.stringify(state.enabled));
    localStorage.setItem('amfarm_delay', state.delay);
    localStorage.setItem('amfarm_reload', state.reload);
    localStorage.setItem('amfarm_button', state.button);
    localStorage.setItem('amfarm_fallback', JSON.stringify(state.fallback));
    localStorage.setItem('amfarm_maxdist', state.maxDist);
  }

  /* -------------------- CORE -------------------- */
  function isClickable(btn) {
    if (!btn) return false;
    if (btn.offsetParent === null) return false;
    if (btn.classList.contains('farm_icon_disabled')) return false;
    if (btn.getAttribute('aria-disabled') === 'true') return false;
    if (getComputedStyle(btn).pointerEvents === 'none') return false;
    return true;
  }

  // Entfernung pro Zeile ermitteln. 1) Spalte "Entfernung" (Kopfzeile nutzt ein Bild mit
  // data-title, daher Attribute prüfen), 2) Fallback: aus Koordinaten berechnen.
  function findDistanceCol() {
    const table = document.getElementById('plunder_list');
    if (!table) return -1;
    const headRow = [...table.querySelectorAll('tr')].find(tr => tr.querySelector('th'));
    if (!headRow) return -1;
    return [...headRow.cells].findIndex(c => {
      const titles = [...c.querySelectorAll('[data-title],[title],[alt]')]
        .map(e => (e.getAttribute('data-title') || '') + ' ' + (e.getAttribute('title') || '') + ' ' + (e.getAttribute('alt') || ''))
        .join(' ');
      return /entfernung/i.test((c.textContent || '') + ' ' + titles);
    });
  }

  function homeCoords() {
    const tries = [
      () => (typeof game_data !== 'undefined' ? game_data : null),
      () => (typeof unsafeWindow !== 'undefined' ? unsafeWindow.game_data : null),
      () => window.game_data,
    ];
    for (const t of tries) {
      try {
        const gd = t();
        const x = Number(gd && gd.village && gd.village.x);
        const y = Number(gd && gd.village && gd.village.y);
        if (x > 0 && y > 0) return { x, y };
      } catch (_) {}
    }
    // Fallback: Koordinaten aus der Dorfanzeige oben auf der Seite
    const m = (document.querySelector('#menu_row2') || document.body).textContent.match(/\((\d{1,3})\|(\d{1,3})\)/);
    return m ? { x: Number(m[1]), y: Number(m[2]) } : null;
  }

  function rowDistance(row, col, home) {
    if (col >= 0 && row.cells[col]) {
      const v = parseFloat((row.cells[col].textContent || '').trim().replace(',', '.'));
      if (Number.isFinite(v)) return v;
    }
    if (!home) return NaN;
    const m = (row.textContent || '').match(/(\d{1,3})\|(\d{1,3})/);
    if (!m) return NaN;
    return Math.hypot(Number(m[1]) - home.x, Number(m[2]) - home.y);
  }

  async function clickAll() {
    const rows = [...document.querySelectorAll('#plunder_list tr[id^="village_"]')];
    const distCol = state.maxDist > 0 ? findDistanceCol() : -1;
    const home = state.maxDist > 0 ? homeCoords() : null;
    console.info('[AMFarm] Max. Entfernung:', state.maxDist || 'aus', '| Spalte:', distCol, '| Dorf:', home);
    if (state.maxDist > 0 && distCol < 0 && !home) console.warn('[AMFarm] Entfernung nicht ermittelbar – Max. Entfernung wird ignoriert.');
    let skipped = 0;

    for (const row of rows) {
      if (!state.enabled) return;

      // Ziele weiter als die Max. Entfernung überspringen
      if (state.maxDist > 0) {
        const dist = rowDistance(row, distCol, home);
        if (Number.isFinite(dist) && dist > state.maxDist) { skipped++; continue; }
      }

      const preferredClass = state.button === 'a' ? 'farm_icon_a' : 'farm_icon_b';
      const fallbackClass = state.button === 'a' ? 'farm_icon_b' : 'farm_icon_a';
      const preferredBtn = row.querySelector(`a.${preferredClass}`);
      const fallbackBtn = row.querySelector(`a.${fallbackClass}`);

      let btnToClick = null;

      if (isClickable(preferredBtn)) {
        btnToClick = preferredBtn;
      } else if (state.fallback && isClickable(fallbackBtn)) {
        btnToClick = fallbackBtn;
      }

      if (!btnToClick) continue;

      if (guardAction) {
        guardAction(() => {
          btnToClick.click();
        });
      } else {
        btnToClick.click();
      }

      // Zufällig zwischen Delay und Delay + 60 %, z. B. 500 → 500–800 ms
      await new Promise(r => setTimeout(r, state.delay + Math.random() * state.delay * 0.6));
    }
    if (skipped) console.info('[AMFarm] ' + skipped + ' Ziele über ' + state.maxDist + ' Felder übersprungen.');
  }

  // Reload nach Reload-Wert + 0–33 % Zufall (z. B. 15 min → 15–20 min).
  // Nach dem Neuladen klickt start() sofort, ein eigener Klick-Takt ist daher nicht nötig.
  function scheduleReload() {
    const wait = state.reload + Math.random() * state.reload / 3;
    reloadTimer = setTimeout(() => {
      if (!state.enabled) return;
      const ok = guardAction ? guardAction(() => location.reload()) : (location.reload(), true);
      if (!ok) scheduleReload(); // Bot-Schutz aktiv → später erneut versuchen
    }, wait);
  }

  function start() {
    if (reloadTimer) return;

    state.enabled = true;
    saveState();
    updateToggle();

    // Initial run
    clickAll();

    scheduleReload();
  }

  function stop() {
    state.enabled = false;
    saveState();
    updateToggle();

    clearInterval(clickTimer);
    clearTimeout(reloadTimer);
    clickTimer = null;
    reloadTimer = null;
  }

  /* -------------------- UI -------------------- */
  let toggleBtn;

  function updateToggle() {
    toggleBtn.textContent = state.enabled ? 'AM Farm: ON' : 'AM Farm: OFF';
    toggleBtn.style.backgroundColor = state.enabled ? '#4CAF50' : '#f44336';
  }

  function createUI() {
    const box = document.createElement('div');
    Object.assign(box.style, {
      position: 'fixed',
      top: '130px',
      right: '20px',
      zIndex: 9999,
      background: '#f9f9f9',
      border: '1px solid #ccc',
      borderRadius: '8px',
      padding: '10px',
      width: '170px',
      fontSize: '13px',
      boxShadow: '0 0 6px rgba(0,0,0,0.2)',
    });

    const title = document.createElement('div');
    title.textContent = 'Farm-Assistent';
    title.style.fontWeight = 'bold';
    title.style.marginBottom = '6px';
    box.appendChild(title);

    toggleBtn = document.createElement('button');
    Object.assign(toggleBtn.style, {
      width: '100%',
      marginBottom: '6px',
      border: 'none',
      color: '#fff',
      padding: '6px',
      cursor: 'pointer',
      fontWeight: 'bold',
    });
    toggleBtn.onclick = () => (state.enabled ? stop() : start());
    box.appendChild(toggleBtn);

    box.appendChild(label('Delay (ms, +0–60 % Zufall)'));
    box.appendChild(numberInput(state.delay, v => {
      state.delay = v;
      saveState();
    }));

    box.appendChild(label('Reload (ms, +0–33 % Zufall)'));
    box.appendChild(numberInput(state.reload, v => {
      state.reload = v;
      saveState();
    }));

    box.appendChild(label('Max. Entfernung (Felder, 0 = aus)'));
    box.appendChild(numberInput(state.maxDist, v => {
      state.maxDist = v;
      saveState();
    }));

    box.appendChild(label('Button'));
    const select = document.createElement('select');
    select.style.width = '100%';
    select.innerHTML = `
      <option value="a">A</option>
      <option value="b">B</option>
    `;
    select.value = state.button;
    select.onchange = () => {
      state.button = select.value;
      saveState();
    };
    box.appendChild(select);

    const fallbackWrap = document.createElement('label');
    Object.assign(fallbackWrap.style, {
      display: 'block',
      marginTop: '8px',
      cursor: 'pointer',
      userSelect: 'none',
    });

    const fallbackInput = document.createElement('input');
    fallbackInput.type = 'checkbox';
    fallbackInput.checked = state.fallback;
    fallbackInput.style.marginRight = '6px';
    fallbackInput.onchange = () => {
      state.fallback = fallbackInput.checked;
      saveState();
    };

    fallbackWrap.appendChild(fallbackInput);
    fallbackWrap.appendChild(document.createTextNode('Use other button if blocked'));
    box.appendChild(fallbackWrap);

    document.body.appendChild(box);
    updateToggle();
  }

  function label(text) {
    const el = document.createElement('div');
    el.textContent = text;
    el.style.marginTop = '6px';
    return el;
  }

  function numberInput(value, onChange) {
    const input = document.createElement('input');
    input.type = 'number';
    input.value = value;
    input.style.width = '100%';
    input.onchange = () => onChange(parseInt(input.value, 10) || 0);
    return input;
  }

  /* -------------------- INIT -------------------- */
  function init() {
    if (window.__amFarmAutoInitialized) return;
    window.__amFarmAutoInitialized = true;

    createUI();
    if (state.enabled) start();
  }

  document.readyState === 'loading'
    ? document.addEventListener('DOMContentLoaded', init)
    : init();

})();
