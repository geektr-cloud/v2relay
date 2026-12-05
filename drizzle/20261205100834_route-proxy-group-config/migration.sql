ALTER TABLE `Route` ADD `config` text;--> statement-breakpoint
ALTER TABLE `Route` ADD `lb_config` text;--> statement-breakpoint
ALTER TABLE `Route` DROP COLUMN `features`;