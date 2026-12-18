# Installing Web Gym on a Windows server

This guide takes a clean Windows machine at the gym to a running system that staff open at `https://<server address>` from the front-desk PCs. Follow it top to bottom. Everything runs on this one machine; nothing is exposed to the internet.

## What gets installed

| Piece | Runs as | Listens on |
|---|---|---|
| PostgreSQL 16 (database) | Windows service `postgresql-x64-16` | 127.0.0.1:5432 only |
| Web Gym API | service `webgym-api`, account LocalService | 127.0.0.1:4000 only |
| Web Gym web app | service `webgym-web`, account LocalService | 127.0.0.1:3000 only |
| Caddy (HTTPS) | service `webgym-caddy`, account LocalService | port 443 on the local network |
| Nightly backup | scheduled task, SYSTEM | none |
| Health check, every 5 minutes | scheduled task, SYSTEM | none |

Folders: `C:\WebGym\app` (the code), `C:\WebGym\bin` (Caddy, WinSW), `C:\WebGym\data` (backups, certificates), `C:\WebGym\logs`, `C:\WebGym\public` (files to copy to front-desk PCs).

## 1. Prepare the machine

1. Windows 10/11 Pro or Windows Server 2019+, 64-bit, at least 8 GB RAM and 50 GB free disk.
2. Turn on BitLocker for the system drive (Settings, Privacy and security, Device encryption / BitLocker). The database and backups hold personal and financial data.
3. Give the server a fixed address on the gym network. The simplest way is a DHCP reservation on the router (for example `192.168.1.10`). Staff will type this address, so write it down.
4. Set the network profile to **Private** (Settings, Network, Ethernet, Network profile type).
5. Turn on automatic Windows updates and make sure the clock syncs (Settings, Time, Set time automatically). Audit timestamps depend on it.
6. Create a separate Windows administrator account for installing and maintaining the system. Front-desk staff should not sign in to the server.

## 2. Install the prerequisites

Download each from its official site only, and check the file before running it.

1. **Node.js 22 LTS**, the Windows Installer (.msi) from https://nodejs.org. Keep the default options.
2. **PostgreSQL 16**, the EDB Windows installer from https://www.postgresql.org/download/windows/. Keep port 5432. Set a long, random password for the `postgres` superuser and store it in the gym's password manager or safe; the installer needs it once. Skip Stack Builder.
3. **Git for Windows** from https://git-scm.com.
4. **Caddy** for Windows amd64 from https://caddyserver.com/download (or the GitHub releases page). Save it as `C:\WebGym\bin\caddy.exe`.
5. **WinSW** v2 or v3, the `WinSW-x64.exe` file from https://github.com/winsw/winsw/releases. Save it as `C:\WebGym\bin\WinSW-x64.exe`.

For Caddy and WinSW, compare the SHA-256 shown on the release page with:

```powershell
Get-FileHash C:\WebGym\bin\caddy.exe
Get-FileHash C:\WebGym\bin\WinSW-x64.exe
```

## 3. Get the code

In an **administrator** PowerShell:

```powershell
git clone https://github.com/yonathanth/web-gym.git C:\WebGym\app
```

## 4. Run the installer

```powershell
powershell -ExecutionPolicy Bypass -File C:\WebGym\app\deploy\windows\install.ps1 -GymHost 192.168.1.10
```

Use the server's fixed address from step 1.3. Optional: `-BackupTime 22:00` (default 23:30, after closing).

The installer will:

1. Generate all secrets into `C:\WebGym\app\.env`, readable only by administrators and the service account.
2. Show the **backup key once**. Write it down and keep it away from the server (for example in the owner's safe). Without it no backup can be restored.
3. Ask for the `postgres` password, create the `webgym` owner and the restricted `webgym_app` database users, and lock PostgreSQL to local connections.
4. Install packages, build, apply database migrations, and ask for the first owner's email, name and password.
5. Install and start the three services, open port 443 on private networks only, and set up the backup and health-check tasks.

It is safe to run again; it keeps existing secrets, data and the owner.

## 5. Front-desk PCs

The HTTPS certificate comes from Caddy's own certificate authority on the server, so each PC must trust it once:

1. Copy the folder `C:\WebGym\public` from the server to a USB stick.
2. On each front-desk PC, open PowerShell **as administrator** in that folder and run `powershell -ExecutionPolicy Bypass -File .\trust-ca.ps1`.
3. Compare the fingerprint it prints with the one on the server: `(Get-PfxCertificate C:\WebGym\public\webgym-root.crt).Thumbprint`.
4. Restart the browser and open `https://192.168.1.10`. Add it to favorites.

Use Chrome or Edge. Don't save the gym password in the browser on shared PCs.

## 6. First sign-in

1. The owner signs in and chooses a new password. Then, in **Account & security**, they set up two-step sign-in with an authenticator app (Google Authenticator, Microsoft Authenticator or Authy) and save the recovery codes on paper. Before the security audit, turn on **Require two-step sign-in for admins** in Settings, Security policy.
2. In **Settings**, fill in business details and TIN, check VAT and the approval limit, and review the security policy.
3. In **Roles**, adjust what each role can do. In **Users**, create an account for every staff member. Each person gets their own account; never share one.
4. Set up the catalog: products and stock, membership plans, day pass types.

## 7. Backups

- Every night the task writes an encrypted backup to `C:\WebGym\data\backups` (kept 30 days) and copies it to the USB backup drive if it is plugged in (the last 60 kept there).
- Prepare the USB drive once: create an empty file named `WEBGYM-BACKUP.txt` in its top folder. Only a drive with that file is used.
- Keep the drive plugged in overnight. Once a week, take it home or to another site and bring it back, so a fire or theft at the gym doesn't take every copy. A second drive in rotation is better.
- The dashboard shows a red warning to owners and admins if the last backup is over a day old, if the USB copy is over a week old, or if the disk is nearly full. Problems also go to Event Viewer, Windows Logs, Application, source `WebGym`.
- Run a backup now: `cd C:\WebGym\app; node scripts\backup-task.mjs`.

### Restoring

Restore always goes into a **new** database, never over the live one:

```powershell
cd C:\WebGym\app
pnpm db:restore C:\WebGym\data\backups\webgym-YYYYMMDD-HHMMSS.dump.enc --target webgym_restored --verify
```

To switch to the restored copy: stop the services (`Stop-Service webgym-caddy, webgym-web, webgym-api`), change the database name in both URLs in `.env` from `webgym` to `webgym_restored`, run `node scripts\db-roles.mjs`, then start the services again. Test a restore every month into a throwaway name and delete it afterwards.

## 8. Updating

```powershell
powershell -ExecutionPolicy Bypass -File C:\WebGym\app\deploy\windows\update.ps1
```

It backs up first, pulls the new version, builds while the old version keeps running, then stops the services, applies database changes and starts them again (about a minute of downtime). Do it outside opening hours.

## 9. Where to look when something is wrong

| Symptom | Look at |
|---|---|
| Browser says the connection is not private | The PC hasn't trusted the certificate (step 5), or the address is different from `-GymHost`. |
| Page doesn't load at all | `Get-Service webgym-*, postgresql*`; logs in `C:\WebGym\logs` |
| "Can't reach the server" in the app | `C:\WebGym\logs\webgym-api*.log` |
| Backup warnings on the dashboard | Event Viewer, Application, source `WebGym`; `C:\WebGym\data\backups\status.json` |

Services restart themselves if they crash, and the health check starts any stopped service within 5 minutes.

## 10. Changing the server address

Run the installer again with the new `-GymHost`, after changing `WEB_ORIGIN` in `.env` to `https://<new address>`. Front-desk PCs keep the same certificate authority, so they don't need step 5 again.
