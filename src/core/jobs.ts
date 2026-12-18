import type { AppPorts } from './ports';
import { materializeEdgesForItem } from './matchers/registry';
import { runFrontierJudgeSample } from './learning/judge';
import { fitWeightsAndCalibration } from './learning/fitter';
import { syncAllActivePeers } from './network/federation';

interface ClaimedJobRow extends Record<string, unknown> {
  id: string;
  job_type: string;
  payload_json: Record<string, unknown> | string | null;
  status: string;
  attempts: number;
}

function parsePayload(raw: Record<string, unknown> | string | null): Record<string, unknown> {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  return raw;
}

export interface DrainJobsResult {
  processed: number;
  completed: number;
  failed: number;
}

/**
 * Claims and processes up to `maxJobs` pending jobs from the `background_jobs` Postgres outbox
 * using `FOR UPDATE SKIP LOCKED` so concurrent workers never double-execute a job.
 */
export async function drainPendingJobs(
  ports: AppPorts,
  maxJobs = 10
): Promise<DrainJobsResult> {
  let processed = 0;
  let completed = 0;
  let failed = 0;

  for (let i = 0; i < maxJobs; i++) {
    const claimed = await ports.db.rawQuery<ClaimedJobRow>(
      `UPDATE background_jobs
       SET status = 'processing', started_at = now(), attempts = attempts + 1
       WHERE id = (
         SELECT id
         FROM background_jobs
         WHERE status = 'pending'
         ORDER BY created_at ASC
         LIMIT 1
         FOR UPDATE SKIP LOCKED
       )
       RETURNING id, job_type, payload_json, status, attempts`
    );

    const job = claimed[0];
    if (!job) break;

    processed++;
    const payload = parsePayload(job.payload_json);

    try {
      switch (job.job_type) {
        case 'materialize_edges': {
          const itemId =
            typeof payload.itemId === 'string'
              ? payload.itemId
              : typeof payload.item_id === 'string'
                ? payload.item_id
                : null;
          if (!itemId) {
            throw new Error('materialize_edges job missing itemId');
          }
          await materializeEdgesForItem(ports, itemId);
          break;
        }
        case 'frontier_judge_sample': {
          const sampleSize =
            typeof payload.sampleSize === 'number'
              ? payload.sampleSize
              : typeof payload.limit === 'number'
                ? payload.limit
                : 8;
          await runFrontierJudgeSample(ports, { sampleSize });
          break;
        }
        case 'fit_weights': {
          const targetStrategyId =
            typeof payload.targetStrategyId === 'string'
              ? payload.targetStrategyId
              : 'learned_ltr@v1';
          await fitWeightsAndCalibration(ports, targetStrategyId);
          break;
        }
        case 'sync_peer_feeds': {
          await syncAllActivePeers(ports);
          break;
        }
        default: {
          throw new Error(`Unknown background job type: ${String(job.job_type)}`);
        }
      }

      await ports.db.rawQuery(
        `UPDATE background_jobs
         SET status = 'completed', completed_at = now(), last_error = NULL
         WHERE id = $1`,
        [job.id]
      );
      completed++;
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      await ports.db.rawQuery(
        `UPDATE background_jobs
         SET status = 'failed', completed_at = now(), last_error = $2
         WHERE id = $1`,
        [job.id, errorMessage.slice(0, 2000)]
      );
      failed++;
    }
  }

  return { processed, completed, failed };
}
