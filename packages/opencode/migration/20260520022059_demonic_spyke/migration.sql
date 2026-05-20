CREATE TABLE `audit_log` (
	`id` text PRIMARY KEY,
	`account_id` text,
	`action` text NOT NULL,
	`details` text,
	`time_created` integer NOT NULL,
	`time_updated` integer NOT NULL,
	CONSTRAINT `fk_audit_log_account_id_account_id_fk` FOREIGN KEY (`account_id`) REFERENCES `account`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE TABLE `user_usage` (
	`account_id` text PRIMARY KEY,
	`tokens_input` integer DEFAULT 0 NOT NULL,
	`tokens_output` integer DEFAULT 0 NOT NULL,
	`lines_generated` integer DEFAULT 0 NOT NULL,
	`time_created` integer NOT NULL,
	`time_updated` integer NOT NULL,
	CONSTRAINT `fk_user_usage_account_id_account_id_fk` FOREIGN KEY (`account_id`) REFERENCES `account`(`id`) ON DELETE CASCADE
);
