// Everything people say. PIP-1 wakes the surveyor, shows them out of the door
// and stays on the suit radio; the crew have a few words once they are up.
// Lines never name a key or a button: the prompts do that.

export const SOL = 337; // the date the surveyor wakes
const SLEPT = 211;

// Typed out in the dark, before the surveyor's eyes open.
export const TERMINAL = [
  'KESTREL OUTPOST · CRYO VAULT',
  `SOL ${SOL}`,
  'RESERVE POWER 4%',
  'ONE BERTH CAN BE WOKEN',
  'WAKING BERTH 5: SURVEYOR',
];

export const WAKING = {
  meet: `There you are. Easy now. You’ve been asleep for ${words(SLEPT)} sols.`,
  wipe: 'Your glass is iced over. Give it a wipe.',
  open: 'That’s better. Come out when your legs feel like yours.',
  chose: 'I had enough power to wake one of you. You’re the surveyor, so I picked you.',
  breaker: 'The main breaker tripped, and I don’t have hands. You do.',
  lights: 'Oh, that’s lovely. I had forgotten what colour the walls were.',
  others: 'The others stay asleep until the grid can carry them. That part is up to us.',
  lift: 'Hop on the lift. I’ll drive.',
  why: 'The crystals under this valley lost their tune, and they took our power with them.',
  bright: 'Mind your eyes. It’s bright up there.',
  welcome: 'Welcome to Kestrel. Come and say hello properly. We never did.',
};

// What the captions call PIP-1 until someone thinks to say hello.
export const STRANGER = 'STATION DRONE';

// Said when a task becomes the next one, by task id.
export const NEXT = {
  t_drone: 'Come and say hello properly. We never did.',
  t_holo: 'PIP-1. Very pleased to meet you. Follow me, I want to show you something.',
  t_out: 'That’s the lattice. Five crystals, five notes, and right now they can’t agree on one. Come on, I’ll walk you to the door.',
  t_mining: 'I can hear you on the suit radio from here. Mining Camp 04 went quiet when we did. Take the rover, it’s been waiting too.',
  t_crystals: 'The camp is drawing power again. Now the crystals. Scan three kinds, so we know which notes we still have.',
  t_toy: 'Three notes logged. You’ve earned a break. Put an orb through a hoop, or take the rover round the gates. Tenzin swore by it.',
  t_well: 'There’s an old well behind the camp. Lindqvist heard something down it once. Have a look for me.',
  t_liftoff: 'The ground half is listening. The other half is up in orbit. The shuttle is fuelled, and it still smells of Tenzin’s coffee.',
  t_gates: 'Tenzin hung rings along the way up. Fly through three and your suit will learn the road.',
  t_relay: 'There’s a dead relay up there, KSO-R4. It was the last thing to talk to us. See what it was trying to say.',
  t_dock: 'It said welcome back. I’m choosing to take that personally. Now the Shearwater. Come in slow, and it will catch you.',
  t_assay: 'My friend GULL-3 lives up there. Take your scans to the Survey Lab, and the arch will play them as one chord.',
  t_logs: 'The crew left logs in their cabins. Read a couple. It’s nice to know people before you wake them.',
  t_core: 'The drive core is what will carry the note. It’s at the back, on the lower deck. Nudge it awake.',
  t_eva: 'The hull has five sensors, and they’ve all drifted. You’ll have to go outside. Clip the tether, please.',
  t_synth: 'Now we tune. Listen to the crystals and play back what they tell you. I’ve been humming it wrong for two hundred sols.',
  t_survey: 'It’s in tune up there. Now the ground has to know where everything stands. Find me five landmarks.',
  t_finale: 'That’s all of it. The bridge, the big table, and then everyone hears it at once.',
};

// The same tasks when nobody has just finished the one before.
export const AGAIN = {
  t_holo: 'I still want to show you the table in the pod.',
  t_out: 'The way out is beside the big window. The doors know you.',
  t_crystals: 'We’re after three kinds of crystal. A radar pulse will point them out.',
  t_toy: 'You were going to take a break. Orbs through hoops, or the rover round the gates.',
  t_dock: 'The Shearwater is waiting. Come in slow, and it will catch you.',
};

// The first time outside, while the locker by the ramp is still shut.
export const KIT = 'See the pillar of light by the ramp? There’s a supply locker under it. You’ll want what’s inside.';

// The card that comes up as the aurora does.
export const DAWN = ['OPERATION HARMONIC DAWN', 'Serath Is Awake', 'The whole valley is singing. Look up.'];

export const BACK = 'Welcome back. I kept your place.';
export const DONE = 'Kestrel is at full power. Oh, you should come home. They’re waking up.';
export const HOME = 'Welcome home. Everyone’s up. Go and say hello.';
export const ALL_MET = 'That’s everyone. Thank you, surveyor. I’m so glad I picked you.';
export const EARLY = 'You’re ahead of me. I like that in a surveyor.';

// Looking in on the sleepers.
export const ASLEEP = {
  okafor: 'That’s Okafor, our commander. Warm enough, and dreaming, I think.',
  vane: 'That’s Vane. The crystals are what Vane came here for. You two would get on.',
  lindqvist: 'That’s Lindqvist, who keeps everything here running. Usually.',
  tenzin: 'That’s Tenzin, the pilot. Tenzin named me.',
};

// The crew, up at last. Each says the next line every time they are asked.
export const CREW_TALK = {
  okafor: [
    'You must be the surveyor. I signed your orders, and then I slept through them. Thank you.',
    `${capital(words(SLEPT))} sols of messages to answer. So I came to look at the sky instead.`,
    'I’ve commanded a lot of quiet stations. I like this one better loud.',
  ],
  vane: [
    'You tuned the lattice by ear? I wrote a whole paper on why that couldn’t be done.',
    'It’s singing in fifths again. Go outside at dusk and you’ll feel it in your boots.',
    'If you see the big one out past the mesas, sing to her. I never had the nerve.',
  ],
  lindqvist: [
    'Who pulled the main breaker? That was you? Good. It sticks.',
    'I could hear the drive core through the ice. It sounded happy.',
    'Someone has been polishing my wrenches. It wasn’t you, was it. It was the drone.',
  ],
  tenzin: [
    'You flew my shuttle. No, don’t tell me how the landing went.',
    'PIP told me you stopped to say hello. That was kind. Most people forget.',
    'There’s a lap record on the rover circuit with my name on it. Had. Had my name on it.',
  ],
};

function words(n) {
  const small = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
  const rest = n % 100;
  return `${small[Math.floor(n / 100)]} hundred${rest ? ` and ${small[rest] ?? rest}` : ''}`;
}
function capital(s) { return s[0].toUpperCase() + s.slice(1); }
