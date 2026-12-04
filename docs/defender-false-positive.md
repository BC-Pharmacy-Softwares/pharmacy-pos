# Windows Defender flags the installer — what it is and how to clear it

First seen: **2026-12-04**, on `Pharmacy.POS.Setup.2.1.45.exe` downloaded from the
GitHub release page.

```
Detected:  Trojan:Win32/Wacatac.B!ml
Status:    Removed
Affected:  C:\Users\Admin\Downloads\Unconfirmed 680435.crdownload
webfile:   https://release-assets.githubusercontent.com/...Pharmacy.POS.Setup.2.1.45.exe
```

## It is a false positive, and the detection name says so

The **`!ml` suffix means machine-learning heuristic** — a cloud model scored the file
above a threshold. It is not a signature match, and `Wacatac.B!ml` is Microsoft's
generic catch-all bucket. No known malware was identified. It is the single most
common false positive reported by Electron developers.

## The key observation: local builds pass, downloads fail

A locally built `.exe` from `BUILD-WINDOWS.bat` is **not** flagged. The same build
downloaded from GitHub **is**. The bytes are essentially identical; the difference is
how the file arrived:

- A file fetched from the internet carries the **Mark-of-the-Web** (a `Zone.Identifier`
  alternate data stream recording its origin).
- Defender treats MOTW-tagged files far more aggressively: it fires a **cloud
  reputation lookup** on the hash and runs the ML scorer at a much lower threshold.
- A local build has no MOTW, so it gets an ordinary on-access scan and passes.

**Therefore building locally is not a workaround.** The in-app updater
(Settings → About & Updates → Check for Updates → Download) pulls from GitHub, so every
PC that updates in-app takes the download path and hits the same block. Falling back to
local builds means hand-carrying the exe to each till, which throws away the release
pipeline added in 1.4.9.

## Why this build scores badly

1. **The installer is unsigned — the dominant factor.**
   `.github/workflows/release.yml` sets `CSC_IDENTITY_AUTO_DISCOVERY: 'false'`, and
   `electron-app/package.json` has no `certificateFile` and no `publisherName`.
2. **Zero reputation.** A brand-new unsigned ~80 MB binary downloaded by a handful of
   people is guilty until proven otherwise.
3. **NSIS with `oneClick: true`.** A self-extracting installer that writes to disk and
   runs without user interaction is structurally identical to a dropper, and the scanner
   cannot see inside the compressed payload.
4. **Three legitimate behaviours that classifiers distrust:**
   - `spawn(process.execPath, [serverJs], { ELECTRON_RUN_AS_NODE: '1' })`
     (`main.js:252`, the Clover bridge — gotcha 5). This is also a documented LOLBin
     technique genuinely abused by malware.
   - `handheld.js:93` opens an HTTPS listener on the LAN with a **self-signed
     certificate generated at runtime**.
   - `main.js:2260` runs a local express server.

   An app that spawns a node interpreter, opens a socket and mints its own certificate
   looks, to a model, like a RAT.

## What the code does NOT do (checked 2026-12-04)

- No `powershell`, `schtasks`, `wscript`, `cscript`, `rundll32` or `regsvr32` anywhere
  in `electron-app/` or `js/`. The 2.1.24 fax removal took all of it — that machinery
  was the most heuristic-hostile code this project ever shipped.
- No download-and-execute at runtime.
- The only outbound HTTPS from the main process is the McKesson SOAP endpoint, with
  `rejectUnauthorized: true`.

## Immediate: recover the blocked file on the till

Do **not** just re-download — it will be blocked again.

1. Windows Security → **Protection history**
2. Find the `Trojan:Win32/Wacatac.B!ml` entry
3. **Actions → Allow on device**
4. Re-download from the release page

## Per-release: report the false positive to Microsoft

Free, and usually cleared in 1–3 days. **This is needed for each new release until the
installer is signed** — a certificate bought later does not retroactively clear a build
already published.

Portal: <https://www.microsoft.com/en-us/wdsi/filesubmission>

Submit as **Software developer**, not as a home user. Fields:

| Field | Value |
|---|---|
| Submission type | Software developer |
| Company | BC-Pharmacy-Softwares |
| File | The flagged `Pharmacy POS Setup <version>.exe` |
| Detection name | `Trojan:Win32/Wacatac.B!ml` |
| Do you believe this is incorrect detection? | **Yes** |

Detection-dispute text to paste:

> This is a false positive. The file is the official Windows installer for Pharmacy POS,
> an Electron desktop point-of-sale application for a Canadian community pharmacy. It is
> built in public from source on a GitHub-hosted Windows runner and published as a GitHub
> Release at https://github.com/BC-Pharmacy-Softwares/pharmacy-pos/releases
>
> The installer is currently unsigned, which we believe is the primary reason for the
> `!ml` heuristic score. We are in the process of obtaining a code-signing certificate.
>
> Behaviour that may be contributing to the heuristic, all of it legitimate and
> documented in our public source:
> - The app launches a bundled local WebSocket bridge for the Clover card terminal by
>   spawning its own Electron binary with ELECTRON_RUN_AS_NODE=1, so that no separate
>   Node.js installation is required on the pharmacy PC.
> - It runs a loopback-only HTTP server (127.0.0.1) for internal IPC.
> - It runs an HTTPS server on the local network, with a self-signed certificate
>   generated at first run, to serve a paired Android inventory handheld.
>
> The application contains no PowerShell, schtasks, wscript, rundll32 or regsvr32
> invocation, and performs no runtime code download or execution. Full source for this
> exact build is available at the repository above under the matching version tag.

## Permanent fix: sign the installer

Signing is the only thing that removes this for good. Since June 2023 the CA/Browser
Forum requires signing keys to live on FIPS 140-2 hardware, so the options are a
hardware token or a cloud signing service.

| Route | Cost | CI-friendly | Notes |
|---|---|---|---|
| **Azure Trusted Signing** | ~$10/month | Yes | Microsoft-rooted, best SmartScreen outcome. Needs a verified business identity (3+ years of legal existence, or extra vetting). |
| EV certificate | ~$300–600/yr | Awkward | Instant SmartScreen reputation, but the key is on a USB token — GitHub's runner cannot use it without a cloud HSM or a self-hosted runner. |
| OV certificate | ~$200–400/yr | Yes | Cheapest real certificate, but reputation builds over weeks, so early releases may still be flagged. |

Once a certificate is in place, `CSC_IDENTITY_AUTO_DISCOVERY: 'false'` in
`.github/workflows/release.yml` must be removed and replaced with the signing
credentials, and `publisherName` added under `build.win` in
`electron-app/package.json`.
