/*
 * Incs für Discord (Schnellleisten-Script)
 * Liest auf "Übersichten > Eintreffend" die Angriffe aus und erzeugt fertig formatierten Discord-Text.
 * Nichts markiert = alle sichtbaren Angriffe, sonst nur die markierten.
 * Liest nur Seiten (GET), sendet und ändert nichts im Spiel.
 *
 * Schnellleiste:
 * javascript:$.getScript('https://cdn.jsdelivr.net/gh/SvenMarvin/dsScripts@master/quickbar/incsDiscord.js');void 0;
 */
(async function () {
    'use strict';

    const LIMIT = 1950; // Discord erlaubt 2000 Zeichen pro Nachricht
    const PAUSE = 250; // ms zwischen zwei Seitenaufrufen
    const STORE = 'incsDiscord.options';
    const UNITS = {
        spear: 'Speer', sword: 'Schwert', archer: 'Bogen', heavy: 'SKav', spy: 'Späher', catapult: 'Kata',
        knight: 'Paladin', axe: 'Axt', light: 'LKav', marcher: 'BBogen', ram: 'Ramme', snob: 'AG',
    };
    const ALWAYS = ['spear', 'sword', 'heavy', 'spy'];
    const TECH = ['spear', 'sword', 'archer', 'heavy'];

    // game_data.mode ist auf dieser Seite null, deshalb über Tabelle und Adresse erkennen
    const onIncomings = document.querySelector('#incomings_table')
        || (game_data.screen === 'overview_villages' && new URLSearchParams(location.search).get('mode') === 'incomings');
    if (!onIncomings) {
        UI.InfoMessage('Ich öffne deine Angriffe. Klick das Script dort noch einmal an.');
        location.href = game_data.link_base_pure + 'overview_villages&mode=incomings&type=unignored&subtype=attacks';
        return;
    }

    const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();
    const esc = (s) => clean(s).replace(/([\\*_~`|>#[\]()])/g, '\\$1');
    const html = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const pad = (n) => String(n).padStart(2, '0');

    /* ---------- Zeit ---------- */
    // Serverzeit (Europe/Berlin) in einen Unix-Zeitstempel umrechnen, egal welche Zeitzone der PC hat
    function toUnix(y, mo, d, h, mi, s) {
        const utc = Date.UTC(y, mo - 1, d, h, mi, s);
        const p = {};
        new Intl.DateTimeFormat('en-US', {
            timeZone: 'Europe/Berlin', hourCycle: 'h23', year: 'numeric', month: 'numeric',
            day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
        }).formatToParts(new Date(utc)).forEach((x) => { p[x.type] = +x.value; });
        const offset = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - utc;
        return (utc - offset) / 1000;
    }

    function parseArrival(text) {
        const [sd, sm, sy] = clean(document.querySelector('#serverDate').textContent).split('/').map(Number);
        const t = text.match(/(\d{1,2}):(\d{2}):(\d{2})/);
        if (!t) return null;
        let day = new Date(Date.UTC(sy, sm - 1, sd));
        const explicit = text.match(/(\d{1,2})\.(\d{1,2})\.(\d{2,4})?/);
        if (explicit) {
            let y = explicit[3] ? +explicit[3] : sy;
            if (y < 100) y += 2000;
            if (!explicit[3] && +explicit[2] < sm) y += 1; // Jahreswechsel
            day = new Date(Date.UTC(y, +explicit[2] - 1, +explicit[1]));
        } else if (/morgen/i.test(text)) {
            day.setUTCDate(day.getUTCDate() + 1);
        }
        const [y, mo, d] = [day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate()];
        return {
            unix: toUnix(y, mo, d, +t[1], +t[2], +t[3]),
            time: `${pad(t[1])}:${t[2]}:${t[3]}`,
            day: `${['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'][day.getUTCDay()]}, ${pad(d)}.${pad(mo)}.`,
        };
    }

    /* ---------- Angriffe aus der Tabelle ---------- */
    const coordOf = (s) => (s.match(/\d{1,3}\|\d{1,3}(?=\)\s*K\d+\s*$)/) || s.match(/\d{1,3}\|\d{1,3}/) || ['?'])[0];
    const nameOf = (s) => clean(s).replace(/\s*\(\d{1,3}\|\d{1,3}\)\s*K\d+\s*$/, '');
    const param = (a, key) => (a ? new URL(a.getAttribute('href'), location.origin).searchParams.get(key) : null);

    function readRow(row) {
        const label = row.querySelector('.quickedit-label');
        const icons = [...row.querySelectorAll('.command_hover_details')];
        if (!label || icons.some((i) => i.dataset.commandType && i.dataset.commandType !== 'attack')) return null;
        const [, target, origin, player, , arrival] = [...row.cells];
        const when = parseArrival(clean(arrival.textContent));
        if (!when) return null;
        const hints = icons.map((i) => i.dataset.iconHint || '').join(' ');
        const size = hints.match(/(Klein|Mittler|Groß)er Angriff/i);
        const targetText = clean(target.textContent);
        const originText = clean(origin.textContent);
        return {
            checked: !!row.querySelector('input[type=checkbox]:checked'),
            label: clean(label.textContent),
            size: size ? { klein: 'klein', mittler: 'mittel', groß: 'groß' }[size[1].toLowerCase()] : '',
            snob: /Adelsgeschlecht/i.test(hints),
            spy: /Späher/i.test(hints),
            friend: /Stammesmitglied/i.test(hints),
            target: { id: param(target.querySelector('a'), 'village'), coord: coordOf(targetText), name: nameOf(targetText) },
            origin: { id: param(origin.querySelector('a'), 'id'), coord: coordOf(originText) },
            player: clean(player.textContent),
            ...when,
        };
    }

    const rows = [...document.querySelectorAll('#incomings_table tr')].map((r) => (r.querySelector('.quickedit') ? readRow(r) : null)).filter(Boolean);
    const marked = rows.filter((r) => r.checked);
    const incs = (marked.length ? marked : rows).sort((a, b) => a.unix - b.unix);
    if (!incs.length) {
        UI.ErrorMessage('Keine Angriffe auf dieser Seite gefunden.');
        return;
    }

    /* ---------- Dorfdaten: Wall, Zustimmung, Truppen, Schmiede ---------- */
    async function load(url) {
        const res = await fetch(url, { credentials: 'same-origin' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const text = await res.text();
        const doc = new DOMParser().parseFromString(text, 'text/html');
        if (doc.querySelector('.bot-protection-row, #bot_check, #botprotection_quest')) throw new Error('Botschutz');
        await sleep(PAUSE);
        return { text, doc };
    }

    async function readVillage(id) {
        const info = { wall: null, tower: 0, loyalty: null, units: null, tech: null };
        const url = (screen) => `/game.php?village=${id}&screen=${screen}`;

        const o = await load(url('overview'));
        const buildings = (o.text.match(/"buildings":\{[^}]*\}/) || [''])[0];
        const level = (b) => (buildings.match(new RegExp(`"${b}":"?(\\d+)`)) || [])[1];
        info.wall = level('wall') ?? null;
        info.tower = +(level('watchtower') || 0);

        const mood = o.doc.querySelector('#show_mood');
        if (mood) {
            const value = mood.classList.contains('hidden_widget') ? '100' : (clean(mood.textContent).match(/\d+/) || [])[0];
            info.loyalty = value ?? null;
        }
        if (o.doc.querySelector('#unit_overview_table')) {
            info.units = {};
            o.doc.querySelectorAll('#unit_overview_table tr.all_unit [data-count]').forEach((e) => {
                info.units[e.dataset.count] = +e.textContent.replace(/\D/g, '') || 0;
            });
        }

        const s = await load(url('smith'));
        const techs = s.text.match(/BuildingSmith\.techs\s*=\s*(\{.*?\});/s);
        if (techs) {
            info.tech = {};
            Object.entries(JSON.parse(techs[1]).available || {}).forEach(([u, t]) => { info.tech[u] = +t.level; });
        }
        return info;
    }

    const groups = new Map();
    incs.forEach((i) => {
        if (!groups.has(i.target.id)) groups.set(i.target.id, { ...i.target, incs: [], info: null });
        groups.get(i.target.id).incs.push(i);
    });

    let n = 0;
    let failed = '';
    for (const g of groups.values()) {
        n += 1;
        UI.InfoMessage(`Lese Dorf ${n} von ${groups.size} …`, 1500);
        try {
            g.info = await readVillage(g.id);
        } catch (e) {
            console.error('[Incs für Discord]', g.coord, e);
            failed = e.message;
            if (failed === 'Botschutz') break; // nicht weiter anfragen, erst der Spieler
        }
    }

    /* ---------- Discord-Text ---------- */
    const options = Object.assign({ links: true, troops: true, countdown: true }, JSON.parse(localStorage.getItem(STORE) || '{}'));
    const link = (v) => (options.links && v.id ? `[${v.coord}](<${location.origin}/game.php?screen=info_village&id=${v.id}>)` : `\`${v.coord}\``);

    function icon(i) {
        if (i.snob || /\bAG\b|adel/i.test(i.label)) return '👑';
        if (/ramme|\bkata/i.test(i.label)) return '🐏';
        if (/späh|spy/i.test(i.label)) return '👁️';
        return '⚔️';
    }

    function incLine(i) {
        const extra = [i.size, i.spy && 'mit Spähern', i.friend && 'eigener Stamm'].filter(Boolean).join(', ');
        const what = esc(i.label) + (i.snob && !/\bAG\b|adel/i.test(i.label) ? ' (AG)' : '');
        return `${icon(i)} **${i.time}** · **${what}** · ${link(i.origin)} ${esc(i.player) || 'Barbaren'}`
            + (extra ? ` · *${extra}*` : '') + (options.countdown ? ` · <t:${i.unix}:R>` : '');
    }

    function troopTable(info) {
        const lines = ['Einheit   Anzahl  Tech'];
        Object.keys(UNITS).filter((u) => game_data.units.includes(u)).forEach((u) => {
            const count = info.units[u] || 0;
            if (!count && !ALWAYS.includes(u)) return;
            const tech = TECH.includes(u) && info.tech ? info.tech[u] || '-' : '';
            lines.push((UNITS[u].padEnd(9) + count.toLocaleString('de-DE').padStart(7) + String(tech).padStart(6)).trimEnd());
        });
        return '```\n' + lines.join('\n') + '\n```';
    }

    function build() {
        const plural = (x, one, many) => `${x} ${x === 1 ? one : many}`;
        const messages = [];
        let cur = '';
        const add = (block, repeat) => {
            if (cur && cur.length + block.length + 1 > LIMIT) {
                messages.push(cur.trim());
                cur = repeat ? repeat + '\n' : '';
            }
            cur += block + '\n';
        };

        add(`# 🚨 ${plural(incs.length, 'Angriff', 'Angriffe')} auf ${esc(game_data.player.name)}`);
        groups.forEach((g) => {
            const info = g.info;
            const title = `## 🛡️ ${link(g)} ${esc(g.name)}`;
            let head = title;
            if (info) {
                head += `\n**Wall:** ${info.wall ?? '?'}  |  **Zustimmung:** ${info.loyalty ?? '?'}`;
                if (info.tower) head += `  |  **Wachturm:** ${info.tower}`;
                if (options.troops && info.units) head += `\n**Truppen im Dorf**\n${troopTable(info)}`;
            }
            add(`${head}\n**${g.incs[0].day}**\n${incLine(g.incs[0])}`); // Kopf nie ohne den ersten Angriff
            g.incs.slice(1).forEach((i, k) => {
                const newDay = i.day !== g.incs[k].day;
                add((newDay ? `**${i.day}**\n` : '') + incLine(i), `${title} (Fortsetzung)${newDay ? '' : `\n**${i.day}**`}`);
            });
        });
        messages.push(cur.trim());
        return messages;
    }

    /* ---------- Fenster ---------- */
    async function copy(area) {
        try {
            await navigator.clipboard.writeText(area.value);
        } catch (e) {
            area.focus();
            area.select();
            document.execCommand('copy');
        }
        UI.SuccessMessage('Kopiert. Jetzt in Discord einfügen.');
    }

    function render() {
        const messages = build();
        const box = document.querySelector('#incs-discord-out');
        box.innerHTML = messages.map((m, i) => `
            <div style="margin-top:8px">
                <textarea readonly style="width:100%;height:${messages.length > 1 ? 170 : 300}px;box-sizing:border-box;font-family:monospace;font-size:12px">${html(m)}</textarea>
                <button type="button" class="btn" data-copy="${i}">${messages.length > 1 ? `Nachricht ${i + 1} von ${messages.length} kopieren` : 'Kopieren'}</button>
            </div>`).join('');
        box.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', () => copy(b.previousElementSibling)));
    }

    const check = (key, text) => `<label style="margin-right:14px"><input type="checkbox" data-option="${key}" ${options[key] ? 'checked' : ''}> ${text}</label>`;
    Dialog.show('incs_discord', `
        <div style="width:620px;max-width:100%">
            <h3>Incs für Discord</h3>
            <p>${incs.length} ${marked.length ? 'markierte' : 'sichtbare'} Angriffe, ${groups.size} ${groups.size === 1 ? 'Dorf' : 'Dörfer'}</p>
            ${failed ? `<p class="warn">${failed === 'Botschutz' ? 'Botschutz aktiv: Bitte löse ihn und starte das Script neu.' : 'Einige Dorfdaten konnten nicht gelesen werden.'} Die Angriffe sind trotzdem vollständig.</p>` : ''}
            <div>${check('links', 'Links')}${check('troops', 'Truppen und Tech')}${check('countdown', 'Countdown')}</div>
            <div id="incs-discord-out"></div>
        </div>`);
    document.querySelectorAll('[data-option]').forEach((c) => c.addEventListener('change', () => {
        options[c.dataset.option] = c.checked;
        localStorage.setItem(STORE, JSON.stringify(options));
        render();
    }));
    render();
})();
