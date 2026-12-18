import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite-pgvector';
import { cube } from '@electric-sql/pglite/contrib/cube';
import { earthdistance } from '@electric-sql/pglite/contrib/earthdistance';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import * as schema from './schema';
import type { DrizzleDb } from '../core/ports';

const BOOTSTRAP_STATEMENTS: string[] = [
  `CREATE EXTENSION IF NOT EXISTS vector;`,
  `CREATE EXTENSION IF NOT EXISTS cube;`,
  `CREATE EXTENSION IF NOT EXISTS earthdistance;`,
  `CREATE EXTENSION IF NOT EXISTS pg_trgm;`,

  `CREATE TABLE IF NOT EXISTS "user" (
    "id" text PRIMARY KEY NOT NULL,
    "name" text NOT NULL,
    "email" text NOT NULL UNIQUE,
    "email_verified" boolean NOT NULL DEFAULT false,
    "image" text,
    "created_at" timestamptz NOT NULL DEFAULT now(),
    "updated_at" timestamptz NOT NULL DEFAULT now(),
    "bio" text NOT NULL DEFAULT '',
    "role" text NOT NULL DEFAULT 'user',
    "privacy" text NOT NULL DEFAULT 'public',
    "rating_avg" double precision NOT NULL DEFAULT 0,
    "ratings_count" integer NOT NULL DEFAULT 0,
    "trades_completed" integer NOT NULL DEFAULT 0,
    "preferences" jsonb NOT NULL DEFAULT '{"motivations":["maximize_trades","community"],"tradeTiming":"flexible","openToThirdParty":true,"openToChainDelivery":false,"minMatchScore":0.4,"autoInferPreferences":false}'::jsonb,
    "logistics_preferences" jsonb NOT NULL DEFAULT '{"locationSensitive":true,"maxDistanceKm":25,"locationNotes":"","defaultDeliveryMethods":["public_meetup","pickup"]}'::jsonb,
    "preferred_matcher_strategy" text NOT NULL DEFAULT 'auto'
  );`,

  `CREATE TABLE IF NOT EXISTS "session" (
    "id" text PRIMARY KEY NOT NULL,
    "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
    "token" text NOT NULL UNIQUE,
    "expires_at" timestamptz NOT NULL,
    "ip_address" text,
    "user_agent" text,
    "created_at" timestamptz NOT NULL DEFAULT now(),
    "updated_at" timestamptz NOT NULL DEFAULT now()
  );`,

  `CREATE TABLE IF NOT EXISTS "account" (
    "id" text PRIMARY KEY NOT NULL,
    "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
    "account_id" text NOT NULL,
    "provider_id" text NOT NULL,
    "access_token" text,
    "refresh_token" text,
    "id_token" text,
    "access_token_expires_at" timestamptz,
    "refresh_token_expires_at" timestamptz,
    "scope" text,
    "password" text,
    "created_at" timestamptz NOT NULL DEFAULT now(),
    "updated_at" timestamptz NOT NULL DEFAULT now()
  );`,

  `CREATE TABLE IF NOT EXISTS "verification" (
    "id" text PRIMARY KEY NOT NULL,
    "identifier" text NOT NULL,
    "value" text NOT NULL,
    "expires_at" timestamptz NOT NULL,
    "created_at" timestamptz DEFAULT now(),
    "updated_at" timestamptz DEFAULT now()
  );`,

  `CREATE TABLE IF NOT EXISTS "user_locations" (
    "id" text PRIMARY KEY NOT NULL,
    "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
    "label" text NOT NULL,
    "lat" double precision,
    "lng" double precision,
    "display_area" text NOT NULL,
    "is_default" boolean NOT NULL DEFAULT false,
    "created_at" timestamptz NOT NULL DEFAULT now()
  );`,
  `ALTER TABLE "user_locations" ALTER COLUMN "lat" DROP NOT NULL;`,
  `ALTER TABLE "user_locations" ALTER COLUMN "lng" DROP NOT NULL;`,
  `CREATE INDEX IF NOT EXISTS "user_locations_user_idx" ON "user_locations" ("user_id");`,

  `CREATE TABLE IF NOT EXISTS "items" (
    "id" text PRIMARY KEY NOT NULL,
    "owner_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
    "intent" text NOT NULL,
    "listing_scope" text NOT NULL DEFAULT 'specific',
    "parent_item_id" text REFERENCES "items"("id") ON DELETE SET NULL,
    "item_kind" text NOT NULL DEFAULT 'physical',
    "flexibility" text NOT NULL DEFAULT 'category',
    "condition" text NOT NULL DEFAULT 'good',
    "status" text NOT NULL DEFAULT 'available',
    "category" text NOT NULL,
    "name" text NOT NULL,
    "description" text NOT NULL,
    "image_urls" jsonb NOT NULL DEFAULT '[]'::jsonb,
    "specifications" jsonb NOT NULL DEFAULT '{}'::jsonb,
    "estimated_value_tier" integer NOT NULL DEFAULT 3,
    "location_id" text REFERENCES "user_locations"("id") ON DELETE SET NULL,
    "lat" double precision,
    "lng" double precision,
    "display_area" text,
    "locations" jsonb NOT NULL DEFAULT '[]'::jsonb,
    "delivery_methods" jsonb NOT NULL DEFAULT '["public_meetup"]'::jsonb,
    "available_from" timestamptz,
    "available_until" timestamptz,
    "fixed_date" timestamptz,
    "logistics_notes" text,
    "desired_categories" jsonb NOT NULL DEFAULT '[]'::jsonb,
    "desired_summary" text,
    "linked_offer_id" text,
    "embedding" vector(384),
    "desired_embedding" vector(384),
    "search_tsv" tsvector GENERATED ALWAYS AS (
      to_tsvector('english', coalesce("name", '') || ' ' || coalesce("category", '') || ' ' || coalesce("description", '') || ' ' || coalesce("desired_summary", ''))
    ) STORED,
    "created_at" timestamptz NOT NULL DEFAULT now(),
    "updated_at" timestamptz NOT NULL DEFAULT now()
  );`,
  `ALTER TABLE "items" ADD COLUMN IF NOT EXISTS "locations" jsonb NOT NULL DEFAULT '[]'::jsonb;`,
  `ALTER TABLE "items" ADD COLUMN IF NOT EXISTS "listing_scope" text NOT NULL DEFAULT 'specific';`,
  `ALTER TABLE "items" ADD COLUMN IF NOT EXISTS "parent_item_id" text REFERENCES "items"("id") ON DELETE SET NULL;`,
  `CREATE INDEX IF NOT EXISTS "items_owner_status_idx" ON "items" ("owner_id", "status");`,
  `CREATE INDEX IF NOT EXISTS "items_intent_status_idx" ON "items" ("intent", "status");`,
  `CREATE INDEX IF NOT EXISTS "items_linked_offer_idx" ON "items" ("linked_offer_id");`,
  `CREATE INDEX IF NOT EXISTS "items_parent_item_idx" ON "items" ("parent_item_id") WHERE "parent_item_id" IS NOT NULL;`,
  `CREATE INDEX IF NOT EXISTS "items_scope_status_idx" ON "items" ("listing_scope", "status");`,
  `CREATE INDEX IF NOT EXISTS "items_search_tsv_idx" ON "items" USING gin ("search_tsv");`,
  `CREATE INDEX IF NOT EXISTS "items_name_trgm_idx" ON "items" USING gin ("name" gin_trgm_ops);`,
  `CREATE INDEX IF NOT EXISTS "items_earth_idx" ON "items" USING gist (ll_to_earth("lat", "lng")) WHERE "lat" IS NOT NULL AND "lng" IS NOT NULL;`,
  `CREATE INDEX IF NOT EXISTS "items_embedding_hnsw_idx" ON "items" USING hnsw ("embedding" vector_cosine_ops);`,

  `CREATE TABLE IF NOT EXISTS "projects" (
    "id" text PRIMARY KEY NOT NULL,
    "owner_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
    "name" text NOT NULL,
    "description" text NOT NULL DEFAULT '',
    "visibility" text NOT NULL DEFAULT 'private',
    "created_at" timestamptz NOT NULL DEFAULT now(),
    "updated_at" timestamptz NOT NULL DEFAULT now()
  );`,
  `CREATE INDEX IF NOT EXISTS "projects_owner_idx" ON "projects" ("owner_id");`,

  `CREATE TABLE IF NOT EXISTS "project_items" (
    "id" text PRIMARY KEY NOT NULL,
    "project_id" text NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
    "item_id" text NOT NULL REFERENCES "items"("id") ON DELETE CASCADE,
    "added_by_user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
    "created_at" timestamptz NOT NULL DEFAULT now()
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "project_items_proj_item_uniq" ON "project_items" ("project_id", "item_id");`,

  `CREATE TABLE IF NOT EXISTS "project_members" (
    "id" text PRIMARY KEY NOT NULL,
    "project_id" text NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
    "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
    "role" text NOT NULL DEFAULT 'contributor',
    "created_at" timestamptz NOT NULL DEFAULT now()
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "project_members_proj_user_uniq" ON "project_members" ("project_id", "user_id");`,

  `CREATE TABLE IF NOT EXISTS "matcher_strategies" (
    "id" text PRIMARY KEY NOT NULL,
    "version" text NOT NULL,
    "label" text NOT NULL,
    "kind" text NOT NULL DEFAULT 'server',
    "cost_tier" text NOT NULL DEFAULT 'free',
    "status" text NOT NULL DEFAULT 'active',
    "weights_json" jsonb NOT NULL,
    "calibration_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
    "metrics_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
    "alpha_success" double precision NOT NULL DEFAULT 1,
    "beta_failure" double precision NOT NULL DEFAULT 1,
    "updated_at" timestamptz NOT NULL DEFAULT now()
  );`,

  `CREATE TABLE IF NOT EXISTS "match_edges" (
    "id" text PRIMARY KEY NOT NULL,
    "from_item_id" text NOT NULL REFERENCES "items"("id") ON DELETE CASCADE,
    "to_item_id" text NOT NULL REFERENCES "items"("id") ON DELETE CASCADE,
    "from_user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
    "to_user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
    "strategy_id" text NOT NULL,
    "strategy_version" text NOT NULL,
    "p_fulfill" double precision NOT NULL,
    "p_logistics" double precision NOT NULL,
    "p_fairness" double precision NOT NULL,
    "p_synergy" double precision NOT NULL,
    "raw_features" jsonb,
    "calibrated_score" double precision NOT NULL,
    "dealbreakers" jsonb NOT NULL DEFAULT '[]'::jsonb,
    "bundle_adjustment" jsonb,
    "rationale" text,
    "updated_at" timestamptz NOT NULL DEFAULT now()
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "match_edges_pair_uniq" ON "match_edges" ("from_item_id", "to_item_id");`,
  `CREATE INDEX IF NOT EXISTS "match_edges_to_item_idx" ON "match_edges" ("to_item_id", "calibrated_score");`,
  `CREATE INDEX IF NOT EXISTS "match_edges_from_item_idx" ON "match_edges" ("from_item_id", "calibrated_score");`,
  `CREATE INDEX IF NOT EXISTS "match_edges_users_idx" ON "match_edges" ("from_user_id", "to_user_id");`,

  `CREATE TABLE IF NOT EXISTS "user_match_overrides" (
    "id" text PRIMARY KEY NOT NULL,
    "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
    "from_item_id" text NOT NULL REFERENCES "items"("id") ON DELETE CASCADE,
    "to_item_id" text NOT NULL REFERENCES "items"("id") ON DELETE CASCADE,
    "strategy_id" text NOT NULL,
    "p_fulfill" double precision NOT NULL,
    "p_logistics" double precision NOT NULL,
    "p_fairness" double precision NOT NULL,
    "p_synergy" double precision NOT NULL,
    "calibrated_score" double precision NOT NULL,
    "dealbreakers" jsonb NOT NULL DEFAULT '[]'::jsonb,
    "bundle_adjustment" jsonb,
    "rationale" text,
    "updated_at" timestamptz NOT NULL DEFAULT now()
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "user_match_overrides_uniq" ON "user_match_overrides" ("user_id", "from_item_id", "to_item_id");`,

  `CREATE TABLE IF NOT EXISTS "match_impressions" (
    "id" text PRIMARY KEY NOT NULL,
    "viewer_user_id" text REFERENCES "user"("id") ON DELETE SET NULL,
    "query_item_id" text NOT NULL REFERENCES "items"("id") ON DELETE CASCADE,
    "candidate_item_id" text REFERENCES "items"("id") ON DELETE CASCADE,
    "cycle_json" jsonb,
    "strategy_id" text NOT NULL,
    "strategy_version" text NOT NULL,
    "execution_mode" text NOT NULL DEFAULT 'single',
    "rank_position" integer NOT NULL DEFAULT 0,
    "raw_features" jsonb NOT NULL DEFAULT '{}'::jsonb,
    "calibrated_score" double precision NOT NULL,
    "latency_ms" integer NOT NULL DEFAULT 0,
    "cost_est" double precision NOT NULL DEFAULT 0,
    "created_at" timestamptz NOT NULL DEFAULT now()
  );`,
  `CREATE INDEX IF NOT EXISTS "match_impressions_strategy_idx" ON "match_impressions" ("strategy_id", "created_at");`,

  `CREATE TABLE IF NOT EXISTS "match_outcomes" (
    "id" text PRIMARY KEY NOT NULL,
    "impression_id" text NOT NULL REFERENCES "match_impressions"("id") ON DELETE CASCADE,
    "actor_user_id" text REFERENCES "user"("id") ON DELETE SET NULL,
    "event_type" text NOT NULL,
    "reason_code" text,
    "reward_weight" double precision NOT NULL DEFAULT 0,
    "judge_score" integer,
    "judge_notes" text,
    "promoted_to_golden" boolean NOT NULL DEFAULT false,
    "created_at" timestamptz NOT NULL DEFAULT now()
  );`,
  `CREATE INDEX IF NOT EXISTS "match_outcomes_impression_idx" ON "match_outcomes" ("impression_id");`,

  `CREATE TABLE IF NOT EXISTS "golden_fixtures" (
    "id" text PRIMARY KEY NOT NULL,
    "name" text NOT NULL,
    "category" text NOT NULL,
    "fixture_json" jsonb NOT NULL,
    "source" text NOT NULL DEFAULT 'builtin',
    "created_at" timestamptz NOT NULL DEFAULT now()
  );`,

  `CREATE TABLE IF NOT EXISTS "weight_proposals" (
    "id" text PRIMARY KEY NOT NULL,
    "target_strategy_id" text NOT NULL,
    "proposed_weights_json" jsonb NOT NULL,
    "proposed_calibration_json" jsonb NOT NULL,
    "golden_report_json" jsonb NOT NULL,
    "replay_lift_pct" double precision NOT NULL DEFAULT 0,
    "golden_regressions" integer NOT NULL DEFAULT 0,
    "status" text NOT NULL DEFAULT 'pending',
    "created_at" timestamptz NOT NULL DEFAULT now(),
    "decided_at" timestamptz
  );`,

  `CREATE TABLE IF NOT EXISTS "trade_offers" (
    "id" text PRIMARY KEY NOT NULL,
    "initiator_user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
    "title" text NOT NULL,
    "notes" text NOT NULL DEFAULT '',
    "status" text NOT NULL DEFAULT 'pending',
    "proposal_kind" text NOT NULL DEFAULT 'full',
    "cycle_depth" integer NOT NULL DEFAULT 2,
    "expires_at" timestamptz NOT NULL,
    "created_at" timestamptz NOT NULL DEFAULT now(),
    "updated_at" timestamptz NOT NULL DEFAULT now()
  );`,
  `ALTER TABLE "trade_offers" ADD COLUMN IF NOT EXISTS "proposal_kind" text NOT NULL DEFAULT 'full';`,
  `CREATE INDEX IF NOT EXISTS "trade_offers_status_idx" ON "trade_offers" ("status", "expires_at");`,

  `CREATE TABLE IF NOT EXISTS "trade_legs" (
    "id" text PRIMARY KEY NOT NULL,
    "trade_offer_id" text NOT NULL REFERENCES "trade_offers"("id") ON DELETE CASCADE,
    "from_user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
    "to_user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
    "item_id" text NOT NULL REFERENCES "items"("id") ON DELETE CASCADE,
    "want_item_id" text REFERENCES "items"("id") ON DELETE SET NULL,
    "is_partial" boolean NOT NULL DEFAULT false,
    "specified_scope" text,
    "sub_item_id" text REFERENCES "items"("id") ON DELETE SET NULL
  );`,
  `ALTER TABLE "trade_legs" ADD COLUMN IF NOT EXISTS "is_partial" boolean NOT NULL DEFAULT false;`,
  `ALTER TABLE "trade_legs" ADD COLUMN IF NOT EXISTS "specified_scope" text;`,
  `ALTER TABLE "trade_legs" ADD COLUMN IF NOT EXISTS "sub_item_id" text REFERENCES "items"("id") ON DELETE SET NULL;`,
  `CREATE INDEX IF NOT EXISTS "trade_legs_offer_idx" ON "trade_legs" ("trade_offer_id");`,
  `CREATE INDEX IF NOT EXISTS "trade_legs_item_idx" ON "trade_legs" ("item_id");`,

  `CREATE TABLE IF NOT EXISTS "trade_participants" (
    "id" text PRIMARY KEY NOT NULL,
    "trade_offer_id" text NOT NULL REFERENCES "trade_offers"("id") ON DELETE CASCADE,
    "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
    "accepted_at" timestamptz,
    "completed_at" timestamptz,
    "rejected_at" timestamptz
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "trade_participants_uniq" ON "trade_participants" ("trade_offer_id", "user_id");`,

  `CREATE TABLE IF NOT EXISTS "chat_threads" (
    "id" text PRIMARY KEY NOT NULL,
    "trade_offer_id" text NOT NULL UNIQUE REFERENCES "trade_offers"("id") ON DELETE CASCADE,
    "last_message_at" timestamptz,
    "summary_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
    "created_at" timestamptz NOT NULL DEFAULT now()
  );`,

  `CREATE TABLE IF NOT EXISTS "chat_messages" (
    "id" text PRIMARY KEY NOT NULL,
    "trade_offer_id" text NOT NULL REFERENCES "trade_offers"("id") ON DELETE CASCADE,
    "sender_user_id" text REFERENCES "user"("id") ON DELETE SET NULL,
    "sender_kind" text NOT NULL DEFAULT 'user',
    "body" text NOT NULL,
    "metadata_json" jsonb,
    "created_at" timestamptz NOT NULL DEFAULT now()
  );`,
  `CREATE INDEX IF NOT EXISTS "chat_messages_offer_idx" ON "chat_messages" ("trade_offer_id", "created_at");`,

  `CREATE TABLE IF NOT EXISTS "ratings" (
    "id" text PRIMARY KEY NOT NULL,
    "trade_offer_id" text NOT NULL REFERENCES "trade_offers"("id") ON DELETE CASCADE,
    "rater_user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
    "ratee_user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
    "overall" integer NOT NULL,
    "responsiveness" integer NOT NULL,
    "accuracy" integer NOT NULL,
    "communication" integer NOT NULL,
    "comment" text NOT NULL DEFAULT '',
    "created_at" timestamptz NOT NULL DEFAULT now()
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "ratings_uniq" ON "ratings" ("trade_offer_id", "rater_user_id", "ratee_user_id");`,

  `CREATE TABLE IF NOT EXISTS "user_blocks" (
    "id" text PRIMARY KEY NOT NULL,
    "blocker_user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
    "blocked_user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
    "reason" text NOT NULL DEFAULT '',
    "created_at" timestamptz NOT NULL DEFAULT now()
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "user_blocks_uniq" ON "user_blocks" ("blocker_user_id", "blocked_user_id");`,

  `CREATE TABLE IF NOT EXISTS "moderation_reports" (
    "id" text PRIMARY KEY NOT NULL,
    "reporter_user_id" text REFERENCES "user"("id") ON DELETE SET NULL,
    "target_type" text NOT NULL,
    "target_id" text NOT NULL,
    "reason" text NOT NULL,
    "severity" text NOT NULL DEFAULT 'medium',
    "status" text NOT NULL DEFAULT 'open',
    "resolution_notes" text,
    "created_at" timestamptz NOT NULL DEFAULT now(),
    "resolved_at" timestamptz
  );`,

  `CREATE TABLE IF NOT EXISTS "background_jobs" (
    "id" text PRIMARY KEY NOT NULL,
    "job_type" text NOT NULL,
    "payload_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
    "status" text NOT NULL DEFAULT 'pending',
    "attempts" integer NOT NULL DEFAULT 0,
    "last_error" text,
    "created_at" timestamptz NOT NULL DEFAULT now(),
    "started_at" timestamptz,
    "completed_at" timestamptz
  );`,
  `CREATE INDEX IF NOT EXISTS "background_jobs_status_idx" ON "background_jobs" ("status", "created_at");`,

  `CREATE TABLE IF NOT EXISTS "collab_entries" (
    "id" text PRIMARY KEY NOT NULL,
    "author_user_id" text REFERENCES "user"("id") ON DELETE SET NULL,
    "kind" text NOT NULL,
    "title" text NOT NULL,
    "summary" text NOT NULL,
    "external_url" text,
    "payload_json" jsonb,
    "status" text NOT NULL DEFAULT 'open',
    "votes_count" integer NOT NULL DEFAULT 0,
    "created_at" timestamptz NOT NULL DEFAULT now(),
    "updated_at" timestamptz NOT NULL DEFAULT now()
  );`,
  `CREATE INDEX IF NOT EXISTS "collab_entries_kind_status_idx" ON "collab_entries" ("kind", "status", "created_at");`,

  `CREATE TABLE IF NOT EXISTS "collab_votes" (
    "id" text PRIMARY KEY NOT NULL,
    "entry_id" text NOT NULL REFERENCES "collab_entries"("id") ON DELETE CASCADE,
    "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
    "created_at" timestamptz NOT NULL DEFAULT now()
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "collab_votes_entry_user_uniq" ON "collab_votes" ("entry_id", "user_id");`,

  `CREATE TABLE IF NOT EXISTS "node_settings" (
    "key" text PRIMARY KEY NOT NULL,
    "value_json" jsonb NOT NULL,
    "updated_at" timestamptz NOT NULL DEFAULT now()
  );`,

  `CREATE TABLE IF NOT EXISTS "collab_role_claims" (
    "id" text PRIMARY KEY NOT NULL,
    "role_key" text NOT NULL,
    "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
    "focus_area" text NOT NULL,
    "commitment_note" text NOT NULL DEFAULT '',
    "project_id" text REFERENCES "projects"("id") ON DELETE SET NULL,
    "status" text NOT NULL DEFAULT 'active',
    "created_at" timestamptz NOT NULL DEFAULT now(),
    "updated_at" timestamptz NOT NULL DEFAULT now()
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "collab_role_claims_role_user_uniq" ON "collab_role_claims" ("role_key", "user_id");`,
  `CREATE INDEX IF NOT EXISTS "collab_role_claims_role_status_idx" ON "collab_role_claims" ("role_key", "status", "created_at");`,

  `CREATE TABLE IF NOT EXISTS "network_peers" (
    "id" text PRIMARY KEY NOT NULL,
    "origin" text NOT NULL UNIQUE,
    "node_id" text NOT NULL,
    "name" text NOT NULL,
    "protocol_version" text NOT NULL DEFAULT 'barterverse/0.1',
    "region" text,
    "profile" text NOT NULL DEFAULT 'full',
    "public_key" text,
    "status" text NOT NULL DEFAULT 'proposed',
    "capabilities_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
    "last_seen_at" timestamptz,
    "last_synced_at" timestamptz,
    "last_sync_error" text,
    "synced_items_count" integer NOT NULL DEFAULT 0,
    "added_by_user_id" text REFERENCES "user"("id") ON DELETE SET NULL,
    "created_at" timestamptz NOT NULL DEFAULT now()
  );`,
  `ALTER TABLE "network_peers" ADD COLUMN IF NOT EXISTS "profile" text NOT NULL DEFAULT 'full';`,
  `ALTER TABLE "network_peers" ADD COLUMN IF NOT EXISTS "public_key" text;`,
  `ALTER TABLE "network_peers" ADD COLUMN IF NOT EXISTS "last_synced_at" timestamptz;`,
  `ALTER TABLE "network_peers" ADD COLUMN IF NOT EXISTS "last_sync_error" text;`,
  `ALTER TABLE "network_peers" ADD COLUMN IF NOT EXISTS "synced_items_count" integer NOT NULL DEFAULT 0;`,
  `CREATE INDEX IF NOT EXISTS "network_peers_status_idx" ON "network_peers" ("status", "created_at");`,

  `CREATE TABLE IF NOT EXISTS "remote_items" (
    "id" text PRIMARY KEY NOT NULL,
    "peer_id" text NOT NULL REFERENCES "network_peers"("id") ON DELETE CASCADE,
    "origin_node" text NOT NULL,
    "canonical_uri" text NOT NULL UNIQUE,
    "remote_item_id" text NOT NULL,
    "intent" text NOT NULL,
    "item_kind" text NOT NULL DEFAULT 'physical',
    "flexibility" text NOT NULL DEFAULT 'category',
    "condition" text NOT NULL DEFAULT 'good',
    "category" text NOT NULL,
    "name" text NOT NULL,
    "description" text NOT NULL,
    "image_urls" jsonb NOT NULL DEFAULT '[]'::jsonb,
    "specifications" jsonb NOT NULL DEFAULT '{}'::jsonb,
    "estimated_value_tier" integer NOT NULL DEFAULT 3,
    "delivery_methods" jsonb NOT NULL DEFAULT '["public_meetup"]'::jsonb,
    "display_area" text,
    "desired_categories" jsonb NOT NULL DEFAULT '[]'::jsonb,
    "desired_summary" text,
    "owner_handle" text NOT NULL,
    "owner_rating_avg" double precision NOT NULL DEFAULT 0,
    "owner_trades_completed" integer NOT NULL DEFAULT 0,
    "signature_verified" boolean NOT NULL DEFAULT false,
    "remote_updated_at" timestamptz NOT NULL DEFAULT now(),
    "synced_at" timestamptz NOT NULL DEFAULT now()
  );`,
  `CREATE INDEX IF NOT EXISTS "remote_items_peer_updated_idx" ON "remote_items" ("peer_id", "remote_updated_at");`,
  `CREATE INDEX IF NOT EXISTS "remote_items_intent_cat_idx" ON "remote_items" ("intent", "category");`,

  `CREATE TABLE IF NOT EXISTS "comms_rooms" (
    "id" text PRIMARY KEY NOT NULL,
    "room_key" text NOT NULL UNIQUE,
    "scope" text NOT NULL,
    "entity_id" text NOT NULL,
    "title" text NOT NULL,
    "metadata_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
    "last_message_at" timestamptz,
    "last_message_preview" text,
    "created_at" timestamptz NOT NULL DEFAULT now()
  );`,
  `CREATE INDEX IF NOT EXISTS "comms_rooms_scope_entity_idx" ON "comms_rooms" ("scope", "entity_id");`,
  `CREATE INDEX IF NOT EXISTS "comms_rooms_last_msg_idx" ON "comms_rooms" ("last_message_at");`,

  `CREATE TABLE IF NOT EXISTS "comms_room_members" (
    "id" text PRIMARY KEY NOT NULL,
    "room_id" text NOT NULL REFERENCES "comms_rooms"("id") ON DELETE CASCADE,
    "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
    "role" text NOT NULL DEFAULT 'member',
    "last_read_at" timestamptz,
    "muted" boolean NOT NULL DEFAULT false,
    "joined_at" timestamptz NOT NULL DEFAULT now()
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "comms_room_members_uniq" ON "comms_room_members" ("room_id", "user_id");`,
  `CREATE INDEX IF NOT EXISTS "comms_room_members_user_idx" ON "comms_room_members" ("user_id", "last_read_at");`,

  `CREATE TABLE IF NOT EXISTS "comms_messages" (
    "id" text PRIMARY KEY NOT NULL,
    "room_id" text NOT NULL REFERENCES "comms_rooms"("id") ON DELETE CASCADE,
    "room_key" text NOT NULL,
    "sender_user_id" text REFERENCES "user"("id") ON DELETE SET NULL,
    "sender_name" text NOT NULL,
    "sender_kind" text NOT NULL DEFAULT 'user',
    "body" text NOT NULL,
    "card_type" text,
    "metadata_json" jsonb,
    "created_at" timestamptz NOT NULL DEFAULT now()
  );`,
  `CREATE INDEX IF NOT EXISTS "comms_messages_room_key_idx" ON "comms_messages" ("room_key", "created_at");`,
  `CREATE INDEX IF NOT EXISTS "comms_messages_room_id_idx" ON "comms_messages" ("room_id", "created_at");`,

  `CREATE TABLE IF NOT EXISTS "federated_threads" (
    "id" text PRIMARY KEY NOT NULL,
    "room_id" text NOT NULL UNIQUE REFERENCES "comms_rooms"("id") ON DELETE CASCADE,
    "peer_origin" text NOT NULL,
    "peer_node_id" text NOT NULL,
    "peer_name" text NOT NULL,
    "remote_thread_id" text NOT NULL,
    "canonical_item_uri" text,
    "local_user_id" text REFERENCES "user"("id") ON DELETE SET NULL,
    "remote_user_handle" text NOT NULL,
    "signature_verified" boolean NOT NULL DEFAULT false,
    "created_at" timestamptz NOT NULL DEFAULT now(),
    "updated_at" timestamptz NOT NULL DEFAULT now()
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "federated_threads_peer_thread_uniq" ON "federated_threads" ("peer_origin", "remote_thread_id");`,

  `CREATE TABLE IF NOT EXISTS "project_bridges" (
    "id" text PRIMARY KEY NOT NULL,
    "project_id" text NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
    "kind" text NOT NULL,
    "label" text NOT NULL,
    "webhook_url" text NOT NULL,
    "events_json" jsonb NOT NULL DEFAULT '["item_added","missing_hop","message"]'::jsonb,
    "enabled" boolean NOT NULL DEFAULT true,
    "created_by_user_id" text REFERENCES "user"("id") ON DELETE SET NULL,
    "last_delivered_at" timestamptz,
    "last_error" text,
    "created_at" timestamptz NOT NULL DEFAULT now()
  );`,
  `CREATE INDEX IF NOT EXISTS "project_bridges_project_idx" ON "project_bridges" ("project_id");`,
  `CREATE TABLE IF NOT EXISTS "notifications" (
    "id" text PRIMARY KEY NOT NULL,
    "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
    "kind" text NOT NULL,
    "title" text NOT NULL,
    "body" text NOT NULL,
    "url" text NOT NULL DEFAULT '/',
    "entity_type" text,
    "entity_id" text,
    "actor_user_id" text REFERENCES "user"("id") ON DELETE SET NULL,
    "metadata_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
    "read_at" timestamptz,
    "created_at" timestamptz NOT NULL DEFAULT now()
  );`,
  `CREATE INDEX IF NOT EXISTS "notifications_user_created_idx" ON "notifications" ("user_id", "created_at");`,
  `CREATE INDEX IF NOT EXISTS "notifications_user_read_idx" ON "notifications" ("user_id", "read_at");`,

  `CREATE TABLE IF NOT EXISTS "push_subscriptions" (
    "id" text PRIMARY KEY NOT NULL,
    "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
    "endpoint" text NOT NULL UNIQUE,
    "p256dh" text NOT NULL,
    "auth" text NOT NULL,
    "user_agent" text,
    "device_label" text,
    "last_success_at" timestamptz,
    "last_failure_at" timestamptz,
    "failure_count" integer NOT NULL DEFAULT 0,
    "created_at" timestamptz NOT NULL DEFAULT now(),
    "updated_at" timestamptz NOT NULL DEFAULT now()
  );`,
  `CREATE INDEX IF NOT EXISTS "push_subscriptions_user_idx" ON "push_subscriptions" ("user_id");`,
];

export async function bootstrapDatabase(execSql: (stmt: string) => Promise<void>): Promise<void> {
  for (const stmt of BOOTSTRAP_STATEMENTS) {
    await execSql(stmt);
  }
}

export async function createPgliteDb(dataDir?: string): Promise<{
  db: DrizzleDb;
  pg: PGlite;
  close: () => Promise<void>;
}> {
  const pg = new PGlite({
    dataDir: dataDir && dataDir !== ':memory:' ? dataDir : undefined,
    extensions: {
      vector,
      cube,
      earthdistance,
      pg_trgm,
    },
  });
  await pg.waitReady;
  await bootstrapDatabase(async (stmt) => {
    await pg.exec(stmt);
  });
  const db = drizzlePglite(pg, { schema }) as unknown as DrizzleDb;
  return {
    db,
    pg,
    close: async () => {
      await pg.close();
    },
  };
}
