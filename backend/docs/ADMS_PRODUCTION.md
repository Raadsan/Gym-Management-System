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

## 4. Production enroll (VPS website + gym PC COM)

VPS cannot run the 32-bit ZK SDK. Enroll must execute on a **Windows gym PC**, while staff can still use the **production URL**.

### A. Gym PC (COM worker)
1. Same `DATABASE_URL` + same `BETTER_AUTH_SECRET` as VPS.
2. K40 LAN + COM cable on this PC.
3. Backend always on during gym hours:

```bash
cd backend
npm run start
# or pm2
```

4. Make `:8008` reachable from the VPS (pick one):
   - **Tailscale / VPN** — use PC Tailscale IP, e.g. `http://100.x.x.x:8008`
   - **Cloudflare Tunnel** — HTTPS URL to local `8008`
   - Public IP + firewall (less ideal)

### B. VPS frontend env
In `frontend/.env.local` (or PM2/env for Next):

```env
API_PROXY_URL=http://127.0.0.1:8008
ENROLL_PROXY_URL=http://GYM_PC_REACHABLE:8008
```

Rebuild/restart frontend so Next rewrites enroll routes to the PC:

- `/api/biometric/enrollment*`
- `/api/biometric/staff-enrollment*`
- `/api/biometric/trainer-enrollment*`

Other APIs (members, ADMS, lifecycle) stay on VPS.

### C. Staff flow
1. Open production site (`http://167.86.104.132:3008`).
2. Register member as usual.
3. Click **Enroll Fingerprint** — request goes PC → COM → K40.
4. Member places finger on the scanner at the gym.

If `ENROLL_PROXY_URL` is unset, enroll hits VPS and fails with “32-bit SDK worker is not available”.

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
