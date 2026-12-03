CREATE TABLE `AppConfig` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`overrideName` text DEFAULT '' NOT NULL,
	`apiToken` text NOT NULL,
	`template` text DEFAULT '' NOT NULL,
	`config` text DEFAULT '{}' NOT NULL,
	`nodeFilter` text DEFAULT '{"type":"none"}' NOT NULL,
	`keepNoResolve` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE `Node` (
	`id` text PRIMARY KEY NOT NULL,
	`subscriptionId` text NOT NULL,
	`tags` text DEFAULT '[]' NOT NULL,
	`protocol` text DEFAULT '' NOT NULL,
	`name` text DEFAULT '' NOT NULL,
	`remark` text DEFAULT '' NOT NULL,
	`ip` text DEFAULT '' NOT NULL,
	`priceRate` real DEFAULT 1 NOT NULL,
	`price` real DEFAULT 0 NOT NULL,
	`connInfo` text DEFAULT '{}' NOT NULL,
	CONSTRAINT `Node_subscriptionId_fkey` FOREIGN KEY (`subscriptionId`) REFERENCES `Subscription`(`id`) ON UPDATE CASCADE ON DELETE RESTRICT
);
--> statement-breakpoint
CREATE TABLE `Provider` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`url` text DEFAULT '' NOT NULL,
	`syncTags` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE `Route` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`overrideName` text DEFAULT '' NOT NULL,
	`outbound` text DEFAULT 'PROXY' NOT NULL,
	`rulesets` text DEFAULT '[]' NOT NULL,
	`rules` text DEFAULT '' NOT NULL,
	`features` text DEFAULT '[]' NOT NULL,
	`filter` text DEFAULT '{"type":"none"}' NOT NULL
);
--> statement-breakpoint
CREATE TABLE `Ruleset` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`url` text DEFAULT '' NOT NULL,
	`rules` text DEFAULT '' NOT NULL,
	`createdAt` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updatedAt` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `StaticFile` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`url` text DEFAULT '' NOT NULL,
	`expire` integer DEFAULT 86400 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `Subscription` (
	`id` text PRIMARY KEY NOT NULL,
	`providerId` text NOT NULL,
	`name` text DEFAULT '' NOT NULL,
	`remark` text DEFAULT '' NOT NULL,
	`urls` text DEFAULT '[]' NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`price` real DEFAULT 0 NOT NULL,
	`createdAt` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updatedAt` text NOT NULL,
	CONSTRAINT `Subscription_providerId_fkey` FOREIGN KEY (`providerId`) REFERENCES `Provider`(`id`) ON UPDATE CASCADE ON DELETE RESTRICT
);
--> statement-breakpoint
CREATE TABLE `SystemNotice` (
	`id` text PRIMARY KEY NOT NULL,
	`message` text DEFAULT '' NOT NULL,
	`createdAt` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE `Tag` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`keywords` text DEFAULT '[]' NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `AppConfig_name_key` ON `AppConfig` (`name`);--> statement-breakpoint
CREATE UNIQUE INDEX `Provider_name_key` ON `Provider` (`name`);--> statement-breakpoint
CREATE UNIQUE INDEX `Route_name_key` ON `Route` (`name`);--> statement-breakpoint
CREATE UNIQUE INDEX `Ruleset_name_key` ON `Ruleset` (`name`);--> statement-breakpoint
CREATE UNIQUE INDEX `StaticFile_name_key` ON `StaticFile` (`name`);--> statement-breakpoint
CREATE UNIQUE INDEX `Tag_name_key` ON `Tag` (`name`);