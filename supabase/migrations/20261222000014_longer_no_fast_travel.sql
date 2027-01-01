-- Games where someone already got this penalty keep the old wording.
update public.penalties set text = 'No fast travel for 30 minutes.'
  where text = 'No fast travel for 20 minutes.';
