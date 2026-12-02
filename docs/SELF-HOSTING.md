# Self-hosting Lock-In

This guide is for a venue (or a friend of one) who wants to run Lock-In on their own server. It takes you from an empty Linux server to a quiz night, and covers updates, backups and moving servers.

You need to be comfortable with SSH and running commands with `sudo`. You do not need to know Bun, TypeScript or anything about how Lock-In is built: you install one program that carries everything it needs.

The maintainers' own notes on cutting releases and the hardening behind each step are in the [release and server guide](RELEASE.md). This guide links to it where it has more detail.

Contents:

1. [How it fits together](#1-how-it-fits-together)
2. [What you need](#2-what-you-need)
3. [Prepare the server](#3-prepare-the-server)
4. [Install Lock-In](#4-install-lock-in)
5. [Put it on the internet (HTTPS)](#5-put-it-on-the-internet-https)
6. [Set the host password](#6-set-the-host-password)
7. [Make it your venue's](#7-make-it-your-venues)
8. [Backups](#8-backups)
9. [Updating](#9-updating)
10. [Moving to a new server](#10-moving-to-a-new-server)
11. [Logs and day-to-day commands](#11-logs-and-day-to-day-commands)
12. [AI features](#12-ai-features)
13. [Before your first night](#13-before-your-first-night)
14. [Troubleshooting](#14-troubleshooting)
15. [Licence: running a changed copy](#15-licence-running-a-changed-copy)

---

## 1. How it fits together

Lock-In is one program on one server. Three kinds of device talk to it over the internet:

- **Team phones** open the join link from the QR code. No app store; teams can add it to their home screen.
- **The pub's display** (a smart TV browser, a casting device with a browser, or a laptop on the TV) opens `/display` and is paired from the console.
- **The host console** on a laptop or tablet, at `/host`.

Lock-In listens only on `127.0.0.1` (the server itself). Something in front of it gives it a public HTTPS address and passes requests and WebSockets through:

```
phones, display, host console ──HTTPS──▶  tunnel or reverse proxy  ──▶  127.0.0.1:<port> lockin
                                         (on the same server)           data: /var/lib/lockin
```

This guide covers two choices for that front door: a **Cloudflare Tunnel** (no open web ports at all) or **Caddy** (a small web server that gets its own certificate). Pick one.

**HTTPS is required**, not optional. Phones only install the quiz to their home screen, and browsers only allow some features, on a secure (HTTPS) address. Lock-In refuses to install with a public address that does not start with `https://`.

Everything Lock-In knows lives in one data folder, `/var/lib/lockin`:

| What | Where |
|---|---|
| Quizzes and their pictures, clips | `quizzes/` (plain files) |
| Venue settings, themes, paired displays, host password hash | `venue.json`, `theme/`, `displays.json`, `auth.json` |
| Nights, teams, answers, history | `lockin.db` (SQLite) |
| Daily backups | `backups/` |

## 2. What you need

- **A Linux server** (a small VPS is plenty): Ubuntu 24.04 LTS or Debian 12, **x86-64** (Intel or AMD; ARM servers are not supported yet), with systemd. 1 vCPU and 1 GB of memory at least; 2 GB is comfortable. A few GB of disk, more if quizzes carry a lot of video.
- **SSH access** as a user who can `sudo`.
- **A domain name** you control, and an address for the quiz on it, such as `quiz.yourpub.example`. The examples here use `quiz.example.com`: put your own address wherever you see it.
- **For the Cloudflare option:** the domain on a Cloudflare account (the free plan is fine).
- **For the Caddy option:** the address's DNS `A` (and `AAAA`, if the server has IPv6) record pointing at the server, and ports 80 and 443 open to it.

Lock-In is light: one busy pub night fits comfortably on the smallest server size above.

## 3. Prepare the server

Log in over SSH and bring the system up to date:

```sh
sudo apt update && sudo apt upgrade -y
sudo apt install -y unattended-upgrades   # security updates by themselves (already on for Ubuntu)
```

**Firewall.** Only SSH comes in. With the Cloudflare option, that is all:

```sh
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow OpenSSH
sudo ufw enable
```

With the **Caddy** option, also open the web ports for Caddy (never Lock-In's own port):

```sh
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
```

**Never open Lock-In's port, and never set it to listen on `0.0.0.0`.** Lock-In trusts the visitor address it is given only when the request comes from the server itself (your tunnel or proxy). If its port were reachable directly, its limits on sign-in tries and joins would see the wrong addresses.

**Pick a port.** Lock-In uses port 8080 on `127.0.0.1` by default. If the server already runs other apps, list the ports in use and choose a free one:

```sh
sudo ss -ltnp
```

The install refuses a port another program is listening on, so a clash cannot happen by accident.

## 4. Install Lock-In

Every release on the project's GitHub page carries a setup kit, `lockin-deploy.tar.gz`, with a checksum. Find the newest version on the [releases page](https://github.com/go4cas/lockin/releases) and use it below.

```sh
v=v1.0.0     # the newest release
cd ~ && curl -fsSLO "https://github.com/go4cas/lockin/releases/download/$v/lockin-deploy.tar.gz{,.sha256}"
sha256sum -c lockin-deploy.tar.gz.sha256 && rm -rf lockin-deploy && tar xzf lockin-deploy.tar.gz
sudo lockin-deploy/setup.sh --public-url https://quiz.example.com --version $v
```

Add `--port 8092` (or whichever free port you chose) to the last line if you are not using 8080.

`setup.sh` is safe to run again at any time. It:

- installs `sqlite3` and `curl` if they are missing;
- adds a system user `lockin` with no login shell;
- downloads the right binary for your CPU (`lockin-linux-x64`, or `-baseline` for older CPUs without AVX2), checks its SHA-256 and installs it as `/opt/lockin/lockin`;
- writes the settings file `/etc/lockin/lockin.env` (public address, port, listen on `127.0.0.1`; never secrets);
- installs the systemd service `lockin`, a daily backup timer and a 30-day log retention setting for Lock-In's own logs;
- starts Lock-In, checks it answers on `http://127.0.0.1:<port>/api/ping`, and prints a **setup code**. Keep it for [step 6](#6-set-the-host-password).

Check it is running:

```sh
systemctl status lockin
curl -s http://127.0.0.1:8080/api/ping     # {"app":"lockin","version":"..."}  (use your port)
```

The kit folder can be deleted afterwards; the scripts are installed in `/opt/lockin/scripts/`.

**Verifying a release more strictly** (recommended): the checksum only catches a broken download. With the GitHub CLI signed in (`sudo apt install gh`, `gh auth login`, any account), run `gh attestation verify lockin-deploy.tar.gz -R go4cas/lockin --signer-workflow go4cas/lockin/.github/workflows/release.yml --source-ref refs/heads/main` before unpacking the kit, and add `--provenance require` to `setup.sh`: it then refuses a binary that wasn't built by the project's release workflow from `main`. Releases are only ever made from `main`.

**Sharing a server with other apps** is fine. Lock-In has its own user, its own folders (`/opt/lockin`, `/etc/lockin`, `/var/lib/lockin`), its own port on `127.0.0.1`, its own log namespace, and is capped at 1 GB of memory and 150% CPU. It does not install a global Bun or touch other apps' settings. See [RELEASE.md, Sharing a server](RELEASE.md#sharing-a-server-with-other-apps).

## 5. Put it on the internet (HTTPS)

Choose **one** option. Both keep Lock-In itself on `127.0.0.1`.

### Option A: Cloudflare Tunnel

The tunnel makes an outgoing connection from your server to Cloudflare, so no web port is opened on the server at all. Cloudflare gives the address its certificate.

**If the server already runs a Cloudflare tunnel** for other sites, do not install a second one: add one more public hostname to that tunnel (step 3 below).

1. In the Cloudflare dashboard, open Zero Trust, then Networks, then Tunnels, and create a tunnel of type **Cloudflared**. Name it after the server.
2. Choose Debian (64-bit) and run the install commands it shows on the server. The last one is `sudo cloudflared service install <token>`. That token is a secret: do not paste it anywhere else.
3. Add a public hostname (also called a published application route): your quiz address, service type **HTTP**, URL **`127.0.0.1:<port>`**. Use `127.0.0.1`, not `localhost`.
4. Open `https://quiz.example.com/api/ping` in a browser. It should show `{"app":"lockin",...}`.

**Domain settings to check** (they apply to the whole domain, so on a shared domain check rather than change):

- **SSL/TLS:** "Always Use HTTPS" on.
- **Network:** WebSockets on (the default). Lock-In pings every 25 seconds, well inside Cloudflare's 100-second idle limit.
- **Caching:** add no cache rules and no "Cache Everything" for the quiz address. Lock-In marks its own responses; a cache rule could show one team's answers to another.
- **No "I'm Under Attack" mode or browser challenge** on the quiz address: phones reconnecting in the middle of a night cannot answer a challenge.

**Rate limiting** (recommended): Lock-In limits sign-ins, joins and connections itself, and a Cloudflare rule stops a flood before it reaches your server. Under Security, WAF, Rate limiting rules, make one rule (the free plan allows one per domain):

```
(http.host eq "quiz.example.com") and ((starts_with(http.request.uri.path, "/api/auth/")) or (http.request.uri.path eq "/ws"))
```

Counted per IP, **100 requests per 10 seconds**, block for 10 seconds. Keep it generous: every phone on the pub's Wi-Fi shares one address, and a whole room reconnects at once after a Wi-Fi blip. [RELEASE.md section 3](RELEASE.md#rate-limiting-rules) has rules for paid plans.

### Option B: Caddy

[Caddy](https://caddyserver.com) is a small web server that gets and renews a free certificate for your address by itself. Use this if you do not want Cloudflare, or the server already runs Caddy for other sites.

1. Install Caddy from its official package repository: follow [Caddy's install guide](https://caddyserver.com/docs/install) for Debian or Ubuntu.
2. Make sure your address's DNS points at the server and ports 80 and 443 are open ([step 3](#3-prepare-the-server)).
3. Add a site for the quiz address to `/etc/caddy/Caddyfile` (keep any other sites already in it):

   ```caddy
   quiz.example.com {
       reverse_proxy 127.0.0.1:8080 {
           # Lock-In reads the visitor's address from this header, and trusts it only from
           # this server. Always set it here, so a visitor cannot send their own.
           header_up CF-Connecting-IP {remote_host}
       }
   }
   ```

   Use your port instead of 8080. Caddy passes WebSockets through with no extra settings.
4. Reload Caddy and check:

   ```sh
   sudo systemctl reload caddy
   curl -s https://quiz.example.com/api/ping
   ```

**The `header_up CF-Connecting-IP {remote_host}` line matters.** Lock-In limits sign-in tries and joins per visitor address, and takes that address from the `CF-Connecting-IP` header when the request comes from the server itself. Without the line, a visitor could send that header themselves and dodge the limits. With it, Caddy always replaces it with the real address. The name says Cloudflare, but any proxy on the same server can set it.

If the domain is on Cloudflare, set the quiz address's DNS record to DNS only (grey cloud) when using Caddy. To have Cloudflare in front, use Option A instead.

**Another reverse proxy** (nginx, Traefik and so on) works the same way: proxy to `http://127.0.0.1:<port>` on the same server, pass WebSocket upgrades on `/ws`, allow uploads of at least 50 MB (video clips), and always overwrite `CF-Connecting-IP` with the visitor's real address.

## 6. Set the host password

Open `https://quiz.example.com/host`, enter the setup code that `setup.sh` printed, and choose the host password. To see the setup code again:

```sh
sudo -u lockin /opt/lockin/lockin setup-code --data /var/lib/lockin
```

**Use a long passphrase**, three or four words only you would put together. Anyone on the internet can reach the sign-in page; the passphrase and Lock-In's limits are what keep them out. The password can be changed later from the console (the Change password link beside Sign out).

**Forgotten password:** on the server,

```sh
sudo -u lockin /opt/lockin/lockin reset-password --data /var/lib/lockin
```

removes the password, signs every host out and prints a new setup code. No restart is needed. Always run these commands as the `lockin` user (`sudo -u lockin`): run as root, they leave files Lock-In cannot read.

## 7. Make it your venue's

Everything else is done in the host console, not on the server:

- **Venue settings:** your venue's name, logo, one main colour, the countdown style and a picture for the display. Save looks as themes and switch between them. Every screen (phones, display, console) picks them up.
- **Quiz defaults, default prizes, teams** and joining rules are in Venue settings too.
- **Displays:** open `https://quiz.example.com/display` on the pub's TV or casting device and pair it from the console with the code it shows.
- **Quizzes:** build them under Quizzes. Pictures, audio (up to 10 MB) and video (up to 50 MB) can go in questions; clips play on the display only, through the pub's speakers.

The console page **How Lock-In works** (`/host/how`) shows which device talks to what, and is a good page to show whoever sets up the TV. The quizmaster's checklist for each night is the [host run sheet](RUN-SHEET.md).

## 8. Backups

**Daily, on the server:** a timer takes a backup every day at 05:00 server time (or at the next boot, if the server was off), and `setup.sh` takes one before every update. Each backup is one archive in `/var/lib/lockin/backups/`, made with SQLite's online backup so it is consistent even during a night, and checked before it is kept. The newest 14 are kept.

```sh
sudo systemctl start lockin-backup       # take a backup now
journalctl -u lockin-backup -n 5         # did the last one work
sudo ls -l /var/lib/lockin/backups       # what is there
```

**Off the server:** a backup on the same disk does not survive losing the server. Do one of these:

- **Automatic copy to object storage.** After each good backup, Lock-In can upload it to a private bucket on Cloudflare R2 or any S3-compatible store. It stays idle until you create its credentials file:

  ```sh
  sudo install -m 600 -o root -g root /dev/null /etc/lockin/r2.env
  sudo nano /etc/lockin/r2.env
  ```

  ```
  R2_ACCOUNT_ID=<your account ID>
  R2_BUCKET=<bucket name>
  R2_ACCESS_KEY_ID=<access key ID>
  R2_SECRET_ACCESS_KEY=<secret access key>
  # For a store other than R2, also:
  # R2_ENDPOINT=https://<the store's S3 endpoint>
  ```

  Use a private bucket of its own, a key that can only read and write that bucket, and a lifecycle rule that deletes objects after about 30 days. Then `sudo systemctl start lockin-backup` and check `journalctl -u lockin-offsite -n 5` ends with `copied lockin-backup-... to bucket ...`. Step-by-step for R2 is in [RELEASE.md section 5](RELEASE.md#off-server-copy-r2).
- **Pull a copy by hand**, at least weekly and before any big change:

  ```sh
  latest=$(ssh you@your-server 'sudo ls /var/lib/lockin/backups | grep "tar.gz$" | tail -1')
  ssh you@your-server "sudo cat /var/lib/lockin/backups/$latest" > "$latest"
  chmod 600 "$latest"
  ```

**Treat backups like passwords.** They hold the host password hash, team rejoin codes and the answers to every quiz. Keep buckets private and never commit a backup to a repository.

**Restore:**

```sh
sudo /opt/lockin/scripts/restore.sh /var/lib/lockin/backups/lockin-backup-<time>.tar.gz
```

It checks the archive, stops Lock-In, moves the current data aside to `/var/lib/lockin.before-restore-<time>` (nothing is deleted), unpacks the backup and starts Lock-In again. Everyone signs in to the console again afterwards. After a leak (a password, a laptop or a display in the wrong hands), add `--incident`: it also removes the password (set a new one with the setup code), unpairs every display and drops the teams' phone keys. **Try a restore once before your first real night**; to try one without touching the live data, see [RELEASE.md, Restore a backup](RELEASE.md#restore-a-backup).

## 9. Updating

Updates are the same three lines as the install, with the new version and no other options (your address and port are remembered):

```sh
v=v1.0.1     # the new release
cd ~ && curl -fsSLO "https://github.com/go4cas/lockin/releases/download/$v/lockin-deploy.tar.gz{,.sha256}"
sha256sum -c lockin-deploy.tar.gz.sha256 && rm -rf lockin-deploy && tar xzf lockin-deploy.tar.gz
sudo lockin-deploy/setup.sh --version $v
```

`setup.sh` backs up the data first, keeps the old program as `/opt/lockin/lockin.previous`, restarts Lock-In and checks it answers. **Update between nights**: a night carries on after the restart, but every phone and the display reconnect.

Read the release notes on GitHub first: a release may ask for something extra (a new setting, or a firewall change).

**Going back** to the previous version:

```sh
sudo cp -p /opt/lockin/lockin.previous /opt/lockin/lockin && sudo systemctl restart lockin
```

If a newer version changed the database and the old one will not start, restore the backup `setup.sh` took just before the update.

**Stay current.** Lock-In carries its own copy of the Bun runtime, so security fixes reach your server only through a Lock-In update. To hear about releases, use Watch, Custom, Releases on the project's GitHub page. The rest of the server updates itself with `unattended-upgrades`; reboot when it asks, on a day without a quiz. `cloudflared` and Caddy update with `sudo apt upgrade`.

## 10. Moving to a new server

Everything is in the data folder and the address lives in DNS or the tunnel, so a move is: set up the new server, bring a backup across, point the address at it. Do it between nights.

1. **Set up the new server** as in steps 3 to 5, with the same `--public-url` and the same release. Skip the setup code: the restore brings the password across.
2. **On the old server**, take a last backup and stop Lock-In:

   ```sh
   sudo systemctl start lockin-backup
   sudo systemctl stop lockin
   ```

3. **Copy the newest backup** to the new server (from your bucket, through your own computer, or with `scp`), keep it private (`chmod 600`), and restore it there with `restore.sh` ([step 8](#8-backups)). Recreate `/etc/lockin/r2.env` and `/etc/lockin/ai.env` if you use them.
4. **Point the address at the new server:** move the public hostname to the new server's tunnel (Option A), or change the DNS record and set up the Caddy site there (Option B). The address stays the same, so QR codes, saved phones and paired displays keep working.
5. **Check** `https://quiz.example.com/api/ping`, sign in to the console, and see your quizzes and history are there.
6. **Remove Lock-In from the old server** once a night has run on the new one. If the old server runs other apps, remove only Lock-In's parts as in [RELEASE.md section 7](RELEASE.md#7-move-to-a-new-server), and leave a tunnel that other sites use alone.

## 11. Logs and day-to-day commands

Lock-In logs to its own journal namespace, kept for 30 days (the logs hold visitors' IP addresses, which are personal information). A plain `journalctl` does not show them: add `--namespace=lockin`.

```sh
systemctl status lockin                                         # is it running
sudo systemctl restart lockin                                   # restart (a night in progress carries on)
journalctl --namespace=lockin -f                                # follow the log
journalctl --namespace=lockin --since today                     # tonight's log
journalctl --namespace=lockin --since "7 days ago" | grep "Security:"   # sign-ins, pairings, limits
journalctl --namespace=lockin -p err --since "7 days ago"       # errors only
/opt/lockin/lockin --version                                    # installed version
```

The service restarts Lock-In within a second if it ever stops, and a night in progress picks up where it was from the database.

**Files on the server:**

| Path | What |
|---|---|
| `/opt/lockin/lockin` | The program (and `lockin.previous` after an update) |
| `/opt/lockin/scripts/` | `backup.sh`, `restore.sh`, `offsite.sh` |
| `/etc/lockin/lockin.env` | Settings: `LOCKIN_PUBLIC_URL`, `LOCKIN_PORT`, `LOCKIN_BIND` |
| `/etc/lockin/r2.env` | Off-server backup credentials (root only, optional) |
| `/etc/lockin/ai.env` | The Anthropic API key for AI help (root only, optional) |
| `/var/lib/lockin/` | All data (owned by `lockin`, mode `0700`; do not loosen) |
| `/etc/systemd/system/lockin*.service`, `.timer` | The service, backup and off-server copy |

To change the address or port later, run `setup.sh` again with `--public-url` or `--port`, then update your tunnel or Caddy site to match.

## 12. AI features

Lock-In has four optional AI helpers, all **off** until you turn them on in Venue settings, **AI help**:

| Helper | Where | What it does | What it sends to Anthropic |
|---|---|---|---|
| **Brewmaster** | Quiz builder | Writes questions for a round; you keep the ones you like | The round's title and its questions |
| **Bouncer** | Quiz builder | Checks questions and answers before the night, searching the web for facts | The questions and answers you check |
| **The Ref** | Run night, marking | Points out typed answers that are likely right; you still decide every mark | The question, its answer and the teams' typed answers |
| **The Regular** | Display, leaderboard | Writes some of the leaderboard lines | Team names and scores |

Lock-In works fully without them. Nothing is sent anywhere unless a key is set **and** the main switch **and** that helper's switch are on. If the AI is slow, off or over your limit, everything works as it does without it. No helper changes a quiz, a mark or a score on its own.

**What it costs.** The helpers run on your own Anthropic account, and Anthropic bills you for what you use; Lock-In takes nothing. Rough prices (Anthropic's list prices, November 2026): a round of 10 questions from Brewmaster, checked, about $0.20; Bouncer checking a round of 10, about $0.15; the Ref for a whole night, about 1 cent; the Regular for a whole night, under 1 cent.

**1. Get a key.** Make an account at Anthropic, add credit, and create an API key in the Anthropic Console (a workspace of its own for the pub makes the bill easy to read). In that workspace, **set a monthly spend limit**: that limit Anthropic enforces, whatever happens on your server.

**2. Put the key on the server**, in a file only root can read. `setup.sh` never writes this file, so updates keep it:

```sh
sudo install -m 600 -o root -g root /dev/null /etc/lockin/ai.env
sudo nano /etc/lockin/ai.env          # one line: ANTHROPIC_API_KEY=sk-ant-...
sudo systemctl restart lockin
journalctl --namespace=lockin -n 20   # "AI help: an API key is set; ..."
```

The key never goes in the console, the venue files, backups or the repository, and Lock-In never logs it. Adding it turns nothing on by itself.

**3. Turn on what you want.** In Venue settings, AI help: press **Test the key** (it costs a tiny fraction of a cent), switch on **Use AI help**, then each helper you want, and Save.

**4. Set Lock-In's own limit.** The **Monthly limit** (default $5, 1 to 500 dollars) pauses AI help for the rest of the calendar month (UTC) once Lock-In's estimate gets there. It is a hard stop: before each call Lock-In sets aside the most that call could cost (its prompt, every web search it may make and its longest answer), and a call that would not fit under the limit is not sent, even when several helpers run at once. So AI help may pause a little before the limit. The same page shows this month's total and each helper's share. It is an estimate from the token counts each answer reports, so keep the hard limit at Anthropic as well.

**The outbound network rule.** The service may talk to the server itself and to Anthropic's API, and nothing else. Its unit allows only the addresses Anthropic publishes for `api.anthropic.com` (`160.79.104.0/23`, `153.61.224.0/22`, `2607:6bc0::/48`, from [Anthropic's IP addresses page](https://platform.claude.com/docs/en/api/ip-addresses)) and drops everything else. Lock-In still listens on `127.0.0.1` only, so this opens nothing coming in, and your firewall needs no change. Lock-In also has to look up `api.anthropic.com`, through the server's local resolver:

```sh
grep ^nameserver /etc/resolv.conf     # should be 127.0.0.53
```

If it shows another address, allow that one for Lock-In with `sudo systemctl edit lockin`, adding `[Service]` and `IPAddressAllow=<that address>`, then restart. Details: [RELEASE.md, AI help](RELEASE.md#ai-help).

**Models.** Lock-In picks the model for each helper (Claude Sonnet 5.5 in the builder, Claude Haiku 5.5 during a night). If Anthropic retires one before you update Lock-In, add a line such as `LOCKIN_AI_MODEL_BOUNCER=claude-sonnet-5` to `/etc/lockin/ai.env` (also `_BREWMASTER`, `_REF`, `_REGULAR`) and restart.

**Open Trivia DB import needs no server change.** The quiz builder's "Import from Open Trivia DB" is called from the quiz master's own browser, not the server, so the outbound rule above stays as it is. The laptop or tablet you build quizzes on needs to reach `https://opentdb.com`. Imported questions are under CC BY-SA 4.0, and Lock-In credits them on the display and on phones for you.

## 13. Before your first night

Check these with the real devices, at the pub if you can:

- [ ] **The display:** the TV's browser (or casting device) opens `/display`, shows a pairing code and pairs from the console. A video clip plays with sound. If it shows "This browser is too old", use a casting device or a laptop on the TV (about Chrome 86 or Safari 14 and newer is needed).
- [ ] **Phones:** an iPhone and an Android phone scan the QR code, join, answer, lock, and rejoin after being closed. One on the pub's Wi-Fi, one on mobile data.
- [ ] **Home screen:** add the quiz to a phone's home screen; it opens full screen.
- [ ] **Your look:** logo and colour on the phone, the display and the console.
- [ ] **A restore** from a backup has worked ([step 8](#8-backups)).
- [ ] **A short rehearsal:** one round with two or three phones on the pub's Wi-Fi, the display paired, the console on the host's laptop. Then unplug the pub's internet for a minute: phones on mobile data carry on, and the laptop and display reconnect when it is back.

Lock-In needs the internet: every device reaches your server over it. A mobile hotspot for the host's laptop and the display is a good spare.

## 14. Troubleshooting

| Problem | Check |
|---|---|
| `setup.sh` says the port is in use | `sudo ss -ltnp`, then run it again with `--port <free port>`, and use that port in the tunnel or Caddy. |
| Lock-In will not start | `journalctl --namespace=lockin -u lockin -n 50` for Lock-In's reason, `journalctl -u lockin -n 20` for systemd's. |
| `/api/ping` works on the server but not from outside | The tunnel or Caddy points at the wrong port, or (Caddy) DNS or ports 80/443 are not set up. Use `127.0.0.1`, not `localhost`. |
| Pages load but phones keep saying "reconnecting" | WebSockets are blocked at the front door (Cloudflare WebSockets off, a challenge or "Under Attack" mode on, or a proxy not passing upgrades on `/ws`). |
| Phones get "not allowed to connect" | The address in the browser differs from `--public-url`. They must match exactly (scheme and host). |
| Uploading a clip fails | A proxy in front limits upload size. Allow at least 50 MB. |
| Lost the host password | `sudo -u lockin /opt/lockin/lockin reset-password --data /var/lib/lockin` ([step 6](#6-set-the-host-password)). |
| "This browser is too old" on the TV | Use a casting device with a modern browser, or a laptop on the TV. |
| AI help says "No key" | `/etc/lockin/ai.env` is missing, or Lock-In was not restarted after making it ([step 12](#12-ai-features)). |
| AI help says "Key not working" | Anthropic refused the key: check it in `/etc/lockin/ai.env`, and that it is not disabled in the Anthropic Console. Other refusals (for example no credit left) show Anthropic's own words after a test. |
| AI help says "Can't reach Anthropic" | DNS or the network rule: see the resolver check in [step 12](#12-ai-features). |

To report a security problem, use GitHub's private vulnerability reporting, not a public issue: see [SECURITY.md](../SECURITY.md).

## 15. Licence: running a changed copy

Lock-In is free software under the [AGPL-3.0](../LICENSE). You can run it for your venue, changed or not, at no cost. If you change the code and run it for other people, you must offer them your changed source under the same licence: point the "Powered by Lock-In" link at your copy's source by changing the one line in `public/shared/source.js`. Your theme, logo and quizzes are your data, not part of Lock-In.

To install a binary you built yourself (`bun run build`), use `setup.sh --binary <file>` instead of `--version`. To install releases from your own fork, add `--repo <owner>/<name>`.
