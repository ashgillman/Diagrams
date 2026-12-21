# Diagrams

A collection of reusable teaching diagrams.
Each diagram has a directory containing its `index.html` and any downloadable formats.
The root `index.html` is the catalogue.
It loads the [shared stylesheet](https://ashgillman.github.io/css/main.css) and includes the site header directly so GitHub Pages can serve it without a build step.

## Preview

Run `python3 -m http.server 8000` from this directory and open [localhost:8000](http://localhost:8000/).
GitHub Pages can serve this directory directly from the root of `main` with no build step.

## Photon quantities

[Terminology in Photon Energy Transfer](./physics/fundamentals/photon-quantities/compton-accounting.html) illustrates fluence, energy fluence and five Compton energy balances.
The interactive walkthrough originated in the Library’s `projects/TEAP/5.1.2/compton-accounting.html`.

The five Compton balances are also available as [PowerPoint](./physics/fundamentals/photon-quantities/photon-quantities.pptx), [SVG](./physics/fundamentals/photon-quantities/05-compton-accounting.svg) and [PNG](./physics/fundamentals/photon-quantities/05-compton-accounting.png).
The PowerPoint has editable particle tracks, labels and equations.
Regenerate the SVG with `python3 physics/fundamentals/photon-quantities/regenerate-compton.py`.
The same command exports the PNG when ImageMagick is installed.
Run `node scripts/export-photon-quantities.mjs` to rebuild the PowerPoint from the same track geometry using Python 3 and `@oai/artifact-tool`.
With the Codex bundled dependencies, set `RUNTIME_NODE_MODULES` to the bundled packages path.

## TPS photon transport

[TPS photon transport lab](./physics/planning/tps-transport/) compares five dose calculation models using a synthetic 2D phantom.
The lab and its numerical tests come from the Library’s `projects/tps-transport/`.
The model notes and SVG generator are in the Library’s `syntheses/photon-dose-transport.org`.

## Margin diagrams

- [The margin concept](./physics/planning/margins/margin-concept/) uses a fixed sequence of 20 field positions.
  The web page and the static exports share `scene.mjs`.
  The PowerPoint uses editable shapes and text. Start Slide Show and advance once per fraction.
- [The van Herk margin recipe](./physics/planning/margins/margin-concept-vanherk/) shows the dose edge and 95% CTV coverage over a 20-fraction course with the published prostate inputs.
  Switching off the margin retains the same field offsets and fraction count for comparison.
  Add `?preset=bias` or `?preset=prostate-ap` to open one of those examples directly.

Run `node --test` to check the TPS transport models, fractional dose calculations and margin comparison.

## Regenerate the static margin diagram

Run `node scripts/export-margin.mjs` with Python 3 on the path and `@oai/artifact-tool` and `sharp` available to Node.
With the Codex bundled dependencies, set `RUNTIME_NODE_MODULES` to the bundled packages path.
The SVG, PNG and one-slide PPTX are written to the diagram directory.
