# Diagrams

A collection of reusable teaching diagrams.
Each diagram has a directory containing its `index.html` and any downloadable formats.
The root `index.html` is the catalogue and uses the stylesheet from AshGillman.github.io.

## Preview

Run `python3 -m http.server 8000` from this directory and open [localhost:8000](http://localhost:8000/).
GitHub Pages can serve this directory directly from the root of `main` with no build step.

## Margin diagrams

- [The margin concept](./physics/planning/margins/margin-concept/) uses a fixed sequence of 20 field positions.
  The web page and the static exports share `scene.mjs`.
  The PowerPoint uses editable shapes and text. Start Slide Show and advance once per fraction.
- [The van Herk margin recipe](./physics/planning/margins/margin-concept-vanherk/) shows the dose edge and 95% CTV coverage over a 20-fraction course with the published prostate inputs.
  Switching off the margin retains the same field offsets and fraction count for comparison.
  Add `?preset=bias` or `?preset=prostate-ap` to open one of those examples directly.

Run `node --test` to check the fractional dose calculations and margin comparison.

## Regenerate the static margin diagram

Run `node scripts/export-margin.mjs` with Python 3 on the path and `@oai/artifact-tool` and `sharp` available to Node.
With the Codex bundled dependencies, set `RUNTIME_NODE_MODULES` to the bundled packages path.
The SVG, PNG and one-slide PPTX are written to the diagram directory.
