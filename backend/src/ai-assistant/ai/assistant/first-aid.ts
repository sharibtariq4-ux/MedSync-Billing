// API › AI assistant › ai · helper · used by: all portals (MedBot)
/**
 * MedSync's first-aid and minor-illness guide for MedBot: 25 first-aid topics (FA-001 to FA-025)
 * and 25 common minor illnesses (MI-001 to MI-025), from the practice's own chatbot data files
 * ("Medical_Chatbot_Data_Part1_First_Aid" and "Part2_Minor_Illnesses"). Kept word for word.
 * General information only: no diagnosis, and no prescription doses.
 *
 * Used three ways:
 * - npm run knowledge:import -- firstaid saves it for MedBot's search (KnowledgeArticle).
 * - In an emergency, "while you wait for help" steps come straight from here, so they never
 *   wait for the database.
 * - GET /api/v1/first-aid serves it to the public /first-aid page that answers link to.
 */

export type FirstAidSeverity = "EMERGENCY" | "URGENT" | "DEPENDS" | "SELF-CARE";

export type FirstAidTopic = {
  id: string;
  group: "FIRST_AID" | "MINOR_ILLNESS";
  title: string;
  category: string;
  severity: FirstAidSeverity;
  /** Words people use for it. */
  keywords: string[];
  summary: string;
  callEmergencyIf: string[];
  seeDoctorIf: string[];
  whatToDo: string[];
  doNot: string[];
};

/** The data's own safety rules (Section A). MedBot follows them; Claude also gets them in its prompt. */
export const FIRST_AID_RULES: Array<{ id: string; title: string; text: string }> = [
  {
    id: "POLICY",
    title: "Chatbot safety rules",
    text: "This bot gives general first-aid information only. It is not a doctor and does not diagnose or prescribe. If ANY red-flag sign is present, the first reply must tell the user to call emergency services now (999 UK, 112 EU, 911 US/Canada) before giving any other advice. Never recommend prescription-only medicines, doses of prescription medicines, or changes to someone's prescribed treatment. For over-the-counter medicines, tell the user to follow the dose on the packet label or ask a pharmacist. Do not invent doses, especially for children, pregnant people, or older adults. If the user is a child, pregnant, elderly, has a long-term condition, or symptoms are getting worse, advise contacting a doctor, pharmacist, or a non-emergency health line (e.g. NHS 111 in the UK). If the user mentions suicide or self-harm, respond with care and give crisis contacts (e.g. 999 or Samaritans 116 123 in the UK, 988 in the US). Do not continue with first-aid content until safety is addressed. If unsure how serious something is, treat it as serious and escalate."
  },
  {
    id: "RED-FLAGS",
    title: "Red flags: call emergency services",
    text: "Call emergency services immediately if: Not breathing, or breathing abnormally (gasping); Unconscious or cannot be woken; Chest pain or pressure, especially spreading to arm, jaw, neck or back; Signs of stroke: face drooping, arm weakness, slurred speech; Severe difficulty breathing, choking, or lips/face turning blue or grey; Severe bleeding that will not stop with firm pressure; Swelling of face, lips, tongue or throat after an allergen (anaphylaxis); Seizure lasting more than 5 minutes, or a first-ever seizure; Major burns, burns to face/hands/genitals, or electrical/chemical burns; Head injury with vomiting, confusion, drowsiness, or loss of consciousness; Suspected poisoning or overdose; Sudden severe headache ('worst ever'), or stiff neck with fever and rash; Suicidal thoughts or intent to self-harm."
  }
];

export const FIRST_AID: FirstAidTopic[] = [
  {
    id: "FA-001",
    group: "FIRST_AID",
    title: "Adult CPR (cardiac arrest)",
    category: "Emergency",
    severity: "EMERGENCY",
    keywords: [
      "CPR",
      "not breathing",
      "collapsed",
      "cardiac arrest",
      "unresponsive",
      "heart stopped"
    ],
    summary: "When an adult is unresponsive and not breathing normally, start CPR and get a defibrillator (AED).",
    callEmergencyIf: [
      "Always. Call emergency services immediately and put the phone on speaker."
    ],
    seeDoctorIf: [],
    whatToDo: [
      "Check for danger, then check response: shout and tap the shoulders.",
      "Open the airway (tilt head back, lift chin) and check breathing for no more than 10 seconds.",
      "If not breathing normally, call emergency services and send someone for an AED.",
      "Place the heel of one hand in the centre of the chest, other hand on top, arms straight.",
      "Push hard and fast: 5-6 cm deep, 100-120 compressions per minute. Let the chest rise fully.",
      "If trained and willing, give 2 rescue breaths after every 30 compressions; otherwise continue hands-only CPR.",
      "Switch on the AED as soon as it arrives and follow its spoken instructions.",
      "Continue until help takes over, the person starts breathing normally, or you are too exhausted."
    ],
    doNot: [
      "Do not stop compressions for long pauses.",
      "Do not wait to see if they recover before calling for help."
    ]
  },
  {
    id: "FA-002",
    group: "FIRST_AID",
    title: "Choking (adult and child over 1 year)",
    category: "Emergency",
    severity: "EMERGENCY",
    keywords: [
      "choking",
      "can't breathe",
      "food stuck",
      "airway blocked"
    ],
    summary: "If the person can cough, encourage coughing. If they cannot cough, speak or breathe, use back blows and abdominal thrusts.",
    callEmergencyIf: [
      "The blockage does not clear after back blows and abdominal thrusts.",
      "The person becomes unconscious.",
      "Abdominal thrusts were used (they should be checked by a doctor)."
    ],
    seeDoctorIf: [],
    whatToDo: [
      "Ask 'Are you choking?' If they can cough, encourage them to keep coughing.",
      "If coughing fails: lean them forward and give up to 5 sharp back blows between the shoulder blades with the heel of your hand.",
      "Check the mouth; remove any obvious object.",
      "If still blocked: stand behind, place a fist above the navel, grab it with the other hand and pull sharply inwards and upwards up to 5 times.",
      "Repeat back blows and abdominal thrusts.",
      "If they become unconscious, call emergency services and start CPR."
    ],
    doNot: [
      "Do not do blind finger sweeps in the mouth.",
      "Do not use abdominal thrusts on babies under 1 year or on pregnant women (use chest thrusts instead)."
    ]
  },
  {
    id: "FA-003",
    group: "FIRST_AID",
    title: "Severe bleeding",
    category: "Emergency",
    severity: "EMERGENCY",
    keywords: [
      "heavy bleeding",
      "deep cut",
      "blood loss",
      "wound spurting"
    ],
    summary: "Apply firm, direct pressure to the wound and call emergency services.",
    callEmergencyIf: [
      "Bleeding is heavy, spurting, or does not stop after 10 minutes of firm pressure.",
      "Signs of shock: pale, cold, clammy skin, fast breathing, confusion."
    ],
    seeDoctorIf: [],
    whatToDo: [
      "Wear gloves if available.",
      "Press firmly on the wound with a clean pad or cloth.",
      "Keep pressure on continuously; if blood soaks through, add another pad on top.",
      "Bandage firmly over the pad, not so tight it stops circulation.",
      "Lay the person down and keep them warm if they show signs of shock."
    ],
    doNot: [
      "Do not remove objects embedded in the wound; press around them.",
      "Do not keep lifting the pad to check the wound."
    ]
  },
  {
    id: "FA-004",
    group: "FIRST_AID",
    title: "Minor cuts and grazes",
    category: "Minor injury",
    severity: "SELF-CARE",
    keywords: [
      "small cut",
      "graze",
      "scrape",
      "paper cut"
    ],
    summary: "Clean the wound, stop the bleeding with gentle pressure, and cover it.",
    callEmergencyIf: [],
    seeDoctorIf: [
      "The cut is deep, gaping, or longer than about 1 cm on the face.",
      "Dirt cannot be removed.",
      "Signs of infection: increasing redness, swelling, warmth, pus, fever.",
      "The person's tetanus vaccination is not up to date and the wound is dirty."
    ],
    whatToDo: [
      "Wash your hands.",
      "Rinse the wound under clean running water.",
      "Press gently with a clean cloth until bleeding stops.",
      "Pat dry and cover with a plaster or sterile dressing.",
      "Change the dressing daily or if it gets wet or dirty."
    ],
    doNot: [
      "Do not use cotton wool directly on the wound (fibres stick)."
    ]
  },
  {
    id: "FA-005",
    group: "FIRST_AID",
    title: "Burns and scalds",
    category: "Minor injury / Emergency",
    severity: "DEPENDS",
    keywords: [
      "burn",
      "scald",
      "hot water",
      "fire",
      "blister"
    ],
    summary: "Cool the burn under cool running water for 20 minutes, then cover loosely with cling film or a clean non-fluffy dressing.",
    callEmergencyIf: [
      "The burn is large (bigger than the person's hand), deep, white or charred.",
      "Burns to the face, hands, feet, genitals, or across a joint.",
      "Electrical or chemical burns.",
      "The person is a baby, young child, elderly, or breathing in smoke."
    ],
    seeDoctorIf: [],
    whatToDo: [
      "Stop the burning: move away from the heat source.",
      "Cool the area under cool (not ice-cold) running water for 20 minutes.",
      "Remove jewellery or clothing near the burn unless stuck to the skin.",
      "Cover loosely with cling film (lengthways, not wrapped tightly) or a clean plastic bag.",
      "For pain, a standard over-the-counter painkiller can be used following the packet label."
    ],
    doNot: [
      "Do not use ice, butter, toothpaste or creams.",
      "Do not burst blisters.",
      "Do not remove clothing stuck to the burn."
    ]
  },
  {
    id: "FA-006",
    group: "FIRST_AID",
    title: "Nosebleed",
    category: "Minor injury",
    severity: "SELF-CARE",
    keywords: [
      "nose bleeding",
      "nosebleed",
      "epistaxis"
    ],
    summary: "Sit up, lean forward, and pinch the soft part of the nose for 10-15 minutes.",
    callEmergencyIf: [
      "Bleeding is very heavy or lasts more than 30 minutes.",
      "It follows a head injury.",
      "The person feels faint or has trouble breathing."
    ],
    seeDoctorIf: [],
    whatToDo: [
      "Sit down and lean forward (not back).",
      "Pinch the soft part of the nose just above the nostrils for 10-15 minutes without letting go.",
      "Breathe through the mouth.",
      "Afterwards, avoid blowing or picking the nose for 24 hours."
    ],
    doNot: [
      "Do not tilt the head back (blood can be swallowed or inhaled)."
    ]
  },
  {
    id: "FA-007",
    group: "FIRST_AID",
    title: "Sprains and strains",
    category: "Minor injury",
    severity: "SELF-CARE",
    keywords: [
      "twisted ankle",
      "sprain",
      "strain",
      "pulled muscle"
    ],
    summary: "Rest, ice wrapped in a cloth, gentle compression, and elevation for the first 48 hours.",
    callEmergencyIf: [],
    seeDoctorIf: [
      "The person cannot put any weight on it.",
      "The limb looks deformed, numb, or cold.",
      "It is not improving after a few days."
    ],
    whatToDo: [
      "Rest: stop the activity and avoid putting weight on it.",
      "Ice: apply an ice pack wrapped in a towel for up to 20 minutes every 2-3 hours.",
      "Compression: use a bandage that is snug but not tight.",
      "Elevation: raise the injury above heart level when possible."
    ],
    doNot: [
      "Do not put ice directly on the skin.",
      "Do not massage or apply heat in the first 48 hours."
    ]
  },
  {
    id: "FA-008",
    group: "FIRST_AID",
    title: "Suspected broken bone (fracture)",
    category: "Injury",
    severity: "URGENT",
    keywords: [
      "broken bone",
      "fracture",
      "deformed limb",
      "bone sticking out"
    ],
    summary: "Keep the injured part still and get medical help.",
    callEmergencyIf: [
      "Bone is visible through the skin.",
      "Suspected neck, back, hip or thigh fracture.",
      "Heavy bleeding or the limb is cold, blue, or numb."
    ],
    seeDoctorIf: [],
    whatToDo: [
      "Tell the person to keep still.",
      "Support the injury in the position found, using padding or a sling for arms.",
      "Cover any open wound with a clean dressing.",
      "Go to an emergency department or call emergency services as appropriate."
    ],
    doNot: [
      "Do not try to straighten the bone.",
      "Do not move someone with a possible spinal injury unless they are in danger.",
      "Do not give food or drink (surgery may be needed)."
    ]
  },
  {
    id: "FA-009",
    group: "FIRST_AID",
    title: "Fainting",
    category: "General",
    severity: "DEPENDS",
    keywords: [
      "fainted",
      "passed out",
      "dizzy",
      "lightheaded",
      "collapsed briefly"
    ],
    summary: "Lay the person down and raise their legs. Most people recover within a minute.",
    callEmergencyIf: [
      "They do not wake within 1-2 minutes.",
      "They have chest pain, palpitations, trouble breathing, or fainted during exercise.",
      "They are injured from the fall, pregnant, or over 50 with no clear cause."
    ],
    seeDoctorIf: [],
    whatToDo: [
      "Lay them flat on their back.",
      "Raise their legs about 30 cm.",
      "Loosen tight clothing and ensure fresh air.",
      "When they recover, help them sit up slowly. Offer water once fully alert."
    ],
    doNot: [
      "Do not sit them up quickly.",
      "Do not give anything by mouth while not fully alert."
    ]
  },
  {
    id: "FA-010",
    group: "FIRST_AID",
    title: "Heat exhaustion and heatstroke",
    category: "Environmental",
    severity: "DEPENDS",
    keywords: [
      "heat exhaustion",
      "heatstroke",
      "too hot",
      "sunstroke",
      "overheating"
    ],
    summary: "Move to a cool place, cool the body, and give water. Heatstroke is an emergency.",
    callEmergencyIf: [
      "Confusion, collapse, seizure, or loss of consciousness.",
      "Hot skin that is not sweating.",
      "No improvement after 30 minutes of cooling."
    ],
    seeDoctorIf: [],
    whatToDo: [
      "Move the person to a cool, shaded place.",
      "Lay them down with legs slightly raised.",
      "Give plenty of water or an oral rehydration drink if they are alert.",
      "Cool the skin: spray or sponge with cool water and fan them. Cold packs at armpits and neck help."
    ],
    doNot: [
      "Do not give alcohol or caffeine.",
      "Do not give fluids to someone who is not fully alert."
    ]
  },
  {
    id: "FA-011",
    group: "FIRST_AID",
    title: "Hypothermia",
    category: "Environmental",
    severity: "URGENT",
    keywords: [
      "hypothermia",
      "very cold",
      "shivering",
      "cold exposure"
    ],
    summary: "Warm the person gradually and get medical help.",
    callEmergencyIf: [
      "Confusion, slurred speech, drowsiness, slow breathing, or shivering has stopped."
    ],
    seeDoctorIf: [],
    whatToDo: [
      "Move them somewhere warm and dry.",
      "Remove wet clothing and wrap them in blankets, covering the head.",
      "Give warm (not hot) sweet drinks if they are alert.",
      "Warm the body core first (chest, neck, armpits)."
    ],
    doNot: [
      "Do not rub their limbs or use direct heat such as hot water bottles on the skin.",
      "Do not give alcohol."
    ]
  },
  {
    id: "FA-012",
    group: "FIRST_AID",
    title: "Severe allergic reaction (anaphylaxis)",
    category: "Emergency",
    severity: "EMERGENCY",
    keywords: [
      "anaphylaxis",
      "allergic reaction",
      "swollen lips",
      "throat swelling",
      "EpiPen",
      "adrenaline",
      "epinephrine"
    ],
    summary: "Use the person's own adrenaline auto-injector and call emergency services immediately.",
    callEmergencyIf: [
      "Always, even if symptoms improve after adrenaline."
    ],
    seeDoctorIf: [],
    whatToDo: [
      "Call emergency services and say 'anaphylaxis'.",
      "Help the person use their own adrenaline auto-injector into the outer thigh, as instructed on the device.",
      "Lie them down with legs raised; if breathing is hard, let them sit up.",
      "If no improvement after 5 minutes and a second auto-injector is available, use it.",
      "If they stop breathing, start CPR."
    ],
    doNot: [
      "Do not make them stand or walk.",
      "Do not wait to see if symptoms pass."
    ]
  },
  {
    id: "FA-013",
    group: "FIRST_AID",
    title: "Mild allergic reaction",
    category: "General",
    severity: "SELF-CARE",
    keywords: [
      "mild allergy",
      "hives",
      "itchy rash",
      "sneezing",
      "hay fever"
    ],
    summary: "Avoid the trigger. An over-the-counter antihistamine may help; follow the packet label or ask a pharmacist.",
    callEmergencyIf: [
      "Any swelling of lips, tongue, or throat, or difficulty breathing (see Anaphylaxis)."
    ],
    seeDoctorIf: [],
    whatToDo: [
      "Move away from or remove the trigger.",
      "Wash skin that touched the allergen.",
      "Cool compresses can soothe itchy skin.",
      "Ask a pharmacist about a suitable antihistamine."
    ],
    doNot: [
      "Do not ignore symptoms that spread or worsen."
    ]
  },
  {
    id: "FA-014",
    group: "FIRST_AID",
    title: "Asthma attack",
    category: "Emergency",
    severity: "URGENT",
    keywords: [
      "asthma",
      "wheezing",
      "inhaler",
      "short of breath",
      "tight chest"
    ],
    summary: "Sit upright, stay calm, and use the person's reliever (usually blue) inhaler as their asthma plan says.",
    callEmergencyIf: [
      "The inhaler is not helping.",
      "They are too breathless to speak, eat or sleep.",
      "Lips or fingers turn blue or grey.",
      "They are getting tired or drowsy."
    ],
    seeDoctorIf: [],
    whatToDo: [
      "Sit them upright; loosen tight clothing.",
      "Help them use their own reliever inhaler (a spacer helps), following their personal asthma action plan.",
      "Keep them calm and breathing slowly.",
      "If not improving, call emergency services and continue using the inhaler as directed by the operator."
    ],
    doNot: [
      "Do not lie them down.",
      "Do not use someone else's inhaler unless instructed by emergency services."
    ]
  },
  {
    id: "FA-015",
    group: "FIRST_AID",
    title: "Seizure (fit)",
    category: "Emergency",
    severity: "DEPENDS",
    keywords: [
      "seizure",
      "fit",
      "convulsion",
      "epilepsy",
      "shaking"
    ],
    summary: "Protect the person from injury, time the seizure, and place them in the recovery position afterwards.",
    callEmergencyIf: [
      "It is their first seizure.",
      "It lasts more than 5 minutes.",
      "Another seizure starts soon after.",
      "They are injured, pregnant, in water, or not breathing normally afterwards."
    ],
    seeDoctorIf: [],
    whatToDo: [
      "Note the time the seizure starts.",
      "Move dangerous objects away; cushion the head.",
      "Loosen tight clothing around the neck.",
      "When jerking stops, place them in the recovery position (on their side).",
      "Stay with them and reassure them until fully recovered."
    ],
    doNot: [
      "Do not hold them down.",
      "Do not put anything in their mouth.",
      "Do not give food or drink until fully alert."
    ]
  },
  {
    id: "FA-016",
    group: "FIRST_AID",
    title: "Stroke (FAST)",
    category: "Emergency",
    severity: "EMERGENCY",
    keywords: [
      "stroke",
      "face drooping",
      "arm weakness",
      "slurred speech",
      "FAST"
    ],
    summary: "Use FAST: Face, Arms, Speech, Time to call. Every minute counts.",
    callEmergencyIf: [
      "Any one FAST sign, even if it goes away."
    ],
    seeDoctorIf: [],
    whatToDo: [
      "Face: has their face drooped on one side? Can they smile?",
      "Arms: can they raise both arms and keep them there?",
      "Speech: is their speech slurred or confused?",
      "Time: call emergency services immediately and note when symptoms started.",
      "Keep them comfortable and reassured while waiting."
    ],
    doNot: [
      "Do not give food, drink, or medicines.",
      "Do not wait to see if symptoms improve."
    ]
  },
  {
    id: "FA-017",
    group: "FIRST_AID",
    title: "Heart attack",
    category: "Emergency",
    severity: "EMERGENCY",
    keywords: [
      "heart attack",
      "chest pain",
      "chest pressure",
      "pain in left arm",
      "jaw pain"
    ],
    summary: "Call emergency services immediately. Sit the person down and keep them calm.",
    callEmergencyIf: [
      "Always."
    ],
    seeDoctorIf: [],
    whatToDo: [
      "Call emergency services.",
      "Sit them in a comfortable position, often half-sitting with knees bent.",
      "The emergency operator may advise chewing an aspirin if they are not allergic and it is safe for them; follow the operator's instructions.",
      "If they have their own prescribed chest-pain spray or tablets, help them use it as prescribed.",
      "If they become unresponsive and stop breathing normally, start CPR."
    ],
    doNot: [
      "Do not let them walk around or drive themselves to hospital."
    ]
  },
  {
    id: "FA-018",
    group: "FIRST_AID",
    title: "Poisoning or overdose",
    category: "Emergency",
    severity: "EMERGENCY",
    keywords: [
      "poisoning",
      "swallowed chemicals",
      "overdose",
      "too many pills",
      "ate something toxic"
    ],
    summary: "Call emergency services or a poison control line. Keep the container or packet.",
    callEmergencyIf: [
      "Always for suspected overdose, or if drowsy, unconscious, seizing, or having trouble breathing."
    ],
    seeDoctorIf: [],
    whatToDo: [
      "Call emergency services or poison control (US: 1-800-222-1222; UK: call 999 or NHS 111).",
      "Find out what was taken, how much, and when. Keep the packet or container.",
      "If unconscious but breathing, place in the recovery position.",
      "If chemicals are on the skin, rinse with plenty of water."
    ],
    doNot: [
      "Do not make the person vomit.",
      "Do not give anything to eat or drink unless told to by professionals."
    ]
  },
  {
    id: "FA-019",
    group: "FIRST_AID",
    title: "Insect stings and bites",
    category: "Minor injury",
    severity: "SELF-CARE",
    keywords: [
      "bee sting",
      "wasp sting",
      "insect bite",
      "mosquito bite"
    ],
    summary: "Remove the sting if present, wash, apply a cold compress, and raise the area.",
    callEmergencyIf: [
      "Signs of anaphylaxis: swelling of face/throat, difficulty breathing, dizziness.",
      "Sting inside the mouth or throat."
    ],
    seeDoctorIf: [],
    whatToDo: [
      "Scrape the sting out sideways with a fingernail or card if visible.",
      "Wash the area with soap and water.",
      "Apply a cold compress for at least 10 minutes.",
      "Raise the affected area if possible."
    ],
    doNot: [
      "Do not squeeze the sting with tweezers.",
      "Do not scratch."
    ]
  },
  {
    id: "FA-020",
    group: "FIRST_AID",
    title: "Head injury",
    category: "Injury",
    severity: "DEPENDS",
    keywords: [
      "head injury",
      "hit head",
      "concussion",
      "bump on head"
    ],
    summary: "Most minor bumps can be managed at home with rest and a cold pack, but watch for warning signs for 48 hours.",
    callEmergencyIf: [
      "Loss of consciousness, even briefly.",
      "Repeated vomiting, confusion, drowsiness, seizure, or slurred speech.",
      "Clear fluid or blood from ears or nose.",
      "Weakness or numbness, or problems with vision."
    ],
    seeDoctorIf: [],
    whatToDo: [
      "Apply a cold pack wrapped in a cloth for up to 20 minutes.",
      "Rest and make sure an adult stays with them for the first 24 hours.",
      "Watch for warning signs for 48 hours."
    ],
    doNot: [
      "Do not drink alcohol or drive for 48 hours.",
      "Do not return to contact sports until cleared by a doctor."
    ]
  },
  {
    id: "FA-021",
    group: "FIRST_AID",
    title: "Low blood sugar (hypoglycaemia) in people with diabetes",
    category: "Emergency",
    severity: "URGENT",
    keywords: [
      "low blood sugar",
      "hypo",
      "diabetic",
      "shaky",
      "sweaty",
      "confused diabetic"
    ],
    summary: "Give a fast-acting sugar if the person is alert and able to swallow.",
    callEmergencyIf: [
      "They are drowsy, unconscious, seizing, or cannot swallow safely.",
      "They do not improve after two rounds of sugar."
    ],
    seeDoctorIf: [],
    whatToDo: [
      "Give 15-20 g of fast-acting sugar: e.g. a small glass of non-diet fizzy drink or fruit juice, or glucose tablets.",
      "Recheck how they feel (or their blood sugar) after 10-15 minutes.",
      "Repeat once if still low.",
      "When better, give a snack with longer-lasting carbohydrate (e.g. a sandwich or biscuits)."
    ],
    doNot: [
      "Do not give food or drink to someone unconscious.",
      "Do not give diet/sugar-free drinks."
    ]
  },
  {
    id: "FA-022",
    group: "FIRST_AID",
    title: "Dehydration from diarrhoea or vomiting",
    category: "General",
    severity: "SELF-CARE",
    keywords: [
      "dehydration",
      "diarrhoea",
      "diarrhea",
      "vomiting",
      "stomach bug",
      "gastroenteritis"
    ],
    summary: "Drink small amounts of fluid often. Oral rehydration solutions are best.",
    callEmergencyIf: [
      "Very drowsy, confused, no urine for 8+ hours, or blood in vomit or stool."
    ],
    seeDoctorIf: [
      "A baby or young child, or an elderly person, is affected.",
      "Vomiting lasts more than 2 days or diarrhoea more than 7 days.",
      "They cannot keep any fluids down."
    ],
    whatToDo: [
      "Take small, frequent sips of water or oral rehydration solution.",
      "Rest.",
      "Eat plain foods when able (e.g. toast, rice, bananas).",
      "Wash hands often to avoid spreading infection."
    ],
    doNot: [
      "Do not give anti-diarrhoea medicines to children unless advised by a doctor or pharmacist."
    ]
  },
  {
    id: "FA-023",
    group: "FIRST_AID",
    title: "Fever in adults",
    category: "General",
    severity: "SELF-CARE",
    keywords: [
      "fever",
      "high temperature",
      "feeling hot",
      "chills"
    ],
    summary: "Rest, drink plenty of fluids, and use an over-the-counter fever reducer following the packet label if needed.",
    callEmergencyIf: [
      "Stiff neck, rash that does not fade under a pressed glass, confusion, or difficulty breathing."
    ],
    seeDoctorIf: [
      "Temperature stays high for more than 3 days.",
      "The person has a weak immune system, is pregnant, or has a long-term condition."
    ],
    whatToDo: [
      "Rest and drink plenty of fluids.",
      "Wear light clothing; keep the room comfortably cool.",
      "A pharmacist can advise on a suitable fever reducer; follow the packet dose."
    ],
    doNot: [
      "Do not take more than one product containing the same medicine (check labels for paracetamol/acetaminophen)."
    ]
  },
  {
    id: "FA-024",
    group: "FIRST_AID",
    title: "Something in the eye / chemical in the eye",
    category: "Injury",
    severity: "DEPENDS",
    keywords: [
      "eye injury",
      "chemical in eye",
      "something in eye",
      "eye irritation"
    ],
    summary: "Rinse the eye with clean water. Chemical splashes need at least 20 minutes of rinsing and medical help.",
    callEmergencyIf: [
      "Chemical splash, something embedded in the eye, or vision loss."
    ],
    seeDoctorIf: [],
    whatToDo: [
      "Wash your hands.",
      "For dust or grit: blink, then rinse with clean water.",
      "For chemicals: rinse with lots of clean running water for at least 20 minutes, holding the eyelid open.",
      "Remove contact lenses if easy to do."
    ],
    doNot: [
      "Do not rub the eye.",
      "Do not try to remove anything stuck in the eye."
    ]
  },
  {
    id: "FA-025",
    group: "FIRST_AID",
    title: "Animal bites",
    category: "Minor injury",
    severity: "URGENT",
    keywords: [
      "dog bite",
      "cat bite",
      "animal bite"
    ],
    summary: "Wash the wound well and get it checked, as bites often get infected.",
    callEmergencyIf: [
      "Severe bleeding, or a bite to the face, hands, or genitals."
    ],
    seeDoctorIf: [
      "Any bite that breaks the skin (antibiotics or tetanus may be needed).",
      "Bites from wild animals or animals abroad (rabies risk)."
    ],
    whatToDo: [
      "Wash the wound under running water with soap for several minutes.",
      "Press with a clean cloth to stop bleeding.",
      "Cover with a clean dressing.",
      "See a doctor or pharmacist the same day."
    ],
    doNot: [
      "Do not close the wound with tape or glue."
    ]
  },
  {
    id: "MI-001",
    group: "MINOR_ILLNESS",
    title: "Common cold",
    category: "Respiratory",
    severity: "SELF-CARE",
    keywords: [
      "cold",
      "runny nose",
      "blocked nose",
      "sneezing",
      "stuffy nose"
    ],
    summary: "A viral infection that usually gets better on its own in 7-10 days. Antibiotics do not help.",
    callEmergencyIf: [],
    seeDoctorIf: [
      "Symptoms last more than 3 weeks or suddenly get worse.",
      "High temperature or feeling very unwell.",
      "Chest pain or trouble breathing.",
      "The person has a long-term condition or weak immune system."
    ],
    whatToDo: [
      "Rest and drink plenty of fluids.",
      "Steam inhalation or a warm shower can ease a blocked nose.",
      "Saline nasal spray or drops are safe for most people.",
      "A pharmacist can advise on decongestants or painkillers; follow the packet label.",
      "Wash hands often to avoid spreading it."
    ],
    doNot: [
      "Do not ask for antibiotics; they do not treat colds.",
      "Do not give decongestants to young children unless a pharmacist or doctor advises."
    ]
  },
  {
    id: "MI-002",
    group: "MINOR_ILLNESS",
    title: "Flu (influenza)",
    category: "Respiratory",
    severity: "DEPENDS",
    keywords: [
      "flu",
      "influenza",
      "body aches",
      "fever and chills",
      "exhausted"
    ],
    summary: "Comes on quickly with fever, aches and tiredness. Most healthy adults recover in about a week.",
    callEmergencyIf: [
      "Difficulty breathing, chest pain, confusion, or coughing up blood."
    ],
    seeDoctorIf: [
      "The person is 65 or over, pregnant, has a long-term condition, or a weak immune system.",
      "Symptoms are not improving after 7 days."
    ],
    whatToDo: [
      "Rest and keep warm.",
      "Drink plenty of fluids to avoid dehydration.",
      "An over-the-counter fever reducer or painkiller may help; follow the packet label.",
      "Stay home until you feel better to avoid spreading it.",
      "Yearly flu vaccination helps prevent it."
    ],
    doNot: [
      "Do not go to work or school while you have a fever."
    ]
  },
  {
    id: "MI-003",
    group: "MINOR_ILLNESS",
    title: "Sore throat",
    category: "Respiratory",
    severity: "SELF-CARE",
    keywords: [
      "sore throat",
      "painful swallowing",
      "scratchy throat",
      "tonsillitis"
    ],
    summary: "Usually caused by a virus and gets better within a week.",
    callEmergencyIf: [
      "Difficulty breathing, drooling, or unable to swallow fluids.",
      "Muffled voice with severe one-sided throat swelling."
    ],
    seeDoctorIf: [
      "Lasts more than 1 week.",
      "High fever, white patches on tonsils, or swollen neck glands.",
      "Weak immune system."
    ],
    whatToDo: [
      "Gargle with warm salty water (adults; not children).",
      "Drink warm or cool fluids; honey and lemon in warm water can soothe (not for babies under 1).",
      "Suck lozenges, ice cubes or ice lollies.",
      "Rest.",
      "A pharmacist can suggest throat sprays or painkillers."
    ],
    doNot: [
      "Do not give honey to babies under 1 year.",
      "Do not smoke."
    ]
  },
  {
    id: "MI-004",
    group: "MINOR_ILLNESS",
    title: "Cough",
    category: "Respiratory",
    severity: "SELF-CARE",
    keywords: [
      "cough",
      "dry cough",
      "chesty cough",
      "tickly throat"
    ],
    summary: "Most coughs are caused by a viral infection and clear up within 3 weeks.",
    callEmergencyIf: [
      "Severe difficulty breathing, chest pain, or coughing up a lot of blood."
    ],
    seeDoctorIf: [
      "Cough lasts more than 3 weeks.",
      "Coughing up blood, unexplained weight loss, or night sweats.",
      "Shortness of breath or wheezing."
    ],
    whatToDo: [
      "Rest and drink plenty of fluids.",
      "Warm drinks with honey and lemon can soothe (not for babies under 1).",
      "Raise the head with extra pillows at night.",
      "Ask a pharmacist about cough remedies if needed."
    ],
    doNot: [
      "Do not give cough and cold medicines to young children without pharmacist advice.",
      "Do not smoke."
    ]
  },
  {
    id: "MI-005",
    group: "MINOR_ILLNESS",
    title: "Tension headache",
    category: "Neurological",
    severity: "SELF-CARE",
    keywords: [
      "headache",
      "head pain",
      "tension headache",
      "pressure around head"
    ],
    summary: "A common headache felt as a tight band around the head. Often linked to stress, poor sleep, dehydration or screen use.",
    callEmergencyIf: [
      "Sudden, severe 'worst ever' headache.",
      "Headache after a head injury.",
      "Headache with stiff neck, fever, rash, confusion, weakness, or vision loss."
    ],
    seeDoctorIf: [
      "Headaches are frequent or getting worse.",
      "Painkillers are needed on more than a few days a week."
    ],
    whatToDo: [
      "Drink water and eat regularly.",
      "Rest in a quiet room; take breaks from screens.",
      "Gentle neck and shoulder stretches, or a warm compress on the neck.",
      "An over-the-counter painkiller may help; follow the packet label.",
      "Improve sleep and manage stress."
    ],
    doNot: [
      "Do not take painkillers on more than about 10-15 days a month; this can cause medication-overuse headaches."
    ]
  },
  {
    id: "MI-006",
    group: "MINOR_ILLNESS",
    title: "Migraine",
    category: "Neurological",
    severity: "DEPENDS",
    keywords: [
      "migraine",
      "throbbing headache",
      "light sensitivity",
      "aura",
      "headache with nausea"
    ],
    summary: "A moderate to severe throbbing headache, often one-sided, sometimes with nausea, sensitivity to light or sound, or visual aura.",
    callEmergencyIf: [
      "Weakness on one side, slurred speech, or face drooping (could be stroke).",
      "Sudden severe headache unlike any before.",
      "Headache with fever, stiff neck, or confusion."
    ],
    seeDoctorIf: [
      "First migraine, or a change in usual pattern.",
      "Migraines happen often or stop you from daily life."
    ],
    whatToDo: [
      "Rest in a dark, quiet room.",
      "Apply a cold pack to the forehead.",
      "Drink water.",
      "Take usual migraine treatment early, as prescribed or as on the packet label.",
      "Keep a diary to identify triggers (sleep, certain foods, stress, hormones)."
    ],
    doNot: [
      "Do not overuse painkillers."
    ]
  },
  {
    id: "MI-007",
    group: "MINOR_ILLNESS",
    title: "Earache",
    category: "ENT",
    severity: "SELF-CARE",
    keywords: [
      "earache",
      "ear pain",
      "ear infection"
    ],
    summary: "Often caused by an ear infection and usually gets better in a few days.",
    callEmergencyIf: [],
    seeDoctorIf: [
      "Fluid or pus coming from the ear.",
      "Hearing loss, swelling around the ear, or something stuck in the ear.",
      "High temperature or feeling very unwell.",
      "Lasts more than 3 days."
    ],
    whatToDo: [
      "Rest.",
      "A warm or cold compress over the ear may ease pain.",
      "An over-the-counter painkiller may help; follow the packet label."
    ],
    doNot: [
      "Do not put cotton buds or anything inside the ear.",
      "Do not use ear drops or oils unless a pharmacist or doctor advises, especially if the eardrum may be burst."
    ]
  },
  {
    id: "MI-008",
    group: "MINOR_ILLNESS",
    title: "Sinusitis",
    category: "ENT",
    severity: "SELF-CARE",
    keywords: [
      "sinusitis",
      "sinus pain",
      "face pain",
      "blocked sinuses"
    ],
    summary: "Swelling of the sinuses, usually after a cold. Most cases clear up in 2-3 weeks.",
    callEmergencyIf: [
      "Swelling or redness around the eyes, vision changes, severe headache, or confusion."
    ],
    seeDoctorIf: [
      "Symptoms last more than 10 days or keep coming back.",
      "Severe symptoms or high temperature."
    ],
    whatToDo: [
      "Rest and drink plenty of fluids.",
      "Use saline nasal rinses.",
      "Hold a warm compress over the face.",
      "Ask a pharmacist about decongestant sprays (use for no more than about 7 days)."
    ],
    doNot: [
      "Do not use decongestant nasal sprays for long periods (can make blockage worse)."
    ]
  },
  {
    id: "MI-009",
    group: "MINOR_ILLNESS",
    title: "Indigestion and heartburn",
    category: "Digestive",
    severity: "SELF-CARE",
    keywords: [
      "heartburn",
      "indigestion",
      "acid reflux",
      "burning chest after eating"
    ],
    summary: "A burning feeling in the chest or upper tummy, often after eating.",
    callEmergencyIf: [
      "Chest pain spreading to arm, jaw, neck or back, or with breathlessness or sweating (could be a heart attack).",
      "Vomiting blood or black, tarry stools."
    ],
    seeDoctorIf: [
      "Symptoms most days for 3 weeks or more.",
      "Difficulty swallowing, unexplained weight loss, or age over 55 with new symptoms."
    ],
    whatToDo: [
      "Eat smaller meals; avoid eating 3-4 hours before bed.",
      "Raise the head of the bed slightly.",
      "Cut down on fatty and spicy foods, alcohol, caffeine and smoking.",
      "A pharmacist can recommend antacids."
    ],
    doNot: [
      "Do not lie down straight after eating."
    ]
  },
  {
    id: "MI-010",
    group: "MINOR_ILLNESS",
    title: "Constipation",
    category: "Digestive",
    severity: "SELF-CARE",
    keywords: [
      "constipation",
      "can't poo",
      "hard stools",
      "bloated"
    ],
    summary: "Pooing less often than usual or with difficulty. Usually improves with diet and lifestyle changes.",
    callEmergencyIf: [],
    seeDoctorIf: [
      "Lasts more than 2 weeks despite changes.",
      "Blood in stool, unexplained weight loss, or severe tummy pain.",
      "Not passing wind and the tummy is swollen and vomiting (seek urgent help)."
    ],
    whatToDo: [
      "Drink plenty of water.",
      "Eat more fibre: fruit, vegetables, wholegrains, oats, beans.",
      "Be more active; even daily walking helps.",
      "Do not delay going to the toilet.",
      "A pharmacist can recommend a laxative if needed."
    ],
    doNot: [
      "Do not use laxatives long-term without medical advice."
    ]
  },
  {
    id: "MI-011",
    group: "MINOR_ILLNESS",
    title: "Food poisoning",
    category: "Digestive",
    severity: "SELF-CARE",
    keywords: [
      "food poisoning",
      "ate bad food",
      "stomach cramps",
      "vomiting after eating"
    ],
    summary: "Usually improves within a few days. The main risk is dehydration (see FA-022).",
    callEmergencyIf: [
      "Signs of severe dehydration, blood in vomit or stool, confusion, or severe tummy pain.",
      "Blurred vision or muscle weakness after eating canned or preserved food."
    ],
    seeDoctorIf: [
      "Symptoms last more than a few days.",
      "Pregnant, elderly, a young child, or weak immune system."
    ],
    whatToDo: [
      "Rest.",
      "Sip water or oral rehydration solution often.",
      "Eat plain food when you feel able.",
      "Wash hands and avoid preparing food for others until 48 hours after symptoms stop."
    ],
    doNot: [
      "Do not go to work or school until 48 hours after the last episode of vomiting or diarrhoea."
    ]
  },
  {
    id: "MI-012",
    group: "MINOR_ILLNESS",
    title: "Urinary tract infection (cystitis)",
    category: "Urinary",
    severity: "DEPENDS",
    keywords: [
      "UTI",
      "cystitis",
      "burning when peeing",
      "peeing often",
      "bladder infection"
    ],
    summary: "Pain or burning when peeing and needing to pee often. Mild cases in women may clear in a few days; many need treatment.",
    callEmergencyIf: [
      "High fever with shivering, back or side pain, vomiting, or confusion (possible kidney infection or sepsis)."
    ],
    seeDoctorIf: [
      "Men, children, pregnant women, or anyone with blood in their urine.",
      "Symptoms do not improve in 2-3 days or keep coming back.",
      "A pharmacist can assess and may be able to supply treatment for women in some countries (e.g. UK Pharmacy First)."
    ],
    whatToDo: [
      "Drink plenty of water.",
      "An over-the-counter painkiller may help; follow the packet label.",
      "Rest.",
      "See a pharmacist or doctor for assessment."
    ],
    doNot: [
      "Do not ignore fever or back pain with urinary symptoms."
    ]
  },
  {
    id: "MI-013",
    group: "MINOR_ILLNESS",
    title: "Sunburn",
    category: "Skin",
    severity: "SELF-CARE",
    keywords: [
      "sunburn",
      "red skin from sun",
      "burnt by sun"
    ],
    summary: "Get out of the sun, cool the skin, and drink water.",
    callEmergencyIf: [],
    seeDoctorIf: [
      "Blistering over a large area, or fever, chills, dizziness or headache (possible heatstroke, see FA-010).",
      "A baby or young child is sunburnt."
    ],
    whatToDo: [
      "Get out of the sun.",
      "Cool the skin with a cool shower, bath or damp towel.",
      "Apply after-sun cream or aloe vera gel.",
      "Drink plenty of water.",
      "Prevent it: SPF 30+ sunscreen, shade, hats, and covering up between 11am and 3pm."
    ],
    doNot: [
      "Do not burst blisters.",
      "Do not go back in the sun until healed."
    ]
  },
  {
    id: "MI-014",
    group: "MINOR_ILLNESS",
    title: "Eczema flare and dry, itchy skin",
    category: "Skin",
    severity: "SELF-CARE",
    keywords: [
      "eczema",
      "dry skin",
      "itchy skin",
      "dermatitis"
    ],
    summary: "Moisturise regularly and avoid triggers.",
    callEmergencyIf: [],
    seeDoctorIf: [
      "Skin is weeping, crusted, hot or painful (may be infected).",
      "Not improving with moisturisers, or affecting sleep."
    ],
    whatToDo: [
      "Apply a fragrance-free moisturiser (emollient) often, especially after washing.",
      "Use soap substitutes and lukewarm water.",
      "Wear soft cotton clothing.",
      "Identify triggers such as perfumed products, wool, heat, or stress."
    ],
    doNot: [
      "Do not scratch; keep nails short.",
      "Do not use perfumed soaps or bubble baths."
    ]
  },
  {
    id: "MI-015",
    group: "MINOR_ILLNESS",
    title: "Cold sores",
    category: "Skin",
    severity: "SELF-CARE",
    keywords: [
      "cold sore",
      "lip blister",
      "herpes labialis"
    ],
    summary: "Small blisters on the lips that usually heal within 10 days.",
    callEmergencyIf: [],
    seeDoctorIf: [
      "Sores near the eye.",
      "Not healed after 10 days, very large, or weak immune system.",
      "A baby has a cold sore."
    ],
    whatToDo: [
      "Ask a pharmacist about antiviral creams; start at the first tingle.",
      "Keep the area clean.",
      "Use lip balm with sunscreen to prevent sun-triggered sores."
    ],
    doNot: [
      "Do not kiss babies or share towels, cups or lip balm while you have a cold sore.",
      "Do not touch or pick the sore."
    ]
  },
  {
    id: "MI-016",
    group: "MINOR_ILLNESS",
    title: "Mouth ulcers",
    category: "Mouth",
    severity: "SELF-CARE",
    keywords: [
      "mouth ulcer",
      "canker sore",
      "sore in mouth"
    ],
    summary: "Painful sores that usually heal within 1-2 weeks.",
    callEmergencyIf: [],
    seeDoctorIf: [
      "An ulcer lasts longer than 3 weeks.",
      "Ulcers keep coming back or are getting bigger.",
      "The ulcer is painless and red or white patches persist (should be checked)."
    ],
    whatToDo: [
      "Use a soft toothbrush.",
      "Avoid spicy, acidic, salty or very hot foods.",
      "Rinse with salt water.",
      "A pharmacist can suggest gels or mouthwashes."
    ],
    doNot: [
      "Do not ignore an ulcer lasting more than 3 weeks."
    ]
  },
  {
    id: "MI-017",
    group: "MINOR_ILLNESS",
    title: "Toothache",
    category: "Mouth",
    severity: "DEPENDS",
    keywords: [
      "toothache",
      "tooth pain",
      "sore tooth"
    ],
    summary: "Needs a dentist, but pain can be managed in the meantime.",
    callEmergencyIf: [
      "Swelling of the face or neck spreading quickly, difficulty breathing or swallowing, or swelling around the eye."
    ],
    seeDoctorIf: [
      "See a dentist as soon as possible, especially with swelling, fever, or bad taste in the mouth."
    ],
    whatToDo: [
      "Rinse with warm salt water.",
      "An over-the-counter painkiller may help; follow the packet label.",
      "Hold a cold compress against the cheek.",
      "Avoid very hot, cold, or sugary foods."
    ],
    doNot: [
      "Do not put painkillers directly on the gum or tooth (they can burn)."
    ]
  },
  {
    id: "MI-018",
    group: "MINOR_ILLNESS",
    title: "Conjunctivitis (pink eye)",
    category: "Eye",
    severity: "SELF-CARE",
    keywords: [
      "conjunctivitis",
      "pink eye",
      "red eye",
      "sticky eye"
    ],
    summary: "Red, sticky or itchy eyes. Usually clears up in 1-2 weeks.",
    callEmergencyIf: [
      "Eye pain, sensitivity to light, or changes in vision.",
      "Very red eye after a chemical splash or injury."
    ],
    seeDoctorIf: [
      "A baby under 28 days has red or sticky eyes.",
      "Contact lens wearer with a red eye.",
      "Not improving after 2 weeks."
    ],
    whatToDo: [
      "Clean the eyes with cotton wool soaked in cooled boiled water, wiping from inside to outside.",
      "Use a fresh piece of cotton wool for each eye.",
      "A cool compress can soothe.",
      "Wash hands often; do not share towels.",
      "A pharmacist can advise on eye drops."
    ],
    doNot: [
      "Do not wear contact lenses until it clears.",
      "Do not rub the eyes."
    ]
  },
  {
    id: "MI-019",
    group: "MINOR_ILLNESS",
    title: "Athlete's foot",
    category: "Skin",
    severity: "SELF-CARE",
    keywords: [
      "athlete's foot",
      "itchy feet",
      "fungal foot infection",
      "peeling between toes"
    ],
    summary: "A fungal infection between the toes, treated with antifungal products from a pharmacy.",
    callEmergencyIf: [],
    seeDoctorIf: [
      "Not improving after 2 weeks of treatment.",
      "Diabetes, weak immune system, or the foot is red, hot and swollen."
    ],
    whatToDo: [
      "Ask a pharmacist for an antifungal cream, spray or powder; follow the label.",
      "Dry feet carefully, especially between the toes.",
      "Wear clean cotton socks and change them daily.",
      "Wear flip-flops in shared showers."
    ],
    doNot: [
      "Do not share towels or footwear."
    ]
  },
  {
    id: "MI-020",
    group: "MINOR_ILLNESS",
    title: "Lower back pain",
    category: "Musculoskeletal",
    severity: "SELF-CARE",
    keywords: [
      "back pain",
      "lower back pain",
      "sore back",
      "pulled back"
    ],
    summary: "Usually improves within a few weeks. Staying active helps it recover faster.",
    callEmergencyIf: [
      "Numbness around the bottom or genitals, loss of bladder or bowel control, or weakness in both legs.",
      "Back pain after a serious fall or accident, or with fever and feeling very unwell."
    ],
    seeDoctorIf: [
      "Pain is not improving after a few weeks.",
      "Pain is severe, getting worse, or stops you sleeping."
    ],
    whatToDo: [
      "Keep moving gently; avoid long bed rest.",
      "Use heat packs for comfort.",
      "Do gentle stretches.",
      "An over-the-counter painkiller may help; follow the packet label."
    ],
    doNot: [
      "Do not stay in bed for long periods."
    ]
  },
  {
    id: "MI-021",
    group: "MINOR_ILLNESS",
    title: "Period pain",
    category: "Women's health",
    severity: "SELF-CARE",
    keywords: [
      "period pain",
      "menstrual cramps",
      "dysmenorrhoea"
    ],
    summary: "Cramping pain in the lower tummy, common during periods.",
    callEmergencyIf: [],
    seeDoctorIf: [
      "Pain is severe or suddenly different from usual.",
      "Very heavy bleeding, bleeding between periods, or pain during sex.",
      "Pain with fever or unusual discharge."
    ],
    whatToDo: [
      "Use a heat pad or hot water bottle (wrapped) on the tummy.",
      "Gentle exercise such as walking, swimming or yoga.",
      "A warm bath.",
      "An over-the-counter painkiller may help; follow the packet label."
    ],
    doNot: [
      "Do not ignore severe one-sided pain with a missed period (possible ectopic pregnancy; seek urgent help)."
    ]
  },
  {
    id: "MI-022",
    group: "MINOR_ILLNESS",
    title: "Trouble sleeping (insomnia)",
    category: "Wellbeing",
    severity: "SELF-CARE",
    keywords: [
      "insomnia",
      "can't sleep",
      "poor sleep",
      "waking at night"
    ],
    summary: "Good sleep habits often improve sleep within a few weeks.",
    callEmergencyIf: [],
    seeDoctorIf: [
      "Sleep problems last more than a month or affect daily life.",
      "Loud snoring with pauses in breathing (possible sleep apnoea).",
      "Low mood or anxiety."
    ],
    whatToDo: [
      "Keep regular sleep and wake times.",
      "Avoid screens for an hour before bed.",
      "Keep the bedroom dark, quiet, and cool.",
      "Avoid caffeine after midday and heavy meals or alcohol late in the evening.",
      "If awake for more than 20 minutes, get up and do something relaxing, then return to bed."
    ],
    doNot: [
      "Do not nap late in the day."
    ]
  },
  {
    id: "MI-023",
    group: "MINOR_ILLNESS",
    title: "Panic attack and anxiety",
    category: "Mental health",
    severity: "DEPENDS",
    keywords: [
      "panic attack",
      "anxiety",
      "racing heart",
      "can't calm down",
      "hyperventilating"
    ],
    summary: "A sudden wave of fear with fast heartbeat and breathing. It is frightening but passes, usually within 5-20 minutes.",
    callEmergencyIf: [
      "Chest pain, fainting, or symptoms not settling (rule out a heart problem, especially if first episode).",
      "Thoughts of suicide or self-harm (UK: 999 or Samaritans 116 123; US: 988)."
    ],
    seeDoctorIf: [
      "Panic attacks keep happening or anxiety affects daily life."
    ],
    whatToDo: [
      "Stay where you are if safe.",
      "Breathe slowly: in through the nose for 4 seconds, hold briefly, out through the mouth for 6 seconds.",
      "Focus on the senses: name 5 things you can see, 4 you can touch, 3 you can hear.",
      "Remind yourself the feeling will pass.",
      "Regular exercise, sleep, and less caffeine can reduce anxiety."
    ],
    doNot: [
      "Do not breathe into a paper bag."
    ]
  },
  {
    id: "MI-024",
    group: "MINOR_ILLNESS",
    title: "Motion sickness",
    category: "General",
    severity: "SELF-CARE",
    keywords: [
      "motion sickness",
      "car sick",
      "sea sick",
      "travel sickness"
    ],
    summary: "Nausea during travel that settles once the journey stops.",
    callEmergencyIf: [],
    seeDoctorIf: [
      "Symptoms happen without travel, or with headache, hearing loss, or vertigo."
    ],
    whatToDo: [
      "Look at a fixed point on the horizon.",
      "Sit at the front of a car or the middle of a boat.",
      "Get fresh air.",
      "Ginger may help some people.",
      "A pharmacist can advise on travel sickness tablets; follow the label."
    ],
    doNot: [
      "Do not read or use screens while travelling if prone to sickness."
    ]
  },
  {
    id: "MI-025",
    group: "MINOR_ILLNESS",
    title: "Blisters and splinters",
    category: "Minor injury",
    severity: "SELF-CARE",
    keywords: [
      "blister",
      "friction blister",
      "splinter"
    ],
    summary: "Protect blisters and let them heal. Remove shallow splinters with clean tweezers.",
    callEmergencyIf: [],
    seeDoctorIf: [
      "Signs of infection: redness spreading, warmth, pus, fever.",
      "A splinter is deep, under a nail, or made of glass or metal.",
      "People with diabetes should get foot blisters checked."
    ],
    whatToDo: [
      "Blister: cover with a soft plaster or blister plaster; leave it intact.",
      "If it bursts, let the fluid drain, keep the skin on top, and cover.",
      "Splinter: wash the area, then pull the splinter out with clean tweezers in the direction it went in.",
      "Wash again and cover."
    ],
    doNot: [
      "Do not pop blisters.",
      "Do not dig deep for splinters."
    ]
  }
];

/** The page address for one topic, e.g. /first-aid#fa-005. */
export const firstAidUrl = (id: string) => `/first-aid#${id.toLowerCase()}`;

export const SEVERITY_TEXT: Record<FirstAidSeverity, string> = {
  EMERGENCY: "Emergency: call for help now.",
  URGENT: "Urgent: get medical help soon.",
  DEPENDS: "It depends how bad it is. Check the list of signs below.",
  "SELF-CARE": "Usually safe to look after at home.",
};

/** One topic as the text MedBot shows and searches, with the guide's words unchanged. */
export function firstAidBody(topic: FirstAidTopic): string {
  const list = (lines: string[]) => lines.map((line) => `- ${line}`).join("\n");
  return [
    topic.summary,
    `**How serious:** ${SEVERITY_TEXT[topic.severity]}`,
    topic.callEmergencyIf.length ? `## Call emergency services if\n${list(topic.callEmergencyIf)}` : "",
    topic.seeDoctorIf.length ? `## See a doctor or pharmacist if\n${list(topic.seeDoctorIf)}` : "",
    `## What to do\n${topic.whatToDo.map((step, index) => `${index + 1}. ${step}`).join("\n")}`,
    topic.doNot.length ? `## Do not\n${list(topic.doNot.map((line) => line.replace(/^Do not /, "")))}` : "",
  ].filter(Boolean).join("\n");
}
