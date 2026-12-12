# SBWU Member Register

A free, single-page web app for the Soneva Baa Union Workers membership drive. It runs on GitHub Pages with no server, no build step and no cost.

Built for phones first: a tab bar along the bottom, big tick boxes, cards instead of wide tables, and filters that fold away. On a computer the same page shows as rows.

- **Dashboard**: active workers, members, non-members, membership rate (overall, permanent, local), beard petition progress, movement by month, and breakdowns by department, level and local/foreign.
- **Workers**: searchable, filterable table (department, level, local/foreign, membership, permanent/casual, active/leavers). Tick the **Member** box to record a worker joining the union; untick it when they leave.
- **Edit / add / remove**: edit any worker, **+ Add joiner** for new staff, **Mark as leaver** for someone who has gone (kept in the register under "Leavers only"). **Delete record** is only for entries added by mistake.
- **Petition** (beard petition): every active worker, members and non-members, grouped by department (tap a department to fold it). Each person has three tick boxes: **Contacted**, **Signed** and **Didn't sign**. Signed and Didn't sign exclude each other; ticking either also ticks Contacted, which you can untick. Contacted on its own means you spoke to them and are waiting. The card at the top counts signed, contacted, didn't sign and still to contact for whatever the filters show.
  - **Gender**: M / F buttons on each row. The app pre-filled a best guess from the first name (500 male, 97 female, 29 left blank where the name was not clear). A guess is shown in a pale button with the word **GUESS**; tap M or F to confirm it or change it. Tap a confirmed choice again to clear it.
  - The list opens showing **men only**, because the petition is about the beard rule. Workers with no gender set are hidden from that view; press **Set the …** to go through them. **Filters**, **Clear filters** shows everyone.
  - Filters on every column: gender, department, contacted, signature, union member, position, level, nationality, local/foreign, permanent/casual, plus search and quick chips (Still to contact, Contacted not signed, Signed, Didn't sign).
  - Every row shows the worker's **department** as a tag. Pick a department from the **All departments** box next to the search (or tap a row's department tag) to show only that department; tap the tag again, or pick All departments, to show everyone. Search also matches department names.
  - **Excel** / **CSV** export the filtered petition list, with a by-department summary sheet in the Excel file. Department is the first column of the export, so you can filter by it in Excel.
- **Export**: the filtered table to Excel (.xlsx, with a summary and activity log sheet) or CSV.
- **Activity**: every change is logged with date and time.

## Files

| File | What it is |
|---|---|
| `index.html`, `style.css`, `app.js` | The app |
| `data/members.json` | The register: 626 workers (505 permanent, 121 casual), 82 union members |
| `.nojekyll` | Tells GitHub Pages to serve the files as they are |

The register holds ID, name, department, sub-department, position, level, nationality, local/foreign, gender (with whether it is a guess), hire date, union status, permanent/casual, status, notes, and each worker's petition status (contacted, signed or didn't sign). It does **not** hold passport or national ID numbers, bank accounts or salaries. Years of service is worked out from the hire date each time the page opens.

## How saving works

1. Every change is kept straight away in your browser (localStorage), so closing the tab loses nothing.
2. **Save to GitHub** commits `data/members.json` to the repository, using a personal access token you paste once in **Settings**. The token stays only in that browser. It is never written into any file or the repository.
3. No token? Open **⋮** and tap **Download data** and upload the downloaded `members.json` into the `data` folder of the repository by hand (steps below).

If you use the app on two devices, save on one before editing on the other. The app warns you if the file on GitHub changed since you opened it.

---

## Setup steps

### 1. Choose public or private (read this first)

- **Public repository**: GitHub Pages is free. But anyone who finds the address can open the page and read `data/members.json`, which lists every worker by name and whether they are a union member. Search engines are asked not to index the page, but that does not make it private.
- **Private repository**: the data is not public. GitHub Pages for a private repository needs a paid GitHub plan (GitHub Pro). On a free account you can still use the app without Pages: download the repository as a ZIP (green **Code** button, **Download ZIP**), unzip it, double-click `index.html`, open **⋮**, **GitHub settings** and paste your token. The app then reads and saves the register directly through GitHub.

Because this is union membership data, and the petition status shows who signed and who refused, a private repository is the safer choice.

### Updating an existing copy

If the app is already on GitHub, upload the new `index.html`, `style.css`, `app.js` and `README.md` over the old ones. Upload the new `data/members.json` only if you have **not** saved any changes from the app yet; otherwise keep your saved file, and the app fills in the gender guesses and empty petition boxes by itself the first time it opens it.

### 2. Upload the files to `Baloo333/sbwu-members`

1. Open https://github.com/Baloo333/sbwu-members
2. Click **Add file**, then **Upload files**.
3. Drag in `index.html`, `style.css`, `app.js`, `README.md`, `.nojekyll` and the whole `data` folder (so the file ends up at `data/members.json`). If your computer hides `.nojekyll`, you can skip it.
4. Click **Commit changes**.

### 3. Turn on GitHub Pages (public repo, or private with GitHub Pro)

1. In the repository, go to **Settings**, then **Pages** (left menu).
2. Under **Build and deployment**, set **Source** to **Deploy from a branch**.
3. Set **Branch** to `main` and folder `/ (root)`, then **Save**.
4. After a minute or two the page is live at **https://baloo333.github.io/sbwu-members/**

### 4. Create a token so the app can save (fine-grained, this repository only)

1. Go to https://github.com/settings/personal-access-tokens/new (GitHub, your photo, **Settings**, **Developer settings**, **Personal access tokens**, **Fine-grained tokens**, **Generate new token**).
2. **Token name**: `sbwu-members app`. **Expiration**: pick a date (for example 90 days; you will make a new one when it expires).
3. **Resource owner**: Baloo333.
4. **Repository access**: **Only select repositories**, then choose `sbwu-members`.
5. **Permissions**, **Repository permissions**: set **Contents** to **Read and write**. (Metadata: Read-only is added automatically.) Leave everything else as **No access**.
6. Click **Generate token** and copy it (it starts with `github_pat_`). GitHub shows it only once.

### 5. Paste the token in the app

1. Open the app and open the **⋮** menu (top right), then **GitHub settings**.
2. Owner `Baloo333`, repository `sbwu-members`, branch `main`, data file path `data/members.json` are filled in already.
3. Paste the token, click **Test connection** (it should say it found 626 workers), then **Save settings**.
4. From now on, **Save to GitHub** commits your changes. Each save shows up in the repository's commit history, so earlier versions can always be recovered.

Do this on each device or browser you use. To remove the token from a browser, open **⋮**, **GitHub settings** and click **Forget token**. If a token is ever exposed, delete it at https://github.com/settings/personal-access-tokens and make a new one.

### Saving without a token

1. Make your changes, then open **⋮** and tap **Download data**. This saves `members.json` to your Downloads folder.
2. In the repository, open the `data` folder, click **Add file**, **Upload files**, drop in `members.json` and **Commit changes**. It replaces the old file.
3. The live page shows the new data after GitHub Pages refreshes (about a minute).

To load a register file into the app by hand (for example on a computer without a token), use **⋮**, **GitHub settings**, **Open a data file…**.

## Notes

- Union status for the 121 casual workers was not recorded in the source lists, so they show as **Not recorded** until you tick or untick them.
- A member who is marked as a leaver counts as a member lost in the movement figures.
- Movement figures start from the first change made in the app; the starting point is the 82 members in the source register.
- Gender was not in any source list. Every pre-filled value is a guess from the name until you tap M or F.
- Every petition tick is recorded in the Activity log (filter it to **Petition**).
