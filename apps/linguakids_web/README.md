# LinguaKids React frontend

This is the active browser application. It uses React, Vite, HashRouter and the
official Supabase JavaScript SDK. It renders ordinary HTML; Flutter is not
embedded, loaded in an iframe or required to build this frontend.

From the repository root:

```powershell
./scripts/open_app.ps1
./scripts/open_preview.ps1
```

The connected app uses http://localhost:3000. The older address
http://localhost:8080 redirects to the same connected app, preserving hash routes
and email callback parameters. Both normal launchers open the connected system.
The in-memory demonstration repository is used only by isolated development tests.

For development, prepare the public settings and use Vite's hot reload:

```powershell
python scripts/build_react.py --prepare-only
./scripts/start_api.ps1
npm run dev
```

The normal launcher prepares `public/config.json` from an explicit allowlist in
the existing `.preview/live-config.json`. Hosted builds use the corresponding
environment fields. A secret key is rejected as a browser key. Never put a
backend secret in a `VITE_` variable. Generated configuration and build outputs
are ignored by Git. Only the public URL, publishable key, API URL, email redirect
and optional administrator invitation email reach the browser.

Run `npm test:web` from the repository root for React tests. Build with
`python scripts/build_react.py`. The launcher copies each build into its own
connected serving directory. The legacy preview address serves only a redirect;
it does not load demonstration accounts or write browser-local classroom records.

`src/repository.js` contains the authenticated data calls. Student requests use a
separate fetch with a scoped student token and no educator JWT. Database roles,
material ownership, publication, training and grading remain enforced by the
existing Supabase policies and checked RPCs. The local API is normally on 8010;
hosted requests use the same origin unless API_BASE_URL is explicitly configured.

## Browser checks with Playwright

Playwright MCP lets Codex open the app, select options, check mobile widths,
inspect errors and capture screenshots. It runs its own browser profile. The
separate Playwright Test suite repeats the enrollment checks with synthetic Auth
responses, so running it sends no email and creates no account.

PowerShell setup for Microsoft Edge on Windows:

```powershell
codex mcp add playwright -- cmd.exe /d /c npx.cmd -y @playwright/mcp@0.0.86 --browser msedge --headless --isolated
codex mcp get playwright
```

When PowerShell cannot find `codex` and Codex Desktop was installed from the
Microsoft Store, use the executable bundled with the app:

```powershell
$package = Get-AppxPackage -Name OpenAI.Codex | Select-Object -First 1
$codexExe = Join-Path $package.InstallLocation 'app\resources\codex.exe'
& $codexExe mcp get playwright
```

If the output shows `enabled: true`, setup is already complete. To add it on
another machine with the same Desktop installation, use `& $codexExe` in place
of `codex` in the add command above.

Open a fresh Codex session after setup and ask it to use Playwright on the local
LinguaKids login and registration pages. To run the repeatable tests, open this
frontend directory:

```powershell
npm ci
npx playwright install chromium webkit
npm run test:e2e
```

The projects cover desktop Chromium, a Pixel 7 layout in Chromium, and an
iPhone 13 layout in WebKit. To use an existing installation of Edge for the
Chromium cases, set `$env:LINGUAKIDS_BROWSER = 'msedge'` before running the tests.

## Oriental Mindoro enrollment

The directory includes 547 published elementary offerings (486 public and 61
private) across 14 municipalities and Calapan City. It is based on DepEd Project
Bukas school-level SY 2025–2026 enrollment, via the NASH Reviewer v1.1 cleanup.
It includes integrated schools that report an elementary offering. The
directory reflects that school year. It can miss schools absent from the
published extract. Names and IDs are provided as a directory. DepEd does not
endorse LinguaKids.

- [DepEd Project Bukas data](https://www.deped.gov.ph/machine-ready-files/)
- [School-year extract and attribution](https://nash.com.ph/blog/download-cleaned-deped-school-data)

Apply the four `20261202` enrollment migrations in order to a Supabase
environment before releasing the connected registration UI there. Parents enter
the student map for their selected grade after verifying their email or
completing Google enrollment. Google parents use their Google
credential. The scoped learner session saves progress until the user logs out
or the session expires. The same grade curriculum serves home and classroom
learning. Parents have no classroom workspace permissions.
