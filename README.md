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

## Admin (`/admin`)

`/admin/` (statistics), `/admin/moderate/` (reports), `/admin/insta/`, `/admin/threads/` and
`/admin/collab/` are private, `noindex` pages with one Google sign-in and one navigation bar, both in `admin/shell.mjs`. Sign-in goes through Supabase Auth and
the session is kept apart from the member's own one in `/app`. The pages hold no data and decide nothing:
the Edge Functions answer only accounts whose Google address is in the `ADMIN_GOOGLE_EMAILS` secret (app
repository, `docs/admin-access.md`). The old `/stats/`, `/moderate/`, `/insta/`, `/threads/` and `/collab/` addresses redirect, but
`/threads/?code=…` stays put because Meta returns there when a Threads token is renewed.

`admin/vendor/` holds an unmodified copy of `dist/umd/supabase.js` from `@supabase/supabase-js` (MIT).
To update it, replace the file and the version in its name in all five pages.

To preview locally, serve this folder and open `http://localhost:<port>/admin/?api=http://localhost:<stub-port>`
(the `api` override works only on localhost). The stub stands in for the whole Supabase project: `/auth/v1/…`
and `/functions/v1/…`. Without a stub, sign-in on localhost returns to the live site.
Run `node --test admin/*.test.mjs admin/*/*.test.mjs` for the address and display rules.

### Statistics

`admin/index.html` is a dashboard with DAU/WAU/MAU, growth, retention,
churn, engagement, acquisition sources and photo counts. The marketing part compares the last seven
complete days with the seven before them (with new countries and cities) and shows a 12-week retention
trend, weekly unique authors, the photo funnel, invitations, source quality, top cities and campaign marks.
The author chart counts each publisher once per complete week and breaks out first-ever publishers
and authors posting on multiple days. The funnel uses signups in the selected range by default and
can switch to the last 12 complete weeks. Its three bars use a shared 14-day cohort. The separate
7-day figure includes more recent signups when eligible.
Apply the app repository's `202612300001_admin_photo_metrics.sql` after the two December 27 statistics
migrations. The existing `admin-stats` function forwards the new fields without a redeploy.
It holds no data itself: it asks the `admin-stats` Supabase Edge Function (app repository,
`supabase/functions/admin-stats`) and saves campaign marks through `admin-marks`. When the marketing part
fails, `marketing` is `null` and the rest of the page still works. `admin/stats.mjs` holds the rules for conclusions.
Metric definitions are on the page under "Як лічацца метрыкі".

### Instagram moderation

`admin/insta/` calls the `admin-insta` Edge Function. Deploy the companion app migration and
Edge Functions as described in the app's `docs/instagram-publication.md` before using it.

### Threads automation

`admin/threads/index.html` is a dashboard for the club's Threads account. It shows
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
`docs/threads-automation.md`). The Threads token is pasted once under «Падключэнне» and stays on the server.

### Collaborations

`admin/collab/index.html` is an outreach list with three tables: #sunset authors (at least
3 of their own #sunset photos in 30 days), app reviewers and design bloggers, each with a status.
It calls the `admin-collab` Edge Function (app repository). Never commit the list of people to this public site.

### Reports

`admin/moderate/` lists open reports about photos, avatars and members. It calls the `report-review`
Edge Function (app repository); every decision needs a note for the moderation log.
