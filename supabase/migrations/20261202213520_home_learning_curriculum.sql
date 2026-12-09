-- Home lessons have original content and stay out of classroom libraries.
create table private.home_mission_units (
  grade_level smallint not null check (grade_level between 1 and 6),
  slot smallint not null check (slot between 1 and 3),
  definition jsonb not null,
  primary key (grade_level, slot)
);
alter table private.home_mission_units enable row level security;
revoke all on private.home_mission_units from public, anon, authenticated, service_role;

insert into private.home_mission_units(grade_level,slot,definition)
select (unit->>'grade')::smallint,
       row_number() over (partition by unit->>'grade' order by position)::smallint,
       unit
from jsonb_array_elements($units$
[
{"grade":1,"id":"morning-table","title":"Breakfast on the Table","focus":"Name dishes and breakfast actions","lesson":["We use a cup to drink. We use a spoon to scoop.","Gumagamit tayo ng tasa sa pag-inom. Gumagamit tayo ng kutsara sa pagsalok."],"story":[["Lia sets a plate on the table. She puts a bun on it.","Naglagay si Lia ng plato sa mesa. Nilagyan niya ito ng tinapay."],["Her brother pours milk into a cup. They eat together.","Nagsalin ang kapatid niya ng gatas sa tasa. Sabay silang kumain."]],"pairs":[["cup","tasa"],["bun","tinapay"],["milk","gatas"],["plate","plato"],["spoon","kutsara"],["table","mesa"]],"questions":[["What did Lia put on the plate?","A bun","A cup","A spoon"],["What did her brother pour?","Milk","Water","Juice"],["What can you use to scoop cereal?","A spoon","A plate","A cup"],["Which would you use to hold food on the table?","A plate","A shoe","A towel"],["Who ate breakfast together?","Lia and her brother","Lia and her teacher","Lia and her aunt"]]},
{"grade":1,"id":"toy-shelf","title":"The Toy Shelf","focus":"Name toys and use in and on","lesson":["A toy can be on a shelf or in a box.","Maaaring nasa ibabaw ng estante o nasa loob ng kahon ang laruan."],"story":[["Ben puts a ball in a box. His kite is on the shelf.","Inilagay ni Ben ang bola sa loob ng kahon. Nasa estante ang saranggola niya."],["His sister places a toy boat beside the box.","Inilagay ng kapatid niya ang laruang bangka sa tabi ng kahon."]],"pairs":[["kite","saranggola"],["ball","bola"],["boat","bangka"],["box","kahon"],["shelf","estante"],["toy","laruan"]],"questions":[["Where is the ball?","In the box","On the shelf","Beside the shelf"],["Which toy is beside the box?","The boat","The kite","The ball"],["Which sentence tells what is on the shelf?","The kite is on the shelf.","The kite is inside the box.","The shelf is inside the kite."],["Where would you look first for Ben’s ball?","Inside the box","Inside the toy boat","Behind the kite"],["Who put the boat beside the box?","Ben’s sister","Ben’s friend","Ben’s father"]]},
{"grade":1,"id":"rainy-door","title":"Ready for the Rain","focus":"Connect clothes with their uses","lesson":["We wear boots when the ground is wet. An umbrella helps us stay dry.","Nagsusuot tayo ng bota kapag basa ang lupa. Tinutulungan tayo ng payong na manatiling tuyo."],"story":[["It is raining. Aya puts on her boots at the door.","Umuulan. Isinuot ni Aya ang bota niya sa may pinto."],["Aya opens an umbrella before she steps outside.","Binuksan ni Aya ang payong bago siya lumabas."]],"pairs":[["rain","ulan"],["boot","bota"],["door","pinto"],["coat","amerikana"],["cloud","ulap"],["puddle","namuong tubig"]],"questions":[["What did Aya open?","An umbrella","A window","A box"],["What happened before Aya went outside?","She opened an umbrella.","She hung her boots.","She put away her umbrella."],["Why would Aya wear boots?","The ground is wet.","The weather is hot.","She is going to bed."],["Which would keep rain off your head?","An umbrella","A pair of boots","A glass of milk"],["What is happening at the start of the story?","Rain is falling.","The sun is shining.","Aya is inside the school."]]},
{"grade":2,"id":"packing-lunch","title":"Pack a Lunch","focus":"Follow first, next, and last","lesson":["Sequence words show the order of actions. Use first, next, and last when you explain a routine.","Ipinapakita ng mga salitang una, sunod, at huli ang pagkakasunod-sunod ng mga gawain."],"story":[["First, Miko washed his hands. Next, he folded a napkin and put it in his lunch bag.","Una, naghugas ng kamay si Miko. Sunod, tinupi niya ang serbilyeta at inilagay ito sa kaniyang bag."],["Last, he put a banana beside his sandwich and closed the bag.","Huli, inilagay niya ang saging sa tabi ng sanwits at isinara ang bag."]],"pairs":[["wash","hugasan"],["fold","tupiin"],["close","isara"],["napkin","serbilyeta"],["lunch","tanghalian"],["banana","saging"]],"questions":[["What did Miko do first?","Wash his hands","Close the bag","Fold the napkin"],["Where was the banana?","Beside the sandwich","Under the napkin","On the table"],["What happened right after Miko washed his hands?","He folded a napkin.","He closed the bag.","He ate lunch."],["Which action was part of the last step?","Close the bag.","Wash the napkin.","Open the bag."],["Which story title best fits all three steps?","Getting Lunch Ready","A Trip to the Store","Food on the Ground"]]},
{"grade":2,"id":"household-jobs","title":"A Morning of Chores","focus":"Match action words with home routines","lesson":["Action words tell what someone does. People can sweep, wipe, and rinse as they work together.","Sinasabi ng mga pandiwa kung ano ang ginagawa ng tao. Maaaring magwalis, magpunas, at magbanlaw habang nagtutulungan."],"story":[["Nena wiped the dusty bench while her brother swept the porch.","Pinunasan ni Nena ang maalikabok na bangko habang nagwawalis ng balkonahe ang kapatid niya."],["Afterward, they rinsed the cloth and hung it to dry.","Pagkatapos, binanlawan nila ang basahan at isinampay ito para matuyo."]],"pairs":[["sweep","magwalis"],["wipe","punasan"],["rinse","banlawan"],["bench","bangko"],["porch","balkonahe"],["cloth","basahan"]],"questions":[["Who wiped the bench?","Nena","Her brother","Their neighbor"],["Why did they hang the cloth?","To dry it","To hide it","To fold it"],["Which part of the house did the brother sweep?","The porch","The bedroom","The kitchen"],["What did they do just before hanging the cloth?","They rinsed it.","They folded it.","They threw it away."],["Which word describes what Nena did to the bench?","Cleaned","Painted","Moved"]]},
{"grade":2,"id":"visitors-gate","title":"A Visitor at the Gate","focus":"Use polite phrases in a conversation","lesson":["A greeting starts a conversation. We can offer help with a polite question.","Nagsisimula ang usapan sa pagbati. Maaari tayong mag-alok ng tulong sa magalang na tanong."],"story":[["A visitor stopped at the gate. Lino smiled and said, “Good morning! May I help you?”","Huminto sa tarangkahan ang isang bisita. Ngumiti si Lino at nagsabi, “Magandang umaga po! Maaari ko po ba kayong tulungan?”"],["The visitor asked for directions. Lino pointed to the house with the blue gate.","Nagtanong ng direksiyon ang bisita. Itinuro ni Lino ang bahay na may asul na tarangkahan."]],"pairs":[["visitor","bisita"],["greet","bumati"],["gate","tarangkahan"],["point","ituro"],["smile","ngiti"],["direction","direksiyon"]],"questions":[["Which words did Lino use to greet the visitor?","Good morning!","That house is blue.","Please wait outside."],["What help did the visitor need?","Directions to a house","A glass of water","A place to sit"],["Which is a polite way to offer help?","May I help you?","Give me that.","Go away."],["Which clue helped the visitor find the house?","The gate was blue.","The roof was red.","The door was yellow."],["Why did Lino point?","To show the visitor where to go.","To ask the visitor to leave.","To tell the visitor his name."]]},
{"grade":3,"id":"spilled-juice","title":"The Spilled Juice","focus":"Find the cause and effect","lesson":["A cause tells why something happened. An effect tells what happened as a result.","Sinasabi ng sanhi kung bakit nangyari ang isang bagay. Sinasabi ng bunga kung ano ang nangyari dahil dito."],"story":[["Omar moved his elbow while drawing. He bumped the pitcher, and juice spilled across the table.","Gumalaw ang siko ni Omar habang gumuguhit. Natabig niya ang pitsel at kumalat ang katas sa mesa."],["He lifted his drawing before it got wet. His aunt handed him a dry towel to soak up the spill.","Itinaas niya ang guhit bago ito mabasa. Inabutan siya ng tiya ng tuyong tuwalya para masipsip ang natapon."]],"pairs":[["elbow","siko"],["spill","matapon"],["pitcher","pitsel"],["towel","tuwalya"],["cause","sanhi"],["effect","bunga"]],"questions":[["What caused the juice to spill?","Omar bumped the pitcher.","The paper got wet.","His aunt handed him a towel."],["What did Omar do to protect his drawing?","He lifted it.","He washed it.","He set the pitcher on it."],["Which event was an effect of the bump?","Juice spread across the table.","Omar began drawing.","His aunt poured the juice."],["What would be a sensible next step?","Use the towel to wipe up the juice.","Put the drawing in the spill.","Tip the pitcher farther."],["Which choice puts the story in order?","Bump the pitcher, lift the drawing, get a towel.","Get a towel, lift the drawing, bump the pitcher.","Lift the drawing, get a towel, start drawing."]]},
{"grade":3,"id":"lost-key","title":"The Missing Key","focus":"Use details to draw a conclusion","lesson":["A conclusion uses clues from the text. Look for details that support your idea.","Gumagamit ng mga pahiwatig sa teksto ang isang kongklusyon. Hanapin ang mga detalyeng sumusuporta sa iyong palagay."],"story":[["Mara looked for the key in her pocket, but it was empty. She remembered taking off her jacket on the bench.","Hinanap ni Mara ang susi sa bulsa niya, pero wala ito roon. Naalala niyang hinubad niya ang dyaket sa bangko."],["Under the bench, a small metal object flashed in the sunlight. Mara picked it up and opened the gate.","May maliit na bagay na metal na kuminang sa ilalim ng bangko. Pinulot ito ni Mara at binuksan ang tarangkahan."]],"pairs":[["key","susi"],["jacket","dyaket"],["pocket","bulsa"],["metal","metal"],["clue","pahiwatig"],["search","maghanap"]],"questions":[["What was the metal object most likely?","The missing key","A piece of cloth","A button from the jacket"],["Which detail best supports your conclusion?","Mara used it to open the gate.","The sun was shining.","Mara wore a jacket."],["Why did Mara check near the bench?","She remembered taking off her jacket there.","She planned to paint it.","She saw someone open the gate."],["Which detail describes where she found the object?","Under the bench.","In her jacket pocket.","Above the gate."],["Which action happened last?","Mara opened the gate.","Mara looked in her pocket.","Mara remembered the bench."]]},
{"grade":3,"id":"fix-a-kite","title":"The Kite Repair","focus":"Identify a problem and its solution","lesson":["A problem is a difficulty a character faces. A solution shows how the character solves it.","Ang suliranin ay ang hirap na kinakaharap ng tauhan. Ipinakikita ng solusyon kung paano niya ito nalutas."],"story":[["A tear opened in Isa’s kite. The paper flapped, and the kite could not rise.","Napunit ang saranggola ni Isa. Kumampay ang papel at hindi umangat ang saranggola."],["Isa covered the tear with a small patch of paper and tried again. This time, the kite rose above the fence.","Tinakpan ni Isa ang punit gamit ang maliit na piraso ng papel at sumubok muli. Umangat ang saranggola sa ibabaw ng bakod."]],"pairs":[["repair","ayusin"],["tear","punit"],["patch","pantapal"],["fence","bakod"],["problem","suliranin"],["solution","solusyon"]],"questions":[["What was Isa’s problem?","The paper kite tore.","The fence was broken.","The sky was cloudy."],["How did Isa solve the problem?","By patching the tear","By adding a longer tail","By flying inside the house"],["What happened when Isa first tried to fly the torn kite?","It could not rise.","It rose above the fence.","It landed in a tree."],["Which detail shows the repair worked?","The kite rose above the fence.","Isa found a piece of paper.","The paper on the kite flapped."],["Which title captures the change in the story?","Isa Makes the Kite Fly Again","Isa Builds a Fence","Isa Buys a New Kite"]]},
{"grade":4,"id":"pantry-labels","title":"Labels in the Pantry","focus":"Use context to understand new words","lesson":["A context clue is a nearby word or phrase that helps explain an unfamiliar word.","Ang pahiwatig sa konteksto ay salitang malapit sa salitang hindi pamilyar at tumutulong ipaliwanag ito."],"story":[["Nora found a jar marked fragile. Her uncle told her to carry it carefully because the glass could break.","May nakita si Nora na garapon na may markang marupok. Sinabi ng tiyuhin niya na dalhin ito nang maingat dahil maaaring mabasag ang salamin."],["She stored the jar on a low shelf. Its label faced forward so everyone could see the warning.","Inilagay niya ang garapon sa mababang estante. Iniharap niya ang etiketa para makita ng lahat ang babala."]],"pairs":[["fragile","marupok"],["label","etiketa"],["jar","garapon"],["warning","babala"],["shelf","estante"],["handle","hawakan"]],"questions":[["What does fragile mean in this story?","Easy to break","Difficult to read","Full of food"],["Which words best explain fragile?","The glass could break.","On a low shelf.","The label faced forward."],["Why did Nora face the label forward?","So others could read the warning.","So the label would fall off.","So the jar would look empty."],["Which is the safest way to move the jar?","Carry it carefully with both hands.","Throw it to a friend.","Roll it off the shelf."],["Which instruction has a similar meaning to handle with care?","Be gentle when you move it.","Put as much inside as possible.","Open it as quickly as you can."]]},
{"grade":4,"id":"quiet-corner","title":"A Quiet Reading Corner","focus":"Distinguish the main idea from details","lesson":["The main idea is what a passage is mostly about. Details tell more about that idea.","Ang pangunahing ideya ang kabuuang paksa ng talata. Ang mga detalye ay nagbibigay ng dagdag na impormasyon tungkol dito."],"story":[["Ari wanted a quiet place to read. She moved a chair beside the window and put her books in a basket.","Gusto ni Ari ng tahimik na lugar para magbasa. Inilipat niya ang upuan sa tabi ng bintana at inilagay ang mga aklat sa basket."],["A small lamp gave light in the evening. Her family agreed to keep the television quiet while she read.","Nagbigay ng liwanag ang maliit na lampara sa gabi. Nagkasundo ang pamilya na hinaan ang telebisyon habang nagbabasa siya."]],"pairs":[["corner","sulok"],["quiet","tahimik"],["lamp","lampara"],["basket","basket"],["detail","detalye"],["purpose","layunin"]],"questions":[["What is the passage mostly about?","Making a quiet reading space","Learning to repair a lamp","Choosing a television program"],["Which detail shows the family helped?","They agreed to lower the television volume.","Ari placed books in a basket.","The chair was beside the window."],["Why did Ari place a lamp in the corner?","To see the words in the evening.","To carry her books.","To make the television louder."],["Which detail is least important to making the corner quiet?","The basket held books.","The family lowered the television volume.","Ari wanted a quiet place to read."],["Which sentence is the best summary?","Ari and her family set up a usable reading space.","Ari used a basket to carry a lamp.","Ari watched television beside the window."]]},
{"grade":4,"id":"market-lists","title":"Two Market Lists","focus":"Compare two lists for a purpose","lesson":["To compare, look for a similarity. To contrast, look for a difference.","Sa paghahambing, hanapin ang pagkakatulad. Sa pagtatambis, hanapin ang pagkakaiba."],"story":[["Tess wrote a list for soup: squash, onion, and beans. Pao wrote a list for a sandwich: bread, onion, and tomato.","Nagsulat si Tess ng listahan para sa sopas: kalabasa, sibuyas, at patani. Gumawa si Pao ng listahan para sa sanwits: tinapay, sibuyas, at kamatis."],["At the market, they bought a bag of onions to share and used separate baskets for the remaining items.","Sa palengke, bumili sila ng isang supot ng sibuyas na paghahatian at gumamit ng magkahiwalay na basket para sa natitirang mga bilihin."]],"pairs":[["squash","kalabasa"],["onion","sibuyas"],["tomato","kamatis"],["compare","ihambing"],["similar","magkatulad"],["separate","magkahiwalay"]],"questions":[["What was on both lists?","Onion","Tomato","Squash"],["Why did they buy one bag of onions?","Both recipes needed onions.","Onions were the only thing left.","Neither recipe used onions."],["Which item did Tess need but Pao did not?","Beans","Bread","Tomato"],["Which list was the tomato on?","The sandwich list","Both lists","The soup list"],["Why was it useful to keep the remaining items separate?","Each basket could hold the ingredients for one recipe.","Only one person planned to cook.","All the other ingredients were the same."]]},
{"grade":5,"id":"reusable-containers","title":"The Container Test","focus":"Separate a factual observation from an opinion","lesson":["A fact can be checked with evidence. An opinion expresses a preference or judgment.","Mapatutunayan sa ebidensiya ang katotohanan. Ipinahahayag ng opinyon ang kagustuhan o palagay."],"story":[["Dan poured one cup of water into each of two containers. After ten minutes, water had leaked from the loose lid.","Nagsalin si Dan ng tig-iisang tasa ng tubig sa dalawang lalagyan. Pagkalipas ng sampung minuto, tumagas ang tubig mula sa maluwag na takip."],["He wrote that the sealed container stayed dry on the outside. His cousin said the blue one looked nicer.","Isinulat niya na nanatiling tuyo ang labas ng lalagyang nakasara nang mahigpit. Sinabi ng pinsan niya na mas maganda ang asul."]],"pairs":[["sealed","selyado"],["leak","tumagas"],["container","lalagyan"],["evidence","ebidensiya"],["opinion","opinyon"],["measure","sukatin"]],"questions":[["Which sentence is an opinion?","The blue one looked nicer.","Dan poured one cup into each container.","Water leaked from the loose lid."],["What evidence supports using the sealed container?","Its outside stayed dry during the test.","The cousin liked its color.","Dan used numbered cups."],["Why did Dan pour the same amount of water into both containers?","To compare them under the same conditions.","To make one container heavier.","To check which color was brighter."],["Which detail could another person check by repeating the test?","Whether water leaks after ten minutes.","Which container looks the nicest.","How Dan feels about the brand."],["Which claim goes beyond the evidence?","The sealed container will never leak.","Water leaked from the loose lid.","The sealed container stayed dry during the test."]]},
{"grade":5,"id":"family-meeting","title":"A Family Plan","focus":"Infer a speaker’s viewpoint from reasons","lesson":["A viewpoint is a person’s way of seeing an issue. Identify the reasons behind each suggestion.","Ang pananaw ay paraan ng pagtingin ng isang tao sa usapin. Tukuyin ang mga dahilan sa likod ng bawat mungkahi."],"story":[["Noel suggested doing chores on Saturday so everyone could work together. Liza wanted smaller jobs on weekdays because Saturday was busy.","Iminungkahi ni Noel na gawin ang mga gawain sa Sabado para makapagtulungan ang lahat. Gusto ni Liza ng mas maliliit na gawain sa mga araw na may pasok dahil abala ang Sabado."],["They agreed to do short jobs on weekdays and keep only the heaviest task for Saturday.","Nagkasundo silang gawin ang maiikling gawain sa mga araw na may pasok at itira sa Sabado ang pinakamabigat na trabaho."]],"pairs":[["suggest","imungkahi"],["viewpoint","pananaw"],["reason","dahilan"],["weekday","karaniwang araw"],["agree","magkasundo"],["choice","pagpipilian"]],"questions":[["Why did Liza prefer weekday chores?","Saturday was already busy.","She wanted everyone to stop helping.","She thought every job was heavy."],["Which decision used both viewpoints?","Do short jobs on weekdays and one heavy job on Saturday.","Move all jobs to Saturday.","Cancel chores during the week and on Saturday."],["What mattered most to Noel?","Having everyone work together.","Finishing every job alone.","Keeping all chores off the weekend."],["Why did the family keep only the heaviest task for Saturday?","It was the task most likely to benefit from everyone’s help.","It was the only job Liza knew how to do.","Saturday was the only day with small tasks."],["Which sentence best summarizes their agreement?","They balanced shared work with their weekend schedule.","They decided Noel would do all the chores.","They agreed that the schedule did not matter."]]},
{"grade":5,"id":"empty-chair","title":"A Seat Beside Me","focus":"Support an inference about character","lesson":["An inference connects details in the story with what you already know. Name the evidence that supports it.","Pinag-uugnay ng hinuha ang mga detalye ng kuwento at ang dati mong alam. Tukuyin ang ebidensiyang sumusuporta rito."],"story":[["Jess noticed their new neighbor’s child standing alone at the gathering. He moved his bag off the empty chair.","Napansin ni Jess na nakatayong mag-isa ang anak ng bagong kapitbahay sa pagtitipon. Inalis niya ang bag niya sa bakanteng upuan."],["He waved and asked, “Would you like to sit here?” Soon they were sharing a riddle.","Kumaway siya at nagtanong, “Gusto mo bang maupo rito?” Hindi nagtagal ay nagbabatuhan na sila ng bugtong."]],"pairs":[["neighbor","kapitbahay"],["gathering","pagtitipon"],["empty","bakante"],["invite","anyayahan"],["riddle","bugtong"],["inference","hinuha"]],"questions":[["What can you infer about Jess?","He wanted the new child to feel welcome.","He wanted to leave the gathering.","He disliked meeting new people."],["Which action best supports that inference?","He moved his bag and invited the child to sit.","He brought a bag to the gathering.","The neighbor’s child stood alone."],["What does the last sentence suggest about the two children?","They felt comfortable talking together.","They wanted to change seats.","They were waiting to leave."],["Which detail shows the new child might have felt left out?","The child stood alone at the gathering.","Jess had a bag.","An empty chair was nearby."],["Which theme fits the story?","A small invitation can help someone feel welcome.","A good riddle must be difficult.","New neighbors prefer to be on their own."]]},
{"grade":6,"id":"bill-notice","title":"A Notice on the Fridge","focus":"Evaluate the purpose and evidence of a message","lesson":["A notice often asks readers to do something. Evidence can explain why the request matters.","Kadalasang humihiling ng kilos sa mambabasa ang isang paunawa. Naipapaliwanag ng ebidensiya kung bakit mahalaga ang kahilingan."],"story":[["A note on the fridge said to unplug the fan before leaving. It listed three mornings when the fan had been left running in an empty room.","Sinasabi ng paalala sa pridyider na tanggalin sa saksakan ang bentilador bago umalis. Nakalista rito ang tatlong umagang naiwan itong umaandar sa silid na walang tao."],["Ria suggested adding the same reminder beside the door because people checked the fridge only at meals.","Iminungkahi ni Ria na maglagay ng parehong paalala sa tabi ng pinto dahil tuwing kumakain lamang tinitingnan ng mga tao ang pridyider."]],"pairs":[["notice","paunawa"],["unplug","tanggalin sa saksakan"],["reminder","paalala"],["justify","bigyang dahilan"],["habit","nakagawian"],["evidence","ebidensiya"]],"questions":[["What action does the writer want readers to take?","Unplug the fan before leaving.","Open the fridge before breakfast.","Write down the fan’s brand."],["Why might the door be a better place for the notice?","People can see the reminder when they are about to leave.","The door proves who used the fan.","The fridge is farther from the fan’s switch."],["Which statement from the note can be checked against a record?","The fan was left running on three mornings.","The fridge is the best place for every reminder.","Everyone will remember the new rule."],["How could the family check if moving the notice helps?","Compare how often the fan is left on before and after moving it.","Ask which fan color everyone likes.","Count how many people open the fridge at dinner."],["Which title best expresses the notice’s purpose?","Turn Off and Unplug the Fan Before You Leave","Which Fan Is the Newest?","How Often Do We Open the Fridge?"]]},
{"grade":6,"id":"repair-or-replace","title":"Repair or Replace?","focus":"Weigh two claims against their evidence","lesson":["A claim is a position someone wants you to accept. Good reasons connect directly to the facts given.","Ang pahayag ay posisyong nais ipatanggap ng isang tao. Direktang nauugnay sa mga katotohanang ibinigay ang mabuting dahilan."],"story":[["One hinge on an old cabinet had broken. Pia suggested replacing only that part because the wood and shelves were still strong.","Nasira ang isang bisagra sa lumang kabinet. Iminungkahi ni Pia na palitan lamang ang piyesang iyon dahil matibay pa ang kahoy at mga estante."],["Dan wanted a new cabinet because he liked the new color. The family checked repair prices before making a choice.","Gusto ni Dan ng bagong kabinet dahil gusto niya ang bagong kulay. Tiningnan ng pamilya ang halaga ng pagkukumpuni bago pumili."]],"pairs":[["hinge","bisagra"],["cabinet","kabinet"],["replace","palitan"],["claim","pahayag"],["durable","matibay"],["cost","gastos"]],"questions":[["Which detail supports repairing the cabinet?","Only one hinge was broken.","Dan liked another color.","The cabinet was old."],["Which information would help compare the two options?","The cost of repairing versus the price of a new cabinet","Pia’s favorite color","The day someone noticed the hinge"],["Which reason is a personal preference?","The new color looks better to Dan.","Only one hinge broke.","The shelves are still strong."],["Which new detail would make replacement a better option?","A carpenter finds the cabinet frame is badly damaged.","The broken hinge can be replaced quickly.","Repairing the hinge costs very little."],["What did the family do before making a choice?","Gathered information about repair costs.","Bought the cabinet Dan liked.","Threw away the old shelves."]]},
{"grade":6,"id":"community-message","title":"Check Before You Share","focus":"Compare a rumor with a reliable source","lesson":["Notice who wrote a message and whether it provides a source. Check unclear claims before repeating them.","Alamin kung sino ang sumulat ng mensahe at kung may binanggit itong sanggunian. Suriin ang malabong pahayag bago ito ipasa."],"story":[["A group chat said the street would be closed all week, but it gave no source. A dated barangay notice said workers would close one lane on Friday morning.","Sinabi sa group chat na sarado ang kalsada buong linggo, pero walang binanggit na sanggunian. Ayon sa paunawang may petsa mula sa barangay, isang lane lamang ang isasara sa Biyernes ng umaga."],["Em asked the barangay office to confirm the schedule. She shared the official notice and explained which part of the street would be affected.","Humingi si Em ng kumpirmasyon sa tanggapan ng barangay. Ibinahagi niya ang opisyal na paunawa at ipinaliwanag kung aling bahagi ng kalsada ang maaapektuhan."]],"pairs":[["rumor","alingasngas"],["source","sanggunian"],["confirm","kumpirmahin"],["schedule","iskedyul"],["official","opisyal"],["reliable","maaasahan"]],"questions":[["Why was the dated barangay notice stronger evidence?","It came from the office responsible and gave a specific schedule.","It appeared in a group chat first.","It claimed the whole street would close all week."],["How did Em help prevent confusion?","She confirmed the schedule and shared the official details.","She forwarded both claims with no explanation.","She waited until after the road reopened."],["What detail from the official notice corrects the group chat claim?","Only one lane is affected on Friday morning.","The entire street is closed every day.","Workers have no confirmed schedule."],["Which forwarding message would be most accurate?","One lane is closed Friday morning, according to the barangay notice.","The whole road is closed all week. Pass it on!","Ignore every road notice until next week."],["Which step should you do first when a message has no source?","Find a reliable source that can confirm the claim.","Forward it and ask friends to guess.","Add more details so it sounds complete."]]}
]
$units$::jsonb) with ordinality as item(unit,position);

create function private.is_home_learning_owner(p_owner uuid) returns boolean
language sql stable set search_path='' as $$
  select exists(select 1 from public.profiles where id=p_owner and role='parent')
$$;

-- A family's course is materialized once under its existing owner and grade.
-- Keep previous attempts, tutorial history and audit records when swapping the old path.
create function private.prepare_home_adventure(p_owner uuid,p_grade integer) returns private.adventure_paths
language plpgsql set search_path='' as $$
declare
  path private.adventure_paths;
  unit_row private.home_mission_units;
  unit jsonb;
  stage_id text;
  stages jsonb := '[]';
  steps jsonb;
  activity record;
  material uuid;
  story_id uuid;
  body jsonb;
  questions jsonb;
  answer_key jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended('home-adventure:'||p_owner::text||':'||p_grade::text,0));
  select * into path from private.adventure_paths where owner_id=p_owner and grade_level=p_grade;
  if path.definition#>>'{0,id}' like 'home-%' then return path; end if;

  for unit_row in select * from private.home_mission_units where grade_level=p_grade order by slot loop
    unit := unit_row.definition;
    stage_id := 'home-'||p_grade||'-'||(unit->>'id');
    steps := '[]';
    for activity in select * from (values
      ('lesson','read','Explore',1), ('story','read','Read',2), ('game','word-builder','Word Garden',3),
      ('game','matching','Match',4), ('quiz','read','Quiz',5)
    ) as activity(kind,mode,label,position) order by position loop
      material := md5(p_owner::text||'/'||stage_id||'/'||activity.kind)::uuid;
      if activity.kind='lesson' then
        body := jsonb_build_object('english',unit#>>'{lesson,0}','filipino',unit#>>'{lesson,1}');
      elsif activity.kind='story' then
        story_id := material;
        select jsonb_build_object('pages',jsonb_agg(jsonb_build_object('english',page->>0,'filipino',page->>1) order by i))
          into body from jsonb_array_elements(unit->'story') with ordinality as pages(page,i);
      elsif activity.kind='game' and activity.mode='word-builder' then
        select jsonb_build_object('pairs',jsonb_agg(jsonb_build_object('en',pair->>0,'fil',pair->>1) order by i))
          into body from jsonb_array_elements(unit->'pairs') with ordinality as pairs(pair,i);
      elsif activity.kind='quiz' then
        with prompts as (
          select i::integer as number, question->>0 as prompt, question-0 as choices
          from jsonb_array_elements(unit->'questions') with ordinality as original(question,i)
        ), options as (
          select number,prompt,choice,i,
            substr(md5(material::text||'/'||number||'/'||i),1,16) as option_id
          from prompts
          cross join lateral jsonb_array_elements_text(choices) with ordinality as entries(choice,i)
        ), grouped as (
          select number,prompt,max(option_id) filter(where i=1) as correct,
            jsonb_agg(jsonb_build_object('id',option_id,'text',choice) order by option_id) as options
          from options group by number,prompt
        )
        select jsonb_agg(jsonb_build_object('id','q'||number,'prompt',prompt,'options',options) order by number),
          jsonb_object_agg('q'||number,correct)
          into questions,answer_key from grouped;
        body := jsonb_build_object('questions',questions,'meaning_detective',jsonb_build_object(
          'story_id',story_id,'story_version',1,
          'skills',jsonb_build_object('q1',case when p_grade<=2 then 'detail' else 'inference' end,
                                      'q2',case when p_grade<=2 then 'detail' else 'evidence' end)));
      end if;

      if activity.mode<>'matching' then
        insert into public.learning_materials(id,owner_id,kind,title,grade_level,source_label,body,status)
          values(material,p_owner,activity.kind,(unit->>'title')||' · '||activity.label,p_grade,
            'LinguaKids home missions',body,'classroom')
          on conflict (id) do nothing;
        if activity.kind='quiz' then
          insert into private.material_answers(material_id,answers) values(material,answer_key) on conflict do nothing;
        end if;
      end if;
      steps := steps||jsonb_build_array(jsonb_build_object(
        'id',material::text||':1:'||activity.mode,'material_id',material,'material_version',1,
        'title',(unit->>'title')||' · '||case when activity.mode='matching' then 'Word Garden' else activity.label end,
        'kind',activity.kind)||case when activity.kind='game' then jsonb_build_object('mode',activity.mode) else '{}'::jsonb end);
    end loop;
    stages := stages||jsonb_build_array(jsonb_build_object(
      'id',stage_id,'title',unit->>'title','subtitle',unit->>'focus',
      'difficulty',(array['beginner','intermediate','advanced'])[unit_row.slot],'steps',steps));
  end loop;

  if jsonb_array_length(stages)<>3 then raise exception 'Home missions are not prepared for this grade'; end if;
  insert into private.adventure_paths(owner_id,grade_level,definition) values(p_owner,p_grade,stages)
    on conflict (owner_id,grade_level) do update
      set definition=excluded.definition,revision=private.adventure_paths.revision+1,updated_at=now()
    returning * into path;
  return path;
end $$;

revoke all on function private.is_home_learning_owner(uuid),private.prepare_home_adventure(uuid,integer)
  from public,anon,authenticated,service_role;

create or replace function private.adventure_path(p_owner uuid,p_grade integer) returns private.adventure_paths
language plpgsql security definer set search_path='' as $$
declare result private.adventure_paths; starter jsonb;
begin
  if private.is_home_learning_owner(p_owner) then
    return private.prepare_home_adventure(p_owner,p_grade);
  end if;
  select * into result from private.adventure_paths where owner_id=p_owner and grade_level=p_grade;
  if not found then
    starter:=private.adventure_grade_starter(p_owner,p_grade);
    if starter='[]'::jsonb then starter:=private.adventure_default(p_owner,p_grade);end if;
    insert into private.adventure_paths(owner_id,grade_level,definition) values(p_owner,p_grade,starter) on conflict do nothing;
    select * into result from private.adventure_paths where owner_id=p_owner and grade_level=p_grade;
  elsif result.revision=1 and result.definition='[]'::jsonb then
    starter:=private.adventure_grade_starter(p_owner,p_grade);
    if starter<>'[]'::jsonb then
      update private.adventure_paths set definition=starter,updated_at=now()
      where owner_id=p_owner and grade_level=p_grade and revision=1 and definition='[]'::jsonb;
      select * into result from private.adventure_paths where owner_id=p_owner and grade_level=p_grade;
    end if;
  end if;
  return result;
end $$;

create or replace function private.student_learning_state(p_token text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  v_child public.child_profiles:=private.resolve_child_session(p_token);
  home boolean:=private.is_home_learning_owner(v_child.adult_id);
  v_stars integer; v_done integer; v_vocab integer;
  materials jsonb; attempts jsonb; vocabulary jsonb;
begin
  if home then perform private.prepare_home_adventure(v_child.adult_id,v_child.grade_level); end if;
  select coalesce(jsonb_agg(to_jsonb(m)-'owner_id' order by m.kind,m.title),'[]'::jsonb)
    into materials from public.learning_materials m
    where m.grade_level=v_child.grade_level and (
      (not home and m.status='published') or
      (m.owner_id=v_child.adult_id and m.status='classroom' and (not home or m.source_label='LinguaKids home missions'))
    );
  select coalesce(sum(a.stars),0),count(distinct (a.material_id,a.material_version)),
         coalesce(jsonb_agg(to_jsonb(a) order by a.completed_at desc),'[]'::jsonb)
    into v_stars,v_done,attempts from public.learning_attempts a
    join public.learning_materials m on m.id=a.material_id
    where a.child_id=v_child.id and (not home or (m.owner_id=v_child.adult_id and m.source_label='LinguaKids home missions'));
  select count(*),coalesce(jsonb_agg(v.material_id),'[]'::jsonb) into v_vocab,vocabulary
    from public.saved_child_vocabulary v join public.learning_materials m on m.id=v.material_id
    where v.child_id=v_child.id and (not home or (m.owner_id=v_child.adult_id and m.source_label='LinguaKids home missions'));
  return jsonb_build_object(
    'child',to_jsonb(v_child)-'adult_id'-'created_at'-'updated_at'-'gender',
    'materials',materials,'attempts',attempts,'saved_vocabulary',vocabulary,
    'stars',v_stars,'completed',v_done,'home_curriculum',home,
    'badges',to_jsonb(array_remove(array[
      case when v_done>=1 then 'First steps' end,
      case when v_done>=5 then 'Learning explorer' end,
      case when v_stars>=15 then 'Star collector' end,
      case when v_vocab>=3 then 'Word collector' end],null)),
    'active_model',(select jsonb_build_object('name',name,'version',version) from public.model_versions where state='active' limit 1));
end $$;

create or replace function private.student_complete_material(p_token text,p_material_id uuid,p_version integer,p_submission_id uuid,p_answers jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare child public.child_profiles:=private.resolve_child_session(p_token);
begin
  if private.is_home_learning_owner(child.adult_id)
     or exists(select 1 from private.adventure_paths where owner_id=child.adult_id and grade_level=child.grade_level) then
    raise exception 'Open this activity through your guided adventure.' using errcode='42501';
  end if;
  return private.student_complete_material_legacy(p_token,p_material_id,p_version,p_submission_id,p_answers);
end $$;

create or replace function private.student_save_vocabulary(p_token text,p_material_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare child public.child_profiles:=private.resolve_child_session(p_token);
begin
  if private.is_home_learning_owner(child.adult_id) or not exists(
    select 1 from public.learning_materials where id=p_material_id and kind in ('dictionary','vocabulary')
    and grade_level=child.grade_level and (status='published' or (owner_id=child.adult_id and status='classroom'))
  ) then raise exception 'Vocabulary is unavailable' using errcode='42501'; end if;
  insert into public.saved_child_vocabulary(child_id,material_id) values(child.id,p_material_id) on conflict do nothing;
end $$;

create or replace function private.student_mission_rewards(p_token text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  child public.child_profiles:=private.resolve_child_session(p_token);
  state jsonb; badges jsonb; earned integer; assigned integer; milestones jsonb;
begin
  perform private.sync_mission_awards(child.id);
  if not private.is_home_learning_owner(child.adult_id) then
    return private.mission_reward_summary(child.id,private.mission_class_board(child.adult_id,child.grade_level,child.is_demo),true);
  end if;
  state:=private.adventure_state(child.id);
  select coalesce(jsonb_agg(jsonb_build_object('id',a.mission_id,'title',a.title,'difficulty',a.difficulty,
     'grade_level',a.grade_level,'awarded_at',a.awarded_at,'verification','verified') order by a.awarded_at,a.mission_id),'[]'),count(*)
    into badges,earned from private.mission_awards a
    where a.child_id=child.id and a.grade_level=child.grade_level and a.mission_id like 'home-%';
  assigned:=jsonb_array_length(state->'stages');
  select jsonb_agg(jsonb_build_object('id','missions-'||target,'target',target,'earned',earned>=target,
    'progress',least(earned,target)) order by target) into milestones from unnest(array[1,3]) target;
  return jsonb_build_object('grade_level',child.grade_level,'source','cloud_verified','assigned_missions',assigned,
    'completed_missions',earned,'earned_count',earned,'mission_badges',badges,'milestones',milestones);
end $$;

create policy home_materials_excluded_from_school_catalog on public.learning_materials
  as restrictive for select to authenticated using (source_label <> 'LinguaKids home missions');

CREATE OR REPLACE FUNCTION private.workspace_snapshot()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result jsonb; admin boolean:=private.is_active_administrator();
begin
  if private.current_account_role() is null then raise exception 'Active adult account required' using errcode='42501';end if;
  result:=private.workspace_snapshot_core();
  result:=result||jsonb_build_object(
    'favorites',coalesce((select jsonb_agg(material_id) from public.material_favorites where educator_id=auth.uid()),'[]'::jsonb),
    'reviews',coalesce((select jsonb_agg(to_jsonb(r) order by reviewed_at desc) from public.learning_material_reviews r
      join public.learning_materials m on m.id=r.material_id where admin or m.owner_id=auth.uid()),'[]'::jsonb),
    'model_evaluations',case when admin then coalesce((select jsonb_agg(to_jsonb(e)) from public.model_evaluations e),'[]'::jsonb) else '[]'::jsonb end,
    'model_activations',case when admin then coalesce((select jsonb_agg(to_jsonb(a) order by activated_at desc) from public.model_activations a),'[]'::jsonb) else '[]'::jsonb end);
  if admin then result:=jsonb_set(result,'{educators}',coalesce((select jsonb_agg(jsonb_build_object(
    'id',id,'name',name,'email',email,'role',role,'status',status,'grade_levels',grade_levels,'account_kind',account_kind,'teacher_approved_at',teacher_approved_at,'created_at',created_at))
    from public.profiles where role<>'parent' and exists (select 1 from auth.users u where u.id=profiles.id and u.deleted_at is null)),'[]'::jsonb));end if;
  if admin then
    result:=result||jsonb_build_object('materials',coalesce((select jsonb_agg(m) from jsonb_array_elements(result->'materials') m
      where m->>'source_label' is distinct from 'LinguaKids home missions'),'[]'::jsonb),
      'demo_students_hidden',(select count(*) from public.child_profiles where is_demo),
      'children',coalesce((select jsonb_agg(c) from jsonb_array_elements(result->'children') c join public.profiles owner on owner.id=(c->>'adult_id')::uuid where not coalesce((c->>'is_demo')::boolean,false) and owner.role<>'parent'),'[]'::jsonb),
      'attempts',coalesce((select jsonb_agg(a) from jsonb_array_elements(result->'attempts') a join public.child_profiles c on c.id=(a->>'child_id')::uuid join public.profiles owner on owner.id=c.adult_id where not c.is_demo and owner.role<>'parent'),'[]'::jsonb),
      'records',coalesce((select jsonb_agg(r) from jsonb_array_elements(result->'records') r join public.profiles p on p.id=(r->>'owner_id')::uuid where p.account_kind='teacher'),'[]'::jsonb));
  end if;
  return result;
end $function$;

-- A school administrator's normal catalog and classroom access excludes families.
create policy home_profiles_excluded_from_school on public.child_profiles as restrictive
  for select to authenticated using (not exists (
    select 1 from public.profiles p where p.id=child_profiles.adult_id and p.role='parent'
  ));

create policy family_learning_events_are_private on public.audit_logs as restrictive
  for select to authenticated using (
    action not in ('student_session_opened','student_material_completed') or not exists (
      select 1 from public.profiles p where p.id=audit_logs.actor_id and p.role='parent'
    )
  );

alter table public.learning_materials
  drop constraint quiz_number_required,
  add constraint quiz_number_required check (
    (kind='quiz' and source_label<>'LinguaKids home missions' and quiz_number is not null and quiz_number>0)
    or ((kind<>'quiz' or source_label='LinguaKids home missions') and quiz_number is null)
  ),
  add constraint home_materials_stay_private check (source_label<>'LinguaKids home missions' or status='classroom');

create or replace function private.assign_quiz_number() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.kind<>'quiz' or new.source_label='LinguaKids home missions' then
    new.quiz_number:=null;
    return new;
  end if;
  if tg_op='UPDATE' and old.kind='quiz' and old.grade_level=new.grade_level then
    new.quiz_number:=old.quiz_number;
    return new;
  end if;
  insert into private.quiz_number_counters(grade_level,last_number) values(new.grade_level,1)
    on conflict(grade_level) do update set last_number=private.quiz_number_counters.last_number+1
    returning last_number into new.quiz_number;
  return new;
end $$;

CREATE OR REPLACE FUNCTION private.open_child_session(p_child_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_child public.child_profiles; v_token text:=encode(extensions.gen_random_bytes(32),'hex');
begin
  select * into v_child from public.child_profiles where id=p_child_id and active for share;
  if private.current_account_role() is null or v_child.id is null or private.is_home_learning_owner(v_child.adult_id) or
    (v_child.adult_id<>auth.uid() and not private.is_active_administrator()) or not private.grade_allowed(v_child.grade_level) then
    raise exception 'An authorized adult must open this learning profile' using errcode='42501'; end if;
  insert into private.child_learning_sessions(child_id,token_hash)
  values(v_child.id,encode(extensions.digest(v_token,'sha256'),'hex'));
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,metadata)
  values(auth.uid(),'student_session_opened','child_profile',v_child.id,'{}');
  return jsonb_build_object('token',v_token,'child',to_jsonb(v_child)-'adult_id'-'created_at'-'updated_at'-'gender','expires_in',7200);
end $function$;

CREATE OR REPLACE FUNCTION private.save_child_profile(p_id uuid, p_data jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_id uuid:=coalesce(p_id,gen_random_uuid()); v_old public.child_profiles; v_gender text;
begin
  if private.current_account_role() is null then raise exception 'An authorized adult must create child profiles' using errcode='42501'; end if;
  if p_data-array['nickname','avatar_key','grade_level','learning_level','preferences','active','gender']<>'{}'::jsonb then
    raise exception 'Only nickname, preset avatar, grade, gender, learning level, and preferences are accepted'; end if;
  if p_id is not null then
    select * into v_old from public.child_profiles where id=p_id for update;
    if v_old.id is null or private.is_home_learning_owner(v_old.adult_id) or (v_old.adult_id<>auth.uid() and not private.is_active_administrator()) then
      raise exception 'This child profile belongs to another adult' using errcode='42501'; end if;
  end if;
  if not private.grade_allowed((p_data->>'grade_level')::integer) then raise exception 'This account can use only its assigned grade' using errcode='42501';end if;
  v_gender := case when p_data ? 'gender' then p_data->>'gender' else v_old.gender end;
  if v_gender is not null and v_gender not in ('male', 'female') then
    raise exception 'Choose Male, Female, or Not specified' using errcode='22023';
  end if;
  insert into public.child_profiles(id,adult_id,nickname,avatar_key,grade_level,learning_level,preferences,active,gender)
  values(v_id,coalesce(v_old.adult_id,auth.uid()),btrim(p_data->>'nickname'),p_data->>'avatar_key',
    (p_data->>'grade_level')::smallint,p_data->>'learning_level',coalesce(p_data->'preferences','{}'),coalesce((p_data->>'active')::boolean,true),v_gender)
  on conflict(id) do update set nickname=excluded.nickname,avatar_key=excluded.avatar_key,grade_level=excluded.grade_level,
    learning_level=excluded.learning_level,preferences=excluded.preferences,active=excluded.active,gender=excluded.gender,updated_at=now();
  if not coalesce((p_data->>'active')::boolean,true) then
    update private.child_learning_sessions set revoked_at=now() where child_id=v_id and revoked_at is null;
  end if;
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,metadata)
  values(auth.uid(),case when p_id is null then 'child_profile_created' else 'child_profile_updated' end,'child_profile',v_id,'{}');
  return v_id;
end $function$;

CREATE OR REPLACE FUNCTION private.learning_material_editor(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_m public.learning_materials; v_a jsonb;
begin
  select * into v_m from public.learning_materials where id=p_id;
  if private.current_account_role() is null or v_m.source_label='LinguaKids home missions' or (v_m.owner_id is distinct from auth.uid() and not private.is_active_administrator()) or not private.grade_allowed(v_m.grade_level) then
    raise exception 'Material owner or administrator required' using errcode='42501'; end if;
  select answers into v_a from private.material_answers where material_id=p_id;
  if v_m.kind='quiz' then
    v_m.body:=jsonb_build_object('questions',(select jsonb_agg(q||jsonb_build_object('correct_option_id',v_a->>(q->>'id')))
      from jsonb_array_elements(v_m.body->'questions') q));
  end if;
  return to_jsonb(v_m);
end $function$;

CREATE OR REPLACE FUNCTION private.save_learning_material_content(p_id uuid, p_data jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid:=auth.uid(); v_admin boolean:=private.is_active_administrator();
  v_id uuid:=coalesce(p_id,gen_random_uuid()); v_old public.learning_materials;
  v_body jsonb:=coalesce(p_data->'body','{}'); v_clean jsonb; v_answers jsonb:='{}';
  v_q jsonb; v_kind text:=p_data->>'kind'; v_status text:=coalesce(p_data->>'status','draft');
begin
  if private.current_account_role() is null then raise exception 'Active adult account required' using errcode='42501'; end if;
  if not private.grade_allowed((p_data->>'grade_level')::integer) then raise exception 'This account can use only its assigned grade' using errcode='42501';end if;
  if p_id is not null then
    select * into v_old from public.learning_materials where id=p_id for update;
    if v_old.id is null or v_old.source_label='LinguaKids home missions' or (v_old.owner_id is distinct from v_uid and not v_admin) then
      raise exception 'You can edit only your own materials' using errcode='42501'; end if;
    if v_old.status='published' and not v_admin then raise exception 'Published resources are read-only for educators' using errcode='42501'; end if;
  end if;
  if not v_admin and v_status='published' then raise exception 'Administrator review is required before public publication' using errcode='42501'; end if;
  if pg_column_size(v_body)>150000 then raise exception 'Learning content is too large'; end if;
  if v_kind='quiz' then
    if jsonb_typeof(v_body->'questions') is distinct from 'array' or jsonb_array_length(v_body->'questions') not between 1 and 50 then
      raise exception 'A quiz needs 1 to 50 questions'; end if;
    v_clean:='[]';
    for v_q in select value from jsonb_array_elements(v_body->'questions') loop
      perform (v_q->>'id')::uuid;
      if length(btrim(coalesce(v_q->>'prompt','')))=0 or jsonb_typeof(v_q->'options') is distinct from 'array'
        or jsonb_array_length(v_q->'options') not between 2 and 4 then raise exception 'Each question needs a prompt and 2 to 4 options'; end if;
      if not exists(select 1 from jsonb_array_elements(v_q->'options') o where o->>'id'=v_q->>'correct_option_id') then
        raise exception 'A correct option is required'; end if;
      v_answers:=v_answers||jsonb_build_object(v_q->>'id',v_q->>'correct_option_id');
      v_clean:=v_clean||jsonb_build_array(v_q-'correct_option_id');
    end loop;
    v_body:=jsonb_build_object('questions',v_clean);
  elsif v_kind in ('dictionary','vocabulary','game') then
    if jsonb_typeof(v_body->'pairs') is distinct from 'array' or jsonb_array_length(v_body->'pairs') not between 1 and 100 then
      raise exception 'Add between 1 and 100 English–Filipino word pairs'; end if;
    if exists(select 1 from jsonb_array_elements(v_body->'pairs') p where length(btrim(coalesce(p->>'en','')))=0 or length(btrim(coalesce(p->>'fil','')))=0) then
      raise exception 'Every pair needs an English and Filipino word'; end if;
  elsif v_kind='story' then
    if jsonb_typeof(v_body->'pages') is distinct from 'array' or jsonb_array_length(v_body->'pages') not between 1 and 30 then raise exception 'Add 1 to 30 story pages'; end if;
  elsif v_kind='lesson' then
    if length(btrim(coalesce(v_body->>'english','')||coalesce(v_body->>'filipino','')))=0 then raise exception 'Add lesson content'; end if;
  else raise exception 'Unsupported learning material'; end if;
  if v_old.id is null then
    insert into public.learning_materials(id,owner_id,kind,title,grade_level,learning_level,summary,body,status)
    values(v_id,v_uid,v_kind,btrim(p_data->>'title'),(p_data->>'grade_level')::smallint,
      coalesce(p_data->>'learning_level','beginner'),coalesce(p_data->>'summary',''),v_body,v_status);
  else
    update public.learning_materials set kind=v_kind,title=btrim(p_data->>'title'),
      grade_level=(p_data->>'grade_level')::smallint,learning_level=coalesce(p_data->>'learning_level','beginner'),
      summary=coalesce(p_data->>'summary',''),body=v_body,status=v_status,version=version+1,updated_at=now()
      where id=v_id;
  end if;
  insert into private.material_answers(material_id,answers) values(v_id,v_answers)
    on conflict(material_id) do update set answers=excluded.answers;
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,metadata)
  values(v_uid,'learning_material_saved','learning_material',v_id,jsonb_build_object('kind',v_kind,'status',v_status));
  return v_id;
end $function$;

notify pgrst,'reload schema';
