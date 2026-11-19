CREATE TABLE `glz_soll` (
	`id` text PRIMARY KEY NOT NULL,
	`employee_id` text NOT NULL,
	`jahr` integer NOT NULL,
	`monat` integer NOT NULL,
	`soll_minuten` integer NOT NULL,
	FOREIGN KEY (`employee_id`) REFERENCES `employee`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `glz_soll_employee_id_jahr_monat_unique` ON `glz_soll` (`employee_id`,`jahr`,`monat`);--> statement-breakpoint
CREATE TABLE `glz_uebertrag` (
	`id` text PRIMARY KEY NOT NULL,
	`employee_id` text NOT NULL,
	`jahr` integer NOT NULL,
	`uebertrag_minuten` integer NOT NULL,
	FOREIGN KEY (`employee_id`) REFERENCES `employee`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `glz_uebertrag_employee_id_jahr_unique` ON `glz_uebertrag` (`employee_id`,`jahr`);