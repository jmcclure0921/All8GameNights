-- Carries the challenges supplied with the original app into the Challenges event type's
-- library. Each row of the retired challenges table becomes a library item unless one with
-- the same name (ignoring case and spacing) is already there, so this is safe to run again.
-- "Mirror Match" is matched one against one, the rest solo; none needs equipment. A disabled
-- row is carried over archived. The old tables are read and left as they are.

insert into public.library_items (type_key, data, archived_at)
select
  'challenges',
  jsonb_build_object(
    'name', left(old.name, 100),
    'instructions', left(coalesce(old.instructions, ''), 300),
    'form', case when old.name = 'Mirror Match' then 'matched' else 'solo' end,
    'sideSize', case when old.name = 'Mirror Match' then to_jsonb(1) else 'null'::jsonb end,
    'equipment', '[]'::jsonb,
    'attempts', 1,
    'passesNeeded', 1,
    'timeLimitSeconds', null
  ),
  case when old.enabled then null else now() end
from public.challenges as old
where not exists (
  select 1 from public.library_items as item
  where item.type_key = 'challenges'
    and lower(regexp_replace(item.data ->> 'name', '\s', '', 'g'))
      = lower(regexp_replace(old.name, '\s', '', 'g'))
)
order by old.name;
