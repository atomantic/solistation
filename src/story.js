// Everything people say. The surveyor wakes up to PIP-1’s morning roll call.
// GULL-3 has the orbital watch. People never name controls in dialogue.

export const SOL = 337;
const SLEPT = SOL - 126;

// Typed out in the dark. The third line sounds the reserve alarm.
export const TERMINAL = [
  'KESTREL OUTPOST · CRYO VAULT',
  `SOL ${SOL} · ${SLEPT} SOLS IN STASIS`,
  'RESERVE POWER 4% · ONE WAKE CYCLE',
  'DIRECTIVE 04 · HOLD BERTHS 1–4',
  'WAKE BERTH 5 · ACOUSTIC SURVEYOR',
];

export const WAKING = {
  meet: 'Morning, Five. Oh. You blinked.',
  wipe: 'Wipe the ice off your side. I’ve been doing mine.',
  open: 'There you are. Come out when your legs feel like yours.',
  chose: 'One wake cycle. Okafor picked you. Said you knew how to listen.',
  breaker: 'See the main breaker? I’ve tried hitting it with my face. Your turn.',
  lights: 'Oh, I’d forgotten the colour of these walls.',
  others: 'Four good heartbeats. We can wake them if we get the valley singing again.',
  lift: 'Hop on the lift. I’ll drive.',
  why: 'On Sol 126 a drill hit the wrong note. Serath sang back so hard it put the lights out in orbit.',
  bright: 'Mind your eyes. Here comes the sky.',
  welcome: 'Four asleep downstairs. Just you and me up here. Come say hello.',
};

// What the captions call PIP-1 until someone thinks to say hello.
export const STRANGER = 'STATION DRONE';

// Motivations live with the directions so a quick player can’t skip a scene
// and lose the thread. Each line also works after taking a different route.
export const NEXT = {
  t_drone: 'I’m the one with the blue eye in the bay. Come say hello.',
  t_holo: 'I’m PIP-1. That’s my first hello in 211 sols. Follow me to the holo table in the pod.',
  t_out: 'Five crystal notes used to power the valley. We’ll need all five to wake the crew. This way to the airlock.',
  t_mining: 'Take the rover to Camp 04. Bring the extractor online at idle. I want to hear what’s down there.',
  t_crystals: 'The drill is picking up a chord. Scan three kinds of crystal so I can separate the notes.',
  t_toy: 'One flight check. Score a hoop, race a rover lap or clear a Warden vault. I’d take the hoop.',
  t_well: 'Look down the Dry Well by camp. Thirty metres of water vanished in the time it took me to sound the alarm.',
  t_liftoff: 'I hear the same note coming back from orbit. Take the shuttle up. I’ll be right here in your helmet.',
  t_gates: 'Tenzin left six rings in the belt. Fly through three and I can plot where the echo came from.',
  t_relay: 'There. KSO-R4. That relay recorded the blackout. Get close and pull its black box.',
  t_dock: 'Did that dead relay just welcome you back? Come in slow and dock with the Shearwater.',
  t_assay: 'Take the scans to the Survey Lab arch. Let’s see what the crystals sound like this far from home.',
  t_logs: 'Check the cabin logs on Deck One. We need two accounts of the blackout. The relay counts.',
  t_core: 'The drive core is stuck on the last note Serath sang. Change its pitch in Engineering on Deck Two.',
  t_eva: 'Five sensors on the hull. One ear for each note. Take the tether outside and line them up.',
  t_synth: 'That’s the tune I hum to the crew. Play it back on the synth. This time the valley will hear you.',
  t_survey: 'Almost there. Log five landmarks on Serath to tell the ship where to send the chord. The Dry Well counts.',
  t_finale: 'The valley’s listening. Send our answer from the table on the Shearwater bridge. Let’s wake them up.',
};

// A reminder after returning to a save, without replaying a first encounter.
export const AGAIN = {
  t_holo: 'Follow my light down the west hall. The table in the round pod has the survey.',
  t_out: 'The airlock is beside the big window. The doors already know you.',
  t_crystals: 'We need three different crystal notes. Your radar will pick them up on the plains.',
  t_toy: 'We still need a flight check. One hoop, one rover lap or one Warden vault cleared.',
  t_dock: 'The Shearwater flight deck is open. Come in slow along the chevrons.',
  t_synth: 'Listen to the synth and repeat each phrase. Four rounds and we’ll have our answer.',
  t_finale: 'Everyone’s still safe in cryo. Use the table on the Shearwater bridge to send the chord home.',
};

export const KIT = 'Cyan light by the ramp. There’s a locker there with your berth number on it.';

export const DAWN = ['OPERATION HARMONIC DAWN', 'Serath Is Awake', 'The First Choir answers. Look up.'];
export const BACK = 'Welcome back, Five. I kept your place.';
export const DONE_GULL = 'Kestrel, your sky is on fire.';
export const DONE = 'Four lids opening. Four voices. Five, come home.';
export const HOME = 'They’re all awake. Come meet them in the bay at Kestrel.';
export const ALL_MET = 'Morning, One. Morning, Two. Morning, Three. Morning, Four. Morning, Five.';
export const ALL_MET_TENZIN = 'Morning, Six.';
export const PIP_WRENCH = 'They were dusty, Chief. And my microphones work just fine from across the bay.';
export const EARLY = 'Oh, that’s already in your survey. I’ll catch up.';

export const DRONE_HELLO = {
  gull: 'GULL-3 on watch. Welcome aboard the Shearwater. I have coffee, gravity and very little company.',
  tern: 'TERN-2. Apron clear. I’ve swept the dust off the pad 611 times. Here it comes again.',
  vesk: 'VESK-4 at Camp 04. Drill under warranty. Warranty does not cover Wardens.',
};

// Visiting a berth changes that person’s greeting in the bay.
export const ASLEEP = {
  okafor: 'Commander Okafor. She checked every seal twice, then made me promise I’d check hers.',
  vane: 'Dr Vane. She heard a voice under Serath. When it went quiet she turned the drill up.',
  lindqvist: 'Chief Lindqvist. Slept through three hull alarms once. Say “coolant” and he’s on his feet.',
  tenzin: 'Pilot Tenzin named me. Last thing she did was draw a little sun on her side of the glass.',
};

export const REUNION = {
  okafor: 'PIP logged you checking my seal. Thank you. I hated that the last pair of eyes on it would be my own.',
  vane: 'You were there by my pod. Did you hear anything? I dreamed the rock was asking me to be quiet.',
  lindqvist: 'I heard PIP say “coolant” by my berth. Been trying to get my boots on ever since.',
  tenzin: 'PIP says you came by my glass. That little sun was for him. He had the longest night shift.',
};

export const FOUND = {
  multitool: 'Lindqvist’s mining beam. Keep it hot for a better cut. He says you can hear the sweet spot.',
  jetpack: 'Try the jetpack over a geyser. Free fuel. The screaming on the test recording is Tenzin enjoying herself.',
  blaster: 'Blaster frames are in your pack. Charge the lance, aim for the eye. Please remember which drone is me.',
  grapple: 'That hook will pull you up a mesa. Let go at the lip and see how far you fly.',
};

// Which two records the player puts together determines the first deduction.
// An optional visit to all four cabins completes the watchkeeper’s story.
export const PAIRS = {
  'cabin1+cabin2': 'Vane heard a voice. Okafor woke the only person trained to answer one. That’s you.',
  'cabin1+cabin3': 'The Chief heard me humming. The commander left the berth mics on. They knew I’d be down there.',
  'cabin1+cabin4': 'One order to wake you, one to say hello to me. Pilots take liberties with the chain of command.',
  'cabin2+cabin3': 'The note Vane forced out of the ground is still in the drive core. The Chief caught it on the way up.',
  'cabin2+cabin4': 'Tenzin saw those red wings hours before Vane ran the drill. Something was already awake.',
  'cabin3+cabin4': 'Tenzin left six rings in the dark. The Chief left five ears on the hull. They expected someone to follow.',
};

export const ROLL_CALL = 'Four voices. I used to play them in berth order every morning. Then I’d say good morning to you.';

// Optional discoveries can change what the surveyor knows when the bridge
// comes online. Every route ends at the same table.
export const FINAL_APPROACH = {
  'ground-link': 'Your light on that broken wing brought a family home. Our turn. Send the chord from the table on the Shearwater bridge.',
  'orbit-link': 'Those little wings followed your engines home. Our turn. Send the chord from the table on the Shearwater bridge.',
  starChart: 'Halcyon, Vespera, Serath. Now we get a turn. Send the chord from the table on the Shearwater bridge.',
  leviathan: 'You answered the great singer once. Send the whole valley an answer from the table on the Shearwater bridge.',
  overlord: 'The Wardens heard a drill last time. Let’s try a greeting. Send the chord from the table on the Shearwater bridge.',
};

// One-shot suit-radio exchanges, [speaker, line] in delivery order.
export const RADIO = {
  vespera: [
    ['gull', 'The arch on Vespera is thousands of years old. It’s ringing at the exact pitch of the valley.'],
    ['pip', 'A tuning fork the size of a moon. Vane is going to need a bigger notebook.'],
  ],
  halcyon: [
    ['gull', 'That ice in Halcyon’s tail passed through the belt on Sol 125. The mantle started singing the same night.'],
    ['pip', 'The comet struck the first note. We walked in halfway through.'],
  ],
  monolith: [
    ['pip', 'That black stone just filled your shield. The last time I tried that it took three cables and a fire blanket.'],
  ],
  observatory: [
    ['pip', 'Serath, Vespera, Halcyon. Three rings. Someone down here knew exactly when the comet would return.'],
  ],
  starChart: [
    ['gull', 'Your three readings match the old observatory. Comet, moon, planet. One instrument.'],
    ['pip', 'The First Choir left the whole sky wound up to play again.'],
  ],
  vaultFirst: [
    ['pip', 'Vault clear. Take the Sungold. Strange, the Wardens were facing out. What were they keeping away?'],
  ],
  overlordEngage: [
    ['pip', 'Sovereign Vault! Wait for a gap in those shields. Take the eye.'],
  ],
  overlordDown: [
    ['pip', 'Reading the wreck now. First Choir quarantine. Our drill set off their alarm.'],
    ['gull', 'Same signature on the crimson wings up here. That alarm went all the way to orbit.'],
  ],
  raiderAlert: [
    ['gull', 'Crimson wings on your tail! Roll through their fire.'],
  ],
  acePilot: [
    ['gull', 'Scratch one interceptor. I’ll send Tenzin the footage. She can grade your turns.'],
  ],
  stormFirst: [
    ['pip', 'Crystal storm. The air’s charged. Give the jetpack and mining beam a try.'],
  ],
  geyserFirst: [
    ['pip', 'Ride that updraft! The heat will fill your suit cells on the way up.'],
  ],
  wellMystery: [
    ['pip', 'Hear that? The water’s still there. The bottom fell out of the well when the chord broke.'],
  ],
  songFirst: [
    ['pip', 'Wait. That’s one of our missing notes. How long have the animals known it?'],
  ],
  songbookFull: [
    ['pip', 'Three voices. Strider, Skyray, Glimmer. Play them at the Choir Spire. Keep an eye on the horizon.'],
  ],
  leviathanDistant: [
    ['pip', 'There’s a fourth voice beyond the western mesas. I had to turn my gain all the way down.'],
  ],
  leviathanCall: [
    ['pip', 'She heard you. Look up.'],
  ],
  leviathanRide: [
    ['pip', 'You’re flying on her back. Vane waited three seasons for this. I’ll be quiet now.'],
  ],
  evaFirst: [
    ['pip', 'Tether green. Lovely view. I’m going to keep watching the tether.'],
  ],
  orbitFirst: [
    ['gull', 'GULL-3 on flight watch. Welcome to the belt. Blue veins for ore. Red wings mean trouble.'],
  ],
  shieldRecall: [
    ['pip', 'Got you. Shield cycling up, pack intact. Give me a second to stop shaking.'],
  ],
  arcadeFirst: [
    ['pip', 'Tenzin wired Sky Run to the reserve bus. Four percent power and that thing still remembered her best lap.'],
  ],
  trophiesThree: [
    ['pip', 'Three crests lit on the pedestal in the bay. I can read by it now.'],
  ],
  midpoint: [
    ['pip', 'Every morning I say hello to all five berths. I leave a little gap after each one.'],
    ['pip', 'I was starting to leave shorter gaps.'],
  ],
  worldGeode: [
    ['pip', 'Storm glass on the plains! Follow the gold flare. Break the geode open for ore.'],
  ],
  worldPod: [
    ['gull', 'Supply pod coming down. Follow the cyan flare. Delivery is only 211 sols late.'],
  ],
  sovereignAce: [
    ['gull', 'That was the Ace that chased Tenzin clear across the belt.'],
    ['pip', 'Please save that flight recording. I want to see her face when you show her.'],
  ],
  echoAll: [
    ['gull', 'Five Echo Shards. Your orbit trace looks like a ring of bells from up here.'],
  ],
  carillon: [
    ['gull', 'All five tones from the hangar. I can feel them in my landing clamps.'],
  ],
};

// Short atmospheric voice excerpts spoken when recovering a cabin log.
export const LOG_EXCERPTS = {
  cabin1: 'Okafor, Sol 126. Seal us in. At four percent, wake Five. We need someone who listens.',
  cabin2: 'Vane, Sol 125. The rock answered. I turned the drill up to hear it better. The great singer fled.',
  cabin3: 'Lindqvist, Sol 125. A wave from the valley locked the core. Downstairs, PIP keeps humming against the glass.',
  cabin4: 'Tenzin, Sol 125. Crimson wings off Vespera. I left six rings to guide you in. Five, say hello to PIP for me.',
};

// The crew, up at last. Each says the next line every time they are asked.
export const CREW_TALK = {
  okafor: [
    'Five. I had one wake order and five names. I’d still write yours.',
    'I have 211 sols of dispatches waiting. I came straight to the window.',
    'Vane asked to raise the drill power. I signed off on it. That line goes in my report.',
    'I’ve commanded a lot of quiet outposts. I like Kestrel better with a bit of a racket.',
    'You lead the next survey. I’d like to see how you do it.',
  ],
  vane: [
    'You retuned the mantle by ear? Give me a minute. I have forty pages of research to throw out.',
    'There was a pause in the signal. I thought I’d lost it. I think Serath was waiting for me to answer.',
    'At dusk you can feel the fifths through your boots. Try it without the helmet radio.',
    'If you hear the great singer out past the mesas, gather the plains voices and call her. I never had the nerve.',
    'That vein is older than our sun. The first question I asked it was how much it weighed.',
  ],
  lindqvist: [
    'You threw the main breaker? Good. I was afraid PIP would try headbutting the thing.',
    'Cleanest hum I’ve heard from that drive in ten years. And I heard it through a cryo lid.',
    'Someone polished my torque wrenches while I was under. Don’t tell PIP I noticed.',
    'Tenzin ran Sky Run straight past my fuse box. I’m going to need a long talk with that woman.',
    'Bring that kit by my bench sometime. I’d like a look at your welds.',
  ],
  tenzin: [
    'You put my shuttle down in one piece. That makes two of us who’ve managed it.',
    'PIP told me about that first hello. I owe you one.',
    'The rings helped? Good. I was shaking so hard I nearly put the last one through the relay.',
    'My old rover circuit’s still lit east of the pad. Try the first bend flat out.',
    'Tomorrow I’m taking the early watch. If PIP argues, tell him it’s an order.',
  ],
};

export const CREW_REACTS = {
  okafor: {
    overlord: 'That Sovereign was a sentry. We’ll draw a new boundary around the vaults. You’re helping me draw it.',
    vespera: 'Two survey sites just became one. Kestrel and that arch on Vespera. Good work, Five.',
    trophies: 'I asked you to wake four people. You came back with a museum.',
  },
  vane: {
    observatory: 'The observatory predicted Halcyon’s return. How many times has this world sung to that comet?',
    monolith: 'That floating stone matches the pitch of the deep quartz to four decimal places. I’ve checked it twice.',
    leviathan: 'I saw your ride on the Leviathan. My first thought was to ask for measurements. My second was envy.',
  },
  lindqvist: {
    overlord: 'I could make a fine set of spanners out of that Sovereign’s armour. Wouldn’t know how to cut it.',
    tinkerer: 'You built every upgrade yourself? Right. Show me how you got the coil to fit.',
    hullSurvey: 'I owe you for those five hull sensors. My hands start sweating just looking at an airlock.',
  },
  tenzin: {
    acePilot: 'GULL showed me the gun cam. That roll of yours is going to cost me a round in the wardroom.',
    halcyon: 'You flew through Halcyon’s tail? I spent three weeks picking ice out of those intakes last time.',
    circuit: 'There used to be a rover record with my name on it. Had a nice ring to it.',
    arcade: 'Found my Sky Run cabinet? Don’t tell the Chief where I got the power.',
  },
};
