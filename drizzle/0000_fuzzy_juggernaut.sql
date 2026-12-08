CREATE TABLE `vr_audit` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`record_id` text,
	`record_name` text NOT NULL,
	`action` text NOT NULL,
	`actor_id` text NOT NULL,
	`actor_name` text NOT NULL,
	`created_at` text NOT NULL,
	`changes_json` text DEFAULT '[]' NOT NULL
);
--> statement-breakpoint
CREATE INDEX `vr_audit_workspace` ON `vr_audit` (`workspace_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `vr_members` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`user_id` text NOT NULL,
	`display_name` text NOT NULL,
	`role` text NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `vr_workspaces`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `vr_member_unique` ON `vr_members` (`workspace_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `vr_member_user` ON `vr_members` (`user_id`);--> statement-breakpoint
CREATE TABLE `vr_records` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`kind` text NOT NULL,
	`name` text NOT NULL,
	`status` text NOT NULL,
	`priority` text NOT NULL,
	`owner_id` text NOT NULL,
	`owner_name` text NOT NULL,
	`visibility` text NOT NULL,
	`allowed_json` text DEFAULT '[]' NOT NULL,
	`roles_json` text DEFAULT '[]' NOT NULL,
	`tags_json` text DEFAULT '[]' NOT NULL,
	`data_json` text DEFAULT '{}' NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` text,
	FOREIGN KEY (`workspace_id`) REFERENCES `vr_workspaces`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `vr_record_workspace_kind` ON `vr_records` (`workspace_id`,`kind`);--> statement-breakpoint
CREATE INDEX `vr_record_workspace_updated` ON `vr_records` (`workspace_id`,`updated_at`);--> statement-breakpoint
CREATE TABLE `vr_references` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`source_id` text NOT NULL,
	`target_id` text NOT NULL,
	FOREIGN KEY (`source_id`) REFERENCES `vr_records`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`target_id`) REFERENCES `vr_records`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `vr_reference_target` ON `vr_references` (`workspace_id`,`target_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `vr_reference_unique` ON `vr_references` (`source_id`,`target_id`);--> statement-breakpoint
CREATE TABLE `vr_workspaces` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`settings_json` text DEFAULT '{}' NOT NULL,
	`created_at` text NOT NULL
);
