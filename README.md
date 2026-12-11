# Speed Champions Showcase

A one-page site for designing a 3D-printable display stand for a Speed Champions car. The stand holds the car on a tilted platform, has a two-stud spot for the driver, and carries the car's name on its front wall. Everything runs in the browser; the download is a binary STL in millimetres.

## Run it locally

There is no build step, but the page must be served over HTTP (browsers block modules and WASM on `file://`):

```sh
python3 -m http.server 8000
```

Then open <http://localhost:8000>.

## Deploy

Cloudflare Workers serves the repository root as static assets (`wrangler.jsonc`). Files that are not part of the site are listed in `.assetsignore`, and cache headers live in `_headers`.

Workers Builds is connected to this GitHub repo: a push to `main` deploys to production at <https://lego-speed-showcase-stands.bfmw-dev.workers.dev>, and a push to any other branch uploads a preview version. To deploy by hand:

```sh
npx wrangler deploy
```

## Sharing a design

Any setting that differs from the default is kept in the URL, so a link reproduces the design, for example `/?text=Porsche%20963&font=racing-sans-one`. An uploaded font is the one thing a link cannot carry.

## Layout

| Path | What it holds |
| --- | --- |
| `index.html`, `css/style.css` | The page and its styles |
| `js/model.js` | The stand's geometry, parameter list and limits |
| `js/text.js` | Font outlines to polygons |
| `js/viewer.js` | The 3D preview |
| `js/stl.js` | STL export |
| `js/main.js` | Controls, URL state, font loading |
| `fonts/` | Bundled fonts, with their licences in `fonts/licenses/` |
| `vendor/` | Third-party libraries, copied unmodified |

To add a font, drop a `.ttf` into `fonts/` and add a line to `FONTS` in `js/main.js`. To change a default or a slider range, edit `PARAMS` in `js/model.js`.

## Third-party code

| Library | Version | Licence | Used for |
| --- | --- | --- | --- |
| [three.js](https://threejs.org) | 0.187.0 | MIT | Preview |
| [manifold-3d](https://github.com/elalish/manifold) | 4.0.0 | Apache-2.0 | Solid geometry |
| [opentype.js](https://opentype.js.org) | 1.3.4 | MIT | Reading fonts |

The fonts come from Google Fonts (Latin subsets). All are under the SIL Open Font License except Permanent Marker, which is Apache-2.0.

## Disclaimer

Fan-made. LEGO® and Speed Champions are trademarks of the LEGO Group, which does not sponsor, authorize or endorse this site.
