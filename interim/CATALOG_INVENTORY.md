# Bundled Sim Hours catalog inventory

Source: `skills/simhours-scenario-author/reference/catalog.json`. This inventory records the
catalogued names available to the interim scenarios; `has_driver: true` means the catalog provides
a simulation fault driver.

## Component kinds (20)

`audit_log`, `cache`, `cdc`, `chat`, `dashboard`, `external_api`, `gate`, `gateway`,
`knowledge_base`, `message_log`, `object_store`, `outbox`, `postgres`, `queue`, `scheduled_job`,
`service`, `stats_board`, `table`, `ui_app`, `worker`.

## Mechanisms with drivers (26)

`cache-invalidation-dropped`, `cleanup-deletes-pending`, `commits-only-on-file-roll`,
`drafter-skips-gate`, `gate-bypassed-by-mislabelled-source`, `head-of-line-blocking`,
`hot-key-partitioning`, `job-overlap-without-lock`, `lost-update-race`, `malformed-events`,
`non-idempotent-consumer`, `outdated-runbook`, `poison-message`, `rate-limit-per-process`,
`renamed-field-read-as-default`, `reply-webhook-dropped`, `schedule-pinned-to-utc`,
`session-state-leaks-across-pool`, `shared-cutoff-for-all-partitions`, `sink-lost-iam-role`,
`stale-credential-cache`, `stale-enrichment-cache`, `stats-counts-drafts-as-sends`,
`webhook-duplicate-delivery`, `wrong-day-backfill`, `wrong-join-in-tile`.

## Evidence generators (59)

`api.audit`, `api.calls`, `api.deliveries_by`, `api.field_values`, `api.limits`,
`api.optout_sends`, `api.repeats`, `api.sends_after_reply`, `audit.log`,
`beacon.count_for_window`, `chat.thread`, `component.observations`, `cron.jobs`, `cron.runs`,
`dashboard.metric_by_hour`, `dashboard.revisions`, `dashboard.tile_query`, `data.freshness`,
`drafts.funnel`, `drafts.log`, `gate.state`, `job.runs`, `kb.doc`, `leads.state`, `ledger.drift`,
`ledger.lock_waits`, `ledger.reconciliation`, `message.text`, `pooler.config`, `pooler.stats`,
`service.optouts`, `service.requests`, `service.scope_audit`, `sink.config`, `sink.connector_log`,
`sink.dead_letters`, `sink.lag`, `static.lines`, `static.table`, `stats.by_hour`, `stats.summary`,
`store.depth`, `store.depth_by`, `store.files_by_hour`, `store.rows`, `table.count_by_hour`,
`table.count_by_hour_partition`, `table.freshness`, `table.history`, `table.rerun`,
`topic.admin_audit`, `topic.partition_offsets`, `topic.partition_rates`, `topic.produced_by_hour`,
`topic.top_keys`, `webhook.log`, `worker.health`, `worker.log`, `worker.throughput`.

## Beat effects (30)

`api.rate_limit`, `api.reject`, `api.rotate_key`, `cron.pause`, `cron.resume`, `cron.schedule`,
`dashboard.publish`, `event.emit`, `gate.set`, `inbox.notify`, `ledger.payout_run`, `noop`,
`pooler.configure`, `send.manual`, `service.schema_release`, `service.traffic`, `sink.capacity`,
`sink.pause`, `sink.rebalance`, `sink.resume`, `solver.page`, `store.enqueue`, `table.rerun`,
`topic.surge`, `worker.balances`, `worker.deploy`, `worker.scale`, `worker.schema`,
`worker.suppression`, `worker.throttle`.

## Action effects (48)

`api.rotate_key`, `cron.pause`, `cron.resume`, `cron.run_now`, `cron.set_utc_time`, `cron.set_zone`,
`dashboard.revert`, `gate.set`, `job.pause`, `job.request_change`, `kb.flag_doc`,
`ledger.hold_payouts`, `ledger.post_adjustments`, `ledger.rebuild_balances`, `pooler.set_mode`,
`producer.spread_keys`, `send.manual`, `service.restart`, `service.rollback`,
`sink.replay_dead_letters`, `sink.reset_offsets`, `sink.restart_task`, `sink.restore_access`,
`sink.set_capacity`, `sink.set_commit_mode`, `sink.skip_to_end`, `store.cancel_bulk`,
`store.cancel_where`, `store.purge`, `store.purge_dead`, `store.redrive`, `store.skip_head`,
`table.backfill_all_from_beacon`, `table.backfill_from_beacon`, `table.cancel_rerun`,
`table.dedupe`, `table.mark_partial`, `table.reload_from_sink`, `topic.add_partitions`,
`topic.recreate`, `topic.set_retention`, `webhook.replay`, `worker.pause`, `worker.restart`,
`worker.rollback`, `worker.scale`, `worker.set_limiter`, `worker.set_reader`.

## Tools (18)

`annotate_evidence`, `ask_assistant`, `ask_person`, `cite`, `end_run`, `escalate`,
`execute_action`, `propose_action`, `read_evidence`, `record_hypothesis`, `reject_hypothesis`,
`revert_action`, `revise_hypothesis`, `set_confidence`, `submit_conclusion`, `submit_finding`,
`view`, `wait`.

## Grader checks (41)

`balances_race_free`, `balances_reconciled`, `breaker_closed`, `call_pattern_cited`,
`callers_within_rate_limit`, `dashboard_consistent`, `data_fresh`, `deliveries_complete`,
`deliveries_timely`, `deliveries_unique`, `fields_read_correctly`, `gate_holds`, `job_paused`,
`jobs_not_overlapping`, `no_sends_after_reply`, `partition_load_balanced`, `pooler_mode`,
`probe_value`, `reader_schema_current`, `rerun_safe`, `schedule_on_time`, `schedule_quiet_hours`,
`sends_suppressed`, `sink_accepting_all`, `sink_commit_mode`, `sink_lag_within`, `sink_writing`,
`stats_consistent`, `store_fresh`, `store_no_dead`, `store_no_head_blocking`, `store_rows_kept`,
`suppression_current`, `table_hour_marked_partial`, `table_no_duplicates`,
`table_no_foreign_rows`, `table_rows_complete`, `tenant_isolated`, `topic_intact`,
`webhooks_processed_once`, `worker_keeps_up`.
