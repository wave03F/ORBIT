# 3D Model Assets

Self-hosted 3D assets for `components/marketing/orbit-delivery-hero/`.

**No asset here is fetched from a third-party repository at runtime.** These
files were downloaded once, during integration, and committed to this
project so the deployed app serves them from its own origin.

## Files present

- `whimsical-world.glb` (2,383,684 bytes) — the planet/globe mesh. Downloaded
  from `fadeichev2121/planet` at commit `b3f70fbf4b577845b1d9d5947c9410fb4d925dae`
  (`models/whimsical-world.glb`), verified against the GitHub API's reported
  blob size.
- `courier.glb` (2,878,400 bytes) — the courier character mesh with its run
  animation, bones `RightArm`/`RightForeArm`/`RightHand`/`CourierBag`.
  Downloaded from the same source commit (`models/courier.glb`), size
  verified the same way.
- `surface.json` — a `{ width: 129, height: 66, radii: number[] }` surface
  displacement map built from **real-world Earth elevation data**: NOAA
  NCEI's ETOPO1 Global Relief Model (Ice Surface variant, 1 arc-minute,
  public domain), queried via NOAA ERDDAP griddap
  (`https://upwell.pfeg.noaa.gov/erddap/griddap/etopo180.csv`) and
  downsampled (latitude stride 166, longitude stride 168) to a 129x66 grid.
  Elevation in meters (range roughly -10,000 m ocean trenches to +8,000 m
  mountain peaks) is linearly mapped to a radius multiplier in [0.93, 1.04],
  matching the subtle-displacement scale of the component's original
  hand-authored map. The resulting radii span 0.935-1.025, so ocean basins
  (notably the Mariana Trench area and the Southern Ocean) sit measurably
  lower than continental landmasses and mountain ranges (the Himalayas,
  Andes, and Rockies are visibly the highest points) when the globe rotates.

## Data source and license

ETOPO1 is produced by NOAA's National Centers for Environmental Information
and is in the public domain (see
https://www.ngdc.noaa.gov/mgg/global/relief/ETOPO1/docs/ETOPO1.pdf). It was
accessed read-only through NOAA's public ERDDAP API at request time during
integration — the committed `surface.json` is a derived, one-time snapshot,
not a live dependency; no runtime code in this app calls NOAA's servers.

## Visual impact

The globe now shows genuine (if visually subtle, matching the original
asset's design) continental and oceanic relief instead of a smooth or
uniform sphere. The courier model, run/idle/greeting animations,
drag-to-rotate, and all other behavior are unaffected.

## DRACO decoder

The component loads the DRACO decoder from Google's `gstatic.com` CDN
(`https://www.gstatic.com/draco/versioned/decoders/1.5.7/`), the same CDN
Google's own `three.js` examples use. If your Content-Security-Policy does
not permit `gstatic.com`, either self-host the decoder under
`/public/draco/` and update `DRACO_DECODER_PATH` in `planet-asset.ts` and
`courier.tsx`, or re-export the `.glb` files without Draco compression.
