ALTER TABLE `drugs` ADD COLUMN `description` text;
--> statement-breakpoint
ALTER TABLE `drugs` ADD COLUMN `usage_warnings` text;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `bundles` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`name` varchar(255) NOT NULL,
	`description` text,
	`price` decimal(10,2) NOT NULL,
	`image_url` varchar(2048),
	`is_active` boolean DEFAULT true,
	`is_featured` boolean DEFAULT false,
	`created_at` timestamp DEFAULT (now()),
	`updated_at` timestamp DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `bundles_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `bundle_items` (
	`id` serial AUTO_INCREMENT NOT NULL,
	`bundle_id` int NOT NULL,
	`drug_id` int NOT NULL,
	`quantity` int NOT NULL DEFAULT 1,
	CONSTRAINT `bundle_items_id` PRIMARY KEY(`id`)
);
