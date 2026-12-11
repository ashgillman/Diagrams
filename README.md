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
- [The van Herk margin recipe](./physics/planning/margins/margin-concept-vanherk/) includes the published prostate examples and illustrates a directional bias.
  Add `?preset=bias` or `?preset=prostate-ap` to open one of those examples directly.

## Regenerate the static margin diagram

Run `node scripts/export-margin.mjs` with Python 3 on the path and `@oai/artifact-tool` and `sharp` available to Node.
With the Codex bundled dependencies, set `RUNTIME_NODE_MODULES` to the bundled packages path.
The SVG, PNG and one-slide PPTX are written to the diagram directory.
