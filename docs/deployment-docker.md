# Installing Elevate on the gym server

One Windows PC at the gym runs everything. The other PCs only need Chrome or Edge. Once installed it works without internet; only installing and updating need it.

(The older installation without Docker is described in [deployment-windows.md](deployment-windows.md).)

## Before you start

- Windows 10 (22H2) or 11, 64-bit, at least 8 GB of memory and 50 GB free.
- Virtualization on: Task Manager, Performance, CPU shows "Virtualization: Enabled". If not, turn it on in the BIOS.
- A fixed address for the PC: reserve one on the router, for example `192.168.1.10`.
- The network set to **Private**: Settings, Network & internet, the connection's properties.
- BitLocker on for the system drive. The database holds personal and financial data.

## Install

1. Install [Docker Desktop](https://www.docker.com/products/docker-desktop/) and restart if asked. Open it, and in Settings, General, tick **Start Docker Desktop when you sign in**. Wait for "Engine running".
2. Open PowerShell **as administrator** and run:

   ```powershell
   irm https://github.com/yonathanth/web-gym/releases/latest/download/install.ps1 | iex
   ```

3. Enter the fixed address. Write down the backup key it shows and keep it away from the server: backups can't be opened without it.
4. Enter the owner's email, name and a first password.
5. For USB backups, put an empty file named `WEBGYM-BACKUP.txt` on a USB drive and leave the drive plugged in.

Everything is in `C:\Elevate`. Running the command again is safe: settings and data are kept.

## Other PCs, once each

Copy `C:\Elevate\public` to a USB stick, open the folder on the PC and double-click **Set up this PC**. Compare the fingerprint with the one the installer showed, restart the browser and open `https://<server address>`.

## Every day

The server has to be on and **signed in**: Docker Desktop stops when that Windows user signs out. Lock the screen instead (Windows + L). After a restart or power cut, sign in and Elevate starts by itself.

Backups run at 21:00 into `C:\Elevate\backups` (kept 30 days) and are copied to the USB drive (the last 60). The dashboard warns if they stop.

## Updating

Double-click **Update Elevate** on the server's desktop, outside opening hours. It downloads the new version, backs up, switches over in about a minute and checks that it works. If the new version doesn't start, it goes back by itself.

If something is wrong later, double-click **Undo last Elevate update**. All data is kept.

## Restoring a backup

```powershell
powershell -ExecutionPolicy Bypass -File C:\Elevate\scripts\restore.ps1 -File C:\Elevate\backups\<file>.dump.enc
```

The replaced data stays in the database server under another name. On a new PC, install first, then put the old PC's `BACKUP_ENCRYPTION_KEY` and `DATA_ENCRYPTION_KEY` in `C:\Elevate\.env` before restoring. If the old `DATA_ENCRYPTION_KEY` is lost, everything is restored except two-step sign-in, which each person has to set up again.

## When something is wrong

| Problem | Check |
|---|---|
| No PC can open Elevate | The server is on and signed in, and Docker Desktop says "Engine running" |
| Only one PC can't open it | Same network? Has **Set up this PC** been run there? |
| Other PCs can't connect after installing | The server's network is set to Private |
| The server's address changed | Fix the reservation, or change `SERVER_ADDRESS` in `C:\Elevate\.env` and run the install command again |
| Anything else | Docker Desktop, Containers, elevate, then the logs |

## Releasing a new version (developer)

```bash
git tag v2026.12.31 && git push origin v2026.12.31
```

GitHub Actions builds the images, starts them once as a test, then publishes them and the release. Migrations must only add things, so that undoing an update keeps working with the newer database.
