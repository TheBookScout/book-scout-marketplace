// Database layer — Node's built-in SQLite (node:sqlite). No native deps to build.
// The database file lives in ./data/marketplace.db and is created on first boot.

const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'marketplace.db'));

db.exec(`
  CREATE TABLE IF NOT EXISTS sellers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    stripe_account_id TEXT,
    connect_status TEXT NOT NULL DEFAULT 'none',  -- none | pending | ready
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS listings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    seller_id INTEGER REFERENCES sellers(id),       -- NULL = house listing (the owner)
    is_house INTEGER NOT NULL DEFAULT 0,
    title TEXT NOT NULL,
    author TEXT NOT NULL,
    format TEXT NOT NULL DEFAULT 'Paperback',
    genre TEXT NOT NULL DEFAULT 'Other',
    condition TEXT NOT NULL DEFAULT 'Good',
    description TEXT NOT NULL DEFAULT '',
    price_cents INTEGER NOT NULL,
    photo TEXT NOT NULL DEFAULT '',                  -- filename under public/uploads
    pay_link TEXT,                                   -- house listings: owner's Stripe Payment Link
    status TEXT NOT NULL DEFAULT 'live',             -- live | sold | removed
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    listing_id INTEGER NOT NULL REFERENCES listings(id),
    seller_id INTEGER REFERENCES sellers(id),        -- NULL for house orders
    buyer_name TEXT NOT NULL,
    buyer_email TEXT NOT NULL,
    buyer_phone TEXT DEFAULT '',
    price_cents INTEGER NOT NULL,
    fee_cents INTEGER NOT NULL,                      -- platform fee (10% of seller sales, 0 for house)
    seller_cents INTEGER NOT NULL,                   -- what the seller receives
    mode TEXT NOT NULL DEFAULT 'demo',               -- demo | live
    stripe_session_id TEXT,
    status TEXT NOT NULL DEFAULT 'paid',             -- pending | paid
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    listing_id INTEGER NOT NULL REFERENCES listings(id),
    reason TEXT NOT NULL DEFAULT '',
    reporter_email TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'open',             -- open | dismissed
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS blocked_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    seller_id INTEGER REFERENCES sellers(id),
    seller_email TEXT DEFAULT '',
    title TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    matched_terms TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

// ---- House listings seed (the owner's own books, 100% to him via his
// ---- existing Stripe Payment Links). Seeded once, on first boot.
const HOUSE_BOOKS = [
  {
    title: 'Up Yours!: Guide to Advanced Revenge Techniques',
    author: 'George Hayduke',
    format: 'Hardcover',
    genre: 'Nonfiction',
    condition: 'Good',
    description:
      "George Hayduke's notorious Paladin Press hardcover. Book is clean and solid; the dust jacket is worn with a tear at the bottom of the front panel. Sold exactly as pictured.",
    price_cents: 1500,
    photo: 'house-up-yours.jpg',
    pay_link: 'https://buy.stripe.com/6oU9AV9TP7ve9LO8he5Vu01',
  },
  {
    title: 'Led Zeppelin: In Their Own Words',
    author: 'Compiled by Paul Kendall',
    format: 'Paperback',
    genre: 'Music',
    condition: 'Good',
    description:
      'Led Zeppelin telling their own story — interviews and quotes compiled by Paul Kendall (Omnibus Press paperback). Crease running down the front cover, light edge wear. Sold exactly as pictured.',
    price_cents: 1000,
    photo: 'house-led-zeppelin-own-words.jpg',
    pay_link: 'https://buy.stripe.com/eVq4gB1nj02M2jm7da5Vu02',
  },
  {
    title: 'Led Zeppelin: Breaking and Making Records',
    author: 'Ross Clarke',
    format: 'Large paperback',
    genre: 'Music',
    condition: 'Good',
    description:
      'A 224-page full-color tribute to Led Zeppelin with many previously unpublished photographs and one of the most comprehensive lists of their recordings — official and unofficial — ever printed (Kingsfleet, 1992). Rubbing along the spine edge and light corner wear. Sold exactly as pictured.',
    price_cents: 1200,
    photo: 'house-led-zeppelin-records.jpg',
    pay_link: 'https://buy.stripe.com/7sY00lgid8zi8HKeFC5Vu03',
  },
  {
    title: 'Landscaping with Stone',
    author: 'Pat Sagui',
    format: 'Large paperback',
    genre: 'Home & Garden',
    condition: 'Very Good',
    description:
      'Create patios, walkways, walls, and other landscape features with natural stone — 223 pages with over 350 photos and step-by-step project guidance (Creative Homeowner, 2005). Clean copy with light edge wear; a Menards price sticker remains on the back cover. Sold exactly as pictured.',
    price_cents: 1000,
    photo: 'house-landscaping-with-stone.jpg',
    pay_link: 'https://buy.stripe.com/bJe7sN9TP02M0be5525Vu04',
  },
  {
    title: 'YearOne 1962-74 Dodge/Plymouth A/B/E Body Catalog R1212',
    author: 'YearOne',
    format: 'Catalog',
    genre: 'Automotive',
    condition: 'Good',
    description:
      'Vintage YearOne restoration, performance and accessories catalog for 1962-74 Dodge and Plymouth A/B/E-body Mopar cars (catalog R1212, about 640 pages) — a period parts reference for Charger, Road Runner, \'Cuda, Challenger, Dart and other classic Mopars. Clean pages with light corner wear. Sold exactly as pictured.',
    price_cents: 2000,
    photo: 'house-yearone-catalog.jpg',
    pay_link: 'https://buy.stripe.com/28E9AVaXTg1KbTW7da5Vu05',
  },
  {
    title: 'Kings of the Street: American Muscle Cars',
    author: 'Auto Editors of Consumer Guide',
    format: 'Hardcover',
    genre: 'Automotive',
    condition: 'Good',
    description:
      'A 208-page celebration of American muscle cars (Publications International, 1995): Hemis, Cobra Jets, Super Sports and more, with key specifications and quarter-mile performance for each model. Front cover clean; back cover scuffed and lightly scratched. Sold exactly as pictured.',
    price_cents: 800,
    photo: 'house-kings-of-the-street.jpg',
    pay_link: 'https://buy.stripe.com/8x2eVf0jf3eYe249li5Vu06',
  },
  {
    title: "Wile E. Coyote's Gravity Lessons: Pop-Up Storybook",
    author: 'Warner Bros.',
    format: 'Hardcover',
    genre: "Children's",
    condition: 'Good',
    description:
      'A 1996 Landoll pop-up storybook starring Wile E. Coyote and the Road Runner (ISBN 1569875375). Front cover bright and clean with light edge wear. The pop-up interior was not photographed, so it is sold exactly as pictured.',
    price_cents: 800,
    photo: 'house-wile-e-coyote-gravity-lessons.jpg',
    pay_link: 'https://buy.stripe.com/bJe00l6HD02M9LOgNK5Vu07',
  },
  {
    title: "This Old Harley: The Ultimate Tribute to the World's Greatest Motorcycle",
    author: 'Edited by Michael Dregni',
    format: 'Hardcover',
    genre: 'Automotive',
    condition: 'Good',
    description:
      'A 160-page first-edition photo tribute to Harley-Davidson (Voyageur Press, 2000; ISBN 0896584437). Handwriting on the front of the dust jacket and light edge wear. Sold exactly as pictured.',
    price_cents: 700,
    photo: 'house-this-old-harley.jpg',
    pay_link: 'https://buy.stripe.com/bJe3cx0jf2aUf68dBy5Vu08',
  },
  {
    title: 'Harley-Davidson: Myth & Mystique',
    author: 'Randy Leffingwell',
    format: 'Hardcover',
    genre: 'Automotive',
    condition: 'Very Good',
    description:
      'A 192-page photographic history of Harley-Davidson by Randy Leffingwell (Motorbooks International, 1995; ISBN 0760300313). Cover and dust jacket clean and bright with light edge wear. Sold exactly as pictured.',
    price_cents: 1000,
    photo: 'house-harley-myth-mystique.jpg',
    pay_link: 'https://buy.stripe.com/4gM14pgid5n67DGcxu5Vu09',
  },
  {
    title: "Marijuana Horticulture: The Indoor/Outdoor Medical Grower's Bible",
    author: 'Jorge Cervantes',
    format: 'Paperback',
    genre: 'Gardening',
    condition: 'Good',
    description:
      'Jorge Cervantes\' classic 512-page grow guide with 1,120 color images (Van Patten Publishing, 2006; ISBN 187882323X). Cover creasing and corner/edge wear. Sold exactly as pictured.',
    price_cents: 2000,
    photo: 'house-marijuana-horticulture.jpg',
    pay_link: 'https://buy.stripe.com/3cI3cxaXTaHqbTW2WU5Vu0a',
  },
  {
    title: 'Pontiac GTO Restoration Guide 1964-1970',
    author: 'Paul Zazarine & Chuck Roberts',
    format: 'Large paperback',
    genre: 'Automotive',
    condition: 'Good',
    description:
      'The Motorbooks restoration reference for the 1964-1970 Pontiac GTO — 479 pages and over 1,000 illustrations (1985; ISBN 087938199X). Cover corner wear and creasing. Sold exactly as pictured.',
    price_cents: 3500,
    photo: 'house-gto-restoration-guide.jpg',
    pay_link: 'https://buy.stripe.com/7sY5kFgid7vecY06965Vu0b',
  },
  {
    title: 'Heat Pump Technology: Systems Design, Installation, and Troubleshooting',
    author: 'Billy C. Langley',
    format: 'Hardcover',
    genre: 'Reference',
    condition: 'Good',
    description:
      'A 404-page HVAC textbook on heat pump systems — design, installation, and troubleshooting (Prentice Hall, second edition, 1989; ISBN 0133857662). Fading and scuffing on the back cover and a small nick at the top edge of the front board. Sold exactly as pictured.',
    price_cents: 2000,
    photo: 'house-heat-pump-technology.jpg',
    pay_link: 'https://buy.stripe.com/14A7sN8PL8zi3nqdBy5Vu0c',
  },
  {
    title: 'Bodywork & Painting',
    author: 'Popular Mechanics',
    format: 'Large paperback',
    genre: 'Automotive',
    condition: 'Good',
    description:
      'A Popular Mechanics guide to auto body repair and painting, about 251 pages (Hearst Books, 1988; ISBN 0878517022). Cover clean with light edge wear. Sold exactly as pictured.',
    price_cents: 600,
    photo: 'house-bodywork-painting.jpg',
    pay_link: 'https://buy.stripe.com/00w28tc1XcPy9LO8he5Vu0d',
  },
  {
    title: 'Devin Hester "The Windy City Flier" Canvas Art Print',
    author: 'Legends of the Field',
    format: 'Canvas art print',
    genre: 'Sports Memorabilia',
    condition: 'Very Good',
    description:
      'A limited-edition canvas art print of Chicago Bears return man Devin Hester, numbered 4 of 500, with the artist\'s signature and the Legends hologram sticker, kept in a protective sleeve. A large silver signature across the image appears to be Hester\'s with a "23" inscription. Please note: the signature has NOT been independently authenticated and no separate certificate card is included. Sold exactly as pictured.',
    price_cents: 8500,
    photo: 'house-hester-windy-city-flier.jpg',
    pay_link: 'https://buy.stripe.com/9B6eVf1njcPyf681SQ5Vu0e',
  },
  {
    title: 'Charger, Road Runner & Super Bee Restoration Guide',
    author: 'Paul A. Herd',
    format: 'Large paperback',
    genre: 'Automotive',
    condition: 'Very Good',
    description:
      'The authenticity encyclopedia for Chrysler B-bodies 1968-1971 — original parts, options, and serial numbers, 320 pages (Motorbooks International first edition, 1994; ISBN 0879388897). Cover bright and clean with light edge wear and slight soiling along the bottom edge. Sold exactly as pictured.',
    price_cents: 8500,
    photo: 'house-charger-roadrunner-superbee.jpg',
    pay_link: 'https://buy.stripe.com/28EbJ30jfg1K1fibtq5Vu0f',
  },
  {
    title: 'Dodge Pick-ups 1994 thru 2001 Haynes Repair Manual',
    author: 'Haynes',
    format: 'Paperback',
    genre: 'Automotive',
    condition: 'Good',
    description:
      'Haynes manual #30041 covering all full-size Dodge pick-ups 1994-2001, 2WD and 4WD, V6/V8/V10 gas and Cummins turbo-diesel, based on a complete teardown and rebuild (382 pages; ISBN 1563924293). A working shop copy — cover heavily creased and scuffed, complete and readable. Sold exactly as pictured.',
    price_cents: 1500,
    photo: 'house-dodge-pickups-haynes.jpg',
    pay_link: 'https://buy.stripe.com/5kQ7sNfe9bLu2jm0OM5Vu0g',
  },
  {
    title: 'Harley-Davidson: An American Classic',
    author: 'Doug Mitchel',
    format: 'Hardcover',
    genre: 'Automotive',
    condition: 'Very Good',
    description:
      'A 96-page full-color photo tour of Harley-Davidson (Publications International first edition, 1996; ISBN 0785320520). Boards clean and bright with light wear at the edges. Sold exactly as pictured.',
    price_cents: 1000,
    photo: 'house-harley-american-classic.jpg',
    pay_link: 'https://buy.stripe.com/dRm3cxaXT6raf680OM5Vu0h',
  },
  {
    title: 'Little Red Riding Hood — Classic Record-a-Story Edition',
    author: 'Publications International',
    format: 'Hardcover',
    genre: "Children's",
    condition: 'Good',
    description:
      'A recordable keepsake storybook (pi kids, 2011; illustrated by Courtney Autumn Martin; ISBN 9781450819107): record your own voice reading each page and your child plays it back. The recorder has been tested and it works. Runs on 3 replaceable AAA batteries. Cover bright with light wear. Sold exactly as pictured.',
    price_cents: 1000,
    photo: 'house-little-red-riding-hood.jpg',
    pay_link: 'https://buy.stripe.com/cNi5kF8PLcPy8HKfJG5Vu0i',
  },
  {
    title: "The Old Farmer's Almanac 2013",
    author: 'Robert B. Thomas',
    format: 'Hardcover',
    genre: 'Reference',
    condition: 'Very Good',
    description:
      'No. 221 of the classic almanac — weather forecasts, astronomical tables, tides, and planting lore (Yankee Publishing hardcover, 288 pages; ISBN 9781571985743). Cover clean and bright with light wear at the edges. Sold exactly as pictured.',
    price_cents: 700,
    photo: 'house-almanac-2013.jpg',
    pay_link: 'https://buy.stripe.com/dRm5kF2rneXGaPS2WU5Vu0j',
  },
  {
    title: "The Old Farmer's Almanac 2014",
    author: 'Robert B. Thomas',
    format: 'Hardcover',
    genre: 'Reference',
    condition: 'Very Good',
    description:
      'No. 222 of the classic almanac — weather forecasts, astronomical tables, tides, and planting lore (Yankee Publishing hardcover). Cover clean and bright with a small mark near the top banner and light wear at the edges. Sold exactly as pictured.',
    price_cents: 700,
    photo: 'house-almanac-2014.jpg',
    pay_link: 'https://buy.stripe.com/fZufZjd614j27DG6965Vu0k',
  },
  {
    title: "The Old Farmer's Almanac 2015",
    author: 'Robert B. Thomas',
    format: 'Hardcover',
    genre: 'Reference',
    condition: 'Very Good',
    description:
      'No. 223 of the classic almanac — weather forecasts, astronomical tables, tides, and planting lore (Yankee Publishing hardcover). Cover bright and clean with light wear at the edges. Sold exactly as pictured.',
    price_cents: 700,
    photo: 'house-almanac-2015.jpg',
    pay_link: 'https://buy.stripe.com/9B67sNfe94j2cY0eFC5Vu0l',
  },
];

function seedHouseBooks() {
  const { c } = db.prepare('SELECT COUNT(*) AS c FROM listings WHERE is_house = 1').get();
  if (c > 0) return;
  const ins = db.prepare(`
    INSERT INTO listings (seller_id, is_house, title, author, format, genre, condition, description, price_cents, photo, pay_link, status)
    VALUES (NULL, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'live')
  `);
  for (const b of HOUSE_BOOKS) {
    ins.run(b.title, b.author, b.format, b.genre, b.condition, b.description, b.price_cents, b.photo, b.pay_link);
  }
  console.log(`Seeded ${HOUSE_BOOKS.length} house listings.`);
}

seedHouseBooks();

module.exports = db;
