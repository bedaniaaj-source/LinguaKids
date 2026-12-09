create table private.manihala_classroom_assignments (
  id uuid primary key default gen_random_uuid(),
  grade_level smallint not null references private.manihala_adviser_directory(grade_level),
  material_id uuid not null references public.learning_materials(id),
  material_version integer not null check (material_version > 0),
  material_kind text not null check (material_kind in ('lesson','story','game','quiz')),
  quiz_revision text not null default '0',
  title text not null check (length(btrim(title)) between 1 and 160),
  instructions text not null default '' check (length(instructions) <= 600),
  due_date date,
  starter boolean not null default false,
  created_by uuid references public.profiles(id),
  updated_by uuid references public.profiles(id),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, grade_level)
);
create index manihala_classroom_assignments_grade
  on private.manihala_classroom_assignments (grade_level, created_at desc);
create unique index manihala_classroom_starters
  on private.manihala_classroom_assignments (grade_level, material_kind) where starter;

alter table private.manihala_school_roll
  add constraint manihala_school_roll_id_grade unique (id, grade_level);

create table private.manihala_classroom_activity_completions (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null,
  pupil_id uuid not null,
  grade_level smallint not null,
  recorded_by uuid not null references public.profiles(id),
  correct_count integer,
  total_count integer,
  stars integer not null default 0 check (stars between 0 and 3),
  completed_at timestamptz not null default now(),
  unique (assignment_id, pupil_id),
  foreign key (assignment_id, grade_level)
    references private.manihala_classroom_assignments(id, grade_level),
  foreign key (pupil_id, grade_level)
    references private.manihala_school_roll(id, grade_level),
  check (
    (correct_count is null and total_count is null)
    or (correct_count is not null and total_count is not null and correct_count between 0 and total_count and total_count > 0)
  )
);
create index manihala_classroom_completions_recent
  on private.manihala_classroom_activity_completions (grade_level, completed_at desc);

alter table private.manihala_classroom_assignments enable row level security;
alter table private.manihala_classroom_activity_completions enable row level security;
revoke all on private.manihala_classroom_assignments, private.manihala_classroom_activity_completions
  from public, anon, authenticated, service_role;

-- Use the same verified adviser and active administrator checks as the official reading workspace.
create function private.manihala_classroom_activity_grades() returns integer[]
language plpgsql stable set search_path = '' as $$
declare workspace jsonb := private.manihala_educator_reading_workspace();
begin
  if workspace ? 'advisers' then return array[1,2,3,4,5,6]; end if;
  if workspace ? 'grade_level' then return array[(workspace->>'grade_level')::integer]; end if;
  raise exception 'Manihala classroom access is required' using errcode = '42501';
end $$;

create view private.manihala_published_classroom_materials as
select m.*, case when m.kind='quiz' then coalesce(m.body->>'quiz_application_revision','0') else '0' end as quiz_revision
from public.learning_materials m
where m.status = 'published'
  and case m.kind
    when 'quiz' then case when jsonb_typeof(m.body->'questions') = 'array' then
      jsonb_array_length(m.body->'questions') > 0 and exists (
        select 1 from private.material_answers k
        where k.material_id = m.id and k.answers <> '{}'::jsonb
          and not exists (
            select 1 from jsonb_array_elements(m.body->'questions') q
            where not exists (
              select 1 from jsonb_array_elements(q->'options') o
              where o->>'id' = k.answers->>(q->>'id')
            )
          )
      ) else false end
    when 'game' then case when jsonb_typeof(m.body->'pairs') = 'array' then jsonb_array_length(m.body->'pairs') > 0 else false end
    when 'story' then case when jsonb_typeof(m.body->'pages') = 'array' then jsonb_array_length(m.body->'pages') > 0 else false end
    when 'lesson' then true
    else false end;
revoke all on private.manihala_published_classroom_materials from public, anon, authenticated, service_role;

insert into private.manihala_classroom_assignments
  (grade_level, material_id, material_version, material_kind, quiz_revision, title, starter)
select distinct on (m.grade_level, m.kind)
  m.grade_level, m.id, m.version, m.kind, m.quiz_revision, m.title, true
from private.manihala_published_classroom_materials m
where m.owner_id is null
order by m.grade_level, m.kind,
  (m.kind='quiz' and m.quiz_number is not null) desc, m.quiz_number asc nulls last, m.title, m.id
on conflict (grade_level, material_kind) where starter do nothing;

do $$
begin
  if (select count(*) from private.manihala_classroom_assignments where starter) <> 24 then
    raise exception 'Each grade needs a published lesson, story, game, and quiz before the classroom assignments can be prepared';
  end if;
end $$;

create function private.manihala_classroom_activity_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare grades integer[] := private.manihala_classroom_activity_grades();
begin
  return (
    with pupils as (
      select r.id, r.grade_level, concat_ws(' ', r.given_names, nullif(r.middle_name,''), r.surname) as nickname
      from private.manihala_school_roll r where r.grade_level = any(grades)
    ), roll_sizes as (
      select p.grade_level, count(*) as pupil_count from pupils p group by p.grade_level
    ), assignments as (
      select a.*, coalesce(roll_sizes.pupil_count,0) as pupil_count
      from private.manihala_classroom_assignments a left join roll_sizes using (grade_level)
      where a.grade_level = any(grades)
    ), completions as (
      select c.id, c.assignment_id, c.pupil_id, c.grade_level, c.completed_at,
        c.correct_count, c.total_count, c.recorded_by
      from private.manihala_classroom_activity_completions c where c.grade_level = any(grades)
    ), summaries as (
      select c.assignment_id, count(*) as completed_count, jsonb_agg(
        to_jsonb(c) - 'assignment_id' - 'grade_level' order by c.completed_at desc, c.id
      ) as progress
      from completions c group by c.assignment_id
    ), events as (
      select a.id, 'assigned' as kind, a.grade_level, a.title as activity_title, a.created_at as occurred_at,
        a.id as assignment_id, null::uuid as pupil_id, null::text as pupil_name
      from assignments a where a.archived_at is null
      union all
      select c.id, 'completed', c.grade_level, a.title, c.completed_at, a.id, p.id, p.nickname
      from completions c join assignments a on a.id = c.assignment_id
      join pupils p on p.id = c.pupil_id
      where a.archived_at is null
      order by occurred_at desc, id desc limit 20
    )
    select jsonb_build_object(
      'assignments', coalesce((select jsonb_agg(
        (to_jsonb(a) - 'material_kind' - 'quiz_revision') || jsonb_build_object(
          'kind', a.material_kind, 'completed_count', coalesce(s.completed_count,0), 'progress', coalesce(s.progress,'[]'::jsonb)
        ) order by a.archived_at is null desc, a.created_at desc, a.grade_level, a.title, a.id
      ) from assignments a left join summaries s on s.assignment_id = a.id), '[]'::jsonb),
      'pupils', coalesce((select jsonb_agg(to_jsonb(p) order by p.grade_level, p.nickname, p.id) from pupils p),'[]'::jsonb),
      'materials', coalesce((select jsonb_agg(jsonb_build_object(
        'id', m.id, 'title', m.title, 'kind', m.kind, 'grade_level', m.grade_level, 'version', m.version
      ) order by m.grade_level, m.kind, m.title, m.id) from private.manihala_published_classroom_materials m
      where m.grade_level = any(grades)), '[]'::jsonb),
      'latest_events', coalesce((select jsonb_agg(to_jsonb(e) order by e.occurred_at desc, e.id desc) from events e), '[]'::jsonb)
    )
  );
end $$;

create function private.manihala_classroom_activity_save(
  p_grade integer, p_material_id uuid, p_title text, p_instructions text, p_due_date date, p_assignment_id uuid
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  grades integer[] := private.manihala_classroom_activity_grades();
  current_assignment private.manihala_classroom_assignments;
  material private.manihala_published_classroom_materials;
  keep_current_material boolean := false;
  assignment_id uuid;
  assignment_title text := btrim(coalesce(p_title,''));
begin
  if p_grade is null or not p_grade = any(grades) then
    raise exception 'This grade is outside your classroom access' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_instructions,''))) > 600 or length(assignment_title) > 160 then
    raise exception 'Use a title of up to 160 characters and instructions of up to 600 characters';
  end if;

  if p_assignment_id is not null then
    select * into current_assignment from private.manihala_classroom_assignments a
    where a.id=p_assignment_id and a.grade_level=p_grade and a.archived_at is null for update;
    if not found then raise exception 'This active assignment is unavailable' using errcode = '42501'; end if;

    if exists (select 1 from private.manihala_classroom_activity_completions c where c.assignment_id=p_assignment_id) then
      if p_material_id is distinct from current_assignment.material_id then
        raise exception 'An activity with recorded results must keep its original material';
      end if;
      keep_current_material := true;
    end if;
  end if;

  if not keep_current_material then
    -- Lock the source row so the version and answer key cannot change during this operation.
    perform 1 from public.learning_materials m where m.id=p_material_id for share;
    select * into material from private.manihala_published_classroom_materials m
    where m.id=p_material_id and m.grade_level=p_grade;
    if not found then raise exception 'Choose a published activity for this grade' using errcode = '22023'; end if;
  end if;

  if assignment_title = '' then assignment_title := coalesce(material.title,current_assignment.title); end if;

  if p_assignment_id is null then
    insert into private.manihala_classroom_assignments
      (grade_level,material_id,material_version,material_kind,quiz_revision,title,instructions,due_date,created_by,updated_by)
    values (p_grade,material.id,material.version,material.kind,material.quiz_revision,assignment_title,btrim(coalesce(p_instructions,'')),p_due_date,auth.uid(),auth.uid())
    returning id into assignment_id;
  else
    update private.manihala_classroom_assignments a set
      material_id=coalesce(material.id,a.material_id), material_version=coalesce(material.version,a.material_version),
      material_kind=coalesce(material.kind,a.material_kind), quiz_revision=coalesce(material.quiz_revision,a.quiz_revision),
      title=assignment_title, instructions=btrim(coalesce(p_instructions,'')),
      due_date=p_due_date, updated_at=now(), updated_by=auth.uid()
    where a.id=p_assignment_id returning a.id into assignment_id;
  end if;
  return assignment_id;
end $$;

create function private.manihala_classroom_activity_archive(p_assignment_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  grades integer[] := private.manihala_classroom_activity_grades();
  archived_id uuid;
begin
  update private.manihala_classroom_assignments a
  set archived_at=coalesce(a.archived_at,now()),
    updated_at=case when a.archived_at is null then now() else a.updated_at end,
    updated_by=case when a.archived_at is null then auth.uid() else a.updated_by end
  where a.id=p_assignment_id and a.grade_level=any(grades)
  returning a.id into archived_id;
  if not found then raise exception 'This assignment is unavailable' using errcode = '42501'; end if;
  return archived_id;
end $$;

create function private.manihala_classroom_activity_material(p_assignment_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  grades integer[] := private.manihala_classroom_activity_grades();
  assignment private.manihala_classroom_assignments;
  material private.manihala_published_classroom_materials;
  displayed_body jsonb;
begin
  select * into assignment from private.manihala_classroom_assignments a
  where a.id=p_assignment_id and a.grade_level=any(grades) and a.archived_at is null;
  if not found then raise exception 'This active assignment is unavailable' using errcode = '42501'; end if;
  select * into material from private.manihala_published_classroom_materials m
  where m.id=assignment.material_id and m.grade_level=assignment.grade_level and m.kind=assignment.material_kind
    and m.version=assignment.material_version and m.quiz_revision=assignment.quiz_revision;
  if not found then raise exception 'The classroom material changed. Ask the adviser to create or update the assignment.'; end if;

  displayed_body := material.body;
  if material.kind='quiz' then
    displayed_body := jsonb_build_object(
      'questions', (select jsonb_agg(
        jsonb_build_object('id',q->'id','prompt',q->'prompt','prompt_fil',q->'prompt_fil','options',(
          select jsonb_agg(jsonb_build_object('id',o->'id','text',o->'text','text_fil',o->'text_fil') order by option_position)
          from jsonb_array_elements(q->'options') with ordinality as opts(o,option_position)
        )) order by question_position
      ) from jsonb_array_elements(material.body->'questions') with ordinality as questions(q,question_position)),
      'meaning_detective', case when jsonb_typeof(material.body->'meaning_detective')='object' then
        jsonb_build_object('story_id',material.body#>'{meaning_detective,story_id}',
          'story_version',material.body#>'{meaning_detective,story_version}',
          'skills',material.body#>'{meaning_detective,skills}') end
    );
  end if;
  return (to_jsonb(material) - 'quiz_revision') || jsonb_build_object('body',displayed_body,'assignment_revision',assignment.updated_at);
end $$;

create function private.manihala_classroom_activity_submit(
  p_assignment_id uuid, p_pupil_id uuid, p_answers jsonb, p_assignment_revision timestamptz
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  grades integer[] := private.manihala_classroom_activity_grades();
  assignment private.manihala_classroom_assignments;
  material private.manihala_published_classroom_materials;
  completion private.manihala_classroom_activity_completions;
  answer_key jsonb;
  expected_pages integer;
  visited_pages jsonb;
  correct integer;
  total integer;
  earned_stars integer := 0;
begin
  -- A teacher supervises a named pupil completing the work on the classroom device.
  if private.is_active_administrator() then
    raise exception 'A classroom adviser must supervise a pupil submission' using errcode = '42501';
  end if;
  select * into assignment from private.manihala_classroom_assignments a
  where a.id=p_assignment_id and a.grade_level=any(grades) for update;
  if not found or not exists (
    select 1 from private.manihala_school_roll p where p.id=p_pupil_id and p.grade_level=assignment.grade_level
  ) then
    raise exception 'This pupil and assignment must belong to your classroom' using errcode = '42501';
  end if;

  select * into completion from private.manihala_classroom_activity_completions c
  where c.assignment_id=p_assignment_id and c.pupil_id=p_pupil_id;
  if found then return to_jsonb(completion); end if;

  if assignment.archived_at is not null then raise exception 'This assignment has been archived'; end if;
  if p_assignment_revision is distinct from assignment.updated_at then
    raise exception 'The assignment changed. Reopen it before submitting.';
  end if;
  perform 1 from public.learning_materials m where m.id=assignment.material_id for share;
  select * into material from private.manihala_published_classroom_materials m
  where m.id=assignment.material_id and m.grade_level=assignment.grade_level and m.kind=assignment.material_kind
    and m.version=assignment.material_version and m.quiz_revision=assignment.quiz_revision;
  if not found then raise exception 'The classroom material changed. Reopen a current assignment.'; end if;
  if jsonb_typeof(p_answers) is distinct from 'object' or pg_column_size(p_answers)>30000 then
    raise exception 'The submitted activity answers are invalid';
  end if;

  if material.kind='quiz' then
    if (select count(*) from jsonb_object_keys(p_answers))<>jsonb_array_length(material.body->'questions')
      or exists (
        select 1 from jsonb_array_elements(material.body->'questions') q
        where not exists (
          select 1 from jsonb_array_elements(q->'options') o where o->>'id'=p_answers->>(q->>'id')
        )
      )
    then raise exception 'Answer every quiz question before submitting'; end if;
    select k.answers into answer_key from private.material_answers k where k.material_id=material.id;
    select count(*), count(*) filter (where answer_key->>(q->>'id')=p_answers->>(q->>'id'))
      into total,correct from jsonb_array_elements(material.body->'questions') q;
    earned_stars := case when correct=total then 3 when correct*2>=total then 2 else 1 end;
  elsif material.kind='game' then
    select count(*), count(*) filter (where p_answers->>(p->>'en')=p->>'fil')
      into total,correct from jsonb_array_elements(material.body->'pairs') p;
    if correct<>total then raise exception 'Match every word pair before finishing the game'; end if;
    earned_stars := 2;
  else
    expected_pages := case when jsonb_typeof(material.body->'pages')='array'
      then greatest(jsonb_array_length(material.body->'pages'),1) else 1 end;
    visited_pages := p_answers->'_visited_pages';
    if jsonb_typeof(visited_pages) is distinct from 'array' then
      raise exception 'Visit every page before finishing this activity';
    end if;
    if not (
        visited_pages @> (select jsonb_agg(page_number) from generate_series(0,expected_pages-1) page_number)
        and jsonb_array_length(visited_pages) = expected_pages
      )
    then raise exception 'Visit every page before finishing this activity'; end if;
  end if;

  insert into private.manihala_classroom_activity_completions
    (assignment_id,pupil_id,grade_level,recorded_by,correct_count,total_count,stars)
  values (p_assignment_id,p_pupil_id,assignment.grade_level,auth.uid(),correct,total,earned_stars)
  returning * into completion;
  return to_jsonb(completion);
end $$;

create function public.manihala_classroom_activity_list() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select private.manihala_classroom_activity_list()
$$;
create function public.manihala_classroom_activity_save(
  p_grade integer, p_material_id uuid, p_title text, p_instructions text, p_due_date date, p_assignment_id uuid default null
) returns uuid
language sql security invoker set search_path = '' as $$
  select private.manihala_classroom_activity_save(p_grade,p_material_id,p_title,p_instructions,p_due_date,p_assignment_id)
$$;
create function public.manihala_classroom_activity_archive(p_assignment_id uuid) returns uuid
language sql security invoker set search_path = '' as $$
  select private.manihala_classroom_activity_archive(p_assignment_id)
$$;
create function public.manihala_classroom_activity_material(p_assignment_id uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select private.manihala_classroom_activity_material(p_assignment_id)
$$;
create function public.manihala_classroom_activity_submit(p_assignment_id uuid,p_pupil_id uuid,p_answers jsonb,p_assignment_revision timestamptz) returns jsonb
language sql security invoker set search_path = '' as $$
  select private.manihala_classroom_activity_submit(p_assignment_id,p_pupil_id,p_answers,p_assignment_revision)
$$;

revoke all on function
  private.manihala_classroom_activity_grades(),
  private.manihala_classroom_activity_list(), public.manihala_classroom_activity_list(),
  private.manihala_classroom_activity_save(integer,uuid,text,text,date,uuid), public.manihala_classroom_activity_save(integer,uuid,text,text,date,uuid),
  private.manihala_classroom_activity_archive(uuid), public.manihala_classroom_activity_archive(uuid),
  private.manihala_classroom_activity_material(uuid), public.manihala_classroom_activity_material(uuid),
  private.manihala_classroom_activity_submit(uuid,uuid,jsonb,timestamptz), public.manihala_classroom_activity_submit(uuid,uuid,jsonb,timestamptz)
from public, anon, authenticated, service_role;

grant execute on function
  private.manihala_classroom_activity_list(), public.manihala_classroom_activity_list(),
  private.manihala_classroom_activity_save(integer,uuid,text,text,date,uuid), public.manihala_classroom_activity_save(integer,uuid,text,text,date,uuid),
  private.manihala_classroom_activity_archive(uuid), public.manihala_classroom_activity_archive(uuid),
  private.manihala_classroom_activity_material(uuid), public.manihala_classroom_activity_material(uuid),
  private.manihala_classroom_activity_submit(uuid,uuid,jsonb,timestamptz), public.manihala_classroom_activity_submit(uuid,uuid,jsonb,timestamptz)
to authenticated;

notify pgrst, 'reload schema';
