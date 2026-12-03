# Lock-In: pre-1.0 re-check

The last hands-on check of a live install before `v1.0.0`. It follows the pre-1.0 code review (PR #108) and security audit (LI-SEC-01 to LI-SEC-07, PR #109; triage in [NOTES.md](NOTES.md#security-audit-triage-2026-12-02)), and repeats on the real server and real devices what the tests can't: the tunnel, systemd, file modes, restores, the TV, phones and the real Anthropic API.

It does **not** repeat the device walk-through: that is the [device review script](REVIEW-SCRIPT.md), Part E below. The setup steps it checks are in the [release and server guide](RELEASE.md).

**Who:** the person who looks after the server, with SSH and `sudo`, plus the host laptop, the pub TV (or its casting device) and two or three phones.
**Time:** about 3 hours in all, split over two sittings: Parts A to D (server, laptop, home Wi-Fi, settings) at home, Part E with the TV and phones.

## How to use this

- Work top to bottom. Each step has what to do (exact commands or clicks) and **Expect:** what a pass looks like. Tick it on the [sheet at the end](#pass-fail-sheet), and for any fail write down what you saw (a screenshot or the command's output).
- Replace `quiz.example.com` with your quiz address and `<port>` with Lock-In's port (`grep LOCKIN_PORT /etc/lockin/lockin.env`). On the server, set them once per SSH session:

  ```sh
  QUIZ=https://quiz.example.com
  PORT=$(sudo grep -oP '^LOCKIN_PORT=\K.*' /etc/lockin/lockin.env); echo "$PORT"
  ```

- Every step is marked with its risk:
  - **[Safe]** reads only, or uses throwaway data.
  - **[Careful]** changes something you can put back (a setting, a sign-in, a service restart). Do it at home or on a test night, never during a real quiz.
  - **[Live data]** touches the real data folder. Optional; only with the owner's go-ahead, between nights, with a fresh backup first.
- Never paste the host password, the setup code, an API key or a backup's contents into chat, a ticket or a repository.

## Part A: the server (SSH, about 45 minutes)

### A1. Version and health [Safe]

```sh
curl -s http://127.0.0.1:$PORT/api/ping; echo
systemctl is-active lockin lockin-backup.timer cloudflared
/opt/lockin/lockin --version
```

**Expect:** `{"app":"lockin","version":"0.4.5"}` (or the version you are checking), all three `active`, and the same version from the binary.

### A2. The port is private [Safe]

```sh
sudo ss -ltnp | grep ":$PORT "
grep -E '^LOCKIN_(BIND|PUBLIC_URL)=' /etc/lockin/lockin.env
sudo ufw status verbose | head -20
```

From the **laptop** (not the server), with the server's public IP address:

```sh
curl -m 5 http://<server IP>:<port>/api/ping
```

**Expect:** Lock-In listens on `127.0.0.1:<port>` only (never `0.0.0.0` or `*`); `LOCKIN_BIND=127.0.0.1` and `LOCKIN_PUBLIC_URL=https://…`; the firewall lets in SSH only; the laptop's `curl` times out or is refused (SA-06).

### A3. The service's hardening [Safe]

```sh
systemctl show lockin -p User -p NoNewPrivileges -p ProtectSystem -p PrivateTmp -p ReadWritePaths \
  -p IPAddressDeny -p IPAddressAllow -p MemoryMax -p CPUQuotaPerSecUSec -p Restart -p LogNamespace
ps -o user=,pid=,args= -C lockin
systemd-analyze security lockin --no-pager | tail -1
```

**Expect:** `User=lockin`, `NoNewPrivileges=yes`, `ProtectSystem=strict`, `PrivateTmp=yes`, `ReadWritePaths=/var/lib/lockin`, `IPAddressDeny` set to any (`0.0.0.0/0 ::/0`), `IPAddressAllow` with localhost and Anthropic's ranges (`160.79.104.0/23`, `153.61.224.0/22`, `2607:6bc0::/48`) plus any DNS address you added, `MemoryMax=1073741824`, `CPUQuotaPerSecUSec=1.500000s`, `Restart=always`, `LogNamespace=lockin`. The process runs as `lockin`. The security score is for the record (a low "exposure" number is good; write it down).

### A4. Restart picks the night back up [Careful]

Only with no night open, or on a test night (part E):

```sh
systemctl show lockin -p NRestarts -p MainPID
sudo kill -9 "$(systemctl show lockin -p MainPID --value)"; sleep 3
systemctl is-active lockin; systemctl show lockin -p NRestarts -p MainPID; curl -s http://127.0.0.1:$PORT/api/ping; echo
```

**Expect:** `active` again within a couple of seconds (`Restart=always`, SA-09), `NRestarts` one higher, a new `MainPID`, and the ping answers. (`systemctl kill -s KILL` fails on newer systemd with "Failed to send signal SIGKILL to auxiliary processes", so kill the main process directly.) Any open console, display and phone reconnect by themselves.

### A5. Private storage and file modes [Safe]

```sh
sudo stat -c '%a %U:%G %n' /var/lib/lockin /var/lib/lockin/backups /etc/lockin /etc/lockin/*
sudo find /var/lib/lockin \( -type d ! -perm 700 \) -o \( -type f ! -perm 600 \) -print
sudo find /var/lib/lockin ! -user lockin -print
sudo ls -l /var/lib/lockin/backups | tail -3
```

**Expect:**

- `/var/lib/lockin` and `backups` are `700 lockin:lockin`.
- The two `find` commands print **nothing** (every folder 700, every file 600, everything owned by `lockin`; SA-10). A `*.before-restore-*` folder sits next to the data folder, not inside it.
- `/etc/lockin/ai.env` and `/etc/lockin/r2.env` are `600 root:root`. `lockin.env` holds no secrets (it may be readable).
- Backup archives are `600`.

Then that `lockin` itself can't read the AI key:

```sh
sudo -u lockin cat /etc/lockin/ai.env
```

**Expect:** `Permission denied`.

### A6. Logs: retention, and nothing secret in them [Safe]

```sh
cat /etc/systemd/journald@lockin.conf
journalctl --namespace=lockin --since "7 days ago" | grep -c "Security:"
journalctl --namespace=lockin --since "7 days ago" | grep -iE 'password[=:]|token[=:]|sk-ant-|/j/[A-Z0-9]{4}\?|setup code: [A-Z0-9]{6,}' | grep -v "No host password is set yet"
journalctl --namespace=lockin -p err --since "7 days ago" --no-pager | tail -20
```

**Expect:** `MaxRetentionSec=30day` (and the 500 MB cap); some `Security:` lines; the secrets search prints **nothing** (join and move links, tokens, passwords and the key are never logged, SA-17); no errors you can't explain (write any down).

### A7. Backups and the off-site copy [Safe]

```sh
systemctl list-timers lockin-backup --no-pager
journalctl -u lockin-backup -n 5 --no-pager
journalctl -u lockin-offsite -n 5 --no-pager
systemctl show lockin-offsite -p User
```

**Expect:** the next run at 05:00; the last backup finished without error; the off-site upload ends `copied lockin-backup-… to bucket …`; the uploader runs as `lockin` (a separate user is planned after 1.0). In the Cloudflare dashboard, R2: today's archive is in the bucket, the bucket has no public access and no custom domain, and its lifecycle rule deletes after 30 days.

### A8. Restore into a copy (normal) [Safe]

This tries the newest backup **without touching the live server** (signed in as root, `~` is `/root`; that is fine for a copy): it unpacks into a spare folder as you, then runs a throwaway Lock-In on that copy, on another loopback port, so you can look at it in your browser.

1. Copy the newest backup and restore it into a spare folder:

   ```sh
   new=$(sudo ls /var/lib/lockin/backups | grep 'tar.gz$' | tail -1); echo "$new"
   rm -rf ~/lockin-try ~/lockin-try.before-restore-*
   sudo install -m 600 -o "$USER" /var/lib/lockin/backups/"$new" ~/"$new"
   /opt/lockin/scripts/restore.sh ~/"$new" --data ~/lockin-try --no-service
   ```

   **Expect:** `restore: restored … into /home/<you>/lockin-try` and `every console sign-in from the backup was removed`.

2. Check what came back:

   ```sh
   find ~/lockin-try \( -type d ! -perm 700 \) -o \( -type f ! -perm 600 \) -print
   sqlite3 ~/lockin-try/lockin.db "PRAGMA integrity_check; SELECT COUNT(*) FROM host_sessions; SELECT COUNT(*) FROM nights;"
   sudo -u lockin sqlite3 -readonly /var/lib/lockin/lockin.db "SELECT COUNT(*) FROM nights;"
   ls ~/lockin-try/auth.json ~/lockin-try/quizzes | head
   ```

   **Expect:** `find` prints nothing; `ok`, `0` console sign-ins, and the same number of nights as live (or one fewer if a night was played since the backup); `auth.json` and the quizzes are there.

3. Run a throwaway Lock-In on the copy. First make sure the spare port is free (`ss -ltn | grep :18092` prints nothing; pick another number if it does):

   ```sh
   /opt/lockin/lockin serve --data ~/lockin-try --port 18092 --public-url http://localhost:18092
   ```

   Leave it running. On the **laptop**, in a second terminal: `ssh -N -L 18092:127.0.0.1:18092 you@<server>`, then open `http://localhost:18092/host` in a private browser window.

   **Expect:** the sign-in page (not "already signed in": the backup's sign-ins are gone); the current password works; Quizzes and History show what the live console shows. It has no AI key and no backup timer, so nothing is sent or scheduled.

4. Stop it with Ctrl+C on the server, and close the tunnel.

### A9. Roll a restore back, in the copy [Safe]

`restore.sh` never deletes: it moves what was there to `<data>.before-restore-<time>`. Practise putting that back.

```sh
touch ~/lockin-try/marker-from-before
/opt/lockin/scripts/restore.sh ~/"$new" --data ~/lockin-try --no-service
ls ~/lockin-try/marker-from-before; ls -d ~/lockin-try.before-restore-*
```

**Expect:** the marker is gone from `lockin-try` and is inside the new `before-restore` folder. Now roll back:

```sh
aside=$(ls -d ~/lockin-try.before-restore-* | tail -1)
mkdir -m 700 ~/lockin-try.undone && mv ~/lockin-try/* ~/lockin-try.undone/ && mv ~/lockin-try.undone/backups ~/lockin-try/
mv "$aside"/* ~/lockin-try/ && rmdir "$aside"
ls ~/lockin-try/marker-from-before
```

**Expect:** the marker is back. The same moves, as root with Lock-In stopped and `chown -R lockin:lockin` after, are the rollback for a live restore (A11).

### A10. Restore into a copy with `--incident` [Safe]

```sh
rm -rf ~/lockin-try ~/lockin-try.before-restore-* ~/lockin-try.undone
/opt/lockin/scripts/restore.sh ~/"$new" --data ~/lockin-try --no-service --incident
ls ~/lockin-try/auth.json ~/lockin-try/displays.json ~/lockin-try/setup-code 2>&1
sqlite3 ~/lockin-try/lockin.db "SELECT COUNT(*) FROM host_sessions; SELECT COUNT(*) FROM teams WHERE token_hash IS NOT NULL; SELECT COUNT(*) FROM venue_teams WHERE key_hash IS NOT NULL; SELECT COUNT(*) FROM nights;"
/opt/lockin/lockin setup-code --data ~/lockin-try
```

**Expect:** the restore prints the three `--incident` lines; `auth.json`, `displays.json` and `setup-code` are all "No such file"; the counts are `0`, `0`, `0` and the same number of nights as in A8 (data untouched); `setup-code` prints a new code. Run the throwaway server as in A8 step 3: `/host` now asks for the setup code and a new password, and `/display` shows a pairing code. Stop it and tidy up:

```sh
rm -rf ~/lockin-try ~/lockin-try.before-restore-* ~/"$new"
```

### A11. A real restore and rollback on the live folder [Live data, optional]

A8 to A10 cover the archive checks, sign-outs, `--incident` and the rollback moves. This step adds only the stop/start on the real service. Do it only with the owner's go-ahead, between nights, with nobody using the console.

```sh
sudo systemctl start lockin-backup && journalctl -u lockin-backup -n 2 --no-pager
new=$(sudo ls /var/lib/lockin/backups | grep 'tar.gz$' | tail -1)
sudo /opt/lockin/scripts/restore.sh /var/lib/lockin/backups/"$new"
curl -s http://127.0.0.1:$PORT/api/ping; echo
```

**Expect:** a fresh backup, then the restore of that same backup; Lock-In answers; the console asks everyone to sign in again; quizzes, history and paired displays are as before. To roll back to the folder as it was a minute ago:

```sh
aside=$(sudo ls -d /var/lib/lockin.before-restore-* | tail -1); echo "$aside"
sudo systemctl stop lockin-backup.timer lockin
sudo mkdir -m 700 /var/lib/lockin.undone-$(date -u +%H%M%S)
sudo bash -c 'shopt -s dotglob; d=$(ls -d /var/lib/lockin.undone-* | tail -1); for e in /var/lib/lockin/*; do [ "$(basename "$e")" = backups ] || mv "$e" "$d/"; done'
sudo bash -c "shopt -s dotglob; mv $aside/* /var/lib/lockin/ && rmdir $aside"
sudo chown -R lockin:lockin /var/lib/lockin
sudo systemctl start lockin lockin-backup.timer
curl -s http://127.0.0.1:$PORT/api/ping; echo
```

**Expect:** Lock-In answers and the console works (sign in again). Delete the `undone` folder once happy. **Do not** try `--incident` on the live folder: it removes the password and every pairing.

### A12. Release provenance [Safe]

On the laptop (needs the GitHub CLI signed in):

```sh
v=v0.4.5
curl -fsSLO "https://github.com/go4cas/lockin/releases/download/$v/lockin-deploy.tar.gz{,.sha256}"
sha256sum -c lockin-deploy.tar.gz.sha256
gh attestation verify lockin-deploy.tar.gz -R go4cas/lockin --signer-workflow go4cas/lockin/.github/workflows/release.yml --source-ref refs/heads/main
```

**Expect:** `OK`, then `✓ Verification succeeded!` (LI-SEC-04). In GitHub: Settings, Rules, the "Release tags" ruleset is active on `refs/tags/v*`; Settings, General, "Immutable releases" is on; Settings, Advanced Security: secret scanning and push protection on; your account has two-factor authentication on.

## Part B: from the laptop (about 30 minutes)

### B1. HTTPS and headers [Safe]

```sh
curl -sI http://quiz.example.com/ | head -3
curl -sI https://quiz.example.com/host/login | grep -iE '^(HTTP|strict-transport|content-security|x-content-type|referrer-policy|permissions-policy|cache-control)'
curl -sI https://quiz.example.com/api/ping | grep -iE '^(HTTP|cache-control)'
```

**Expect:** plain `http` answers `301`/`308` to `https` (Cloudflare, Always Use HTTPS); `/host/login` has `strict-transport-security: max-age=31536000`, a `content-security-policy` with `frame-ancestors 'none'`, `x-content-type-options: nosniff`, `referrer-policy: no-referrer` and a `permissions-policy`; the API says `no-store`. (`/host` itself answers `302` to the sign-in page, so check `/host/login`.)

If plain `http` answers `200`, Cloudflare's Always Use HTTPS is off for the zone. On a domain other sites share, turn it on only for this hostname: Rules, Redirect Rules, the "Redirect from HTTP to HTTPS" template, with the filter `http.host eq "quiz.example.com"`.

Then sign in to the console in Chrome, open DevTools, Application, Cookies.

**Expect:** the sign-in cookie is called `__Host-lockin_host`, with Secure and HttpOnly ticked (SA-13). No cookie of the old name `lockin_host`.

### B2. Forwarded IPs [Careful: two failed sign-ins]

1. On a phone **on mobile data** (Wi-Fi off), open `https://quiz.example.com/cdn-cgi/trace` and note the `ip=` line: that is the address Cloudflare sees.
2. On the same phone, open `/host` and sign in with a wrong password once.
3. From the laptop, a sign-in with a made-up forwarded address:

   ```sh
   curl -s -X POST https://quiz.example.com/api/auth/login -H 'Origin: https://quiz.example.com' \
     -H 'Content-Type: application/json' -H 'CF-Connecting-IP: 203.0.113.7' -d '{"password":"wrong-on-purpose"}'; echo
   ```

4. On the server:

   ```sh
   journalctl --namespace=lockin --since "10 min ago" | grep sign_in_failed
   ```

**Expect:** one `Security: sign_in_failed from <the phone's ip=>` line and one from the laptop's own public address. Never `127.0.0.1`, `::1` or `203.0.113.7` (Cloudflare replaces the header, and Lock-In believes it only from loopback; SA-06). If Cloudflare refused step 3 outright, that is a pass too.

### B3. Host password rotation [Careful]

You need two browsers signed in to the console: the laptop (A) and a phone or second browser (B).

1. On A: **Password** (beside Sign out). Type the current password and a new one, and save.
2. On B: click anything in the console.
3. On B: sign in with the **old** password, then with the **new** one.
4. On A: keep working (open Quizzes).
5. On the server: `journalctl --namespace=lockin --since "10 min ago" | grep -E "password_changed|signed_in|sign_in_failed"`

**Expect:** A stays signed in; B is sent to the sign-in page; the old password is refused and the new one works; the log has `password_changed`, then `sign_in_failed` and `signed_in` for B. Store the new password in your password manager. (Optional, [Careful]: the forgotten-password route, `sudo -u lockin /opt/lockin/lockin reset-password --data /var/lib/lockin`, signs everyone out and prints a setup code; choose a password with it at `/host`.)

### B4. Clips need a key [Careful: one restart]

Do this on a test night with a quiz that has a clip (Full tour, round 3, "Shapes video"), when that question is on the display.

1. On the laptop, in the signed-in console: Night menu, **Open display**. In that window open DevTools, Network, filter `media/q`, and press **Play on display**. Right-click the clip's request, Copy, Copy URL. It ends in `&k=…`. On the laptop:

   ```sh
   CLIP='<paste the URL>'
   curl -s -o /dev/null -w '%{http_code} %{content_type}\n' "$CLIP"
   curl -s -o /dev/null -w '%{http_code}\n' -H 'Range: bytes=0-99' "$CLIP"
   curl -s -o /dev/null -w '%{http_code}\n' "${CLIP%&k=*}"
   curl -s -o /dev/null -w '%{http_code}\n' -H 'Range: bytes=0-99' "${CLIP%&k=*}"
   curl -s -o /dev/null -w '%{http_code}\n' "${CLIP%&k=*}&k=0000"
   curl -sI "$CLIP" | grep -iE '^(content-security|cache-control|accept-ranges)'
   ```

   **Expect:** `200 video/…`, then `206`; without the key, with a Range and without, and with a wrong key: `404`, `404`, `404` (LI-SEC-02). The headers show a sandboxed `content-security-policy`, `cache-control: private, max-age=3600` (private: Cloudflare never keeps a copy) and `accept-ranges: bytes`.

2. On a phone in the night: the question shows a line instead of the video. (Optional: join from a private laptop window and, in DevTools, Network, WS, the `state` frames for that question show `"url":null`.)
3. Restart Lock-In on the server (`sudo systemctl restart lockin`). Run the first `curl` again.

   **Expect:** `404` (the key's secret changed with the restart). The display reconnects by itself and **Play on display** plays the clip again with a fresh key.

## Part C: shared Wi-Fi under guest pressure (at home, about 20 minutes)

This checks LI-SEC-03 for real: strangers on the venue's Wi-Fi fill the free places, and the host, the display and the teams still get back in. It uses `scripts/recheck-guests.ts` from the repo, which needs [Bun](https://bun.sh) on the laptop.

**[Careful]** Do this **at home, never at the pub or during a real night**: for two minutes, a new phone on that Wi-Fi can't join. The script paces itself under the Cloudflare rule, so Cloudflare should not block your address; if it does, it is for 10 seconds.

Set up on the home Wi-Fi: the laptop, two phones and (if you can) the TV. Open a test night on the Quick demo, pair the display, join with **phone 1** as a team. Leave **phone 2** on the home screen, not joined.

1. On the laptop, in the repo folder:

   ```sh
   bun scripts/recheck-guests.ts https://quiz.example.com --pending 35 --guests 0
   ```

   **Expect:** about `opened: 30   refused: 5`. Wait a minute (so the Cloudflare rule's window is clear), then:

   ```sh
   bun scripts/recheck-guests.ts https://quiz.example.com --guests 65 --hold 150
   ```

   **Expect:** `welcomed: 60   busy (1013): 5` (fewer welcomed if other guests are on the Wi-Fi; one may show as `no answer`). Then it holds the 60 guest places. If many show as `other`, the line under it gives the reason: refusals before Lock-In (Cloudflare) mean the run was too fast for the Cloudflare rule; wait a minute and run it again with `--rate 1`.

2. While it holds (the script counts down):
   - **Phone 1** (a team): lock the screen for 30 seconds and open it again, or reload the page. **Expect:** back in as the same team, answers kept.
   - **Console:** reload the page. **Expect:** it reconnects and works (hosts have their own 40 places).
   - **Display** (paired): reload it. **Expect:** back on the lobby, still paired.
   - **Phone 2** (no team yet): scan the QR code. **Expect:** it can't get in yet (it keeps trying to connect). This is the designed limit, not a fail.
3. When the script says `Done`, look at phone 2 again. **Expect:** it reaches the join page within a few seconds and can join.
4. On the server: `journalctl --namespace=lockin --since "10 min ago" | grep connection_refused | tail -3`. **Expect:** `too many sockets` and `too many guests` lines from your home address (summed up per 10 seconds).

## Part D: settings and helpers (about 40 minutes)

Use copies of the demo quizzes (Quizzes, ⋯, **Duplicate**), so the demos stay as they are.

### D1. One real Open Trivia DB import [Safe]

In the builder, on a copy: add a round, **Import from Open Trivia DB**, pick a category, a difficulty and 5 questions, and import.

**Expect:** 5 questions appear in the round, marked as from Open Trivia DB; the round is **Ready** (or says what to fix). When one is asked on a test night, the display shows the Open Trivia DB credit line, and the phone's credits mention it. If it says "Can't reach Open Trivia DB", note the browser and network (the browser fetches it directly, not the server).

### D2. AI help against the real Anthropic API [Careful: costs a few cents]

1. On the server: `journalctl --namespace=lockin --since "7 days ago" | grep "AI help:" | tail -1`. **Expect:** `AI help: an API key is set; …` (never the key itself).
2. In the Anthropic Console: the key's workspace has a monthly spend limit set.
3. Console, Venue settings, **AI help**: press **Test the key**. **Expect:** a pass, and the status "On" or "Off" (never "Key not working" or "Can't reach Anthropic"; for those, see [RELEASE.md, AI help](RELEASE.md#ai-help)). The **Monthly limit** shows $5 (or what you chose).
4. Switch on **Use AI help**, Brewmaster, Bouncer, the Ref and the Regular, and Save.
5. **Brewmaster:** in a copy, add a round titled for example "Famous bridges", **Brew questions with Brewmaster**. **Expect:** new questions in the round, marked "Questions from Brewmaster", within about a minute.
6. **Bouncer:** **Check questions with Bouncer** on that round. **Expect:** "What Bouncer found", with any problems and a way to apply fixes.
7. **The Ref and the Regular:** run a test night on a Quick demo copy with two phones. On question 1 answer "Pariss". At marking, **Expect:** "The Ref is looking at these answers…", then a **Likely right** badge with a reason on the near miss. After a leaderboard, **Expect:** the display's commentary line, sometimes written by the Regular.
8. Back in AI help: the cost table lists calls for each helper you used and a small total (a few cents). **Expect:** the spend went up and the status is still "On". The next day, compare with the Anthropic Console's usage page: the same order of size.
9. Switch off what the venue won't use, and Save.

The hard stop (each call reserves its worst case before it is sent, LI-SEC-07) is covered by `tests/ai/service.test.ts`; the smallest limit is $1, so it is not tried by hand.

### D3. No timer [Careful: a setting on a copy]

On a Quick demo copy: Settings, **Timer per question: No timer**. Run a test night with one phone.

**Expect:** no countdown on the display, the phone or the console; the console says "No timer: the question stays open until you lock it."; the question stays open (and the phone can change its answer) until **Lock now**; a tie-breaker also has no timer. Then set it back to **Count down** on a second run: the countdown is back.

### D4. Marking setting [Careful: a venue setting]

Venue settings, **Quiz defaults**, **Marking, every night**: choose **Just mark them right**, Save. Run a round on a Quick demo copy with an exact answer ("Paris") from one phone and a near miss ("Pariss") from another.

**Expect:** at marking, "Paris" shows a **Right** badge with a **Change** link and no buttons; "Pariss" still has Accept and Reject; the reveal waits only for "Pariss". Switch back to **Show Accept and Reject** (or keep whichever Cas prefers) and Save.

## Part E: real devices (about 1 hour 30 minutes)

Run the [device review script](REVIEW-SCRIPT.md): **Run 1** (Quick demo) and **Run 2** (Full tour) with the TV, the console laptop and three phones (an iPhone, an Android, one on mobile data), and the checks in [RELEASE.md section 10](RELEASE.md#10-before-the-first-night). On top of it:

- **E1. Google TV clip [Safe].** In Run 2, round 3, "Shapes video": press **Play on display**. **Expect:** the clip plays on the TV with sound, after at most **one** OK press on the remote ("Press OK" is shown if the TV needs it). Then **Pause clip**, **Restart**, and the "Nursery rhyme" sound clip through the TV or pub speakers. Write down the casting device, its browser and whether OK was needed.
- **E2. A restart mid-night [Careful].** During Run 1, round 2, run A4 on the server. **Expect:** every screen reconnects within seconds and the night carries on at the same question.
- **E3. Console and phone apps [Safe].** The console installs from Chrome or Edge and opens in its own window; one iPhone and one Android add the quiz to the home screen and it opens full screen.

## Sign-off

**Go for `v1.0.0`** when every step is a pass or has a note that the owner accepts, and none of these failed: A2 (port), A5 (modes), A8 to A10 (restores), B1 (HTTPS), B2 (forwarded IPs), B3 (password), B4 (clip key), C (guests), E1 (Google TV clip).

Report fails in the project's UI-bugs thread (devices and screens) or as a new finding in NOTES (server and security), with the step number, what you saw and the output or a photo. Fixes then get a short re-run of just the failed steps.

## Pass/fail sheet

Print this, or tick it in a copy. P = pass, F = fail, N/A = not run (say why).

| Step | What | P / F / N/A | Notes |
|---|---|---|---|
| A1 | Version and health | | |
| A2 | Port private, firewall, laptop can't reach the port | | |
| A3 | Service hardening (score: ___) | | |
| A4 | Kill and restart | | |
| A5 | File modes and owners, key unreadable by `lockin` | | |
| A6 | Log retention, no secrets in logs | | |
| A7 | Backup, off-site copy, R2 bucket private | | |
| A8 | Restore into a copy, throwaway server works | | |
| A9 | Rollback in the copy | | |
| A10 | `--incident` restore into a copy | | |
| A11 | Live restore and rollback (optional) | | |
| A12 | Attestation, tag ruleset, immutable releases, secret scanning, 2FA | | |
| B1 | HTTPS redirect, headers, `__Host-` cookie | | |
| B2 | Forwarded IPs in the log | | |
| B3 | Password rotation | | |
| B4 | Clip needs a key; new key after restart | | |
| C | Guest pressure: limits hold, team, display, console get back in | | |
| D1 | Open Trivia DB import | | |
| D2 | AI help: key test, Brewmaster, Bouncer, Ref, Regular, spend | | |
| D3 | No timer | | |
| D4 | Marking: Just mark them right | | |
| E | Review script Run 1 and Run 2, RELEASE.md section 10 | | |
| E1 | Google TV clip with sound after one OK | | |
| E2 | Restart mid-night | | |
| E3 | Console app and phone home screen | | |

Checked by: __________  Date: __________  Version: __________  Verdict: Go / No go
