// Every number that shapes the game, in one place, so it can be changed without touching game code.
// Values marked "Unity" are copied from the Unity project's GameTuning.asset / scripts so the HTML5 version
// starts with the same balance. Change them here and reload the page.
// the long goal list (new, proposed; all numbers and rewards). Each entry: [n, stage]; stage = about the level it is
// reached at, which orders the list and sets the reward
function buildGoals(first) {
  const fmt = n => n.toLocaleString('en-US');
  const ord = n => n + (['th', 'st', 'nd', 'rd'][n % 10 > 3 || [11, 12, 13].includes(n % 100) ? 0 : n % 10]);
  const kitchens = ['Bigger kitchen', 'Kitchen upgrade 2', 'Master chef kitchen', 'Kitchen extension: right', 'Kitchen extension: left'];
  const tiers = ['Tablecloths and napkins', 'Candles and flowers', 'Fine dining'];
  const kinds = {
    served: { text: n => `Serve ${fmt(n)} guests`, at: [10, 15, 40, 50, 75, 125, 150, 200, 250, 300, 350, 400, 500, 600, 750, 900, 1000, 1250, 1500, 1750, 2000, 2500, 3000, 3500, 4000, 5000, 6000, 7500, 10000, 12500, 15000].map(n => [n, Math.sqrt(2 * n)]) },
    revenue: { text: n => `Earn $${fmt(n)} in total`, at: [100, 250, 500, 750, 1000, 1500, 2000, 3000, 4000, 5000, 6000, 7500, 10000, 12500, 15000, 20000, 25000, 30000, 40000, 50000, 60000, 75000, 100000, 150000, 200000, 250000].map(n => [n, Math.sqrt(n / 5)]) },
    level: { text: n => `Reach level ${n}`, at: [2, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 22, 24, 25, 26, 28, 30, 32, 35, 38, 40, 42, 45, 48, 50].map(n => [n, n]) },
    day: { text: n => `Reach day ${n}`, at: [2, 4, 5, 6, 7, 8, 10, 12, 14, 15, 20, 25, 30, 35, 40, 45, 50, 60, 75, 90, 100].map(n => [n, n * 0.9]) },
    play: { text: n => n < 60 ? `Play for ${n} minutes` : `Play for ${n / 60} hour${n > 60 ? 's' : ''}`, at: [[10, 3], [30, 7], [60, 12], [120, 18], [180, 24], [300, 32], [600, 45], [900, 55], [1200, 65]] },
    tables: { text: n => `Buy a ${ord(n)} table (Shop)`, at: [[4, 3], [5, 4]] },
    seats: { text: n => `Have ${n} tables in your restaurant`, at: [[6, 13], [8, 17], [10, 20], [15, 30], [20, 35], [25, 40], [30, 45], [35, 48], [40, 52], [43, 55]] },
    waiters: { text: n => `Hire ${n} waiters (Staff)`, at: [[2, 6], [3, 9], [4, 12], [6, 34], [8, 38], [10, 50], [12, 55]] },
    chefs: { text: n => n === 1 ? 'Hire a chef (Staff)' : `Hire ${n} chefs (Staff)`, at: [[1, 5], [2, 9], [3, 13], [4, 17], [6, 45], [8, 55]] },
    foreign: { text: n => n === 1 ? 'Hire a chef from another country' : `Hire ${n} chefs from other countries`, at: [[1, 11], [2, 16], [3, 21], [4, 26]] },
    decor: { text: n => `Own ${n} decorations (Shop)`, at: [[2, 6], [3, 8], [4, 10], [5, 12], [6, 14], [8, 18], [9, 20], [10, 22], [11, 24]] },
    reno: { text: n => n === 1 ? 'Build a part of the bigger restaurant (Shop)' : `Build ${n} parts of the bigger restaurant`, at: [[1, 16], [2, 20], [3, 26], [4, 30], [5, 34], [6, 40], [7, 46], [8, 52]] },
    kitchen: { text: n => `Build: ${kitchens[n - 1]} (Shop)`, at: [[1, 18], [2, 25], [3, 33], [4, 42], [5, 50]] },
    tier: { text: n => `Table settings: ${tiers[n - 1]} (Shop)`, at: [[1, 8], [2, 15], [3, 24]] },
    patio: { text: () => 'Open the outdoor seating (Shop)', at: [[1, 13]] },
    equip: { text: n => n === 1 ? 'Buy kitchen equipment (Shop)' : `Own ${n} pieces of kitchen equipment`, at: [[1, 6], [2, 9], [3, 12], [4, 15], [5, 18]] },
    five: { text: n => n === 1 ? 'Get a 5-star review' : `Get ${fmt(n)} five-star reviews`, at: [[1, 3], [10, 8], [25, 14], [50, 21], [100, 29], [250, 41], [500, 51]] },
    special: { text: n => n === 1 ? 'Make a special guest happy (critic, VIP or birthday)' : `Make ${n} special guests happy`, at: [[3, 9]] },     // (one only: the owner wants at most 200 goals)
    rating: { text: n => `Reach ${n} stars (from 10 reviews)`, at: [[4, 7], [4.5, 13], [4.8, 23]] },
    services: { text: n => n === 1 ? 'Open delivery or the drive-thru (Shop)' : 'Run both delivery and the drive-thru', at: [[1, 22], [2, 30]] },
  };
  const taken = new Set(first.map(g => g.kind + ':' + g.n));
  const list = [...first];
  for (const [kind, k] of Object.entries(kinds)) for (const [n, stage] of k.at) {
    if (taken.has(kind + ':' + n)) continue;
    const reward = Math.max(20, Math.round((20 + 10 * stage + 0.25 * stage * stage) / 5) * 5);
    list.push({ id: `g_${kind}${n}`, text: k.text(n), kind, n, reward, stage });
  }
  return list.sort((a, b) => a.stage - b.stage);   // (a stable sort: same stage keeps the order above)
}

export const TUNING = {
  economy: {
    startCash: 50,                 // Unity: GameManager.DefaultStartingCash
    burntPayFactor: 0.5,           // Unity: Order.PriceFactor, a burnt dish pays half
    xpBonusPerOrder: 5,            // Unity: XP per paid order = price + 5
    xpBase: 20,                    // Unity GameTuning: XP for next level = xpBase + xpPerLevel x level
    xpPerLevel: 15,
    // cash reward on reaching a level (asked for by the owner: level 2 = $15, 4 = $20, 5 = $23):
    // round(levelCashBase + levelCashPerLevel x level)
    levelCashBase: 10,
    levelCashPerLevel: 2.5,
  },
  guests: {
    spawnInterval: [14, 24],       // Unity GameTuning: seconds between guests (random in range)
    firstDelay: 4,
    maxGuests: 8,
    onlySpawnWhenSeatFree: true,   // Unity GameTuning: never send a guest who has no seat
    chooseTime: [2, 4],            // Unity CustomerSettings
    eatTime: [4, 6],               // (faster, asked for by the owner; Unity CustomerSettings had 6..10)
    walkSpeed: 2.3,
    // with waiters the restaurant is busier (asked for by the owner; numbers new, proposed):
    // each waiter makes the time between guests x0.75 (never below x0.4), and guests walk in faster
    waiterArrival: 0.75,
    waiterArrivalMin: 0.4,
    walkSpeedWithWaiter: 3.4,
  },
  patience: {                      // seconds. Asked for by the owner ("guest ka sabr ziyada kardo"); numbers new, proposed
    menu: 80,                      // (Unity GameTuning had 45)
    order: 80,                     // (45)
    food: 150,                     // (100)
  },
  solo: {                          // help until the first worker is hired (Unity GameTuning)
    enabled: true,
    arrivalMultiplier: 1.6,        // 19 s average becomes about 30 s
    patienceMultiplier: 1.5,
    freezePatienceDuringTutorial: true,
  },
  cooking: {
    holdTime: { Chop: 2.4, Mix: 2.4, Pour: 1.0, Fridge: 0.8 },   // seconds of holding at the prep table / drinks
    cookTimeMin: 4,                // a cooker step takes the dish's prepTime (Unity data), at least this
    grace: 6,                      // Unity CookingStation.Grace: seconds the food stays perfect
    burnTime: 6,                   // Unity CookingStation.BurnTime: then it burns for this long
    passSlots: 4,
  },
  staff: {
    // the first 4 of each from Unity GameTuning. More are unlocked by building (asked for by the owner; new, proposed
    // prices): floor 2 lets you hire 4 more waiters and floor 3 another 4; each kitchen extension 2 more chefs
    waiterHire: [70, 180, 300, 450, 600, 700, 800, 900, 1100, 1200, 1300, 1400],
    chefHire: [100, 220, 360, 540, 750, 900, 1100, 1300],
    waiterBase: 4, waitersPerFloor: 4,
    chefBase: 4, chefsPerExtension: 2,
    waiterSpeed: 3.0,
    chefSpeed: 2.8,
    chefWorkSpeed: 0.75,               // a hired chef works at 75% of the player's speed
    // what a waiter does next (fix, new, proposed: menus used to come last, so in a busy hour new guests never got one):
    // whoever has used up most of their patience first. A dirty table counts as `dirty` of a guest's patience, `dirtyFull`
    // when no seat is free; a guest past `urgent` goes before the dishes on the counter
    waiterOrder: { dirty: 0.25, dirtyFull: 0.55, urgent: 0.6 },
  },
  shop: {
    tableCosts: [60, 120, 200],        // Unity: Extra Table + 2 Chairs = $60 (later tables are new, proposed)
    startTables: 2,
    // table settings (asked for by the owner; new, proposed): every table gets them; guests pay `tip` more per dish
    tableTiers: [
      { name: 'Tablecloths and napkins', icon: '🧺', cost: 150, tip: 0.05 },
      { name: 'Candles and flowers', icon: '🕯️', cost: 350, tip: 0.10 },
      { name: 'Fine dining', icon: '🥂', cost: 700, tip: 0.15 },
    ],
    // outdoor seating (asked for by the owner; new, proposed): two tables with umbrellas on the footpath
    // the family lounge (asked for by the owner; numbers new, proposed): a big room past the right
    // room (which has to be built first) with four tables for five, where families come in together, eat their courses
    // together and leave together. extraGuests: how many more guests may be in at once with the lounge
    family: { cost: 900, icon: '👨‍👩‍👧', name: 'Family lounge', about: 'A big room of its own past the right room: 4 long tables with 5 chairs each, a mural and a play corner. Families of 4 or 5 come in together, eat together and leave together.', extraGuests: 10, chance: 0.6, size: [4, 5], kidScale: 0.72, everySec: 20,
      // with staff (lounge or not), nobody new is sent while the team is behind (new, proposed: without this most guests walked out).
      // guests the team can look after = team + the smaller of waiters and chefs + kitchen upgrades + 1 per player; a
      // family comes when it fits in that; single guests wait outside while people inside used up waitShare of their patience
      pace: { team: 4, perPlayer: 1, waitShare: 0.35 } },
    patio: { cost: 450, icon: '⛱️', name: 'Outdoor seating', about: 'Two tables with umbrellas and planters on the footpath out front. More seats, and people walking by see your guests.' },
  },
  // kitchen equipment (asked for by the owner; new, proposed prices): each piece makes its steps faster, for you and
  // your chefs. `station`/`dx`: where it stands on the worktop (beside that station)
  equipment: [
    { id: 'knives', name: 'Chef knife block', icon: '🔪', cost: 150, steps: ['Chop'], speed: 1.3, station: 'prep', dx: 0.52, about: 'Sharp knives: chopping is 30% faster.' },
    { id: 'mixer', name: 'Stand mixer', icon: '🥣', cost: 200, steps: ['Mix'], speed: 1.3, station: 'prep', dx: -0.5, about: 'Mixing is 30% faster.' },
    { id: 'cooker', name: 'Pressure cooker', icon: '🍲', cost: 280, steps: ['Boil'], speed: 1.25, station: 'stove', dx: 0.55, about: 'Boiling is 25% faster.' },
    { id: 'timer', name: 'Timer and tongs', icon: '⏲️', cost: 320, steps: ['Fry', 'Grill', 'Bake'], speed: 1.2, station: 'fryer', dx: 0.55, about: 'Frying, grilling and baking are 20% faster.' },
    { id: 'ice', name: 'Ice machine', icon: '🧊', cost: 220, steps: ['Pour', 'Fridge'], speed: 1.4, station: 'drinks', dx: -0.45, about: 'Drinks are 40% faster.' },
  ],
  // renovation (asked for by the owner; new, proposed prices, not from Unity). Every piece makes guests a little more
  // patient: + patiencePerPiece of their waiting time (8 pieces = +24%). The builders take buildSeconds.
  decor: {
    items: [
      { id: 'painting', name: 'Framed painting', icon: '🖼️', cost: 40, about: 'A picture on the left wall.' },
      { id: 'plant', name: 'Big plant', icon: '🪴', cost: 50, about: 'A tall plant by the kitchen.' },
      { id: 'screen', name: 'Folding screen', icon: '🏮', cost: 70, about: 'A painted screen by the window.' },
      { id: 'rug', name: 'Dining room rug', icon: '🟥', cost: 80, about: 'A big patterned rug under the tables.' },
      { id: 'shelf', name: 'Plate shelf', icon: '🍽️', cost: 90, about: 'Fine plates and vases on the right wall.' },
      { id: 'lanterns', name: 'Paper lanterns', icon: '🏮', cost: 120, about: 'A string of glowing lanterns over the tables.' },
      { id: 'aquarium', name: 'Aquarium', icon: '🐠', cost: 250, about: 'A fish tank guests love to watch.' },
      { id: 'chandelier', name: 'Chandelier', icon: '💡', cost: 300, about: 'Candles and crystals over table 5.' },
      // regional decor (asked for by the owner; new, proposed prices): the piece depends on the country's region,
      // see regionDecor below for the names
      { id: 'rgCenter', regional: 0, icon: '🗿', cost: 160, about: 'A big piece from your region, in the middle of the dining room.' },
      { id: 'rgCeiling', regional: 1, icon: '🏮', cost: 140, about: 'Hangs from the ceiling between the tables.' },
      { id: 'rgDoor', regional: 2, icon: '🚪', cost: 180, about: 'A pair either side of the front door, seen from the street.' },
    ],
    // the names of the regional pieces: [centrepiece, ceiling, door pair] (new, proposed)
    regionDecor: {
      eastasia: ['Bonsai tree', 'Red paper lanterns', 'Guardian lions'],
      southasia: ['Brass urn with marigolds', 'Brass lamps', 'Tulsi plants in brass pots'],
      middleeast: ['Tiled fountain', 'Moroccan lamps', 'Brass floor lanterns'],
      europe: ['Wine barrel and bread', 'Iron wheel chandelier', 'Bay trees'],
      africa: ['Djembe drums', 'Woven basket lamps', 'Carved wooden figures'],
      latam: ['Cactus in a talavera pot', 'Star pinata', 'Agave pots'],
      namerica: ['Gumball machine', 'Ceiling fan', 'Barrel planters'],
      islands: ['Tiki carving', 'Glass fishing floats', 'Tiki torches'],
    },
    patiencePerPiece: 0.03,
    buildSeconds: 3.2,
  },
  // the bigger restaurant and the upper floors (asked for by the owner; new, proposed prices). Each one also lets
  // extraGuests more guests in at once. Floor 2 needs the bigger restaurant, floor 3 needs floor 2.
  reno: {
    items: [
      // new, proposed: the counter moves 1.3 m forward and an island with a second prep table and a second stove goes in
      { id: 'kitchen', name: 'Bigger kitchen', icon: '🍳', cost: 900, about: 'A bigger, brighter kitchen: tiled walls, a new floor and an island with a second prep table and a second stove, so two dishes can be chopped or boiled at once.' },
      // new, proposed: kitchen upgrades 2 and 3
      { id: 'kitchen2', name: 'Kitchen upgrade 2', icon: '🔥', cost: 1500, needs: 'kitchen', about: 'A second island with a second fryer and a second grill.' },
      { id: 'kitchen3', name: "Master chef kitchen", icon: '👨‍🍳', cost: 2500, needs: 'kitchen2', about: 'A real pro kitchen: steel extraction hood, pot rack with copper pans, tall fridge and mats. Every station cooks 20% faster.' },
      // new, proposed: the kitchen gets bigger (asked for by the owner): a new room with 3 more stations, and 2 more chefs to hire
      { id: 'kitchen4', name: 'Kitchen extension: right', icon: '🧱', cost: 3500, needs: 'kitchen3', about: 'The kitchen grows into a new room behind the right dining room: a second oven, a second drinks station and a third prep table. You can hire 2 more chefs.' },
      { id: 'kitchen5', name: 'Kitchen extension: left', icon: '🧱', cost: 4500, needs: 'kitchen4', about: 'Another new kitchen room, behind the left dining room: a third stove, fryer and grill. You can hire 2 more chefs.' },
      // the bigger restaurant: both sides on the ground floor, then floor 2 and its two sides, then floor 3 and its
      // two sides (asked for by the owner; the prices are new, proposed)
      { id: 'annex', name: 'Bigger restaurant: right', icon: '➡️', cost: 600, about: 'Take over the shop on the right: a second dining room with 4 tables.' },
      { id: 'groundL', name: 'Bigger restaurant: left', icon: '⬅️', cost: 700, about: 'Take over the shop on the left: another dining room with 4 tables.' },
      { id: 'floor2', name: 'Floor 2', icon: '🏢', cost: 1200, about: 'Build a second floor with stairs and 6 tables. You can hire 4 more waiters.', needs: ['annex', 'groundL'] },
      { id: 'floor2R', name: 'Floor 2: right', icon: '➡️', cost: 1400, about: 'Floor 2 grows over the right room: 4 more tables.', needs: 'floor2' },
      { id: 'floor2L', name: 'Floor 2: left', icon: '⬅️', cost: 1500, about: 'Floor 2 grows over the left room: 4 more tables.', needs: 'floor2' },
      { id: 'floor3', name: 'Floor 3', icon: '🏙️', cost: 2000, about: 'A third floor with 6 more tables. You can hire 4 more waiters.', needs: ['floor2R', 'floor2L'] },
      { id: 'floor3R', name: 'Floor 3: right', icon: '➡️', cost: 2200, about: 'Floor 3 grows over the right room: 4 more tables.', needs: 'floor3' },
      { id: 'floor3L', name: 'Floor 3: left', icon: '⬅️', cost: 2400, about: 'Floor 3 grows over the left room: 4 more tables.', needs: 'floor3' },
    ],
    chefKitchenSpeed: 1.2,             // new, proposed: the chef's kitchen cooks this much faster
    extraGuests: 4,
    buildSeconds: 4.5,
  },
  // the drive-thru and delivery (asked for by the owner; all numbers new, proposed)
  services: {
    items: [
      { id: 'delivery', name: 'Delivery', icon: '🛵', cost: 1200, about: 'Phone orders: cook them and put them on the delivery shelf by the door. Each delivery pays the dish plus a delivery fee.' },
      { id: 'drive', name: 'Drive-thru', icon: '🚗', cost: 1800, about: 'A drive-thru lane right round the restaurant, with 2 drive-thru staff: cars order at the speaker on the right, pay at the window in the back and get their food at the window in the left room. Needs the left room.' },
    ],
    driveInterval: [35, 60],           // seconds between cars, while open
    deliveryInterval: [45, 80],        // seconds between phone orders, while open
    drivePatience: 100,                // seconds a car waits for its food
    driveStagePatience: 40,            // seconds a car waits at the speaker or the till (new, proposed)
    driveQueue: 3,                     // cars in the drive-thru lane at once (new, proposed)
    carGap: 4.6,                       // metres between cars queueing in the lane (new, proposed)
    deliveryPatience: 150,             // seconds a delivery may take
    deliveryFee: 3,                    // extra $ per delivery
  },
  // chefs from other countries: one more may be hired at each of these levels; each adds their country's dishes to
  // the menu (asked for by the owner: from level 10, up to 4; levels after 10 and the costs are new, proposed)
  foreignChefs: { levels: [10, 15, 20, 25], costs: [800, 1200, 1600, 2000] },
  // three more dishes per country (data/dishes_extra.json), one at each of these levels (new, proposed);
  // prepTime: seconds per $ of price for the new dishes (new, proposed)
  dishes: { unlockLevels: [3, 6, 10], prepPerDollar: 0.5 },
  // courses (asked for by the owner: "people first eat starter, food, drinks, sweet, then go"; new, proposed): every
  // guest orders these one after the other, each one ordered, cooked, served and eaten on its own; they pay for all of
  // them at the end. The guest you meet in the tutorial orders only the main dish. drinkFallback: for countries
  // whose menu has no drink
  courses: {
    order: ['starter', 'main', 'drink', 'sweet'],
    drinkFallback: { name: 'Fresh Lemonade', method: 'Mix', icon: 'lemonade', price: 3, prepTime: 2, drink: true, steps: [], plate: '#f4e04d', ingredients: [{ name: 'Lemon', cost: 1, amount: 1 }] },
    drinkTime: [5, 7],                 // seconds to finish a drink (two or three sips; faster, asked for by the owner)
  },
  // the serving tray (asked for by the owner; new, proposed): you and the waiters carry up to `size` dishes at once
  // (changed, asked for by the owner: the dishes were too small on the tray and too big on the table)
  tray: { size: 3, dishScale: 0.6, trayScale: 1.25, slots: [[-0.2, 0.1], [0.2, 0.1], [0, -0.21]] },
  tableDishScale: 1.0,                 // a dish served on the table (was 1.25)
  // the cartoon look (asked for by the owner; CrazyGames asks for one consistent style; numbers new, proposed):
  // colours kept bright (neutral tone mapping instead of the filmic one), more soft sky light and a gentler sun so
  // the shadows are light, and thin dark outlines round every shape (not on the "low" graphics setting)
  look: { toneMapping: 'neutral', exposure: 1.0, hemi: 1.3, sun: 0.75,
    outline: { on: true, color: '#3a2618', strength: 0.8, from: 0.04, to: 0.14, fadeNear: 22, fadeFar: 55 } },
  // phones and tablets (asked for by the owner; new, proposed): how fast a finger drag turns the camera
  // the walking joystick (fix for "movement on mobile is not right"; new, proposed): straightDeg = a thumb this close to
  // straight up / down / left / right walks exactly straight; fullAt = how far to push for full speed (1 = the rim);
  // camSwing = how fast the camera swings in behind the chef while walking (the keyboard uses 1.6)
  // star rating and reviews (asked for by the owner; all numbers new, proposed). waitSteps: a guest who used up more than
  // this share of their patience takes one star off for each step passed; burntMax: at most this many stars off for
  // burnt dishes; remember: the rating is the average of the last so many reviews; show: reviews kept to read;
  // arrivalPerStar: each star above `neutral` makes the time between guests this much shorter (below: longer), once
  // there are minReviews reviews
  reviews: { waitSteps: [0.45, 0.65, 0.85], burntMax: 2, remember: 30, show: 12, minReviews: 5, neutral: 3.5, arrivalPerStar: 0.13, milestones: [4, 4.5, 4.8] },
  // special guests (phase 2, asked for by the owner; numbers new, proposed): one at a time, from level minLevel, every
  // everySec seconds of open time. patience: how long they wait compared with other guests. critic: the review counts
  // as weight reviews, reward = cash for [4, 5] stars; vip: pays pay times the price; party: gift = cash per guest from
  // 4 stars. props: where the cake and balloons stand on a long and on a small table (x, y, z from the table's middle, turn, size)
  // (more often, asked for by the owner: it was one at a time, first 30, then 70 to 110 seconds after the last one had
  // left, which came to one a day.) atOnce: visits at the same time; first: seconds after opening, every day.
  // groupChance: how often a critic brings their team and a VIP their family (asked for by the owner); groupSize: how
  // many people then, the special guest included (fewer when there is no room). color: the name over their head
  special: { minLevel: 2, atOnce: 2, first: 12, everySec: [40, 60], lastMinutes: 75, holdSeconds: 30, carpet: [0, 10.35], groupSize: [3, 4],
    critic: { weight: 5, patience: 0.9, reward: [40, 80], groupChance: 0.35, label: 'Food Critic', color: '#a3243a' },
    vip: { pay: 3, patience: 0.8, groupChance: 0.35, label: 'VIP', color: '#6a32b8' },
    party: { label: 'Birthday Party', color: '#e0468a', patience: 1.15, gift: 15, cheerSeconds: 5, propsLong: { cake: [0.07, 0.78, 0, 0, 1.25], balloons: [-0.9, 0.78, 0] }, propsSmall: { cake: [0, 0.79, 0.34], balloons: [0, 0.78, -0.42] } } },
  // more fun with friends (phase 3, asked for by the owner; numbers new, proposed). emotes: seconds each one lasts;
  // colors: the names over the players' heads, host first; points: what counts for "best chef of the day"
  friends: { nameLength: 12, emotes: { wave: 2.6, thumbs: 2.4, clap: 2.6, dance: 5 }, emoteEvery: 0.8,
    colors: ['#c9581a', '#1f7ac2', '#2a8f4b', '#a83c9b', '#a8821a'],
    points: { menu: 1, order: 1, cook: 2, serve: 2, clear: 1 },
    // chat (asked for by the owner; numbers and ready-made messages new, proposed): length = letters in a message, every =
    // seconds between two messages of one player, showSeconds = how long a new one stays when the chat is closed
    chat: { length: 100, every: 0.7, showSeconds: 10, keep: 40, talkSeconds: 3, quick: ['Help me!', 'Food is ready', 'I will cook', 'I will serve', 'Good job!'],
      colors: ['#ffb27a', '#8fd0ff', '#96e6a8', '#f0a8e6', '#f2d479'] } },
  // rush hour (phase 4, asked for by the owner; numbers new, proposed, and gentle): from level minLevel, one for every
  // perHours opening hours, `hours` game hours long, at a random time every day (asked for by the owner), but not in the
  // first `after` and the last `before` game minutes. arrival: the time between guests is this much shorter; room: guests
  // the team may have extra; pay: how much more a dish costs; patience: guests wait longer; bonus / bonusCalm: cash per
  // guest served, the second when nobody left unhappy; hurry: cooking and the staff's walking go this much faster
  // (without it a busy kitchen earned less in a rush than on a quiet day); lamp: where it stands, from the ticket stand
  rush: { minLevel: 2, perHours: 8, hours: 2, after: 45, before: 30, warnSeconds: 8, leastSeconds: 12, arrival: 0.55, room: 1, hurry: 1.6, pay: 0.25, patience: 1.25, bonus: 1, bonusCalm: 3, lamp: [0.62, 0, 0] },
  // the serve combo (phase 4, asked for by the owner: x2, x3; numbers new, proposed): x2 from the at[0]th dish the players
  // serve, x3 from the at[1]th, each within `seconds` of the one before. tip: $ for each dish at x2 (twice that at x3),
  // times rushTimes in a rush hour
  combo: { at: [3, 7], seconds: 30, tip: 2, rushTimes: 2 },
  mobile: { lookSpeed: 1.0, straightDeg: 14, fullAt: 0.8, camSwing: 0.6 },
  // playing with friends (asked for by the owner: one player hosts, at most 5 in a restaurant including the host;
  // the host may set a lower limit, never a higher one). Everyone works in the host's restaurant with the host's
  // money; friends may use the shop only when the host switches it on (off at first).
  // sendRate (new, proposed): how many times a second the host sends what everyone sees.
  net: { maxPlayers: 5, minPlayers: 2, allowShopAtStart: false, sendRate: 10,
    // servers that help two internet connections find each other. The relay ("turn:") server has its own file, js/relay.js: it
    // needs an account, and without one some networks (school, some mobile internet) cannot connect to each other
    ice: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }] },
  // order tickets: the waiter (or you) writes the order down, then the ticket flies to the stand on the counter
  tickets: { writeSeconds: 1.6, flySeconds: 0.9 },
  player: { speed: 4.4 },
  // the working day. Asked for by the owner (changed, was 1 game hour = 3 real minutes): 1 real minute = 3 game hours,
  // so 1 game hour = 20 real seconds; open 12:00 to 20:00 by default (one opening day is 8 h x 20 s = 160 real
  // seconds). The owner can change the hours on the board outside.
  // small goals with a cash reward (new, proposed): three at a time on the left, the next one comes in when one is done.
  // The first 8 are the original ones (their ids stay, saves keep them); buildGoals adds about 170 more (asked for by the
  // owner: "goals banado 200 tak"), ordered by `stage`, roughly the level a player reaches them at
  goals: {
    show: 3,
    list: buildGoals([
      { id: 'serve5', text: 'Serve 5 guests', kind: 'served', n: 5, reward: 30, stage: 1 },
      { id: 'table3', text: 'Buy a 3rd table (Shop)', kind: 'tables', n: 3, reward: 40, stage: 2 },
      { id: 'waiter', text: 'Hire a waiter (Staff)', kind: 'waiters', n: 1, reward: 60, stage: 3 },
      { id: 'serve25', text: 'Serve 25 guests', kind: 'served', n: 25, reward: 80, stage: 5 },
      { id: 'decor1', text: 'Buy a decoration (Shop)', kind: 'decor', n: 1, reward: 50, stage: 4 },
      { id: 'day3', text: 'Reach day 3', kind: 'day', n: 3, reward: 100, stage: 3 },
      { id: 'level5', text: 'Reach level 5', kind: 'level', n: 5, reward: 150, stage: 5 },
      { id: 'serve100', text: 'Serve 100 guests', kind: 'served', n: 100, reward: 250, stage: 14 },
    ]),
  },
  day: {
    realSecondsPerHour: 20,            // new, proposed (was 180)
    openHour: 12, closeHour: 20,
    prepMinutes: 30,                   // each day starts 30 game minutes (10 s) before opening, to get ready
    minOpenHours: 2, earliestOpen: 6, latestClose: 24,
    // day and night (new, proposed): the sky follows the clock
    nightfallSeconds: 5,               // new, proposed: end of the day, the sun sets and the moon rises before the report
    nightfallFrom: 16.5,               // new, proposed: the hour the nightfall shot starts from (so the sun is still up to set)
    sunriseSeconds: 3,                 // new, proposed: next morning, the sky brightens back to the opening hour
    nightHour: 22,                     // new, proposed: the hour the nightfall animation ends on
  },
};
