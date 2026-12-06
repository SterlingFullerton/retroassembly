-- The emulator options that decide which machine is emulated, as they were when the snapshot was made: a snapshot
-- loaded under others can hang the emulator. Older snapshots have none
ALTER TABLE `states` ADD `core_options` text;
