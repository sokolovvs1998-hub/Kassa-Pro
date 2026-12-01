# iOS preview

The iPhone preview is a PWA, not a native iOS binary. It must not be deployed over the stable Pages site or use production financial records.

Deployment: dedicated Pages repository Kassa-Pro-Preview, publishing main / root, or an isolated preview host. Generate the preview from develop/v3 using scripts/build-ios-preview.cjs. Its storage key is kassa_pro_v3_preview, cache names have a separate prefix, manifest label is Kassa PRO Beta. Android production package and signing remain unchanged. The shared GitHub Pages origin is not a security boundary: use synthetic test data only. Do not copy real backups to the preview.

iPhone: open the hosted HTTPS URL in Safari, Share → Add to Home Screen (Open as Web App if offered). Test navigation, readable amounts, light/dark, input forms, safe areas, widget ordering and browser persistence. Safari storage can be removed by the browser or user, so keep backup/export available. Native Android biometrics and file bridge are unavailable; test these in the separate Android beta.

Release checklist: verify preview source differs from stable only in explicit preview transforms, no private data, service worker scope, manifest and startup syntax; then open on iPhone. No production Pages settings changes.

Actual isolated Pages repository: `sokolovvs1998-hub/-Kassa-Pro-Preview` (leading hyphen). Demo URL: https://sokolovvs1998-hub.github.io/-Kassa-Pro-Preview/?demo=1 . The help page has a confirmed reset for demo data only, useful when testing a new month. Deploy generated files to that repository only; never to Kassa1 or the stable Kassa-Pro Pages root.
