# Wave Dialer

A contact-center dialer modeled on VICIdial: outbound predictive and manual dialing, inbound groups, IVR menus, agent console, real-time monitoring and reports. Your existing admin UI is wired to a Node.js backend that drives Asterisk over AMI.

```
Browser (admin UI /, agent console /agent/)
   │  HTTPS (nginx)            WSS /ws (agent web phone)
   ▼                                   ▼
Node.js (Express 5)  ──AMI 5038──►  Asterisk 20+ (PJSIP, ConfBridge, MixMonitor, AMD)
   │  Knex                               │
   ▼                                     ▼
MySQL / MariaDB (default) or SQL Server    SIP carrier, agent phones
```

## What is included

| Area | What it does |
|---|---|
| Admin UI | Every screen of your prototype now reads and writes the database: users, user groups, campaigns (dial method, level, lead order, dial statuses, carrier, caller ID, call time, script, filter, AMD, recording, wrapup, closers), lists, lead search and edit, lead import, DNC, scripts, filters, in-groups, DIDs, call menus, filter phone groups, remote agents, timeclock, all 20 Admin modules and all campaign sub-screens. |
| Dialer engine | Hopper with call-time windows per lead time zone, recycle rules, list mix, lead filters, DNC, max attempts and callbacks. RATIO, MANUAL, ADAPT_HARD_LIMIT, ADAPT_AVG, ADAPT_TAPERED and INBOUND_MAN dial methods, drop timer, AMD, AC-CID and CID group caller IDs. |
| Inbound | DID routing to in-groups, agents or IVR menus, filter phone groups, call times with after-hours actions, queue priority and timeouts, music on hold, voicemail, blended agents (closer campaigns), transfers to in-groups. |
| Agent console | `/agent/`: campaign login, ready and pause with pause codes, manual dial, dial next lead, hang up, dispositions with hotkeys, scheduled callbacks (anyone or my own), transfer, record on demand, DTMF, editable lead, script with `--A--field--B--` variables, timeclock, and an optional browser web phone (JsSIP over WSS). |
| Reports | Real-Time Main Report (auto refresh), outbound, inbound, service level, DID, IVR, hourly, list statuses, lead source, agent performance, agent time, user group, timeclock and server reports with CSV export; admin change log. |
| Security | Session cookies (HttpOnly, SameSite=Strict, hashed in the database), scrypt passwords, CSRF header and Origin check, per-user lockout plus per-IP rate limit, role checks on every endpoint, audit log of every change. |

User levels follow VICIdial: 1 to 6 agent, 7 manager (reports, real-time, timeclock), 8 admin (configuration), 9 system admin (carriers, servers, system settings, lead delete).

## Quick start on a laptop (no phones needed)

```
npm install
npm run build                       # bundles the web-phone library
npm run migrate                     # SQLite file in ./data
WAVE_ADMIN_PASSWORD='choose-one' node scripts/create-admin.js admin "Admin"
npm start                           # http://127.0.0.1:3000
```

The default `TELEPHONY_DRIVER=sim` simulates carriers and phones, so you can create a carrier, campaign, list and agent, log in at `/agent/` and take simulated calls. It is also good for agent training.

## Production on AWS EC2

1. Launch Ubuntu 24.04, at least t3.medium (c6i.large or larger for 20+ agents). Give it an Elastic IP.
2. Security group, inbound:
   - 443 and 80 from anywhere (or your office ranges).
   - 5060/UDP and 10000-20000/UDP from your SIP carrier's IPs only. Add agent office ranges if desk phones register over the internet.
   - 22 from your IP only.
   - Never open 3000, 3306, 5038 or 8088.
3. Copy the package to the instance, unzip it, then run `sudo bash deploy/ec2-setup.sh`. It installs Node 22, MariaDB, nginx and Asterisk. It also creates the database, AMI user, service user and systemd unit.
4. Follow the steps the script prints:
   1. Edit `/etc/wave-dialer/wave.env`.
   2. Get a certificate and enable the HTTPS site.
   3. Add your trunk and phones to `pjsip.conf` (`deploy/asterisk/pjsip_wave.conf` has templates, including the NAT settings EC2 needs).
   4. Create the first admin.
   5. `systemctl start wave-dialer`.
5. In the admin UI, set up the dialer:
   1. Add a carrier with dial string `PJSIP/{number}@wave-trunk`.
   2. Add phones that match `pjsip.conf`.
   3. Add users, a campaign and a list, then load leads. Point your DIDs at context `wave-inbound`.

SQL Server: set `DB_CLIENT=mssql` and the `DB_*` values. The schema is created through Knex, so the same migrations run. Day-to-day testing was done on SQLite and MariaDB, so test SQL Server on staging first.

Logs: `journalctl -u wave-dialer -f`. Health check: `GET /healthz`.

## Telephony contract (Asterisk)

The engine originates every leg with AMI and tracks channels by `ChannelId`. `deploy/asterisk/extensions_wave.conf` has the dialplan:

- `wave-outbound`: answered customer legs. Runs AMD when enabled, then `UserEvent(WaveAnswered)`.
- `wave-agent` / `wave-conf`: each logged-in agent's phone sits in a private ConfBridge, and answered customers are redirected into it.
- `wave-hold`: queue with music on hold.
- `wave-menu`: IVR. Sends `UserEvent(WaveMenuDigit)`.
- `wave-voicemail`.
- `wave-inbound`: sends `UserEvent(WaveInbound)` for each DID call.
- `wave-external`: phones with protocol EXTERNAL.

Recordings use MixMonitor into `RECORDING_DIR` and play back from the lead screen.

## Tests

```
npm test                    # SQLite in memory
TEST_DB=mysql npm test      # MariaDB/MySQL: database wave_test, user wave / wavepass
```

The 19 tests cover the API and permissions, lead import and DNC, ratio and adaptive pacing, drops, manual dial with dispositions and callbacks, inbound routing, IVR and after-hours, remote agents, reports, and the AMI client against a fake Asterisk server.

## Known limits

- One dialer process per database. Running two app servers against one database would double-dial. Scale up the instance, not out.
- Remote agents with several lines are counted as several agents, but each line is a separate call to the same number.
- DNC is the internal list (system-wide or per campaign). Federal or state DNC scrubbing is not built in: load those numbers into DNC or scrub lists before import.
- Lead time zones use the `gmt_offset` stored on the lead (set it at import). Daylight saving changes are not applied to stored offsets.
- The web phone needs HTTPS, the nginx `/ws` proxy and a WebRTC endpoint in `pjsip.conf`. Agents behind strict NAT also need a TURN server in `SIP_ICE_SERVERS`.
- Calls have not yet been placed against a real Asterisk and carrier from this build. The AMI driver is tested against a simulated AMI server. Run a pilot with a few agents before going live.
- "VICIdial" is a trademark of the ViciDial Group. This is an independent implementation inspired by its concepts, with no VICIdial code.
