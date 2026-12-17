# sunset-hunters-site
Site for sunset-hunters-club

`auth-callback.html` must be published at the site root: the mobile app's signup,
resend and email-change flows redirect to `https://sunsethunters.club/auth-callback.html`.
Keep this URL in Supabase Auth's allowed redirect URLs. The page forwards the
confirmation parameters to the app and offers a manual return if automatic opening
is blocked. A matching source copy lives in the app repository's `site/` folder.
Run the handoff checks with `node --test auth-callback.test.mjs`.

## Globe rendering

The globe uses locally hosted Natural Earth 1:110m land polygons, sampled into
evenly spaced dots. `land.geojson` is from Natural Earth v5.1.2:
https://github.com/nvkelso/natural-earth-vector/blob/v5.1.2/geojson/ne_110m_land.geojson
The map data is public domain: https://www.naturalearthdata.com/about/terms-of-use/

`globe-math.mjs` supplies geographic sampling and the Sun direction using NOAA's
fractional-year declination and equation-of-time approximation:
https://gml.noaa.gov/grad/solcalc/solareqns.PDF
The displayed terminator is the geometric solar horizon (Sun center at 0°),
while sunset times include the conventional 0.833° refraction/disk correction.
Twilight glow is an artistic treatment, not a forecast of sky conditions.

Serve this folder over HTTP (for example, `python3 -m http.server 4173`) to preview.
Run geographic and terminator checks with `node --test globe-math.test.mjs`.

## Admin statistics (`/stats`)

`stats/index.html` is a private, `noindex` dashboard with DAU/WAU/MAU, growth, retention,
churn, engagement, acquisition sources and photo counts. It holds no data itself: it asks the
`admin-stats` Supabase Edge Function (app repository, `supabase/functions/admin-stats`) with the
`STATS_ADMIN_SECRET` key typed on the login screen. The key stays in the browser's session
storage, or local storage when "remember" is ticked. Metric definitions are on the page under
"Як лічацца метрыкі".

To preview locally against a stub, serve this folder and open
`http://localhost:<port>/stats/?api=http://localhost:<stub-port>/admin-stats` (the `api`
override works only on localhost).

## Instagram moderation

Serve `/insta/` over HTTP. The page uses the separate `INSTA_ADMIN_SECRET`
in session storage. Deploy the companion app migration and Edge Functions
as described in the app's `docs/instagram-publication.md` before using it.
Run `node --test insta/*.test.mjs` for the status rules.
