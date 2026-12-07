# Teakay Dashboards (dashboard.teakay.biz)

One website with a login. Each user signs in with a login ID and password, and sees only the dashboards the administrator has given them:

- **Production Dashboard** (`/production/`)
- **Distribution Dashboard** (`/distribution/`)
- **Sales Team Report** (`/daily/`), formerly Daily Work Check
- **Sales Target Dashboard** (`/targets/`)
- **Admin panel** (`/admin/`): create users, set or reset passwords, tick which dashboards each user can open, switch logins off, delete users.

Plain HTML, CSS and JavaScript, no build step. Runs on Vercel.

## How the login works

- Every request goes through `middleware.js` on Vercel's server before any page or data is sent. Without a valid login, pages go to `/login` and data calls get "401". A user without access to a dashboard is sent back to the home page, even if they type the dashboard's URL.
- Passwords are stored as scrypt hashes (never as plain text) in an Upstash Redis store.
- The login cookie lasts 7 days and can't be read by page scripts. It is checked against the user list on every request, so **switching a user off or resetting their password signs them out at once on every device**. Access changes apply on their next page load.
- 10 wrong passwords for one login ID locks it for 15 minutes.
- The sheet IDs are only on the server (`api/production.js`, `api/distribution.js`, `api/targets.js`). They don't appear in the pages' code.

### Built-in administrator

`ADMIN_USER` and `ADMIN_PASSWORD` in Vercel settings make a built-in admin login that always works, so you can't lock yourself out. It can open everything and manage users. Change its password by changing `ADMIN_PASSWORD` in Vercel and redeploying (this signs it out everywhere). You can also tick "Admin panel" for other users.

## Files

| Path | What it is |
|---|---|
| `middleware.js` | Login and access check on every request |
| `login.html`, `index.html` | Sign-in page and home page (list of your dashboards) |
| `admin/index.html` | Admin panel |
| `portal/` | Shared CSS, scripts and the Teakay logo. `bar.js` adds the dark bar at the top of each dashboard (switch dashboard, log out) |
| `production/index.html` | Production dashboard (reads the sheet through `/api/production`) |
| `distribution/index.html` | Distribution dashboard (reads the Distributor sheet through `/api/distribution`) |
| `targets/index.html` | Sales Target dashboard (reads the Target sheet through `/api/targets`) |
| `daily/` | Sales Team Report page (`index.html`, `style.css`, `script.js`) |
| `api/auth/*` | Sign in, sign out, who am I, change own password |
| `api/admin/users.js` | Create, change and delete users (admins only) |
| `api/production.js`, `api/distribution.js`, `api/targets.js` | Read the sheets on the server for logged-in users |
| `api/_lib/auth.js` | Shared login code. The list of dashboards is at the top (`DASHBOARDS`) |
| `api/sheets.js`, `api/_sheet.js` | Sales Team Report data (from your existing project, with the login check added) |

## Production sheet: Wrapper tab layout

The Production dashboard reads the sheet's tabs by column position, so don't insert, delete or move columns. The Wrapper tab has 29 columns (A to AC):

| Cols | Wrapper | Laddi | Shrink |
|---|---|---|---|
| Inputs | F std per kg, G production kg, I actual, L wastage % allowed | N std per kg, O production (= G), Q actual, T wastage % allowed | V std per kg, W production (= G), Y wastage % (3), AB actual |
| Worked out | H consumption = G × F, J variance = I − H, K wastage in % = J ÷ H, M variance in % = K − L | P = O × N, R = Q − P, S = R ÷ P, U = S − T | X = W × V, Z = X × 3%, AA = X + Z, AC = AB − AA |

The dashboard shows **Variance in %** (red above 0) for each material, plus wastage in %, allowed % and kg. Formulas are filled down to row 998, so new entries only need the input columns. Keep Std per kg columns showing their full decimals (for example 0.024, not 0.02): the dashboard reads values as displayed.

### Production Sheet tab

Columns A–E (Date, Region, Shift, Incharge, SKU) and G (Actual Production in Kg) fill themselves from the Wrapper tab. Type only **F, Standard Production in Kg** (shaded yellow). H, Production Shortfall = F − G, is worked out. Only rows with a standard are compared on the dashboard's **Production** tab (standard, actual, shortfall, % achieved).

## Set up

### 1. Make the repository
1. Create a new GitHub repository (private), for example `teakay-dashboards`, put the contents of this folder in it, and push.

### 2. Create the Vercel project
1. In Vercel, **Add New → Project**, import the repository. Framework Preset: **Other**. Root Directory: `./`. Leave build settings empty.
2. Before the first deploy (or straight after), open the project's **Storage** tab → **Create Database** → **Upstash for Redis** (free plan) → connect it to this project. This adds `KV_REST_API_URL` and `KV_REST_API_TOKEN` (or `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`) by itself.

### 3. Settings → Environment Variables (Production and Preview)

| Name | Required | Value |
|---|---|---|
| `SESSION_SECRET` | Yes | A long random text, at least 32 characters. Make one at a terminal with `openssl rand -hex 32`, or type 40+ random letters and numbers. Changing it signs everyone out. |
| `ADMIN_USER` | Yes | The built-in admin's login ID, for example `ujjwal` |
| `ADMIN_PASSWORD` | Yes | The built-in admin's password (12+ characters recommended) |
| `GOOGLE_API_KEY` | Yes | Same as in the old Daily Work Check project |
| `SHEET_ID`, `LOG_TAB`, `STAFF_TAB` | Optional | The Sales Team Report sheet ("Daily work check" in Drive), its log tab and staff tab, if you had set them in the old Daily Work Check project |
| `PRODUCTION_SHEET_ID` | Optional | Only if the Production sheet changes |
| `TARGET_SHEET_ID` | Optional | Only if the Target sheet changes (read with `GOOGLE_API_KEY`) |
| `DISTRIBUTION_SHEET_ID` | Optional | Only if the Distributor sheet changes (read with `GOOGLE_API_KEY`) |

Redeploy after adding or changing a variable.

### 4. Connect dashboard.teakay.biz
1. Vercel project → **Settings → Domains** → add `dashboard.teakay.biz`. Vercel shows a CNAME value.
2. In Hostinger → Domains → teakay.biz → **DNS / Nameservers**, add a record: Type `CNAME`, Name `dashboard`, Target = the value Vercel showed. TTL as default.
3. Wait until Vercel shows the domain as valid (minutes, sometimes up to an hour). HTTPS is set up by Vercel.

### 5. Add users
Go to `https://dashboard.teakay.biz`, sign in with `ADMIN_USER` / `ADMIN_PASSWORD`, open **Admin panel → + Add user**. A password is filled in for you; tick the dashboards, save, and share the login ID and password with the person. They can change their password from the home page.

### 6. Close the old addresses
Once everything works here, remove or switch off the old separate URLs (the old Daily Work Check Vercel project, the old Production page and distributor.teakay.biz). Otherwise the dashboards are still open there without a login.

## Distributor sheet layout

The Distribution dashboard reads three tabs and recognises each one by its header row, so tab names and column order don't matter:

- **Stock report** (`Stock_Report`): the ERP's Flat Distributor Stock Report, imported as it is. Needs `Stock Date` and `Distributor`; also uses `Distributor Type`, `SuperStockist`, `Employee`, `Product`, `PrimaryCategory`, `PTD`, `Qty( Unit )`, `Qty( StdUnit )` and `Stock Value`. To update: open the tab, **File → Import → Upload**, choose the file, **Replace current sheet**. Rows that appear twice (same date, distributor and item) are counted once.
- **Distributor list** (`Distributor_View`): `Distributor Name` and `Status`, both filled by formulas. Column A lists every distributor and super stockist name in the stock report, so it updates on each import. To mark a distributor Inactive, pick its name in column D ("Inactive distributors"); column B then shows Inactive. Delete it from column D to make it Active again.
- **Regions** (`Region_Map`): `District`, `Region`, `State`.

A distributor's district is the text after the last comma in its name (`Sahu Agency , JAUNPUR` → Jaunpur), matched to the Region tab ignoring capitals and spaces, with small spelling slips allowed. Names without a district appear under "Names to check" at the bottom of the dashboard.

Stock in hand is each distributor's latest report on or before the "Stock as on" date. A report older than 7 days counts as "Not updated".

## Sales Team Report sheet ("Daily work check")

The page reads the `Daily Log` tab by its header names. The eight check columns (O to V) are yes/no questions, with a Yes/No dropdown from row 395 on:

`Photo wrong or missing?`, `Shop name wrong?`, `Travelled outside his beat?`, `Beat not fully covered?`, `Fake calls (TC) reported?`, `Fake orders (PC) reported?`, `Fake phone number given?`, and in column V `Distributor stock not taken?`

**Yes raises a red flag**; No or blank doesn't. Older rows keep their original answers: "Not OK", "No photo", a number or a note also raise a flag, while "OK", "No" and "0" don't. Put any proof (shop name, owner, phone) in `Remarks`.

The `Staff` tab has `Sales Person Name`, `Team` and `Status` (Active or Inactive, from a dropdown). Anyone set to **Inactive** is left out of the Sales Team Report completely: no card, and not counted in any total.

## Target sheet layout

The Sales Target dashboard reads every tab named like a month (`Nov 2026`, `Dec 2026`, `Jan 2027` …), so for a new month just add a tab with the same layout. Columns are found by their header text in row 2, so the names matter, not the positions:

- `Cluster`, `District`, `Total Tgt`, `Ach Target`
- `Week 1 Tgt`, `Week 1 Ach` … up to `Week 6` (row 1 above each week holds its dates, for example `1st to 8th Dec`)
- `New Party Tgt`, `New Party Ach` (optional)

Rows with `Total` in the Cluster column are skipped; the dashboard adds up the totals itself. A tab with another name (notes, a template) is ignored.

## Adding another dashboard later
1. Put its files in a new folder, for example `stores/`, and add `<script src="/portal/bar.js" defer></script>` just after its `<body>` tag.
2. Add it to `DASHBOARDS` in `api/_lib/auth.js` (key, name, path, description).
3. Add its key to `AREAS` in `middleware.js` (the folder and any of its `/api/` paths), and to the built-in admin's access list in `middleware.js` (`userOf`).
4. If it reads a sheet in the browser, move that call into an `api/` file like `api/production.js` so it is behind the login.

## Testing locally
Install the Vercel CLI, then `vercel link`, `vercel env pull` and `vercel dev`. Opening the HTML files directly won't work, because the login and data run on the server.