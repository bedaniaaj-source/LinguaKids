-- Preserve the question set used for each score independently of the material
-- version so existing mission steps and previously saved results remain valid.
alter table public.learning_attempts
  add column quiz_application_revision integer not null default 0
  check (quiz_application_revision >= 0);

create or replace function private.snapshot_learning_attempt() returns trigger
language plpgsql security definer set search_path='' as $$
declare material public.learning_materials;
begin
  select * into material from public.learning_materials where id=new.material_id for share;
  if material.id is null or new.material_version<>material.version then
    raise exception 'The quiz or activity changed. Reopen it before submitting.';
  end if;

  new.material_title := material.title;
  new.activity_kind := material.kind;
  new.grade_level := material.grade_level;
  new.quiz_number := material.quiz_number;
  new.quiz_application_revision := case
    when material.kind='quiz'
      and material.owner_id is null
      and jsonb_typeof(material.body->'quiz_application_revision')='number'
      and (material.body->>'quiz_application_revision') ~ '^[0-9]{1,9}$'
    then (material.body->>'quiz_application_revision')::integer
    else 0
  end;
  return new;
end $$;

notify pgrst,'reload schema';
