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
| User groups | The full VICIdial "Modify a Users Group" page, and every setting is enforced: forced timeclock login (Y / ADMIN_EXEMPT), shift enforcement (START / ALL / ADMIN_EXEMPT) with group shifts and shift weekdays, allowed campaigns, agent status viewable groups (incl. CAMPAIGN-AGENTS and NOT-LOGGED-IN-AGENTS) and view time, agent call log view, the seven agent transfer permissions, agent fullscreen, allowed chat groups, allowed reports, admin viewable groups and call times, admin / agent / API IP lists, and web phone URL, dialpad and auto-answer overrides. |
| Transfers | Agent "Transfer - Conference" panel: transfer to in-group, blind transfer, dial with customer (3-way), park customer and dial, park and grab customer, hang up third party, leave 3-way, leave voicemail message (campaign answering machine message), campaign transfer presets with DTMF and hidden numbers, and dial override. |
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

SQL Server: set `DB_CLIENT=mssql` and the `DB_*` values (SQL Server 2019/2022). Connections are always encrypted; set `DB_TRUST_SERVER_CERT=true` only when the server uses a self-signed certificate. The same migrations run on all three databases, and the full test suite plus live calls and the load test pass on SQL Server 2022.

In production (`NODE_ENV=production`) the app refuses to start with SQLite, an `http://` public origin, example passwords or AMI secrets, or non-secure session cookies.

Rate limits: `RATE_LIMIT_USER_PER_MIN` (default 600 per signed-in user) and `RATE_LIMIT_IP_PER_MIN` (default 20000, high because a whole floor usually shares one office IP).

`ec2-setup.sh` also disables Ubuntu's deprecated `chan_sip` module (it takes the `/ws` WebSocket and port 5060 away from PJSIP and breaks the web phone) and the duplicate IMAP/ODBC voicemail modules (they unregister `VoiceMail()`).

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
- `wave-phones`: the context for agent phones. It refuses anything a phone dials itself, since all calls are placed by the dialer (toll-fraud guard).

If Asterisk restarts or crashes, the driver reconnects to AMI, compares its calls with the channels Asterisk still has and closes the lost ones. Agents on a lost call land on the disposition screen with their phone shown as disconnected, and "Call My Phone" brings them back.

Recordings use MixMonitor into `RECORDING_DIR` and play back from the lead screen.

## Tests

```
npm test                    # SQLite in memory
TEST_DB=mysql npm test      # MariaDB/MySQL: database wave_test, user wave / wavepass
TEST_DB=mssql npm test      # SQL Server: database wave_test, user sa, TEST_MSSQL_PASSWORD
```

The 29 tests cover the API and permissions, every user group setting and all transfer types, lead import and DNC, ratio and adaptive pacing, drops, manual dial with dispositions and callbacks, inbound routing, IVR and after-hours, remote agents, reports, the AMI client against a fake Asterisk server, cancelling ringing calls when the last agent leaves, releasing leads when an agent disappears, and campaign scoping of manual dial.

### Live verification (Asterisk 20.6, December 2026)

Run against a real Asterisk 20.6 (Ubuntu 24.04 package) with SIP test phones and a simulated carrier:

- Outbound: agent phone login into ConfBridge, ratio and adaptive dialing, answer and bridge, script variables, on-demand recording (WAV playback), DTMF, hang-up from either side, dispositions, drops, busy / no answer / congestion results, answering-machine detection.
- Inbound: DID to in-group, routing to agents, recording, transfer between agents, IVR digit routing, queue timeout to voicemail (message left in the mailbox).
- Web phone: JsSIP in Chrome registered over the PJSIP WebSocket transport, took the agent call and carried two-way Opus audio with zero packet loss.
- Load: 30 agents for several minutes, 2,000+ calls, 0 API errors, p95 API time under 70 ms, about 15% of one CPU. Adaptive mode held the drop rate at 2.8% against a 3% target. Database records matched call records exactly afterwards.
- Recovery: database restart (back in about 6 seconds), Asterisk restart and Asterisk `kill -9` mid-call (agent released in about 3 seconds and took the next call).
- All of the above passed on SQLite, MariaDB 10.11 and SQL Server 2022.
- Transfers (1.2.0): 3-way with customer, park and grab during a 3-way, hang up third party, leave 3-way (customer and third party keep talking), leave voicemail message, blind transfer, park customer and dial a busy number, and permissions switched off in the user group, all checked against the live ConfBridge membership and channels.

## Known limits

- One dialer process per database. Running two app servers against one database would double-dial. Scale up the instance, not out.
- Remote agents with several lines are counted as several agents, but each line is a separate call to the same number.
- DNC is the internal list (system-wide or per campaign). Federal or state DNC scrubbing is not built in: load those numbers into DNC or scrub lists before import.
- Lead time zones use the `gmt_offset` stored on the lead (set it at import). Daylight saving changes are not applied to stored offsets.
- The web phone needs HTTPS, the nginx `/ws` proxy and a WebRTC endpoint in `pjsip.conf`. Agents behind strict NAT also need a TURN server in `SIP_ICE_SERVERS`.
- Not yet verified with your real SIP carrier, real desk phones, or agents' real networks (NAT, TURN). Carriers differ in caller ID rules, codecs and failure codes, so run a pilot with a few agents on your trunk before scaling up.
- Ringing outbound calls are cancelled (logged NA) when the last active agent of a campaign pauses or logs out, so they are not answered to silence.
- "VICIdial" is a trademark of the ViciDial Group. This is an independent implementation inspired by its concepts, with no VICIdial code.
