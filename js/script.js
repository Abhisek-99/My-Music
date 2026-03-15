/**
 * NeonWave v6.0 — script.js
 * Full-screen mobile music player
 * Left sidebar with 9 menu items + IndexedDB persistence
 */

/* ═══════════════════════════════════════
   1. IndexedDB
═══════════════════════════════════════ */
const DB_NAME = "neonwave_v6", DB_VER = 2, STORE = "songs", HSTORE = "handles";
let db = null;

function openDB() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, DB_VER);
    r.onupgradeneeded = e => {
      const d = e.target.result;
      if (!d.objectStoreNames.contains(STORE))
        d.createObjectStore(STORE, { keyPath: "id", autoIncrement: true });
      // Store for watched folder handles (File System Access API)
      if (!d.objectStoreNames.contains(HSTORE))
        d.createObjectStore(HSTORE, { keyPath: "name" });
    };
    r.onsuccess = e => { db = e.target.result; res(db); };
    r.onerror = e => rej(e.target.error);
  });
}
const dbGetAll = () => new Promise((res, rej) => { const r = db.transaction(STORE, "readonly").objectStore(STORE).getAll(); r.onsuccess = () => res(r.result); r.onerror = e => rej(e.target.error); });
const dbAdd = rec => new Promise((res, rej) => { const r = db.transaction(STORE, "readwrite").objectStore(STORE).add(rec); r.onsuccess = () => res(r.result); r.onerror = e => rej(e.target.error); });
const dbDelete = id => new Promise((res, rej) => { const r = db.transaction(STORE, "readwrite").objectStore(STORE).delete(id); r.onsuccess = () => res(); r.onerror = e => rej(e.target.error); });

/* Handle store helpers */
const dbSaveHandle = (name, handle) => new Promise((res, rej) => { const r = db.transaction(HSTORE, "readwrite").objectStore(HSTORE).put({ name, handle }); r.onsuccess = () => res(); r.onerror = e => rej(e.target.error); });
const dbGetHandle = name => new Promise((res, rej) => { const r = db.transaction(HSTORE, "readonly").objectStore(HSTORE).get(name); r.onsuccess = () => res(r.result?.handle || null); r.onerror = e => rej(e.target.error); });
const dbGetAllHandles = () => new Promise((res, rej) => { const r = db.transaction(HSTORE, "readonly").objectStore(HSTORE).getAll(); r.onsuccess = () => res(r.result); r.onerror = e => rej(e.target.error); });
const dbDeleteHandle = name => new Promise((res, rej) => { const r = db.transaction(HSTORE, "readwrite").objectStore(HSTORE).delete(name); r.onsuccess = () => res(); r.onerror = e => rej(e.target.error); });

/* Check File System Access API support */
const FS_SUPPORTED = typeof window !== "undefined" && "showDirectoryPicker" in window;
const dbClear = () => new Promise((res, rej) => { const r = db.transaction(STORE, "readwrite").objectStore(STORE).clear(); r.onsuccess = () => res(); r.onerror = e => rej(e.target.error); });
const dbUpdate = rec => new Promise((res, rej) => { const r = db.transaction(STORE, "readwrite").objectStore(STORE).put(rec); r.onsuccess = () => res(); r.onerror = e => rej(e.target.error); });

/* ═══════════════════════════════════════
   2. State
═══════════════════════════════════════ */
let queue = [];
let currentIndex = -1;
let isPlaying = false;
let isSeeking = false;
let shuffleOn = false;
let repeatMode = 0;
let driveMode = false;
let sleepTimerID = null;
let sleepRemain = 0;
let favourites = new Set(JSON.parse(localStorage.getItem("nw6_favs") || "[]"));
let activeFolderTab = "__all__";  // currently selected folder filter

/**
 * activeScope — the current playback context.
 * null  = whole queue (all songs)
 * array = list of queue-indices to cycle within (e.g. a folder's songs)
 * When a folder song plays, scope is set to that folder's indices only.
 * Prev/Next/shuffle all respect the scope.
 */
let activeScope = null;   // null = all songs

/* ═══════════════════════════════════════
   3. DOM refs
═══════════════════════════════════════ */
const audio = document.getElementById("audioPlayer");
const artRing = document.getElementById("artRing");
const trackBadge = document.getElementById("trackBadge");
const npTitle = document.getElementById("npTitle");
const npArtist = document.getElementById("npArtist");
const scrubWrap = document.getElementById("scrubWrap");
const scrubBar = document.getElementById("scrubBar");
const scrubFill = document.getElementById("scrubFill");
const timeCurrent = document.getElementById("timeCurrent");
const timeTotal = document.getElementById("timeTotal");
const btnPlay = document.getElementById("btnPlay");
const btnPrev = document.getElementById("btnPrev");
const btnNext = document.getElementById("btnNext");
const btnShuffle = document.getElementById("btnShuffle");
const btnRepeat = document.getElementById("btnRepeat");
const btnFav = document.getElementById("btnFav");
const volSlider = document.getElementById("volSlider");
const filePicker = document.getElementById("filePicker");
const folderPicker = document.getElementById("folderPicker");
const libraryBody = document.getElementById("libraryBody");
const emptyLibrary = document.getElementById("emptyLibrary");
const playlistsBody = document.getElementById("playlistsBody");
const albumsBody = document.getElementById("albumsBody");
const artistsBody = document.getElementById("artistsBody");
const storageInfo = document.getElementById("storageInfo");
const storageHint = document.getElementById("storageHint");
const miniPlayer = document.getElementById("miniPlayer");
const miniVinyl = document.getElementById("miniVinyl");
const miniTitle = document.getElementById("miniTitle");
const miniArtist = document.getElementById("miniArtist");
const miniPlay = document.getElementById("miniPlay");
const miniNext = document.getElementById("miniNext");
const bottomNav = document.getElementById("bottomNav");
const loadingOverlay = document.getElementById("loadingOverlay");
const loadText = document.getElementById("loadText");
// Sidebar
const sidebar = document.getElementById("sidebar");
const sidebarBackdrop = document.getElementById("sidebarBackdrop");
const sbVinylWrap = document.getElementById("sbVinylWrap");
const sbNowTitle = document.getElementById("sbNowTitle");
const sbNowArtist = document.getElementById("sbNowArtist");
const sbDriveToggle = document.getElementById("sbDriveToggle");
const sbTimerBadge = document.getElementById("sbTimerBadge");
// Modals
const modalBackdrop = document.getElementById("modalBackdrop");
// Drive
const driveOverlay = document.getElementById("driveOverlay");
const driveSongTitle = document.getElementById("driveSongTitle");
const driveSongArtist = document.getElementById("driveSongArtist");
const drivePlay = document.getElementById("drivePlay");

/* ═══════════════════════════════════════
   4. Helpers
═══════════════════════════════════════ */
function fmt(s) {
  if (!s || isNaN(s) || !isFinite(s)) return "0:00";
  return Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
}

function updateScrubUI(cur, dur) {
  const pct = dur > 0 ? (cur / dur) * 100 : 0;
  scrubFill.style.width = pct.toFixed(2) + "%";
  scrubWrap.style.setProperty("--thumb-pct", pct.toFixed(2) + "%");
  scrubBar.value = Math.round(pct * 10);
  timeCurrent.textContent = fmt(cur);
  timeTotal.textContent = fmt(dur);
}

function parseArtistTitle(filename) {
  let name = filename.replace(/\.[^/.]+$/, "").replace(/^\d+[\s.\-_]+/, "").replace(/_+/g, " ").trim();
  const sep = name.indexOf(" - ");
  if (sep !== -1) return { artist: name.slice(0, sep).trim(), title: name.slice(sep + 3).trim() };
  return { artist: "Unknown Artist", title: name || filename };
}

function showToast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(t._tid);
  t._tid = setTimeout(() => t.classList.remove("show"), 2800);
}

function hideLoading() {
  loadingOverlay.classList.add("hidden");
  setTimeout(() => loadingOverlay.style.display = "none", 450);
}

/* ═══════════════════════════════════════
   5. File import (IndexedDB)
═══════════════════════════════════════ */
async function importFiles(files) {
  const supported = Array.from(files).filter(f =>
    f.type.startsWith("audio/") || /\.(mp3|wav|ogg|flac|m4a|aac|opus|wma)$/i.test(f.name));
  if (!supported.length) { showToast("No supported audio files found."); return; }

  loadText.textContent = `Saving ${supported.length} song(s)…`;
  loadingOverlay.style.display = "flex";
  loadingOverlay.classList.remove("hidden");

  const existing = new Set(queue.map(s => s.name + s.artist));
  let added = 0;

  for (const f of supported) {
    const { artist, title } = parseArtistTitle(f.name);
    if (existing.has(title + artist)) continue;
    // Detect folder name from webkitRelativePath (e.g. "MyMusic/song.mp3" → "MyMusic")
    const relPath = f.webkitRelativePath || "";
    const folder = relPath.includes("/")
      ? relPath.split("/").slice(0, -1).join(" / ")  // full sub-path as folder label
      : "";
    try {
      const buffer = await f.arrayBuffer();
      const rec = { name: title, artist, album: "Unknown Album", folder, dur: "…", durSec: 0, added: Date.now(), type: f.type || "audio/mpeg", size: f.size, buffer };
      const id = await dbAdd(rec);
      rec.id = id;
      rec.url = URL.createObjectURL(new Blob([buffer], { type: rec.type }));
      queue.push(rec);
      existing.add(title + artist);
      added++;
    } catch (e) { console.warn("Save failed:", f.name, e); }
  }

  queue.filter(s => s.dur === "…").forEach(probeDuration);
  updateStorageInfo();
  renderAllScreens();
  hideLoading();
  if (added > 0) { showScreen("screenLibrary"); showToast(`${added} song(s) added!`); }
  else showToast("All files already in library.");
}

function probeDuration(song) {
  const p = new Audio(); p.preload = "metadata";
  p.addEventListener("loadedmetadata", () => {
    song.dur = fmt(p.duration); song.durSec = p.duration;
    document.querySelectorAll(`[data-song-id="${song.id}"] .item-dur`).forEach(el => el.textContent = song.dur);
    p.src = "";
  });
  p.src = song.url;
}


/* ═══════════════════════════════════════
   WATCHED FOLDER AUTO-SCAN
═══════════════════════════════════════ */
/**
 * Recursively walk a FileSystemDirectoryHandle and collect all audio files.
 */
async function walkDir(dirHandle, pathPrefix) {
  const files = [];
  for await (const [name, entry] of dirHandle.entries()) {
    if (entry.kind === "directory") {
      const sub = await walkDir(entry, pathPrefix ? `${pathPrefix} / ${name}` : name);
      files.push(...sub);
    } else if (/\.(mp3|wav|ogg|flac|m4a|aac|opus|wma)$/i.test(name)) {
      files.push({ handle: entry, folder: pathPrefix || dirHandle.name, filename: name });
    }
  }
  return files;
}

/**
 * Scan all stored folder handles, import any new audio files found.
 * Returns number of new songs added.
 */
async function scanWatchedFolders(silent = false) {
  if (!FS_SUPPORTED) return 0;
  let handles = [];
  try { handles = await dbGetAllHandles(); } catch (e) { return 0; }
  if (!handles.length) return 0;

  if (!silent) {
    loadText.textContent = "Scanning watched folders…";
    loadingOverlay.style.display = "flex";
    loadingOverlay.classList.remove("hidden");
  }

  const existing = new Set(queue.map(s => s.name + s.artist + (s.folder || "")));
  let added = 0;

  for (const { name: hName, handle: dirHandle } of handles) {
    // Re-verify permission (user must have granted it before)
    try {
      const perm = await dirHandle.requestPermission({ mode: "read" });
      if (perm !== "granted") { continue; }
    } catch (e) { continue; }

    let fileEntries = [];
    try { fileEntries = await walkDir(dirHandle, ""); } catch (e) { continue; }

    for (const { handle: fileHandle, folder, filename } of fileEntries) {
      const { artist, title } = parseArtistTitle(filename);
      const key = title + artist + folder;
      if (existing.has(key)) continue;
      try {
        const file = await fileHandle.getFile();
        const buffer = await file.arrayBuffer();
        const rec = {
          name: title, artist, album: "Unknown Album",
          folder, dur: "…", durSec: 0,
          added: Date.now(),
          type: file.type || "audio/mpeg",
          size: file.size,
          buffer,
          watchedFolder: hName,   // which watch-folder this came from
        };
        const id = await dbAdd(rec);
        rec.id = id;
        rec.url = URL.createObjectURL(new Blob([buffer], { type: rec.type }));
        queue.push(rec);
        existing.add(key);
        added++;
      } catch (e) { console.warn("Scan failed:", filename, e); }
    }
  }

  if (added > 0) {
    queue.filter(s => s.dur === "…").forEach(probeDuration);
    updateStorageInfo();
    renderAllScreens();
  }

  if (!silent) hideLoading();
  return added;
}

/**
 * Let user pick a folder to watch. Saves the DirectoryHandle to IndexedDB.
 * On every future page load the app re-scans this folder automatically.
 */
async function addWatchFolder() {
  if (!FS_SUPPORTED) {
    showToast("Your browser doesn't support folder watching. Use Chrome/Edge on Android or desktop.");
    return;
  }
  try {
    const dirHandle = await window.showDirectoryPicker({ mode: "read" });
    await dbSaveHandle(dirHandle.name, dirHandle);
    showToast(`Watching folder: "${dirHandle.name}" — scanning now…`);
    const n = await scanWatchedFolders(false);
    if (n > 0) showToast(`Found ${n} new song(s) in "${dirHandle.name}"!`);
    else showToast(`No new songs found in "${dirHandle.name}".`);
    renderWatchedFoldersList();
  } catch (e) {
    if (e.name !== "AbortError") showToast("Could not access folder: " + e.message);
  }
}

/**
 * Render the list of watched folders in the Library screen
 */
async function renderWatchedFoldersList() {
  const container = document.getElementById("watchedFoldersContainer");
  if (!container) return;

  let handles = [];
  try { handles = await dbGetAllHandles(); } catch (e) { }

  container.innerHTML = "";
  if (!handles.length) { container.style.display = "none"; return; }

  container.style.display = "block";
  const header = document.createElement("div");
  header.className = "watch-folders-header";
  header.innerHTML = `<span class="watch-folders-label">&#128065; WATCHED FOLDERS</span>`;
  container.appendChild(header);

  handles.forEach(({ name }) => {
    const row = document.createElement("div");
    row.className = "watch-folder-row";
    row.innerHTML = `
      <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16" style="flex-shrink:0;color:var(--accent3)"><path d="M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2z"/></svg>
      <span class="watch-folder-name">${name}</span>
      <button class="watch-folder-rescan" data-name="${name}" title="Rescan">&#8635;</button>
      <button class="watch-folder-remove" data-name="${name}" title="Stop watching">&#x2715;</button>`;
    row.querySelector(".watch-folder-rescan").addEventListener("click", async e => {
      e.stopPropagation();
      showToast(`Rescanning "${name}"…`);
      const n = await scanWatchedFolders(false);
      showToast(n > 0 ? `Found ${n} new song(s)!` : "No new songs found.");
    });
    row.querySelector(".watch-folder-remove").addEventListener("click", async e => {
      e.stopPropagation();
      if (!confirm(`Stop watching "${name}"?\nSongs already imported will stay.`)) return;
      await dbDeleteHandle(name);
      renderWatchedFoldersList();
      showToast(`Stopped watching "${name}".`);
    });
    container.appendChild(row);
  });
}

async function loadSavedSongs() {
  loadText.textContent = "Loading saved songs…";
  try {
    const recs = await dbGetAll();
    for (const r of recs) {
      if (!r.buffer) continue;
      r.url = URL.createObjectURL(new Blob([r.buffer], { type: r.type || "audio/mpeg" }));
      queue.push(r);
    }
    queue.filter(s => !s.durSec).forEach(probeDuration);
  } catch (e) { console.warn("DB load error:", e); }
}

function updateStorageInfo() {
  const bytes = queue.reduce((s, x) => s + (x.size || 0), 0);
  storageInfo.textContent = `${queue.length} song${queue.length !== 1 ? "s" : ""} · ${(bytes / 1024 / 1024).toFixed(1)} MB stored`;
  if (navigator.storage?.estimate) {
    navigator.storage.estimate().then(({ usage, quota }) => {
      if (!quota) return;
      const pct = ((usage / quota) * 100).toFixed(0);
      storageHint.textContent = `${(usage / 1024 / 1024).toFixed(1)} / ${(quota / 1024 / 1024).toFixed(0)} MB (${pct}%)`;
      if (pct > 80) storageHint.style.color = "var(--accent2)";
    });
  }
}

/* ═══════════════════════════════════════
   6. Player engine
═══════════════════════════════════════ */
/**
 * playSong(index, scope)
 * index — position in the global queue[] array
 * scope — optional array of queue-indices that define the current playback
 *         context (e.g. [2,3,4] for a folder). Pass null to play all songs.
 *         If omitted, the existing activeScope is preserved.
 */
function playSong(index, scope) {
  if (index < 0 || index >= queue.length) return;
  // Update scope only when explicitly provided
  if (typeof scope !== "undefined") activeScope = scope;
  currentIndex = index;
  const s = queue[index];
  audio.src = s.url; audio.load(); audio.play().catch(() => { });
  npTitle.textContent = s.name;
  npArtist.textContent = s.artist;
  trackBadge.textContent = String(index + 1).padStart(2, "0");
  miniTitle.textContent = s.name;
  miniArtist.textContent = s.artist;
  sbNowTitle.textContent = s.name;
  sbNowArtist.textContent = s.artist;
  if (driveMode) { driveSongTitle.textContent = s.name; driveSongArtist.textContent = s.artist; }
  updateScrubUI(0, 0);
  updateFavBtn();
  setPlayState(true);
  highlightActiveRows();
  localStorage.setItem("nw6_last", index);
  updateScopeBadge();
  updatePlayerArt(s);  // show song photo or vinyl
  // Also save scope so it survives a page refresh
  if (activeScope) localStorage.setItem("nw6_scope_folder",
    queue[index]?.folder || "");
  else localStorage.removeItem("nw6_scope_folder");
}


/** Show/hide a small badge on the player screen showing active folder context */
function updateScopeBadge() {
  let badge = document.getElementById("scopeBadge");
  if (!activeScope) {
    if (badge) badge.remove();
    return;
  }
  const song = queue[currentIndex];
  const folderName = song?.folder ? song.folder.split(" / ").pop() : "Folder";
  const count = activeScope.length;
  if (!badge) {
    badge = document.createElement("div");
    badge.id = "scopeBadge";
    badge.style.cssText = [
      "display:flex", "align-items:center", "gap:6px",
      "justify-content:center", "margin:0 28px 0",
      "padding:5px 14px", "border-radius:99px",
      "background:rgba(26,255,228,.08)",
      "border:1px solid rgba(26,255,228,.25)",
      "font-size:.6rem", "letter-spacing:.08em",
      "color:var(--accent)", "font-family:var(--font-m)",
      "flex-shrink:0"
    ].join(";");
    // Insert between meta and scrub section
    const scrub = document.getElementById("scrubWrap");
    scrub?.closest(".scrub-section")?.insertAdjacentElement("beforebegin", badge);
  }
  badge.innerHTML = `📁 <strong style="font-family:var(--font-d);font-size:.58rem">${folderName}</strong>&nbsp;·&nbsp;${count} songs
    &nbsp;<button onclick="clearScope()" style="background:transparent;border:none;color:var(--text3);cursor:pointer;font-size:.75rem;padding:0 2px;line-height:1" title="Play all songs">✕</button>`;
}

/** Clear folder scope and go back to playing all songs */
function clearScope() {
  activeScope = null;
  localStorage.removeItem("nw6_scope_folder");
  updateScopeBadge();
  showToast("Now playing: All songs");
}

function setPlayState(on) {
  isPlaying = on;
  // Main
  btnPlay.querySelector(".icon-play").style.display = on ? "none" : "block";
  btnPlay.querySelector(".icon-pause").style.display = on ? "block" : "none";
  btnPlay.classList.toggle("paused", !on);
  // Mini
  miniPlay.querySelector(".icon-play").style.display = on ? "none" : "block";
  miniPlay.querySelector(".icon-pause").style.display = on ? "block" : "none";
  // Drive
  drivePlay.querySelector(".icon-play").style.display = on ? "none" : "block";
  drivePlay.querySelector(".icon-pause").style.display = on ? "block" : "none";
  // Vinyl
  artRing.classList.toggle("playing", on);
  miniVinyl.classList.toggle("playing", on);
  sbVinylWrap.classList.toggle("playing", on);
}

/* ═══════════════════════════════════════
   7. Transport
═══════════════════════════════════════ */
btnPlay.addEventListener("click", () => {
  if (currentIndex === -1 && queue.length > 0) { playSong(0); return; }
  if (isPlaying) { audio.pause(); setPlayState(false); }
  else { audio.play().catch(() => { }); setPlayState(true); }
});
btnPrev.addEventListener("click", () => {
  if (!queue.length) return;
  if ((audio.currentTime || 0) > 3) { audio.currentTime = 0; updateScrubUI(0, audio.duration); return; }
  const scope = activeScope;
  if (scope && scope.length > 1) {
    const pos = scope.indexOf(currentIndex);
    const prevPos = pos <= 0 ? scope.length - 1 : pos - 1;
    playSong(scope[prevPos]);
  } else {
    playSong(currentIndex <= 0 ? queue.length - 1 : currentIndex - 1);
  }
});
btnNext.addEventListener("click", () => skipNext(true));
miniNext.addEventListener("click", () => skipNext(true));
miniPlay.addEventListener("click", e => { e.stopPropagation(); btnPlay.click(); });

function skipNext(manual) {
  if (!queue.length) return;
  // Repeat-one: restart current regardless of scope
  if (repeatMode === 2 && !manual) { audio.currentTime = 0; audio.play().catch(() => { }); return; }

  const scope = activeScope; // null = whole queue

  if (scope && scope.length > 0) {
    // ── Scoped playback (folder / playlist context) ──────────────────
    const pos = scope.indexOf(currentIndex);
    let nextPos;
    if (shuffleOn) {
      // pick random position within scope, not same song
      do { nextPos = Math.floor(Math.random() * scope.length); }
      while (scope.length > 1 && nextPos === pos);
    } else {
      nextPos = pos + 1;
    }
    if (nextPos >= scope.length) {
      if (repeatMode > 0) nextPos = 0;            // repeat-all wraps
      else { setPlayState(false); return; }        // stop at end of folder
    }
    playSong(scope[nextPos]);
  } else {
    // ── Global playback (all songs) ──────────────────────────────────
    let next = shuffleOn ? Math.floor(Math.random() * queue.length) : currentIndex + 1;
    if (next >= queue.length) { if (repeatMode > 0) next = 0; else { setPlayState(false); return; } }
    playSong(next);
  }
}

audio.addEventListener("ended", () => skipNext(false));
audio.addEventListener("timeupdate", () => { if (!isSeeking && audio.duration && !isNaN(audio.duration)) updateScrubUI(audio.currentTime, audio.duration); });
audio.addEventListener("loadedmetadata", () => updateScrubUI(0, audio.duration));
audio.addEventListener("pause", () => { if (isPlaying) setPlayState(false); });
audio.addEventListener("play", () => { if (!isPlaying) setPlayState(true); });

// Shuffle
btnShuffle.addEventListener("click", () => {
  shuffleOn = !shuffleOn;
  btnShuffle.classList.toggle("on", shuffleOn);
  btnShuffle.style.color = shuffleOn ? "var(--accent)" : "";
});

// ── Repeat ────────────────────────────────────────────────────────
// repeatMode: 0 = off   1 = repeat all   2 = repeat one

const REPEAT_ICONS = [
  // 0 — off: plain repeat arrows, dimmed
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
      stroke-linecap="round" stroke-linejoin="round">
    <polyline points="17 1 21 5 17 9"/>
    <path d="M3 11V9a4 4 0 0 1 4-4h14"/>
    <polyline points="7 23 3 19 7 15"/>
    <path d="M21 13v2a4 4 0 0 1-4 4H3"/>
  </svg>`,
  // 1 — repeat all: same arrows but glowing accent colour
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"
      stroke-linecap="round" stroke-linejoin="round">
    <polyline points="17 1 21 5 17 9"/>
    <path d="M3 11V9a4 4 0 0 1 4-4h14"/>
    <polyline points="7 23 3 19 7 15"/>
    <path d="M21 13v2a4 4 0 0 1-4 4H3"/>
  </svg>`,
  // 2 — repeat one: arrows + "1" badge in the centre
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"
      stroke-linecap="round" stroke-linejoin="round">
    <polyline points="17 1 21 5 17 9"/>
    <path d="M3 11V9a4 4 0 0 1 4-4h14"/>
    <polyline points="7 23 3 19 7 15"/>
    <path d="M21 13v2a4 4 0 0 1-4 4H3"/>
    <text x="12" y="14.5" text-anchor="middle" dominant-baseline="middle"
          font-size="7" font-weight="700" font-family="monospace"
          fill="currentColor" stroke="none">1</text>
  </svg>`
];

const REPEAT_LABELS = ["Repeat: Off", "Repeat: All", "Repeat: One"];
const REPEAT_TOASTS = ["🔁 Repeat Off", "🔁 Repeat All", "🔂 Repeat One"];

function applyRepeatUI() {
  btnRepeat.innerHTML = REPEAT_ICONS[repeatMode];
  btnRepeat.title = REPEAT_LABELS[repeatMode];

  if (repeatMode === 0) {
    // Off — dimmed, no glow
    btnRepeat.classList.remove("on");
    btnRepeat.style.color = "";
    btnRepeat.style.filter = "";
    btnRepeat.style.opacity = "0.45";
  } else if (repeatMode === 1) {
    // All — accent colour, subtle glow
    btnRepeat.classList.add("on");
    btnRepeat.style.color = "var(--accent)";
    btnRepeat.style.filter = "drop-shadow(0 0 4px var(--accent))";
    btnRepeat.style.opacity = "1";
  } else {
    // One — accent2 (pink) colour so it's visually distinct from "all"
    btnRepeat.classList.add("on");
    btnRepeat.style.color = "var(--accent2)";
    btnRepeat.style.filter = "drop-shadow(0 0 4px var(--accent2))";
    btnRepeat.style.opacity = "1";
  }

  localStorage.setItem("nw6_repeat", repeatMode);
}

// Restore saved repeat state on load
repeatMode = parseInt(localStorage.getItem("nw6_repeat") || "0") % 3;
applyRepeatUI();

btnRepeat.addEventListener("click", () => {
  repeatMode = (repeatMode + 1) % 3;
  applyRepeatUI();
  showToast(REPEAT_TOASTS[repeatMode]);
});

// Favourites
btnFav.addEventListener("click", () => {
  if (currentIndex < 0) return;
  const id = String(queue[currentIndex].id);
  if (favourites.has(id)) favourites.delete(id); else favourites.add(id);
  localStorage.setItem("nw6_favs", JSON.stringify([...favourites]));
  updateFavBtn();
  renderPlaylists();
});
function updateFavBtn() {
  if (currentIndex < 0) { btnFav.textContent = "♡"; btnFav.classList.remove("fav-on"); return; }
  const on = favourites.has(String(queue[currentIndex].id));
  btnFav.textContent = on ? "♥" : "♡";
  btnFav.classList.toggle("fav-on", on);
}

// Volume
volSlider.addEventListener("input", () => {
  audio.volume = volSlider.value / 100;
  volSlider.style.setProperty("--vol", volSlider.value);
});
volSlider.style.setProperty("--vol", "80");
audio.volume = 0.8;

/* ═══════════════════════════════════════
   8. Scrub bar
═══════════════════════════════════════ */
function doSeek(val) {
  const dur = audio.duration && !isNaN(audio.duration) ? audio.duration : 0;
  if (!dur) return;
  const t = (val / 1000) * dur;
  audio.currentTime = t; updateScrubUI(t, dur);
}
scrubBar.addEventListener("input", () => { isSeeking = true; doSeek(+scrubBar.value); });
scrubBar.addEventListener("change", () => { doSeek(+scrubBar.value); isSeeking = false; });
scrubWrap.addEventListener("click", e => {
  if (e.target === scrubBar) return;
  const r = scrubWrap.getBoundingClientRect();
  const pct = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
  scrubBar.value = Math.round(pct * 1000); doSeek(scrubBar.value);
});

/* ═══════════════════════════════════════
   9. Navigation
═══════════════════════════════════════ */
function showScreen(id) {
  document.querySelectorAll(".screen").forEach(s => s.classList.remove("active"));
  document.getElementById(id).classList.add("active");
  bottomNav.querySelectorAll(".nav-btn").forEach(b => b.classList.toggle("active", b.dataset.screen === id));
  const showMini = id !== "screenPlayer" && currentIndex !== -1;
  miniPlayer.style.display = showMini ? "flex" : "none";
}
bottomNav.querySelectorAll(".nav-btn").forEach(btn => {
  btn.addEventListener("click", () => showScreen(btn.dataset.screen));
});
miniPlayer.addEventListener("click", e => {
  if (e.target.closest(".mini-btn")) return;
  showScreen("screenPlayer");
});

/* ═══════════════════════════════════════
   10. Sidebar open / close
═══════════════════════════════════════ */
function openSidebar() {
  sbNowTitle.textContent = currentIndex >= 0 ? queue[currentIndex].name : "—";
  sbNowArtist.textContent = currentIndex >= 0 ? queue[currentIndex].artist : "—";
  sbVinylWrap.classList.toggle("playing", isPlaying);
  sidebar.classList.add("open");
  sidebarBackdrop.classList.add("open");
}
function closeSidebar() {
  sidebar.classList.remove("open");
  sidebarBackdrop.classList.remove("open");
}
document.getElementById("btnMenu").addEventListener("click", openSidebar);
sidebarBackdrop.addEventListener("click", closeSidebar);

// Swipe left to close
let sbTouchX = 0;
sidebar.addEventListener("touchstart", e => { sbTouchX = e.touches[0].clientX; }, { passive: true });
sidebar.addEventListener("touchend", e => { if (sbTouchX - e.changedTouches[0].clientX > 60) closeSidebar(); }, { passive: true });

// Sidebar now-playing play button
document.getElementById("sbNowPlay").addEventListener("click", () => {
  if (currentIndex >= 0) { playSong(currentIndex); closeSidebar(); showScreen("screenPlayer"); }
  else if (queue.length > 0) { playSong(0); closeSidebar(); showScreen("screenPlayer"); }
});

/* ═══════════════════════════════════════
   11. Modals
═══════════════════════════════════════ */
function openModal(id) {
  document.querySelectorAll(".modal").forEach(m => m.classList.remove("open"));
  document.getElementById(id).classList.add("open");
  modalBackdrop.classList.add("open");
}
function closeModal() {
  document.querySelectorAll(".modal").forEach(m => m.classList.remove("open"));
  modalBackdrop.classList.remove("open");
}
modalBackdrop.addEventListener("click", closeModal);
document.querySelectorAll(".modal-close").forEach(btn => {
  btn.addEventListener("click", closeModal);
});

/* ═══════════════════════════════════════
   12. Sidebar menu items
═══════════════════════════════════════ */

/* 1. Order */
document.getElementById("sbOrder").addEventListener("click", () => {
  closeSidebar(); openModal("modalOrder");
});
document.querySelectorAll('input[name="order"]').forEach(radio => {
  radio.addEventListener("change", () => {
    const v = radio.value;
    if (v === "az") queue.sort((a, b) => a.name.localeCompare(b.name));
    else if (v === "za") queue.sort((a, b) => b.name.localeCompare(a.name));
    else if (v === "recent") queue.sort((a, b) => b.added - a.added);
    else if (v === "shuffle") { for (let i = queue.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1));[queue[i], queue[j]] = [queue[j], queue[i]]; } }
    renderAllScreens();
    closeModal();
    showToast("Queue reordered!");
  });
});

/* 2. Equalizer */
document.getElementById("sbEqualizer").addEventListener("click", () => { closeSidebar(); buildEQ(); openModal("modalEQ"); });

const EQ_BANDS = [60, 170, 310, 600, 1000, 3000, 6000, 12000, 14000, 16000];
const EQ_LABELS = ["60", "170", "310", "600", "1K", "3K", "6K", "12K", "14K", "16K"];
const EQ_PRESETS = {
  "Flat": [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  "Bass Boost": [6, 5, 4, 2, 0, 0, 0, 0, 0, 0],
  "Treble+": [0, 0, 0, 0, 0, 2, 3, 4, 5, 6],
  "Rock": [5, 3, 0, -1, -1, 2, 4, 4, 3, 2],
  "Pop": [-1, 2, 4, 4, 2, 0, -1, -1, -2, -2],
  "Classical": [0, 0, 0, 0, 0, 0, -2, -3, -3, -4],
  "Jazz": [0, 0, 0, 2, 3, 3, 2, 0, 0, 0],
  "Vocal": [-2, -2, 0, 2, 3, 3, 2, 1, 0, 0],
};
let currentEQ = EQ_BANDS.map(() => 0);
let eqFilters = [];
try {
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const src = ctx.createMediaElementSource(audio);
  eqFilters = EQ_BANDS.map((freq, i) => {
    const f = ctx.createBiquadFilter();
    f.type = i === 0 ? "lowshelf" : i === EQ_BANDS.length - 1 ? "highshelf" : "peaking";
    f.frequency.value = freq; f.gain.value = 0;
    return f;
  });
  eqFilters.reduce((prev, curr) => { prev.connect(curr); return curr; }, src).connect(ctx.destination);
  audio.addEventListener("play", () => ctx.state === "suspended" && ctx.resume());
} catch (e) { console.warn("Web Audio API unavailable:", e); }

function applyEQ() { eqFilters.forEach((f, i) => f.gain && (f.gain.value = currentEQ[i])); }

function buildEQ() {
  const bands = document.getElementById("eqBands");
  const presets = document.getElementById("eqPresets");
  bands.innerHTML = "";
  presets.innerHTML = "";
  EQ_LABELS.forEach((lbl, i) => {
    const div = document.createElement("div");
    div.className = "eq-band";
    div.innerHTML = `
      <span class="eq-band-val" id="eqv${i}">${currentEQ[i] > 0 ? "+" : ""}${currentEQ[i]}dB</span>
      <input type="range" min="-12" max="12" step="1" value="${currentEQ[i]}"/>
      <span class="eq-band-label">${lbl}</span>`;
    div.querySelector("input").addEventListener("input", function () {
      currentEQ[i] = +this.value;
      document.getElementById("eqv" + i).textContent = (this.value > 0 ? "+" : "") + this.value + "dB";
      applyEQ();
    });
    bands.appendChild(div);
  });
  Object.entries(EQ_PRESETS).forEach(([name, vals]) => {
    const btn = document.createElement("button");
    btn.className = "eq-preset-btn";
    btn.textContent = name;
    btn.addEventListener("click", () => {
      currentEQ = [...vals]; applyEQ();
      buildEQ(); // refresh sliders
      showToast(`EQ: ${name}`);
    });
    presets.appendChild(btn);
  });
}

/* 3. Themes */
document.getElementById("sbThemes").addEventListener("click", () => { closeSidebar(); buildThemes(); openModal("modalThemes"); });

/* ── THEMES ─────────────────────────────────────────────
   Colour themes + custom user photo themes
   Photos stored in localStorage as base64 strings
   (key: nw6_photos = JSON array of {id,name,data})
   Active theme key: nw6_theme = "c:N" (colour index) or "p:ID" (photo id)
──────────────────────────────────────────────────────── */
const THEMES = [
  { name: "Neon Cyan", bg: "#07070f", accent: "#1affe4", accent2: "#ff2d78" },
  { name: "Sunset", bg: "#0f0a07", accent: "#ff6b35", accent2: "#ffd700" },
  { name: "Golden Hour", bg: "#0c0900", accent: "#f5c518", accent2: "#ff8c00" },
  { name: "Forest", bg: "#060f06", accent: "#39d353", accent2: "#7ce38b" },
  { name: "Void Purple", bg: "#08060f", accent: "#a855f7", accent2: "#ec4899" },
  { name: "Arctic", bg: "#060c12", accent: "#60d8f3", accent2: "#b8d8f8" },
];

// Active theme: "c:0" .. "c:5" for colours, "p:<id>" for photos
let currentThemeKey = localStorage.getItem("nw6_theme_key") || "c:0";

// User photos: [{id, name, data (base64 dataURL)}]
let userPhotos = [];
try { userPhotos = JSON.parse(localStorage.getItem("nw6_photos") || "[]"); } catch (e) { }

function adjustBrightness(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.min(255, ((n >> 16) & 0xff) + amt);
  const g = Math.min(255, ((n >> 8) & 0xff) + amt);
  const b = Math.min(255, (n & 0xff) + amt);
  return "#" + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
}

/** Apply a colour theme by index */
function applyColourTheme(idx, save = true) {
  const t = THEMES[idx] || THEMES[0];
  // Only set colour vars if not in light mode (light mode uses its own CSS vars)
  if (!document.documentElement.classList.contains("light")) {
    document.documentElement.style.setProperty("--bg", t.bg);
    document.documentElement.style.setProperty("--surface", adjustBrightness(t.bg, 10));
    document.documentElement.style.setProperty("--surface2", adjustBrightness(t.bg, 18));
    document.documentElement.style.setProperty("--accent", t.accent);
    document.documentElement.style.setProperty("--accent2", t.accent2);
    document.documentElement.style.setProperty("--glow", `0 0 12px ${t.accent}66, 0 0 28px ${t.accent}22`);
  }
  // Hide photo background + remove transparent-screen class
  const bg = document.getElementById("playerPhotoBg");
  if (bg) { bg.style.backgroundImage = ""; bg.classList.remove("visible"); }
  document.body.classList.remove("photo-active");
  if (save) {
    currentThemeKey = "c:" + idx;
    localStorage.setItem("nw6_theme_key", currentThemeKey);
  }
}

/** Apply a photo theme by photo id */
function applyPhotoTheme(photoId, save = true) {
  const photo = userPhotos.find(p => p.id === photoId);
  if (!photo) return;
  // Remove any inline CSS colour overrides so CSS variables take effect cleanly
  const root = document.documentElement;
  root.style.removeProperty("--bg");
  root.style.removeProperty("--surface");
  root.style.removeProperty("--surface2");
  root.style.removeProperty("--accent");
  root.style.removeProperty("--accent2");
  root.style.removeProperty("--glow");
  // Show photo background layer + make screens transparent
  const bgEl = document.getElementById("playerPhotoBg");
  if (bgEl) {
    bgEl.style.backgroundImage = `url("${photo.data}")`;
    // Force reflow then add visible so transition fires
    bgEl.classList.remove("visible");
    void bgEl.offsetWidth;
    bgEl.classList.add("visible");
  }
  document.body.classList.add("photo-active");
  if (save) {
    currentThemeKey = "p:" + photoId;
    localStorage.setItem("nw6_theme_key", currentThemeKey);
  }
}

/** Restore whichever theme was last active */

/* ── Dark / Light Mode ─────────────────────────────────── */
let colorMode = localStorage.getItem("nw6_colormode") || "dark"; // "dark" | "light"

function setColorMode(mode, save = true) {
  colorMode = mode;
  if (mode === "light") {
    document.documentElement.classList.add("light");
    // Clear any inline dark theme colour overrides
    ["--bg", "--surface", "--surface2", "--accent", "--accent2", "--glow"]
      .forEach(v => document.documentElement.style.removeProperty(v));
  } else {
    document.documentElement.classList.remove("light");
    // Re-apply the current colour theme's inline vars
    if (!currentThemeKey.startsWith("p:")) {
      const idx = parseInt(currentThemeKey.slice(2)) || 0;
      applyColourTheme(idx, false);
    }
  }
  if (save) localStorage.setItem("nw6_colormode", mode);
  updateDarkLightUI();
}

function updateDarkLightUI() {
  const isDark = colorMode === "dark";
  const btn = document.getElementById("sbColorModeBtn");
  const tog = document.getElementById("sbColorModeToggle");
  if (btn) btn.querySelector(".sb-label").textContent = isDark ? "Dark Mode" : "Light Mode";
  if (tog) tog.classList.toggle("on", !isDark); // toggle ON = light
  if (btn) {
    btn.querySelector(".sb-icon svg").innerHTML = isDark
      ? `<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>`  // moon
      : `<path d="M12 7a5 5 0 1 0 0 10A5 5 0 0 0 12 7zm0-5v2M12 20v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M2 12h2M20 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/>`; // sun
  }
}

function restoreTheme() {
  // Restore dark/light mode first
  const mode = localStorage.getItem("nw6_colormode") || "dark";
  setColorMode(mode, false);
  if (currentThemeKey.startsWith("p:")) {
    applyPhotoTheme(currentThemeKey.slice(2), false);
  } else {
    const idx = parseInt(currentThemeKey.slice(2)) || 0;
    applyColourTheme(idx, false);
  }
}

// ── Legacy migration: if old nw6_theme exists, migrate it ──
(function () {
  const old = localStorage.getItem("nw6_theme");
  if (old !== null && !localStorage.getItem("nw6_theme_key")) {
    localStorage.setItem("nw6_theme_key", "c:" + old);
    currentThemeKey = "c:" + old;
    localStorage.removeItem("nw6_theme");
  }
})();

/** Render the full Themes modal */
function buildThemes() {
  // ── Colour swatches ──────────────────────────────────────
  const grid = document.getElementById("themeGrid");
  grid.innerHTML = "";
  THEMES.forEach((t, i) => {
    const active = currentThemeKey === "c:" + i;
    const sw = document.createElement("div");
    sw.className = "theme-swatch" + (active ? " active" : "");
    sw.style.background = t.bg;
    sw.style.borderColor = active ? t.accent : "transparent";
    sw.innerHTML = `
      <div class="theme-swatch-dot" style="background:${t.accent}"></div>
      <span class="theme-swatch-name" style="color:${t.accent}">${t.name}</span>`;
    sw.addEventListener("click", () => {
      applyColourTheme(i);
      buildThemes();
      closeModal();
      showToast("🎨 Theme: " + t.name);
    });
    grid.appendChild(sw);
  });

  // ── Photo swatches ───────────────────────────────────────
  const photoGrid = document.getElementById("photoThemeGrid");
  const photoEmpty = document.getElementById("photoThemeEmpty");
  if (!photoGrid) return;
  photoGrid.innerHTML = "";

  if (!userPhotos.length) {
    if (photoEmpty) { photoEmpty.style.display = "block"; photoGrid.appendChild(photoEmpty); }
    return;
  }
  if (photoEmpty) photoEmpty.style.display = "none";

  userPhotos.forEach(photo => {
    const active = currentThemeKey === "p:" + photo.id;
    const sw = document.createElement("div");
    sw.className = "theme-photo-swatch" + (active ? " active" : "");
    sw.tabIndex = 0;
    sw.innerHTML = `
      <img src="${photo.data}" alt="${photo.name}" loading="lazy"/>
      <span class="theme-photo-label">${photo.name}</span>
      <button class="theme-photo-delete" title="Remove photo" aria-label="Remove">✕</button>`;

    // Select photo theme
    sw.addEventListener("click", e => {
      if (e.target.closest(".theme-photo-delete")) return;
      applyPhotoTheme(photo.id);
      buildThemes();
      closeModal();
      showToast("🖼 Theme: " + photo.name);
    });

    // Delete photo
    sw.querySelector(".theme-photo-delete").addEventListener("click", e => {
      e.stopPropagation();
      if (!confirm(`Remove photo "${photo.name}"?`)) return;
      userPhotos = userPhotos.filter(p => p.id !== photo.id);
      localStorage.setItem("nw6_photos", JSON.stringify(userPhotos));
      // If this was the active theme, fall back to colour 0
      if (currentThemeKey === "p:" + photo.id) {
        applyColourTheme(0);
        showToast("Photo removed. Reverted to Neon Cyan.");
      }
      buildThemes();
    });

    photoGrid.appendChild(sw);
  });
}

// ── Photo file picker ────────────────────────────────────
document.getElementById("themePhotoPicker").addEventListener("change", async function () {
  const files = Array.from(this.files).filter(f => f.type.startsWith("image/"));
  if (!files.length) return;

  for (const file of files) {
    // Convert to base64 and resize to max 1200px to keep localStorage size sane
    const dataURL = await resizeImageToDataURL(file, 1200);
    const id = "photo_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7);
    const name = file.name.replace(/\.[^/.]+$/, "").slice(0, 28);
    userPhotos.push({ id, name, data: dataURL });
  }

  try {
    localStorage.setItem("nw6_photos", JSON.stringify(userPhotos));
  } catch (e) {
    // localStorage quota exceeded — keep only last 10 photos
    userPhotos = userPhotos.slice(-10);
    localStorage.setItem("nw6_photos", JSON.stringify(userPhotos));
    showToast("Storage almost full — older photos removed.");
  }

  this.value = "";
  buildThemes();
  // Auto-apply the last uploaded photo
  if (userPhotos.length) {
    const last = userPhotos[userPhotos.length - 1];
    applyPhotoTheme(last.id);
    closeModal();
    showToast("🖼 Photo theme applied: " + last.name);
  }
});

/** Resize an image File to maxDim × maxDim and return a base64 dataURL */
function resizeImageToDataURL(file, maxDim) {
  return new Promise(resolve => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const w = Math.round(img.width * scale);
      const h = Math.round(img.height * scale);
      const c = document.createElement("canvas");
      c.width = w; c.height = h;
      c.getContext("2d").drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL("image/jpeg", 0.78)); // 78% quality keeps size small
    };
    img.src = url;
  });
}

// Restore theme on boot
restoreTheme();

/* 4. Widget */
document.getElementById("sbWidget").addEventListener("click", () => {
  closeSidebar();
  showToast("Add to Home Screen for a widget. (iOS: Share → Add to Home Screen)");
});

/* 5. Sleep Timer */
document.getElementById("sbSleepTimer").addEventListener("click", () => { closeSidebar(); buildSleepTimer(); openModal("modalSleep"); });

const SLEEP_OPTS = [5, 10, 15, 30, 45, 60, 90, 120];
function buildSleepTimer() {
  const grid = document.getElementById("timerGrid");
  const status = document.getElementById("timerStatus");
  grid.innerHTML = "";
  SLEEP_OPTS.forEach(mins => {
    const btn = document.createElement("button");
    btn.className = "timer-btn";
    btn.textContent = mins < 60 ? `${mins} min` : `${mins / 60}h`;
    btn.addEventListener("click", () => { startSleepTimer(mins * 60); closeModal(); });
    grid.appendChild(btn);
  });
  status.style.display = sleepTimerID ? "flex" : "none";
  if (sleepTimerID) document.getElementById("timerCountdown").textContent = fmt(sleepRemain);
}
function startSleepTimer(secs) {
  clearSleepTimer();
  sleepRemain = secs;
  sbTimerBadge.style.display = "inline";
  sbTimerBadge.textContent = fmt(secs);
  sleepTimerID = setInterval(() => {
    sleepRemain--;
    sbTimerBadge.textContent = fmt(sleepRemain);
    const cd = document.getElementById("timerCountdown");
    if (cd) cd.textContent = fmt(sleepRemain);
    if (sleepRemain <= 0) { clearSleepTimer(); audio.pause(); setPlayState(false); showToast("Sleep timer ended. Good night! 🌙"); }
  }, 1000);
  showToast(`Sleep timer: ${fmt(secs)}`);
}
function clearSleepTimer() {
  clearInterval(sleepTimerID); sleepTimerID = null; sleepRemain = 0;
  sbTimerBadge.style.display = "none";
}
document.getElementById("btnCancelTimer").addEventListener("click", () => { clearSleepTimer(); buildSleepTimer(); showToast("Sleep timer cancelled."); });

/* 6. Hidden Files */
document.getElementById("sbHiddenFiles").addEventListener("click", () => {
  closeSidebar();
  showToast("Use '+ Add' to import any audio file, including hidden ones.");
});

/* 7. Drive Mode */
document.getElementById("sbDriveMode").addEventListener("click", () => {
  driveMode = !driveMode;
  sbDriveToggle.classList.toggle("on", driveMode);
  if (driveMode) {
    if (currentIndex >= 0) { driveSongTitle.textContent = queue[currentIndex].name; driveSongArtist.textContent = queue[currentIndex].artist; }
    driveOverlay.style.display = "flex";
    closeSidebar();
    showToast("Drive Mode ON — simplified controls");
  } else {
    driveOverlay.style.display = "none";
    closeSidebar();
    showToast("Drive Mode OFF");
  }
});
document.getElementById("driveExit").addEventListener("click", () => { driveMode = false; sbDriveToggle.classList.remove("on"); driveOverlay.style.display = "none"; });
document.getElementById("drivePrev").addEventListener("click", () => btnPrev.click());
document.getElementById("driveNext").addEventListener("click", () => skipNext(true));
drivePlay.addEventListener("click", () => btnPlay.click());

/* 8. Settings */
document.getElementById("sbSettings").addEventListener("click", () => { closeSidebar(); openModal("modalSettings"); });
document.getElementById("setCrossfade").addEventListener("input", function () { document.getElementById("setCrossfadeVal").textContent = this.value + "s"; });
document.getElementById("setNukeAll").addEventListener("click", async () => {
  if (!confirm(`Delete all ${queue.length} songs?`)) return;
  queue.forEach(s => URL.revokeObjectURL(s.url));
  queue = []; currentIndex = -1;
  await dbClear();
  localStorage.removeItem("nw6_last");
  audio.src = ""; setPlayState(false);
  npTitle.textContent = "Select a track"; npArtist.textContent = "—"; trackBadge.textContent = "—";
  updateScrubUI(0, 0); updateFavBtn(); updateStorageInfo(); renderAllScreens();
  closeModal(); showToast("Library cleared.");
});

/* 9. Quit */
document.getElementById("sbQuit").addEventListener("click", () => {
  if (confirm("Quit NeonWave?\n(Close the tab to fully exit.)")) {
    audio.pause(); closeSidebar();
    showToast("See you next time! 👋");
  }
});

/* ═══════════════════════════════════════
   13. File picker
═══════════════════════════════════════ */
filePicker.addEventListener("change", () => { importFiles(filePicker.files); filePicker.value = ""; });
folderPicker.addEventListener("change", () => { importFiles(folderPicker.files); folderPicker.value = ""; });

document.getElementById("btnAddFiles").addEventListener("click", () => filePicker.click());
document.getElementById("btnAddFolder").addEventListener("click", () => {
  if (FS_SUPPORTED) addWatchFolder();
  else folderPicker.click();
});
document.getElementById("btnAddFiles2").addEventListener("click", () => filePicker.click());
document.getElementById("btnAddFolder2").addEventListener("click", () => {
  if (FS_SUPPORTED) addWatchFolder();
  else folderPicker.click();
});
document.getElementById("btnClearAll").addEventListener("click", async () => {
  if (!queue.length || !confirm(`Delete all ${queue.length} songs?`)) return;
  queue.forEach(s => URL.revokeObjectURL(s.url));
  queue = []; currentIndex = -1;
  await dbClear(); localStorage.removeItem("nw6_last");
  audio.src = ""; setPlayState(false);
  npTitle.textContent = "Select a track"; npArtist.textContent = "—"; trackBadge.textContent = "—";
  updateScrubUI(0, 0); updateFavBtn(); updateStorageInfo(); renderAllScreens();
  showToast("Library cleared.");
});

/* ═══════════════════════════════════════
   14. Render screens
═══════════════════════════════════════ */
/* ═══════════════════════════════════════
   FOLDER TABS
═══════════════════════════════════════ */
function getFolders() {
  // Collect all unique non-empty folder names
  const set = new Set();
  queue.forEach(s => { if (s.folder) set.add(s.folder); });
  return [...set].sort((a, b) => a.localeCompare(b));
}

function buildFolderTabs() {
  const scroll = document.getElementById("folderTabsScroll");
  if (!scroll) return;
  scroll.innerHTML = "";
  const folders = getFolders();

  // "All Songs" tab always first
  const allTab = document.createElement("button");
  allTab.className = "folder-tab" + (activeFolderTab === "__all__" ? " active" : "");
  allTab.dataset.folder = "__all__";
  allTab.textContent = "All Songs";
  allTab.addEventListener("click", () => selectFolderTab("__all__"));
  scroll.appendChild(allTab);

  folders.forEach(folder => {
    const btn = document.createElement("button");
    btn.className = "folder-tab" + (activeFolderTab === folder ? " active" : "");
    btn.dataset.folder = folder;
    // Show only last path segment as label, full path as title tooltip
    btn.textContent = folder.split(" / ").pop();
    btn.title = folder;
    btn.addEventListener("click", () => selectFolderTab(folder));
    scroll.appendChild(btn);
  });

  // Show/hide the tab bar — hide if only "All Songs" tab
  const bar = document.getElementById("folderTabsBar");
  if (bar) bar.style.display = folders.length > 0 ? "block" : "none";
}

function selectFolderTab(folder) {
  activeFolderTab = folder;
  buildFolderTabs();
  renderLibrary();
}

function renderLibrary() {
  // Filter songs by active folder tab
  const filtered = activeFolderTab === "__all__"
    ? queue
    : queue.filter(s => s.folder === activeFolderTab);

  emptyLibrary.style.display = queue.length ? "none" : "flex";
  libraryBody.querySelectorAll(".list-item").forEach(el => el.remove());

  if (queue.length && filtered.length === 0) {
    // Folder is empty (songs might have been deleted)
    const p = document.createElement("p");
    p.className = "empty-hint"; p.textContent = "No songs in this folder.";
    libraryBody.appendChild(p);
    return;
  }

  filtered.forEach(s => {
    const i = queue.indexOf(s);
    libraryBody.appendChild(makeSongRow(s, i, i === currentIndex, true));
  });
  buildFolderTabs();
}

function renderPlaylists() {
  playlistsBody.innerHTML = "";
  const pls = [
    { name: "My Favourites", sub: () => `${[...favourites].filter(id => queue.find(s => String(s.id) === id)).length} songs`, songs: () => queue.filter(s => favourites.has(String(s.id))) },
    { name: "Recently Added", sub: () => `${Math.min(queue.length, 30)} songs`, songs: () => [...queue].sort((a, b) => b.added - a.added).slice(0, 30) },
    { name: "All Songs", sub: () => `${queue.length} songs`, songs: () => queue },
    { name: "Shuffled Mix", sub: () => `${queue.length} songs`, songs: () => [...queue].sort(() => Math.random() - .5) },
  ];
  const hd = document.createElement("div"); hd.className = "pl-section-hd"; hd.textContent = "PLAYLISTS";
  playlistsBody.appendChild(hd);
  pls.forEach(pl => {
    const row = document.createElement("div"); row.className = "list-item";
    row.innerHTML = `<div class="item-icon" style="font-size:1.1rem">&#9654;</div><div class="item-text"><div class="item-name">${pl.name}</div><div class="item-sub">${pl.sub()}</div></div><span style="color:var(--text3);font-size:.9rem">›</span>`;
    row.addEventListener("click", () => openPlaylistView(pl.name, pl.songs()));
    playlistsBody.appendChild(row);
  });
  if (!queue.length) playlistsBody.appendChild(Object.assign(document.createElement("p"), { className: "empty-hint", textContent: "Add songs from the Library tab." }));
}

function openPlaylistView(name, songs) {
  playlistsBody.innerHTML = "";
  const back = document.createElement("div"); back.className = "list-item";
  back.innerHTML = `<span style="color:var(--accent);font-size:1rem">&#8592;</span><div class="item-text"><div class="item-name" style="color:var(--accent);font-family:var(--font-d);font-size:.72rem">${name}</div><div class="item-sub">${songs.length} song${songs.length !== 1 ? "s" : ""}</div></div>`;
  back.addEventListener("click", renderPlaylists); playlistsBody.appendChild(back);
  if (!songs.length) { playlistsBody.appendChild(Object.assign(document.createElement("p"), { className: "empty-hint", textContent: "No songs here yet." })); return; }
  songs.forEach(s => { const i = queue.indexOf(s); playlistsBody.appendChild(makeSongRow(s, i, i === currentIndex, false)); });
}

function renderAlbums() {
  albumsBody.innerHTML = "";
  if (!queue.length) { albumsBody.innerHTML = `<p class="empty-hint">Add songs to see albums.</p>`; return; }
  const albums = {};
  queue.forEach(s => { (albums[s.album] = albums[s.album] || []).push(s); });
  Object.entries(albums).forEach(([album, songs]) => {
    const card = document.createElement("div"); card.className = "album-card";
    const init = album.split(" ").map(w => w[0]).join("").toUpperCase().slice(0, 3) || "?";
    card.innerHTML = `<div class="album-art">${init}</div><div class="album-name">${album}</div><div class="album-count">${songs.length} song${songs.length !== 1 ? "s" : ""}</div>`;
    card.addEventListener("click", () => { playSong(queue.indexOf(songs[0])); showScreen("screenPlayer"); });
    albumsBody.appendChild(card);
  });
}

function renderArtists() {
  artistsBody.innerHTML = "";
  if (!queue.length) { artistsBody.innerHTML = `<p class="empty-hint">Add songs to see artists.</p>`; return; }
  const artists = {};
  queue.forEach(s => { (artists[s.artist] = artists[s.artist] || []).push(s); });
  Object.entries(artists).sort((a, b) => a[0].localeCompare(b[0])).forEach(([artist, songs]) => {
    const row = document.createElement("div"); row.className = "list-item";
    const init = artist.split(" ").map(w => w[0]).join("").toUpperCase().slice(0, 2) || "?";
    row.innerHTML = `<div class="item-icon">${init}</div><div class="item-text"><div class="item-name">${artist}</div><div class="item-sub">${songs.length} song${songs.length !== 1 ? "s" : ""}</div></div><span style="color:var(--text3)">›</span>`;
    row.addEventListener("click", () => openArtistView(artist, songs));
    artistsBody.appendChild(row);
  });
}

function openArtistView(artist, songs) {
  artistsBody.innerHTML = "";
  const back = document.createElement("div"); back.className = "list-item";
  back.innerHTML = `<span style="color:var(--accent);font-size:1rem">&#8592;</span><div class="item-text"><div class="item-name" style="color:var(--accent);font-family:var(--font-d);font-size:.72rem">${artist}</div><div class="item-sub">${songs.length} song${songs.length !== 1 ? "s" : ""}</div></div>`;
  back.addEventListener("click", renderArtists); artistsBody.appendChild(back);
  songs.forEach(s => { const i = queue.indexOf(s); artistsBody.appendChild(makeSongRow(s, i, i === currentIndex, false)); });
}

function makeSongRow(song, qi, isActive, showDel) {
  const row = document.createElement("div");
  row.className = "list-item" + (isActive ? " active" : "");
  row.setAttribute("data-song-id", song.id);
  const icon = document.createElement("div");
  if (isActive) {
    icon.className = "item-icon playing" + (song.coverArt ? " has-photo" : "");
    icon.innerHTML = song.coverArt
      ? `<img src="${song.coverArt}" alt="cover" loading="lazy"/>
         <div class="eq-bars${isPlaying ? "" : " paused-eq"}" style="position:absolute;bottom:4px;left:50%;transform:translateX(-50%)">
           <span class="eq-bar" style="--d:.4s"></span>
           <span class="eq-bar" style="--d:.6s;animation-delay:.1s"></span>
           <span class="eq-bar" style="--d:.5s;animation-delay:.2s"></span>
         </div>`
      : `<div class="eq-bars${isPlaying ? "" : " paused-eq"}"><span class="eq-bar" style="--d:.4s"></span><span class="eq-bar" style="--d:.6s;animation-delay:.1s"></span><span class="eq-bar" style="--d:.5s;animation-delay:.2s"></span></div>`;
  } else if (song.coverArt) {
    icon.className = "item-icon has-photo";
    icon.innerHTML = `<img src="${song.coverArt}" alt="cover" loading="lazy"/>`;
  } else {
    icon.className = "item-icon";
    icon.textContent = String(qi + 1).padStart(2, "0");
  }
  const text = document.createElement("div"); text.className = "item-text";
  const folderLabel = song.folder && activeFolderTab === "__all__"
    ? ` <span style="color:var(--accent3);font-size:.6rem;margin-left:4px">📁${song.folder.split(" / ").pop()}</span>`
    : "";
  text.innerHTML = `<div class="item-name">${song.name}</div><div class="item-sub">${song.artist}${folderLabel}</div>`;
  const dur = document.createElement("span"); dur.className = "item-dur"; dur.textContent = song.dur || "…";
  row.appendChild(icon); row.appendChild(text); row.appendChild(dur);
  if (showDel) {
    const del = document.createElement("button"); del.className = "item-del-btn"; del.textContent = "✕";
    del.addEventListener("click", async e => {
      e.stopPropagation();
      if (!confirm(`Remove "${song.name}"?`)) return;
      URL.revokeObjectURL(song.url); await dbDelete(song.id);
      const idx = queue.indexOf(song); queue.splice(idx, 1);
      if (currentIndex === idx) { currentIndex = -1; audio.src = ""; setPlayState(false); npTitle.textContent = "Select a track"; npArtist.textContent = "—"; trackBadge.textContent = "—"; updateScrubUI(0, 0); }
      else if (currentIndex > idx) currentIndex--;
      updateStorageInfo(); renderAllScreens();
    });
    row.appendChild(del);
  }
  row.addEventListener("click", () => { playSong(qi); showScreen("screenPlayer"); });
  return row;
}

function highlightActiveRows() {
  document.querySelectorAll(".list-item.active").forEach(el => el.classList.remove("active"));
  if (currentIndex < 0 || !queue[currentIndex]) return;
  const id = queue[currentIndex].id;
  document.querySelectorAll(`[data-song-id="${id}"]`).forEach(el => el.classList.add("active"));
}


/* ═══════════════════════════════════════
   FOLDERS SCREEN
═══════════════════════════════════════ */
/**
 * getFolderMap() — returns an object where:
 *   key   = folder path string (or "__root__" for songs with no folder)
 *   value = array of song objects in that folder
 * Folders are sorted A→Z. "__root__" (Uncategorised) is placed last.
 */
function getFolderMap() {
  const map = {};
  queue.forEach(s => {
    const key = s.folder || "__root__";
    if (!map[key]) map[key] = [];
    map[key].push(s);
  });
  return map;
}

/** Render the top-level folder grid (one card per folder) */
function renderFolders() {
  const body = document.getElementById("foldersBody");
  const empty = document.getElementById("foldersEmpty");
  const header = document.getElementById("foldersHeaderTitle");
  if (!body) return;

  // Reset to top-level view
  header.textContent = "Folders";
  body.innerHTML = "";

  const map = getFolderMap();
  const keys = Object.keys(map)
    .filter(k => k !== "__root__")
    .sort((a, b) => a.localeCompare(b));
  const hasRoot = !!map["__root__"];

  if (!queue.length) {
    const p = document.createElement("p");
    p.className = "empty-hint";
    p.id = "foldersEmpty";
    p.textContent = "No folders yet. Tap 📁 Add to import a music folder.";
    body.appendChild(p);
    return;
  }

  // If every song has no folder, show flat list directly
  if (keys.length === 0 && hasRoot) {
    const p = document.createElement("p");
    p.className = "empty-hint";
    p.textContent = "No folder structure found. Import songs via 📁 Folder to group them here.";
    body.appendChild(p);
    // Show all as uncategorised list below hint
    map["__root__"].forEach(s => {
      const i = queue.indexOf(s);
      body.appendChild(makeSongRow(s, i, i === currentIndex, false));
    });
    return;
  }

  // Render each folder as a card
  keys.forEach(folder => {
    const songs = map[folder];
    const label = folder.split(" / ").pop(); // last segment as display name
    const hasPlay = songs.some(s => queue.indexOf(s) === currentIndex);
    body.appendChild(makeFolderCard(folder, label, songs, hasPlay));
  });

  // "Uncategorised" card at the bottom if needed
  if (hasRoot) {
    body.appendChild(makeFolderCard("__root__", "Uncategorised", map["__root__"], false));
  }
}

/** Build one folder card element */
function makeFolderCard(folderKey, label, songs, hasPlaying) {
  const card = document.createElement("div");
  card.className = "folder-card";

  const icon = document.createElement("div");
  icon.className = "folder-card-icon" + (hasPlaying ? " has-playing" : "");
  icon.textContent = "📁";

  const body2 = document.createElement("div");
  body2.className = "folder-card-body";

  const name = document.createElement("div");
  name.className = "folder-card-name";
  name.textContent = label;

  const meta = document.createElement("div");
  meta.className = "folder-card-meta";
  const totalDur = songs.reduce((t, s) => t + (s.durSec || 0), 0);
  meta.textContent = `${songs.length} song${songs.length !== 1 ? "s" : ""}` +
    (totalDur > 0 ? ` · ${fmt(totalDur)}` : "");

  const arrow = document.createElement("span");
  arrow.className = "folder-card-arrow";
  arrow.textContent = "›";

  body2.appendChild(name);
  body2.appendChild(meta);
  card.appendChild(icon);
  card.appendChild(body2);
  card.appendChild(arrow);

  card.addEventListener("click", () => openFolderDetail(folderKey, label, songs));
  return card;
}

/** Open a folder and show its songs (drill-down view) */
function openFolderDetail(folderKey, label, songs) {
  const body = document.getElementById("foldersBody");
  const header = document.getElementById("foldersHeaderTitle");
  if (!body) return;

  header.textContent = label;
  body.innerHTML = "";

  // Back row
  const back = document.createElement("div");
  back.className = "back-row";
  back.innerHTML = `<span class="back-arrow">‹</span>
    <span class="back-title">${label}</span>
    <span class="back-count">${songs.length} song${songs.length !== 1 ? "s" : ""}</span>`;
  back.addEventListener("click", renderFolders);
  body.appendChild(back);

  if (!songs.length) {
    const p = document.createElement("p");
    p.className = "empty-hint"; p.textContent = "No songs in this folder.";
    body.appendChild(p);
    return;
  }

  // "Play all" button
  const playAll = document.createElement("button");
  playAll.style.cssText = "display:flex;align-items:center;gap:8px;width:calc(100% - 36px);margin:10px 18px 4px;padding:11px 18px;background:transparent;border:1px solid var(--accent);border-radius:10px;color:var(--accent);font-family:var(--font-d);font-size:.68rem;font-weight:700;letter-spacing:.12em;cursor:pointer;transition:background .2s,color .2s;";
  playAll.innerHTML = `<svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16"><path d="M8 5v14l11-7z"/></svg> PLAY ALL (${songs.length})`;
  playAll.addEventListener("mouseenter", () => { playAll.style.background = "var(--accent)"; playAll.style.color = "var(--bg)"; });
  playAll.addEventListener("mouseleave", () => { playAll.style.background = "transparent"; playAll.style.color = "var(--accent)"; });
  playAll.addEventListener("click", () => {
    const folderIndices = songs.map(s => queue.indexOf(s)).filter(i => i >= 0);
    if (folderIndices.length > 0) {
      playSong(folderIndices[0], folderIndices);  // scope = this folder
      showScreen("screenPlayer");
    }
  });
  body.appendChild(playAll);

  // Song rows — clicking one sets scope to this folder only
  const folderIndices = songs.map(s => queue.indexOf(s)).filter(i => i >= 0);
  songs.forEach(s => {
    const i = queue.indexOf(s);
    const row = makeSongRow(s, i, i === currentIndex, false);
    // Override the default click to inject folder scope
    row.replaceWith(row); // clone trick not needed — just re-wire after append
    body.appendChild(row);
    // Re-attach click with scope
    row.addEventListener("click", e => {
      if (e.defaultPrevented) return;
      e.stopImmediatePropagation();
      playSong(i, folderIndices);
      showScreen("screenPlayer");
    }, true); // capture phase so it fires first
  });
}

// Wire "📁 Add" button on Folders screen header
document.addEventListener("DOMContentLoaded", () => { }, false); // ensure DOM ready
const btnImportFolderEl = document.getElementById("btnImportFolder");
if (btnImportFolderEl) {
  btnImportFolderEl.addEventListener("click", () => {
    if (folderPicker) folderPicker.click();
  });
}

function renderAllScreens() { buildFolderTabs(); renderLibrary(); renderPlaylists(); renderFolders(); renderAlbums(); renderArtists(); updateStorageInfo(); }


/* ── Wire Dark/Light mode sidebar button ────────────────── */
(function () {
  const btn = document.getElementById("sbColorModeBtn");
  if (!btn) return;
  btn.addEventListener("click", () => {
    const newMode = colorMode === "dark" ? "light" : "dark";
    setColorMode(newMode);
    closeSidebar();
    showToast(newMode === "light" ? "☀️ Light mode" : "🌙 Dark mode");
  });
})();

/* ═══════════════════════════════════════
   SONG COVER PHOTO
   ─────────────────────────────────────
   Each song can have one cover photo stored
   as base64 in IndexedDB (song.coverArt field).
   The player disc shows the photo (spinning)
   instead of the vinyl SVG when one is set.
   All list rows show a thumbnail in item-icon.
═══════════════════════════════════════ */

const artPhoto = document.getElementById("artPhoto");
const artPhotoImg = document.getElementById("artPhotoImg");
const artPhotoRemove = document.getElementById("artPhotoRemove");
const vinylSvg = document.getElementById("vinylSvg");
const songPhotoPicker = document.getElementById("songPhotoPicker");
// trackBadge already declared in DOM refs section

/** Update the player disc to show photo or vinyl for given song */
function updatePlayerArt(song) {
  if (song && song.coverArt) {
    // Show photo disc
    vinylSvg.style.display = "none";
    artPhoto.style.display = "block";
    artPhotoImg.src = song.coverArt;
    trackBadge.style.display = "none";
    artPhotoRemove.style.display = "block";
  } else {
    // Show default vinyl
    vinylSvg.style.display = "";
    artPhoto.style.display = "none";
    artPhotoImg.src = "";
    trackBadge.style.display = "";
    artPhotoRemove.style.display = "none";
  }
}

/** Resize an image file to base64 (max 600px, JPEG 82%) for cover art */
function resizeCoverArt(file) {
  return new Promise(resolve => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const MAX = 600;
      const scale = Math.min(1, MAX / Math.max(img.width, img.height));
      const w = Math.round(img.width * scale);
      const h = Math.round(img.height * scale);
      const c = document.createElement("canvas");
      c.width = w; c.height = h;
      c.getContext("2d").drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL("image/jpeg", 0.82));
    };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
    img.src = url;
  });
}

/** Save cover art to current song in IndexedDB and update UI */
async function setSongPhoto(file) {
  if (currentIndex < 0) { showToast("Play a song first, then add its photo."); return; }
  const song = queue[currentIndex];
  showToast("Saving photo…");
  const dataURL = await resizeCoverArt(file);
  if (!dataURL) { showToast("Could not read image."); return; }
  song.coverArt = dataURL;
  // Save updated record to IndexedDB (put replaces by id)
  await dbUpdate({ ...song, url: undefined, coverArt: dataURL });
  updatePlayerArt(song);
  renderAllScreens(); // refresh list row thumbnails
  showToast("✅ Cover photo saved!");
}

/** Remove cover art from current song */
async function removeSongPhoto() {
  if (currentIndex < 0) return;
  const song = queue[currentIndex];
  if (!song.coverArt) return;
  if (!confirm("Remove cover photo from this song?")) return;
  delete song.coverArt;
  await dbUpdate({ ...song, url: undefined });
  updatePlayerArt(song);
  renderAllScreens();
  showToast("Photo removed.");
}

// Wire file picker
songPhotoPicker.addEventListener("change", function () {
  if (this.files[0]) setSongPhoto(this.files[0]);
  this.value = "";
});

// Wire remove button
artPhotoRemove.addEventListener("click", removeSongPhoto);

/* ═══════════════════════════════════════
   15. Bootstrap
═══════════════════════════════════════ */
(async () => {
  await openDB();
  await loadSavedSongs();
  // Auto-scan watched folders silently — pick up any new downloads
  const newFromWatch = await scanWatchedFolders(true);
  if (newFromWatch > 0) showToast(`${newFromWatch} new song(s) found in watched folder(s)!`);
  restoreTheme();
  renderAllScreens();
  // Always land on Player tab on page load / refresh
  showScreen("screenPlayer");
  const last = parseInt(localStorage.getItem("nw6_last") || "-1");
  if (last >= 0 && last < queue.length) {
    currentIndex = last; const s = queue[last];
    npTitle.textContent = s.name; npArtist.textContent = s.artist;
    trackBadge.textContent = String(last + 1).padStart(2, "0");
    miniTitle.textContent = s.name; miniArtist.textContent = s.artist;
    sbNowTitle.textContent = s.name; sbNowArtist.textContent = s.artist;
    audio.src = s.url; updateFavBtn(); highlightActiveRows();
    updatePlayerArt(s);  // restore cover art

    // Restore playback scope: if song belongs to a folder, restore that folder scope
    const savedFolder = localStorage.getItem("nw6_scope_folder");
    if (savedFolder) {
      const folderSongs = queue.filter(q => q.folder === savedFolder);
      const folderIndices = folderSongs.map(q => queue.indexOf(q)).filter(i => i >= 0);
      if (folderIndices.length > 0) activeScope = folderIndices;
    }
    // Show folder scope info on player screen
    if (activeScope) {
      npArtist.textContent = s.artist + "  ·  📁 " + (s.folder?.split(" / ").pop() || "Folder");
    }
  }
  hideLoading();
})();