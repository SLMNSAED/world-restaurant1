// Star rating and reviews (phase 1 of the five-phase update, asked for by the owner): every guest who ate, or gave up
// waiting, leaves 1 to 5 stars and a short review. The average hangs on the board by the door and brings more guests
// (or fewer). All numbers: TUNING.reviews.
import { TUNING as T } from './tuning.js';
import { SPECIAL_TEXT } from './special.js';
const R = T.reviews;
const pick = a => a[Math.floor(Math.random() * a.length)];

const NAMES = ['Ayesha', 'Omar', 'Mia', 'Leo', 'Yuki', 'Chen', 'Priya', 'Arjun', 'Sofia', 'Mateo', 'Fatima', 'Hassan', 'Emma', 'Noah', 'Amara', 'Kofi',
  'Lucia', 'Diego', 'Anna', 'Lukas', 'Zara', 'Bilal', 'Hana', 'Min-jun', 'Olivia', 'Jack', 'Nadia', 'Ivan', 'Aisha', 'Tariq', 'Chloe', 'Hugo', 'Leila', 'Sami', 'Grace', 'Ben'];
const TEXT = {
  5: ['The {dish} was amazing!', 'Best {dish} in town!', 'Fast, friendly and delicious.', 'I will tell all my friends!', 'Perfect meal from start to end.', 'Wow! I am coming back tomorrow.'],
  4: ['Very good {dish}.', 'Tasty food, just a short wait.', 'Lovely place. Nearly perfect!', 'Really nice, I will be back.'],
  3: ['Good {dish}, but it took a while.', 'Nice food, slow service.', 'It was okay.'],
  2: ['I waited too long for my food.', 'The {dish} was fine, the wait was not.', 'Too slow for me.'],
  1: ['Not good today. Way too slow.', 'I hope they do better next time.'],
  burnt: ['My {dish} was burnt!', 'The food was burnt. What a pity.', 'Burnt {dish}... please watch the stove!'],
  menu: ['Nobody gave me a menu, so I left.', 'I sat there with no menu!'],
  order: ['Nobody took my order.', 'I was ready to order, but nobody came.'],
  food: ['My food never came.', 'I waited and waited for my {dish}.'],
  decor: ['Such a beautiful restaurant!', 'I love the decorations here.'],
  patio: ['Eating outside was lovely!'],
};

// what a guest thinks. waits: how much of their patience each wait used up (0..1); burnt: burnt dishes; lost: why they left
export function starsFor({ waits, burnt, lost, ate }) {
  if (lost) return ate ? 2 : 1;
  const n = waits.length, avg = n ? waits.reduce((a, b) => a + b, 0) / n : 0, worst = n ? Math.max(...waits) : 0;
  const w = (avg + worst) / 2;
  return Math.max(1, 5 - R.waitSteps.filter(s => w > s).length - Math.min(R.burntMax, burnt));
}
export function reviewText(g, stars, game) {
  const dish = (g.lastDish || g.dish || {}).name || 'food';
  let key = stars;
  if (g.lostWhy) key = g.lostWhy;
  else if (g.billBurnt) key = 'burnt';
  else if (stars === 5 && g.seat && g.seat.table.slot >= 41 && g.seat.table.slot <= 42 && Math.random() < 0.6) key = 'patio';
  else if (stars === 5 && (game.decorOwned || []).length >= 3 && Math.random() < 0.3) key = 'decor';
  // not what one of the last few guests wrote
  const own = g.special && !g.lostWhy && !g.billBurnt && SPECIAL_TEXT[g.special][stars];
  const all = (own || TEXT[key] || TEXT[stars]).map(t => t.replace('{dish}', dish)), used = (game.reviews || []).slice(0, 4).map(r => r.t), fresh = all.filter(t => !used.includes(t));
  return pick(fresh.length ? fresh : all);
}

export function installReviews(Game) {
  const P = Game.prototype;
  P.initReviews = function (s) {
    this.stars = (Array.isArray(s.stars) ? s.stars : []).slice(-R.remember);     // the newest last
    this.reviews = (Array.isArray(s.reviews) ? s.reviews : []).slice(0, R.show); // the newest first: {s, t, n, d}
    this.reviewCount = s.reviewCount || 0; this.starSum = s.starSum || 0; this.fiveStars = s.fiveStars || 0;
  };
  Object.defineProperty(P, 'rating', { get() { const a = this.stars; return a && a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0; } });
  // a guest has used up part of their patience before someone came
  P.noteWait = function (g) { const lim = this.patienceLimit(g); if (lim) (g.waits ??= []).push(Math.min(1, g.t / lim)); };
  // the guest walks out: their review (a family writes one together)
  P.leaveReview = function (g, lostWhy) {
    if (g.virtual || g.reviewed) return;
    if (!lostWhy && !g.billDishes) return;
    g.reviewed = true;
    // (a critic or VIP always writes their own, whoever of their group gets up first)
    if (g.family) { if (g.family.reviewed && (!g.special || g.special === 'party')) return; g.family.reviewed = true; }
    g.lostWhy = lostWhy;
    const s = starsFor({ waits: g.waits || [], burnt: g.billBurnt || 0, lost: lostWhy, ate: g.billDishes > 0 });
    this.addReview(s, reviewText(g, s, this), g.special === 'critic' ? 'Food critic' : pick(NAMES), g.special === 'critic' ? T.special.critic.weight : 1); g.starsGiven = s;
    if (g.special) this.specialReviewed(g, s);
  };
  P.addReview = function (s, text, name = pick(NAMES), weight = 1) {      // weight: a food critic counts as several
    const before = this.stars.length >= R.minReviews ? this.rating : 0;
    for (let i = 0; i < weight; i++) this.stars.push(s);
    while (this.stars.length > R.remember) this.stars.shift();
    this.reviews.unshift({ s, t: text, n: name, d: this.day }); if (this.reviews.length > R.show) this.reviews.pop();
    this.reviewCount++; this.starSum += s; if (s === 5) this.fiveStars++;
    const now = this.stars.length >= R.minReviews ? this.rating : 0;
    for (const m of R.milestones) if (before && before < m && now >= m) this.ui.toast(`Your restaurant now has ${m} stars! More guests will come.`, 'level');
    this.showRating();
  };
  P.showRating = function () { this.world.setRating(this.rating, this.reviewCount, this.reviews[0]); };
  // good stars make the time between guests shorter, bad stars longer (only once a few guests have written)
  P.ratingRush = function () { return this.stars.length < R.minReviews ? 1 : 1 - (this.rating - R.neutral) * R.arrivalPerStar; };
}

export const starRow = (v, cls = '') => {      // five stars as text, v = 0..5 in halves
  let h = '';
  for (let i = 1; i <= 5; i++) h += `<i class="${v >= i - 0.25 ? 'on' : v >= i - 0.75 ? 'half' : ''}">★</i>`;
  return `<span class="stars5 ${cls}">${h}</span>`;
};
