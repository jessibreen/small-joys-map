# Small Joys map

The live web map my class uses for the Small Joys GIS lab. Students draw their small joys as points, lines and polygons on one shared map. Each feature is saved as a row in a Google Sheet, which serves as the class's attribute table.

**Map:** https://jessibreen.github.io/small-joys-map/

This repository is one class's copy of the map. If you want to run Small Joys with your own students, start from [A Guide to Mapping Small Joys](https://github.com/jessibreen/guide_to_mapping_small_joys) instead. It has the facilitation guide, the lab, and a reusable version of this map with full setup instructions.

## What's here

| Path | What it is |
| --- | --- |
| `docs/` | The map page, published by GitHub Pages from `main` → `/docs` |
| `docs/config.js` | Settings for this class: the Google Sheet web app URL, starting view, basemap, and scanned paper map |
| `apps-script/Code.gs` | The script behind the Google Sheet. The live copy runs in Google Apps Script, so this file is only a reference copy. |

## Making changes

- **Sheet or script moved** (for example, to another Google account): deploy the script there, then put the new web app URL in `scriptUrl` in `docs/config.js`. In the script itself, set `SHEET_ID` to the new sheet's ID.
- **Script code changed:** paste it into the Apps Script project and choose **Deploy > Manage deployments > Edit > New version**. This keeps the same URL.
- **Scanned FieldPapers map:** put the JPG in `docs/overlays/` and fill in `overlay` in `docs/config.js`. The guide repo's setup instructions explain how to georeference it.
- **Class code:** lives only in the Apps Script project, never in this repository.

Created by Jessica Breen, Geospatial Research Lab, American University.

## License

The code in this repository is released under the [MIT License](LICENSE). The Small Joys teaching materials in the guide repository have their own license (CC BY-NC-SA 4.0).
