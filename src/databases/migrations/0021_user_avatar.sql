-- An account's profile picture: a stored file's id, or nothing for the letter of its name
ALTER TABLE `users` ADD `avatar_file_id` text;