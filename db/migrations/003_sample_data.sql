-- SAMPLE DATA ONLY. Nothing here is clinical guidance, a real product, price, rate or business.
set local search_path to parenting;

-- One practical planning note per pregnancy week. No medical claims.
insert into content (slug, stage, from_point, to_point, topic, title, summary, body, author, reviewer, reviewed_on, sources, suggested_task, status, published)
select 'week-' || w, 'pregnancy', w, w, 'planning',
       'Week ' || w || ': ' || lower(t.task),
       'A small practical step for week ' || w || '.',
       'This week''s planning step: ' || lower(t.task) || '. Keep it small. Write down what you decide so both of you can find it later. Bring any health questions to your own care team.',
       'Little Dream team', 'Sample reviewer (not a clinician)', date '2026-12-01',
       'Sample content for testing. Not reviewed medical guidance.', t.task, 'published', '{}'
from unnest(array[
  'Start a shared notes list','Choose how you want to keep appointments','Talk about who you will tell first','Write down your questions',
  'List what you already own','Look at your monthly budget','Ask about leave at work','Plan two easy dinners',
  'Sort one drawer for baby things','Talk about names','Check your home internet and phone plans','Ask a friend what they actually used',
  'Make a short wish list','Measure the space for a crib','Decide who handles which chores','Look into childbirth classes',
  'Read your car manual about child seats','Research car seat types','Plan time together','Draft a care plan for pets or siblings',
  'Set up a list of important contacts','Choose a pediatric practice to meet','Wash a first load of baby clothes','Assemble furniture early',
  'Plan who to call and when','Pack a comfort list','Practice the route to your birth place','Have the car seat ready',
  'Stock simple freezer meals','Charge spare batteries and cables','Pack your bags','Confirm help for the first week',
  'Set visiting rules together','Prepare a quiet corner to feed and rest','Check your contact list','Rest where you can','Review your plan together'
]) with ordinality as t(task, n)
cross join lateral (select (t.n + 3)::int as w) x;

insert into content (slug, stage, from_point, to_point, topic, format, perspective, title, summary, body, author, reviewer, reviewed_on, sources, suggested_task, status, published) values
('crib-setup-basics','pregnancy',24,40,'home','checklist','all','Getting the crib area ready','General preparation before the baby arrives.',
 E'Read the instructions that came with your crib and mattress.\nCheck the manufacturer''s recall page.\nKeep cords and blinds out of reach.\nAsk your care team about safe sleep before the birth.','Little Dream team','Sample reviewer (not a clinician)','2026-12-01','Sample content for testing.','Set up the crib area','published','{}'),
('car-seat-prep','pregnancy',28,40,'home','tutorial','all','Car seat preparation','General steps. Your seat and car manuals come first.',
 E'Read both manuals.\nPractise buckling before the due date.\nLook for a certified car seat technician near you.','Little Dream team','Sample reviewer (not a clinician)','2026-12-01','Sample content for testing. Not model-specific installation instructions.','Practise with the car seat','published','{}'),
('partner-first-weeks','pregnancy',30,40,'partner wellbeing','guide','dad','Partners: your first two weeks','Concrete jobs you can own without being asked.',
 E'Own meals, laundry and the visitor calendar.\nTake one stretch of the night.\nSay out loud when you are tired or worried, and tell someone who can help.','Little Dream team','Sample reviewer (not a clinician)','2026-12-01','Sample content for testing.','Pick the jobs you will own','published','{}'),
('birth-questions','pregnancy',26,40,'birth preparation','qa','all','Common question: what should we ask about birth day?','A starter list for your own care team.',
 E'Who do we call first?\nWhere do we park and which door do we use?\nWho can be with us?','Little Dream team','Sample reviewer (not a clinician)','2026-12-01','Sample content for testing.','Write your birth day questions','published','{}'),
('baby-0-5','child',0,5,'development','guide','all','The first months: notice and respond','Everyday ways to connect in the first months.',
 E'Talk through what you are doing.\nTake turns holding and settling.\nWrite down questions for the next visit.','Little Dream team','Sample reviewer (not a clinician)','2026-12-01','Sample content for testing.','Write one question for the next visit','published','{}'),
('baby-6-11','child',6,11,'development','guide','all','Six to eleven months: a moving explorer','Get down to floor level and look around.',
 E'Move small objects and cords out of reach.\nPlay simple give and take games.\nRead the same short book often.','Little Dream team','Sample reviewer (not a clinician)','2026-12-01','Sample content for testing.','Do a floor level safety walk','published','{}'),
('toddler-12-23','child',12,23,'hands-on parenting','guide','all','One year olds: choices and routines','Small choices make busy days easier.',
 E'Offer two options you are happy with.\nKeep a predictable bedtime order.\nName feelings as you see them.','Little Dream team','Sample reviewer (not a clinician)','2026-12-01','Sample content for testing.','Agree a bedtime order','published','{}'),
('toddler-24-35','child',24,35,'hands-on parenting','guide','all','Two year olds: helping hands','Let them join ordinary jobs.',
 E'Give one step at a time.\nExpect mess and allow extra time.\nPraise the trying.','Little Dream team','Sample reviewer (not a clinician)','2026-12-01','Sample content for testing.','Pick one job to share with your child','published','{}'),
('preschool-36-47','child',36,47,'preschool','guide','all','Three year olds: talk and pretend','Follow their story and add one detail.',
 E'Ask open questions.\nKeep a box of dress-up things.\nVisit the library together.','Little Dream team','Sample reviewer (not a clinician)','2026-12-01','Sample content for testing.','Plan a library visit','published','{}'),
('preschool-48-59','child',48,59,'preschool','guide','all','Four year olds: getting ready for more','Practise independence without rushing.',
 E'Practise dressing and tidying.\nTalk about new places before you visit.\nKeep reading aloud.','Little Dream team','Sample reviewer (not a clinician)','2026-12-01','Sample content for testing.','Practise one self-care skill','published','{}');

update content set published = jsonb_build_object(
  'title', title, 'summary', summary, 'body', body, 'author', author, 'reviewer', reviewer,
  'reviewed_on', reviewed_on, 'sources', sources, 'topic', topic, 'format', format, 'perspective', perspective,
  'stage', stage, 'from_point', from_point, 'to_point', to_point, 'suggested_task', suggested_task, 'revision', revision)
where status = 'published';

insert into schedule_items (key, kind, stage, from_point, to_point, label, detail, version, source, reviewer) values
('sample-vax-preg-a','vaccine','pregnancy',27,36,'Sample vaccine A (pregnancy)','Placeholder used to test reminders. It is not a real recommendation.','sample-1','Fictitious test schedule','Sample reviewer'),
('sample-vax-child-b1','vaccine','child',2,3,'Sample vaccine B, dose 1','Placeholder used to test reminders. It is not a real recommendation.','sample-1','Fictitious test schedule','Sample reviewer'),
('sample-vax-child-b2','vaccine','child',4,5,'Sample vaccine B, dose 2','Placeholder used to test reminders. It is not a real recommendation.','sample-1','Fictitious test schedule','Sample reviewer'),
('sample-vax-child-c1','vaccine','child',12,15,'Sample vaccine C, dose 1','Placeholder used to test reminders. It is not a real recommendation.','sample-1','Fictitious test schedule','Sample reviewer'),
('sample-vax-child-d1','vaccine','child',48,59,'Sample vaccine D, dose 1','Placeholder used to test reminders. It is not a real recommendation.','sample-1','Fictitious test schedule','Sample reviewer'),
('sample-ms-head','milestone','child',0,5,'Turns toward your voice','Sample educational milestone. Children develop at their own pace.','sample-1','Fictitious test content','Sample reviewer'),
('sample-ms-sit','milestone','child',6,11,'Sits and reaches for toys','Sample educational milestone. Children develop at their own pace.','sample-1','Fictitious test content','Sample reviewer'),
('sample-ms-words','milestone','child',12,23,'Uses a few words or signs','Sample educational milestone. Children develop at their own pace.','sample-1','Fictitious test content','Sample reviewer'),
('sample-ms-pretend','milestone','child',24,35,'Joins in pretend play','Sample educational milestone. Children develop at their own pace.','sample-1','Fictitious test content','Sample reviewer'),
('sample-ms-story','milestone','child',36,59,'Tells a short story','Sample educational milestone. Children develop at their own pace.','sample-1','Fictitious test content','Sample reviewer');

insert into products (slug, name, description, category, custom_max_len, return_terms, delivery_note) values
('cloud-pregnancy-pillow','Cloud pregnancy pillow','A full-length support pillow with a removable cover.','Pregnancy',0,'30 days, unused with tags. Sample terms.','Sample estimate: 3 to 7 business days.'),
('soft-nursing-gown','Soft nursing gown','Button front gown in brushed cotton.','Pregnancy',0,'30 days, unworn. Sample terms.','Sample estimate: 3 to 7 business days.'),
('little-star-costume','Little star photo costume','Padded star suit for photo days. Sold, not rented.','Photoshoot costumes',0,'14 days, unworn. Sample terms.','Sample estimate: 4 to 8 business days.'),
('family-match-set','Matching family tee set','One adult and one child tee for photo days.','Photoshoot costumes',0,'14 days, unworn. Sample terms.','Sample estimate: 4 to 8 business days.'),
('wooden-stacking-rings','Wooden stacking rings','Five smooth rings on a rocking base.','Toys',0,'30 days, unused. Sample terms.','Sample estimate: 3 to 7 business days.'),
('name-blanket','Name keepsake blanket','Knit blanket with an embroidered name.','Gifts',12,'Personalised items cannot be returned unless faulty. Sample terms.','Sample estimate: 7 to 12 business days.'),
('toddler-overalls','Toddler canvas overalls','Adjustable straps and a deep front pocket.','Children clothing',0,'30 days, unworn with tags. Sample terms.','Sample estimate: 3 to 7 business days.');

insert into variants (product_id, sku, label, price_cents, cost_cents, on_hand, low_stock_at)
select p.id, v.sku, v.label, v.price, v.cost, v.stock, 2 from products p join (values
  ('cloud-pregnancy-pillow','PIL-GRY','Grey cover',5900,2600,12),
  ('cloud-pregnancy-pillow','PIL-SGE','Sage cover',5900,2600,8),
  ('soft-nursing-gown','GWN-S','Small',3800,1500,6),
  ('soft-nursing-gown','GWN-M','Medium',3800,1500,9),
  ('soft-nursing-gown','GWN-L','Large',3800,1500,0),
  ('little-star-costume','STR-03','0 to 3 months',2900,1100,4),
  ('little-star-costume','STR-36','3 to 6 months',2900,1100,1),
  ('family-match-set','FAM-SM','Adult S + child 2T',3400,1400,7),
  ('family-match-set','FAM-ML','Adult L + child 4T',3400,1400,5),
  ('wooden-stacking-rings','RNG-1','One size',2200,800,20),
  ('name-blanket','BLK-CRM','Cream',4600,1900,15),
  ('toddler-overalls','OVR-2T','2T',3200,1300,10),
  ('toddler-overalls','OVR-3T','3T',3200,1300,3)
) as v(slug, sku, label, price, cost, stock) on v.slug = p.slug;

insert into stock_ledger (variant_id, delta, reason, ref) select id, on_hand, 'opening_balance', 'sample' from variants where on_hand > 0;

insert into discounts (code, percent, min_subtotal_cents, expires_on) values ('WELCOME10', 10, 3000, null);

-- Test rates for simulated checkout. Real tax and shipping tables need owner approval.
insert into destinations (state, tax_bps, standard_cents, express_cents) values
('CA',725,700,1800),('NY',400,700,1800),('TX',625,700,1800),('WA',650,800,1900),('IL',625,700,1800),('FL',600,700,1800);

insert into templates (id, name, event_type, price_cents, theme) values
('shower-meadow','Meadow','Baby shower',0,'meadow'),
('reveal-sky','Open sky','Gender reveal',0,'sky'),
('birthday-confetti','Confetti','Birthday',0,'confetti'),
('family-simple','Simple gathering','Family event',0,'simple'),
('shower-linen','Linen letterpress','Baby shower',900,'linen'),
('birthday-night','Starry night','Birthday',1200,'night');

insert into providers (name, category, city, description, phone, email, website, offer, offer_code, offer_expires, verified_on) values
('Sample Lens Studio','photographer','Austin','Sample listing for testing. Not a real business.','+1-512-555-0142','hello@example.com','https://example.com','10 percent off a family session','LITTLE10','2027-06-30','2026-12-01'),
('Sample Balloon Room','decorator','Austin','Sample listing for testing. Not a real business.','+1-512-555-0188','party@example.com','https://example.com','Free table styling with any arch','ARCHPLUS','2026-11-30','2026-11-01'),
('Sample Day Planners','event_manager','Seattle','Sample listing for testing. Not a real business.','+1-206-555-0117','plan@example.com','https://example.com',null,null,null,'2026-12-01');
