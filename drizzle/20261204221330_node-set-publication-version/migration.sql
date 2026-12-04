CREATE TABLE `NodeSetState` (
	`id` integer PRIMARY KEY DEFAULT 1,
	`version` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
INSERT INTO `NodeSetState` (`id`, `version`) VALUES (1, 0);
--> statement-breakpoint
CREATE TRIGGER `NodeSetVersion_node_insert` AFTER INSERT ON `Node` BEGIN
	INSERT INTO `NodeSetState` (`id`, `version`) VALUES (1, 1)
	ON CONFLICT(`id`) DO UPDATE SET `version` = `NodeSetState`.`version` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER `NodeSetVersion_node_update` AFTER UPDATE ON `Node` BEGIN
	INSERT INTO `NodeSetState` (`id`, `version`) VALUES (1, 1)
	ON CONFLICT(`id`) DO UPDATE SET `version` = `NodeSetState`.`version` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER `NodeSetVersion_node_delete` AFTER DELETE ON `Node` BEGIN
	INSERT INTO `NodeSetState` (`id`, `version`) VALUES (1, 1)
	ON CONFLICT(`id`) DO UPDATE SET `version` = `NodeSetState`.`version` + 1;
END;
