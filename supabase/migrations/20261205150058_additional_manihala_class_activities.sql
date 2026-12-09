-- Give each grade one more published school quiz and one word game.
-- The assignment rows are material choices. Pupil submissions create completion records.
with next_materials as (
  select distinct on (m.grade_level, m.kind)
    m.grade_level, m.id, m.version, m.kind, m.quiz_revision, m.title
  from private.manihala_published_classroom_materials m
  join private.manihala_adviser_directory grade on grade.grade_level=m.grade_level
  where m.owner_id is null and m.kind in ('quiz', 'game')
    and m.source_label is distinct from 'LinguaKids home missions'
    and not exists (
      select 1 from private.manihala_classroom_assignments a
      where a.starter and a.grade_level=m.grade_level and a.material_id=m.id
    )
  order by m.grade_level, m.kind, m.quiz_number asc nulls last, m.title, m.id
)
insert into private.manihala_classroom_assignments
  (grade_level, material_id, material_version, material_kind, quiz_revision, title)
select m.grade_level, m.id, m.version, m.kind, m.quiz_revision, m.title
from next_materials m
where not exists (
  select 1 from private.manihala_classroom_assignments a
  where a.grade_level=m.grade_level and a.material_id=m.id
);

