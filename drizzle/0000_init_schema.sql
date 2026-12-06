CREATE TABLE `users` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`username` text NOT NULL,
	`password_hash` text NOT NULL,
	`role` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	CONSTRAINT `chk_users_role` CHECK(`role` IN ('Operator', 'Admin'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_users_username` ON `users` (`username`);
--> statement-breakpoint
CREATE TABLE `user_emails` (
	`email` text PRIMARY KEY NOT NULL,
	`user_id` integer NOT NULL REFERENCES `users`(`id`),
	CONSTRAINT `chk_user_emails_normalized` CHECK(
		`email` = lower(trim(`email`))
		AND length(`email`) <= 254
		AND `email` NOT GLOB '*[^!-~]*'
		AND `email` GLOB '?*@?*'
	)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_user_emails_user` ON `user_emails` (`user_id`);
--> statement-breakpoint
CREATE TABLE `daily_sheets` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`date` text NOT NULL,
	`cash_sen` integer DEFAULT 0 NOT NULL,
	`tng_sen` integer DEFAULT 0 NOT NULL,
	`note` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	CONSTRAINT `chk_daily_sheets_cash_nonneg` CHECK(`cash_sen` >= 0),
	CONSTRAINT `chk_daily_sheets_tng_nonneg` CHECK(`tng_sen` >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_daily_sheets_date` ON `daily_sheets` (`date`);
--> statement-breakpoint
CREATE TABLE `cost_lines` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`daily_sheet_id` integer NOT NULL REFERENCES `daily_sheets`(`id`) ON DELETE CASCADE,
	`amount_sen` integer NOT NULL,
	`category` text NOT NULL,
	`note` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	CONSTRAINT `chk_cost_lines_category` CHECK(`category` IN ('restock','gas','transport','wages-daily','maintenance','other')),
	CONSTRAINT `chk_cost_lines_other_note` CHECK(`category` <> 'other' OR (`note` IS NOT NULL AND trim(`note`, char(32, 9, 10, 11, 12, 13)) <> '')),
	CONSTRAINT `chk_cost_lines_amount_positive` CHECK(`amount_sen` > 0)
);
--> statement-breakpoint
CREATE INDEX `ix_cost_lines_sheet` ON `cost_lines` (`daily_sheet_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_cost_lines_sheet_category_note` ON `cost_lines` (`daily_sheet_id`,`category`,`note`) WHERE `note` IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_cost_lines_sheet_category_null_note` ON `cost_lines` (`daily_sheet_id`,`category`) WHERE `note` IS NULL;
--> statement-breakpoint
CREATE TABLE `operating_expenses` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`month` text NOT NULL,
	`type` text NOT NULL,
	`amount_sen` integer NOT NULL,
	`note` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	CONSTRAINT `chk_opex_type` CHECK(`type` IN ('rental','utilities','wages','other')),
	CONSTRAINT `chk_opex_other_note` CHECK(`type` <> 'other' OR (`note` IS NOT NULL AND trim(`note`, char(32, 9, 10, 11, 12, 13)) <> '')),
	CONSTRAINT `chk_opex_amount_nonneg` CHECK(`amount_sen` >= 0)
);
--> statement-breakpoint
CREATE INDEX `ix_operating_expenses_month` ON `operating_expenses` (`month`);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_opex_month_type_note` ON `operating_expenses` (`month`,`type`,`note`) WHERE `note` IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_opex_month_type_null_note` ON `operating_expenses` (`month`,`type`) WHERE `note` IS NULL;
--> statement-breakpoint
CREATE TABLE `month_closes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`month` text NOT NULL,
	`revenue_sen` integer NOT NULL,
	`daily_cost_sen` integer NOT NULL,
	`gross_sen` integer NOT NULL,
	`operating_sen` integer NOT NULL,
	`net_sen` integer NOT NULL,
	`cash_on_hand_sen` integer,
	`tng_on_hand_sen` integer,
	`note` text,
	`closed_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`reopened_at` text,
	`reopen_reason` text,
	CONSTRAINT `chk_month_closes_cash_on_hand_nonneg` CHECK(`cash_on_hand_sen` IS NULL OR `cash_on_hand_sen` >= 0),
	CONSTRAINT `chk_month_closes_tng_on_hand_nonneg` CHECK(`tng_on_hand_sen` IS NULL OR `tng_on_hand_sen` >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_month_closes_month` ON `month_closes` (`month`);
--> statement-breakpoint
CREATE TABLE `month_close_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`month` text NOT NULL,
	`action` text NOT NULL,
	`at` text NOT NULL,
	`reason` text,
	`snapshot` text NOT NULL,
	`actor_user_id` integer REFERENCES `users`(`id`),
	`actor_role` text,
	CONSTRAINT `chk_month_close_events_action` CHECK(`action` IN ('close', 'reopen'))
);
--> statement-breakpoint
CREATE INDEX `ix_month_close_events_month` ON `month_close_events` (`month`);
--> statement-breakpoint
CREATE TABLE `cloud_write_guard` (
	`id` integer PRIMARY KEY NOT NULL,
	`maintenance` integer DEFAULT 0 NOT NULL,
	`check_code` text,
	CONSTRAINT `chk_cloud_guard_singleton` CHECK(`id` = 1 AND `maintenance` IN (0, 1) AND `check_code` IS NULL)
);
--> statement-breakpoint
CREATE TABLE `cloud_operation_receipts` (
	`actor_user_id` integer NOT NULL REFERENCES `users`(`id`),
	`operation` text NOT NULL,
	`operation_id` text NOT NULL,
	`payload` text NOT NULL,
	`attempt_token` text NOT NULL,
	`status` integer,
	`result` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	PRIMARY KEY (`actor_user_id`, `operation`, `operation_id`),
	CONSTRAINT `chk_cloud_receipt_result` CHECK(
		(`result` IS NULL AND `status` IS NULL)
		OR (`result` IS NOT NULL AND json_valid(`result`) AND `status` IN (200, 201))
	),
	CONSTRAINT `chk_cloud_receipt_key` CHECK(length(`operation_id`) BETWEEN 1 AND 200),
	CONSTRAINT `chk_cloud_receipt_operation` CHECK(`operation` IN (
		'sheet.save','sheet.delete','expense.add','expense.delete','month.close','month.reopen'
	))
);
