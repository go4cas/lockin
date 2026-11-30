# Lock-In product site

The landing page published to GitHub Pages by `.github/workflows/pages.yml`. Plain HTML, CSS and
a little JavaScript: no build step, no framework, nothing loaded from other sites.

- `index.html`, `site.css`, `site.js`: the page. The look follows the Last Call tokens in
  `assets/tokens.css`; the hero art is the "Last orders" artwork from the console home page.
- `img/`: screenshots of the real app (WebP), from `tests/e2e/design-shots.ts` and the feature
  threads' captures, with local addresses blanked out.
- `img/pub-*`: the two sample themes' logos and TV pictures (copies of `assets/sample-themes/`,
  pictures scaled to 960 wide), for the "Your look" pub cards.
- Fonts are not copied here: the workflow adds `assets/fonts/funnel-*` at publish time.

Preview locally:

```sh
mkdir -p /tmp/lockin-site/fonts && cp -r site/. /tmp/lockin-site/ \
  && cp assets/fonts/funnel-*.woff2 /tmp/lockin-site/fonts/ \
  && python3 -m http.server -d /tmp/lockin-site 8765
```

Keep it generic: no real venue names, hostnames or server details.
