-- A note about a game's result, such as why the winner was changed. Set directly in the database.
alter table public.games add column note text check (char_length(note) between 1 and 300);
