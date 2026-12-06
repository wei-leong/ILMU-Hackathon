INSERT INTO `cloud_write_guard`(`id`) VALUES (1);
--> statement-breakpoint
CREATE TRIGGER `month_closes_no_empty_reopened_at_insert`
BEFORE INSERT ON `month_closes`
WHEN NEW.reopened_at = ''
BEGIN
	SELECT RAISE(ABORT, 'BOKLI_EMPTY_REOPENED_AT');
END;
--> statement-breakpoint
CREATE TRIGGER `month_closes_no_empty_reopened_at_update`
BEFORE UPDATE ON `month_closes`
WHEN NEW.reopened_at = ''
BEGIN
	SELECT RAISE(ABORT, 'BOKLI_EMPTY_REOPENED_AT');
END;
--> statement-breakpoint
CREATE TRIGGER `daily_sheets_month_lock_insert`
BEFORE INSERT ON `daily_sheets`
WHEN EXISTS (
	SELECT 1 FROM `month_closes` mc
	WHERE mc.month = substr(NEW.date, 1, 7)
		AND (mc.reopened_at IS NULL OR mc.reopened_at = '')
)
BEGIN
	SELECT RAISE(ABORT, 'BOKLI_MONTH_LOCKED');
END;
--> statement-breakpoint
CREATE TRIGGER `daily_sheets_month_lock_update`
BEFORE UPDATE ON `daily_sheets`
WHEN EXISTS (
	SELECT 1 FROM `month_closes` mc
	WHERE mc.month = substr(NEW.date, 1, 7)
		AND (mc.reopened_at IS NULL OR mc.reopened_at = '')
)
BEGIN
	SELECT RAISE(ABORT, 'BOKLI_MONTH_LOCKED');
END;
--> statement-breakpoint
CREATE TRIGGER `daily_sheets_month_lock_delete`
BEFORE DELETE ON `daily_sheets`
WHEN EXISTS (
	SELECT 1 FROM `month_closes` mc
	WHERE mc.month = substr(OLD.date, 1, 7)
		AND (mc.reopened_at IS NULL OR mc.reopened_at = '')
)
BEGIN
	SELECT RAISE(ABORT, 'BOKLI_MONTH_LOCKED');
END;
--> statement-breakpoint
CREATE TRIGGER `daily_sheets_no_replace`
BEFORE INSERT ON `daily_sheets`
WHEN EXISTS (SELECT 1 FROM `daily_sheets` ds WHERE ds.id = NEW.id)
BEGIN
	SELECT RAISE(ABORT, 'BOKLI_MONTH_LOCKED');
END;
--> statement-breakpoint
CREATE TRIGGER `cost_lines_month_lock_insert`
BEFORE INSERT ON `cost_lines`
WHEN EXISTS (
	SELECT 1 FROM `daily_sheets` ds
	JOIN `month_closes` mc ON mc.month = substr(ds.date, 1, 7)
	WHERE ds.id = NEW.daily_sheet_id
		AND (mc.reopened_at IS NULL OR mc.reopened_at = '')
)
BEGIN
	SELECT RAISE(ABORT, 'BOKLI_MONTH_LOCKED');
END;
--> statement-breakpoint
CREATE TRIGGER `cost_lines_month_lock_update`
BEFORE UPDATE ON `cost_lines`
WHEN EXISTS (
	SELECT 1 FROM `daily_sheets` ds
	JOIN `month_closes` mc ON mc.month = substr(ds.date, 1, 7)
	WHERE ds.id = NEW.daily_sheet_id
		AND (mc.reopened_at IS NULL OR mc.reopened_at = '')
)
BEGIN
	SELECT RAISE(ABORT, 'BOKLI_MONTH_LOCKED');
END;
--> statement-breakpoint
CREATE TRIGGER `cost_lines_month_lock_delete`
BEFORE DELETE ON `cost_lines`
WHEN EXISTS (
	SELECT 1 FROM `daily_sheets` ds
	JOIN `month_closes` mc ON mc.month = substr(ds.date, 1, 7)
	WHERE ds.id = OLD.daily_sheet_id
		AND (mc.reopened_at IS NULL OR mc.reopened_at = '')
)
BEGIN
	SELECT RAISE(ABORT, 'BOKLI_MONTH_LOCKED');
END;
--> statement-breakpoint
CREATE TRIGGER `cost_lines_no_replace`
BEFORE INSERT ON `cost_lines`
WHEN EXISTS (SELECT 1 FROM `cost_lines` cl WHERE cl.id = NEW.id)
BEGIN
	SELECT RAISE(ABORT, 'BOKLI_MONTH_LOCKED');
END;
--> statement-breakpoint
CREATE TRIGGER `operating_expenses_month_lock_insert`
BEFORE INSERT ON `operating_expenses`
WHEN EXISTS (
	SELECT 1 FROM `month_closes` mc
	WHERE mc.month = NEW.month
		AND (mc.reopened_at IS NULL OR mc.reopened_at = '')
)
BEGIN
	SELECT RAISE(ABORT, 'BOKLI_MONTH_LOCKED');
END;
--> statement-breakpoint
CREATE TRIGGER `operating_expenses_month_lock_update`
BEFORE UPDATE ON `operating_expenses`
WHEN EXISTS (
	SELECT 1 FROM `month_closes` mc
	WHERE mc.month = NEW.month
		AND (mc.reopened_at IS NULL OR mc.reopened_at = '')
)
BEGIN
	SELECT RAISE(ABORT, 'BOKLI_MONTH_LOCKED');
END;
--> statement-breakpoint
CREATE TRIGGER `operating_expenses_month_lock_delete`
BEFORE DELETE ON `operating_expenses`
WHEN EXISTS (
	SELECT 1 FROM `month_closes` mc
	WHERE mc.month = OLD.month
		AND (mc.reopened_at IS NULL OR mc.reopened_at = '')
)
BEGIN
	SELECT RAISE(ABORT, 'BOKLI_MONTH_LOCKED');
END;
--> statement-breakpoint
CREATE TRIGGER `operating_expenses_no_replace`
BEFORE INSERT ON `operating_expenses`
WHEN EXISTS (SELECT 1 FROM `operating_expenses` oe WHERE oe.id = NEW.id)
BEGIN
	SELECT RAISE(ABORT, 'BOKLI_MONTH_LOCKED');
END;
--> statement-breakpoint
CREATE TRIGGER `month_close_events_immutable_update`
BEFORE UPDATE ON `month_close_events`
BEGIN
	SELECT RAISE(ABORT, 'BOKLI_AUDIT_IMMUTABLE');
END;
--> statement-breakpoint
CREATE TRIGGER `month_close_events_immutable_delete`
BEFORE DELETE ON `month_close_events`
BEGIN
	SELECT RAISE(ABORT, 'BOKLI_AUDIT_IMMUTABLE');
END;
--> statement-breakpoint
CREATE TRIGGER `month_close_events_no_duplicate_id`
BEFORE INSERT ON `month_close_events`
WHEN EXISTS (SELECT 1 FROM `month_close_events` ev WHERE ev.id = NEW.id)
BEGIN
	SELECT RAISE(ABORT, 'BOKLI_AUDIT_IMMUTABLE');
END;
--> statement-breakpoint
CREATE TRIGGER `month_closes_immutable_delete`
BEFORE DELETE ON `month_closes`
BEGIN
	SELECT RAISE(ABORT, 'BOKLI_CLOSE_STATE_IMMUTABLE');
END;
--> statement-breakpoint
CREATE TRIGGER `month_closes_no_duplicate_id`
BEFORE INSERT ON `month_closes`
WHEN EXISTS (SELECT 1 FROM `month_closes` mc WHERE mc.id = NEW.id)
BEGIN
	SELECT RAISE(ABORT, 'BOKLI_CLOSE_STATE_IMMUTABLE');
END;
--> statement-breakpoint
CREATE TRIGGER `month_closes_no_duplicate_month`
BEFORE INSERT ON `month_closes`
WHEN EXISTS (SELECT 1 FROM `month_closes` mc WHERE mc.month = NEW.month)
BEGIN
	SELECT RAISE(ABORT, 'BOKLI_CLOSE_STATE_IMMUTABLE');
END;
--> statement-breakpoint
CREATE TRIGGER `month_closes_immutable_identity_update`
BEFORE UPDATE ON `month_closes`
WHEN NEW.id <> OLD.id OR NEW.month <> OLD.month
BEGIN
	SELECT RAISE(ABORT, 'BOKLI_CLOSE_STATE_IMMUTABLE');
END;
--> statement-breakpoint
CREATE TRIGGER `cloud_guard_check`
BEFORE UPDATE OF check_code ON `cloud_write_guard`
WHEN NEW.check_code IS NOT NULL
BEGIN
	SELECT CASE NEW.check_code
		WHEN 'BOKLI_MAINTENANCE' THEN RAISE(ABORT, 'BOKLI_MAINTENANCE')
		WHEN 'BOKLI_FORBIDDEN' THEN RAISE(ABORT, 'BOKLI_FORBIDDEN')
		WHEN 'BOKLI_MONEY_RANGE' THEN RAISE(ABORT, 'BOKLI_MONEY_RANGE')
		WHEN 'BOKLI_EXPENSE_OVERFLOW' THEN RAISE(ABORT, 'BOKLI_EXPENSE_OVERFLOW')
		WHEN 'BOKLI_NOT_FOUND' THEN RAISE(ABORT, 'BOKLI_NOT_FOUND')
		WHEN 'BOKLI_SHEET_CHANGED' THEN RAISE(ABORT, 'BOKLI_SHEET_CHANGED')
		WHEN 'BOKLI_MONTH_LOCKED' THEN RAISE(ABORT, 'BOKLI_MONTH_LOCKED')
		WHEN 'BOKLI_ALREADY_OPEN' THEN RAISE(ABORT, 'BOKLI_ALREADY_OPEN')
		WHEN 'BOKLI_STALE_CLOSE' THEN RAISE(ABORT, 'BOKLI_STALE_CLOSE')
		WHEN 'BOKLI_EMPTY_MONTH' THEN RAISE(ABORT, 'BOKLI_EMPTY_MONTH')
		WHEN 'BOKLI_VARIANCE_NOTE' THEN RAISE(ABORT, 'BOKLI_VARIANCE_NOTE')
		WHEN 'BOKLI_OPERATION_CONFLICT' THEN RAISE(ABORT, 'BOKLI_OPERATION_CONFLICT')
		WHEN 'BOKLI_RESULT_MISSING' THEN RAISE(ABORT, 'BOKLI_RESULT_MISSING')
		ELSE RAISE(ABORT, 'BOKLI_INVALID_CHECK_CODE')
	END;
END;
--> statement-breakpoint
CREATE TRIGGER `cloud_guard_no_delete`
BEFORE DELETE ON `cloud_write_guard`
BEGIN
	SELECT RAISE(ABORT, 'BOKLI_GUARD_IMMUTABLE');
END;
--> statement-breakpoint
CREATE TRIGGER `cloud_guard_no_replace`
BEFORE INSERT ON `cloud_write_guard`
WHEN EXISTS (SELECT 1 FROM `cloud_write_guard` WHERE id = NEW.id)
BEGIN
	SELECT RAISE(ABORT, 'BOKLI_GUARD_IMMUTABLE');
END;
--> statement-breakpoint
CREATE TRIGGER `cloud_receipt_gate`
BEFORE INSERT ON `cloud_operation_receipts`
WHEN NOT EXISTS (SELECT 1 FROM `cloud_write_guard` WHERE id = 1 AND maintenance = 0)
BEGIN
	SELECT RAISE(ABORT, 'BOKLI_MAINTENANCE');
END;
--> statement-breakpoint
CREATE TRIGGER `cloud_receipt_immutable_update`
BEFORE UPDATE ON `cloud_operation_receipts`
WHEN OLD.result IS NOT NULL
	OR OLD.actor_user_id <> NEW.actor_user_id
	OR OLD.operation <> NEW.operation
	OR OLD.operation_id <> NEW.operation_id
	OR OLD.payload <> NEW.payload
	OR OLD.attempt_token <> NEW.attempt_token
	OR OLD.created_at <> NEW.created_at
BEGIN
	SELECT RAISE(ABORT, 'BOKLI_RECEIPT_IMMUTABLE');
END;
--> statement-breakpoint
CREATE TRIGGER `cloud_receipt_immutable_delete`
BEFORE DELETE ON `cloud_operation_receipts`
BEGIN
	SELECT RAISE(ABORT, 'BOKLI_RECEIPT_IMMUTABLE');
END;
--> statement-breakpoint
CREATE TRIGGER `cloud_receipt_no_replace`
BEFORE INSERT ON `cloud_operation_receipts`
WHEN EXISTS (
	SELECT 1 FROM `cloud_operation_receipts` r
	WHERE r.actor_user_id = NEW.actor_user_id
		AND r.operation = NEW.operation
		AND r.operation_id = NEW.operation_id
)
BEGIN
	SELECT RAISE(ABORT, 'BOKLI_RECEIPT_IMMUTABLE');
END;
