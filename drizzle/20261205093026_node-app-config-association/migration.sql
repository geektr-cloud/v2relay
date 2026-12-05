PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_Node` (
	`id` text PRIMARY KEY NOT NULL,
	`subscriptionId` text,
	`appConfigId` text,
	`tags` text DEFAULT '[]' NOT NULL,
	`protocol` text DEFAULT '' NOT NULL,
	`name` text DEFAULT '' NOT NULL,
	`remark` text DEFAULT '' NOT NULL,
	`ip` text DEFAULT '' NOT NULL,
	`priceRate` real DEFAULT 1 NOT NULL,
	`price` real DEFAULT 0 NOT NULL,
	`connInfo` text DEFAULT '{}' NOT NULL,
	CONSTRAINT `Node_subscriptionId_fkey` FOREIGN KEY (`subscriptionId`) REFERENCES `Subscription`(`id`) ON UPDATE CASCADE ON DELETE RESTRICT,
	CONSTRAINT `Node_appConfigId_fkey` FOREIGN KEY (`appConfigId`) REFERENCES `AppConfig`(`id`) ON UPDATE CASCADE ON DELETE SET NULL
);
--> statement-breakpoint
INSERT INTO `__new_Node`(`id`, `subscriptionId`, `tags`, `protocol`, `name`, `remark`, `ip`, `priceRate`, `price`, `connInfo`) SELECT `id`, `subscriptionId`, `tags`, `protocol`, `name`, `remark`, `ip`, `priceRate`, `price`, `connInfo` FROM `Node`;--> statement-breakpoint
DROP TABLE `Node`;--> statement-breakpoint
ALTER TABLE `__new_Node` RENAME TO `Node`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `Node_appConfigId_idx` ON `Node` (`appConfigId`);--> statement-breakpoint
-- Drizzle snapshots do not track these statement-level publication triggers.
CREATE TRIGGER `NodeSetVersion_node_insert` AFTER INSERT ON `Node` BEGIN
	INSERT INTO `NodeSetState` (`id`, `version`) VALUES (1, 1)
	ON CONFLICT(`id`) DO UPDATE SET `version` = `NodeSetState`.`version` + 1;
END;--> statement-breakpoint
CREATE TRIGGER `NodeSetVersion_node_update` AFTER UPDATE ON `Node` BEGIN
	INSERT INTO `NodeSetState` (`id`, `version`) VALUES (1, 1)
	ON CONFLICT(`id`) DO UPDATE SET `version` = `NodeSetState`.`version` + 1;
END;--> statement-breakpoint
CREATE TRIGGER `NodeSetVersion_node_delete` AFTER DELETE ON `Node` BEGIN
	INSERT INTO `NodeSetState` (`id`, `version`) VALUES (1, 1)
	ON CONFLICT(`id`) DO UPDATE SET `version` = `NodeSetState`.`version` + 1;
END;