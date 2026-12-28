# Review moderation

An authenticated report hides that review for the reporter immediately. Each check-in is immutable. Multiple reports for one check-in share a queue item. Blocking an author stays separate. Only the reported text and associated photos are evaluated. Account IDs, emails and reporter information are excluded from the model prompt.

The operator Mac uses a loopback-only Ollama server and the installed qwen3.8:27b-q8_0 vision model. The scheduled job checks the queue every two minutes while the operator is logged in. It starts the model only for pending work and stops its server after the batch. No cloud inference fallback is enabled. The local service requires about 30 GB of memory while running. While the Mac is offline, pending jobs stay queued.

## Before enabling

1. Apply migration 0011 and deploy the matching Worker together. Keep the migration on rollback. The original reviews remain intact.
2. Use a dedicated checkout on the operator Mac, with a private .env.deploy file containing the matching Cloudflare account ID and D1 access token. Keep credentials out of Git and the launch agent. Node 24+ is required.
3. Run the synthetic checks and install from that checkout.

```sh
bash scripts/run-review-queue.sh --self-test
bash scripts/install-review-queue.sh
launchctl print "gui/$(id -u)/com.xiuyuan.ramen.review-queue"
```

The queue worker takes up to five jobs at a time, one at a time per process. A lease prevents concurrent decisions. Offline inference or a missing image retries up to three times, then goes to manual review. A model decision never deletes a review or disables an account. An explicit violation hides the review and removes it from public ratings and photo serving. Public list caches refresh at the next scheduled Worker run. Photos cached before this change might still be available on a device.

## Operator review

Check the moderation queue and support inbox regularly. Handle reports within 24 hours. For pending appeals, use the D1 console for the correct environment. Review the item and evidence before changing its visibility. Keep user content out of logs and issue trackers.

```sql
SELECT checkin, status, reason, attempts, datetime(updated_at / 1000, 'unixepoch') AS updated
FROM review_moderation WHERE status IN ('manual','hidden','pending','processing')
ORDER BY updated_at ASC;
```

For a reviewed item, use a parameterized statement with the chosen status (kept or hidden) and check-in ID. A manual decision clears any lease. The original reporter continues to have that item hidden.

```sql
UPDATE review_moderation
SET status=?1, reason='operator', lease=NULL, refresh_cache=1, updated_at=unixepoch()*1000
WHERE checkin=?2 AND ?1 IN ('kept','hidden');
```

Stop the operator job with `launchctl bootout "gui/$(id -u)/com.xiuyuan.ramen.review-queue"`. Move its plist out of ~/Library/LaunchAgents to keep it stopped after login.
