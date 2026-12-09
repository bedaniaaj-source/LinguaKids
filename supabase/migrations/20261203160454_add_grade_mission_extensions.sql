-- Add one original supplemental mission per grade to each learning route.
alter table private.home_mission_units
  drop constraint home_mission_units_slot_check,
  add constraint home_mission_units_slot_check check (slot between 1 and 4);

create table private.classroom_mission_extensions (
  grade_level smallint primary key check (grade_level between 1 and 6),
  stage jsonb not null
);
alter table private.classroom_mission_extensions enable row level security;
revoke all on private.classroom_mission_extensions from public,anon,authenticated,service_role;

-- A family owns its classroom-status copy. School copies are shared published
-- materials. The quiz keys are always written to the existing private table.
create function private.materialize_builtin_mission(p_owner uuid,p_grade integer,p_stage_id text,
  p_difficulty text,p_unit jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare
  activity record;
  material uuid;
  story_id uuid;
  body jsonb;
  questions jsonb;
  answer_key jsonb;
  title text;
  steps jsonb := '[]';
begin
  for activity in select * from (values
    ('lesson','read','Explore',1), ('story','read','Read',2), ('game','word-builder','Word Garden',3),
    ('game','matching','Word Garden',4), ('quiz','read','Quiz',5)
  ) as activity(kind,mode,label,position) order by position loop
    material := md5(coalesce(p_owner::text,'classroom')||'/'||p_stage_id||'/'||activity.kind)::uuid;
    title := (p_unit->>'title')||' · '||activity.label;
    if activity.kind='lesson' then
      body := jsonb_build_object('english',p_unit#>>'{lesson,0}','filipino',p_unit#>>'{lesson,1}');
    elsif activity.kind='story' then
      story_id := material;
      select jsonb_build_object('pages',jsonb_agg(jsonb_build_object('english',page->>0,'filipino',page->>1) order by i))
        into body from jsonb_array_elements(p_unit->'story') with ordinality as pages(page,i);
    elsif activity.kind='game' and activity.mode='word-builder' then
      select jsonb_build_object('pairs',jsonb_agg(jsonb_build_object('en',pair->>0,'fil',pair->>1) order by i))
        into body from jsonb_array_elements(p_unit->'pairs') with ordinality as pairs(pair,i);
    elsif activity.kind='quiz' then
      with prompts as (
        select i::integer as number, question->>0 as prompt, question-0 as choices
        from jsonb_array_elements(p_unit->'questions') with ordinality as original(question,i)
      ), options as (
        select number,prompt,choice,i,substr(md5(material::text||'/'||number||'/'||i),1,16) as option_id
        from prompts cross join lateral jsonb_array_elements_text(choices) with ordinality as entries(choice,i)
      ), grouped as (
        select number,prompt,max(option_id) filter(where i=1) as correct,
          jsonb_agg(jsonb_build_object('id',option_id,'text',choice) order by option_id) as options
        from options group by number,prompt
      )
      select jsonb_agg(jsonb_build_object('id','q'||number,'prompt',prompt,'options',options) order by number),
        jsonb_object_agg('q'||number,correct)
        into questions,answer_key from grouped;
      body := jsonb_build_object('questions',questions,'meaning_detective',jsonb_build_object(
        'story_id',story_id,'story_version',1,'skills',jsonb_build_object(
          'q1',coalesce(p_unit#>>'{skills,0}',case when p_grade<=2 then 'detail' else 'inference' end),
          'q2',coalesce(p_unit#>>'{skills,1}',case when p_grade<=2 then 'detail' else 'evidence' end))));
    end if;

    if activity.mode<>'matching' then
      insert into public.learning_materials(id,owner_id,kind,title,grade_level,source_label,body,status,learning_level)
      values(material,p_owner,activity.kind,title,p_grade,
        case when p_owner is null then 'LinguaKids classroom missions · original supplemental practice' else 'LinguaKids home missions' end,
        body,case when p_owner is null then 'published' else 'classroom' end,
        case when p_owner is null then 'independent' else 'beginner' end)
      on conflict (id) do nothing;
      if activity.kind='quiz' then
        insert into private.material_answers(material_id,answers) values(material,answer_key) on conflict do nothing;
      end if;
    end if;
    steps := steps||jsonb_build_array(jsonb_build_object(
      'id',material::text||':1:'||activity.mode,'material_id',material,'material_version',1,'title',title,'kind',activity.kind)
      ||case when activity.kind='game' then jsonb_build_object('mode',activity.mode) else '{}'::jsonb end);
  end loop;

  return jsonb_build_object('id',p_stage_id,'title',p_unit->>'title','subtitle',p_unit->>'focus',
    'difficulty',p_difficulty,'steps',steps);
end $$;
revoke all on function private.materialize_builtin_mission(uuid,integer,text,text,jsonb)
  from public,anon,authenticated,service_role;

-- Source: content/missions/grade-mission-extensions.json
do $seed$
declare
  unit jsonb;
  grade integer;
begin
  for unit in select value from jsonb_array_elements($mission_extensions$
[
  {"grade":1,"track":"classroom","id":"short-e","title":"Short e: red and pen","focus":"Read short-e words and find details in a story","lesson":["Say red and pen. Listen for the short e sound in the middle of each word.","Bigkasin ang red at pen. Pakinggan ang maikling tunog ng e sa gitna ng bawat salita."],"story":[["Ben has a red pen. He draws a hen.","May pulang panulat si Ben. Gumuhit siya ng inahing manok."],["Jen draws an egg. They put both drawings on the desk.","Gumuhit si Jen ng itlog. Inilagay nila ang dalawang guhit sa mesa."]],"pairs":[["pen","panulat"],["hen","inahing manok"],["red","pula"],["egg","itlog"],["desk","mesa"],["draw","gumuhit"]],"questions":[["What color is Ben’s pen?","Red","Blue","Green"],["What does Jen draw?","An egg","A hen","A pen"],["Which word has the same middle sound as pen?","Hen","Pan","Pin"],["Where do they put the drawings?","On the desk","On a shelf","In a bag"],["Which word has the same middle sound as red?","Bed","Mad","Rid"]],"skills":["detail","detail"]},
  {"grade":2,"track":"classroom","id":"pronoun-partners","title":"A Name and Its Pronoun","focus":"Use pronouns to avoid repeating names","lesson":["A pronoun can take the place of a name. Try she for Ida and they for Ida and Omar together.","Maaaring ipalit ang panghalip sa pangalan. Subukang gamitin ang she para kay Ida at they para kina Ida at Omar."],"story":[["Ida carried the paints. She put them beside the brushes.","Dinala ni Ida ang mga pintura. Inilagay niya ang mga ito sa tabi ng mga brotsa."],["Ida and Omar washed the cups. They set the cups on a towel to dry.","Hinugasan nina Ida at Omar ang mga tasa. Inilagay nila ang mga tasa sa tuwalya para matuyo."]],"pairs":[["paint","pintura"],["brush","brotsa"],["cup","tasa"],["towel","tuwalya"],["wash","hugasan"],["dry","patuyuin"]],"questions":[["Who does she mean in the first part?","Ida","Omar","The teacher"],["Who does they mean in the last sentence?","Ida and Omar","The cups and brushes","Ida alone"],["Which word can replace Ida in “Ida carried the paints”?","She","They","It"],["Where did Ida and Omar put the cups?","On a towel","On a brush","In a paint box"],["Which word can replace the brushes in “The brushes are clean”?","They","She","He"]],"skills":["detail","detail"]},
  {"grade":3,"track":"classroom","id":"story-perspective","title":"Two Views of the Same Play","focus":"Identify who tells a story and what they can know","lesson":["When a narrator says I, that person tells their own part of the story. Look for clues to who I means.","Kapag gumagamit ng I ang tagapagsalaysay, ikinukuwento niya ang sarili niyang karanasan. Hanapin kung sino ang tinutukoy ng I."],"story":[["I waited behind the curtain. My hands shook, but I remembered my first line. The teacher called, “Neri, you’re next!”","Naghintay ako sa likod ng kurtina. Nanginginig ang mga kamay ko, pero naalala ko ang una kong linya. Tumawag ang guro, “Neri, ikaw na ang susunod!”"],["After the play, Bea said she had clapped from the front row. I told her that I had heard the clapping even behind the curtain.","Pagkatapos ng dula, sinabi ni Bea na pumalakpak siya mula sa unahang hanay. Sinabi kong narinig ko ang palakpakan kahit nasa likod ako ng kurtina."]],"pairs":[["curtain","kurtina"],["line","linya"],["play","dula"],["clap","pumalakpak"],["narrator","tagapagsalaysay"],["row","hanay"]],"questions":[["Who is telling the story?","Neri","Bea","The teacher"],["Which detail best shows that Neri felt nervous?","Neri’s hands shook before going onstage.","The teacher called Neri’s name.","Bea sat in the front row."],["What did Neri know about the audience while behind the curtain?","Someone was clapping.","Bea was in the front row.","Every seat was filled."],["If Bea told this story, which sentence could she use?","I clapped from the front row.","I waited behind the curtain.","The teacher called my name before my first line."],["Why did the narrator use I?","Neri was telling what happened to Neri.","The teacher was giving everyone instructions.","Bea knew everything each person thought."]],"skills":["inference","evidence"]},
  {"grade":4,"track":"classroom","id":"read-a-caption","title":"The Picture and Its Caption","focus":"Connect an illustration to details that explain it","lesson":["A caption explains something about an illustration. Compare it with the picture and notice which details you learn only from the caption.","May ipinapaliwanag ang kapsiyon tungkol sa larawan. Ihambing ito sa larawan at pansinin kung aling mga detalye ang sa kapsiyon lamang nalaman."],"story":[["The school newsletter showed students around two trays of seedlings. On one tray, the seedlings stood straight. On the other, several stems leaned toward the window.","Makikita sa pahayagan ng paaralan ang mga mag-aaral sa paligid ng dalawang bandeha ng punla. Tuwid ang mga punla sa isang bandeha. Sa kabila, nakahilig sa bintana ang ilang tangkay."],["The caption read, “The class turned the first tray each morning. They left the second tray facing the same way for five days.” Mira pointed out that the picture showed the result, while the caption told what the class did.","Ganito ang nakasulat sa kapsiyon: “Iniikot ng klase ang unang bandeha tuwing umaga. Iniwan nila ang ikalawang bandeha na nakaharap sa parehong direksiyon sa loob ng limang araw.” Ipinaliwanag ni Mira na nasa larawan ang resulta at nasa kapsiyon ang ginawa ng klase."]],"pairs":[["caption","kapsiyon"],["seedling","punla"],["tray","bandeha"],["stem","tangkay"],["lean","humilig"],["direction","direksiyon"]],"questions":[["What does the caption help readers understand?","How the class handled each tray before the picture was taken.","What the students wore for the picture.","Which student took the photograph."],["Which detail comes from the caption?","The class left the second tray facing one way for five days.","Some stems leaned toward the window.","Students gathered around two trays."],["Which detail could a reader see without the caption?","Some plants in one tray stood straight.","The first tray was turned every morning.","The trays had been there for five days."],["Which caption would best explain a picture of an empty classroom shelf?","Students took the books to the library on Monday.","This is a picture.","The shelf is a shelf."],["Why does the newsletter use both a photograph and a caption?","Readers can see the result and learn how it came about.","The caption makes every detail in the photograph invisible.","Readers need the photograph to see the words of the caption."]],"skills":["purpose","evidence"]},
  {"grade":5,"track":"classroom","id":"summary-board","title":"The Library Swap Report","focus":"Summarize a report using its most important details","lesson":["A summary tells the main idea in fewer words. Keep the facts readers need to understand the outcome and leave out small details.","Inilalahad ng buod ang pangunahing ideya sa mas kaunting salita. Isama ang mga detalyeng kailangan upang maunawaan ang resulta at alisin ang maliliit na detalye."],"story":[["On Monday, the reading club invited pupils to bring a book they had finished and choose one that another pupil had brought. Volunteers sorted books by reading level before the first break. Someone tied a green ribbon to each box.","Noong Lunes, inanyayahan ng samahan sa pagbabasa ang mga mag-aaral na magdala ng librong nabasa na nila at pumili ng librong dinala ng iba. Bago ang unang pahinga, inayos ng mga boluntaryo ang mga libro ayon sa antas ng pagbasa. May nagtali ng berdeng laso sa bawat kahon."],["During the week, 48 pupils exchanged books, and nine pupils asked to bring another book on Friday. The club decided to run the swap again next month and to set aside a table for pupils who needed help finding a book.","Sa loob ng linggo, 48 mag-aaral ang nagpalitan ng libro, at siyam ang nagtanong kung maaari silang magdala ng isa pang libro sa Biyernes. Nagpasya ang samahan na ulitin ang palitan sa susunod na buwan at maglaan ng mesa para sa mga mag-aaral na nangangailangan ng tulong sa pagpili ng libro."]],"pairs":[["exchange","magpalitan"],["volunteer","boluntaryo"],["ribbon","laso"],["summary","buod"],["sort","pagbukud-bukurin"],["outcome","kinalabasan"]],"questions":[["Which sentence best summarizes the report?","The reading club ran a book swap, and the strong participation led it to plan another.","Volunteers tied green ribbons on boxes and set a table beside them.","Pupils used their first break to take part in a reading lesson."],["Which fact best supports the idea that many pupils joined?","Forty-eight pupils exchanged books.","Volunteers worked before the first break.","Each box had a green ribbon."],["Which detail can be left out of a short summary?","The color of the ribbons","The purpose of the swap","The plan to repeat the swap"],["What new support does the club plan to offer?","A table to help pupils choose a book","A book for everyone to keep without a swap","A reading test at the entrance"],["Which headline best matches the whole report?","Book Swap Draws 48 Pupils and Will Return","Green Ribbons Decorate the Library","Reading Club Cancels Next Month’s Event"]],"skills":["inference","evidence"]},
  {"grade":6,"track":"classroom","id":"loaded-language","title":"Two Reports, One Vote","focus":"Identify loaded words and compare them with verifiable facts","lesson":["Loaded words encourage readers to feel a certain way. To check whether a report is fair, compare its wording with the details people can verify.","Ang mga salitang may matinding pagpapahiwatig ay humihikayat sa mambabasa na makadama sa isang partikular na paraan. Upang masuri kung patas ang ulat, ihambing ang mga salita nito sa mga detalyeng mapatutunayan."],"story":[["The class voted on whether to hold its exhibit indoors or outside. Eighteen pupils chose the hall and twelve chose the courtyard. Members of both groups offered to help set up the exhibit.","Bumoto ang klase kung sa loob o sa labas gaganapin ang pagtatanghal. Labingwalong mag-aaral ang pumili sa bulwagan at labindalawa ang pumili sa bakuran. Nagboluntaryong tumulong sa paghahanda ang mga miyembro ng dalawang grupo."],["One bulletin said, “The sensible pupils saved the exhibit by choosing the hall.” A second bulletin gave the vote totals and explained that the hall team valued shelter while the courtyard team wanted more space for visitors to move.","Sabi sa isang pabatid, “Iniligtas ng matatalinong mag-aaral ang pagtatanghal nang piliin nila ang bulwagan.” Inilahad sa ikalawang pabatid ang bilang ng mga boto at ipinaliwanag na mahalaga sa unang grupo ang masisilungan, samantalang nais ng grupo sa bakuran ng mas malaking lugar na malalakaran ng mga bisita."]],"pairs":[["bulletin","pabatid"],["exhibit","pagtatanghal"],["vote","bumoto"],["hall","bulwagan"],["courtyard","bakuran"],["verifiable","mapatutunayan"]],"questions":[["Which phrase most clearly favors the hall team?","The sensible pupils saved the exhibit.","Eighteen pupils chose the hall.","Both groups offered to help."],["Which information can be checked against the vote tally?","Eighteen pupils chose the hall and twelve chose the courtyard.","The hall voters were more sensible.","The exhibit would have failed outside."],["What makes the second bulletin more balanced?","It gives the totals and explains reasons from both sides.","It declares that the vote was a mistake.","It leaves out the courtyard team’s reason."],["Which rewrite keeps the facts and removes the loaded wording?","The class chose the hall in an 18–12 vote.","The smart choice easily defeated the courtyard plan.","The poor decision ruined everyone’s plans."],["Which question would help check the claim that both groups offered help?","What did each group offer to do for the exhibit?","Which headline sounds more exciting?","Which group had a longer name?"]],"skills":["inference","evidence"]},
  {"grade":1,"track":"home","id":"fruit-count","title":"Fruit After School","focus":"Read names of fruits and tell one from more than one","lesson":["Say one mango and two mangoes. The ending changes when there is more than one.","Sabihin ang one mango at two mangoes. Sa Ingles, nagbabago ang hulihan ng salita kapag higit sa isa ang tinutukoy."],"story":[["Nina puts one mango in a bowl. Lito adds two bananas.","Naglagay si Nina ng isang mangga sa mangkok. Nagdagdag si Lito ng dalawang saging."],["Lito brings a plate. They share the fruit after school.","Nagdala si Lito ng plato. Pinaghati-hatian nila ang prutas pagkatapos ng klase."]],"pairs":[["mango","mangga"],["banana","saging"],["bowl","mangkok"],["plate","plato"],["fruit","prutas"],["share","maghati-hati"]],"questions":[["What does Nina put in the bowl?","One mango","Two bananas","One orange"],["How many bananas does Lito add?","Two","One","Three"],["Which phrase means more than one banana?","Two bananas","One banana","A banana"],["What does Lito bring in the second part?","A plate","A cup","A bag"],["When do they share the fruit?","After school","Before class","At bedtime"]],"skills":["detail","detail"]},
  {"grade":2,"track":"home","id":"calendar-plans","title":"A Plan on the Calendar","focus":"Use days and time words to read a simple schedule","lesson":["A calendar tells when something will happen. Use the day and time together to find the right plan.","Ipinapakita ng kalendaryo kung kailan may mangyayari. Pagsamahin ang araw at oras upang makita ang tamang plano."],"story":[["On Monday morning, Lani helped write plans on the calendar. “Water the plants on Tuesday afternoon,” said Mama.","Noong Lunes ng umaga, tumulong si Lani sa pagsulat ng mga plano sa kalendaryo. “Diligan ang mga halaman sa Martes ng hapon,” sabi ni Mama."],["“Visit Lola on Wednesday morning,” said Kuya. Lani put a small star by Wednesday to remember the visit.","“Dadalaw tayo kay Lola sa Miyerkules ng umaga,” sabi ni Kuya. Naglagay si Lani ng maliit na bituin sa tabi ng Miyerkules para maalala ang pagdalaw."]],"pairs":[["calendar","kalendaryo"],["morning","umaga"],["afternoon","hapon"],["visit","dumalaw"],["star","bituin"],["water","diligan"]],"questions":[["When will Lani water the plants?","Tuesday afternoon","Monday morning","Wednesday morning"],["Which plan did Lani mark with a star?","The visit to Lola","Watering the plants","Writing on the calendar"],["Which plan will happen first after Monday?","Water the plants","Visit Lola","Visit Lola and water the plants at the same time"],["Which time phrase means umaga?","In the morning","In the afternoon","In the evening"],["If Lani adds “Read with Kuya” to Thursday, when will that happen?","On Thursday","On Tuesday","On Monday"]],"skills":["detail","detail"]},
  {"grade":3,"track":"home","id":"two-paths","title":"Two Ways to the Store","focus":"Compare characters’ choices using details from a story","lesson":["To compare two choices, look for one way they are alike and one way they differ.","Upang paghambingin ang dalawang pagpipilian, maghanap ng isang pagkakatulad at isang pagkakaiba."],"story":[["Joel and Aya both needed to buy rice. Joel used the short lane by the court because he had only a few minutes before lunch.","Parehong kailangang bumili ng bigas sina Joel at Aya. Dumaan si Joel sa maikling eskinita sa tabi ng palaruan dahil ilang minuto na lamang bago magtanghalian."],["Aya used the longer path with shade trees. She had plenty of time and wanted to stay cool. They met at the same store.","Dumaan si Aya sa mas mahabang landas na may mga punong nagbibigay ng lilim. Marami pa siyang oras at nais niyang hindi mainitan. Nagkita sila sa iisang tindahan."]],"pairs":[["lane","eskinita"],["path","landas"],["shade","lilim"],["court","palaruan"],["minutes","minuto"],["compare","paghambingin"]],"questions":[["Why did Aya probably choose the longer path?","The trees offered shade, and she had time.","She needed to arrive before Joel.","The longer path led to a different store."],["Which detail explains Joel’s choice?","He had only a few minutes before lunch.","He wanted to stay cool in the shade.","He met Aya at the same store."],["How were the two walks alike?","Both led to the same store.","Both used the lane by the court.","Both followed the longer path."],["How were the paths different?","Joel’s was shorter, and Aya’s had shade trees.","Joel’s had shade trees, and Aya’s was shorter.","Only Aya’s path led to a store."],["Who might choose Aya’s path for the same reason?","Someone with extra time who wants shade","Someone who has very little time","Someone who needs to pass by the court"]],"skills":["inference","evidence"]},
  {"grade":4,"track":"home","id":"family-sayings","title":"When the Room Was a Beehive","focus":"Use context to interpret a figurative expression","lesson":["A metaphor calls one thing another to show a likeness. Use the surrounding details to work out what the speaker means.","Sa metapora, tinatawag ang isang bagay sa pangalan ng iba upang ipakita ang pagkakatulad. Gamitin ang mga detalye sa paligid upang maunawaan ang ibig sabihin ng nagsasalita."],"story":[["Everyone helped before the family meal. Toni set the table, Ate mixed juice, and two cousins carried bowls between the kitchen and the dining room.","Tumulong ang lahat bago ang salu-salo. Naghanda ng mesa si Toni, nagtimpla ng juice si Ate, at nagdala ng mga mangkok mula sa kusina patungo sa silid-kainan ang dalawang pinsan."],["“The kitchen is a beehive today,” Lola said, smiling as she reached for another bowl. When the work was done, everyone sat down to eat.","“Pugad ng mga bubuyog ang kusina ngayon,” nakangiting sabi ni Lola habang inaabot ang isa pang mangkok. Nang tapos na ang gawain, naupo silang lahat para kumain."]],"pairs":[["beehive","pugad ng bubuyog"],["cousin","pinsan"],["busy","abala"],["carry","magdala"],["reach","abutin"],["metaphor","metapora"]],"questions":[["What did Lola mean by calling the kitchen a beehive?","It was full of people busily working.","Bees had built a nest in the kitchen.","The family had put honey in every bowl."],["Which detail best supports Lola’s meaning?","Several people did different jobs at the same time.","The family ate after the work was done.","Lola reached for another bowl."],["Which word could replace beehive without changing the basic meaning?","Busy place","Quiet place","Dark place"],["What does “The road was a river of umbrellas” most likely mean?","Many people with umbrellas moved along the road.","A real river flowed out of each umbrella.","The umbrellas were lying in a swimming pool."],["How did Lola seem to feel about everyone helping?","Pleased","Frightened","Angry"]],"skills":["inference","evidence"]},
  {"grade":5,"track":"home","id":"family-interview","title":"A Story From the Old Kitchen","focus":"Summarize an interview by choosing supporting details","lesson":["A good summary of an interview captures what the speaker wants you to remember. Choose details that support that main idea.","Nakapaloob sa mahusay na buod ng panayam ang nais ipaalala ng nagsasalita. Piliin ang mga detalyeng sumusuporta sa pangunahing ideya."],"story":[["Rafi asked his grandfather how the family learned to cook together. Grandpa recalled how his older sister read out each step while he measured ingredients. Their youngest brother counted the cups they needed.","Tinanong ni Rafi ang kanyang lolo kung paano natutong magluto nang sama-sama ang pamilya. Naalala ni Lolo kung paano binasa nang malakas ng ate niya ang bawat hakbang habang sinusukat niya ang mga sangkap. Binilang ng bunso nilang kapatid ang mga tasang kailangan nila."],["Grandpa remembered wearing an apron with a yellow pocket. Then he told Rafi, “The recipe helped, but sharing the work was what made us a team.” Rafi wrote down that last sentence.","Naalala ni Lolo na nakasuot siya ng apron na may dilaw na bulsa. Pagkatapos ay sinabi niya kay Rafi, “Nakatulong ang resipe, pero ang paghahati-hati sa gawain ang ginawa sa aming isang koponan.” Isinulat ni Rafi ang huling pangungusap na iyon."]],"pairs":[["interview","panayam"],["recipe","resipe"],["ingredient","sangkap"],["measure","sukatin"],["apron","apron"],["recall","alalahanin"]],"questions":[["Which message did Grandpa most want Rafi to remember?","Sharing the cooking work helped the family act as a team.","The yellow pocket was important for following recipes.","Only Grandpa knew how to prepare food."],["Which detail best supports Grandpa’s message?","Each sibling had a different job in the kitchen.","The apron had a yellow pocket.","Rafi asked the first question."],["Which detail would a short summary probably leave out?","The color of the apron pocket","The way the siblings shared jobs","What Grandpa learned from cooking together"],["What job did Grandpa have when he was young?","Measuring ingredients","Writing down the interview","Counting all the cups"],["Which title best fits a summary of the interview?","How Sharing Jobs Made a Family a Team","The Color of an Old Apron","A Recipe That Nobody Could Follow"]],"skills":["inference","evidence"]},
  {"grade":6,"track":"home","id":"bucket-evidence","title":"Why Was the Bucket Empty?","focus":"Revise an explanation when new evidence appears","lesson":["An explanation is stronger when it fits what you can observe. If a new detail does not fit your first idea, revise the idea and explain why.","Mas matibay ang paliwanag kapag tugma ito sa mga bagay na mapagmamasdan. Kapag hindi tugma ang bagong detalye sa una mong palagay, baguhin ang palagay at ipaliwanag kung bakit."],"story":[["A bucket beside the garden tap was almost empty each evening. Kai guessed that someone had been using its water. His aunt set the bucket on dry cardboard after lunch and drew a chalk line to mark the water level.","Halos walang tubig ang timba sa tabi ng gripo sa hardin tuwing gabi. Inakala ni Kai na may gumagamit ng tubig nito. Pagkatapos magtanghalian, ipinatong ng tiyahin niya ang timba sa tuyong karton at minarkahan ng tisa ang taas ng tubig."],["The family watched the bucket for an hour. Nobody touched it, but the water fell below the line and the cardboard was wet directly underneath. Kai and his aunt emptied the bucket and found a small crack in the bottom.","Binantayan ng pamilya ang timba nang isang oras. Walang humawak dito, pero bumaba ang tubig sa ibaba ng guhit at nabasa ang karton sa mismong ilalim ng timba. Inubos nina Kai at ng tiyahin niya ang tubig at nakakita sila ng maliit na bitak sa ilalim."]],"pairs":[["bucket","timba"],["chalk","tisa"],["cardboard","karton"],["crack","bitak"],["observe","obserbahan"],["explanation","paliwanag"]],"questions":[["What explanation best fits the evidence from the test?","Water escaped through a crack in the bucket.","Someone dipped a cup into the bucket while they watched.","The chalk line moved up without anyone touching it."],["Which observation most directly weakens Kai’s first guess?","The water level fell even though nobody touched the bucket.","The family put the bucket beside a garden tap.","Kai and his aunt watched for one hour."],["What was the chalk line used for?","To mark the starting water level","To point at the crack","To show where to place the cardboard"],["What follow-up test would best check the new explanation?","Fill the bucket again and watch for drops from the crack.","Ask everybody which bucket color they like.","Move the empty bucket and check it the next morning."],["Which sentence shows Kai revised his idea using the evidence?","I thought someone used the water, but the wet cardboard and crack point to a leak.","I thought someone used the water, so I will ignore the crack.","The cardboard got wet, so nobody has ever used water from the bucket."]],"skills":["inference","evidence"]}
]
$mission_extensions$::jsonb) loop
    grade := (unit->>'grade')::integer;
    if unit->>'track'='home' then
      insert into private.home_mission_units(grade_level,slot,definition) values(grade,4,unit);
    else
      insert into private.classroom_mission_extensions(grade_level,stage)
      values(grade,private.materialize_builtin_mission(
        null,grade,'classroom-'||grade||'-'||(unit->>'id'),'advanced',unit));
    end if;
  end loop;
end $seed$;

-- Preserve the exact stored school checkpoints and the placement revision for
-- generated paths. Deliberate classroom edits continue to control assignment.
with generated as materialized (
  select p.owner_id,p.grade_level,p.revision,p.definition,e.stage,
    private.adventure_grade_starter(p.owner_id,p.grade_level) as starter
  from private.adventure_paths p
  join private.classroom_mission_extensions e on e.grade_level=p.grade_level
  where p.definition<>'[]'::jsonb and not private.is_home_learning_owner(p.owner_id)
), extended as (
  update private.adventure_paths p set definition=p.definition||jsonb_build_array(g.stage),
    revision=p.revision+1,updated_at=now()
  from generated g
  where p.owner_id=g.owner_id and p.grade_level=g.grade_level and p.revision=g.revision
    and p.definition=g.definition and (g.definition=g.starter
      or g.definition=private.mix_starter_mission_activities(g.starter))
  returning p.owner_id,p.grade_level,p.revision
)
update private.adventure_placements placement set path_revision=e.revision
from extended e join public.child_profiles child on child.adult_id=e.owner_id and child.grade_level=e.grade_level
where placement.child_id=child.id and placement.path_revision=e.revision-1;

create or replace function private.prepare_home_adventure(p_owner uuid,p_grade integer) returns private.adventure_paths
language plpgsql set search_path='' as $$
declare
  path private.adventure_paths;
  unit_row private.home_mission_units;
  stage_id text;
  stages jsonb := '[]';
begin
  perform pg_advisory_xact_lock(hashtextextended('home-adventure:'||p_owner::text||':'||p_grade::text,0));
  select * into path from private.adventure_paths where owner_id=p_owner and grade_level=p_grade;
  if path.definition#>>'{0,id}' like 'home-%' then stages := path.definition; end if;

  for unit_row in select * from private.home_mission_units where grade_level=p_grade order by slot loop
    stage_id := 'home-'||p_grade||'-'||(unit_row.definition->>'id');
    if not stages @> jsonb_build_array(jsonb_build_object('id',stage_id)) then
      stages := stages||jsonb_build_array(private.materialize_builtin_mission(
        p_owner,p_grade,stage_id,(array['beginner','intermediate','advanced','advanced'])[unit_row.slot],unit_row.definition));
    end if;
  end loop;

  if jsonb_array_length(stages)<>4 then raise exception 'Home missions are not prepared for this grade'; end if;
  if stages=path.definition then return path; end if;

  insert into private.adventure_paths(owner_id,grade_level,definition) values(p_owner,p_grade,stages)
    on conflict (owner_id,grade_level) do update
      set definition=excluded.definition,revision=private.adventure_paths.revision+1,updated_at=now()
    returning * into path;
  return path;
end $$;

create or replace function private.adventure_path(p_owner uuid,p_grade integer) returns private.adventure_paths
language plpgsql security definer set search_path='' as $$
declare result private.adventure_paths; starter jsonb;
begin
  if private.is_home_learning_owner(p_owner) then
    return private.prepare_home_adventure(p_owner,p_grade);
  end if;

  select * into result from private.adventure_paths where owner_id=p_owner and grade_level=p_grade;
  if not found or (result.revision=1 and result.definition='[]'::jsonb) then
    starter := private.adventure_grade_starter(p_owner,p_grade);
    if starter<>'[]'::jsonb then
      starter := starter||coalesce((select jsonb_build_array(stage)
        from private.classroom_mission_extensions where grade_level=p_grade),'[]'::jsonb);
    elsif result.owner_id is null then
      starter := private.adventure_default(p_owner,p_grade);
    end if;

    if result.owner_id is null then
      insert into private.adventure_paths(owner_id,grade_level,definition) values(p_owner,p_grade,starter) on conflict do nothing;
    elsif starter<>'[]'::jsonb then
      update private.adventure_paths set definition=starter,updated_at=now()
      where owner_id=p_owner and grade_level=p_grade and revision=1 and definition='[]'::jsonb;
    end if;
    select * into result from private.adventure_paths where owner_id=p_owner and grade_level=p_grade;
  end if;
  return result;
end $$;
