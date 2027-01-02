Engine (Hermes Agent) changes made on the reference install on 6 Nov 2026: per-chat SSH ControlMaster sockets (tools/environments/ssh.py), configurable
persona branding (hermes_cli/branding.py, used by default_soul.py and prompt_builder.py), turn_finalizer fallback
notice, and matching tests. Verified then with the engine's pytest: 180 passed, 0 related failures. Step 16 of
`scripts/apply-skill-patches.mjs` still copies `branding.py` to `hermes_cli/`; the patch itself is retired (below).

## Retired: 2026-11-06-tonight.patch (12 Nov 2026, now `retired/`)

Every deploy printed `! MISFIT 2026-11-06-tonight.patch` in the engine update check. Checked read-only on both live engines
(same commit bf0203a794, v0.22.5): the patch reverse-applies on each live engine (in place) and applies cleanly to the bare
commit (`git apply --cached --check`), but never inside a run of the steps: step 8 (the engine wording rename) and the
prompt_builder and turn_finalizer steps rewrite its context lines before step 16, so on a clean update it always failed and
changed nothing. Its content reaches a clean engine through `2026-11-11-engine-hand-edits.patch` (step 17b), whose base is
exactly "clean engine plus the steps without this patch"; the engine update check passing with the MISFIT showing proves the
update copy equals the live engine without it. So the git apply was a no-op on every path: step 16 now only copies
branding.py. The file is kept in `retired/` for the record; step 17b reads only this folder's own `*.patch` files.

## Retired: step 5 "port-reuse" (12 Nov 2026)

`plugins/platforms/whatsapp/bridge_ownership.py` `port_is_free` sets `SO_REUSEADDR` itself upstream (engine commits
155588754a "reuse bridge ports after restart", 1848982075 "POSIX-only reuse in the probe", 7d9f04469b docs), in both live
engines. Our text replacement no longer matched the new code, so every deploy printed `MISFIT port-reuse` and the go-live
step ended with exit 3 ("! skill patches: see the message above (exit 3)" on P&P). The step is removed.

## 2026-11-06-shared-skills.patch (applied by step 17)

Skills for everyone. Every agent also reads the main profile's `skills/` folder (installed once) as its
lowest-precedence tier. Which shared skills an agent may see is data: `<HERMES_HOME>/skills-scope.json`

```json
{"skills": {"productivity/my-private-skill": ["default"], "creative/brand-kit": ["default", "shop-agent"]}}
```

Listed skills are visible only to the listed agents; unlisted skills are universal. No scope file = no shared
tier (fails closed, nothing private leaks). An agent's own copy always wins over the shared one, and
`skill_manage` on a shared skill first copies it into the agent's own `skills/` (copy-on-write), so the shared
skill is never changed by another agent. `skills.shared: false` in an agent's config turns the tier off.
Since 23 Dec 2026 aqeelOS keeps this tier off: it puts `skills-scope.json` aside (`agent-defaults.mjs`), because nothing kept that
file in step with `skills-policy.json` and agents could read skills they were not given. Agents get their skills as copies only.
Tests: `tests/agent/test_shared_skills.py`.

## 2026-11-11: what the live engines had beyond these patches (applied by step 17b)

Found by simulating an engine update on a clean copy (the live engine's commit, then every step of
`scripts/apply-skill-patches.mjs`) and comparing with the live engines on Elkiya and P&P.

- `2026-11-11-engine-hand-edits.patch` (19 files): edits made by hand on the live engines that no step re-applied, so
  the next engine update would have dropped them. Every channel grant listed and revocable (gateway/pairing.py), a silent
  pairing request for strangers and no second transcription of a voice note (gateway/run_inbound.py), Telegram retrying a
  stale session instead of giving up (adapter.py), titled sessions resumed with their launch flags, schedules not wrapping
  replies (wrap_response false), shared-skills guards in file_sync.py and credential_files.py, the WhatsApp bridge's
  group_watch.js and inbox_log.js add-ons, and the content of `2026-11-06-tonight.patch` (per-chat SSH sockets, persona
  branding, the fallback-notice setting).
- `2026-11-11-telegram-cross-topic-digest.patch` (3 files): Elkiya's Telegram cross-topic digest. P&P gets it at its
  next update step.
- `2026-11-06-tonight.patch` no longer fit a clean engine of this version, so step 16 warned "6 Nov patch does not fit" until
  12 Nov, when its git apply was retired (see "Retired" above). Keep branding.py here (step 16 still copies it).
- Since 11 Nov this runs in every deploy check (ENG-3): `scripts/engine-sim.sh` makes two throwaway copies under /tmp
  (a clean update of the live engine's commit, and the live engine itself), runs every patch step on both with HOME
  pointed at each copy, and fails the deploy with the names of the files that differ. Allowed differences are listed in
  `known-differences.txt` (today only gateway/platforms/webhook.py). To look at one by hand on the box:
  `ENGINE_SIM_KEEP=1 bash ~/apps/hermes-ui/scripts/engine-sim.sh`, then diff the two copies it names.
- Proof (11 Nov): on Elkiya, a simulated update plus these patches gives every file exactly as live; both live engines
  already have both patches (git apply --reverse --check), except the Telegram digest on P&P.

## Layered patches (12 Nov 2026)

A later patch can change lines an earlier one added (`2026-11-12-delivery-probe-document` on `2026-11-11-delivery-probe`). Then the earlier one fails `git apply --reverse --check` on the live files although it is in place, and every deploy warned "does not fit this engine version". Step 17b (`scripts/engine-patch-layers.mjs`) now decides for the whole ordered list: on a scratch copy of only the files the patches touch it reverse-applies from the newest down, and a patch that reverses is in place. The rest are applied oldest first; one that cannot be applied still warns. Test: `scripts/engine-patch-layers.test.mjs`. `engine-sim.sh` runs the same script, so the engine update check agrees.

## 2026-11-11-harness-idle-stop.patch (OPS-16, applied by step 17b)

The browser helpers of `browser_exec` (`python -m browser_harness.daemon`, one per named browser session) never exit by
themselves, not even when their Chrome closes under them, and the engine stopped them only at a profile's cleanup or at
exit when an agent-browser session was still open. A long-lived gateway therefore left about one per agent per day
(Elkiya, 10 Nov: 35 of ~45 MB, every one's Chrome long gone). The patch (tools/browser_use_cli.py,
tools/browser_tool_lifecycle.py, marked `aqeelos:harness-idle-stop`):

- the browser cleanup thread stops a daemon after 30 minutes without a call (`HARNESS_DAEMON_IDLE_S`, or
  `BROWSER_INACTIVITY_TIMEOUT` when longer), never one with a call running; the next call starts one again;
- `browser_exec` starts that cleanup thread (a CDP override or cloud browser never did);
- at exit the daemons are stopped even when no agent-browser session is left.

Tests (11 Nov, on a clean worktree of the Elkiya engine with the patch): the engine's browser tests that touch these
functions, 200 passed, 1 skipped; plus a check of the idle rule. Daemons of a process that died first are stopped by the
root script's janitor (`harness_sweep` in scripts/agent-users.sh). It takes effect after the engine restarts.

## 2026-11-12-mcp-oauth-no-retry.patch (OPS-18, applied by step 17b)

A tool server that signs in with OAuth and has no sign-in on disk (Slack on Elkiya, nobody ever signed in) was tried again by
every discovery pass of a gateway that cannot ask a person: "MCP OAuth setup failed ... non-interactive environment and no
cached tokens", one WARNING every five minutes, 295 errors in 24 hours. `tools/mcp_tool_discovery.py` now skips such a server
(`_oauth_signin_pending`) until its tokens file exists; signing in writes it and the next pass connects. A gateway with the
dashboard's sign-in flow, or a terminal, keeps the normal path. The same file is on both live engines (same md5), and the patch
applies to it cleanly; it takes effect after the engine restarts. aqeelOS still shows the missing sign-in as one Health item.

## Telegram over IPv4 (OPS-18): no patch, the engine's own setting

`network.force_ipv4: true` in config.yaml (engine default false; `hermes_constants.apply_ipv4_preference` makes name lookups
answer IPv4 first, read when the gateway starts) is what the engine offers for a box whose IPv6 has no route (Elkiya:
`curl -4 https://api.telegram.org/` answers in 0.7 s, `curl -6` cannot connect; about 100 Telegram warnings an hour from the
dual-stack path). aqeelOS writes it itself: `app/net-prefer.mjs` probes a real connection to api.telegram.org:443 over IPv4 and
over IPv6, and `app/agent-defaults.mjs` sets the key for every agent when only IPv6 fails (engine restarts in the quiet hours).

## 2026-11-12-channel-resume-continue.patch (applied by step 17b)

A Telegram or WhatsApp chat whose turn a restart cut off (a deploy, the nightly update, a crash) was picked up by the engine's
own boot recovery (`gateway/run_startup.py` `_schedule_resume_pending_sessions`, the chat's `resume_pending` mark; a reply that
was already stored is delivered, not regenerated) but with the interactive wording of `build_resume_recovery_note`: "report that the
session was restored and ask what they would like to do next". The patch adds `agent.gateway_resume_continue` (default false,
bridged to `HERMES_RESUME_CONTINUE`; files `gateway/run.py`, `gateway/run_turn_runner.py`, `hermes_cli/config_defaults.py`, marked
`aqeelos:channel-resume-continue`). When it is true the note instead says: you were interrupted by a restart at HH:MM (the mark's
time, in the engine's timezone); continue the person's last request in this chat; check what already went out before repeating it;
never send the same thing twice; no "session restored", no "what next?". Real text from the person while the mark is pending still
wins (the note then only wraps their message, as before). Nothing else changes: once only (the mark is cleared after a successful
turn), the engine's own restart-loop breaker, and `agent.gateway_auto_continue_freshness` as the age limit.
aqeelOS switches the flag on for every agent and sets the freshness to the install's `resumeMaxHours` (`app/agent-defaults.mjs`), and
watches the marks (`app/resume.mjs` kind `channel`, read from `gateway_routing` in each agent's state.db) to count them on Health.
Checked 12 Nov on both live engines (same commit bf0203a, same md5 for the three files on Elkiya and P&P): `git apply --check` clean
on each live engine and on a clean checkout of that commit with the Telegram digest patch applied before it.

## 2026-11-12-delivery-probe-document.patch (issue i19b649d9, applied by step 17b)

The delivery probe (`scripts/whatsapp-bridge/probe_watch.js`, 11 Nov patch) only downloaded pictures. A document probe now
downloads the file too and counts as arrived only when it starts with `%PDF` (`ok`, `bytes`, `type: document` in
`<session>/../probes/<id>.json`). aqeelOS uses it to prove that the protocol PDF path works end to end:
`node scripts/delivery-check.mjs <agent> --document`. Applies on top of the 11 Nov probe patch; takes effect after the engine's
WhatsApp bridge restarts.

## 2026-11-12-delivery-probe-document-caption.patch (applied by step 17b)

First live document check (12 Nov, Elkiya): Kirimdev said "delivered" but the bridge recorded nothing. WhatsApp wraps a document
that has a caption in `documentWithCaptionMessage`, and `probe_watch.js` looked only at the plain `documentMessage`, so it never
saw the `aqeelos-probe:` mark (the message even went on to the agent). `inner()` now unwraps it. Applies on top of the
`delivery-probe-document` patch; takes effect after the engine's WhatsApp bridge restarts.

## 2026-11-12-route-order.patch (route order, applied by step 17b)

A run asked for one model stayed on its vendor only by accident: the fallback list fired on the first failed call, whatever it was
(Elkiya, 9 to 12 Nov: 9 of 34 fixer runs that asked for Claude ran on GPT or Gemini, about $15.77; 241 chat and schedule replies on a
fallback; P&P pixel-agent: 483 switches to Gemini on an engine ValueError). The patch adds `agent/aqeelos_route.py` (pure, no engine
imports) and one hook in `try_activate_fallback` (`agent/chat_completion_helpers.py`); the two callers that know the error text
(`turn_api_error.py`, `turn_recovery.py`) pass it as `message=`. The order:

1. a different vendor is only tried when the ACCOUNT failed (billing, used up, signed out, refused). A timeout, an overload, an engine
   error, or the relay's "Server is temporarily limiting requests (not your usage limit)" 429 (classified as billing) never moves the run;
2. not while another signed-in account of the agent's pool has room for the same model: the app (accounts.mjs poolRoom, backup-models.mjs)
   moves the agent there. The app says so in `<home>/aqeelos-route.json` (written every 5 minutes; the engine ignores one older than 15);
3. a background run (fixer `AQEELOS_FIXER=1`, schedule `platform=cron`) waits when the provider's reset is within `waitMinutes`;
4. then the owner's explicit list (`fallback_providers`, written from Models › If an account fails), in its order; else the run stops and
   the reply says why.
5. one exception to 1 (2 Dec 2026, layered on top in `2026-12-02-route-person-waiting.patch`): a chat whose retries are all spent uses
   the owner's list (step `person-waiting`), because a person
   is waiting. Elkiya, 2 Dec: Donna answered Finances "I couldn't reach any of my models" three times, during a 9-minute Claude throttle
   ("a short limit, the account is fine") and a stream error, while GPT-6 Luna had room. Only the call after the retries
   (`turn_api_error.settle_unrecovered_error`, `final=True`) may do this, so a short blip still retries on Claude. A candidate refused
   by an earlier eager switch in the same cycle is offered again there (`agent._aq_refused_index`). A fixer or schedule still stops and runs later.

Every switch and every refusal is a line in `<home>/logs/route-switches.jsonl` (asked model, actual model, reason, step, kind chat /
schedule / fixer). The app reads them (backup-models.mjs) for Health (System › Health › Tools and schedules, the fixer card), Usage
(Model switches) and one Health item when an agent has been answering on a fallback for `route.fallbackHours` (default 3). Settings, in
`team-policy.json`: `route.waitMinutes` (default 15, 0 = never wait) and `route.fallbackHours`. Tests: `tests/agent/test_aqeelos_route.py`
(12 cases, run on Elkiya's Python in memory: 12 passed) and `scripts/route-order.test.mjs`. Not covered: auxiliary calls (title
generation) still walk `fallback_providers` in `agent/auxiliary_client.py`.

## 2026-11-19-drain-counts-delegations.patch (EN-11, issue i90830fb0, applied by step 17b)

Background delegations (`delegate_task` with async children) were killed by every engine restart: their children run on the
delegation executor, outside `_running_agents`, and the gateway's work totals did not count them (Elkiya, 11 Nov: two overnight
delegations of 4 children each ended "interrupted" after 12-28 min; the drain logged `active_at_start=0`). The patch
(`gateway/run_shutdown.py`, marked `aqeelos:drain-delegations`) adds `_active_async_delegation_count()` (the engine's own
`tools.async_delegation.active_count()`, 0 if it cannot be read) to `_active_work_count` (the `active_agents` in `/api/status`, which
aqeelOS's `engineAgents()` waits on before it restarts the engine, and the idle exit), to the drain's "deferred" figure and to
`_awaitable_work_count` (the engine's after-turn restart wait). Every wait keeps its own cap, so a stuck delegation cannot hold a
restart for ever (the engine's stale-delegation monitor also ends stalled ones). From the Fixer's `fixer-patches/i90830fb0-try2.patch`
(only the paths changed, `hermes-agent/` dropped). Checked 19 Nov, read-only: `git apply --check` clean on the live engines of Elkiya and
P&P (commit bf0203a794) and `--cached` on that clean commit; the patched file compiles with the engine's Python. Takes effect after the
engine restarts. Not covered by an engine test yet.

## 2026-11-19-whatsapp-observe-group.patch (issue i874dba65, applied by step 17b)

`plugins/platforms/whatsapp/adapter.py`: in a WhatsApp group set to reply only when tagged (`require_mention`), an untagged
message used to be dropped before anything stored it, so the agent never knew what the group said (Donna in the Remoruy.id
group, 19 Nov 2026). Now `_observe_group_message` appends it to `<hermes home>/aqeelos-observed/whatsapp/<chat>.jsonl`
(newest 300 kept, mode 600) when the group is allowed; the agent is not run. `extra.observe_unmentioned_group_messages: false`
turns it off for an agent. The `aqeelos-group-context` plugin adds the last 72 hours of that file (40 messages at most) as
context before a reply in that group; `whatsapp: {group_context: false}` in an agent's config.yaml turns that off.

## 2026-11-29-telegram-reply-expected.patch (applied by step 17b)

The engine's Telegram adapter (v0.22.5) never set `MessageEvent.reply_expected`, so `gateway/response_filters.py`
`silence_allowed` refused a bare `[SILENT]` on every human Telegram turn and `gateway/run_turn_persistence.py` posted its
"The model returned only a silence marker" fallback into the chat instead. An agent told to stay silent on anything that is
not its job, in a group topic admitted by `free_response_topics`, therefore posted that error into the team group (Elkiya,
28 Nov 2026: three times). Slack already had the rule (`_slack_reply_expected`). The patch adds
`TelegramAdapter._telegram_reply_expected` (marked `aqeelos:telegram-reply-expected`) and passes it in `_build_message_event`:

- True for a group message that @mentions the bot (also `/cmd@botname`), replies to the bot, or matches a wake word;
- False for any other group message in a `free_response_chats` chat or a `free_response_topics` topic (admitted only because
  of that), so a bare silence marker stands there and nothing is sent;
- None (unknown, the visible fallback stays) for DMs, channels, groups that need no mention, and an adapter whose bot is not
  known yet (some engine tests build one without `_bot`).

Test: `tests/gateway/test_telegram_reply_expected.py` (in the patch; 10 cases, through `_build_message_event` and one real
handler). Run 29 Nov on a scratch copy of Elkiya's live engine with its own Python (pytest from a /tmp target folder, the engine
venv has none): 10 passed, 8 of them fail without the change. The engine's Telegram and silence tests (tests/gateway/test_telegram_*,
tests/plugins/platforms/telegram, tests/plugins/test_telegram_*, test_gateway_silence_tokens): the same 114 failures with and
without the patch (they fail on this box either way), nothing new. `engine-sim.sh` with the patch: passes on Elkiya and P&P.
Takes effect after the engine restarts.
P&P (v0.23.3, caafe538): upstream sets `reply_expected` itself (`telegram_context.py` `group_reply_expected`, which also lets
unaddressed group chatter without a "?" stay silent), so `v0.23.3/` holds an empty copy and step 17b counts it as in place.

## v0.23.3: the same fixes for the newer engine (21 Nov 2026, AU-21)

On 20 Nov an "Update tonight" moved P&P's engine from v0.22.5 (bf0203a) to v0.23.3 (caafe538), 17,312 upstream commits later.
8 of these patches no longer applied, so P&P ran without them and every deploy failed its engine check. `v0.23.3/` holds the
same fixes written for that version's code, under the same names. The patch steps (17 and 17b, `engine-patch-layers.mjs`
`applyWithVariants`) use the original when it is in place or applies, else the first version copy that is in place or applies
(newest version folder first), else report a misfit. A copy with no diff in it means upstream does that fix itself there.

- shared-skills: the same code; only the `import os` hunk moved (upstream added imports around it).
- engine-hand-edits: persona branding (the "You run on X" line is gone upstream, so nothing to brand there), skills cache key,
  fallback notice, schedules not wrapped (upstream's `_should_wrap_cron_response`; a broken config still wraps), channel grants
  listed and revocable (both pairing folder layouts; a revoke also clears the running adapters' allowlists), the silent request
  for strangers (People waiting), titled sessions keep their launch flags, Telegram retries a stale session (now the class
  attribute `MAX_POLLING_CONFLICT_RETRIES = 1000`), the WhatsApp bridge add-ons, per-chat SSH sockets, the shared-skills guards.
  Not needed: the voice note transcribed twice (upstream fixed it). Also recognises the real old default SOUL.md ("You are
  Hermes Agent…"), which the wording step had renamed out of the legacy list, and the engine tests that check our behaviour
  (strangers filed silently, Telegram retries, the brand in restart and settings messages) are updated to it.
- harness-idle-stop: `tools/browser_tool_lifecycle.py` became `tools/browser_session_lifecycle.py` (`_janitor`); the stop at
  exit is upstream's own now.
- uploads-readable: the same chmod in `stream_upload_to_path`.
- route-order: the same gate; the codex app-server call site moved. `aqeelos_route.active()` keeps it on in every real run and
  off only inside the engine's own test sandbox (HERMES_TEST_SANDBOX_HOME), so upstream's fallback tests still test upstream.
- whatsapp-observe-group: the same, on the new early return in the WhatsApp adapter.
- mcp-sse-event-cap and drain-counts-delegations: upstream does both (empty copies).

Engine updates now run only to a version every one of these fits (`app/engine-updates.mjs` fitCheck, `ENGINE_SIM_TARGET` in
`scripts/engine-sim.sh`), for Update tonight, Adaptive and the Update button alike.

### The text-edit fixes too (steps 14 and 15, 21 Nov 2026)
Not every engine fix is a .patch file. scripts/engine-fixes-patch.mjs (step 15) and scripts/kirim-signature-patch.mjs (step 14) make
small text edits, and on 21 Nov eight of them no longer found their place on v0.23.3. They only printed a warning, so the engine
check passed and P&P's live test caught two of them (audio-stt, hold-inbound-during-restart). Now:
- a fix that does not fit prints `MISFIT engine-fix <file>: <why>`, so the engine check before an update refuses that version;
- an edit may carry `alts` (the same change where the newer engine has it), and a fix whose code moved to another file has `ifHas`
  (it applies only where that text still is) plus an entry for the new file (replaced-db-log-once → persistence/sqlite/_holder.py,
  pool-prefer → agent/credential_pool_selection.py);
- scripts/engine-fixes.test.py and kirim-signature.test.py run against either engine; on v0.23.3: 19/19 and 9/9 with the fixes,
  0/19 and 2/9 without.

## 29 Nov 2026: a frozen loop lost two customer messages; a finished delegation retried for days (applied by step 17b)

Found on Elkiya (engine bf0203a). On 28 Nov at 22:49 WIB two WhatsApp messages from a customer reached the gateway for `sesa`
("Flushing text batch"), the event loop froze, and at 22:51 the liveness watchdog exited the gateway (code 75). The messages were
never admitted (`session_admissions` has no row for them), never answered and not replayed after the restart. Separately, since
27 Nov 09:50 WIB `gateway.log` had "Watch notification not admitted ... admission_conflict" about 2,300 times: three finished
background delegations (gym research for the Donna AI team topic) offered to their chat every minute, across restarts.

- `2026-11-29-watchdog-loop-stack.patch` (`gateway/shutdown_watchdog.py`, marked `aqeelos:watchdog-loop-stack`): the watchdog's dump
  never showed what blocked the loop. faulthandler prints at most 100 threads, newest first; the gateway runs well over 100 (18
  hosted-room drivers, 17 billion-context watchdogs, cron, MCP...), so every liveness dump since 25 Nov ended in "..." without the
  loop thread. The dump now writes the event loop thread's stack, the task it is running and the thread count first, then the
  faulthandler dump as before (file and stderr). v0.23.3 does this upstream (`loop_thread_id`): empty copy.
- `2026-11-29-inflight-inbound.patch` (`gateway/platforms/base.py`, marked `aqeelos:inflight-inbound`): an inbound message is
  journaled on disk (`<engine root>/aqeelos-held-inbound/<platform>-<key>.inflight-<pid>.lines`, next to the held-message files)
  from `handle_message` until its handling ends (the session task it started finishes, or the busy path queued it durably). The
  next engine replays the entries a dead engine left open, 45 s after its handler is set or on the first message: only when the
  message id has no admission in any agent's `state.db` (else the engine's own recovery owns it), younger than 6 h, not a command,
  and at most once (a message whose handling kills the engine again is not replayed a second time). The WhatsApp bridge, which has
  no token, is keyed by its session folder. Not covered: text still waiting in the adapter's batch window (a few seconds) when the
  engine dies. Tests: `tests/gateway/test_aqeelos_inflight_inbound.py`. v0.23.3 copy: the same code at the same places.
- `2026-11-29-shared-route-automation.patch` (`gateway/session_automation.py`, marked `aqeelos:shared-route-automation`): the cause
  of the endless retry. A wake (process notice, delegation result, heartbeat) is admitted by borrowing the route's last committed
  human envelope, and `snapshot_automation` refused unless that source equalled the wake's source exactly. The wake's source is the
  route's stored origin (its FIRST sender: AJ in topic 1), the envelope is the LAST human message (xvr), so in a group or forum topic
  several people share, every wake was refused for as long as someone else had spoken last. Checked on Elkiya's data: the two
  sources differ only in user_id and user_name and build the same session key; of 196 group automation admissions ever made, none
  had a last speaker other than the origin user. Now the sender fields are ignored outside DMs when both sources build the same
  session key; DMs and per-user group routes stay exact (the upstream drift tests still pass). v0.23.3 compares the session key
  upstream: empty copy.
- `2026-11-29-admission-conflict-bound.patch` (`gateway/run_notifications.py`, marked `aqeelos:admission-conflict-bound`): any other
  `admission_conflict` that never clears is no longer retried for ever. After `HERMES_ADMISSION_CONFLICT_RETRIES` (default 60, about
  an hour at the 60 s retry cap; 0 = off) conflicts of the same notice in one gateway run it counts as permanent: a watch event drops
  after `_MAX_COMPLETION_INJECTION_ATTEMPTS` (8) more, a durable delegation result spends one delivery attempt per refusal and its
  row converges to `dropped` (the result stays readable). Applies unchanged on v0.23.3.

Tests (29 Nov, on scratch copies, never the live engine): Elkiya, a clean update of bf0203a plus every step (`engine-sim.sh`: the
four patches apply, the update equals the live engine plus them), the engine's Python: the 18 new tests passed (they fail without the patches; the shared-topic test reproduces the refusal),
and 88 related gateway test files (busy, batching, platform base, watch notifications, admissions, watchdog) 615 passed; 4 failed only
in the parallel run on a copied live tree (one load-timing flake that passes alone, three subprocess tests that pass on the clean
simulated update). P&P, caafe538 the same way:
the new tests and the same 88 files, 773 passed, 0 failed. All take effect after the engine restarts.

Clearing the stuck delegation results: with the shared-route patch live, the first retry after the restart admits the three results
(deleg_5d4e0606, deleg_3ed5904e, deleg_883aebc2, finished 27 Nov 09:50 to 14:13 WIB) into topic 1 of the Donna AI team group, and
the agent posts them there. To drop them instead, mark them before the restart (main state.db, while the gateway runs is fine):
`UPDATE async_delegations SET delivery_state='dropped', delivery_claim=NULL, delivery_claimed_at=NULL WHERE delegation_id IN
('deleg_5d4e0606','deleg_3ed5904e','deleg_883aebc2') AND delivery_state='pending'`. With only the bound patch they drop by
themselves about 70 minutes after the restart.

## 2026-11-29-telegram-dedup.patch (applied by step 17b)

Packing topic, 29 Nov 2026: one Telegram message (same message id date) reached the agent twice, 7 h apart, and was stored twice in
the chat history. The engine's v0.22.5 Telegram adapter admitted every update it was handed, so a redelivery or an `edited_message`
with unchanged text became a new turn. The patch adds `TelegramAdapter._telegram_already_seen` (marked `aqeelos:telegram-dedup`):
a bounded in-memory map of (chat id, message id) to a hash of the text; `_handle_text_message` and `_handle_media_message` drop a
message whose entry matches. An edit that changes the text still passes. A restart forgets the map. Test:
`tests/gateway/test_telegram_dedup.py` (in the patch). Not copied to `v0.23.3/` (not checked against that engine).

## 4 Dec 2026: restart cut-offs, message bursts, a flaky Telegram IP, cron recovery's secret scope (applied by step 17b)

Found on ai-box (engine bf0203a, v0.22.5). Not copied to `v0.23.3/` (not checked against that engine). All take effect after the
engine restarts.

- `2026-12-04-restart-continue.patch` (`gateway/session_unattended_unknown.py`, `gateway/session_authority.py`, marked
  `aqeelos:restart-continue`). A restart, rollback or deploy that cut off a running Telegram/WhatsApp turn left its admission
  `unknown`; startup recovery answered `unknown_execution` (`recover_native_sessions`) and the drain logged "Session <id> paused:
  unknown_execution", so nothing the person sent afterwards ran until they typed `/discard`. The engine settled only automation
  turns this way (`settle_unattended_unknown`), and the boot auto-resume skips every session that holds a canonical admission, so
  `2026-11-12-channel-resume-continue.patch` never reached these chats. With `agent.gateway_resume_continue` on
  (`HERMES_RESUME_CONTINUE`, set for every agent by `app/agent-defaults.mjs`), a person's lost Telegram/WhatsApp row is resolved
  through the owner's `resolve_unknown_as_owner` (the `/discard` path), in startup recovery and in the drain, and the chat's
  `resume_pending` mark is cleared. Then: when the person's message is younger than `HERMES_AUTO_CONTINUE_FRESHNESS` (the
  install's `resumeMaxHours`, 2 h by default) and nothing newer is queued behind it, one continuation wake is admitted into the
  same FIFO (the route's committed envelope, as `admit_route_wake` does) with the note "you were interrupted by a restart; check
  what already went out before repeating it, never send the same thing twice, continue from where you stopped". A newer queued
  message simply runs; a stale turn is only resolved. Crash-loop guard: the wake is an automation row, so if a restart cuts it off
  too it settles as interrupted (GW-10) and is never continued again: at most one automatic continuation per lost turn. Other
  channels (API, Desktop, Slack...) keep the engine's pause. Tests: `tests/gateway/test_aqeelos_restart_continue.py` (9, in the
  patch; a real GatewayRunner, authority and drain over SQLite for the wake).
- `2026-12-04-text-burst.patch` (`gateway/session_ingress_burst.py`, `gateway/platforms/base.py`,
  `plugins/platforms/telegram/adapter.py`, marked `aqeelos:text-burst`). Four or five bubbles finishing one thought got four or five
  replies: an idle chat's text batch waits ~0.2-0.3 s (Telegram's adaptive delays, ceiling 2 s). The engine already merges a
  same-sender burst that arrives while a turn runs (`display.busy_text_debounce_seconds` / `display.busy_text_hard_cap_seconds`,
  per agent, defaults 0.35 / 1 s). When an agent's window is longer than that default it now also holds an idle chat's bubbles: the
  quiet period restarts with each bubble and the burst waits at most the hard cap from its first bubble (`idle_burst_delay`).
  Commands never enter a text batch; `/stop`, `/new` and `/reset` also drop held idle bubbles (`burst_gate`), as they drop a held
  busy burst. At the engine's defaults nothing changes. aqeelOS sets 4 s / 15 s once per agent (`app/agent-defaults.mjs` `BURST`).
  Tests: `tests/gateway/test_aqeelos_text_burst.py` (6, in the patch).
- `2026-12-04-telegram-ip-cooldown.patch` (`plugins/platforms/telegram/telegram_network.py`, marked `aqeelos:telegram-ip-cooldown`).
  `149.154.166.110` (first of `SEED_FALLBACK_IPS`) failed to connect now and then while `149.154.167.220` answered; each time the
  sticky path broke the walk started at the first seed again and paid its failed connect first, enough for the polling heartbeat's
  timeout ("Telegram polling degraded", then replies refused `send_path_degraded`). An IPv4 literal that failed a connect is now
  tried after the healthy ones (still before the dual-stack hostname) for 5 minutes; a success clears it. Tests:
  `tests/gateway/test_aqeelos_telegram_ip_cooldown.py` (3, in the patch).
- `2026-12-04-cron-recovery-scope.patch` (`cron/scheduler_authority.py`, marked `aqeelos:cron-recovery-scope`). The
  `UnscopedSecretError` for `MATRIX_HOME_ROOM` in `errors.log`: no Matrix setting is wrong. A scheduled run whose firer died before
  its tail (a restart mid-run) leaves a receipt in `cron/admissions/`; the gateway's ticker finishes it (`reconcile_pending`), but
  called the save-and-deliver tail without the profile secret scope the live fire's tail runs under (`_fire_secret_scope`). On the
  multiplexing gateway the first secret read, the home-channel fallback of a `deliver: origin` job, failed closed, the receipt was
  "deferred", and the same receipt failed again every minute (one on ai-box: 165 times on 4 Dec, its answer never delivered). The
  tail now runs inside `_fire_secret_scope()`. After the restart the stuck run delivers once and its receipt is retired. Test:
  `tests/cron/test_aqeelos_cron_recovery_scope.py` (1, in the patch).

Checked 4 Dec 2026 on a scratch copy of v0.22.5 (bf0203a) with this folder's other patches applied, never the live engine: the 19
new tests pass and fail without their patch; related engine tests, in five runs: unknown resolution, recovery and drain 112 passed
(1 skipped); Telegram transport 59; text batching and burst merge 50; commands, stop and held bursts 155; all of `tests/cron` 1414
passed with the same 10 failures with and without the cron patch (Windows: interpreters, symlinks, user bus). The one other failure
seen, `test_session_hosted_daemon.py::test_native_room_service_local_member_and_restart`, fails the same without these patches
(Windows). Run the engine update check (`engine-sim.sh`) on the box before the deploy: it proves the four apply on the live files.

## 2026-12-05-inbound-no-pickle.patch (audit 5 Dec 2026, applied by step 17b, layered on 2026-11-29-inflight-inbound.patch)

The in-flight journal's reader (`_aq_inflight_recover`) and the held-message replay (`_aq_replay_held`, engine fix 10 in
`scripts/engine-fixes-patch.mjs`) read kept messages back with a bare `pickle.loads`, so a doctored file in
`<engine root>/aqeelos-held-inbound/` would run whatever it named. Both now call `_aq_event_loads` (defined by engine fix 10, next
to `_aq_replay_held`): it rebuilds only the gateway's own dataclasses and enums (MessageEvent, SessionSource, MessageType, Platform)
and datetime values. Anything else in the file becomes an inert placeholder, and a platform library's raw message is dropped, as the
journal's own fallback already did. Files written before the change still load. Engines that have fix 10 already get the loader
through two `UPGRADES` entries; this patch only changes the reader's two lines inside the 11-29 patch's own code, so the same file
fits v0.23.3 (no copy needed). Checked against the live engine's `gateway/platforms/base.py` (read-only, 5 Dec): the upgrade's text
is there once. Test: `scripts/kept-messages-no-pickle.test.mjs` (the Python part needs python3; CI runs it).

## 2026-12-05-reconnect-off-loop.patch (Elkiya outage 5 Dec 2026, applied by step 17b)

From 06:27 to 11:30 UTC on 5 Dec the shared gateway (18 agents, one engine) answered nothing on Telegram. The engine's deadline
watchdog logged "the loop thread appears BLOCKED in a synchronous call" over 100 times; the liveness watchdog's loop-thread dumps
(`gateway-shutdown-watchdog.log`, 4 Dec 10:36 and 5 Dec 04:35) both show the loop thread in `_secondary_reconnect_attempt`
(`gateway/run_adapters.py`) -> `_create_adapter` -> Telegram's `_build_adapter` -> `_resolve_notifications_mode` ->
`load_gateway_config()` -> `_apply_env_overrides` (plugin manifest scan, `get_secret_source_values` realpaths). Each agent's
Telegram reconnect re-read and parsed config.yaml, every .env and every plugin manifest on the loop; while it did, the other
agents' connect deadlines expired, so they reconnected too and the loop never got free. The secondary reconnect now runs
`load_gateway_config` and `_create_adapter` through `_run_in_executor_with_context` (it copies the context, so the profile scope
still applies), and the primary reconnect (`_reconnect_failed_platform`) builds its adapter the same way. No adapter constructor
binds the running loop (checked over every `plugins/platforms/*/adapter.py` `__init__`). Base: v0.22.5 (bf0203a) with steps 14-17b;
not copied to `v0.23.3/` (not checked against that engine). Test (in the patch): `tests/gateway/test_aqeelos_reconnect_off_loop.py`,
the loop keeps turning while a slow config load and adapter build run, for both reconnect paths. The aqeelOS side (restart a
stuck engine within ~10 minutes) is `app/engine-stuck.mjs`.
## 2026-12-05-telegram-held-inbound-journal.patch (Elkiya outage 5 Dec 2026, applied by step 17b, layered on 2026-11-29-inflight-inbound.patch)

During the 5 Dec outage the owner wrote in the Finances topic at 08:23 and 09:08 UTC. Both were logged "Holding inbound
(text-enqueue ...) - will redispatch on reconnect": the Telegram adapter's held-inbound queue (`telegram_held_inbound.py`) keeps
them in memory only, Telegram had already been told they were received (`_accept_update`, the update offset moved on), and the
11:27 restart dropped them; `aqeelos-held-inbound/` was empty. A held message now goes into the in-flight journal of
`2026-11-29-inflight-inbound.patch` the moment it is held (`_aq_hold_note`), and stays open until `handle_message` has journaled
it itself: `_aq_inflight_note` settles the held entry right after writing its own (`event._aq_hold_jid`), so there is no moment
with neither and no second replay of one message. A message dropped from a full queue or discarded under a permanent fatal is
settled (not replayed later either). A rebuilt adapter that adopts or is forwarded the queue takes the entries over (same bot,
same journal file). The next engine replays what this one stopped holding through `_aq_inflight_recover`, as for the 28 Nov
WhatsApp messages (only unadmitted messages, at most once, under 6 h old). An engine without the journal helpers is left as it
was. Base: v0.22.5 (bf0203a) with steps 14-17b; not copied to `v0.23.3/` (not checked against that engine). Test (in the patch):
`tests/gateway/test_aqeelos_held_inbound_journal.py`.
## 2026-12-06-whatsapp-bridge-reconnect.patch (6 Dec 2026, applied by step 17b, layered on the earlier WhatsApp patches)

Donna's WhatsApp was down from 22:33 UTC on 5 Dec to 00:20 UTC on 6 Dec (the owner's "show my scheds" and the 7:00 morning
brief got nothing). WhatsApp closed the connection (500), then refused every reconnect with 405: the bridge announced the
WhatsApp Web version from Baileys' published list, which now answers 404 (resolving with `error` set, not throwing), so the
library's months-old default `2.3000.1035194821` went out while WhatsApp Web was at `2.3000.1057574009`. The engine had adopted
the running bridge at its start, so it saw no process exit, kept reporting WhatsApp connected, and nothing reconnected it.
- `scripts/whatsapp-bridge/bridge_helpers.js` `currentWAVersion`, used by `bridge.js`: WhatsApp Web's own current version first
  (`fetchLatestWaWebVersion`), the Baileys list only when it is current; a 404 default is a failure, so the resolver keeps the last
  good version.
- `plugins/platforms/whatsapp/adapter.py` `_check_bridge_stuck`, on every pass of the poll loop: the bridge's `/health` is asked
  once a minute; not `connected` (or no answer) for 5 minutes gives the same retryable fatal error as an exited bridge
  (`whatsapp_bridge_disconnected`), so the reconnect watcher connects again and `connect()` restarts a bridge that is not connected.
  A reconnect blip under 5 minutes is left alone.
Made against the live engine's files (all earlier patches applied) and applied there on 6 Dec (backups `*.bak-20261206-*`); the
new code runs from the next engine restart. Engine tests in the patch: `scripts/whatsapp-bridge/bridge_helpers.version.test.mjs`
(5) and `tests/gateway/test_aqeelos_whatsapp_bridge_stuck.py` (4); the engine's other WhatsApp tests fail the same 31 ways on a
Windows copy with and without it. aqeelOS test: `scripts/whatsapp-bridge-reconnect-patch.test.mjs` (runs the patch's own code;
the Python part needs python3). Not checked against v0.23.3.

## 6 Dec 2026: the engine froze twice and lost a Telegram DM (three patches, applied by step 17b)

The liveness watchdog restarted the engine at 04:31 and 06:35 UTC (exit 75: the event loop missed 3 probes). Both times the loop
was waiting for `hermes_cli.config._CONFIG_LOCK`, other threads too, and no thread in the dump was inside it. The owner's DM to
Donna at 13:33 WIB (06:33 UTC) was never answered: Telegram had acked it, it was waiting in the adapter's text batch window, and
the restarted engine had no record of it. 12 such freezes since 10 Nov; earlier ones blocked on `env_loader`'s secret cache lock or
inside `open()`/`realpath()`, which points at a thread holding a lock (or the interpreter) for minutes, not at the disk.
- `2026-12-06-watchdog-lock-owner.patch` (`gateway/shutdown_watchdog.py`, marked `aqeelos:watchdog-lock-owner`, layered on
  `2026-11-29-watchdog-loop-stack.patch`): faulthandler prints 100 threads and the gateway runs about 115, so the holder was cut
  off. The dump's event loop section now lists every module-level RLock that is held (any loaded module, the stdlib's too), the
  thread holding it and that thread's stack; a holder no live thread matches is called a leaked lock. The next freeze names its
  cause. Tests: `tests/gateway/test_aqeelos_watchdog_lock_owner.py` (3).
- `2026-12-06-change-watcher-idle.patch` (`tui_gateway/change_watcher.py`, marked `aqeelos:change-watcher-idle`): the change
  watcher starts with the first dashboard or TUI client and never stops. Every 0.5 s it re-read the config (taking the config
  lock), the sessions and the skills, for no one when no client was left: in one measured minute 6.4 of the gateway's 20 s of
  CPU, more than its main thread. It now skips its pass while no client is connected and stdout is not the stdio TUI's channel;
  the next client's first pass repaints at most once. Tests: `tests/tui_gateway/test_aqeelos_change_watcher_idle.py` (3).
- `2026-12-06-inflight-batch.patch` (`gateway/platforms/base.py`, marked `aqeelos:inflight-batch`, layered on
  `2026-11-29-inflight-inbound.patch`): closes that patch's documented gap. A text chunk is journaled when it enters the batch
  window (`_enqueue_text_event`), and the batch's entries are settled in `handle_message` right after the merged message is
  journaled in their place. An engine that dies inside the window leaves the chunks open, and the next engine replays each one
  (the same rules: not admitted, younger than 6 h, once). Tests: `tests/gateway/test_aqeelos_inflight_batch.py` (2).
Made against the live engine's files. Engine tests on Linux (a copy of the live engine under /tmp, its own Python): the 8 new
tests and the 39 of `test_aqeelos_inflight_inbound`, `test_aqeelos_watchdog_loop_stack` and `test_change_watcher` pass; without
the three changes 5 of the new tests fail (the other 3 check that a connected client still gets every pass). aqeelOS test:
`scripts/engine-loop-freeze-patches.test.mjs` (runs the patches' own code; the Python parts need python3). Not checked against
v0.23.3.
- `2026-12-06-text-burst-stop-settles.patch` (`gateway/session_ingress_burst.py`, marked `aqeelos:text-burst-stop-settles`,
  layered on `2026-12-04-text-burst.patch` and `2026-12-06-inflight-batch.patch`): the two together hold an idle chat's bubbles
  for up to 15 s and journal each one. `/stop`, `/new` and `/reset` drop held bubbles; they now also settle their journal entries,
  so a restart does not answer bubbles the person stopped. Tests: `tests/gateway/test_aqeelos_text_burst_stop_settles.py` (2; the
  stop test fails without the change). With every patch of 4 and 6 Dec applied to a clean v0.22.5, all 51 `test_aqeelos_*` engine
  tests pass on the box.
- `2026-12-06-send-path-recovered-redeliver.patch` (`gateway/platforms/base.py`, `gateway/run_startup.py`,
  `plugins/platforms/telegram/adapter.py`, marked `aqeelos:send-path-recovered-redeliver`, layered on
  `2026-12-06-inflight-batch.patch`): a DM reply written at 16:15 WIB was never sent. Telegram refused it with
  `send_path_degraded` while polling reconnected, and the delivery ledger replays such a reply only when a new adapter replaces
  the old one. Telegram recovers in place, so the reply waited for the next restart. Replies that were replayed went out right
  after a degraded-mode reconnect, failed again and used up their 3 attempts: 5 replies were abandoned on 6 Dec, 13 since 4 Dec.
  Now the adapter replays its failed replies the moment getUpdates proves the path healthy again; a reply refused just before
  that moment is replayed when its failure is recorded; and no replay runs while the adapter is still degraded. Tests:
  `tests/gateway/test_aqeelos_send_path_recovered_redeliver.py` (4; all fail without the change).

## 2026-12-07-slack-channel-persona.patch (7 Dec 2026, applied by step 17b)

`plugins/platforms/slack/adapter.py`: a Slack channel can show its own name and picture. `SLACK_CHANNEL_PERSONAS` (a secret the
engine reads with `_get_scoped_secret`) is JSON `{"<channel id>": {"username": ..., "icon_url": ... | "icon_emoji": ...}}`; every
`chat.postMessage` to a listed channel carries those fields (needs the Slack app's `chat:write.customize` scope), and native
streaming is off there (a streamed message cannot carry them). A bad or missing value is ignored, never fatal. Made by hand on
the P&P engine on 7 Dec 2026 and taken into git on 8 Dec, after every update of that box failed the engine update check
("1 engine file would differ: plugins/platforms/slack/adapter.py"). This file is that edit, unchanged. aqeelOS test:
`scripts/slack-channel-persona-patch.test.mjs` (runs the patch's own function; needs python3).

## 2026-12-08-pool-usable-cache.patch (8 Dec 2026, applied by step 17b)

`hermes_cli/model_switch_providers.py` and `hermes_cli/auth.py`, marked `aqeelos:pool-usable-cache`. Elkiya, 8 Dec 2026, 15:42
and 15:47 WIB: a test chat to Randy (Kirimdev) got "Gateway connection failed" and then "Gateway did not answer
session.resume", while `gateway-loop.jsonl` showed the event loop answering its heartbeat 2-15 s late (max 32 s). In two hours
58% of all samples (7,942 of 13,604) had the asyncio thread in `secret_scope.load_env_file`, reached from
`_credential_pool_is_usable` → `load_pool` → `_seed_from_env` → `config.load_env`: every provider list (session start, model
options, the route alias fallback) runs `load_pool()` once per provider, and each one re-reads the profile `.env` and
`auth.json` under shared locks while 3-7 other threads compete for the interpreter. The check's answer is now kept for 20 s
per (profile home, provider, flags), at most 1,024 entries. `_save_auth_store` clears it, so a sign-in, a new key or an
exhausted pool written to the auth store shows at once; a key added only to `.env` shows within 20 s. Made against the live
engine's files (`git apply --check` passes on the live engine). Engine tests on Linux (a copy of the live engine under /tmp,
its own Python): `tests/hermes_cli/test_aqeelos_pool_usable_cache.py` (5) pass. aqeelOS test:
`scripts/engine-pool-usable-cache-patch.test.mjs` (runs the patch's own code; needs python3).

## 2026-12-08-watch-intervals.patch (8 Dec 2026, applied by step 17b)

`tui_gateway/change_watcher.py`, marked `aqeelos:watch-intervals`. Elkiya, 8 Dec 2026: with Randy and Gilang still getting
"Gateway starting: deadline" and "did not answer session.resume", the last 40 lines of `gateway-loop.jsonl` put the
`hermes-change-watcher` thread among the busiest stacks of the one gateway that serves all 17 agents: 2,530 samples in
`_session_db_content_sig` (re-hashing every row of the sessions table) and ~1,640 in `_dir_tree_signature` (a recursive walk of
every skills folder). `state.db` moves on every streamed token, so during replies the sessions check ran on every 0.5 s pass.
Now `sessions.changed` is checked every 2 s (the same as its broadcast floor, so attached clients see no fewer updates while a
reply streams) and `skills.changed` every 10 s (a newly installed skill can take up to 10 s to show). Made against the live
engine's file (`git apply --check` passes on the live engine). Engine tests on the box, live tree with the new intervals set:
`tests/tui_gateway/test_change_watcher.py` 30 passed. aqeelOS test: `scripts/engine-watch-intervals-patch.test.mjs`.

## 2026-12-09-typing-under-load.patch (9 Dec 2026, applied by step 17b)

`gateway/platforms/base.py` `_keep_typing`, marked `aqeelos:typing-under-load`. Elkiya, 9 Dec 2026, 18:05 WIB: the owner's
message in a Telegram forum group got Donna's answer at 18:08 (delivered), but no typing bubble at any point. The loop starts at
the batch flush and pings every 2 s, but each ping was cut off after 1.5 s, and in the 5-minute windows around it
`gateway-loop.jsonl` had the event loop answering its heartbeat 0.8-1.5 s late at p95 (0.9-5.2 s over the hour before) with
stalls up to 30.6 s; a fresh connection to api.telegram.org from the box took 0.4-0.8 s on its own. No ping landed, and
`send_typing` failures are only logged at debug level. A ping now runs as its own task with up to 5 s (about how long Telegram
shows the bubble) and the next tick fires on time beside it; at most 3 are open at once; open pings are cancelled when the chat
is paused (the delivery path pauses it before the reply goes out, and a ping landing after the reply would show the bubble
again) and when the loop ends. Upstream's per-chat 30 s Telegram cooldown after a failed ping is unchanged. `v0.23.3/` holds the
copy for upstream's `asyncio.timeout` and `typing_pause_key` version of the loop; it also fits v0.23.6 (the same function).
Tests: `tests/gateway/test_aqeelos_typing_under_load.py` (3; the slow-ping one fails on the old loop). aqeelOS test:
`scripts/engine-typing-under-load-patch.test.mjs` (runs each copy's own `_keep_typing`; needs python3).

## 2026-12-24-start-recovery-fast.patch (24 Dec 2026, applied by step 17b)

`gateway/session_local_recovery.py` and `gateway/session_local.py`, marked `aqeelos:start-recovery-fast`. A restart on 24 Dec took
13 minutes. A start restores every saved chat when it builds each agent's authority, then `recover_gateway_native_sessions`
restored all of them again once the channels were connected, on the event loop and without a pause. With 26,000 saved chats
(two agents hold 20,800 of them) and a busy processor that second pass took 84 to 96 s, the loop's liveness watchdog ends the
engine at about 95 s (30 s probe, 10 s wait, 3 strikes), and schedules start only after it. Half of the time was
`authorize_source` reading every open session for each chat, so it grew with the square of their number. Now:
- the second pass restores only chats with a queued, started or unknown input, or that are not open under this owner's adapter;
- `authorize_source` looks the session up by its chat id first (the search stays as the fallback, same answer);
- the stored owner is checked with three columns instead of `get_session`, which also read the whole system prompt.
Measured read-only on the real stores (load 12 to 18) for the agent with 11,518 chats: second pass 28.4 s to 0.1 s (21.5 s to
0.1 s of processor time), first pass 40.8 s to 14.5 s (17.6 s to 10.8 s of processor time). The v0.23.3 and v0.23.6 copies keep the list for `arm_startup_orphan_closes` complete and use
`admissions.pending_targets`; their owner check is unchanged. Engine test: `tests/gateway/test_aqeelos_start_recovery_fast.py`
(in the patch). On v0.22.5 the engine's own `test_local_receipt_untracked_compression.py` now counts the reads of a stored
session row in `_read_one`, so the narrow read counts too (still one). aqeelOS test: `scripts/engine-start-recovery-patch.test.mjs` (runs each copy's own code; needs python3).

## 2026-12-24-own-copies.patch (24 Dec 2026, Health i31bc018e, applied by step 17b)

An agent that runs its code as its own Linux user (`ag-<agent>`) saw the pictures people sent it but could not open them from
terminal or code, so it could not crop, edit or attach them. The message names the engine's own file (`[Image attached at:
<agent's profile>/cache/documents/native-inputs/<sha256>/<name>]`), which only the box user may open. The older
`2026-11-11-uploads-readable.patch` made uploads 0644, readable for everyone; that is not an option here: these are private
chats, and the profile folders above them would have to be opened to every agent.
Nothing is opened. The engine's file sync already puts a copy of every kept picture into the agent's own home
(`~/.hermes/cache/documents/native-inputs/...`, that agent's user, closed to the others); the agent was only never told. Now:
- `agent/aq_own_copies.py`, called in `build_api_messages` after `replay_for_agent`: under each picture note the model also reads
  the full path of the agent's own copy. Only on the way to the model: the saved message keeps the original note, which replay,
  the vision tool, delivery and the chat screens read. So it also works for pictures in older chats, and a chat read back later
  gives the same text (the prompt cache holds). An agent that runs as the engine's user (`TERMINAL_ENV=local`) sees no change.
- `tools/environments/file_sync.py`: a picture that just came in is copied before the next command, without the 5-second wait.
- The copy is mode 0440 (read only for the agent; the group bit is the ACL mask, which lets the engine send what the agent makes
  from it with `cp`; the group itself is the agent's own). The copy-back never writes an agent's changed copy over the original.
Which agent gets which picture does not change: the sync only reads the profile it runs for. The new code runs from the next
engine restart. `v0.23.6/` holds the copy for `terminal_backends/`; v0.23.3 takes the original.
Engine test: `tests/agent/test_aqeelos_own_copies.py` (11; 6 of them fail without the two hooks). aqeelOS test:
`scripts/own-copies-patch.test.mjs` runs each copy's own code, and on GitHub's Linux runner `scripts/own-copies-users.sh`: two
agents' real Linux users made by the functions of `agent-users.sh`; each opens its own picture and not the other's (32 checks).

## 2026-12-25-start-sweep-off-loop.patch (25 Dec 2026, applied by step 17b)

`gateway/session_api_turn.py` and `gateway/session_runtime_workers.py`, marked `aqeelos:start-sweep-off-loop`. A restart on 25 Dec
ended in the middle of its start, and agents were offline for 11 minutes. When the API channel connects, the engine looks for kept
API pictures that nothing uses any more, for each agent, and reads every saved message of that agent for it
(`collect_unheld_api_images`, `_history_mentions`). It did so on the event loop. One agent had one such picture (of 31 Oct) and
1.4 GB of saved chats; that read took more than 95 s, probably because the file was not in memory yet (the same query took 0.9 s
afterwards), and the loop's liveness watchdog ended the engine. aqeelOS starts it again within about two minutes
(`gatewayWatch`, at most 3 times in 30 minutes), so one failed start costs about 10 minutes and several in a row cost more.
This is upstream's own fix from v0.23.6, written for v0.22.5 and v0.23.3: the search runs on its own daemon thread, after the
waiting API turns are picked up, one per store at a time. What is deleted does not change: `release_unheld_media` checks the
owners again under the write lock, as the same search after a deleted chat already relies on (that one was off the loop before).
An agent that is taken out of service waits for its search before its store is released; a stop of the whole engine does not.
The other callers of the search already ran off the loop. `v0.23.6/` holds an empty copy (upstream does it itself).
Engine test: `tests/gateway/test_aqeelos_start_sweep_off_loop.py` (4, in the patch); the engine's own
`test_api_image_delete_scale.py` and `test_api_media_profile_scope.py` now wait for the thread before they look at the files, as
upstream's do. aqeelOS test: `scripts/engine-start-sweep-patch.test.mjs` (runs each copy's own code; needs python3).

## 2026-12-27-chat-speed.patch (27 Dec 2026, applied by step 17b)

`tools/registry.py` (`aqeelos:tools-memo`) and `hermes_state_local.py` (`aqeelos:lineage-fast`). The owner's "hello" took 6 to 10 s.
Before the model did anything, the engine:

1. assembled the agent's whole tool list, twice for a first message and once for every later one and for every tool call. The engine
   keeps that list, but not for an app chat while `browser.extension_control.enabled` is on (aqeelOS switches it on for every agent,
   so a person can lend their own browser). Measured on Elkiya's main agent (701 app tools): 1.0 s and 0.7 s. Now the list is kept
   unless a browser attached to that very chat (or did before and is away). Anything unclear counts as attached.
2. read every "creation receipt" for each chat list, count and status (`local_lineage_index`): 9,550 receipts, 224 MB, 0.38 s, to find
   the few that name more than one chat (none). Now it asks for their sizes only and reads the ones that are new or changed; those
   with a lineage are always read. The same question takes 0.05 s. The answer was compared on all ten agents' stores: the same.
3. read all of them again for every deleted chat, inside the write transaction (`retire_local_receipts`, `aqeelos:retire-fast`): 1.2 to
   1.8 s in which no other chat of that agent could be saved. The Chat page deletes one chat at a time since 27 Dec, so clearing Donna's
   empty chats would have held her store for many minutes. Now the receipts are looked up by key: under 1 ms, the same receipts
   (compared on her store, 1 and 60 chats at a time). v0.23.3 and v0.23.6 still read them all (`persistence/sqlite/conversation/_store/local.py`):
   bring this part along when Elkiya's engine moves up; P&P's stores are small.
4. looked through every row of `state_meta` for keys that start with `heartbeat:` or `loop:`, for each agent on each check
   (`list_meta_prefix`, `aqeelos:meta-range`). A few ms while the disk is quiet; on 27 Dec, with the disk busy, it stood out in
   `gateway-loop.jsonl` beside the chat list while the engine did not answer for 31 and 71 s. Now the key index answers. The same
   goes for the version copies as for 3.

`tests/tools/test_browser_extension_router.py` asked for the slow path in any app chat; it now attaches a browser first. Engine tests:
`tests/tools/test_aqeelos_chat_speed.py` (6, in the patch). v0.23.3 and v0.23.6 hold empty copies: upstream took the switch out and
keeps the lineage answer itself. aqeelOS test: `scripts/engine-chat-speed-patch.test.mjs`.

## 2026-12-28-channels-config-once.patch (28 Dec 2026, applied by step 17b)

`hermes_cli/web_routers/messaging.py`, marked `aqeelos:channels-config-once`. Two go-lives on Elkiya were undone on 28 Dec because the
tools check timed out: it waits for each agent's channel list (`GET /api/messaging/platforms`), and the main agent's took 5 to 18 s, the
others' under 0.25 s. For the main agent the engine read its whole gateway config again for each of the 32 channels (YAML, 27 plugin
manifests, a check of WhatsApp's programs). Measured on the box: 23 channels with a read each 10.45 s, with one read 0.14 s, the same
answers. Now one answer reads it once and every channel uses that. The next answer reads it again, so a changed setting shows at once. A
failed read is not kept: the next channel tries it again, as before. Named agents (`scoped`) never read it and do not change.
This is upstream's own change from v1.1.2, cut down to that one read; upstream also asks for the gateway's liveness once per answer, which
is not brought along. The `v0.23.3/` copy also fits v0.23.6 (from v0.23.3 on, the relay's answer uses the same read); `v1.1.2/` holds
an empty copy (upstream does it itself). v1.1.1 has the old code, slightly changed: neither copy fits it.
Engine test: `tests/hermes_cli/test_aqeelos_channels_config_once.py` (4, in the patch). aqeelOS test:
`scripts/engine-channels-config-once-patch.test.mjs` (runs each copy's own code; needs python3). aqeelOS itself waits less for this list
since the same day (`app/relay.mjs`, `scripts/relay-list-wait.test.mjs`), so either fix alone should be enough for a go-live.

## v0.23.3 copies of the 2-8 Dec fixes (12 Dec 2026)

Every deploy to P&P (engine v0.23.3, caafe538) printed five MISFITs, and the engine ran without them: route-person-waiting,
reconnect-off-loop, telegram-held-inbound-journal, watchdog-lock-owner and watch-intervals. On Elkiya (v0.22.5) the same five
reverse-apply on the live engine (in place). Ported on a scratch copy of P&P's live engine, with the engine's own Python:
- route-person-waiting: the old v0.23.3 copy no longer found `try_activate_fallback` (upstream moved it); same change, new place.
  tests/agent/test_aqeelos_route.py 15 passed.
- reconnect-off-loop: v0.23.3 builds every adapter through `_create_adapter_off_loop_deps` (deps off the loop, the build still on
  it), so the build moves into the executor there (inside the deps scope, the context is copied), and the secondary reconnect's
  `load_gateway_config` moved to gateway/run_adapters_recovery.py. Its test plus the reconnect and multiplex suites: 160 passed;
  2 upstream restart-notice tests fail on the "aqeelOS" brand (step 16), as without this patch.
- telegram-held-inbound-journal: the same hooks in the newer held-inbound mixin (arrival order, identity dedupe). The test's fake
  adapter gets the three batch maps that v0.23.3's adopt salvages. 54 passed with the in-flight and Telegram batching suites.
- watchdog-lock-owner: v0.23.3 writes the dump in `_write_watchdog_dump` like v0.23.6, without `_format_frame_stack`, so the
  holder's stack uses `traceback.format_stack` (file, line, function, source line: no frame locals). 111 passed, 1 skipped.
- watch-intervals: the same two numbers in a table with an extra column. tests/tui_gateway change watcher suites: 52 passed.
`scripts/engine-sim.sh` on P&P with these copies: no MISFIT, the update check matches the live engine (895 files).

## v0.23.6: every patch for the next engine (6 Dec 2026)

The engine check for v0.23.6 (a6d60eda) reported 24 aqeelOS changes that did not fit (19 patches, 5 text-edit fixes). v0.23.6
moved many modules into packages and left shims at the old paths (`scripts/move/generate_shims.py`): `tools/mcp_*` →
`tools/mcp/`, `tools/environments/*` → `terminal_backends/`, `tools/browser_session_lifecycle.py` → `browser/session_lifecycle.py`,
`tools/process_registry_notifications.py` → `agent/completion_notices/rendering.py`, the toolset resolver → `tools/toolsets.py`,
and a persistence layer (`authority_persistence(...).admissions`, `persistence.runtime`) replaced `hermes_state_runtime`.
`v0.23.6/` holds each fix written for that code, under the same name. Nothing here touches the live engine (v0.22.5): the
originals and the `v0.23.3/` copies are unchanged, and a copy is only used on an engine at least that version.

Ported (same behaviour, new places):
- engine-hand-edits: from the v0.23.3 copy; the credential-file, file-sync and SSH hunks and their test moved to
  `terminal_backends/`; the skills cache key and the bridge's IPv4-first lines found their new anchors.
- harness-idle-stop: the idle stop moved to `browser/session_lifecycle.py` (`stop_idle_harness_daemons`, run by the janitor).
- resume-after-restart: `agent/completion_notices/rendering.py`.
- mcp-oauth-no-retry: `tools/mcp/discovery.py`; upstream still raises `OAuthNonInteractiveError` on every discovery pass.
- route-order: the v0.23.3 copy plus the settle call's new indentation in `turn_api_error.py`.
- route-person-waiting: the new `try_activate_fallback(..., message=, final=)` signature and its settle path.
- telegram-dedup: upstream now dedupes an exact redelivery (the message id is the admission request id), but an unchanged edit
  still gets its own `edit_revision` id, so the patch stays.
- cron-recovery-scope: one import more; upstream's recovery still runs the tail without the secret scope.
- restart-continue: the same rules on the persistence layer (`authority_persistence`, `admission_row`, `AuthorityRefusal`); its
  test is rewritten for upstream's `owner` fixture. Upstream still pauses a person's turn left `unknown`.
- telegram-ip-cooldown, text-burst, change-watcher-idle, inflight-batch: the same code at the new anchors.
- watchdog-lock-owner: upstream writes the dump in `_write_watchdog_dump` (the loop section, then faulthandler, then the stderr
  copy); the held-lock section is added to the loop section, so both copies carry it. The test reads both copies.

Partly upstream (the copy keeps only what upstream lacks):
- channel-resume-continue: upstream's `build_resume_recovery_note` now continues the interrupted task instead of asking what to
  do next, so the wording part is gone; the `gateway_resume_continue` switch stays (restart-continue reads it).
- send-path-recovered-redeliver: upstream replays the finals refused while degraded on the degraded → healthy edge, and re-arms
  that sweep for a failure recorded after it (`plugins/platforms/telegram/telegram_send_path_recovery.py`). It still replays
  after a reconnect that came back degraded (`run_adapters.py`), which used up the rows' attempts on 6 Dec, so the copy keeps
  only that guard in `_redeliver_failed_obligations_for_platform`. Tests: 2.
- whatsapp-bridge-reconnect: upstream asks WhatsApp Web and the Baileys list at once, ignores an `isLatest: false` answer and
  keeps the last good version (`createVersionSelector`), so the bridge part is gone. The adapter still trusts an adopted bridge
  that stays disconnected, so `_check_bridge_stuck` and its 4 tests stay.

- admission-conflict-bound: the engine code applies as it is, but its test imported `tools.async_delegation` and
  `tools.process_registry`, which v0.23.6's test run refuses as moved (`agent.subagents.background`,
  `terminal_backends.process_registry`): the copy changes only those two imports.

Applied as they are (no copy needed): delivery-probe(-document, -caption), telegram-cross-topic-digest, whatsapp-join-invite (it
only failed behind the misfits before it), inbound-no-pickle, text-burst-stop-settles. From their
v0.23.3 copies: uploads-readable, whatsapp-observe-group, inflight-inbound. Still upstream (the v0.23.3 empty copies, checked
on v0.23.6): mcp-sse-event-cap (`tools/mcp/transport.py`), drain-counts-delegations, shared-route-automation (wakes route by
session key), telegram-reply-expected (`group_reply_expected`), watchdog-loop-stack (`loop_thread_id`).

The text-edit fixes (step 15, `scripts/engine-fixes-patch.mjs`):
- oauth-keep-tokens-same-client and platform-toolset-excludes: an entry for the moved file (`tools/mcp/oauth.py`,
  `tools/toolsets.py`), the old one only where its text still is (`ifHas`).
- turn-retry-once: the context-overflow helper is imported from `gateway/run_turn_context_overflow.py`.
- pause-confirm: `/pause` is `agent.estop.pause_command` now; the same rule (a plain /pause only explains, `/pause all` pauses).
- cron-owner-store-same-path: retired where upstream compares stores with `persistence.serves_same_store` (v0.23.3 on): a new
  `unless` field skips a fix where upstream's own fix is. platform-toolset-excludes and oauth-keep-tokens-same-client are gated
  on their function being defined in the old file, not on the edit's place, so a changed place on an older engine still reports.
- `scripts/engine-fixes.test.py`: the moved modules are loaded from their new files; `cron/__init__` now imports the scheduler,
  which imports names back from `scheduler_script`, so the script test imports the package first.
- Three fixes whose file is gone in v0.23.6 were skipped without a word (a missing file is not a misfit): mcp-auth-park-fast
  (`tools/mcp/errors.py`), quiet-usage-sync (`terminal_backends/file_sync.py`) and mcp-no-loopback-proxy
  (`tools/mcp/transport.py`) now have entries for their new files. `scripts/engine-fixes.test.py` finds the moved modules.

A fix to the patch step too: a version copy that edits lines an earlier patch adds (route-person-waiting on route-order) was
checked on the bare engine, so it could never fit. `applyWithVariants` now picks each patch's candidate in order on scratch
copies of the files they touch, each on top of the ones before it. And a copy made for the engine's version (or an older version
folder it is at least) is tried before the original, which can still apply there and be wrong (admission-conflict-bound above);
on v0.22.5 no copy is that old, so nothing changes there. The engine's version comes from its git tags; `engine-sim.sh`'s copy
has none, so the sim names it (`AQ_ENGINE_SIM_VERSION`) (`scripts/engine-patch-layers.test.mjs`).

## 2026-12-23-whatsapp-live-access.patch (23 Dec 2026, applied by step 17b, layered on the earlier WhatsApp patches)

An allowed WhatsApp group stayed blocked from 22 to 23 Dec. The list of people and groups was read once by the engine at its start
and once by the bridge at its own, and an engine that starts again adopts a running bridge: three restarts kept one from 6 Dec.
Now who may write is live, with no restart and no reconnect:
- `plugins/platforms/whatsapp/adapter.py` `_check_access`, on every pass of the poll loop: looks at the agent's `.env` every 5
  seconds. A changed list (`WHATSAPP_ALLOWED_USERS`, `WHATSAPP_GROUP_ALLOW_FROM`, `WHATSAPP_GROUP_ALLOWED_USERS`) that reads the
  same twice goes into the adapter, the agent's settings (the process's own for the main agent, its secret scope for another) and
  `platforms/whatsapp/access.json` (mode 600). The same file is written when a bridge is started or adopted.
- `scripts/whatsapp-bridge/live_access.js`, used by `bridge.js`: reads that file (`WHATSAPP_ACCESS_FILE`) again when it changed. A
  missing or broken file changes nothing. `GET /allowed/<group>` answers whether a message in that group gets in right now, with
  the check made at intake; `app/wa-groups.mjs` asks it.
- A changed policy (`WHATSAPP_GROUP_POLICY`, `WHATSAPP_DM_POLICY`) still waits for a restart: the start-up guard refuses an open one.
The new code runs from the next engine restart. Engine tests in the patch: `scripts/whatsapp-bridge/live_access.test.mjs` (2) and
`tests/gateway/test_aqeelos_whatsapp_live_access.py` (6); the engine's WhatsApp tests on a Linux copy: 168 pass without it, 174
with it. aqeelOS test: `scripts/whatsapp-live-access-patch.test.mjs`.

## 2026-12-28-held-live-links.patch (28 Dec 2026, applied by step 17b, layered on 2026-11-29-inflight-inbound)

A message in a Telegram group that came in while Elkiya's engine was stopping (14:49 WIB) was lost: "Could not keep an inbound
message for the next engine ... cannot pickle 'weakref.ReferenceType' object". A message's source carries a live link to its
adapter (`_transport_adapter_ref`), and `_aq_hold_inbound` (`engine-fixes-patch.mjs`, hold-inbound-during-restart) only left out
the raw message. It now uses the in-flight journal's `_aq_event_blob`, which leaves out whatever cannot be written down; the
message's own link is not touched, and the next engine pins its own. One copy fits v0.22.5 and v0.23.3. Checked with the engine's
own classes (0.22.5, a temp home): old code lost, new code kept and handled once by the next adapter.
Test: `scripts/engine-held-live-links-patch.test.mjs`.

## 2027-01-02-sync-back-own-home.patch (2 Jan 2027, applied by step 17b)

Elkiya's engine was ended by its watchdog on 2 Jan 2027 19:57 WIB (and on 30 Dec) while it copied an agent's files back. When a
chat's SSH terminal is closed, the engine copies that agent's `.hermes` folder back and compares it with the files it knows.
Three faults, all marked `aqeelos:sync-back-own-home`:
- For every unknown file it looked up the real path of every known file. Now it compares names first (`file_sync.py`).
- Garbage collection could run the copy on the event loop, which stopped every agent. Now a thread does it (`ssh.py`, `__del__`).
- The idle cleanup, housekeeping and garbage collection run outside the agent's scope, so the files went into the folder of
  whichever agent was current, mostly the main one. The terminal now remembers its own agent's home (`_sync_home`).
It does not remove the files that went to the wrong folder before. Engine test in the patch:
`tests/tools/test_aqeelos_sync_back_own_home.py` (3, all fail without it); the engine's file-sync and SSH tests pass with it
(108 passed, 13 skipped, on a copy of v0.23.3). The new code runs from the next engine restart.

## 2027-01-02-start-routes-fast.patch (2 Jan 2027, applied by step 17b)

`gateway/run_runtime.py`, marked `aqeelos:start-routes-fast`. Elkiya's engine was ended by its watchdog on 2 Jan 2027 22:24 WIB, in
the middle of its start; the one of 1 Jan 10:02 WIB shows the same place. Once the channels are connected, a start asks for each
agent which chats have input waiting. To find them it looked up every saved chat in that agent's store, one read after the other, on
the event loop and without a pause: 18,600 chats for each of 10 agents, 84 s on a start that got through. Now:
- an agent with nothing waiting looks up no chat (most agents, most starts);
- for the others the loop gets its turn after every 50 chats. What is waiting and where the chats are is then read once more, and from
  there to the binding nothing else runs, as before. Input that came in or was taken up meanwhile belongs to its own live path.
Which chats are continued does not change. Written for v0.23.3. Engine test in the patch:
`tests/gateway/test_aqeelos_start_routes_fast.py` (3, all fail without it); the engine's own tests of this recovery and all
`test_aqeelos_*` of the gateway pass with it (188, on a copy of v0.23.3). aqeelOS test: `scripts/engine-start-routes-patch.test.mjs`
(runs the patch's own code; needs python3). The new code runs from the next engine restart.
