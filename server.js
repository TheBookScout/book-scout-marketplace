// The Book Scout Marketplace — public, deployable edition.
// Express + Node's built-in SQLite. Sellers register, post books that go live
// immediately, and buyers check out through Stripe Connect with a 10%
// platform application fee. Without Stripe keys the app runs in a clearly
// labeled demo mode where checkout is simulated and the ledger is real.

const fs = require('fs');
const path = require('path');

// --- tiny .env loader (no dependency) ---
const envPath = path.join(__dirname, '.env');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const express = require('express');
const session = require('express-session');
const multer = require('multer');
const bcrypt = require('bcryptjs');

const db = require('./lib/db');
const { screenText } = require('./lib/screen');
const stripeLib = require('./lib/stripe');
const V = require('./lib/views');

const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123'; // demo default — set ADMIN_PASSWORD in production (see README)
if (!process.env.ADMIN_PASSWORD) console.warn('WARNING: ADMIN_PASSWORD not set — using the demo default from the README. Set it before deploying.');
if (!process.env.SESSION_SECRET) console.warn('WARNING: SESSION_SECRET not set — using a built-in fallback. Set it before deploying.');

const app = express();
app.set('trust proxy', 1);
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));
app.use(
  session({
    secret: process.env.SESSION_SECRET || 'book-scout-dev-secret',
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: 'lax', maxAge: 1000 * 60 * 60 * 24 * 7 },
  })
);

// --- uploads ---
const uploadDir = path.join(__dirname, 'public', 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });
const upload = multer({
  storage: multer.diskStorage({
    destination: uploadDir,
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase().replace(/[^.a-z0-9]/g, '') || '.jpg';
      cb(null, `book-${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`);
    },
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (/^image\//.test(file.mimetype)) cb(null, true);
    else cb(new Error('Please upload an image file (JPG or PNG).'));
  },
});

// --- helpers ---
function baseUrl(req) {
  if (process.env.BASE_URL) return process.env.BASE_URL.replace(/\/$/, '');
  return `${req.protocol}://${req.get('host')}`;
}
function currentUser(req) {
  if (!req.session.userId) return null;
  return db.prepare('SELECT * FROM sellers WHERE id = ?').get(req.session.userId) || null;
}
function viewCtx(req) {
  return {
    user: currentUser(req),
    isAdmin: Boolean(req.session.isAdmin),
    demoMode: !stripeLib.liveMode,
    flash: req.session.flash || null,
  };
}
function render(req, res, pageFn, data) {
  const ctx = viewCtx(req);
  req.session.flash = null;
  res.send(pageFn({ ...data, ...ctx }));
}
function flash(req, msg, type = 'ok') {
  req.session.flash = { msg, type };
}
function requireLogin(req, res, next) {
  if (!req.session.userId) {
    flash(req, 'Please log in first.', 'error');
    return res.redirect('/login');
  }
  next();
}
function requireAdmin(req, res, next) {
  if (!req.session.isAdmin) return res.redirect('/admin/login');
  next();
}
const getListing = (id) => db.prepare('SELECT * FROM listings WHERE id = ?').get(id);
const getSeller = (id) => db.prepare('SELECT * FROM sellers WHERE id = ?').get(id);

// ================= Public shelf =================
app.get('/', (req, res) => {
  const q = (req.query.q || '').trim();
  const genre = (req.query.genre || '').trim();
  let sql = `SELECT l.*, s.name AS seller_name FROM listings l
             LEFT JOIN sellers s ON s.id = l.seller_id
             WHERE l.status IN ('live','sold')`;
  const params = [];
  if (q) {
    sql += ' AND (l.title LIKE ? OR l.author LIKE ?)';
    params.push(`%${q}%`, `%${q}%`);
  }
  if (genre) {
    sql += ' AND l.genre = ?';
    params.push(genre);
  }
  sql += ' ORDER BY (l.status = \'sold\'), l.created_at DESC';
  const listings = db.prepare(sql).all(...params);
  const genres = db
    .prepare("SELECT DISTINCT genre FROM listings WHERE status != 'removed' ORDER BY genre")
    .all()
    .map((r) => r.genre);
  render(req, res, V.shelfPage, { listings, genres, q, genre });
});

app.get('/listings/:id', (req, res) => {
  const listing = getListing(req.params.id);
  if (!listing) return res.status(404).send('Listing not found.');
  const seller = listing.seller_id ? getSeller(listing.seller_id) : null;
  let canBuy = false;
  let buyNote = '';
  if (listing.status === 'live' && !listing.is_house) {
    if (!stripeLib.liveMode) canBuy = true;
    else if (seller && seller.connect_status === 'ready') canBuy = true;
    else buyNote = 'This seller is finishing their Stripe payout setup; buying opens as soon as it is ready.';
  }
  render(req, res, V.listingPage, { listing, seller, canBuy, buyNote });
});

app.post('/listings/:id/report', (req, res) => {
  const listing = getListing(req.params.id);
  if (!listing) return res.status(404).send('Listing not found.');
  db.prepare('INSERT INTO reports (listing_id, reason, reporter_email) VALUES (?, ?, ?)').run(
    listing.id,
    String(req.body.reason || '').slice(0, 300),
    String(req.body.reporter_email || '').slice(0, 120)
  );
  flash(req, 'Thanks — your report was sent to the owner.');
  res.redirect(`/listings/${listing.id}`);
});

// ================= Seller accounts =================
app.get('/register', (req, res) => render(req, res, V.authPage, { mode: 'register' }));
app.post('/register', async (req, res) => {
  const name = String(req.body.name || '').trim();
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const fail = (msg) => res.send(V.authPage({ mode: 'register', error: msg, ...viewCtx(req) }));
  if (!name || !email || password.length < 8) return fail('Please add your name, a valid email, and a password of at least 8 characters.');
  if (db.prepare('SELECT id FROM sellers WHERE email = ?').get(email)) return fail('That email is already registered. Please log in instead.');
  const hash = await bcrypt.hash(password, 10);
  const info = db.prepare('INSERT INTO sellers (name, email, password_hash) VALUES (?, ?, ?)').run(name, email, hash);
  req.session.userId = Number(info.lastInsertRowid);
  flash(req, 'Welcome to The Book Scout Marketplace — your seller account is ready.');
  res.redirect('/seller');
});

app.get('/login', (req, res) => render(req, res, V.authPage, { mode: 'login' }));
app.post('/login', async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const seller = db.prepare('SELECT * FROM sellers WHERE email = ?').get(email);
  const ok = seller && (await bcrypt.compare(password, seller.password_hash));
  if (!ok) return res.send(V.authPage({ mode: 'login', error: 'Email or password did not match.', ...viewCtx(req) }));
  req.session.userId = seller.id;
  res.redirect('/seller');
});

app.post('/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/'));
});

// ================= Sell a book =================
app.get('/sell', requireLogin, (req, res) => {
  render(req, res, V.sellPage, { liveMode: stripeLib.liveMode });
});

app.post('/sell', requireLogin, (req, res) => {
  upload.single('photo')(req, res, (err) => {
    const user = currentUser(req);
    const values = req.body || {};
    const fail = (msg) => {
      if (req.file) fs.unlink(req.file.path, () => {});
      return res.send(V.sellPage({ error: msg, values, liveMode: stripeLib.liveMode, ...viewCtx(req) }));
    };
    if (err) return fail(err.message);
    if (!req.file) return fail('Please add a photo of the actual book you are selling.');
    const title = String(values.title || '').trim();
    const author = String(values.author || '').trim();
    const description = String(values.description || '').trim();
    const price = parseFloat(values.price);
    if (!title || !author) return fail('Please add the title and author.');
    if (!price || price < 1 || price > 10000) return fail('Please set a price between $1 and $10,000.');
    if (values.agree_policy !== 'yes') return fail('Please confirm you agree to the marketplace rules before posting.');

    // The owner's hard rule: automatic adult-content screen before anything goes live.
    const screen = screenText(title, description);
    if (!screen.ok) {
      db.prepare('INSERT INTO blocked_log (seller_id, seller_email, title, description, matched_terms) VALUES (?, ?, ?, ?, ?)').run(
        user.id, user.email, title, description, screen.terms.join(', ')
      );
      if (req.file) fs.unlink(req.file.path, () => {});
      return fail(
        'This listing was stopped by the content screen: pornography and adult material are not allowed on The Book Scout Marketplace. ' +
          'If you believe this was a mistake, adjust the title or description and try again.'
      );
    }

    const info = db.prepare(
      `INSERT INTO listings (seller_id, is_house, title, author, format, genre, condition, description, price_cents, photo, status)
       VALUES (?, 0, ?, ?, ?, ?, ?, ?, ?, ?, 'live')`
    ).run(
      user.id,
      title,
      author,
      String(values.format || 'Paperback'),
      String(values.genre || 'Other'),
      String(values.condition || 'Good'),
      description,
      Math.round(price * 100),
      req.file.filename
    );
    flash(req, `"${title}" is live on the shelf.`);
    res.redirect(`/listings/${Number(info.lastInsertRowid)}`);
  });
});

// ================= Seller dashboard & Connect =================
app.get('/seller', requireLogin, (req, res) => {
  const user = currentUser(req);
  const listings = db.prepare('SELECT * FROM listings WHERE seller_id = ? ORDER BY created_at DESC').all(user.id);
  const orders = db
    .prepare(
      `SELECT o.*, l.title FROM orders o JOIN listings l ON l.id = o.listing_id
       WHERE o.seller_id = ? AND o.status = 'paid' ORDER BY o.created_at DESC`
    )
    .all(user.id);
  const totals = {
    earned: orders.reduce((sum, o) => sum + o.seller_cents, 0),
    sales: orders.length,
    live: listings.filter((l) => l.status === 'live').length,
  };
  render(req, res, V.dashboardPage, {
    user, listings, orders, totals,
    connectStatus: user.connect_status,
    liveMode: stripeLib.liveMode,
  });
});

app.post('/seller/connect', requireLogin, async (req, res) => {
  const user = currentUser(req);
  if (!stripeLib.liveMode) {
    // Demo mode: simulate payout setup so the whole flow can be exercised.
    db.prepare("UPDATE sellers SET connect_status = 'ready' WHERE id = ?").run(user.id);
    flash(req, 'Demo mode: payout setup simulated. In live mode this step runs through Stripe Connect.');
    return res.redirect('/seller');
  }
  try {
    const { accountId, url } = await stripeLib.createOnboardingLink(user, baseUrl(req));
    db.prepare("UPDATE sellers SET stripe_account_id = ?, connect_status = 'pending' WHERE id = ?").run(accountId, user.id);
    res.redirect(url);
  } catch (e) {
    console.error('Connect onboarding failed:', e.message);
    flash(req, 'Stripe onboarding could not start. Please try again.', 'error');
    res.redirect('/seller');
  }
});

async function handleConnectReturn(req, res) {
  const user = currentUser(req);
  if (stripeLib.liveMode && user.stripe_account_id) {
    try {
      const status = await stripeLib.refreshConnectStatus(user);
      db.prepare('UPDATE sellers SET connect_status = ? WHERE id = ?').run(status, user.id);
      flash(req, status === 'ready' ? 'Payouts are set up — your Buy buttons are live.' : 'Stripe still needs a little more information before payouts are ready.');
    } catch (e) {
      console.error('Connect status refresh failed:', e.message);
    }
  }
  res.redirect('/seller');
}
app.get('/seller/connect/return', requireLogin, handleConnectReturn);
app.get('/seller/connect/refresh', requireLogin, async (req, res) => {
  const user = currentUser(req);
  if (stripeLib.liveMode && user.stripe_account_id) {
    try {
      const { url } = await stripeLib.createOnboardingLink(user, baseUrl(req));
      return res.redirect(url);
    } catch (e) {
      console.error('Connect refresh link failed:', e.message);
    }
  }
  res.redirect('/seller');
});

// ================= Checkout =================
app.get('/checkout/:id', (req, res) => {
  const listing = getListing(req.params.id);
  if (!listing || listing.is_house || listing.status !== 'live') return res.redirect('/');
  render(req, res, V.checkoutPage, { listing, liveMode: stripeLib.liveMode });
});

app.post('/checkout/:id', async (req, res) => {
  const listing = getListing(req.params.id);
  if (!listing || listing.is_house) return res.redirect('/');
  if (listing.status !== 'live') {
    flash(req, 'Sorry — that copy has already been sold.', 'error');
    return res.redirect(`/listings/${listing.id}`);
  }
  const buyerName = String(req.body.buyer_name || '').trim();
  const buyerEmail = String(req.body.buyer_email || '').trim().toLowerCase();
  const buyerPhone = String(req.body.buyer_phone || '').trim();
  if (!buyerName || !buyerEmail) {
    return res.send(V.checkoutPage({ listing, liveMode: stripeLib.liveMode, error: 'Please add your name and email so the seller can contact you about shipping.', ...viewCtx(req) }));
  }
  const seller = getSeller(listing.seller_id);
  const { feeCents, sellerCents } = stripeLib.split(listing.price_cents);

  if (!stripeLib.liveMode) {
    // Demo mode: simulated payment, real ledger entry, listing marked sold.
    const info = db
      .prepare(
        `INSERT INTO orders (listing_id, seller_id, buyer_name, buyer_email, buyer_phone, price_cents, fee_cents, seller_cents, mode, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'demo', 'paid')`
      )
      .run(listing.id, listing.seller_id, buyerName, buyerEmail, buyerPhone, listing.price_cents, feeCents, sellerCents);
    db.prepare("UPDATE listings SET status = 'sold' WHERE id = ?").run(listing.id);
    return res.redirect(`/checkout/thanks?order=${Number(info.lastInsertRowid)}`);
  }

  // Live mode: the seller must be payout-ready before a charge can be made.
  if (!seller || seller.connect_status !== 'ready' || !seller.stripe_account_id) {
    flash(req, 'This seller is finishing their payout setup; buying opens as soon as it is ready.', 'error');
    return res.redirect(`/listings/${listing.id}`);
  }
  try {
    const info = db
      .prepare(
        `INSERT INTO orders (listing_id, seller_id, buyer_name, buyer_email, buyer_phone, price_cents, fee_cents, seller_cents, mode, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'live', 'pending')`
      )
      .run(listing.id, listing.seller_id, buyerName, buyerEmail, buyerPhone, listing.price_cents, feeCents, sellerCents);
    const order = { id: Number(info.lastInsertRowid) };
    const sessionObj = await stripeLib.createCheckoutSession({ listing, seller, order, baseUrl: baseUrl(req) });
    db.prepare('UPDATE orders SET stripe_session_id = ? WHERE id = ?').run(sessionObj.id, order.id);
    res.redirect(sessionObj.url);
  } catch (e) {
    console.error('Checkout session failed:', e.message);
    flash(req, 'Payment could not start. Please try again.', 'error');
    res.redirect(`/listings/${listing.id}`);
  }
});

app.get('/checkout/success', async (req, res) => {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.query.order);
  if (!order) return res.redirect('/');
  if (order.status === 'paid') return res.redirect(`/checkout/thanks?order=${order.id}`);
  try {
    const sessionObj = await stripeLib.retrieveSession(String(req.query.session_id || ''));
    if (sessionObj && sessionObj.payment_status === 'paid') {
      db.prepare("UPDATE orders SET status = 'paid' WHERE id = ?").run(order.id);
      db.prepare("UPDATE listings SET status = 'sold' WHERE id = ?").run(order.listing_id);
      return res.redirect(`/checkout/thanks?order=${order.id}`);
    }
  } catch (e) {
    console.error('Success verification failed:', e.message);
  }
  flash(req, 'Your payment is still being confirmed. If it went through, the seller will be in touch about shipping.', 'error');
  res.redirect(`/listings/${order.listing_id}`);
});

app.get('/checkout/thanks', (req, res) => {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.query.order);
  if (!order || order.status !== 'paid') return res.redirect('/');
  const listing = getListing(order.listing_id);
  render(req, res, V.thanksPage, { order, listing });
});

// ================= Owner admin =================
app.get('/admin/login', (req, res) => {
  if (req.session.isAdmin) return res.redirect('/admin');
  render(req, res, V.adminLoginPage, {});
});
app.post('/admin/login', (req, res) => {
  if (String(req.body.password || '') === ADMIN_PASSWORD) {
    req.session.isAdmin = true;
    return res.redirect('/admin');
  }
  res.send(V.adminLoginPage({ error: 'That password did not match.', ...viewCtx(req) }));
});

app.get('/admin', requireAdmin, (req, res) => {
  const stats = db
    .prepare(
      `SELECT COALESCE(SUM(price_cents),0) AS gross, COALESCE(SUM(fee_cents),0) AS fees,
              COALESCE(SUM(seller_cents),0) AS toSellers, COUNT(*) AS sales
       FROM orders WHERE status = 'paid'`
    )
    .get();
  const listings = db
    .prepare(
      `SELECT l.*, s.name AS seller_name FROM listings l LEFT JOIN sellers s ON s.id = l.seller_id
       ORDER BY l.created_at DESC`
    )
    .all();
  const orders = db
    .prepare(
      `SELECT o.*, l.title, s.name AS seller_name FROM orders o
       JOIN listings l ON l.id = o.listing_id LEFT JOIN sellers s ON s.id = o.seller_id
       WHERE o.status = 'paid' ORDER BY o.created_at DESC`
    )
    .all();
  const reports = db
    .prepare(
      `SELECT r.*, l.title FROM reports r JOIN listings l ON l.id = r.listing_id
       WHERE r.status = 'open' ORDER BY r.created_at DESC`
    )
    .all();
  const blocked = db.prepare('SELECT * FROM blocked_log ORDER BY created_at DESC').all();
  render(req, res, V.adminPage, { stats, listings, orders, reports, blocked });
});

app.post('/admin/listings/:id/remove', requireAdmin, (req, res) => {
  db.prepare("UPDATE listings SET status = 'removed' WHERE id = ?").run(req.params.id);
  flash(req, 'Listing removed.');
  res.redirect('/admin');
});
app.post('/admin/reports/:id/dismiss', requireAdmin, (req, res) => {
  db.prepare("UPDATE reports SET status = 'dismissed' WHERE id = ?").run(req.params.id);
  res.redirect('/admin');
});
app.post('/admin/reports/:id/remove', requireAdmin, (req, res) => {
  const report = db.prepare('SELECT * FROM reports WHERE id = ?').get(req.params.id);
  if (report) {
    db.prepare("UPDATE listings SET status = 'removed' WHERE id = ?").run(report.listing_id);
    db.prepare("UPDATE reports SET status = 'dismissed' WHERE id = ?").run(report.id);
    flash(req, 'Listing removed and report closed.');
  }
  res.redirect('/admin');
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).send('Something went wrong. Please try again.');
});

app.listen(PORT, () => {
  console.log(`The Book Scout Marketplace is running at http://localhost:${PORT}`);
  console.log(stripeLib.liveMode ? 'Stripe: LIVE mode (Connect destination charges, 10% application fee).' : 'Stripe: DEMO mode (no keys configured — checkout simulated, ledger real).');
});
