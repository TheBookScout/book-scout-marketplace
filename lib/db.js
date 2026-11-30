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

// ---- House listings seed (the owner's own six books, 100% to him via his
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
