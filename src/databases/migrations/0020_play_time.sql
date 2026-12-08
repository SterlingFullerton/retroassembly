-- How long each account has played each game, in seconds, apart from the play history (which can be cleared)
CREATE TABLE `play_time` (
	`platform` text NOT NULL,
	`rom_id` text NOT NULL,
	`seconds` integer DEFAULT 0 NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`id` text PRIMARY KEY NOT NULL,
	`status` integer DEFAULT 1 NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_play_time_user_rom` ON `play_time` (`user_id`,`rom_id`);--> statement-breakpoint
CREATE INDEX `idx_play_time_rom` ON `play_time` (`rom_id`);