/* SBWU Member Register: single-page app, no build step, no server.
   Data lives in data/members.json in the GitHub repo. Edits are kept in this browser's
   localStorage until saved to GitHub (or downloaded). The GitHub token is stored only
   in localStorage of this browser and never written into any file. */
(() => {
  "use strict";

  const LS_DATA = "sbwu.data.v1";      // working copy {data, baseSha, dirty}
  const LS_GH = "sbwu.github.v1";      // {owner, repo, branch, path, token}
  const LS_TAB = "sbwu.tab.v1";        // last open tab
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
    return migrate(d);
  }
  async function load() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(LS_DATA) || "null"); } catch {}
    if (saved && saved.dirty && saved.data) {
      state = saved; validate(state.data);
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
        state = saved; validate(state.data);
        banner(`Showing the copy saved in this browser. The live file could not be loaded: ${esc(e.message)}`);
        return renderAll();
      }
      banner(`Could not load the register: ${esc(e.message)}<br>Open <b>Settings</b> to add your GitHub token (needed if the repository is private or the page was opened from your computer), or use <b>Open a data file…</b>.`);
      state = { data: { meta: {}, workers: [], log: [] }, baseSha: null, dirty: false };
      renderAll();
    }
  }

  /* ---------- gender best guess from names (always shown as a guess until you confirm it) ---------- */
  const GN_F = new Set("ABHIRAMI ABIGAIL ADITI AFIFA AFREEN AFSEEDHA AGATHA AIMEE AISHATH AJLA AMBILI AMINATH ANN ANZHELA ASIMA ATHFA AYLA AZHOORA AZLIFA BAGAEVA BEGUM BERNADETTE CHRISTINA DEMA DIASTIWI DIMALSHA EGIDIA EMMANUELLE FALULA FATEMA FATHIMATH FATHMATH FATIMA GEETA HAIFA HANEEN HIBA HIRUNI IKA INDIRA IRINA JANEROSE JENNIFER JOHANNA KATRINA KHATUN KHOIRIYAH KUMARI LAILA LAMYA LEAH LENORA LIUBOV MAHARANI MAMTA MANAAL MANISHA MARICEL MARIE MARIYAM MARY MEILING MELISHA MONIKA NADIRA NAFHA NAIFA NASIHA NAVODYA NEHA NICOLE NIKOLAEVA NINGRUM NONGNAPAS NUHA NURHAYATI PHANITA PRATAMI PRIMAYANTHI PRIYA QOTIMAH RAHIMA RAHMANIA RASHMI RAUDHA RIFDHA RISHDHA ROSE RUNGNAPA SAFITRI SAHIBA SAJITHA SANKETIKA SANUSHA SARITA SHAZRA SHIFAH SHIFNA SHIRIN SHRUTI SITI SONIA SRIJANA SULTANA SULTHANA SUSAN THANUJA THASNEEM USWA VIPINA WANJIKU WASANA WIFRAYANTI YESSIRKEPOVA YUDEN ZAINA ZAKIA ZHULDYZ ZHULDYZAY ZULAIKHA".split(" "));
  const GN_M = new Set("ABDIN ABDUL ABDULLA ABDULLAH ABOOBAKURU ABRAHAM ABU ADAM ADEL AFFAN AFLAH AFROJ AHAMED AHMAD AHMED AHSAN AIMAN AJITH AKASH AKBOR AKIRA AKRAM ALAM ALAMGIR ALEX ALEXANDRU ALI AMIN AMIR AMIT AMRIT ANAS ANKUSH ANSARI ANURAG ANWAR ARAFAATH ARIF ARSAD ARUN ARUNKUMAR ARVIND ASFAAM ASFAN ASHRAF ASHUTOSH ASIF ASITH ASLAM ATHFAL ATHIF ATHULA AYATHULLAH AZAD AZIZUL BABU BAGUS BAHADUR BASKAR BENEDICT BIJOY BILLAL BOQIAN BUDDIKA BUNYAAMEEN BUSTOMI CHAMINDA CHAMITH CHANAKA CHANDRA CHARAN CHARLES CHATHURANGA CHETHAN CHINTHAKA CHIRANJEEVI CHRISTIAN CHRISTOPHE CLAUDE CLIFFORD CRISPEN DALE DANUSHKA DARSHAN DAS DELAN DERAL DHANUSHKA DHARMARAJ DHARMENDRA DIDAR DIDI DILANTHA DILHAN DILSHAN DILUKSHAN DIPAK DURGESH ELAYARAJA EMDADUL ENAMUL FAHEEM FAHUD FAHUDU FAHUMY FAREED FARHAD FARHADUR FARIS FAROOQ FARUK FATHIH FAUSTO FAZLOON FRANKLIN GADIR GAFOOR GAMINI GAYASUDDIN GODWIN GOPINATH GOURANGA GOURANGO GOUTAM GRANT GUDDU GURUNG HAAROON HABIBUR HAFIZ HAIKAL HAIMIN HAKEEM HALEEM HAMDHAAN HAMDHOON HAMEED HAMEEDH HAMEEL HANEEF HAQ HARIS HARMAN HARUN HASAN HASINTHA HASSAN HAZRAT HENRY HIRDESH HIROSHI HITESH HOSAIN HOSEN HOSSAIN HOSSAN HUMAYUN HUSAIN HUSEN HUSHAM HUSSAIN IBRAHIM IDHUREES IDRIS IMAAD IMRAN IMTIYAZ IMYADH INAN IRSHAD IRUSHAD ISHAG ISLAM ISMAIL JABIR JAGATH JAGDEEP JAHANGIR JAHIRUL JAKIR JALEEL JAMAAL JAMEEL JANAKA JAZLAAN JEEVAN JILAAU JOHN JOSE JOYNAL JUSTIN JUWEL KABIR KALEGANESHVARAN KALUM KAMAL KANAGARAJ KAREEM KARTHIGEYAN KARTHIKEYAN KAWSAR KELLY KHALEEL KHALID KHALIL KHAN KHATHIM KHAYRUL KULITHA KUMAR KUMARA KURNIAWAN LAHIRU LAKMAL LAKSHAN LAKSHMAN LAL LATHEEF LESLIE LIANGLIANG LINTO MADHAVAN MADHUSANKA MADUSANKA MADUSHAN MADUSHANKA MAHADEB MAHESH MAHIR MAHIUDDIN MAHMUD MAJEED MAJID MAJUDEE MAKSHUD MALIK MALITH MAMUN MANOHAR MANOJ MARCEL MARUF MASUD MATTHEW MAURICE MAUROOF MD MENHAZ MIA MIAH MIFRAZ MIGDHAADH MILHAM MIQDAD MIRAJ MIRAZ MOHAMAMD MOHAMED MOHAMMAD MOHAMMED MOHAN MOHANRAJ MOHI MONIR MONU MOOSA MOSA MOYNAL MUHAIMIN MUHAMMAD MUKUL MULAZ MURAD MURUGESAN NAAIL NAAJIH NAASIH NABEEL NADEEM NADIM NAEEM NAIR NAJAATH NALINDA NARAYAN NARENDER NASEER NASEETH NASHEED NASHID NASIM NASIR NASOOR NASWATH NAZIM NAZMUL NAZRUL NEROJAN NEWTON NIHAD NIMAL NIRRANJAN NISHANTHA NITESH NITHIN NIZAM NIZAR NURUL NUWAN PAWAN PEZAN POLASH PRABATH PRABHAKARAN PRADEEP PRAKASH PRAKASHRAJ PRANTUS PRASAD PRASANNA PRASHANT PRATAP PRAVEJ PRIYANTHA PUBUDU PUTRA RAAIDH RABBI RABEEU RAFEEU RAFIKUL RAFIQUL RAHEEM RAHMAN RAJ RAJA RAJAN RAJEEV RAJENDRAN RAJESH RAJKUMAR RAKESH RAMESH RANA RASEL RASHEED RAUSHAN RAVI RAZZAG RAZZAK REGAN REGI REGIUS REJIN REJITH RICKY RIFSHAN RILWAN RIPON RIZA RIZAL ROBIUL ROFIQUL RUBEL RUDRESH RUSSELRAJ SADIQ SAEED SAFIQUL SAHAJALAL SAHIN SAIFUL SAIYAD SAJAN SAJEED SAJIB SAJID SAJIDU SAJIN SALEEM SALIM SALMAN SAMIR SAMOON SAMPATH SAMSUDDIN SANDEEP SANJAI SANJAYA SANJEEVA SANTHAKUMAR SATHEESH SELIM SELVARAJ SENAKA SHAALAN SHAFEEG SHAFEEQ SHAFEEU SHAFFAF SHAFIKUL SHAFIU SHAHE SHAHEER SHAHID SHAHJAHAN SHAIBAAN SHAIN SHAJIB SHAKOOR SHAMHEEZ SHAMIU SHANMUGHAN SHANTHA SHAREEF SHARIF SHERWIN SHIRFAAN SHOHEL SHOPON SHUJAAU SHYAM SHYAMAL SIDDHANT SINAN SINGH SIVANESHVARAN SIYAM SOHEL SOURAB SRIDHAR STEFANO SUBRATA SUJAN SUJIT SUJON SUMAN SUMITH SUMON SUNIL SUPUN SURAJ SURESH SURUZ SYAMSUL TANVIR TAPAS THALAAL THANGAPANDI THAPA THOHA UDDIN UJJAL ULLAH UTTAM UZZAL VARINDER VELMURUGAN VENKATESAN VIJAY VIMUKTHI VINODKUMAR XIAOJUN YASIR YOGESH YOOSUF ZAFIR ZAFRUDDIN ZAHEEN ZAHIR ZIYAN".split(" "));
  const GN_SURN = new Set("ALAM ANSARI CHANDRA DAS DIDI GURUNG HOSAIN HOSEN HOSSAIN HOSSAN ISLAM KHAN KUMAR MIA MIAH NAIR RAHMAN RANA SHARMA SINGH THAPA UDDIN".split(" "));
  function guessGender(name, nat) {
    const toks = String(name || "").toUpperCase().split(/[\s.]+/).filter(Boolean);
    if (!toks.length) return "";
    if (toks[0] === "IDA" && toks[1] === "BAGUS") return "Male";
    const f = toks.filter((t) => GN_F.has(t)), m = toks.filter((t) => GN_M.has(t));
    if (f.length && !m.length) return "Female";
    if (m.length && !f.length) {
      // Maldivian names often end with the father's name, so an unknown first name is not safe to call male
      if (/^MALDIV/i.test(nat || "") && !GN_M.has(toks[0])) return "";
      if (!GN_M.has(toks[0]) && m.every((t) => GN_SURN.has(t))) return "";
      return "Male";
    }
    if (f.length && m.length) {
      if (GN_F.has(toks[0])) return "Female";
      if (GN_M.has(toks[0])) return "Male";
    }
    return "";
  }
  /* fill in fields added after the first version of the data file */
  function migrate(d) {
    d.workers.forEach((w) => {
      if (w.gender === undefined) { w.gender = guessGender(w.name, w.nationality); w.genderSource = w.gender ? "guess" : ""; }
      if (!w.petition || typeof w.petition !== "object") w.petition = { contacted: false, signature: "" };
    });
    return d;
  }

  /* ---------- helpers ---------- */
  function years(w) {
    if (!w.hireDate) return "";
    const end = w.status === "Left" && w.leftDate ? new Date(w.leftDate) : new Date();
    const y = (end - new Date(w.hireDate)) / (365.2425 * 864e5);
    return y >= 0 ? Math.floor(y) : "";
  }
  const active = () => state.data.workers.filter((w) => w.status !== "Left");
  const byId = (id) => state.data.workers.find((x) => x.id === id);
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
  function fillSelect(sel, options, keepDefault = "") {
    const el = $(sel), cur = el.dataset.init ? el.value : keepDefault;
    el.innerHTML = options.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join("");
    el.value = options.some(([v]) => v === cur) ? cur : options[0][0];
    el.dataset.init = "1";
  }
  const opts = (all, values) => [["", all], ...values.map((v) => [v, v])];
  const pet = (w) => (w.petition ||= { contacted: false, signature: "" });
  function petState(w) {
    const p = pet(w);
    return p.signature === "Signed" ? "signed" : p.signature === "Declined" ? "declined" : p.contacted ? "waiting" : "todo";
  }
  const SIGN_LABEL = { Signed: "Signed", Declined: "Didn't sign", "": "Not yet" };
  const genderLabel = (w) => (w.gender ? w.gender + (w.genderSource === "guess" ? " (guess)" : "") : "Not set");

  /* ---------- rendering ---------- */
  function renderAll() {
    fillFilters();
    fillPetFilters();
    renderDashboard();
    renderTable();
    renderPetition();
    renderLog();
    renderSaveState();
  }
  function renderSaveState() {
    const el = $("#saveState");
    if (!state.data) return;
    if (state.dirty) { el.textContent = "Unsaved changes"; el.className = "pill dirty"; }
    else { el.textContent = "Saved" + (state.data.meta?.lastSaved ? " " + state.data.meta.lastSaved : ""); el.className = "pill ok"; }
    $("#btnSave").classList.toggle("attention", !!state.dirty);
  }
  function banner(html) { const b = $("#banner"); b.innerHTML = html; b.classList.toggle("hidden", !html); }
  let toastT;
  function toast(msg) { const t = $("#toast"); t.textContent = msg; t.classList.remove("hidden"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.add("hidden"), 3500); }

  function kpi(label, value, sub = "") { return `<div class="kpi"><div class="l">${esc(label)}</div><div class="v">${esc(value)}</div><div class="s">${sub}</div></div>`; }

  function breakdown(rows, field, opts = {}) {
    const groups = {};
    rows.forEach((w) => { const k = w[field] || "(blank)"; (groups[k] ||= []).push(w); });
    const list = Object.entries(groups).map(([k, ws]) => ({
      k, n: ws.length, yes: ws.filter((w) => w.union === "Yes").length,
      no: ws.filter((w) => w.union === "No").length, nr: ws.filter((w) => w.union === "Not recorded").length,
    })).sort((a, b) => b.yes - a.yes || b.n - a.n);
    return `<div class="blist">${list.map((g) =>
      `<button class="brow" ${opts.click ? `data-field="${esc(field)}" data-val="${esc(g.k)}"` : "disabled"}>
        <span class="bname">${esc(g.k)}</span><span class="bnum"><b>${g.yes}</b> of ${g.n} · ${pct(g.yes, g.n)}</span>
        <span class="bar"><span style="width:${g.n ? (100 * g.yes / g.n) : 0}%"></span></span>
        <span class="bsub">${g.no} non-member${g.no === 1 ? "" : "s"}${g.nr ? `, ${g.nr} not recorded` : ""}</span></button>`).join("")}</div>`;
  }

  function movementHtml() {
    const log = state.data.log;
    const months = {};
    log.forEach((e) => {
      const d = memberDelta(e);
      if (!d && e.action !== "joiner" && e.action !== "leaver") return;
      const r = (months[e.at.slice(0, 7)] ||= { join: 0, quit: 0, hire: 0, leave: 0 });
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
    let html = `<p>Last 7 days: ${s7.j} gained, ${s7.q} lost, net ${net(s7)}.<br>Last 30 days: ${s30.j} gained, ${s30.q} lost, net ${net(s30)}.</p>`;
    if (!keys.length) return html + `<p class="muted small">No changes recorded yet. Ticking or unticking a worker's Member box is logged here. A member who leaves the job counts as leaving the union.</p>`;
    html += `<table class="mini"><thead><tr><th>Month</th><th>Gained</th><th>Lost</th><th>Net</th><th>New staff</th><th>Leavers</th></tr></thead><tbody>`;
    keys.forEach((k) => { const r = months[k], n = r.join - r.quit; html += `<tr><td>${k}</td><td>${r.join}</td><td>${r.quit}</td><td class="${n > 0 ? "up" : n < 0 ? "down" : ""}">${n > 0 ? "+" : ""}${n}</td><td>${r.hire}</td><td>${r.leave}</td></tr>`; });
    return html + `</tbody></table>`;
  }

  /* petition totals for a set of workers */
  function petTotals(rows) {
    const t = { n: rows.length, signed: 0, declined: 0, waiting: 0, todo: 0, contacted: 0 };
    rows.forEach((w) => { t[petState(w)]++; if (pet(w).contacted) t.contacted++; });
    return t;
  }
  function stackBar(t) {
    const seg = (k, cls) => (t[k] && t.n ? `<span class="${cls}" style="width:${100 * t[k] / t.n}%"></span>` : "");
    return `<div class="stack" role="img" aria-label="${t.signed} signed, ${t.declined} did not sign, ${t.waiting} contacted and waiting, ${t.todo} still to contact">${seg("signed", "s-signed")}${seg("declined", "s-declined")}${seg("waiting", "s-contacted")}${seg("todo", "s-todo")}</div>`;
  }
  function petSummaryHtml(t, who) {
    return `<div class="psum">
      <div class="headline"><span class="big">${t.signed}</span><span class="of">of ${t.n} ${esc(who)} signed · ${pct(t.signed, t.n)}</span></div>
      ${stackBar(t)}
      <div class="pstats">
        <div class="pstat signed"><b>${t.signed}</b><span>Signed</span></div>
        <div class="pstat contacted"><b>${t.contacted}</b><span>Contacted</span></div>
        <div class="pstat declined"><b>${t.declined}</b><span>Didn't sign</span></div>
        <div class="pstat todo"><b>${t.todo}</b><span>Still to contact</span></div>
      </div>
      <p class="muted small" style="margin:8px 0 0">${t.n - t.signed - t.declined} still to sign, of whom ${t.waiting} contacted and waiting.</p></div>`;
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
      kpi("Rate, permanent", pct(permYes, perm.length), `${permYes} of ${perm.length}`) +
      kpi("Rate, local staff", pct(localYes, local.length), `${localYes} of ${local.length}`);
    renderDashPetition();
    $("#movement").innerHTML = movementHtml();
    $("#byLF").innerHTML = breakdown(a, "localForeign", { click: true });
    $("#byLevel").innerHTML = breakdown(a, "level", { click: true });
    $("#byDept").innerHTML = breakdown(a, "department", { click: true });
  }
  function renderDashPetition() {
    const men = active().filter((w) => w.gender === "Male");
    const unset = active().filter((w) => !w.gender).length;
    $("#dashPetition").innerHTML = petSummaryHtml(petTotals(men), "active men") +
      (unset ? `<p class="small" style="margin:6px 0 0">${unset} active worker${unset === 1 ? " has" : "s have"} no gender set and are not counted. Set them in the Petition tab.</p>` : "");
  }

  /* ---------- workers list ---------- */
  function fillFilters() {
    fillSelect("#fDept", opts("All departments", uniq("department")));
    fillSelect("#fLevel", opts("All levels", uniq("level")));
    fillSelect("#fLF", opts("Local and foreign", uniq("localForeign")));
    fillSelect("#fNat", opts("All nationalities", uniq("nationality")));
    fillSelect("#fType", opts("Permanent and casual", uniq("employmentType")));
    fillSelect("#fUnion", [["", "Members and non-members"], ["Yes", "Members"], ["No", "Non-members"], ["Not recorded", "Not recorded"]]);
    fillSelect("#fGender", [["", "Men and women"], ["Male", "Male"], ["Female", "Female"], ["unset", "Not set"]]);
    fillSelect("#fStatus", [["Active", "Active only"], ["Left", "Leavers only"], ["all", "Active and leavers"]], "Active");
    [["#dlDept", "department"], ["#dlSub", "subDepartment"], ["#dlPos", "position"], ["#dlLevel", "level"], ["#dlNat", "nationality"]]
      .forEach(([id, f]) => { $(id).innerHTML = uniq(f).map((v) => `<option value="${esc(v)}">`).join(""); });
  }
  const W_SELECTS = { "#fDept": "department", "#fLevel": "level", "#fLF": "localForeign", "#fNat": "nationality", "#fType": "employmentType", "#fUnion": "union" };
  function filtered() {
    const q = $("#q").value.trim().toLowerCase();
    const st = $("#fStatus").value, g = $("#fGender").value;
    const f = Object.entries(W_SELECTS).map(([s, k]) => [k, $(s).value]).filter(([, v]) => v);
    let rows = state.data.workers.filter((w) => {
      if (st === "Active" && w.status === "Left") return false;
      if (st === "Left" && w.status !== "Left") return false;
      for (const [k, v] of f) if (w[k] !== v) return false;
      if (g && (g === "unset" ? w.gender : w.gender !== g)) return false;
      if (q && !`${w.id} ${w.name} ${w.position} ${w.department} ${w.subDepartment} ${w.nationality}`.toLowerCase().includes(q)) return false;
      return true;
    });
    const k = sort.key;
    const val = (w) => (k === "years" ? Number(years(w)) || 0 : k === "id" ? (isNaN(+w.id) ? w.id : +w.id) : k === "union" ? ({ Yes: 2, "Not recorded": 1 }[w.union] || 0) : String(w[k] ?? ""));
    rows.sort((a, b) => { const x = val(a), y = val(b); const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y)); return (sort.desc ? -c : c) || a.name.localeCompare(b.name); });
    return rows;
  }
  function countFilters(selects, defaults = {}) {
    return selects.filter((s) => $(s).value !== (defaults[s] ?? "")).length;
  }
  function setBadge(sel, n) { const b = $(sel); b.textContent = n; b.classList.toggle("hidden", !n); }

  function wRow(w) {
    const y = years(w);
    return `<div class="lrow wgrid ${w.status === "Left" ? "left" : ""}" data-id="${esc(w.id)}">
      <label class="tick"><input type="checkbox" class="member" ${w.union === "Yes" ? "checked" : ""} ${w.status === "Left" ? "disabled" : ""} aria-label="Union member: ${esc(w.name)}"><span class="tbox"></span><span>Member</span></label>
      <div class="who"><div class="name">${esc(w.name)}</div><div class="sub">#${esc(w.id)}${w.position ? " · " + esc(w.position) : ""}</div>${w.union === "Not recorded" ? '<div class="nr">Membership not recorded</div>' : ""}</div>
      <div class="dept"><span class="d">${esc(w.department)}</span>${w.level ? ` <span class="sub">· ${esc(w.level)}</span>` : ""}</div>
      <div class="meta sub">${esc(w.nationality)} · ${esc(w.localForeign)} · ${esc(w.employmentType)}${w.gender ? " · " + esc(genderLabel(w)) : ""}<br>Hired ${esc(w.hireDate || "–")}${y !== "" ? ` · ${y} yr${y === 1 ? "" : "s"}` : ""}${w.status === "Left" ? ` · Left ${esc(w.leftDate)}` : ""}</div>
      <button class="edit">Edit</button></div>`;
  }
  function renderTable() {
    const rows = filtered();
    renderCount(rows);
    setBadge("#wFCount", countFilters([...Object.keys(W_SELECTS), "#fGender", "#fStatus"], { "#fStatus": "Active" }));
    const head = `<div class="lhead wgrid"><span data-sort="union">Member</span><span data-sort="name">Name</span><span data-sort="department">Department</span><span data-sort="hireDate">Details</span><span></span></div>`;
    const LIMIT = 400;
    $("#wList").innerHTML = head + (rows.length ? rows.slice(0, renderLimit.w || LIMIT).map(wRow).join("") +
      (rows.length > (renderLimit.w || LIMIT) ? `<div class="empty"><button class="ghost" id="wMore">Show all ${rows.length}</button></div>` : "")
      : `<div class="empty">No workers match these filters.</div>`);
    $$("#wList .lhead [data-sort]").forEach((s) => { s.classList.toggle("sorted", s.dataset.sort === sort.key); s.classList.toggle("desc", s.dataset.sort === sort.key && sort.desc); });
  }
  const renderLimit = { w: 0 };
  function renderCount(rows = filtered()) {
    const yes = rows.filter((w) => w.union === "Yes").length;
    $("#count").textContent = `${rows.length} worker${rows.length === 1 ? "" : "s"}, ${yes} member${yes === 1 ? "" : "s"} (${pct(yes, rows.length)})`;
  }

  /* ---------- petition ---------- */
  const P_SELECTS = { "#pDept": "department", "#pMember": "union", "#pPos": "position", "#pLevel": "level", "#pNat": "nationality", "#pLF": "localForeign", "#pType": "employmentType" };
  let pQuick = "all";
  const collapsed = new Set();
  function fillPetFilters() {
    const a = active();
    fillSelect("#pGender", [["", "Men and women"], ["Male", "Men"], ["Female", "Women"], ["unset", "Gender not set"], ["guess", "Gender is a guess"]], "Male");
    fillSelect("#pDept", opts("All departments", uniq("department", a)));
    fillSelect("#pDeptQuick", opts("All departments", uniq("department", a)));
    $("#pDeptQuick").value = $("#pDept").value;
    fillSelect("#pContact", [["", "Contacted or not"], ["yes", "Contacted"], ["no", "Not contacted yet"]]);
    fillSelect("#pSign", [["", "Any signature status"], ["Signed", "Signed"], ["Declined", "Didn't sign"], ["none", "Not yet"]]);
    fillSelect("#pMember", [["", "Members and non-members"], ["Yes", "Members"], ["No", "Non-members"], ["Not recorded", "Not recorded"]]);
    fillSelect("#pPos", opts("All positions", uniq("position", a)));
    fillSelect("#pLevel", opts("All levels", uniq("level", a)));
    fillSelect("#pNat", opts("All nationalities", uniq("nationality", a)));
    fillSelect("#pLF", opts("Local and foreign", uniq("localForeign", a)));
    fillSelect("#pType", opts("Permanent and casual", uniq("employmentType", a)));
  }
  /* statusToo=false gives the base set for the summary (ignores contact/signature filters) */
  function pFiltered(statusToo = true) {
    const q = $("#pq").value.trim().toLowerCase();
    const g = $("#pGender").value, c = $("#pContact").value, s = $("#pSign").value;
    const f = Object.entries(P_SELECTS).map(([sel, k]) => [k, $(sel).value]).filter(([, v]) => v);
    const rows = active().filter((w) => {
      for (const [k, v] of f) if (w[k] !== v) return false;
      if (g === "unset" ? w.gender : g === "guess" ? !(w.gender && w.genderSource === "guess") : g && w.gender !== g) return false;
      if (q && !`${w.id} ${w.name} ${w.position} ${w.department} ${w.nationality}`.toLowerCase().includes(q)) return false;
      if (statusToo) {
        const p = pet(w), st = petState(w);
        if (c === "yes" && !p.contacted) return false;
        if (c === "no" && p.contacted) return false;
        if (s === "none" ? p.signature : s && p.signature !== s) return false;
        if (pQuick !== "all" && st !== pQuick) return false;
      }
      return true;
    });
    const k = $("#pSort").value, order = { todo: 0, waiting: 1, declined: 2, signed: 3 };
    const val = (w) => (k === "todo" ? order[petState(w)] : k === "id" ? (isNaN(+w.id) ? 1e9 : +w.id) : String(w[k] ?? ""));
    rows.sort((a, b) => { const x = val(a), y = val(b); return (typeof x === "number" ? x - y : x.localeCompare(y)) || a.name.localeCompare(b.name); });
    return rows;
  }
  function scopeText() {
    const g = $("#pGender").value;
    const who = { Male: "men", Female: "women", unset: "workers with no gender set", guess: "workers with a guessed gender" }[g] || "workers";
    const d = $("#pDept").value;
    const n = countFilters(Object.keys(P_SELECTS));
    return { who: "active " + who, label: `Active ${who}${d ? " in " + d.toLowerCase() : ""}${n - (d ? 1 : 0) > 0 ? ", with filters" : ""}` };
  }
  function pRow(w, showDept) {
    const p = pet(w), st = petState(w), guess = w.genderSource === "guess" && w.gender;
    return `<div class="prow st-${st}" data-id="${esc(w.id)}">
      <div class="who"><div class="name">${esc(w.name)}${w.union === "Yes" ? '<span class="mbadge">Member</span>' : ""}</div>
        <div class="sub"><span class="dtag">${esc(w.department || "No department")}</span> #${esc(w.id)}${w.position ? " · " + esc(w.position) : ""}</div></div>
      <div class="gsel"><div class="seg ${guess ? "guess" : ""}" role="group" aria-label="Gender">
        <button class="gbtn ${w.gender === "Male" ? "on" : ""}" data-g="Male" aria-pressed="${w.gender === "Male"}" title="Male">M</button><button class="gbtn ${w.gender === "Female" ? "on" : ""}" data-g="Female" aria-pressed="${w.gender === "Female"}" title="Female">F</button></div>
        ${guess ? '<span class="glabel">guess</span>' : !w.gender ? '<span class="glabel unset">not set</span>' : ""}</div>
      <div class="checks">
        <button class="chk contact ${p.contacted ? "on" : ""}" data-act="contacted" aria-pressed="${!!p.contacted}">Contacted</button>
        <button class="chk signed ${p.signature === "Signed" ? "on" : ""}" data-act="Signed" aria-pressed="${p.signature === "Signed"}">Signed</button>
        <button class="chk declined ${p.signature === "Declined" ? "on" : ""}" data-act="Declined" aria-pressed="${p.signature === "Declined"}">Didn't sign</button>
      </div></div>`;
  }
  function groupHead(dept, base) {
    const t = petTotals(base.filter((w) => w.department === dept));
    return `<span class="gname">${esc(dept)}</span><span class="gstat">${t.signed}/${t.n} signed · ${t.contacted} contacted</span>${stackBar(t)}`;
  }
  function renderPetSummary(base = pFiltered(false)) {
    const sc = scopeText();
    $("#pScope").textContent = sc.label;
    $("#pSummary").innerHTML = petSummaryHtml(petTotals(base), sc.who);
  }
  function renderPetition() {
    const base = pFiltered(false), rows = pFiltered(true);
    renderPetSummary(base);
    setBadge("#pFCount", countFilters([...Object.keys(P_SELECTS), "#pContact", "#pSign", "#pGender"], { "#pGender": "Male" }));
    $("#pDeptQuick").value = $("#pDept").value;
    $$("#pQuick .chip").forEach((c) => c.classList.toggle("on", c.dataset.quick === pQuick));
    const unset = active().filter((w) => !w.gender).length, g = $("#pGender").value;
    const n = $("#pNotice");
    if (unset && g === "Male") { n.innerHTML = `<span>Showing men. ${unset} with no gender set ${unset === 1 ? "is" : "are"} hidden. <b>GUESS</b> means the app guessed from the name: tap M or F to confirm.</span><button class="ghost" id="pShowUnset">Set the ${unset}</button>`; n.classList.remove("hidden"); }
    else n.classList.add("hidden");
    $("#pCount").textContent = `${rows.length} shown`;
    const group = $("#pGroup").checked;
    $("#pCollapse").classList.toggle("hidden", !group);
    if (!rows.length) { $("#pList").innerHTML = `<div class="pflat"><div class="empty">Nobody matches these filters.</div></div>`; return; }
    if (!group) { $("#pList").innerHTML = `<div class="pflat">${rows.map((w) => pRow(w, true)).join("")}</div>`; return; }
    const depts = [...new Set(rows.map((w) => w.department))].sort((a, b) => a.localeCompare(b));
    $("#pList").innerHTML = depts.map((d) => `<details class="pgroup" data-dept="${esc(d)}" ${collapsed.has(d) ? "" : "open"}>
      <summary>${groupHead(d, base)}</summary>${rows.filter((w) => w.department === d).map((w) => pRow(w, false)).join("")}</details>`).join("");
    $("#pCollapse").textContent = depts.every((d) => collapsed.has(d)) ? "Expand all" : "Collapse all";
  }
  /* after one tap: refresh that row, its group header and the totals, keep the list where it is */
  function refreshPetRow(w) {
    const row = $(`#pList .prow[data-id="${CSS.escape(w.id)}"]`);
    if (row) row.outerHTML = pRow(w, !$("#pGroup").checked);
    const base = pFiltered(false);
    renderPetSummary(base);
    const grp = $(`#pList .pgroup[data-dept="${CSS.escape(w.department)}"] > summary`);
    if (grp) grp.innerHTML = groupHead(w.department, base);
    renderDashPetition();
  }
  function petTap(w, act) {
    const p = pet(w), before = `${p.contacted ? "contacted" : "not contacted"}, ${SIGN_LABEL[p.signature || ""].toLowerCase()}`;
    if (act === "contacted") p.contacted = !p.contacted;
    else {
      p.signature = p.signature === act ? "" : act;
      if (p.signature && !p.contacted) p.contacted = true; // you only know the answer after speaking to them
    }
    p.updated = nowStamp();
    const after = `${p.contacted ? "contacted" : "not contacted"}, ${SIGN_LABEL[p.signature || ""].toLowerCase()}`;
    addLog("petition", w, `Petition: ${before} → ${after}`);
    markDirty();
    refreshPetRow(w);
    renderLogSoon();
  }
  function genderTap(w, g) {
    const from = genderLabel(w);
    if (w.gender === g && w.genderSource !== "guess") { w.gender = ""; w.genderSource = ""; }
    else { w.gender = g; w.genderSource = "you"; }
    addLog("edited", w, `Gender: ${from} → ${genderLabel(w)}`);
    markDirty();
    refreshPetRow(w);
    renderLogSoon();
  }

  const ACTION_LABEL = { union_join: ["Joined union", "join"], union_leave: ["Left union", "leave"], joiner: ["New worker", ""], leaver: ["Leaver", "leave"], restored: ["Restored", ""], edited: ["Edited", ""], deleted: ["Record deleted", "leave"], saved: ["Saved", ""], petition: ["Petition", "pet"] };
  const LOG_KIND = { membership: ["union_join", "union_leave"], petition: ["petition"], records: ["joiner", "leaver", "restored", "edited", "deleted"] };
  function renderLog() {
    const k = $("#logFilter").value;
    const log = state.data.log.filter((e) => !k || LOG_KIND[k].includes(e.action)).reverse();
    const shown = log.slice(0, 300);
    $("#log").innerHTML = shown.length ? shown.map((e) => {
      const [label, cls] = ACTION_LABEL[e.action] || [e.action, ""];
      return `<div class="logitem"><time>${esc(new Date(e.at).toLocaleString())}</time><span class="tag ${cls}">${esc(label)}</span><span><b>${esc(e.name)}</b> <span class="muted small">#${esc(e.id)}${e.department ? " · " + esc(e.department) : ""}</span>${e.detail ? "<br><span class='small muted'>" + esc(e.detail) + "</span>" : ""}</span></div>`;
    }).join("") + (log.length > shown.length ? `<p class="muted small">Showing the latest 300 of ${log.length}. Export CSV for the full log.</p>` : "") : `<p class="muted">Nothing recorded yet.</p>`;
  }
  let logT;
  function renderLogSoon() { clearTimeout(logT); logT = setTimeout(renderLog, 400); }

  /* ---------- edits ---------- */
  function setUnion(w, yes) {
    const from = w.union;
    w.union = yes ? "Yes" : "No";
    if (from !== w.union) addLog(yes ? "union_join" : "union_leave", w, `Membership ${from} → ${w.union}`);
    markDirty();
    renderDashboard(); renderLogSoon();
    const el = $(`#wList .lrow[data-id="${CSS.escape(w.id)}"] .nr`); if (el) el.remove();
    renderCount();
  }

  const FIELDS = ["id", "name", "department", "subDepartment", "position", "level", "nationality", "localForeign", "gender", "hireDate", "employmentType", "union", "status", "leftDate", "notes"];
  function openWorker(w) {
    editingId = w ? w.id : null;
    const f = $("#frmWorker");
    const blank = { localForeign: "Local", employmentType: "Permanent", union: "No", status: "Active", hireDate: today(), gender: "" };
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
      if (v.gender) v.genderSource = "you";
      else { v.gender = guessGender(v.name, v.nationality); v.genderSource = v.gender ? "guess" : ""; }
      v.petition = { contacted: false, signature: "" };
      state.data.workers.push(v);
      addLog("joiner", v, `${v.position || ""} ${v.employmentType}`.trim());
      if (v.union === "Yes") addLog("union_join", v, "Joined as a member");
    } else {
      const w = byId(editingId);
      if ((w.gender || "") !== v.gender) v.genderSource = v.gender ? "you" : "";
      const changes = FIELDS.filter((k) => (w[k] ?? "") !== v[k]).filter((k) => !["union", "status", "leftDate"].includes(k)).map((k) => `${k}: ${w[k] || "–"} → ${v[k] || "–"}`);
      if (w.union !== v.union) addLog(v.union === "Yes" ? "union_join" : (w.union === "Yes" ? "union_leave" : "edited"), v, `Membership ${w.union} → ${v.union}`);
      if (w.status !== v.status) addLog(v.status === "Left" ? "leaver" : "restored", v, v.status === "Left" ? `Left ${v.leftDate}` : "Back to active", { wasMember: v.union === "Yes" });
      if (changes.length) addLog("edited", v, changes.join("; "));
      Object.assign(w, v);
    }
    markDirty();
    $("#dlgWorker").close();
    renderAll();
    toast("Saved in this browser. Press Save to GitHub when you are ready.");
  }
  function markLeaver() {
    const w = byId(editingId);
    if (!w) return;
    const d = $("#frmWorker").elements.leftDate.value || today();
    w.status = "Left"; w.leftDate = d;
    addLog("leaver", w, `Left ${d}${w.union === "Yes" ? " (was a union member)" : ""}`, { wasMember: w.union === "Yes" });
    markDirty(); $("#dlgWorker").close(); renderAll();
    toast(`${w.name} marked as a leaver. Find them under Status: Leavers only.`);
  }
  function deleteWorker() {
    const w = byId(editingId);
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
    const btn = $("#btnSave"), lbl = $("#btnSave span"); btn.disabled = true; lbl.textContent = "Saving…";
    try {
      const remote = await ghGet(c);
      if (remote && state.baseSha && remote.sha !== state.baseSha) {
        if (!window.confirm("The file on GitHub changed since you loaded it (perhaps saved from another device). Save anyway and replace it with this version?")) return;
      }
      const d = state.data;
      d.meta = { ...d.meta, lastSaved: today(), version: (Number(d.meta.version) || 0) + 1 };
      const signed = active().filter((w) => pet(w).signature === "Signed").length;
      const sha = await ghPut(c, d, remote?.sha, `Update member register (${active().filter((w) => w.union === "Yes").length} members, ${signed} petition signatures) ${today()}`);
      state.baseSha = sha; state.dirty = false; persist();
      banner(""); toast("Saved to GitHub."); renderSaveState();
    } catch (e) {
      toast("Save failed: " + e.message);
      banner(`Saving to GitHub failed: ${esc(e.message)}. Your changes are still kept in this browser. Check <b>Settings</b> (⋮ menu), or use <b>Download data</b>.`);
    } finally { btn.disabled = false; lbl.textContent = "Save to GitHub"; }
  }
  function download(name, text, type) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  function downloadBlob(name, blob) {
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  function downloadData() {
    const d = state.data;
    d.meta = { ...d.meta, lastSaved: today() };
    download("members.json", JSON.stringify(d, null, 1) + "\n", "application/json");
    toast("Downloaded members.json. Upload it to the data folder of the repository to publish it.");
  }

  /* ---------- export ---------- */
  const EXPORT_COLS = [["Worker ID", "id"], ["Name", "name"], ["Department", "department"], ["Sub-department", "subDepartment"], ["Position", "position"], ["Level", "level"], ["Nationality", "nationality"], ["Local / Foreign", "localForeign"], ["Gender", "genderLabel"], ["Hire Date", "hireDate"], ["Years of Service", "years"], ["Union Member", "union"], ["Employment Type", "employmentType"], ["Status", "status"], ["Date Left", "leftDate"], ["Notes", "notes"]];
  const exportRows = () => filtered().map((w) => EXPORT_COLS.map(([, k]) => (k === "years" ? years(w) : k === "genderLabel" ? genderLabel(w) : w[k] ?? "")));
  function toCSV(head, rows) {
    const cell = (v) => { v = String(v ?? ""); return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
    return "﻿" + [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
  }
  function exportCSV() { download(`sbwu-workers-${today()}.csv`, toCSV(EXPORT_COLS.map((c) => c[0]), exportRows()), "text/csv"); }
  function exportXLSX() {
    const a = active();
    const yes = a.filter((w) => w.union === "Yes").length;
    const summary = [["SBWU Member Register", ""], ["Exported", today()], ["Active workers", a.length], ["Union members", yes], ["Non-members", a.filter((w) => w.union === "No").length], ["Not recorded", a.filter((w) => w.union === "Not recorded").length], ["Membership rate", a.length ? +(yes / a.length).toFixed(4) : 0]];
    downloadBlob(`sbwu-workers-${today()}.xlsx`, Xlsx.build([
      { name: "Workers", rows: [EXPORT_COLS.map((c) => c[0]), ...exportRows()] },
      { name: "Summary", rows: summary },
      { name: "Activity log", rows: [["When", "Action", "Worker ID", "Name", "Department", "Detail"], ...state.data.log.map((e) => [e.at.replace("T", " ").slice(0, 16), (ACTION_LABEL[e.action] || [e.action])[0], e.id, e.name, e.department || "", e.detail || ""])] },
    ]));
  }
  const PET_HEAD = ["Department", "Worker ID", "Name", "Position", "Level", "Gender", "Gender is a guess", "Union member", "Contacted", "Signature", "Last petition update"];
  function petExportRows() {
    return pFiltered(true).sort((a, b) => a.department.localeCompare(b.department) || a.name.localeCompare(b.name)).map((w) => {
      const p = pet(w);
      return [w.department, w.id, w.name, w.position, w.level, w.gender || "Not set", w.genderSource === "guess" && w.gender ? "Yes" : "No", w.union, p.contacted ? "Yes" : "No", SIGN_LABEL[p.signature || ""], p.updated ? p.updated.replace("T", " ").slice(0, 16) : ""];
    });
  }
  function exportPetCSV() { download(`beard-petition-${today()}.csv`, toCSV(PET_HEAD, petExportRows()), "text/csv"); }
  function exportPetXLSX() {
    const base = pFiltered(false);
    const depts = uniq("department", base);
    const line = (label, t) => [label, t.n, t.signed, t.declined, t.contacted, t.todo, t.n ? +(t.signed / t.n).toFixed(4) : 0];
    const bySheet = [["Department", "Workers", "Signed", "Didn't sign", "Contacted", "Still to contact", "Signed rate"], ...depts.map((d) => line(d, petTotals(base.filter((w) => w.department === d)))), line("TOTAL", petTotals(base))];
    downloadBlob(`beard-petition-${today()}.xlsx`, Xlsx.build([
      { name: "Petition list", rows: [PET_HEAD, ...petExportRows()] },
      { name: "By department", rows: [[`Beard petition: ${scopeText().label}`, "", "", "", "", "", ""], ["Exported " + today(), "", "", "", "", "", ""], [], ...bySheet] },
    ]));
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
    $$("[data-goto]").forEach((b) => b.addEventListener("click", () => showTab(b.dataset.goto)));

    // header menu
    const menu = $("#menu"), mb = $("#btnMenu");
    mb.addEventListener("click", (e) => { e.stopPropagation(); const open = menu.classList.toggle("hidden") === false; mb.setAttribute("aria-expanded", open); });
    document.addEventListener("click", (e) => { if (!menu.contains(e.target)) { menu.classList.add("hidden"); mb.setAttribute("aria-expanded", "false"); } });

    // collapsible filter panels
    $$("[data-toggle]").forEach((b) => b.addEventListener("click", () => {
      const p = $(b.dataset.toggle), open = p.classList.toggle("hidden") === false;
      if (open) window.scrollTo({ top: p.getBoundingClientRect().top + window.scrollY - 140, behavior: "smooth" });
      $$(`[data-toggle="${b.dataset.toggle}"].filterbtn`).forEach((x) => x.setAttribute("aria-expanded", open));
    }));

    // workers
    let qT;
    $("#q").addEventListener("input", () => { clearTimeout(qT); qT = setTimeout(renderTable, 150); });
    [...Object.keys(W_SELECTS), "#fGender", "#fStatus"].forEach((s) => $(s).addEventListener("change", renderTable));
    $("#wSort").addEventListener("change", () => { const [k, d] = $("#wSort").value.split(":"); sort = { key: k, desc: d === "desc" }; renderTable(); });
    $("#btnClear").addEventListener("click", () => { $("#q").value = ""; [...Object.keys(W_SELECTS), "#fGender"].forEach((s) => ($(s).value = "")); $("#fStatus").value = "Active"; renderTable(); });
    $("#wList").addEventListener("click", (e) => {
      const s = e.target.closest(".lhead [data-sort]");
      if (s) { const k = s.dataset.sort; sort = { key: k, desc: sort.key === k ? !sort.desc : k === "union" }; renderTable(); return; }
      if (e.target.id === "wMore") { renderLimit.w = 1e9; renderTable(); return; }
      if (e.target.closest(".edit")) { const w = byId(e.target.closest(".lrow").dataset.id); if (w) openWorker(w); }
    });
    $("#wList").addEventListener("change", (e) => {
      if (!e.target.classList.contains("member")) return;
      const w = byId(e.target.closest(".lrow").dataset.id);
      if (w) setUnion(w, e.target.checked);
    });
    document.addEventListener("click", (e) => {
      const b = e.target.closest(".brow[data-field]"); if (!b) return;
      const map = { department: "#fDept", level: "#fLevel", localForeign: "#fLF" };
      const sel = map[b.dataset.field]; if (!sel) return;
      $("#btnClear").click(); $(sel).value = b.dataset.val; showTab("workers"); renderTable();
    });
    $("#btnAdd").addEventListener("click", () => openWorker(null));
    $("#frmWorker").addEventListener("submit", saveWorker);
    $("#btnCancel").addEventListener("click", () => $("#dlgWorker").close());
    $("#btnCancelX").addEventListener("click", () => $("#dlgWorker").close());
    $("#btnLeaver").addEventListener("click", markLeaver);
    $("#btnDelete").addEventListener("click", deleteWorker);
    $("#btnCSV").addEventListener("click", exportCSV);
    $("#btnXLSX").addEventListener("click", exportXLSX);

    // petition
    let pT;
    $("#pq").addEventListener("input", () => { clearTimeout(pT); pT = setTimeout(renderPetition, 150); });
    [...Object.keys(P_SELECTS), "#pGender", "#pContact", "#pSign", "#pSort", "#pGroup"].forEach((s) => $(s).addEventListener("change", renderPetition));
    $("#pQuick").addEventListener("click", (e) => { const c = e.target.closest(".chip"); if (!c) return; pQuick = c.dataset.quick; renderPetition(); });
    $("#pClear").addEventListener("click", () => {
      $("#pq").value = ""; [...Object.keys(P_SELECTS), "#pGender", "#pContact", "#pSign"].forEach((s) => ($(s).value = ""));
      pQuick = "all"; renderPetition(); toast("Filters cleared: showing everyone, men and women.");
    });
    $("#pNotice").addEventListener("click", (e) => {
      if (e.target.id !== "pShowUnset") return;
      $("#pGender").value = "unset"; pQuick = "all"; renderPetition(); window.scrollTo({ top: 0, behavior: "smooth" });
      toast("Showing workers with no gender set. Tap M or F on each.");
    });
    $("#pCollapse").addEventListener("click", () => {
      const groups = $$("#pList .pgroup"), allClosed = groups.every((g) => !g.open);
      groups.forEach((g) => { g.open = allClosed; if (allClosed) collapsed.delete(g.dataset.dept); else collapsed.add(g.dataset.dept); });
      $("#pCollapse").textContent = allClosed ? "Collapse all" : "Expand all";
    });
    $("#pList").addEventListener("toggle", (e) => {
      const g = e.target; if (!g.classList || !g.classList.contains("pgroup")) return;
      if (g.open) collapsed.delete(g.dataset.dept); else collapsed.add(g.dataset.dept);
    }, true);
    $("#pList").addEventListener("click", (e) => {
      const row = e.target.closest(".prow"); if (!row) return;
      const w = byId(row.dataset.id); if (!w) return;
      const c = e.target.closest(".chk"); if (c) return petTap(w, c.dataset.act);
      if (e.target.closest(".dtag") && w.department) { $("#pDept").value = $("#pDept").value === w.department ? "" : w.department; renderPetition(); toast($("#pDept").value ? `Showing ${w.department} only. Tap the department again to show all.` : "Showing all departments."); return; }
      const g = e.target.closest(".gbtn"); if (g) return genderTap(w, g.dataset.g);
    });
    $("#pDeptQuick").addEventListener("change", () => { $("#pDept").value = $("#pDeptQuick").value; renderPetition(); });
    $("#pCSV").addEventListener("click", exportPetCSV);
    $("#pXLSX").addEventListener("click", exportPetXLSX);

    // activity
    $("#logFilter").addEventListener("change", renderLog);
    $("#btnLogCSV").addEventListener("click", exportLogCSV);

    // save, download, settings
    $("#btnSave").addEventListener("click", saveToGitHub);
    $("#btnDownload").addEventListener("click", () => { menu.classList.add("hidden"); downloadData(); });
    $("#btnSettings").addEventListener("click", () => { menu.classList.add("hidden"); openSettings(); });
    $("#btnSetCancel").addEventListener("click", () => $("#dlgSettings").close());
    $("#btnSetX").addEventListener("click", () => $("#dlgSettings").close());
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
    $$(".tab").forEach((t) => { const on = t.dataset.tab === name; t.classList.toggle("active", on); t.setAttribute("aria-selected", on); });
    $$(".panel").forEach((p) => p.classList.toggle("hidden", p.id !== `tab-${name}`));
    try { localStorage.setItem(LS_TAB, name); } catch {}
    window.scrollTo({ top: 0 });
  }

  bind();
  try { const t = localStorage.getItem(LS_TAB); if (t && $(`#tab-${t}`)) showTab(t); } catch {}
  load();
})();
