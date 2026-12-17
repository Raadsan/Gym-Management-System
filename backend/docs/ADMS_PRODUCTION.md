# ADMS production path (COM enroll + ADMS lifecycle)

## Architecture

| Operation | Where | How |
|-----------|--------|-----|
| Member register | VPS website | Normal API |
| Fingerprint **enroll** | Gym Windows PC | COM + PowerShell (unchanged) |
| Attendance logs | VPS | Device PUSH → `/iclock/cdata` ATTLOG |
| Expire delete / renew restore | VPS | Lifecycle jobs → ADMS command queue → `/iclock/getrequest` |

TCP/COM lifecycle remains available when `biometric_devices.connectionMode = TCP`.

## Backups

- Code: GitHub `main` (include latest commits before ADMS work).
- DB: `Documents\dumps\gym-12-17-2026.sql` (refresh after migrate).

## 1. Database migrate

On VPS / PC using production DB:

```bash
cd backend
npx prisma migrate deploy
npx prisma generate
```

Creates table `adms_device_commands`.

## 2. K40 device ADMS settings

On the K40 (or ZKBio / cloud menu):

1. Enable **Cloud / ADMS / PUSH** mode.
2. Server URL (HTTP): `http://167.86.104.132:8008`  
   (or later `https://your-domain` — path prefix is `/iclock`).
3. Confirm serial number matches `biometric_devices.serialNumber` (e.g. `GED7253701197`).
4. Device must reach the VPS on port **8008** (firewall / security group).

Optional env (backend `.env`):

```env
ZK_ADMS_ONLINE_WINDOW_MS=180000
ZK_ADMS_CMD_TIMEOUT_MS=120000
```

## 3. Set device row to ADMS

```sql
UPDATE biometric_devices
SET connectionMode = 'ADMS',
    updatedAt = NOW(3)
WHERE serialNumber = 'GED7253701197';
```

Or:

```bash
node scripts/set-device-adms.mjs GED7253701197
```

Keep `ipAddress` in allowlist JSON for documentation; ADMS lifecycle matches on **serial**, not LAN IP.

## 4. Production enroll (ADMS remote — preferred)

With `connectionMode=ADMS` and `ZK_ADMS_ENROLL_ENABLED=true` (default), **VPS enroll works without COM**:

1. Staff opens production site → Enroll Fingerprint.
2. Backend queues `DATA UPDATE USERINFO` + `ENROLL_FP` on `/iclock/getrequest`.
3. Member places finger on the **K40** when the device prompts.
4. Device ACKs via `/iclock/devicecmd` → membership linked.

Requirements: K40 cloud URL → VPS `:8008`, device online (`getrequest` in logs).

After ADMS enroll, the device should upload `FP … TMP=…` via **OPERLOG** (`OPERLOGStamp=0`). The server stores a **verified backup** so:

- **Expire** → ADMS delete user/templates on device  
- **Renew** → **restore same finger** from backup (no new finger scan)

If an older enroll has no backup yet: `node scripts/adms-pull-templates.mjs` then wait for OPERLOG.

### Optional: COM enroll via gym PC proxy

If you prefer COM capture + immediate verified backup:

```env
ENROLL_PROXY_URL=http://GYM_PC:8008
```

(See Next `ENROLL_PROXY_URL` rewrites.) Leave unset when using ADMS enroll on VPS.

## 5. Lab verify checklist (before full cutover)

- [ ] Device polls VPS: logs show `[adms] getrequest` with SN.
- [ ] ATTLOG check-in creates attendance on VPS.
- [ ] Enroll on gym PC succeeds; backup `VERIFIED`.
- [ ] Force expire (or wait): job `EXPIRE_DELETE` → `getrequest_cmd` DELETE_FP → finger gone on device.
- [ ] Renew membership: job `RENEW_RESTORE` → USER + FINGERTMP cmds → finger works again.
- [ ] Rollback: set `connectionMode=TCP` if ADMS dialect fails on your firmware.

## 6. What not to do

- Do not expect enroll from VPS alone (COM still required).
- Do not remove TCP/COM code until ADMS lab pass is green.
- Do not point K40 ADMS URL at the frontend port (`3000`/`3008`); use API `:8008`.
