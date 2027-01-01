-- Penalties already dealt in a game keep the old wording.
update public.penalties set text = 'Drop all your weapons off a sky island, then teleport somewhere else.'
  where text = 'Drop 5 weapons off a sky island, then teleport somewhere else.';
