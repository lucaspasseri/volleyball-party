# Demonstrations

These Playwright captures use the actual application, disposable PostgreSQL databases, and a local Auth fixture. The invitation shows the public event information. Guest names, portraits, placements and analytics in the demonstrations come from synthetic fixtures. The featured beach composition uses the original beach stickers. Publication decisions for tribute artwork are tracked in the [artwork manifest](../art/tribute-manifest.json).

| Media | What to look for | Capture source |
| --- | --- | --- |
| [Desktop invitation](invitation.webp) and [mobile invitation](mobile-invitation.webp) | The same invitation and navigation across viewports | Landing suite, `invitation.png` |
| [Shared playground](populated.webp) | Six fictional placements and the original illustrated beach | `beach.spec.ts`, `populated.png` |
| [Overview](analytics-dashboard.webp) | Date filters, consented engagement and saved RSVP totals | `dashboard.spec.ts`, `analytics-dashboard.png` |
| [Spatial heatmap](spatial-heatmap.webp) | A protected heatmap over the same artwork | `spatial.spec.ts`, `spatial-heatmap.png` |
| [Data Studio lineage](data-lineage.webp) | A published synthetic dataset and the selected event-fact dependency | `studio.spec.ts`, `data-lineage.png` |
| [RSVP](rsvp.gif) and [saved confirmation](rsvp-confirmation.webp) | A fictional guest signs in, submits and sees confirmation | Existing recordings. Reproduce the interaction in `rsvp.spec.ts`. |
| [Sticker placement](placement.gif) and [playground exploration](explore.gif) | A synthetic portrait is placed. The shared beach supports zoom and guest selection. | Existing recordings. Reproduce the interactions in `characters.spec.ts` and `beach.spec.ts`. |
| [Mobile playground](mobile-beach.webp) | The compact map and touch controls | Existing capture. A fresh mobile `populated.png` is available from `beach.spec.ts`. |

## Regenerate the screenshots

Install Chromium and make the PostgreSQL tools available as described in the [testing guide](../analytics/testing.md). Run the capture tests from the repository root.

```sh
CAPTURE_DOCS=1 npm run test:e2e -- -g 'six sections'
CAPTURE_DOCS=1 npm run test:e2e:rsvp -- beach.spec.ts dashboard.spec.ts spatial.spec.ts studio.spec.ts --project desktop
```

Find the PNGs in `test-results/` and `test-results-rsvp/` in the named test and project folders. Choose the matching desktop or mobile artifact. The overview and heatmap PNGs include the full page. The current desktop crops use the top 1,230 pixels of the overview and rows 700–1708 around the heatmap panel. Encode screenshots with the existing Sharp dependency, replacing the input path with the artifact you selected.

```sh
node --input-type=module -e 'import sharp from "sharp"; await sharp(process.argv[1]).resize({ width: 1280, withoutEnlargement: true }).webp({ quality: 86 }).toFile(process.argv[2]);' path/to/invitation.png docs/media/invitation.webp
```

Use `--debug` with a single project and test name to replay an interaction in a visible browser. The legacy GIFs have no checked-in recording automation. Review any replacement at its published size and check the frame sequence for private data and artwork publication status.
