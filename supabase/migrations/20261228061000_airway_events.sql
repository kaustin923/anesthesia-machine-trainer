-- Usage counts for the prehospital airway and oxygen trainer.
alter table public.events drop constraint events_name_check;
alter table public.events add constraint events_name_check check (name in (
  'visit', 'sim_open', 'case_start', 'case_finish', 'tour', 'signup', 'signin', 'feedback', 'lead',
  'drill_start', 'drill_finish', 'vent_open', 'vent_start', 'vent_finish', 'skills_open', 'skill_start', 'skill_finish',
  'code_open', 'code_start', 'code_finish', 'pump_open', 'pump_start', 'pump_finish',
  'airway_open', 'airway_start', 'airway_finish'));
