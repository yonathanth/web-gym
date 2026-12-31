import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statfsSync, statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { loadEnv } from "./db-tools.mjs";

const MARKER = "WEBGYM-BACKUP.txt";
const env = loadEnv();
const usbKeep = Number(process.env.BACKUP_USB_KEEP ?? 60);
const statusFile = process.env.BACKUP_STATUS_FILE ?? join(env.dir, "status.json");
const previous = existsSync(statusFile) ? JSON.parse(readFileSync(statusFile, "utf8")) : {};
const status = { ...previous, at: new Date().toISOString(), error: null };

const sha256 = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");

function findUsb() {
  if (process.env.BACKUP_USB_PATH) return existsSync(join(process.env.BACKUP_USB_PATH, MARKER)) ? process.env.BACKUP_USB_PATH : null;
  if (process.platform !== "win32") return null;
  for (const letter of "DEFGHIJKLMNOPQRSTUVWXYZ") {
    const root = `${letter}:\\`;
    if (existsSync(join(root, MARKER))) return root;
  }
  return null;
}

function save() {
  mkdirSync(env.dir, { recursive: true });
  writeFileSync(statusFile, JSON.stringify(status, null, 2));
}

const run = spawnSync(process.execPath, [join(import.meta.dirname, "backup.mjs")], { encoding: "utf8", env: process.env });
process.stdout.write(run.stdout ?? "");
if (run.status !== 0) {
  status.error = `Backup failed: ${(run.stderr || run.stdout || "unknown error").trim().slice(0, 500)}`;
  save();
  console.error(status.error);
  process.exit(1);
}
const file = /backup written: (.+?) \(/.exec(run.stdout)?.[1];
status.lastBackupAt = status.at;
status.lastBackupFile = file ? basename(file) : null;
status.freeBytes = Number(statfsSync(env.dir).bavail) * Number(statfsSync(env.dir).bsize);

// In Docker the drive is only visible to Windows, so deploy/docker/scripts/backup.ps1 does the copy.
const usbHere = process.env.BACKUP_USB_PATH !== "off";
const usb = usbHere ? findUsb() : null;
if (usbHere) status.usbDrive = usb;
if (!usbHere) {
  console.log("the USB copy is made outside the container");
} else if (!usb) {
  status.error = `No backup drive found. Plug in the USB drive that has ${MARKER} in its top folder.`;
} else if (file) {
  try {
    const target = join(usb, "WebGymBackups");
    mkdirSync(target, { recursive: true });
    for (const f of [file, `${file}.sha256`]) copyFileSync(f, join(target, basename(f)));
    if (sha256(join(target, basename(file))) !== sha256(file)) throw new Error("the copy on the USB drive does not match");
    const copies = readdirSync(target).filter((f) => /\.dump(\.enc)?$/.test(f)).sort();
    for (const old of copies.slice(0, Math.max(0, copies.length - usbKeep))) {
      rmSync(join(target, old), { force: true });
      rmSync(join(target, `${old}.sha256`), { force: true });
    }
    status.lastUsbCopyAt = new Date().toISOString();
    status.usbFreeBytes = Number(statfsSync(usb).bavail) * Number(statfsSync(usb).bsize);
    console.log(`copied to ${target} (${copies.length > usbKeep ? usbKeep : copies.length} backups kept on the drive)`);
  } catch (e) {
    status.error = `Copy to the USB drive failed: ${e.message}`;
  }
}
save();
if (status.error) {
  console.error(status.error);
  process.exit(2);
}
console.log(`status written to ${statusFile} (${(statSync(statusFile).size)} bytes)`);
