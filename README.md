# Community Health Atlas

An interactive, browser-based U.S. census tract map for exploring diabetes burden, social vulnerability, HRSA health center locations, eye-care locations, and primary care shortage areas.

## Run locally

Serve this folder with any static web server and open its `index.html`. The map uses Leaflet, OpenStreetMap tiles, Census TIGERweb, and public health data services, so an internet connection is required. There is no build step or package installation.

The map opens with state-level diabetes summaries. Zoom levels 5–6 show county summaries; level 7 and closer show census tracts. SVI, provider locations, and shortage-area data remain tract/local views at zoom level 7+ to keep Census requests manageable. Each boundary request is limited to the current map extent.

Use the county search in the map toolbar to find a U.S. county or county-equivalent area by name, state, or both. Results come from the bundled county summary; selecting one requests its boundary from Census TIGERweb and zooms the map to that area.

Thematic fills are semi-transparent. State names are labeled directly on the map; county and tract labels appear when the view is not too dense, and otherwise appear when hovering or tapping an area. Labels have no background boxes. With both Diabetes and SVI enabled, state, county, and tract popups show both measures. Areas with both measures use a distinct, more opaque violet ramp at every geography level; deepest violet indicates high values relative to both current scales, not an official access designation. County and tract boundaries use darker, stronger outlines for clarity.

## Layers and sources

| Layer | Source and vintage | Notes |
| --- | --- | --- |
| Diabetes burden | Supplied state, county, and tract CSVs | State/county prevalence is adult-population-weighted from tract estimates, not official CDC PLACES state/county estimates. The files do not specify their release vintage; missing summaries and tract values use a soft diagonal hatch, not zero. |
| Social vulnerability (SVI) | CDC/ATSDR SVI 2022, based on ACS 2018–2022 | Overall theme percentile (0–1), with workbook county values for eight states and tract values for 14 states overriding matching public records. The New York workbook's vintage is not stated. Diabetes uses orange, SVI uses blue, and areas with both values shift toward violet; deepest violet marks high values on both current-level scales. This is a visual aid, not a validated composite score or direct access measure; use the HRSA shortage layer for access designations. |
| HRSA health centers | HRSA GIS service | Service delivery locations; verify site details and operating status with HRSA. |
| Eye-care specialty clinics | User-provided CMS Doctors and Clinicians National Downloadable File, retrieved 2026-11-30 | Filtered to primary specialties ophthalmology and optometry, then grouped to practice locations. Some locations use approximate ZIP-code centroids; enrollment does not verify active operations or appointment availability. |
| Primary-care shortage / underserved areas | User-supplied HRSA shortage workbook | Includes primary-care HPSA and MUA/P designations. County summaries appear at zooms 5–6; tract flags at zoom 7+. This workbook snapshot is not a live feed; verify current designation details with HRSA. |

Census tract boundaries are queried from the U.S. Census Bureau TIGERweb. Public-service availability and update schedules can change; displayed estimates and designations are not substitutes for source documentation or local validation.

SVI changes geographic detail as you zoom: state summaries below zoom 5, counties at zooms 5–6, and tracts at zoom 7+. State summaries are calculated from the arithmetic mean of available county overall percentiles; popups also show the county-population-weighted mean for context. These derived means are not official CDC/ATSDR state SVI scores. The supplied workbooks contain 506 county records for Arizona, Colorado, Kansas, Nebraska, New Mexico, North Dakota, Oklahoma, and South Dakota, plus 25,812 tract records covering those states, Florida, Maryland, New York, Pennsylvania, South Carolina, and Virginia. The New York workbook adds 5,397 unique tracts; 148 SVI values are missing or suppressed (`-999`) and remain unmapped. Across all bundled tract records, 372 SVI scores are blank. Blank workbook scores remain unmapped rather than falling back to a public value or being treated as zero. Nationwide county and tract coverage comes from the public CDC/ATSDR SVI 2022 ArcGIS service, with workbook values taking precedence for matching geographies. The New York workbook's data vintage is not stated.

The attached HRSA Data Warehouse workbook (retrieval date stated in the workbook: 2026-11-29) is normalized into `data/HRSA_Shortage_Counties.csv` and `data/HRSA_Shortage_Tracts.csv`. It supplies 3,072 county records and 22,460 unique tract records. The map distinguishes primary-care HPSA (red), MUA/P (purple), and geographies designated for both (violet). One county row with an invalid FIPS was excluded. A tract not present in the workbook is unreported, not confirmed to have no designation. HRSA designations can change; consult the official HRSA data before operational use.

The user-provided `EyeCare_Providers_AllStates.xlsx` workbook's `Practice_Locations` sheet is bundled as `data/EyeCare_Practice_Locations.csv`: 33,602 unique locations across the 50 states and Washington, D.C., with 33,592 mappable ZIP-code centroid coordinates and 10 locations without coordinates. Each map point represents one practice location and shows its available facility, address, provider-count, screening, coordinate-method, and source details. The centroid coordinates are approximate, and provider enrollment does not establish that a site is currently operating, accepting patients, or providing a particular screening service. The workbook also contains provider-level rows; the map intentionally groups these into practice-location points rather than rendering overlapping markers for individual providers.

## Upload your own data

The Diabetes layer uses `data/Diabetes_State_Summary.csv` below zoom 5, `data/Diabetes_County_Summary.csv` at zooms 5–6, and `data/Diabetes_Tracts.csv` at zoom 7+. The summary CSVs contain 51 state/DC rows and 3,143 county-equivalent rows; 2 state and 187 county prevalence values are missing. Summary popups show weighted prevalence, population, estimated adults with diabetes, and tract coverage. Tract popups include the 95% confidence interval and population/access fields. Missing summary or tract prevalence is hatched, not treated as zero. The color scale uses the maximum at the current geography level, so use popup percentages for comparisons across zoom levels. The tract file has 83,522 unique tract IDs, 4,707 blank prevalence values, and a 0.7%–50.8% reported range. Release vintages are not stated.

Use the upload control on a layer card to add a CSV or GeoJSON file. CSVs for other tract layers need an 11-digit `GEOID`/`TRACTFIPS` column and at least one numeric field. CSVs for location layers need `latitude` and `longitude` columns. GeoJSON point features work for location layers; polygon features work for shortage areas. Tract layers also accept GeoJSON features with a tract GEOID property and numeric fields.

Uploads stay in the current browser tab, are not sent to a server, and are cleared when the page is reloaded.
