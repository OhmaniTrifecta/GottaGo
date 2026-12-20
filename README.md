# GottaGo

Places I've been, places I want to go, and the trips in between. A single-page, phone-friendly app you can install to your home screen, built like Shelfie.

## What's in it

- **Places:** *Been there* (dates, 1–5 star ratings, photos, notes, tags) and *Wishlist*. Any wishlist place turns into a trip plan.
- **Map:** places you've been, your wishlist, trips, cruise ports and home airports.
- **Trips:** fly, cruise, road trip or train. Each plan has:
  - **Flights:** Google Flights, Skyscanner and Kayak links filled in with your airport, dates, adults and kids' ages, plus saved deals.
  - **Stays:** Booking.com, Airbnb, Hotels.com and Vrbo links filled in the same way (for cruises, the night before you sail), plus saved deals.
  - **Cruise:** departure port, line, ship, ports of call, sailing searches per line, and saved cruise deals.
  - **Do, see & eat:** built-in suggestions, plus live listings from Wikivoyage.
  - **Budget:** planned vs. spent by category, with a spending log.
  - **Videos & tips:** paste YouTube, TikTok or Instagram links with notes.
- **Sorting:** by price, cost per day, travel time, and best time to travel (season, crowds, storm months, plus real weather from Open-Meteo).
- **Saved:** favorites and a price watch list. Every price is stamped with the date and time it was seen; drops and prices under your target are flagged.
- **What to do there:** nearby landmarks with photos (Wikipedia), sights with ticket prices and hours (Wikivoyage), and ticket links (GetYourGuide, Viator).
- **Good to know:** weather now, local time, currency and exchange rate, language, driving side, calling code, and US passport advisories.
- **Discover:** recommendations from your ratings and wishlist, and what's in season soon.

No live price feeds and no paid services: maps are OpenStreetMap/CARTO; place search and weather are Open-Meteo; descriptions come from Wikipedia and Wikivoyage. Costs shown before you save deals or a budget are rough estimates.

## Files

- `index.html`: page and styles
- `app.js`: storage and sync, places, map, discover, settings
- `trip.js`: trip plans
- `starter.js`: built-in destinations, cruise home ports and ports of call, home airports, cruise lines
- `api/`: Vercel functions (`data.js`, `auth.js`, `photo.js`, shared `_store.js`)
- `sw.js`, `manifest.webmanifest`, icons: installable app and offline support

## Saving on Vercel (one-time setup, free)

Like Shelfie, GottaGo saves to **Vercel Blob**. Unlike Shelfie, *reading* also needs the passcode, because trip dates show when nobody is home.

1. In the Vercel project: **Storage → Create → Blob**, connect it to this project, and keep it **private**. This adds `BLOB_READ_WRITE_TOKEN`.
2. **Settings → Environment Variables:** add `ADMIN_PASSCODE` with a passcode of your choice.
3. Redeploy, open the site, and sign in with that passcode.

Until both are set, the app still works but saves only on the device you're using (a banner says so).

## Automatic fare snapshots (optional, free)

1. Sign up at travelpayouts.com and join the Aviasales program.
2. Copy your API token (Profile → API token).
3. In Vercel: **Settings → Environment Variables**, add `TRAVELPAYOUTS_TOKEN`, then redeploy.

GottaGo then shows the cheapest fares travelers found in the last few days (cached by Aviasales, per person) and adds a snapshot to every watched flight each morning (`/api/refresh-watch`, Vercel Cron). Optionally add `CRON_SECRET` so only Vercel can run that check.

## Install on your phone

- **iPhone:** open the site in Safari → Share → *Add to Home Screen*.
- **Android:** open it in Chrome → ⋮ → *Install app*.

## Testing locally

```
npm install
ADMIN_PASSCODE=test node scripts/dev-server.js
```

Then open http://localhost:3000. Data goes into `.localdata/` (ignored by git).
