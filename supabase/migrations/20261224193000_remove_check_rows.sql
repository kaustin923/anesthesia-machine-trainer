-- Rows written by test/backend-check.mjs while the rules were being verified.
delete from public.events where anon_id = 'qa-check';
delete from public.leads where email = 'qa-check@example.com';
delete from public.feedback where message = 'automated check, delete';
