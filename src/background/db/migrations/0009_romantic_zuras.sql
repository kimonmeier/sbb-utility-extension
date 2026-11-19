CREATE TABLE `sap_zeitnachweis_monat` (
	`id` text PRIMARY KEY NOT NULL,
	`employee_id` text NOT NULL,
	`jahr` integer NOT NULL,
	`monat` integer NOT NULL,
	`soll_minuten` integer,
	`ist_minuten` integer,
	`vorperiode_minuten` integer,
	`saldo_monat_minuten` integer,
	`saldo_gesamt_minuten` integer,
	`importiert_am` integer NOT NULL,
	FOREIGN KEY (`employee_id`) REFERENCES `employee`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sap_zeitnachweis_monat_employee_id_jahr_monat_unique` ON `sap_zeitnachweis_monat` (`employee_id`,`jahr`,`monat`);--> statement-breakpoint
CREATE TABLE `sap_zeitnachweis_tag` (
	`id` text PRIMARY KEY NOT NULL,
	`employee_id` text NOT NULL,
	`datum` text NOT NULL,
	`text` text NOT NULL,
	`ist_minuten` integer NOT NULL,
	`nachtdienst1_minuten` integer NOT NULL,
	`nachtdienst2_minuten` integer NOT NULL,
	`pausenzuschlag_minuten` integer NOT NULL,
	`total_minuten` integer NOT NULL,
	`ueberzeit_minuten` integer NOT NULL,
	FOREIGN KEY (`employee_id`) REFERENCES `employee`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sap_zeitnachweis_tag_employee_id_datum_unique` ON `sap_zeitnachweis_tag` (`employee_id`,`datum`);--> statement-breakpoint
ALTER TABLE `assigned_touren` ADD `detail_geladen_am` integer;--> statement-breakpoint
ALTER TABLE `assigned_touren` ADD `initial_start_time` integer;--> statement-breakpoint
ALTER TABLE `assigned_touren` ADD `initial_end_time` integer;--> statement-breakpoint
ALTER TABLE `assigned_touren` ADD `original_tour_number` text;--> statement-breakpoint
ALTER TABLE `assigned_touren` ADD `original_start_time` integer;--> statement-breakpoint
ALTER TABLE `assigned_touren` ADD `original_end_time` integer;--> statement-breakpoint
ALTER TABLE `assigned_touren` ADD `original_arbeitszeit` integer;