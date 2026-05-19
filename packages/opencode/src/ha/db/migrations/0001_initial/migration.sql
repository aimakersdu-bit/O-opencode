-- Migration: 0001_initial
-- Creates all 15 tables for the MySQL data layer

CREATE TABLE `project` (
  `id` varchar(255) NOT NULL,
  `worktree` text NOT NULL,
  `vcs` text,
  `name` text,
  `icon_url` text,
  `icon_url_override` text,
  `icon_color` text,
  `time_initialized` bigint,
  `sandboxes` json NOT NULL,
  `commands` json,
  `time_created` bigint NOT NULL,
  `time_updated` bigint NOT NULL,
  PRIMARY KEY (`id`)
);

CREATE TABLE `account` (
  `id` varchar(255) NOT NULL,
  `email` text NOT NULL,
  `url` text NOT NULL,
  `access_token` text NOT NULL,
  `refresh_token` text NOT NULL,
  `token_expiry` int,
  `time_created` bigint NOT NULL,
  `time_updated` bigint NOT NULL,
  PRIMARY KEY (`id`)
);

CREATE TABLE `data_migration` (
  `name` varchar(255) NOT NULL,
  `time_completed` bigint NOT NULL,
  PRIMARY KEY (`name`)
);

CREATE TABLE `event_sequence` (
  `aggregate_id` varchar(255) NOT NULL,
  `seq` int NOT NULL,
  `owner_id` text,
  PRIMARY KEY (`aggregate_id`)
);

CREATE TABLE `control_account` (
  `email` varchar(255) NOT NULL,
  `url` varchar(255) NOT NULL,
  `access_token` text NOT NULL,
  `refresh_token` text NOT NULL,
  `token_expiry` int,
  `active` boolean NOT NULL DEFAULT false,
  `time_created` bigint NOT NULL,
  `time_updated` bigint NOT NULL,
  PRIMARY KEY (`email`, `url`)
);

CREATE TABLE `account_state` (
  `id` int NOT NULL,
  `active_account_id` varchar(255),
  `active_org_id` text,
  PRIMARY KEY (`id`),
  CONSTRAINT `account_state_active_account_id_fk` FOREIGN KEY (`active_account_id`) REFERENCES `account`(`id`) ON DELETE SET NULL
);

CREATE TABLE `session` (
  `id` varchar(255) NOT NULL,
  `project_id` varchar(255) NOT NULL,
  `workspace_id` varchar(255),
  `parent_id` varchar(255),
  `slug` text NOT NULL,
  `directory` text NOT NULL,
  `path` text,
  `title` text NOT NULL,
  `version` text NOT NULL,
  `share_url` text,
  `summary_additions` int,
  `summary_deletions` int,
  `summary_files` int,
  `summary_diffs` json,
  `revert` json,
  `permission` json,
  `agent` text,
  `model` json,
  `time_compacting` bigint,
  `time_archived` bigint,
  `time_created` bigint NOT NULL,
  `time_updated` bigint NOT NULL,
  PRIMARY KEY (`id`),
  CONSTRAINT `session_project_id_fk` FOREIGN KEY (`project_id`) REFERENCES `project`(`id`) ON DELETE CASCADE
);

CREATE INDEX `session_project_idx` ON `session` (`project_id`);
CREATE INDEX `session_workspace_idx` ON `session` (`workspace_id`);
CREATE INDEX `session_parent_idx` ON `session` (`parent_id`);

CREATE TABLE `workspace` (
  `id` varchar(255) NOT NULL,
  `type` text NOT NULL,
  `name` varchar(255) NOT NULL DEFAULT '',
  `branch` text,
  `directory` text,
  `extra` json,
  `project_id` varchar(255) NOT NULL,
  `time_used` bigint NOT NULL,
  PRIMARY KEY (`id`),
  CONSTRAINT `workspace_project_id_fk` FOREIGN KEY (`project_id`) REFERENCES `project`(`id`) ON DELETE CASCADE
);

CREATE TABLE `message` (
  `id` varchar(255) NOT NULL,
  `session_id` varchar(255) NOT NULL,
  `data` json NOT NULL,
  `time_created` bigint NOT NULL,
  `time_updated` bigint NOT NULL,
  PRIMARY KEY (`id`),
  CONSTRAINT `message_session_id_fk` FOREIGN KEY (`session_id`) REFERENCES `session`(`id`) ON DELETE CASCADE
);

CREATE INDEX `message_session_time_created_id_idx` ON `message` (`session_id`, `time_created`, `id`);

CREATE TABLE `session_message` (
  `id` varchar(255) NOT NULL,
  `session_id` varchar(255) NOT NULL,
  `type` varchar(255) NOT NULL,
  `data` json NOT NULL,
  `time_created` bigint NOT NULL,
  `time_updated` bigint NOT NULL,
  PRIMARY KEY (`id`),
  CONSTRAINT `session_message_session_id_fk` FOREIGN KEY (`session_id`) REFERENCES `session`(`id`) ON DELETE CASCADE
);

CREATE INDEX `session_message_session_idx` ON `session_message` (`session_id`);
CREATE INDEX `session_message_session_type_idx` ON `session_message` (`session_id`, `type`);
CREATE INDEX `session_message_time_created_idx` ON `session_message` (`time_created`);

CREATE TABLE `todo` (
  `session_id` varchar(255) NOT NULL,
  `content` text NOT NULL,
  `status` text NOT NULL,
  `priority` text NOT NULL,
  `position` int NOT NULL,
  `time_created` bigint NOT NULL,
  `time_updated` bigint NOT NULL,
  PRIMARY KEY (`session_id`, `position`),
  CONSTRAINT `todo_session_id_fk` FOREIGN KEY (`session_id`) REFERENCES `session`(`id`) ON DELETE CASCADE
);

CREATE INDEX `todo_session_idx` ON `todo` (`session_id`);

CREATE TABLE `permission` (
  `project_id` varchar(255) NOT NULL,
  `data` json NOT NULL,
  `time_created` bigint NOT NULL,
  `time_updated` bigint NOT NULL,
  PRIMARY KEY (`project_id`),
  CONSTRAINT `permission_project_id_fk` FOREIGN KEY (`project_id`) REFERENCES `project`(`id`) ON DELETE CASCADE
);

CREATE TABLE `session_share` (
  `session_id` varchar(255) NOT NULL,
  `id` text NOT NULL,
  `secret` text NOT NULL,
  `url` text NOT NULL,
  `time_created` bigint NOT NULL,
  `time_updated` bigint NOT NULL,
  PRIMARY KEY (`session_id`),
  CONSTRAINT `session_share_session_id_fk` FOREIGN KEY (`session_id`) REFERENCES `session`(`id`) ON DELETE CASCADE
);

CREATE TABLE `part` (
  `id` varchar(255) NOT NULL,
  `message_id` varchar(255) NOT NULL,
  `session_id` varchar(255) NOT NULL,
  `data` json NOT NULL,
  `time_created` bigint NOT NULL,
  `time_updated` bigint NOT NULL,
  PRIMARY KEY (`id`),
  CONSTRAINT `part_message_id_fk` FOREIGN KEY (`message_id`) REFERENCES `message`(`id`) ON DELETE CASCADE
);

CREATE INDEX `part_message_id_id_idx` ON `part` (`message_id`, `id`);
CREATE INDEX `part_session_idx` ON `part` (`session_id`);

CREATE TABLE `event` (
  `id` varchar(255) NOT NULL,
  `aggregate_id` varchar(255) NOT NULL,
  `seq` int NOT NULL,
  `type` text NOT NULL,
  `data` json NOT NULL,
  PRIMARY KEY (`id`),
  CONSTRAINT `event_aggregate_id_fk` FOREIGN KEY (`aggregate_id`) REFERENCES `event_sequence`(`aggregate_id`) ON DELETE CASCADE
);
