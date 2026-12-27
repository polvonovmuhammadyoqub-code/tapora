# Tapora landing experience

## Assets

- `packages/shared/src/assets/tapora-logo.svg` is the official SVG supplied by Tapora, copied byte for byte. Its aspect ratio, paths, colours and white background are preserved. The browser ICO, 180 px Apple touch icon and 192 px and 512 px app icons in `apps/customer/public` are raster exports of this source. All five workspaces reference the updated browser icons.
- `apps/customer/src/assets/problem-paper.webp` and `problem-paper-small.webp` are exports of a Tapora-specific editorial image generated with Recraft V4.1. The scene is illustrative and contains no customer receipts or real merchant marks.
- `apps/customer/src/assets/products/` contains original Blender renders of one Tapora NFC device concept. The white and black finishes share the same body and print geometry. There are front, three-quarter, top, close-up and checkout views in both finishes, 240 px gallery thumbnails, and one transparent render for the animation. These are concept images for Tapora review. Hardware dimensions, materials and print tolerances require physical validation.
- The supplied reference recording informed the scroll interaction. The site contains only Tapora artwork, generated scenes and existing Tapora assets. All new images are served locally.

## Behaviour

The landing tour uses native scroll and a sticky frame. A single animation-frame callback maps the scroll position to device and phone transforms, text opacity and screen progress. It uses an ordered list for the five explanations and shows them in sequence when reduced motion or a short viewport calls for the static layout. The checkout and receipt screens are illustrative. The sample receipt is non-fiscal and the points balance is simulated.

The hero shows the Tapora NFC device and a sample receipt, built from the same artwork as the scroll tour. It offers two actions: open the wallet and connect a store. Staff workspaces are linked from the footer.

Navigation anchors are `#how-it-works`, `#pricing`, `#business` and `#connect`. The pricing and connect buttons open the same contact dialog. Confirmed prices can be passed to `TaporaNfcSections` as optional `deviceTiyin` and `monthlyTiyin` values. With no prices configured, the page shows the inquiry action. All display copy is available in Uzbek, Russian and English.

## Visual verification

After building the customer app, run `node scripts/landing-browser-check.mjs` to verify the landing against an isolated static server. Set `TAPORA_E2E_WEBKIT=1` to use WebKit and `TAPORA_LANDING_QA_DIR` to capture screenshots and a Chromium recording. The full PostgreSQL verification also runs these assertions with the existing browser suites.
