-- Attach comprehension prompts to the original Grades 2–5 starter quizzes.
-- The existing options, scoring keys, and recorded attempts remain intact.
update public.learning_materials quiz
set body=jsonb_set(quiz.body,'{meaning_detective}',item->'spec')
from jsonb_array_elements($meaning_detective_data$
[
{"quiz_id":"e8f2e76d-2db9-5e39-a16f-fc2a7dd5cbd7","spec":{"story_id":"c98cff21-db31-5dcc-b6ca-61b5788620ee","story_version":1,"skills":{"dbf58f07-cb7a-5627-a09b-d6fe3045b0e3":"detail","cadace9d-017d-52f9-b20d-694a800e46a6":"detail","bec1196a-ba7b-55fa-898e-41bb17a21d90":"detail"}}},
{"quiz_id":"13f7f6ad-d8aa-59b7-b6b8-1e92c3c1f39a","spec":{"story_id":"e4b8d65b-a0f4-5b3f-b440-b96b4fdbf733","story_version":1,"skills":{"6f432c59-91f7-52e8-a821-58af4e3d8b5b":"detail"}}},
{"quiz_id":"a93d5d64-2f78-5381-b0e6-3a39deeb32cc","spec":{"story_id":"957b9324-0fef-5c27-bb26-7db5e6710047","story_version":1,"skills":{"550815d4-daf4-5fd2-95a7-37fc0f803ff8":"detail"}}},
{"quiz_id":"b152073d-8814-5505-aff4-1246f0b50287","spec":{"story_id":"87a2ddff-c09b-5489-bd2e-66391af2395d","story_version":1,"skills":{"512b9338-e46f-5808-869d-ee073cd6ed36":"evidence","fd01fb4e-afa3-5eaf-9d68-fd45125c3f37":"detail"}}},
{"quiz_id":"1e2297fd-25e5-5082-98ea-b88e496fdba3","spec":{"story_id":"ae24dadf-071d-587e-83b8-e6b04be301d5","story_version":1,"skills":{"b9edeefc-1e6b-5175-ab3f-4b023f13e498":"detail"}}},
{"quiz_id":"e8458255-a0fc-5694-9d26-670e8ace95bb","spec":{"story_id":"5aa639d3-3e5b-5ddc-80d4-46d48baa445d","story_version":1,"skills":{"aa768a10-2986-59e9-8cf9-648150abe84b":"inference","80bf5d5a-9ac3-5e1f-b60f-9c4de9777f11":"evidence","5bd83526-cf26-5a13-8ba2-f3d3f3db15c1":"detail"}}},
{"quiz_id":"28fd4f9d-ee71-5fe3-8a90-87663ac081b9","spec":{"story_id":"a68a80d0-f97f-5d28-923f-374a201f352f","story_version":1,"skills":{"f142a9df-a2f1-5f4d-aacf-ec0e894cb4c0":"inference"}}},
{"quiz_id":"64d36089-21d8-5c80-87d6-6a5de50fc24f","spec":{"story_id":"bd14e873-7cfe-5b84-90c5-c1b1b88e6fd0","story_version":1,"skills":{"06b23b4c-d50e-5cf9-8494-bc821953cc49":"inference","b63743cf-c6a3-5e46-881f-8981488a242e":"inference","5403ad93-d3d6-5de9-935e-d1c4e45dcf80":"evidence"}}},
{"quiz_id":"221baa8d-0ecc-54eb-b895-ba01960b5b40","spec":{"story_id":"4bfa8060-9d85-511e-8679-be9bba94fdb9","story_version":1,"skills":{"04ea5442-29d2-5f70-a751-3705c3574afe":"detail","79ac21a7-8624-566f-8e2b-52d027f2b580":"evidence","64a46126-85c7-5e22-b673-ecc762f22e29":"purpose"}}},
{"quiz_id":"a419bc0e-00ed-563c-bdcc-6fbc69212180","spec":{"story_id":"f145c985-4e22-51fd-a48d-8efc347dc11e","story_version":1,"skills":{"ea2b393d-421b-55e7-9900-48a3ebed67b5":"inference","5bc75750-dbfd-5cd6-ab93-0ac36354f88d":"detail"}}},
{"quiz_id":"2b68a4b0-9aea-5aaa-8204-d3034363220e","spec":{"story_id":"3806513e-fa9c-5fd7-9244-2615ee55ba10","story_version":1,"skills":{"977ec616-b2ee-5b5c-8f6f-7d3a705715bc":"detail","887a81cb-86b1-53a6-baeb-49c94b510e51":"detail"}}},
{"quiz_id":"187452e2-b465-584a-9e1c-af91be80870e","spec":{"story_id":"3f733ddb-3d38-5158-a21d-1fbe77201920","story_version":1,"skills":{"c1df458c-69a9-5bfe-bc83-e56389fafa9d":"inference"}}}
]
$meaning_detective_data$::jsonb) item
where quiz.id=(item->>'quiz_id')::uuid and quiz.kind='quiz' and quiz.version=1
  and quiz.grade_level between 2 and 5
  and quiz.source_label='LinguaKids grade mission starters · original supplemental practice'
  and not quiz.body ? 'meaning_detective';
