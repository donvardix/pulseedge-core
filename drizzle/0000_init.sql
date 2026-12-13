CREATE TABLE `bot_stats_daily` (
	`site_id` text NOT NULL,
	`date_ymd` text NOT NULL,
	`kind` text NOT NULL,
	`reason` text NOT NULL,
	`label` text NOT NULL,
	`hits_count` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`site_id`, `date_ymd`, `kind`, `reason`, `label`)
);
--> statement-breakpoint
CREATE TABLE `events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`site_id` text NOT NULL,
	`session_id` text NOT NULL,
	`visitor_id` text NOT NULL,
	`type` text NOT NULL,
	`event_name` text,
	`path` text NOT NULL,
	`props_json` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_events_site_created` ON `events` (`site_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_events_session_created` ON `events` (`session_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_events_site_name_created` ON `events` (`site_id`,`event_name`,`created_at`);--> statement-breakpoint
CREATE TABLE `instance_settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`site_id` text NOT NULL,
	`visitor_id` text NOT NULL,
	`started_at` integer NOT NULL,
	`ended_at` integer NOT NULL,
	`duration_sec` integer DEFAULT 0 NOT NULL,
	`entry_path` text NOT NULL,
	`exit_path` text NOT NULL,
	`hostname` text DEFAULT '' NOT NULL,
	`pageviews` integer DEFAULT 1 NOT NULL,
	`events_count` integer DEFAULT 0 NOT NULL,
	`is_bounce` integer DEFAULT 1 NOT NULL,
	`referrer_domain` text DEFAULT '' NOT NULL,
	`channel` text DEFAULT 'Direct' NOT NULL,
	`utm_source` text DEFAULT '' NOT NULL,
	`utm_medium` text DEFAULT '' NOT NULL,
	`utm_campaign` text DEFAULT '' NOT NULL,
	`country` text DEFAULT '' NOT NULL,
	`city` text DEFAULT '' NOT NULL,
	`browser` text DEFAULT '' NOT NULL,
	`os` text DEFAULT '' NOT NULL,
	`device` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_sessions_site_started` ON `sessions` (`site_id`,`started_at`);--> statement-breakpoint
CREATE INDEX `idx_sessions_site_visitor_started` ON `sessions` (`site_id`,`visitor_id`,`started_at`);--> statement-breakpoint
CREATE TABLE `sites` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`domain` text NOT NULL,
	`allowed_origins` text DEFAULT '[]' NOT NULL,
	`include_subdomains` integer DEFAULT 1 NOT NULL,
	`allow_localhost` integer DEFAULT 0 NOT NULL,
	`visitor_mode` text DEFAULT 'extended_local' NOT NULL,
	`bot_protection` text DEFAULT 'balanced' NOT NULL,
	`autotrack_config` text DEFAULT '{"outbound":true,"messengers":true,"downloads":true,"contacts":true}' NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `stats_daily_dimensions` (
	`site_id` text NOT NULL,
	`date_ymd` text NOT NULL,
	`dim_type` text NOT NULL,
	`dim_key` text NOT NULL,
	`sessions_count` integer DEFAULT 0 NOT NULL,
	`visitors_count` integer DEFAULT 0 NOT NULL,
	`pageviews_count` integer DEFAULT 0 NOT NULL,
	`bounces_count` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`site_id`, `date_ymd`, `dim_type`, `dim_key`)
);
--> statement-breakpoint
CREATE TABLE `stats_daily_metrics` (
	`site_id` text NOT NULL,
	`date_ymd` text NOT NULL,
	`visitors` integer DEFAULT 0 NOT NULL,
	`sessions` integer DEFAULT 0 NOT NULL,
	`pageviews` integer DEFAULT 0 NOT NULL,
	`bounces` integer DEFAULT 0 NOT NULL,
	`duration_sum` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`site_id`, `date_ymd`)
);
--> statement-breakpoint
CREATE TABLE `stats_hourly` (
	`site_id` text NOT NULL,
	`hour_ts` integer NOT NULL,
	`visitors` integer DEFAULT 0 NOT NULL,
	`sessions` integer DEFAULT 0 NOT NULL,
	`pageviews` integer DEFAULT 0 NOT NULL,
	`bounces` integer DEFAULT 0 NOT NULL,
	`duration_sum` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`site_id`, `hour_ts`)
);
--> statement-breakpoint
CREATE TABLE `visitors` (
	`site_id` text NOT NULL,
	`visitor_id` text NOT NULL,
	`external_id` text,
	`name` text,
	`email` text,
	`traits_json` text,
	`traits_hash` text DEFAULT '' NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`site_id`, `visitor_id`)
);
--> statement-breakpoint
CREATE INDEX `idx_visitors_site_external` ON `visitors` (`site_id`,`external_id`);
