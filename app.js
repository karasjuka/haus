/* ============================================================
 * HausMeasure — voice-driven room measurement tool
 * Pure front-end. Data lives in localStorage on this device.
 * ============================================================ */

(function () {
  "use strict";

  const STORAGE_KEY = "hausmeasure.v1";

  /* ---------- State ---------- */
  // All lengths are stored internally in CENTIMETERS (integers or floats).
  const state = {
    rooms: [],        // { id, name, length, width, height, items: [] }
    activeRoomId: null,
    unit: "m",
    lastAction: null, // for "undo": { type, roomId, ... }
  };

  /* ---------- Persistence ---------- */
  function save() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ rooms: state.rooms, activeRoomId: state.activeRoomId, unit: state.unit })
      );
    } catch (e) {
      /* storage may be unavailable in private mode */
    }
  }
  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const data = JSON.parse(raw);
      if (Array.isArray(data.rooms)) state.rooms = data.rooms;
      state.activeRoomId = data.activeRoomId || (state.rooms[0] && state.rooms[0].id) || null;
      if (data.unit) state.unit = data.unit;
    } catch (e) {
      /* ignore corrupt storage */
    }
  }

  function uid() {
    return "r" + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
  }

  /* ---------- Rooms ---------- */
  function getActiveRoom() {
    return state.rooms.find((r) => r.id === state.activeRoomId) || null;
  }
  function findRoomByName(name) {
    const n = name.trim().toLowerCase();
    return state.rooms.find((r) => r.name.trim().toLowerCase() === n) ||
      state.rooms.find((r) => r.name.trim().toLowerCase().includes(n));
  }
  function addRoom(name) {
    const room = { id: uid(), name: name || "New room", length: null, width: null, height: null, items: [] };
    state.rooms.push(room);
    state.activeRoomId = room.id;
    save();
    return room;
  }
  function deleteRoom(id) {
    const idx = state.rooms.findIndex((r) => r.id === id);
    if (idx === -1) return;
    state.rooms.splice(idx, 1);
    if (state.activeRoomId === id) {
      state.activeRoomId = state.rooms.length ? state.rooms[Math.max(0, idx - 1)].id : null;
    }
    save();
  }

  /* ============================================================
   * Number & unit parsing from natural speech
   * ============================================================ */
  const SMALL = {
    zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
    eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
    fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
    nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60,
    seventy: 70, eighty: 80, ninety: 90,
    // common recognizer confusions
    to: 2, too: 2, for: 4, ate: 8, won: 1, free: 3, tree: 3, sex: 6,
  };

  // Convert a run of words to a number. Supports "point" decimals and "hundred".
  function wordsToNumber(tokens) {
    if (!tokens.length) return null;
    let total = 0, current = 0, decimalStr = null, seenAny = false;
    for (let i = 0; i < tokens.length; i++) {
      const w = tokens[i];
      if (/^-?\d+(\.\d+)?$/.test(w)) {
        // already a numeral
        if (decimalStr !== null) decimalStr += w.replace(".", "");
        else { current += parseFloat(w); seenAny = true; }
        continue;
      }
      if (w === "point" || w === "dot" || w === "comma") {
        total += current; current = 0; decimalStr = ""; seenAny = true; continue;
      }
      if (w === "hundred") { current = (current || 1) * 100; seenAny = true; continue; }
      if (w === "thousand") { total = (total + current) * 1000; current = 0; seenAny = true; continue; }
      if (w === "and") continue;
      if (w in SMALL) {
        seenAny = true;
        if (decimalStr !== null) decimalStr += String(SMALL[w]);
        else current += SMALL[w];
        continue;
      }
      // unknown token -> stop
      break;
    }
    if (!seenAny) return null;
    total += current;
    if (decimalStr !== null && decimalStr !== "") total += parseFloat("0." + decimalStr);
    return total;
  }

  const UNIT_TO_CM = {
    m: 100, meter: 100, meters: 100, metre: 100, metres: 100,
    cm: 1, centimeter: 1, centimeters: 1, centimetre: 1, centimetres: 1,
    mm: 0.1, millimeter: 0.1, millimeters: 0.1, millimetre: 0.1, millimetres: 0.1,
    ft: 30.48, foot: 30.48, feet: 30.48,
    inch: 2.54, inches: 2.54, in: 2.54,
  };

  // Parse a phrase like "4 meters 20", "3 point 5 meters", "350", "90 centimeters"
  // Returns centimeters (number) or null. defaultUnit used when none stated.
  function parseLengthPhrase(phrase, defaultUnit) {
    const words = phrase.trim().toLowerCase().split(/[\s,]+/).filter(Boolean);
    if (!words.length) return null;

    // Find the unit word, if any.
    let unitIdx = words.findIndex((w) => w in UNIT_TO_CM);
    let unit = unitIdx >= 0 ? words[unitIdx] : (defaultUnit || "cm");

    if (unitIdx >= 0) {
      const before = words.slice(0, unitIdx);
      const after = words.slice(unitIdx + 1);
      const primary = wordsToNumber(before);
      if (primary === null) return null;
      let cm = primary * UNIT_TO_CM[unit];
      // trailing number after a big unit = smaller unit (e.g. "4 meters 20" -> +20cm; "5 feet 6" -> +6in)
      const trailing = wordsToNumber(after);
      if (trailing !== null && trailing !== 0) {
        if (unit === "m" || unit.startsWith("meter") || unit.startsWith("metre")) cm += trailing; // +cm
        else if (unit === "ft" || unit === "foot" || unit === "feet") cm += trailing * 2.54;       // +inches
      }
      return round1(cm);
    }
    // No unit stated.
    const n = wordsToNumber(words);
    if (n === null) return null;
    if (defaultUnit === "auto") {
      // Heuristic for spoken house measurements: small values are meters,
      // larger ones are centimeters. "length 4" -> 4 m; "length 350" -> 350 cm.
      return round1(n < 30 ? n * 100 : n);
    }
    return round1(n * (UNIT_TO_CM[defaultUnit] || 1));
  }

  function round1(n) { return Math.round(n * 10) / 10; }

  /* ============================================================
   * Command interpreter
   * Returns a spoken/visible confirmation string.
   * ============================================================ */
  const DIM_WORDS = {
    length: "length", long: "length", depth: "length",
    width: "width", wide: "width", breadth: "width",
    height: "height", tall: "height", high: "height",
  };

  function interpret(rawText) {
    const text = rawText.trim().replace(/\s+/g, " ");
    const lower = text.toLowerCase();
    if (!lower) return { ok: false, msg: "I didn't catch that." };

    // ---- Room management ----
    let m = lower.match(/^(?:new|add|create)\s+room\s+(.+)$/);
    if (m) { const r = addRoom(titleCase(m[1])); render(); return { ok: true, msg: `Created room "${r.name}".` }; }

    m = lower.match(/^(?:go to|goto|switch to|select|open)\s+(?:the\s+)?(.+?)(?:\s+room)?$/);
    if (m) {
      const room = findRoomByName(m[1]);
      if (room) { state.activeRoomId = room.id; save(); render(); return { ok: true, msg: `Now in "${room.name}".` }; }
      // If it doesn't exist, offer to create.
      const r = addRoom(titleCase(m[1]));
      render();
      return { ok: true, msg: `No such room — created "${r.name}".` };
    }

    if (/^delete room$|^remove room$/.test(lower)) {
      const room = getActiveRoom();
      if (!room) return { ok: false, msg: "No active room to delete." };
      const name = room.name;
      deleteRoom(room.id); render();
      return { ok: true, msg: `Deleted "${name}".` };
    }

    if (/^(read )?summary$|^read the summary$/.test(lower)) {
      openSummary();
      return { ok: true, msg: speakSummary(), silentToast: true };
    }

    if (/^undo$/.test(lower)) { return doUndo(); }

    // Everything below needs an active room.
    let room = getActiveRoom();

    // ---- Dimensions: "length 4 meters 20" ----
    const dimMatch = lower.match(/^(?:set\s+)?(?:the\s+)?(length|long|depth|width|wide|breadth|height|tall|high|ceiling height|ceiling)\s+(?:is\s+|of\s+|to\s+|=\s*)?(.+)$/);
    if (dimMatch) {
      if (!room) room = addRoom("Room 1");
      let key = dimMatch[1];
      if (key === "ceiling height" || key === "ceiling") key = "height";
      else key = DIM_WORDS[key];
      const cm = parseLengthPhrase(dimMatch[2], "auto");
      if (cm === null) return { ok: false, msg: `I heard "${dimMatch[2]}" but couldn't read a number.` };
      const prev = room[key];
      room[key] = cm; save(); render();
      state.lastAction = { type: "dim", roomId: room.id, key, prev };
      return { ok: true, msg: `${cap(key)} set to ${formatLen(cm)}.` };
    }

    // ---- Items with two dimensions: "window 120 by 80", "add door 90 by 210" ----
    const twoDim = lower.match(/^(?:add\s+|new\s+)?(.+?)\s+(\d[\d\s.a-z]*?)\s*(?:by|x|times|×)\s*(\d[\d\s.a-z]*)$/);
    if (twoDim) {
      if (!room) room = addRoom("Room 1");
      const label = titleCase(twoDim[1]);
      const w = parseLengthPhrase(twoDim[2], "auto");
      const h = parseLengthPhrase(twoDim[3], "auto");
      if (w === null || h === null) return { ok: false, msg: "I couldn't read both numbers for that item." };
      const kind = classifyKind(twoDim[1]);
      const item = { id: uid(), kind, label, w, h, count: 1, note: "" };
      room.items.push(item); save(); render();
      state.lastAction = { type: "item", roomId: room.id, itemId: item.id };
      return { ok: true, msg: `Added ${label} ${formatLen(w)} × ${formatLen(h)}.` };
    }

    // ---- Free text note: "note socket behind the couch" ----
    m = lower.match(/^(?:note|remark|comment)\s+(.+)$/);
    if (m) {
      if (!room) room = addRoom("Room 1");
      const item = { id: uid(), kind: "note", label: text.replace(/^\w+\s+/, ""), w: null, h: null, count: 1, note: "" };
      room.items.push(item); save(); render();
      state.lastAction = { type: "item", roomId: room.id, itemId: item.id };
      return { ok: true, msg: `Noted.` };
    }

    // ---- Single-dimension generic item: "add radiator 90 centimeters" ----
    const oneDim = lower.match(/^(?:add\s+|new\s+)(.+?)\s+(\d[\d\s.a-z]*)$/);
    if (oneDim) {
      if (!room) room = addRoom("Room 1");
      const label = titleCase(oneDim[1]);
      const w = parseLengthPhrase(oneDim[2], "auto");
      if (w === null) return { ok: false, msg: "I couldn't read the measurement." };
      const item = { id: uid(), kind: classifyKind(oneDim[1]), label, w, h: null, count: 1, note: "" };
      room.items.push(item); save(); render();
      state.lastAction = { type: "item", roomId: room.id, itemId: item.id };
      return { ok: true, msg: `Added ${label} ${formatLen(w)}.` };
    }

    return { ok: false, msg: `Not sure what to do with "${text}". Tap ? for examples.` };
  }

  function classifyKind(label) {
    const l = label.toLowerCase();
    if (/\bwindow/.test(l)) return "window";
    if (/\bdoor/.test(l)) return "door";
    return "item";
  }

  function doUndo() {
    const a = state.lastAction;
    if (!a) return { ok: false, msg: "Nothing to undo." };
    const room = state.rooms.find((r) => r.id === a.roomId);
    if (!room) { state.lastAction = null; return { ok: false, msg: "Nothing to undo." }; }
    if (a.type === "dim") { room[a.key] = a.prev; }
    else if (a.type === "item") {
      const i = room.items.findIndex((it) => it.id === a.itemId);
      if (i >= 0) room.items.splice(i, 1);
    }
    state.lastAction = null; save(); render();
    return { ok: true, msg: "Undone." };
  }

  /* ============================================================
   * Formatting / units
   * ============================================================ */
  function formatLen(cm) {
    if (cm === null || cm === undefined || cm === "") return "—";
    const u = state.unit;
    if (u === "cm") return `${round1(cm)} cm`;
    if (u === "ftin") {
      const totalIn = cm / 2.54;
      const ft = Math.floor(totalIn / 12);
      const inch = Math.round(totalIn - ft * 12);
      return `${ft}′ ${inch}″`;
    }
    return `${round1(cm / 100).toFixed(2)} m`;
  }
  function formatArea(cm2) {
    const u = state.unit;
    if (u === "ftin") return `${round1(cm2 / 929.0304).toFixed(1)} ft²`;
    return `${round1(cm2 / 10000).toFixed(2)} m²`;
  }

  // Parse a value typed into an editable field back to cm, using current unit.
  function parseTypedLength(str) {
    if (!str) return null;
    const cm = parseLengthPhrase(str, state.unit);
    return cm;
  }

  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function titleCase(s) {
    return s.trim().replace(/\s+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  }

  /* ============================================================
   * Rendering
   * ============================================================ */
  const el = (id) => document.getElementById(id);

  function render() {
    renderRoomList();
    renderRoomDetail();
    el("unitSelect").value = state.unit;
  }

  function renderRoomList() {
    const list = el("roomList");
    list.innerHTML = "";
    el("emptyRoomsHint").style.display = state.rooms.length ? "none" : "block";
    state.rooms.forEach((room) => {
      const li = document.createElement("li");
      if (room.id === state.activeRoomId) li.className = "active";
      const dims = [room.length, room.width].filter((x) => x != null);
      const meta = dims.length === 2 ? `${formatLen(room.length)} × ${formatLen(room.width)}` :
        `${room.items.length} item${room.items.length === 1 ? "" : "s"}`;
      li.innerHTML = `<span class="room-name"></span><span class="room-meta"></span>`;
      li.querySelector(".room-name").textContent = room.name;
      li.querySelector(".room-meta").textContent = meta;
      li.addEventListener("click", () => { state.activeRoomId = room.id; save(); render(); });
      list.appendChild(li);
    });
  }

  function renderRoomDetail() {
    const container = el("roomDetail");
    const room = getActiveRoom();
    if (!room) {
      container.innerHTML = `<div class="empty-state"><div class="empty-illustration">🏠</div>
        <h2>Pick or create a room to start</h2>
        <p>Then press the microphone and talk through the measurements as you walk.</p></div>`;
      return;
    }

    const floorArea = (room.length && room.width) ? room.length * room.width : null;

    container.innerHTML = `
      <div class="room-title-row">
        <h2 id="roomName" contenteditable="true" spellcheck="false"></h2>
        <div class="room-tools">
          <button class="btn btn-ghost btn-small" id="deleteRoomBtn">Delete room</button>
        </div>
      </div>
      <div class="dim-grid">
        ${dimCard("Length", room.length, "length")}
        ${dimCard("Width", room.width, "width")}
        ${dimCard("Ceiling height", room.height, "height")}
        <div class="dim-card derived">
          <div class="dim-label">Floor area</div>
          <div class="dim-value ${floorArea ? "" : "empty"}">${floorArea ? formatArea(floorArea) : "—"}</div>
          <div class="dim-sub">${floorArea ? "length × width" : "needs length & width"}</div>
        </div>
      </div>

      <div class="section-title">
        <span>Windows, doors &amp; items</span>
        <button class="btn btn-ghost btn-small" id="addItemBtn">+ Add item</button>
      </div>
      <div id="itemsArea"></div>
    `;

    const nameEl = el("roomName");
    nameEl.textContent = room.name;
    nameEl.addEventListener("blur", () => {
      const v = nameEl.textContent.trim();
      room.name = v || room.name; nameEl.textContent = room.name; save(); renderRoomList();
    });
    nameEl.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); nameEl.blur(); } });

    el("deleteRoomBtn").addEventListener("click", () => {
      if (confirm(`Delete "${room.name}" and all its measurements?`)) { deleteRoom(room.id); render(); }
    });
    el("addItemBtn").addEventListener("click", () => {
      room.items.push({ id: uid(), kind: "item", label: "New item", w: null, h: null, count: 1, note: "" });
      save(); render();
    });

    // wire dimension fields
    container.querySelectorAll(".dim-value[data-key]").forEach((node) => {
      node.addEventListener("blur", () => {
        const key = node.getAttribute("data-key");
        const cm = parseTypedLength(node.textContent);
        room[key] = cm; save(); render();
      });
      node.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); node.blur(); } });
    });

    renderItems(room);
  }

  function dimCard(label, cm, key) {
    const has = cm != null;
    const display = has ? formatLen(cm) : "tap or say";
    return `<div class="dim-card">
      <div class="dim-label">${label}</div>
      <div class="dim-value ${has ? "" : "empty"}" contenteditable="true" spellcheck="false" data-key="${key}">${display}</div>
      <div class="dim-sub">${has ? "" : ""}</div>
    </div>`;
  }

  function renderItems(room) {
    const area = el("itemsArea");
    if (!room.items.length) {
      area.innerHTML = `<p class="empty-items">No items yet. Say <em>"Window 120 by 80"</em> or <em>"Door 90 by 210"</em>.</p>`;
      return;
    }
    const rows = room.items.map((it) => {
      const isNote = it.kind === "note";
      return `<tr data-item="${it.id}">
        <td><span class="item-kind-badge ${it.kind}">${it.kind}</span></td>
        <td><input class="it-label" value="${escapeAttr(it.label)}" /></td>
        <td>${isNote ? "" : `<input class="it-w" value="${it.w != null ? escapeAttr(formatLen(it.w)) : ""}" placeholder="width" />`}</td>
        <td>${isNote ? "" : `<input class="it-h" value="${it.h != null ? escapeAttr(formatLen(it.h)) : ""}" placeholder="height" />`}</td>
        <td>${isNote ? "" : `<input class="it-count" type="number" min="1" value="${it.count || 1}" style="width:56px" />`}</td>
        <td><button class="icon-btn it-del" title="Remove">🗑</button></td>
      </tr>`;
    }).join("");

    area.innerHTML = `<table class="items-table">
      <thead><tr><th>Type</th><th>Label</th><th>Width</th><th>Height</th><th>Qty</th><th></th></tr></thead>
      <tbody>${rows}</tbody></table>`;

    area.querySelectorAll("tr[data-item]").forEach((tr) => {
      const id = tr.getAttribute("data-item");
      const item = room.items.find((i) => i.id === id);
      const bind = (sel, fn) => { const n = tr.querySelector(sel); if (n) n.addEventListener("change", fn); };
      bind(".it-label", (e) => { item.label = e.target.value; item.kind = item.kind === "note" ? "note" : classifyKind(item.label); save(); });
      bind(".it-w", (e) => { item.w = parseTypedLength(e.target.value); save(); render(); });
      bind(".it-h", (e) => { item.h = parseTypedLength(e.target.value); save(); render(); });
      bind(".it-count", (e) => { item.count = Math.max(1, parseInt(e.target.value, 10) || 1); save(); });
      const del = tr.querySelector(".it-del");
      if (del) del.addEventListener("click", () => { room.items = room.items.filter((i) => i.id !== id); save(); render(); });
    });
  }

  function escapeAttr(s) { return String(s).replace(/"/g, "&quot;").replace(/</g, "&lt;"); }

  /* ============================================================
   * Summary + export
   * ============================================================ */
  function buildSummaryHtml() {
    if (!state.rooms.length) return `<p class="empty-items">No rooms measured yet.</p>`;
    let totalArea = 0, totalWindows = 0, totalDoors = 0;
    const roomsHtml = state.rooms.map((room) => {
      const area = (room.length && room.width) ? room.length * room.width : 0;
      totalArea += area;
      const items = room.items.map((it) => {
        if (it.kind === "window") totalWindows += it.count || 1;
        if (it.kind === "door") totalDoors += it.count || 1;
        const dims = it.kind === "note" ? "—" :
          (it.h != null ? `${formatLen(it.w)} × ${formatLen(it.h)}` : formatLen(it.w));
        return `<tr><td>${it.kind}</td><td>${escapeAttr(it.label)}</td><td>${dims}</td><td>${it.kind === "note" ? "" : (it.count || 1)}</td></tr>`;
      }).join("");
      const dimLine = [
        room.length != null ? `L ${formatLen(room.length)}` : null,
        room.width != null ? `W ${formatLen(room.width)}` : null,
        room.height != null ? `H ${formatLen(room.height)}` : null,
        area ? `· floor ${formatArea(area)}` : null,
      ].filter(Boolean).join("  ");
      return `<div class="summary-room">
        <h3>${escapeAttr(room.name)}</h3>
        <div class="sum-dims">${dimLine || "no dimensions yet"}</div>
        ${room.items.length ? `<table><thead><tr><th>Type</th><th>Label</th><th>Size</th><th>Qty</th></tr></thead><tbody>${items}</tbody></table>` : ""}
      </div>`;
    }).join("");

    const totals = `<div class="summary-totals">
      <strong>${state.rooms.length}</strong> room(s) &nbsp;·&nbsp;
      total floor area <strong>${formatArea(totalArea)}</strong> &nbsp;·&nbsp;
      <strong>${totalWindows}</strong> window(s) &nbsp;·&nbsp;
      <strong>${totalDoors}</strong> door(s)
    </div>`;
    return totals + roomsHtml;
  }

  function openSummary() {
    el("summaryBody").innerHTML = buildSummaryHtml();
    el("summaryModal").hidden = false;
  }

  function speakSummary() {
    const parts = [`You have ${state.rooms.length} rooms.`];
    state.rooms.forEach((r) => {
      let s = r.name + ".";
      if (r.length && r.width) s += ` ${formatLen(r.length)} by ${formatLen(r.width)}.`;
      const wins = r.items.filter((i) => i.kind === "window").length;
      const doors = r.items.filter((i) => i.kind === "door").length;
      if (wins) s += ` ${wins} window${wins > 1 ? "s" : ""}.`;
      if (doors) s += ` ${doors} door${doors > 1 ? "s" : ""}.`;
      parts.push(s);
    });
    const text = parts.join(" ");
    speak(text);
    return "Reading summary…";
  }

  function summaryText() {
    let out = "HAUSMEASURE — House measurements\n";
    out += "Units: " + ({ m: "meters", cm: "centimeters", ftin: "feet & inches" }[state.unit]) + "\n";
    out += "=".repeat(40) + "\n\n";
    state.rooms.forEach((room) => {
      out += `# ${room.name}\n`;
      if (room.length != null) out += `  Length: ${formatLen(room.length)}\n`;
      if (room.width != null) out += `  Width:  ${formatLen(room.width)}\n`;
      if (room.height != null) out += `  Height: ${formatLen(room.height)}\n`;
      if (room.length && room.width) out += `  Floor area: ${formatArea(room.length * room.width)}\n`;
      room.items.forEach((it) => {
        if (it.kind === "note") { out += `  Note: ${it.label}\n`; return; }
        const dims = it.h != null ? `${formatLen(it.w)} x ${formatLen(it.h)}` : formatLen(it.w);
        out += `  ${cap(it.kind)}: ${it.label} — ${dims}${it.count > 1 ? ` (x${it.count})` : ""}\n`;
      });
      out += "\n";
    });
    return out;
  }

  function csvText() {
    const rows = [["Room", "Element", "Type", "Label", "Width", "Height", "Qty"]];
    const val = (cm) => cm == null ? "" : (state.unit === "cm" ? round1(cm) : state.unit === "ftin" ? formatLen(cm) : round1(cm / 100));
    state.rooms.forEach((room) => {
      rows.push([room.name, "dimensions", "room", "", val(room.width), val(room.height), ""]);
      rows.push([room.name, "length", "room", "", val(room.length), "", ""]);
      room.items.forEach((it) => {
        rows.push([room.name, it.kind, it.kind, it.label, val(it.w), val(it.h), it.count || 1]);
      });
    });
    return rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
  }

  function download(filename, content, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /* ============================================================
   * Speech recognition (Web Speech API)
   * ============================================================ */
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let recognition = null;
  let listening = false;
  let continuous = false;

  function initRecognition() {
    if (!SR) return null;
    const r = new SR();
    r.lang = navigator.language && navigator.language.startsWith("en") ? navigator.language : "en-US";
    r.interimResults = true;
    r.continuous = false;
    r.maxAlternatives = 1;

    r.onstart = () => { listening = true; updateMicUI(); setTranscript("Listening…", "interim"); };
    r.onerror = (e) => {
      listening = false; updateMicUI();
      const map = {
        "not-allowed": "Microphone blocked. Allow mic access in your browser.",
        "no-speech": "Didn't hear anything. Try again.",
        "audio-capture": "No microphone found.",
        "network": "Speech service network error.",
      };
      setStatus(map[e.error] || ("Error: " + e.error), "err");
    };
    r.onend = () => {
      listening = false; updateMicUI();
      if (continuous) { try { r.start(); } catch (_) {} }
    };
    r.onresult = (e) => {
      let interim = "", final = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) final += t; else interim += t;
      }
      if (interim) setTranscript(interim, "interim");
      if (final) handleFinal(final);
    };
    return r;
  }

  function handleFinal(text) {
    setTranscript(text, "final");
    const result = interpret(text);
    if (result.ok) {
      if (!result.silentToast) toast(result.msg, "good");
      setStatus(result.msg, "ok");
      speak(shortSpoken(result.msg));
    } else {
      toast(result.msg, "err");
      setStatus(result.msg, "err");
    }
  }

  // Trim confirmations for speech so it stays snappy.
  function shortSpoken(msg) { return msg.replace(/"/g, ""); }

  function startListening() {
    if (!recognition) { toast("Voice input isn't supported in this browser. Try Chrome, Edge, or Safari.", "err"); return; }
    continuous = el("continuousToggle").checked;
    try { recognition.start(); } catch (_) { /* already started */ }
  }
  function stopListening() {
    continuous = false;
    if (recognition) { try { recognition.stop(); } catch (_) {} }
    listening = false; updateMicUI();
  }
  function toggleListening() { if (listening) stopListening(); else startListening(); }

  function updateMicUI() {
    const btn = el("micBtn");
    btn.classList.toggle("listening", listening);
    btn.querySelector(".mic-label").textContent = listening ? "Stop" : "Speak";
    btn.setAttribute("aria-label", listening ? "Stop voice input" : "Start voice input");
  }

  /* ---------- Text to speech ---------- */
  let ttsEnabled = true;
  function speak(text) {
    if (!ttsEnabled || !("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "en-US"; u.rate = 1.05;
      window.speechSynthesis.speak(u);
    } catch (_) {}
  }

  /* ---------- Transcript & status UI ---------- */
  function setTranscript(text, cls) {
    const t = el("transcript");
    t.innerHTML = `<span class="transcript-${cls}"></span>`;
    t.firstChild.textContent = text;
  }
  function setStatus(text, cls) {
    const t = el("transcript");
    const s = document.createElement("span");
    s.className = "transcript-status " + (cls || "");
    s.textContent = text;
    t.appendChild(s);
  }

  let toastTimer = null;
  function toast(msg, cls) {
    const t = el("toast");
    t.textContent = msg;
    t.className = "toast " + (cls || "");
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
  }

  /* ============================================================
   * Wiring
   * ============================================================ */
  function wire() {
    el("micBtn").addEventListener("click", toggleListening);
    el("addRoomBtn").addEventListener("click", () => {
      const name = prompt("Room name?", "Room " + (state.rooms.length + 1));
      if (name !== null) { addRoom(titleCase(name) || ("Room " + (state.rooms.length + 1))); render(); }
    });
    el("unitSelect").addEventListener("change", (e) => { state.unit = e.target.value; save(); render(); });

    el("summaryBtn").addEventListener("click", openSummary);
    el("helpBtn").addEventListener("click", () => { el("helpModal").hidden = false; });

    document.querySelectorAll("[data-close-modal]").forEach((b) =>
      b.addEventListener("click", (e) => { e.target.closest(".modal-backdrop").hidden = true; }));
    document.querySelectorAll(".modal-backdrop").forEach((bd) =>
      bd.addEventListener("click", (e) => { if (e.target === bd) bd.hidden = true; }));

    el("copyBtn").addEventListener("click", () => {
      navigator.clipboard?.writeText(summaryText()).then(() => toast("Summary copied", "good"),
        () => toast("Copy failed", "err"));
    });
    el("exportJsonBtn").addEventListener("click", () =>
      download("house-measurements.json", JSON.stringify({ unit: state.unit, rooms: state.rooms }, null, 2), "application/json"));
    el("exportCsvBtn").addEventListener("click", () =>
      download("house-measurements.csv", csvText(), "text/csv"));
    el("printBtn").addEventListener("click", () => window.print());

    // Keyboard: space toggles mic when not editing text.
    document.addEventListener("keydown", (e) => {
      if (e.code === "Space" && !/^(INPUT|TEXTAREA)$/.test(e.target.tagName) && !e.target.isContentEditable) {
        e.preventDefault(); toggleListening();
      }
      if (e.key === "Escape") document.querySelectorAll(".modal-backdrop").forEach((m) => (m.hidden = true));
    });
  }

  /* ---------- Boot ---------- */
  function boot() {
    load();
    recognition = initRecognition();
    if (!SR) {
      el("micBtn").title = "Voice not supported in this browser";
    }
    wire();
    render();
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
