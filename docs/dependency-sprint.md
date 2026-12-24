# BannerTV dependency sprint

This work targets the LG webOS app. It starts with measurement and optional local comparisons. Every existing provider still serves its normal requests. The diagnostics code has no route to send an additional stream request, change stream selection or submit a second Trakt write. The Stremio-compatible wire format remains in place, including the original episode identifiers and file hints. Torrentio, other stream add-ons, debrid providers, sports routing and bandwidth logic keep their existing behaviour.

## Using Diagnostics

Open **Settings → Diagnostics → Service health**. This page automatically refreshes every five seconds. **Refresh** on the health page reads the local report. The existing device page still runs its own sample timing checks. Those checks are excluded from the report.

**Live** includes today and the prior 29 UTC days. **14 days** and **30 days** both end yesterday. These views omit the first day a service was observed because collection may have started halfway through it. They show the count of days on which each service was sampled. Device activity is intermittent. Days with no lookups are unknown, and a day with a single lookup does not establish day-long uptime. The two windows overlap.

Each row measures a lookup that actually ran, including a background enrichment request using these clients. A shared fetch counts once across consumers. Reusing a cached answer does not increase its counts. A failed refresh counts as a failure even when a saved answer keeps the page working. Empty responses count as answered and have a separate column. Timeouts are a subset of errors. Median and 95th percentile times are histogram ceilings for all measured attempts, including queue time and any provider fallback.

### Reading the baseline from an authorized local inspection session

1. Open the TV inspector console before selecting **Export to console**. This action is manual and local. It runs no provider requests.
2. Find the line tagged `[BannerTV service health]`. Its second argument contains the versioned JSON report for both UTC windows. It has no profile, device ID, history, exact playback timestamps or trial results. The app sends nothing to a reporting server.
3. Check `storage`, the date range, `samples`, `daysWithSamples`, `daysWithoutSamples` and `excludedFirstDaySamples` for each service. A memory-only or unsaved export is provisional. `todaySamples` is a separate device-wide count. A missing percentile is null. Values over the largest timing bin appear as `>60000`.
4. For each service compare answered divided by samples, nonempty responses divided by samples, and p95 ceilings across comparable periods. Zero samples means unknown. Look at rate limits and denied requests separately. Save non-overlapping exports to compare before and after a change. Never combine overlapping totals or average percentiles.

| Row | Unit of measurement | Limits |
| --- | --- | --- |
| Cinemeta catalogue and details | One parsed request to the default manifest's public service | Other catalogue providers, sports lookups, manifest checks and stream methods are outside the sample. |
| TMDB details and seasons | One complete lookup, including the external ID lookup when needed | A missing title or season counts as empty. No certification decisions change. |
| TMDB search | One parsed search response | A partial result can still contain titles. Response counts alone do not measure relevance. |
| Trakt | A relayed request using Trakt's actual response status | Authentication polling is excluded. A failure at the relay can also affect this row. |
| OpenSubtitles and SubDL | One subtitle search per supplier, including real follow-up hash searches | No key checks, disabled searches, cooldown skips or downloads. A search result says nothing about subtitle timing or download success. |
| IntroDB | One timing lookup across the proxy and direct fallback | Explicit absence of an intro is useful data. A successful fallback may mask a proxy outage. |

The device keeps bounded daily counters and latency bins in the existing key-value store under `diagnostics/dependencies/v1`. No raw requests, search text, content IDs, URLs, account credentials or profile names enter the report. Writes are batched for two seconds with a best-effort flush on hide. Abrupt power loss can drop that last batch. Storage failure leaves measurements in memory. No telemetry endpoint was added.

The store retains at most 30 closed days plus today. An unsuccessful startup read blocks writes until the prior rows can be recovered and combined with pending observations. The optional first-day field is compatible with the earlier array layout. An unknown top-level report version is left untouched. Rolling back to an earlier app may shorten the available window. Export the report before testing rollback.

## Local comparisons

From Service health select **Local comparisons**. The six switches start off, are scoped to an adult profile and can be turned off independently. Comparison counts last for one app session. The optional history journal persists on the device and is separate from the anonymous service report. Turning the switch off pauses recording. None of these trials can promote itself or choose a source for the player.

If a switch change cannot be verified, the screen warns that it is unsaved. Check available storage and select **Refresh** on Local comparisons before leaving. This retries the latest choices. A profile-local list of disabled switches can block an older opt-in if the main write fails. If both writes fail, the change applies only to the current session and earlier settings may return after restart.

| Phase | In this build | Evidence still needed before switching |
| --- | --- | --- |
| 0. Baseline | Eight service rows with counts, errors, timeouts, latency and last response. | Collect at least 14 days of representative TV use, including slow networks, failures and cold starts. Record sample sizes per service. |
| 1. Provider boundaries | Typed observation points and a local title model. Existing protocol parsers remain the compatibility boundary. | Verify non-stream mappings across desktop fixtures, TV and mobile. Require every original stream request fixture to remain identical. |
| 2. History | The optional local journal imports known watched and unwatched transitions from current progress and keeps up to 5,000 changes. It skips opaque IDs and Trakt-sourced resume points. | Rehearse full historical import, repeat watches, deletes and encrypted cross-device reconciliation. Old history already evicted from progress cannot be reconstructed here. Require zero lost or resurrected marks before enabling any write cutover. |
| 3. Identity | Strict movie and series keys. Episode checks reject conflicting numbering, duplicate IDs and ambiguous formats. Specials retain season zero. | Validate remakes, alternate orders, anime and specials against independently verified mappings. Measure at least 99.9% precision and report abstentions separately. |
| 4. Catalogue | A session index of up to 600 existing cards. Checks whether the local search finds a details page's exact title ID. | Establish a permitted independent feed and refresh policy. Measure coverage outside previously loaded rows, ranking, pagination and discovery quality. |
| 5. Metadata | Compare availability of the first three cast names and artwork references with TMDB. | Independently verify certificates, episode availability, cast and image load success. Never use a trial rating for kids. Require no regression on child-safety fixtures. |
| 6. Subtitles | Check whether one unambiguous full native track in the selected language would agree with the player's automatic choice. | Test languages, accessibility needs, editions, download failures and drift against reference cues. Require at least 95% of verified cues within 500 ms. No subtitle corpus is copied. |
| 7. Timings | Compare both boundaries of learned intros with IntroDB within two seconds. Skip missing references and explicit no-intro cases. | Validate against human-reviewed releases. Require at least 99% precision. Recaps, credits and post-credit scenes still need independent evidence. |
| 8. Verification | Unit tests for failures, history, identity and comparisons. A packaged browser journey verifies focus, layout and probe exclusion. | Test LG suspend, relaunch, storage pressure and representative 4K playback. Track p95 startup against the existing playback scorecard. Stop on a regression over 5% or any stream, history or kids-policy change. |

These thresholds are proposed release gates. A high percentage from a few attempts cannot justify a cutover. Before retiring any provider, run a separately approved canary with rapid rollback and demonstrate at least 30 days of comparable performance with adequate coverage. Compare each capability separately. The current implementation has no automatic switch to an experimental result.

### Evidence and next checks

| Phase | Evidence in this checkout | Remaining gap | Next check |
| --- | --- | --- | --- |
| 0 | Simulated UTC boundaries, partial first days, outages, restarts, storage failure and explicit export. | There is no physical TV baseline yet. | Inspect the first authorized TV export and verify both sample denominators after 14 and 30 closed days. |
| 1 | An observer that throws leaves the original value or failure unchanged. Shared lookups count once and fixture stream requests remain unchanged. | No exhaustive third-party manifest corpus. | Replay opt-in anonymized compatibility fixtures and compare HTTP methods, resources, extras and headers. |
| 2 | The journal retries without replacing unread history. Repeated marks advance the latest timestamp without adding duplicate events. A delayed older watch loses to a newer unwatch. | Crash recovery of an unflushed change is limited to current progress. The journal has no independent sync. | Reconcile an offline edit sequence on two test profiles and compare histories after relaunch and rollback. |
| 3 | Ambiguous episode IDs are checked before protocol deduplication. Every duplicate occurrence fails the comparison. A mismatched type or title is excluded from other trials. | This checks consistency, not independent identity truth. | Label a held-out set of alternate episode orders and remakes. |
| 4 | Only genuine catalogue responses populate the catalogue index. Toggling off clears its index and cancels pending observations. | Results depend on what has already been browsed. | Measure recall against pages absent from the session index. |
| 5 | The independent details index pairs either arrival order. A maximum of 32 pending TMDB comparisons expire after 30 seconds or clear on disable. Derived Metahub fallback URLs never count as supplied artwork. | Checking reference presence cannot prove successful image loading or child suitability. | Verify missing images and certificates against a controlled dataset. |
| 6 | The player samples at most once per entry after the early switching interval plus 15 seconds. It abstains on provisional, remembered or manual choices and ignores incomplete track searches. | Short plays and undecided tracks are not represented. It cannot establish cue alignment. | Compare independently timed cues on a language and release matrix. |
| 7 | The comparison waits for the pre-play learned guess asynchronously. An in-play guess cannot grade itself. | IntroDB is still the reference. | Compare both boundaries with independent reviewers and measure no-intro false positives. |
| 8 | Browser tests cover remote focus, screen bounds, disabled-by-default switches, export and exclusion of sample probes. | Browser tests cannot establish TV performance. A file-read cancellation test also failed on the unmodified base on Windows. | Exercise storage pressure, power loss, playback and rollback on a test TV before wider release. |

**Rollback.** Disable each trial on its profile. The catalogue and metadata indices are cleared and pending comparisons are cancelled. For a journal storage error, use **Refresh** while history is enabled to retry. Existing provider order, account sync, progress and profile restrictions remain authoritative. The journal and report have their own keys and are ignored by a build without these features.

## Initial public smoke sample

A development-machine run on 24 December 2026 used the same adapters with a fresh in-memory store. One public lookup each for Cinemeta catalogue, Cinemeta series details, TMDB details, TMDB search, OpenSubtitles listing and IntroDB timings returned nonempty results. The respective latency ceilings were 300, 150, 200, 150, 150 and 150 ms. This is a connectivity check only. It is separate from the TV baseline. Trakt and SubDL were exercised with fixtures only. No private account or stream was used.

To repeat the optional public sample from PowerShell in a fresh process, run

```powershell
$env:BANNERTV_PUBLIC_SAMPLE = '1'
pnpm --filter @bannertv/webos exec vitest run src/data/dependencies.test.ts -t 'public provider sample' --reporter=verbose --silent=false
Remove-Item Env:BANNERTV_PUBLIC_SAMPLE
```

The regular test suite runs offline. The explicit sample uses a fixed public title and no account credentials.
