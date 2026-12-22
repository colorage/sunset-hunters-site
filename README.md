# sunset-hunters-site
Site for sunset-hunters-club

`auth-callback.html` must be published at the site root: the mobile app's signup,
resend and email-change flows redirect to `https://sunsethunters.club/auth-callback.html`.
Keep this URL in Supabase Auth's allowed redirect URLs. The page forwards the
confirmation parameters to the app and offers a manual return if automatic opening
is blocked. A matching source copy lives in the app repository's `site/` folder.
Run the handoff checks with `node --test auth-callback.test.mjs`.

## Web app (`/app`)

`app/` is the built web version of the app. Don't edit it here: in the app repository run
`npm run web:build`, then replace this folder with the contents of `dist/web`. `.nojekyll` must
stay at the site root, otherwise GitHub Pages leaves out the `_expo` and `node_modules` folders.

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

## Threads automation (`/threads`)

`threads/index.html` is a private, `noindex` dashboard for the club's Threads account. It shows
the rolling week of text posts (Mon next feature, Tue country without photos, Wed best sunset
memory, Thu fact, Fri best spot in a city, Sat new features, Sun community update). Each one can
be edited, regenerated, skipped or published now. Saturday publishes only with the Publish button.
The header switches the interface between Беларуская and English. The browser remembers the
choice locally. Switching languages preserves drafts and never translates posts or replies.
The daily search prepares photo cards with the author, original post, and proposed compliment.
«Даслаць» publishes that reply immediately. «Прапусціць» dismisses it. Unsent previews expire
at midnight. «Шукаць зараз» runs the search before the first batch is ready. A club-only result
can appear as a read-only example while Meta approval is pending. The page also shows the
phrase library, country queue and schedule settings. It holds no data itself: it calls
the `threads` Edge Function (app repository, `supabase/functions/threads`, see
`docs/threads-automation.md`) with the separate `THREADS_ADMIN_SECRET`, kept in session storage.
The Threads token is pasted once under «Падключэнне» and stays on the server.

To preview locally, serve this folder and open
`http://localhost:<port>/threads/?api=http://localhost:<stub-port>/threads` (the `api` override
works only on localhost). Run `node --test threads/*.test.mjs` for the display rules.

## Collaborations (`/collab`)

`collab/index.html` is a private, `noindex` outreach list with three tables: #sunset authors (at least
5 of their own #sunset photos in 30 days), app reviewers and design bloggers, each with a status.
It holds no data itself: it calls the `admin-collab` Edge Function (app repository) with the separate
`COLLAB_ADMIN_SECRET`, kept in session storage. Never commit the list of people to this public site.

To preview locally, open `http://localhost:<port>/collab/?api=http://localhost:<stub-port>/admin-collab`
(the `api` override works only on localhost). Run `node --test collab/*.test.mjs` for the display rules.
