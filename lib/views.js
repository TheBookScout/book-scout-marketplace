// Server-rendered HTML views. Design matches The Book Scout storefront:
// deep green masthead with a gold rule and book mark, rust-red prices,
// clean cards, mobile-friendly.

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function money(cents) {
  return '$' + (cents / 100).toFixed(2);
}

const BOOK_MARK = `<svg class="book-mark" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5c-1.7-1.6-4-2-8-2v16c4 0 6.3.4 8 2 1.7-1.6 4-2 8-2V3c-4 0-6.3.4-8 2zm0 0v16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>`;

function layout({ title, user, isAdmin, demoMode, flash, body }) {
  const flashHtml = flash ? `<div class="flash ${flash.type === 'error' ? 'flash-error' : ''}">${esc(flash.msg)}</div>` : '';
  const demoBanner = demoMode
    ? `<div class="demo-banner">Demo mode — no Stripe keys configured, so checkout is simulated and sales are recorded in the ledger. Add Stripe keys to go live.</div>`
    : '';
  const accountLinks = user
    ? `<a href="/seller">Seller dashboard</a><form method="post" action="/logout" class="inline"><button class="link-btn" type="submit">Log out (${esc(user.name)})</button></form>`
    : `<a href="/login">Log in</a><a href="/register" class="btn btn-small">Sell your books</a>`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · The Book Scout Marketplace</title>
<link rel="stylesheet" href="/css/style.css">
</head>
<body>
<header class="masthead">
  <div class="masthead-inner">
    <a class="brand" href="/"><img class="brand-logo" src="/logo.webp" alt="The Book Scout logo" width="52" height="52">${BOOK_MARK}<span>The Book Scout <em>Marketplace</em></span></a>
    <nav class="main-nav">
      <a href="/">The shelf</a>
      ${accountLinks}
      ${isAdmin ? '<a href="/admin">Admin</a>' : ''}
    </nav>
  </div>
  <div class="gold-rule"></div>
</header>
${demoBanner}
<main class="wrap">
${flashHtml}
${body}
</main>
<footer class="footer">
  <p>The Book Scout Marketplace — every book is the actual copy in the photo, with honest condition notes.
  Sellers ship their own books: order first, then the seller contacts you to arrange shipping.</p>
  <p class="policy-note">Platform rule: no pornography or adult material is sold here. <a href="/admin/login">Owner admin</a></p>
</footer>
</body>
</html>`;
}

function listingCard(l) {
  const sellerLine = l.is_house
    ? '<span class="badge badge-house">The Book Scout</span>'
    : `<span class="badge">Seller: ${esc(l.seller_name || 'Independent seller')}</span>`;
  const sold = l.status === 'sold' ? '<span class="badge badge-sold">Sold</span>' : '';
  return `<article class="card">
    <a href="/listings/${l.id}"><img class="card-photo" src="/uploads/${esc(l.photo)}" alt="Cover of ${esc(l.title)}" loading="lazy"></a>
    <div class="card-body">
      <h3><a href="/listings/${l.id}">${esc(l.title)}</a></h3>
      <p class="author">${esc(l.author)}</p>
      <p class="meta">${esc(l.format)} · ${esc(l.condition)}</p>
      <p class="price">${money(l.price_cents)}</p>
      <div class="card-badges">${sellerLine}${sold}</div>
    </div>
  </article>`;
}

function shelfPage({ listings, genres, q, genre, ...rest }) {
  const options = ['All genres', ...genres]
    .map((g) => {
      const val = g === 'All genres' ? '' : g;
      const sel = (genre || '') === val ? ' selected' : '';
      return `<option value="${esc(val)}"${sel}>${esc(g)}</option>`;
    })
    .join('');
  const cards = listings.length
    ? listings.map(listingCard).join('')
    : '<p class="empty">No books match that search yet. Try a different title, author, or genre.</p>';
  const body = `
<section class="hero">
  <h1>On the shelf</h1>
  <p>Used books from The Book Scout and independent sellers. Every listing is the actual copy in the photo.</p>
  <form class="search-row" method="get" action="/">
    <input type="search" name="q" value="${esc(q || '')}" placeholder="Search by title or author…" aria-label="Search by title or author">
    <select name="genre" aria-label="Filter by genre">${options}</select>
    <button class="btn" type="submit">Search</button>
  </form>
</section>
<section class="grid">${cards}</section>`;
  return layout({ title: 'The shelf', body, ...rest });
}

function listingPage({ listing, seller, canBuy, buyNote, ...rest }) {
  const isHouse = listing.is_house === 1;
  const fee = Math.round(listing.price_cents * 0.10);
  let buyBlock = '';
  if (listing.status === 'sold') {
    buyBlock = '<p class="sold-note">This copy has been sold.</p>';
  } else if (listing.status === 'removed') {
    buyBlock = '<p class="sold-note">This listing is no longer available.</p>';
  } else if (isHouse) {
    buyBlock = `<a class="btn btn-buy" href="${esc(listing.pay_link)}" rel="noopener">Buy now — ${money(listing.price_cents)}</a>
      <p class="buy-note">Sold by The Book Scout. Checkout runs through the owner's secure Stripe payment link.</p>`;
  } else if (canBuy) {
    buyBlock = `<a class="btn btn-buy" href="/checkout/${listing.id}">Buy now — ${money(listing.price_cents)}</a>
      <p class="buy-note">Sold by ${esc(seller ? seller.name : 'an independent seller')}. Order first, then the seller contacts you to arrange shipping.</p>`;
  } else {
    buyBlock = `<button class="btn btn-buy" disabled>Buy now — ${money(listing.price_cents)}</button>
      <p class="buy-note">${esc(buyNote || 'This seller is finishing their payout setup; buying opens as soon as it is ready.')}</p>`;
  }
  const splitNote = isHouse
    ? ''
    : `<p class="split-note">Marketplace split: seller receives ${money(listing.price_cents - fee)} · platform fee (10%) ${money(fee)}.</p>`;
  const body = `
<article class="detail">
  <div class="detail-photo"><img src="/uploads/${esc(listing.photo)}" alt="Cover of ${esc(listing.title)}"></div>
  <div class="detail-body">
    <h1>${esc(listing.title)}</h1>
    <p class="author">by ${esc(listing.author)}</p>
    <p class="price price-big">${money(listing.price_cents)}</p>
    <dl class="specs">
      <div><dt>Format</dt><dd>${esc(listing.format)}</dd></div>
      <div><dt>Genre</dt><dd>${esc(listing.genre)}</dd></div>
      <div><dt>Condition</dt><dd>${esc(listing.condition)}</dd></div>
      <div><dt>Seller</dt><dd>${isHouse ? 'The Book Scout' : esc(seller ? seller.name : 'Independent seller')}</dd></div>
    </dl>
    <p class="description">${esc(listing.description)}</p>
    ${buyBlock}
    ${splitNote}
    <details class="report-box">
      <summary>Report this listing</summary>
      <form method="post" action="/listings/${listing.id}/report">
        <label>What's wrong with this listing?
          <input type="text" name="reason" maxlength="300" placeholder="e.g. adult content, wrong item, scam">
        </label>
        <label>Your email (optional)
          <input type="email" name="reporter_email" maxlength="120">
        </label>
        <button class="btn btn-small" type="submit">Send report</button>
      </form>
    </details>
  </div>
</article>`;
  return layout({ title: listing.title, body, ...rest });
}

function authPage({ mode, error, ...rest }) {
  const isLogin = mode === 'login';
  const body = `
<section class="panel narrow">
  <h1>${isLogin ? 'Log in' : 'Create your seller account'}</h1>
  ${error ? `<p class="form-error">${esc(error)}</p>` : ''}
  <form method="post" action="/${isLogin ? 'login' : 'register'}" class="stack">
    ${isLogin ? '' : '<label>Your name or shop name<input type="text" name="name" required maxlength="80"></label>'}
    <label>Email<input type="email" name="email" required maxlength="120"></label>
    <label>Password<input type="password" name="password" required minlength="8" maxlength="200"></label>
    <button class="btn" type="submit">${isLogin ? 'Log in' : 'Create account'}</button>
  </form>
  <p>${isLogin ? 'New here? <a href="/register">Create a seller account</a>.' : 'Already registered? <a href="/login">Log in</a>.'}</p>
</section>`;
  return layout({ title: isLogin ? 'Log in' : 'Register', body, ...rest });
}

const POLICY_TEXT = `Marketplace rules: No pornography or adult material of any kind may be listed on The Book Scout Marketplace — no adult books, magazines, or media, and no sexual content in titles, descriptions, or photos. Listings that break this rule are rejected automatically and may be removed at any time. List only books you own and can ship.`;

function sellPage({ error, values = {}, liveMode, ...rest }) {
  const v = (k) => esc(values[k] || '');
  const body = `
<section class="panel">
  <h1>Sell a book</h1>
  <p>Your listing goes live the moment you post it. Buyers check out here; the sale splits automatically:
  you receive <strong>90%</strong>, the platform fee is <strong>10%</strong>.</p>
  ${error ? `<p class="form-error">${esc(error)}</p>` : ''}
  <form method="post" action="/sell" enctype="multipart/form-data" class="stack">
    <label>Cover photo (the actual copy you're selling)
      <input type="file" name="photo" accept="image/*" required>
    </label>
    <label>Title<input type="text" name="title" required maxlength="200" value="${v('title')}"></label>
    <label>Author<input type="text" name="author" required maxlength="120" value="${v('author')}"></label>
    <div class="two-col">
      <label>Format
        <select name="format">
          ${['Paperback', 'Hardcover', 'Large paperback', 'Mass market paperback', 'Catalog', 'Other'].map((f) => `<option${values.format === f ? ' selected' : ''}>${f}</option>`).join('')}
        </select>
      </label>
      <label>Genre
        <select name="genre">
          ${['Music', 'Automotive', 'Home & Garden', 'Fiction', 'Nonfiction', 'History', 'Science', 'Children', 'Religion', 'Other'].map((g) => `<option${values.genre === g ? ' selected' : ''}>${g}</option>`).join('')}
        </select>
      </label>
    </div>
    <div class="two-col">
      <label>Condition
        <select name="condition">
          ${['Like New', 'Very Good', 'Good', 'Acceptable'].map((c) => `<option${values.condition === c ? ' selected' : ''}>${c}</option>`).join('')}
        </select>
      </label>
      <label>Your price (USD)
        <input type="number" name="price" id="price-input" required min="1" max="10000" step="0.01" value="${v('price')}">
      </label>
    </div>
    <p class="split-preview" id="split-preview">Enter a price to see your split.</p>
    <label>Description — be honest about wear, marks, and stickers
      <textarea name="description" rows="4" maxlength="2000">${v('description')}</textarea>
    </label>
    <fieldset class="policy-box">
      <legend>Marketplace rules</legend>
      <p>${POLICY_TEXT}</p>
      <label class="check"><input type="checkbox" name="agree_policy" value="yes" required> I agree — my listing contains no pornography or adult material.</label>
    </fieldset>
    <button class="btn" type="submit">Post listing — goes live now</button>
  </form>
  <script>
    var input = document.getElementById('price-input');
    var out = document.getElementById('split-preview');
    function update() {
      var p = parseFloat(input.value);
      if (!p || p <= 0) { out.textContent = 'Enter a price to see your split.'; return; }
      var fee = Math.round(p * 10) / 100;
      out.textContent = 'At $' + p.toFixed(2) + ': platform fee (10%) $' + fee.toFixed(2) + ' · you receive $' + (p - fee).toFixed(2) + '.';
    }
    input.addEventListener('input', update); update();
  </script>
</section>`;
  return layout({ title: 'Sell a book', body, ...rest });
}

function dashboardPage({ user, listings, orders, totals, connectStatus, liveMode, ...rest }) {
  const rows = listings.length
    ? listings.map((l) => `<tr><td><a href="/listings/${l.id}">${esc(l.title)}</a></td><td>${money(l.price_cents)}</td><td>${esc(l.status)}</td><td>${esc(String(l.created_at).slice(0, 10))}</td></tr>`).join('')
    : '<tr><td colspan="4">No listings yet. <a href="/sell">Post your first book</a>.</td></tr>';
  const sales = orders.length
    ? orders.map((o) => `<tr><td>${esc(o.title)}</td><td>${esc(o.buyer_name)}</td><td>${esc(o.buyer_email)}</td><td>${money(o.price_cents)}</td><td>${money(o.seller_cents)}</td><td>${esc(o.mode)}</td></tr>`).join('')
    : '<tr><td colspan="6">No sales yet.</td></tr>';
  let connectBlock = '';
  if (connectStatus === 'ready') {
    connectBlock = `<p class="ok-note">Payouts are set up — your Buy buttons are live and Stripe sends your 90% to your account on each sale.</p>`;
  } else if (liveMode) {
    connectBlock = `<p>To get paid, connect your Stripe account. Stripe verifies your identity and bank details; the marketplace never sees them.</p>
      <form method="post" action="/seller/connect"><button class="btn" type="submit">Set up payouts with Stripe</button></form>
      <p class="buy-note">Until payouts are ready, your listings are visible but their Buy buttons stay off.</p>`;
  } else {
    connectBlock = `<p>Demo mode: payout setup is simulated here. When the marketplace goes live with Stripe keys, you'll onboard through Stripe Connect and your 90% will be paid automatically.</p>
      <form method="post" action="/seller/connect"><button class="btn" type="submit">Simulate payout setup</button></form>`;
  }
  const body = `
<section class="panel">
  <h1>Seller dashboard</h1>
  <p>Signed in as <strong>${esc(user.name)}</strong> (${esc(user.email)}).</p>
  <div class="stat-row">
    <div class="stat"><span class="stat-num">${money(totals.earned)}</span><span class="stat-label">Your earnings (90% share)</span></div>
    <div class="stat"><span class="stat-num">${totals.sales}</span><span class="stat-label">Sales</span></div>
    <div class="stat"><span class="stat-num">${totals.live}</span><span class="stat-label">Live listings</span></div>
  </div>
  <h2>Payouts</h2>
  ${connectBlock}
  <h2>My listings <a class="btn btn-small" href="/sell">+ Sell a book</a></h2>
  <table class="table"><thead><tr><th>Title</th><th>Price</th><th>Status</th><th>Posted</th></tr></thead><tbody>${rows}</tbody></table>
  <h2>My sales</h2>
  <p class="buy-note">Buyers check out first; then you contact them at the email shown to arrange shipping.</p>
  <table class="table"><thead><tr><th>Book</th><th>Buyer</th><th>Buyer email</th><th>Price</th><th>You receive</th><th>Mode</th></tr></thead><tbody>${sales}</tbody></table>
</section>`;
  return layout({ title: 'Seller dashboard', body, liveMode, ...rest });
}

function checkoutPage({ listing, liveMode, error, ...rest }) {
  const fee = Math.round(listing.price_cents * 0.10);
  const body = `
<section class="panel narrow">
  <h1>Checkout</h1>
  <div class="checkout-item">
    <img src="/uploads/${esc(listing.photo)}" alt="Cover of ${esc(listing.title)}">
    <div>
      <h2>${esc(listing.title)}</h2>
      <p>${esc(listing.author)} · ${esc(listing.condition)}</p>
      <p class="price">${money(listing.price_cents)}</p>
      <p class="split-note">Seller receives ${money(listing.price_cents - fee)} · platform fee (10%) ${money(fee)}.</p>
    </div>
  </div>
  ${error ? `<p class="form-error">${esc(error)}</p>` : ''}
  <form method="post" action="/checkout/${listing.id}" class="stack">
    <label>Your name<input type="text" name="buyer_name" required maxlength="100"></label>
    <label>Your email — the seller contacts you here to arrange shipping<input type="email" name="buyer_email" required maxlength="120"></label>
    <label>Phone (optional)<input type="tel" name="buyer_phone" maxlength="40"></label>
    ${liveMode
      ? '<p class="buy-note">Next step: secure card payment through Stripe. Your 10%-included price is the total you pay.</p><button class="btn" type="submit">Continue to payment</button>'
      : '<p class="buy-note">Demo mode: this simulates the Stripe payment. No card is charged.</p><button class="btn" type="submit">Simulate payment — ' + money(listing.price_cents) + '</button>'}
  </form>
</section>`;
  return layout({ title: 'Checkout', body, liveMode, ...rest });
}

function thanksPage({ order, listing, ...rest }) {
  const body = `
<section class="panel narrow">
  <h1>Order confirmed</h1>
  <p>You ordered <strong>${esc(listing.title)}</strong> for ${money(order.price_cents)}${order.mode === 'demo' ? ' (simulated payment — demo mode)' : ''}.</p>
  <p>What happens next: the seller has your email (<strong>${esc(order.buyer_email)}</strong>) and will contact you to arrange shipping.</p>
  <p><a class="btn" href="/">Back to the shelf</a></p>
</section>`;
  return layout({ title: 'Order confirmed', body, ...rest });
}

function adminLoginPage({ error, ...rest }) {
  const body = `
<section class="panel narrow">
  <h1>Owner admin</h1>
  ${error ? `<p class="form-error">${esc(error)}</p>` : ''}
  <form method="post" action="/admin/login" class="stack">
    <label>Admin password<input type="password" name="password" required></label>
    <button class="btn" type="submit">Log in</button>
  </form>
</section>`;
  return layout({ title: 'Admin login', body, ...rest });
}

function adminPage({ stats, listings, orders, reports, blocked, ...rest }) {
  const listingRows = listings.map((l) => `<tr>
      <td><a href="/listings/${l.id}">${esc(l.title)}</a></td>
      <td>${l.is_house ? 'House' : esc(l.seller_name || '')}</td>
      <td>${money(l.price_cents)}</td><td>${esc(l.status)}</td>
      <td>${l.status !== 'removed' ? `<form method="post" action="/admin/listings/${l.id}/remove"><button class="btn btn-small btn-danger" type="submit">Remove</button></form>` : ''}</td>
    </tr>`).join('');
  const orderRows = orders.length
    ? orders.map((o) => `<tr><td>${esc(o.title)}</td><td>${o.seller_id ? esc(o.seller_name || '') : 'House'}</td><td>${esc(o.buyer_email)}</td><td>${money(o.price_cents)}</td><td>${money(o.fee_cents)}</td><td>${money(o.seller_cents)}</td><td>${esc(o.mode)}</td><td>${esc(String(o.created_at).slice(0, 10))}</td></tr>`).join('')
    : '<tr><td colspan="8">No sales yet.</td></tr>';
  const reportRows = reports.length
    ? reports.map((r) => `<tr><td><a href="/listings/${r.listing_id}">${esc(r.title)}</a></td><td>${esc(r.reason || '(no reason given)')}</td><td>${esc(r.reporter_email || '')}</td><td>${esc(String(r.created_at).slice(0, 10))}</td>
      <td><form method="post" action="/admin/reports/${r.id}/dismiss" class="inline"><button class="btn btn-small" type="submit">Dismiss</button></form>
      <form method="post" action="/admin/reports/${r.id}/remove" class="inline"><button class="btn btn-small btn-danger" type="submit">Remove listing</button></form></td></tr>`).join('')
    : '<tr><td colspan="5">No open reports.</td></tr>';
  const blockedRows = blocked.length
    ? blocked.map((b) => `<tr><td>${esc(b.title)}</td><td>${esc(b.seller_email || '')}</td><td>${esc(b.matched_terms)}</td><td>${esc(String(b.created_at).slice(0, 10))}</td></tr>`).join('')
    : '<tr><td colspan="4">The content screen has not stopped anything yet.</td></tr>';
  const body = `
<section class="panel">
  <h1>Owner admin</h1>
  <div class="stat-row">
    <div class="stat"><span class="stat-num">${money(stats.gross)}</span><span class="stat-label">Gross sales</span></div>
    <div class="stat"><span class="stat-num">${money(stats.fees)}</span><span class="stat-label">Your platform fees (10%)</span></div>
    <div class="stat"><span class="stat-num">${money(stats.toSellers)}</span><span class="stat-label">Paid to sellers</span></div>
    <div class="stat"><span class="stat-num">${stats.sales}</span><span class="stat-label">Sales</span></div>
  </div>

  <h2>All listings</h2>
  <table class="table"><thead><tr><th>Title</th><th>Seller</th><th>Price</th><th>Status</th><th></th></tr></thead><tbody>${listingRows}</tbody></table>

  <h2>Sales ledger</h2>
  <table class="table"><thead><tr><th>Book</th><th>Seller</th><th>Buyer</th><th>Price</th><th>Your 10%</th><th>Seller gets</th><th>Mode</th><th>Date</th></tr></thead><tbody>${orderRows}</tbody></table>

  <h2>Open reports (${reports.length})</h2>
  <table class="table"><thead><tr><th>Listing</th><th>Reason</th><th>Reporter</th><th>Date</th><th></th></tr></thead><tbody>${reportRows}</tbody></table>

  <h2>Stopped by the content screen</h2>
  <table class="table"><thead><tr><th>Attempted title</th><th>Seller</th><th>Matched terms</th><th>Date</th></tr></thead><tbody>${blockedRows}</tbody></table>
</section>`;
  return layout({ title: 'Admin', body, ...rest });
}

module.exports = {
  esc, money, layout, shelfPage, listingPage, authPage, sellPage,
  dashboardPage, checkoutPage, thanksPage, adminLoginPage, adminPage, POLICY_TEXT,
};
