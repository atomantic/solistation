// Everything people say. PIP-1 wakes the surveyor, shows them out of the door
// and stays on the suit radio; GULL-3 joins in orbit; the crew have real
// reactions once they are awake. Lines never name a button or control.

export const SOL = 337; // the date the surveyor wakes
const SLEPT = 211;

// Typed out in the dark, before the surveyor's eyes open.
export const TERMINAL = [
  'KESTREL OUTPOST · CRYO VAULT',
  `SOL ${SOL}`,
  'RESERVE POWER 4%',
  'DIRECTIVE 04: WAKE BERTH 5 FIRST',
  'WAKING BERTH 5: ACOUSTIC SURVEYOR',
];

export const WAKING = {
  meet: `There you are. Easy now. You’ve been asleep for ${words(SLEPT)} sols.`,
  wipe: 'Your glass is iced over. Give it a wipe.',
  open: 'That’s better. Come out when your legs feel like yours.',
  chose: 'Commander Okafor left an order for four percent power: wake Berth 5. Someone who listens.',
  breaker: 'The main breaker tripped on Sol 126, and I don’t have hands. You do.',
  lights: 'Oh, that’s lovely. I had forgotten what colour the walls were.',
  others: 'The others stay asleep until the valley chord holds again. That part is up to us.',
  lift: 'Hop on the lift. I’ll drive.',
  why: 'On Sol 126 the mantle lost its tune, the ridge went dark, and the crew went under.',
  bright: 'Mind your eyes. It’s bright up there.',
  welcome: 'Welcome to Kestrel. Come and say hello properly. We never did.',
};

// What the captions call PIP-1 until someone thinks to say hello.
export const STRANGER = 'STATION DRONE';

// Said when a task becomes the next one, by task id.
export const NEXT = {
  t_drone: 'Come and say hello properly. We never did.',
  t_holo: 'PIP-1. Very pleased to meet you. Follow me, I want to show you what broke.',
  t_out: 'That’s the Serath lattice. Five crystal notes, fractured on Sol 126. Come on, I’ll walk you to the door.',
  t_mining: 'Suit radio is clear. Mining Camp 04 tripped offline first. Take the rover out and bring the extractor back.',
  t_crystals: 'Camp power is climbing. Now scan three crystal kinds across the plains so we know which notes survived.',
  t_toy: 'Cryo stiffens suit gyros and rover dampers. Run an orb through a hoop or loop the circuit gates to calibrate.',
  t_well: 'Before we head up, check the Dry Well past the camp. Its water vanished the hour the lights went out.',
  t_liftoff: 'The surface half is listening. The other half waits in orbit. The Ibis-7 is fuelled and ready on the pad.',
  t_gates: 'Tenzin strung six beacon rings through the belt before Sol 126. Thread three to map the ascent lane.',
  t_relay: 'Derelict relay KSO-R4 was the last voice before silence. Slip close and pull its black box.',
  t_dock: 'It said welcome back. I’m choosing to take that personally. Now the Shearwater. Come in slow and dock.',
  t_assay: 'My friend GULL-3 has been keeping the Shearwater warm. Bring your scans to the Survey Lab assay arch.',
  t_logs: 'The crew left Sol 125 logs in their cabins before going under. Read a couple. You should know what happened.',
  t_core: 'The Harmonic Drive Core wasn’t broken; a counter-wave locked it out. Nudge it awake on Deck 02.',
  t_eva: 'Five exterior hull sensors drifted out of phase during the surge. Step outside on the tether and align them.',
  t_synth: 'Now we tune by ear. Listen to the five notes and answer them. I’ve been humming them alone for two hundred sols.',
  t_survey: 'The ship is in tune. Now walk five frontier landmarks so the ground array locks onto Serath’s own instruments.',
  t_finale: 'Every harmonic link is live. Head to the Shearwater Bridge, ignite the table, and wake the valley.',
};

// The same tasks when nobody has just finished the one before.
export const AGAIN = {
  t_holo: 'I still want to show you the lattice table in the pod.',
  t_out: 'The airlock is beside the big window. The doors already know you.',
  t_crystals: 'We still need three crystal kinds from the plains. Your radar pulse will paint them.',
  t_toy: 'Run an orb through a hoop or loop the rover circuit so your gyros finish calibrating.',
  t_dock: 'The Shearwater flight deck is open. Come in slow along the chevrons.',
};

// The first time outside, while the locker by the ramp is still shut.
export const KIT = 'See the cyan light pillar by the ramp? Okafor staged a field kit locker there for Berth 5.';

// The card that comes up as the aurora does.
export const DAWN = ['OPERATION HARMONIC DAWN', 'Serath Is Awake', 'The First Choir answers. Look up.'];

export const BACK = 'Welcome back. I kept your place.';
export const DONE_GULL = 'Shearwater beacon locked onto Vespera Shard and Serath’s mantle! The whole sky is lighting up, surveyor!';
export const DONE = 'The mantle chord is holding at full power. Come home to Kestrel. The cryo pods are opening.';
export const HOME = 'Welcome home. Everyone’s awake and waiting in the bay. Go say hello.';
export const ALL_MET = 'That’s everyone. Two hundred sols of quiet, and now the bay is loud again. Thank you, surveyor.';
export const ALL_MET_TENZIN = 'Told you we’d still talk to you, PIP. Best little watchkeeper in the sector.';
export const PIP_WRENCH = 'They were dusty, Chief. And my microphones work just fine from across the bay.';
export const EARLY = 'You’re ahead of me. Okafor was right to pick Berth 5.';

export const DRONE_HELLO = {
  gull: 'GULL-3, orbital tender watch. PIP told me you actually say hello. Good to meet you in person, surveyor.',
  tern: 'TERN-2, exterior apron scout. Dust seals are holding and the plains look clear. Good hunting out there.',
  vesk: 'VESK-4, Mining Camp 04 telemetry. Core drill standing by on your command. Stay clear of the Warden vaults.',
};

// Looking in on the sleepers.
export const ASLEEP = {
  okafor: 'Commander Okafor. She sealed the vault last and set the four percent wake order for you.',
  vane: 'Dr. Vane. She heard something singing deep under Serath, and tried to answer it too fast.',
  lindqvist: 'Chief Lindqvist. He held the drive core together until the very minute the breaker threw.',
  tenzin: 'Pilot Tenzin. She named me, tuned the Ibis-7, and swore she saw wings out by Vespera.',
};

// Reactive suit-radio transmissions (PIP-1 and GULL-3) fired once per discovery or event.
// Each entry is an array of [speakerKind, line] beats ('pip' or 'gull').
export const RADIO = {
  vespera: [
    ['gull', 'Surveyor, GULL-3 here. That arch on Vespera predates Kestrel by millennia, and it resonates on Serath’s exact pitch.'],
    ['pip', 'So the singing crust reaches all the way into orbit. No wonder Vane couldn’t sleep.'],
  ],
  halcyon: [
    ['gull', 'Comet Halcyon! Its ion tail grazed the belt on Sol 125. That’s what excited the crystal mantle.'],
    ['pip', 'Every piece of this sector was built like one giant instrument. We were just standing inside it.'],
  ],
  monolith: [
    ['pip', 'That obsidian polyhedron isn’t ours. Its pulse just flooded your suit shields with clean harmonic charge.'],
  ],
  observatory: [
    ['pip', 'Look at those three spinning rings: Serath, Vespera, and Halcyon. Someone mapped this sky long before Kestrel landed.'],
  ],
  overlordEngage: [
    ['pip', 'Massive sentinel signature waking at the Sovereign Vault! Watch its rotating shields and aim for the optics.'],
  ],
  overlordDown: [
    ['pip', 'Overlord down! I’m pulling a header from its wreck: First Choir Quarantine Network. They were guarding the Sungold veins.'],
    ['gull', 'That explains Sol 126. Vane’s drill tripped an ancient planetary alarm, not a malfunction.'],
  ],
  raiderAlert: [
    ['gull', 'Bandits on belt scope! Automated crimson interceptors locking onto the Ibis-7. Barrel roll to shed their plasma!'],
  ],
  acePilot: [
    ['gull', 'Clean splash! Tenzin is going to frame that gun-cam telemetry the minute she wakes up.'],
  ],
  stormFirst: [
    ['pip', 'Crystal Storm rolling in! The atmosphere is supercharged like Sol 126. Ride the surge with your jetpack and beam!'],
  ],
  geyserFirst: [
    ['pip', 'Thermal updraft! Serath’s piezo vents recharge suit cells on the way up. Ride them onto the high mesas!'],
  ],
  wellMystery: [
    ['pip', 'The Dry Well didn’t evaporate. The mantle cavity pulled the water table straight down when the chord shattered.'],
  ],
  songFirst: [
    ['pip', 'Wait, did you hear that? That creature is singing a pure interval from the lost mantle chord.'],
  ],
  songbookFull: [
    ['pip', 'All three voices recorded: Strider, Skyray, and Glimmer. Play the whole song at the Choir Spire and watch the horizon.'],
  ],
  leviathanDistant: [
    ['pip', 'Did the sky just answer? Something colossal is singing beyond the western mesas.'],
  ],
  leviathanCall: [
    ['pip', 'The twilight is dropping all across the basin. She heard the song, surveyor. Look up.'],
  ],
  leviathanRide: [
    ['pip', 'You’re actually flying on her back. Vane spent three seasons dreaming of this moment. Hold on and enjoy the view.'],
  ],
  evaFirst: [
    ['pip', 'You’re outside the hull. Tether looks green from down here, though my gyro is nervous on your behalf.'],
  ],
  orbitFirst: [
    ['gull', 'Ibis-7, welcome to the Serath belt. GULL-3 on Shearwater flight watch. Watch for crystal veins and rogue wings.'],
  ],
  shieldRecall: [
    ['pip', 'Emergency recall caught you! Suit shields are cycling back up. Take a breath, your pack is intact.'],
  ],
  arcadeFirst: [
    ['pip', 'Ha! Tenzin wired that Sky Run cabinet straight into the reserve bus. Even on four percent power it kept its high scores.'],
  ],
  trophiesThree: [
    ['pip', 'Have you seen the Relic Pedestal in the bay? Three holographic crests are glowing now. Kestrel feels alive again.'],
  ],
  midpoint: [
    ['pip', 'Can I tell you something? I stayed awake all two hundred sols humming to the cryo bay so it wouldn’t feel empty.'],
    ['pip', 'Do you think they’ll still talk to me once they’re up? Tenzin always did.'],
  ],
  worldGeode: [
    ['pip', 'Storm discharge just fused a volatile geode onto the plains! Follow the golden flare and shatter it for high-grade ore.'],
  ],
  worldPod: [
    ['gull', 'Heads up down there! One of our Sol 126 supply pods finally decayed out of orbit. Track the cyan flare to salvage it.'],
  ],
  sovereignAce: [
    ['gull', 'Splash one Sovereign Ace! That crimson wing leader chased Tenzin out of the belt on Sol 125!'],
    ['pip', 'Wait until Tenzin sees that flight recorder. The belt belongs to Ibis-7 now!'],
  ],
  echoAll: [
    ['gull', 'All five belt Echo Shards recovered! The whole harmonic ring is singing cleanly across the orbital corridor.'],
  ],
  carillon: [
    ['gull', 'Five crystal tones rung clear across Hangar Bay. Even Shearwater’s ribs are humming along with Serath now.'],
  ],
};

// Short atmospheric voice excerpts spoken when recovering a Cabin Log in-world.
export const LOG_EXCERPTS = {
  cabin1: 'Sol 126, Okafor logging. Four berths sealed. If reserve hits four percent, wake Berth 5. We need someone who listens.',
  cabin2: 'Sol 125, Vane logging. The mantle wasn’t empty rock. Something answered my drill, and the great singer fled past the mesas.',
  cabin3: 'Sol 125, Lindqvist logging. A counter-wave climbed straight out of the valley and locked the drive core. PIP is still humming.',
  cabin4: 'Sol 125, Tenzin logging. Crimson wings shadowed me near Vespera Shard. I dropped six beacon rings so you can find us in the dark.',
};

// The crew, up at last. Each says the next line every time they are asked.
export const CREW_TALK = {
  okafor: [
    'Berth 5. I signed your wake directive at two in the morning on Sol 126, hoping we’d never need it. Thank you.',
    `${capital(words(SLEPT))} sols of dispatches waiting, and I still came straight to the window to watch the aurora.`,
    'Vane pushed the drill too hard, and I let her. You fixed our mistake by listening to Serath instead of forcing it.',
    'I’ve commanded a lot of quiet outposts. I like Kestrel much better when the valley is singing.',
    'The frontier is yours to chart now, surveyor. Whatever the First Choir built out here, we’ll study it together.',
  ],
  vane: [
    'You retuned the mantle by ear? I wrote a forty-page monograph proving that required a megawatt exciter.',
    'I have to admit it: my Sol 125 drill triggered the Sentinel quarantine. I tried to take a song that had to be asked for.',
    'Listen at dusk and you’ll feel the fifths vibrating right through your boots. The whole planet is breathing again.',
    'If you ever hear the great singer out past the mesas, gather the plains voices and call her. I never had the nerve.',
    'Every crystal vein in this valley is an heirloom of the First Choir. Thank you for saving it from my impatience.',
  ],
  lindqvist: [
    'Who threw the main breaker in the cryo vault? You? Good. It always did stick when the frost got thick.',
    'I swear I could hear the Shearwater drive core phase-lock right through my cryo lid. Cleanest hum I’ve heard in ten years.',
    'Someone kept polishing my torque wrenches for two hundred sols. Don’t tell PIP-1 I noticed; its dome will glow for a week.',
    'I checked the reserve bus too. Tenzin spliced that Sky Run cabinet straight past my fuse box. Unbelievable.',
    'If you build upgrades at the workbench, let me inspect the welds later. Not bad for a surveyor.',
  ],
  tenzin: [
    'You flew my Ibis-7 through the belt and landed her on the Shearwater? Don’t tell me how close you shaved the chevrons.',
    'PIP told me you stopped to say hello before you even left the bay. That mattered. Two hundred sols is a long watch alone.',
    'I left those six belt rings in case the relays went dark. Glad someone actually threaded them.',
    'If you want to test the rover dampers on my old apron circuit, the start gate is still lit east of the pad.',
    'Whenever you’re ready for another belt run, the flight deck is yours. Just bring my ship back in one piece.',
  ],
};

// Milestone-reactive extra lines appended dynamically to each officer's talk pool!
export const CREW_REACTS = {
  okafor: {
    overlord: 'You brought down the Sovereign Overlord solo? That quarantine network was the real reason we sealed the vault.',
    vespera: 'Syncing the Vespera Shard arch proved our mantle signal reaches orbit. Command is going to lose their minds.',
    trophies: 'Look at the Relic Pedestal in the corner. You turned an emergency recovery into a legend.',
  },
  vane: {
    observatory: 'The Sunken Observatory astrolabe tracks Serath, Vespera, and Halcyon together! We are standing in a prehistoric star-harp.',
    monolith: 'You awakened the Obsidian Monolith? Its resonant field matches the deep-mantle quartz peak to four decimal places.',
    leviathan: 'You rode the Sky Leviathan! I saw her silhouette cross the aurora and nearly dropped my mug.',
  },
  lindqvist: {
    overlord: 'Three Warden Cores from the Overlord? That Sentinel armor alloy is older than half the stars on our charts.',
    tinkerer: 'You crafted every single workbench upgrade? Forget surveyor, I’m transferring you to Engineering.',
    hullSurvey: 'Thank you for aligning all five outer hull sensors on that tether. Shearwater hasn’t flown this true since launch.',
  },
  tenzin: {
    acePilot: 'GULL-3 showed me your dogfight tape against those crimson belt Raiders! Barrel-rolling plasma bolts in a utility lander!',
    halcyon: 'You grazed Cryo-Comet Halcyon’s ion tail in my shuttle? Remind me to buy you a double espresso in the Wardroom.',
    circuit: 'There used to be a rover circuit record with my name on it. Had. Had my name on it.',
    arcade: 'Wait, you found my Sky Run cabinet in the bay? Tell me you didn’t beat my Gold medal times.',
  },
};

function words(n) {
  const small = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
  const rest = n % 100;
  return `${small[Math.floor(n / 100)]} hundred${rest ? ` and ${small[rest] ?? rest}` : ''}`;
}
function capital(s) { return s[0].toUpperCase() + s.slice(1); }
