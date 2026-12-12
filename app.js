/* SBWU Member Register: single-page app, no build step, no server.
   Data lives in data/members.json in the GitHub repo. Edits are kept in this browser's
   localStorage until saved to GitHub (or downloaded). The GitHub token is stored only
   in localStorage of this browser and never written into any file. */
(() => {
  "use strict";

  const LS_DATA = "sbwu.data.v1";      // working copy {data, baseSha, dirty}
  const LS_GH = "sbwu.github.v1";      // {owner, repo, branch, path, token}
  const DEFAULT_GH = { owner: "Baloo333", repo: "sbwu-members", branch: "main", path: "data/members.json", token: "" };

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const today = () => new Date().toISOString().slice(0, 10);
  const nowStamp = () => new Date().toISOString();
  const pct = (a, b) => (b ? (100 * a / b).toFixed(1) + "%" : "–");

  let state = { data: null, baseSha: null, dirty: false };
  let sort = { key: "name", desc: false };
  let editingId = null;

  /* ---------- storage ---------- */
  function gh() {
    try { return { ...DEFAULT_GH, ...JSON.parse(localStorage.getItem(LS_GH) || "{}") }; }
    catch { return { ...DEFAULT_GH }; }
  }
  function setGh(v) { localStorage.setItem(LS_GH, JSON.stringify(v)); }
  function persist() {
    try { localStorage.setItem(LS_DATA, JSON.stringify(state)); }
    catch (e) { toast("Could not save in this browser: " + e.message); }
    renderSaveState();
  }
  function markDirty() { state.dirty = true; persist(); }

  /* ---------- base64 for UTF-8 ---------- */
  function b64encode(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  function b64decode(b64) {
    const bin = atob(b64.replace(/\s/g, ""));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  }

  /* ---------- GitHub API ---------- */
  function apiUrl(c) {
    return `https://api.github.com/repos/${encodeURIComponent(c.owner)}/${encodeURIComponent(c.repo)}/contents/${c.path.split("/").map(encodeURIComponent).join("/")}`;
  }
  function headers(c, accept = "application/vnd.github+json") {
    return { Accept: accept, Authorization: `Bearer ${c.token}`, "X-GitHub-Api-Version": "2022-11-28" };
  }
  async function ghGet(c) {
    const r = await fetch(`${apiUrl(c)}?ref=${encodeURIComponent(c.branch)}&t=${Date.now()}`, { headers: headers(c), cache: "no-store" });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`GitHub said ${r.status}: ${(await r.json().catch(() => ({}))).message || r.statusText}`);
    const meta = await r.json();
    let text;
    if (meta.content) text = b64decode(meta.content);
    else {
      const raw = await fetch(`${apiUrl(c)}?ref=${encodeURIComponent(c.branch)}`, { headers: headers(c, "application/vnd.github.raw+json"), cache: "no-store" });
      if (!raw.ok) throw new Error(`GitHub said ${raw.status} reading the file`);
      text = await raw.text();
    }
    return { sha: meta.sha, data: JSON.parse(text) };
  }
  async function ghPut(c, data, sha, message) {
    const body = { message, content: b64encode(JSON.stringify(data, null, 1) + "\n"), branch: c.branch };
    if (sha) body.sha = sha;
    const r = await fetch(apiUrl(c), { method: "PUT", headers: { ...headers(c), "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`GitHub said ${r.status}: ${j.message || r.statusText}`);
    return j.content.sha;
  }

  /* ---------- loading ---------- */
  function validate(d) {
    if (!d || !Array.isArray(d.workers)) throw new Error("This file is not a member register (no workers list).");
    d.meta = d.meta || {};
    d.log = Array.isArray(d.log) ? d.log : [];
    return d;
  }
  async function load() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(LS_DATA) || "null"); } catch {}
    if (saved && saved.dirty && saved.data) {
      state = saved;
      banner("You have changes in this browser that are not saved to GitHub yet. Press <b>Save to GitHub</b> or <b>Download data</b> to keep them.");
      return renderAll();
    }
    const c = gh();
    try {
      if (c.token) {
        const res = await ghGet(c);
        if (!res) throw new Error(`No file at ${c.path} in ${c.owner}/${c.repo} (${c.branch}).`);
        state = { data: validate(res.data), baseSha: res.sha, dirty: false };
      } else {
        const r = await fetch(`data/members.json?t=${Date.now()}`, { cache: "no-store" });
        if (!r.ok) throw new Error(`Could not read data/members.json (${r.status}).`);
        state = { data: validate(await r.json()), baseSha: saved?.baseSha || null, dirty: false };
      }
      persist();
      renderAll();
    } catch (e) {
      if (saved && saved.data) {
        state = saved;
        banner(`Showing the copy saved in this browser. The live file could not be loaded: ${esc(e.message)}`);
        return renderAll();
      }
      banner(`Could not load the register: ${esc(e.message)}<br>Open <b>Settings</b> to add your GitHub token (needed if the repository is private or the page was opened from your computer), or use <b>Open a data file…</b>.`);
      state = { data: { meta: {}, workers: [], log: [] }, baseSha: null, dirty: false };
      renderAll();
    }
  }

  /* ---------- helpers ---------- */
  function years(w) {
    if (!w.hireDate) return "";
    const end = w.status === "Left" && w.leftDate ? new Date(w.leftDate) : new Date();
    const y = (end - new Date(w.hireDate)) / (365.2425 * 864e5);
    return y >= 0 ? Math.floor(y) : "";
  }
  const active = () => state.data.workers.filter((w) => w.status !== "Left");
  function addLog(action, w, detail = "", extra = {}) {
    state.data.log.push({ at: nowStamp(), action, id: w.id, name: w.name, department: w.department, detail, ...extra });
  }
  /* +1 / -1 / 0: what a log entry did to the active union headcount */
  function memberDelta(e) {
    if (e.action === "union_join") return 1;
    if (e.action === "union_leave") return -1;
    if ((e.action === "leaver" || e.action === "deleted") && e.wasMember) return -1;
    if (e.action === "restored" && e.wasMember) return 1;
    return 0;
  }
  function uniq(field, rows = state.data.workers) {
    return [...new Set(rows.map((w) => w[field]).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  }

  /* ---------- rendering ---------- */
  function renderAll() {
    fillFilters();
    renderDashboard();
    renderTable();
    renderLog();
    renderSaveState();
  }
  function renderSaveState() {
    const el = $("#saveState");
    if (!state.data) return;
    if (state.dirty) { el.textContent = "Unsaved changes"; el.className = "pill dirty"; }
    else { el.textContent = "Saved" + (state.data.meta?.lastSaved ? " " + state.data.meta.lastSaved : ""); el.className = "pill ok"; }
  }
  function banner(html) { const b = $("#banner"); b.innerHTML = html; b.classList.toggle("hidden", !html); }
  let toastT;
  function toast(msg) { const t = $("#toast"); t.textContent = msg; t.classList.remove("hidden"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.add("hidden"), 3500); }

  function kpi(label, value, sub = "") { return `<div class="kpi"><div class="l">${esc(label)}</div><div class="v">${esc(value)}</div><div class="s">${sub}</div></div>`; }

  function breakdown(rows, field, opts = {}) {
    const groups = {};
    rows.forEach((w) => { const k = w[field] || "(blank)"; (groups[k] ||= []).push(w); });
    const list = Object.entries(groups).map(([k, ws]) => {
      const yes = ws.filter((w) => w.union === "Yes").length;
      return { k, n: ws.length, yes, no: ws.filter((w) => w.union === "No").length, nr: ws.filter((w) => w.union === "Not recorded").length };
    }).sort((a, b) => b.yes - a.yes || b.n - a.n);
    return `<table class="bars"><thead><tr><th>${esc(opts.label || field)}</th><th class="r">Workers</th><th class="r">Members</th><th class="r">Non-members</th><th class="r">Not recorded</th><th class="r">Rate</th><th></th></tr></thead><tbody>${list.map((g) =>
      `<tr class="${opts.click ? "click" : ""}" data-field="${esc(field)}" data-val="${esc(g.k)}"><td>${esc(g.k)}</td><td class="r">${g.n}</td><td class="r">${g.yes}</td><td class="r">${g.no}</td><td class="r">${g.nr}</td><td class="r">${pct(g.yes, g.n)}</td><td><div class="bar"><span style="width:${g.n ? (100 * g.yes / g.n) : 0}%"></span></div></td></tr>`).join("")}</tbody></table>`;
  }

  function movementHtml() {
    const log = state.data.log;
    const months = {};
    log.forEach((e) => {
      const m = e.at.slice(0, 7);
      const r = (months[m] ||= { join: 0, quit: 0, hire: 0, leave: 0 });
      const d = memberDelta(e);
      if (d > 0) r.join++;
      if (d < 0) r.quit++;
      if (e.action === "joiner") r.hire++;
      if (e.action === "leaver") r.leave++;
    });
    const keys = Object.keys(months).sort().reverse();
    const since = (days) => {
      const cut = Date.now() - days * 864e5;
      const rec = log.filter((e) => new Date(e.at).getTime() >= cut);
      return { j: rec.filter((e) => memberDelta(e) > 0).length, q: rec.filter((e) => memberDelta(e) < 0).length };
    };
    const s30 = since(30), s7 = since(7);
    const net = (o) => { const n = o.j - o.q; return `<b class="${n > 0 ? "up" : n < 0 ? "down" : ""}">${n > 0 ? "+" : ""}${n}</b>`; };
    let html = `<p>Last 7 days: ${s7.j} members gained, ${s7.q} lost, net ${net(s7)}.<br>Last 30 days: ${s30.j} members gained, ${s30.q} lost, net ${net(s30)}.</p>`;
    if (!keys.length) return html + `<p class="muted">No changes recorded yet. Ticking or unticking a worker's Member box is logged here. A member who leaves the job counts as leaving the union.</p>`;
    html += `<table><thead><tr><th>Month</th><th class="r">Members gained</th><th class="r">Members lost</th><th class="r">Net</th><th class="r">New workers</th><th class="r">Leavers</th></tr></thead><tbody>`;
    keys.forEach((k) => { const r = months[k], n = r.join - r.quit; html += `<tr><td>${k}</td><td class="r">${r.join}</td><td class="r">${r.quit}</td><td class="r ${n > 0 ? "up" : n < 0 ? "down" : ""}">${n > 0 ? "+" : ""}${n}</td><td class="r">${r.hire}</td><td class="r">${r.leave}</td></tr>`; });
    return html + `</tbody></table>`;
  }

  function renderDashboard() {
    const a = active();
    const yes = a.filter((w) => w.union === "Yes").length;
    const no = a.filter((w) => w.union === "No").length;
    const nr = a.filter((w) => w.union === "Not recorded").length;
    const perm = a.filter((w) => w.employmentType === "Permanent");
    const permYes = perm.filter((w) => w.union === "Yes").length;
    const local = a.filter((w) => w.localForeign === "Local");
    const localYes = local.filter((w) => w.union === "Yes").length;
    const netLog = state.data.log.reduce((n, e) => n + memberDelta(e), 0);
    $("#kpis").innerHTML =
      kpi("Active workers", a.length, `${perm.length} permanent, ${a.length - perm.length} casual`) +
      kpi("Union members", yes, netLog ? `${netLog > 0 ? "+" : ""}${netLog} since tracking began` : "") +
      kpi("Non-members", no, `${nr} not recorded`) +
      kpi("Membership rate", pct(yes, a.length), "of all active workers") +
      kpi("Rate, permanent staff", pct(permYes, perm.length), `${permYes} of ${perm.length}`) +
      kpi("Rate, local staff", pct(localYes, local.length), `${localYes} of ${local.length}`);
    $("#movement").innerHTML = movementHtml();
    $("#byLF").innerHTML = breakdown(a, "localForeign", { label: "Local / Foreign", click: true });
    $("#byLevel").innerHTML = breakdown(a, "level", { label: "Level", click: true });
    $("#byDept").innerHTML = breakdown(a, "department", { label: "Department", click: true });
  }

  const FILTERS = [
    ["#fDept", "department", "All departments"],
    ["#fLevel", "level", "All levels"],
    ["#fLF", "localForeign", "Local and foreign"],
    ["#fType", "employmentType", "Permanent and casual"],
  ];
  function fillFilters() {
    FILTERS.forEach(([sel, field, all]) => {
      const el = $(sel), cur = el.value;
      el.innerHTML = `<option value="">${all}</option>` + uniq(field).map((v) => `<option>${esc(v)}</option>`).join("");
      el.value = uniq(field).includes(cur) ? cur : "";
    });
    const u = $("#fUnion"), uc = u.value;
    u.innerHTML = `<option value="">Members and non-members</option><option>Yes</option><option>No</option><option>Not recorded</option>`;
    u.value = uc;
    const s = $("#fStatus"), sc = s.value || "Active";
    s.innerHTML = `<option value="Active">Active only</option><option value="Left">Leavers only</option><option value="all">Active and leavers</option>`;
    s.value = sc;
    [["#dlDept", "department"], ["#dlSub", "subDepartment"], ["#dlPos", "position"], ["#dlLevel", "level"], ["#dlNat", "nationality"]]
      .forEach(([id, f]) => { $(id).innerHTML = uniq(f).map((v) => `<option value="${esc(v)}">`).join(""); });
  }

  function filtered() {
    const q = $("#q").value.trim().toLowerCase();
    const f = { department: $("#fDept").value, level: $("#fLevel").value, localForeign: $("#fLF").value, employmentType: $("#fType").value, union: $("#fUnion").value };
    const st = $("#fStatus").value;
    let rows = state.data.workers.filter((w) => {
      if (st === "Active" && w.status === "Left") return false;
      if (st === "Left" && w.status !== "Left") return false;
      for (const k in f) if (f[k] && w[k] !== f[k]) return false;
      if (q && !`${w.id} ${w.name} ${w.position} ${w.department} ${w.subDepartment} ${w.nationality}`.toLowerCase().includes(q)) return false;
      return true;
    });
    const k = sort.key;
    const val = (w) => (k === "years" ? Number(years(w)) || 0 : k === "id" ? (isNaN(+w.id) ? w.id : +w.id) : String(w[k] ?? ""));
    rows.sort((a, b) => { const x = val(a), y = val(b); const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y)); return sort.desc ? -c : c; });
    return rows;
  }

  function renderTable() {
    const rows = filtered();
    const yes = rows.filter((w) => w.union === "Yes").length;
    $("#count").textContent = `${rows.length} worker${rows.length === 1 ? "" : "s"} shown, ${yes} member${yes === 1 ? "" : "s"} (${pct(yes, rows.length)})`;
    $$("#tbl th[data-sort]").forEach((th) => { th.classList.toggle("sorted", th.dataset.sort === sort.key); th.classList.toggle("desc", th.dataset.sort === sort.key && sort.desc); });
    $("#tbl tbody").innerHTML = rows.map((w) => `<tr class="${w.status === "Left" ? "left" : ""}" data-id="${esc(w.id)}">
      <td class="c"><input type="checkbox" class="member" ${w.union === "Yes" ? "checked" : ""} ${w.status === "Left" ? "disabled" : ""} aria-label="Union member">${w.union === "Not recorded" ? '<div class="nr">not recorded</div>' : ""}</td>
      <td>${esc(w.id)}</td><td>${esc(w.name)}</td><td>${esc(w.department)}</td><td>${esc(w.position)}</td><td>${esc(w.level)}</td>
      <td>${esc(w.nationality)}</td><td>${esc(w.localForeign)}</td><td>${esc(w.hireDate)}</td><td class="r">${years(w)}</td><td>${esc(w.employmentType)}</td>
      <td><button class="link edit">Edit</button></td></tr>`).join("");
  }

  const ACTION_LABEL = { union_join: ["Joined union", "join"], union_leave: ["Left union", "leave"], joiner: ["New worker", ""], leaver: ["Leaver", "leave"], restored: ["Restored", ""], edited: ["Edited", ""], deleted: ["Record deleted", "leave"], saved: ["Saved", ""] };
  function renderLog() {
    const log = [...state.data.log].reverse();
    $("#log").innerHTML = log.length ? log.map((e) => {
      const [label, cls] = ACTION_LABEL[e.action] || [e.action, ""];
      return `<div class="logitem"><time>${esc(new Date(e.at).toLocaleString())}</time><span class="tag ${cls}">${esc(label)}</span><span><b>${esc(e.name)}</b> <span class="muted">${esc(e.id)}${e.department ? " · " + esc(e.department) : ""}</span>${e.detail ? "<br><span class='small muted'>" + esc(e.detail) + "</span>" : ""}</span></div>`;
    }).join("") : `<p class="muted">Nothing recorded yet.</p>`;
  }

  /* ---------- edits ---------- */
  function setUnion(w, yes) {
    const from = w.union;
    w.union = yes ? "Yes" : "No";
    if (from !== w.union) addLog(yes ? "union_join" : "union_leave", w, `Membership ${from} → ${w.union}`);
    markDirty();
    renderDashboard(); renderLog();
    const el = $(`#tbl tr[data-id="${CSS.escape(w.id)}"] .nr`); if (el) el.remove();
    renderCount();
  }
  function renderCount() {
    const rows = filtered(); const yes = rows.filter((w) => w.union === "Yes").length;
    $("#count").textContent = `${rows.length} worker${rows.length === 1 ? "" : "s"} shown, ${yes} member${yes === 1 ? "" : "s"} (${pct(yes, rows.length)})`;
  }

  const FIELDS = ["id", "name", "department", "subDepartment", "position", "level", "nationality", "localForeign", "hireDate", "employmentType", "union", "status", "leftDate", "notes"];
  function openWorker(w) {
    editingId = w ? w.id : null;
    const f = $("#frmWorker");
    const blank = { localForeign: "Local", employmentType: "Permanent", union: "No", status: "Active", hireDate: today() };
    FIELDS.forEach((k) => { f.elements[k].value = (w || blank)[k] ?? ""; });
    $("#dlgTitle").textContent = w ? `Edit ${w.name}` : "Add a joiner";
    $("#btnLeaver").classList.toggle("hidden", !w || w.status === "Left");
    $("#btnDelete").classList.toggle("hidden", !w);
    $("#dlgErr").textContent = "";
    $("#dlgWorker").showModal();
  }
  function saveWorker(ev) {
    ev.preventDefault();
    const f = $("#frmWorker");
    const v = {}; FIELDS.forEach((k) => { v[k] = f.elements[k].value.trim(); });
    v.name = v.name.toUpperCase();
    if (!v.id || !v.name || !v.department) return ($("#dlgErr").textContent = "Worker ID, name and department are needed.");
    const clash = state.data.workers.find((w) => w.id === v.id && w.id !== editingId);
    if (clash) return ($("#dlgErr").textContent = `ID ${v.id} is already used by ${clash.name}.`);
    if (v.status === "Left" && !v.leftDate) v.leftDate = today();
    if (v.status === "Active") v.leftDate = "";
    if (editingId === null) {
      state.data.workers.push(v);
      addLog("joiner", v, `${v.position || ""} ${v.employmentType}`.trim());
      if (v.union === "Yes") addLog("union_join", v, "Joined as a member");
    } else {
      const w = state.data.workers.find((x) => x.id === editingId);
      const changes = FIELDS.filter((k) => (w[k] ?? "") !== v[k]).filter((k) => !["union", "status", "leftDate"].includes(k)).map((k) => `${k}: ${w[k] || "–"} → ${v[k] || "–"}`);
      if (w.union !== v.union) addLog(v.union === "Yes" ? "union_join" : (w.union === "Yes" ? "union_leave" : "edited"), v, `Membership ${w.union} → ${v.union}`);
      if (w.status !== v.status) addLog(v.status === "Left" ? "leaver" : "restored", v, v.status === "Left" ? `Left ${v.leftDate}` : "Back to active");
      if (w.status !== v.status) addLog(v.status === "Left" ? "leaver" : "restored", v, v.status === "Left" ? `Left ${v.leftDate}` : "Back to active", { wasMember: v.union === "Yes" });
      if (changes.length) addLog("edited", v, changes.join("; "));
      Object.assign(w, v);
    }
    markDirty();
    $("#dlgWorker").close();
    fillFilters(); renderAll();
    toast("Saved in this browser. Press Save to GitHub when you are ready.");
  }
  function markLeaver() {
    const w = state.data.workers.find((x) => x.id === editingId);
    if (!w) return;
    const d = $("#frmWorker").elements.leftDate.value || today();
    w.status = "Left"; w.leftDate = d;
    addLog("leaver", w, `Left ${d}${w.union === "Yes" ? " (was a union member)" : ""}`, { wasMember: w.union === "Yes" });
    markDirty(); $("#dlgWorker").close(); renderAll();
    toast(`${w.name} marked as a leaver. Find them under Status: Leavers only.`);
  }
  function deleteWorker() {
    const w = state.data.workers.find((x) => x.id === editingId);
    if (!w) return;
    if (!window.confirm(`Delete ${w.name} (${w.id}) completely? Use this only for a record added by mistake. For someone who left, use "Mark as leaver".`)) return;
    state.data.workers = state.data.workers.filter((x) => x !== w);
    addLog("deleted", w, "Record removed", { wasMember: w.union === "Yes" && w.status !== "Left" });
    markDirty(); $("#dlgWorker").close(); renderAll();
  }

  /* ---------- save / download ---------- */
  async function saveToGitHub() {
    const c = gh();
    if (!c.token) { openSettings("Add a token to save straight to GitHub, or use Download data and upload the file by hand."); return; }
    const btn = $("#btnSave"); btn.disabled = true; btn.textContent = "Saving…";
    try {
      const remote = await ghGet(c);
      if (remote && state.baseSha && remote.sha !== state.baseSha) {
        if (!window.confirm("The file on GitHub changed since you loaded it (perhaps saved from another device). Save anyway and replace it with this version?")) return;
      }
      const d = state.data;
      d.meta = { ...d.meta, lastSaved: today(), version: (Number(d.meta.version) || 0) + 1 };
      const sha = await ghPut(c, d, remote?.sha, `Update member register (${active().filter((w) => w.union === "Yes").length} members) ${today()}`);
      state.baseSha = sha; state.dirty = false; persist();
      banner(""); toast("Saved to GitHub."); renderSaveState();
    } catch (e) {
      toast("Save failed: " + e.message);
      banner(`Saving to GitHub failed: ${esc(e.message)}. Your changes are still kept in this browser. Check <b>Settings</b>, or use <b>Download data</b>.`);
    } finally { btn.disabled = false; btn.textContent = "Save to GitHub"; }
  }
  function download(name, text, type) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  function downloadData() {
    const d = state.data;
    d.meta = { ...d.meta, lastSaved: today() };
    download("members.json", JSON.stringify(d, null, 1) + "\n", "application/json");
    toast("Downloaded members.json. Upload it to the data folder of the repository to publish it.");
  }

  /* ---------- export ---------- */
  const EXPORT_COLS = [["Worker ID", "id"], ["Name", "name"], ["Department", "department"], ["Sub-department", "subDepartment"], ["Position", "position"], ["Level", "level"], ["Nationality", "nationality"], ["Local / Foreign", "localForeign"], ["Hire Date", "hireDate"], ["Years of Service", "years"], ["Union Member", "union"], ["Employment Type", "employmentType"], ["Status", "status"], ["Date Left", "leftDate"], ["Notes", "notes"]];
  const exportRows = () => filtered().map((w) => EXPORT_COLS.map(([, k]) => (k === "years" ? years(w) : w[k] ?? "")));
  function toCSV(head, rows) {
    const cell = (v) => { v = String(v ?? ""); return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
    return "﻿" + [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
  }
  function exportCSV() { download(`sbwu-workers-${today()}.csv`, toCSV(EXPORT_COLS.map((c) => c[0]), exportRows()), "text/csv"); }
  function exportXLSX() {
    const a = active();
    const yes = a.filter((w) => w.union === "Yes").length;
    const summary = [["SBWU Member Register", ""], ["Exported", today()], ["Active workers", a.length], ["Union members", yes], ["Non-members", a.filter((w) => w.union === "No").length], ["Not recorded", a.filter((w) => w.union === "Not recorded").length], ["Membership rate", a.length ? +(yes / a.length).toFixed(4) : 0]];
    const blob = Xlsx.build([
      { name: "Workers", rows: [EXPORT_COLS.map((c) => c[0]), ...exportRows()] },
      { name: "Summary", rows: summary },
      { name: "Activity log", rows: [["When", "Action", "Worker ID", "Name", "Department", "Detail"], ...state.data.log.map((e) => [e.at.replace("T", " ").slice(0, 16), (ACTION_LABEL[e.action] || [e.action])[0], e.id, e.name, e.department || "", e.detail || ""])] },
    ]);
    const a2 = document.createElement("a"); a2.href = URL.createObjectURL(blob); a2.download = `sbwu-workers-${today()}.xlsx`; document.body.appendChild(a2); a2.click();
    setTimeout(() => { URL.revokeObjectURL(a2.href); a2.remove(); }, 500);
  }
  function exportLogCSV() {
    download(`sbwu-activity-${today()}.csv`, toCSV(["When", "Action", "Worker ID", "Name", "Department", "Detail"], state.data.log.map((e) => [e.at, (ACTION_LABEL[e.action] || [e.action])[0], e.id, e.name, e.department || "", e.detail || ""])), "text/csv");
  }

  /* Minimal dependency-free .xlsx writer (stored zip, inline strings). */
  const Xlsx = (() => {
    const enc = new TextEncoder();
    const crcTable = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
    const crc32 = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = crcTable[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
    const x = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
    const colName = (i) => { let s = ""; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
    function sheetXml(rows) {
      const widths = []; rows.forEach((r) => r.forEach((v, i) => { widths[i] = Math.min(60, Math.max(widths[i] || 8, String(v ?? "").length + 2)); }));
      const cols = widths.length ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>` : "";
      const body = rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => {
        const ref = colName(ci) + (ri + 1), st = ri === 0 ? ' s="1"' : "";
        if (typeof v === "number" && isFinite(v)) return `<c r="${ref}"${st}><v>${v}</v></c>`;
        if (v === "" || v == null) return "";
        return `<c r="${ref}" t="inlineStr"${st}><is><t xml:space="preserve">${x(v)}</t></is></c>`;
      }).join("")}</row>`).join("");
      return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>${cols}<sheetData>${body}</sheetData></worksheet>`;
    }
    function zip(files) {
      const parts = [], central = []; let off = 0;
      files.forEach(({ name, data }) => {
        const nb = enc.encode(name), crc = crc32(data);
        const h = new DataView(new ArrayBuffer(30));
        h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
        h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, nb.length, true);
        parts.push(new Uint8Array(h.buffer), nb, data);
        const c = new DataView(new ArrayBuffer(46));
        c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
        c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, nb.length, true); c.setUint32(42, off, true);
        central.push(new Uint8Array(c.buffer), nb);
        off += 30 + nb.length + data.length;
      });
      const csize = central.reduce((n, p) => n + p.length, 0);
      const e = new DataView(new ArrayBuffer(22));
      e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, csize, true); e.setUint32(16, off, true);
      return new Blob([...parts, ...central, new Uint8Array(e.buffer)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    }
    function build(sheets) {
      const f = (name, s) => ({ name, data: enc.encode(s) });
      const files = [
        f("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`),
        f("_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
        f("xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${x(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`),
        f("xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`),
        f("xl/styles.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`),
        ...sheets.map((s, i) => f(`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s.rows))),
      ];
      return zip(files);
    }
    return { build };
  })();

  /* ---------- settings ---------- */
  function openSettings(msg = "") {
    const c = gh(), f = $("#frmSettings");
    ["owner", "repo", "branch", "path", "token"].forEach((k) => { f.elements[k].value = c[k] || ""; });
    $("#setMsg").textContent = msg; $("#setMsg").className = "small";
    $("#dlgSettings").showModal();
  }
  function readSettingsForm() {
    const f = $("#frmSettings"), v = {};
    ["owner", "repo", "branch", "path", "token"].forEach((k) => { v[k] = f.elements[k].value.trim(); });
    return v;
  }
  async function testConnection() {
    const v = readSettingsForm(), m = $("#setMsg");
    if (!v.token) { m.textContent = "Paste a token first."; return; }
    m.textContent = "Checking…";
    try {
      const res = await ghGet(v);
      m.textContent = res ? `Connected. Found ${res.data.workers?.length ?? 0} workers in ${v.path}.` : `Connected to ${v.owner}/${v.repo}, but there is no file at ${v.path} yet. Saving will create it.`;
      m.className = "small up";
    } catch (e) { m.textContent = e.message + " Check the owner, repository name and the token's permissions."; m.className = "small down"; }
  }

  /* ---------- events ---------- */
  function bind() {
    $$(".tab").forEach((t) => t.addEventListener("click", () => showTab(t.dataset.tab)));
    ["#q"].forEach((s) => $(s).addEventListener("input", renderTable));
    ["#fDept", "#fLevel", "#fLF", "#fUnion", "#fType", "#fStatus"].forEach((s) => $(s).addEventListener("change", renderTable));
    $("#btnClear").addEventListener("click", () => { $("#q").value = ""; ["#fDept", "#fLevel", "#fLF", "#fUnion", "#fType"].forEach((s) => ($(s).value = "")); $("#fStatus").value = "Active"; renderTable(); });
    $$("#tbl th[data-sort]").forEach((th) => th.addEventListener("click", () => { const k = th.dataset.sort; sort = { key: k, desc: sort.key === k ? !sort.desc : false }; renderTable(); }));
    $("#tbl tbody").addEventListener("change", (e) => {
      if (!e.target.classList.contains("member")) return;
      const id = e.target.closest("tr").dataset.id;
      const w = state.data.workers.find((x) => x.id === id);
      if (w) setUnion(w, e.target.checked);
    });
    $("#tbl tbody").addEventListener("click", (e) => {
      if (!e.target.classList.contains("edit")) return;
      const w = state.data.workers.find((x) => x.id === e.target.closest("tr").dataset.id);
      if (w) openWorker(w);
    });
    document.addEventListener("click", (e) => {
      const tr = e.target.closest(".bars tr.click"); if (!tr) return;
      const map = { department: "#fDept", level: "#fLevel", localForeign: "#fLF" };
      const sel = map[tr.dataset.field]; if (!sel) return;
      $("#btnClear").click(); $(sel).value = tr.dataset.val; showTab("workers"); renderTable();
    });
    $("#btnAdd").addEventListener("click", () => openWorker(null));
    $("#frmWorker").addEventListener("submit", saveWorker);
    $("#btnCancel").addEventListener("click", () => $("#dlgWorker").close());
    $("#btnLeaver").addEventListener("click", markLeaver);
    $("#btnDelete").addEventListener("click", deleteWorker);
    $("#btnSave").addEventListener("click", saveToGitHub);
    $("#btnDownload").addEventListener("click", downloadData);
    $("#btnCSV").addEventListener("click", exportCSV);
    $("#btnXLSX").addEventListener("click", exportXLSX);
    $("#btnLogCSV").addEventListener("click", exportLogCSV);
    $("#btnSettings").addEventListener("click", () => openSettings());
    $("#btnSetCancel").addEventListener("click", () => $("#dlgSettings").close());
    $("#btnTest").addEventListener("click", testConnection);
    $("#btnForget").addEventListener("click", () => { const c = gh(); c.token = ""; setGh(c); $("#frmSettings").elements.token.value = ""; $("#setMsg").textContent = "Token removed from this browser."; });
    $("#frmSettings").addEventListener("submit", async (e) => {
      e.preventDefault(); const v = readSettingsForm(); setGh(v); $("#dlgSettings").close(); toast("Settings saved in this browser.");
      if (v.token && !state.dirty) await load();
    });
    $("#btnLoadFile").addEventListener("click", () => $("#fileInput").click());
    $("#fileInput").addEventListener("change", async (e) => {
      const file = e.target.files[0]; if (!file) return;
      try {
        const d = validate(JSON.parse(await file.text()));
        if (state.dirty && !window.confirm("Replace the unsaved changes in this browser with this file?")) return;
        state = { data: d, baseSha: state.baseSha, dirty: true }; persist(); banner(""); $("#dlgSettings").close(); renderAll();
        toast(`Opened ${file.name}: ${d.workers.length} workers.`);
      } catch (err) { $("#setMsg").textContent = "Could not open that file: " + err.message; }
      e.target.value = "";
    });
  }
  function showTab(name) {
    $$(".tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === name));
    $$(".panel").forEach((p) => p.classList.toggle("hidden", p.id !== `tab-${name}`));
  }

  bind();
  load();
})();
