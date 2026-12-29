# The redesigned homepage (pixel garden)

Status: on `/pages/staging-test` for the founder to test. The live homepage (`/`) is unchanged.

- Page: `apps/web/src/app/pages/staging-test/page.tsx`. Noindex, not in the sitemap, not in `llms.txt`, linked from nowhere. It is not blocked in `robots.txt`, because Google has to open a page to see its noindex.
- Components: `apps/web/src/components/landing-next/`. `film.tsx` plays a scene by changing one number (`--b`, the current beat); the scenes are plain server HTML in `scenes-story.tsx` and `scenes-product.tsx`, moved by CSS in `scenes.css`. Scenes start in view, stop out of view, rest on their last beat with reduced motion, and the footer has a Pause motion button.
- Words both homepages share: `config/home.ts`, `config/change-categories.ts`, `config/site-nav.ts`. Prices come from `config/plans.ts`.
- Pictures: `public/landing/*.png`, drawn by the scripts in `apps/web/scripts/landing-art/` (`scenes.py`, `icons.py`, `logos.py`, `frames.py`). Every sprite's size is listed in `sprites.ts`.
- Font: Google Sans, kept in the folder with its licence.

## Switching it on

Only after the founder has tested it and said yes, and after Google's January 2027 core update has finished.

1. In `app/page.tsx`, render `<GardenLanding />` with the metadata and structured data already there.
2. Compare old and new once more: title, description, every heading, every link, structured data, Lighthouse.
3. Delete `app/pages/staging-test`.
4. To go back, restore `app/page.tsx` from commit `f82be80`.
