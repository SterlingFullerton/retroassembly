-- Several accounts signed in on one browser: a session set aside while another account is in use signs in to nothing
-- until it's switched back to, and an account may ask for its password before that (nothing chosen: only an admin's does)
ALTER TABLE `sessions` ADD `parked` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `switch_lock` integer;
