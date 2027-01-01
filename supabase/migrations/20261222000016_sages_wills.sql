-- Two versions of one task, so a board never gets both.
update public.challenges set variation_group = 'sage''s wills'
  where deck = 'standard' and text = 'Find a Sage''s Will';
insert into public.challenges (deck, text, variation_group)
  values ('standard', 'Find 2 Sage''s Wills', 'sage''s wills');
