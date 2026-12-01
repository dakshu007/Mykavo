-- Search Console beyond the main results page.
--
-- Google's December 2026 Search Console update put AI Overviews and AI Mode
-- reporting (query groups, impression share, AI clicks and CTR) in the
-- Search Console screens only; the API still folds that traffic into web
-- totals. What the API does expose, and MyKavo did not yet pull, is traffic
-- from Google Lens and Circle to Search ("webMultimodal"), from Discover, and
-- the branded vs non-branded split. These are stored as extra dimensions on
-- gsc_dimension_row, so no new table is needed.

ALTER TYPE "GscDimension" ADD VALUE IF NOT EXISTS 'SURFACE';
ALTER TYPE "GscDimension" ADD VALUE IF NOT EXISTS 'MULTIMODAL_PAGE';
ALTER TYPE "GscDimension" ADD VALUE IF NOT EXISTS 'DISCOVER_PAGE';
ALTER TYPE "GscDimension" ADD VALUE IF NOT EXISTS 'BRANDED';
