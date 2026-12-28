# A co-op's piece of a landscape design

A watershed design is larger than one VergeCommon co-op may store (200 KB). `packages/dfm-core/tools/coop-file.mjs` cuts one neighborhood from the public layers behind a design and writes a Landscape Package that VergeCommon imports as it is:

```sh
cd packages/dfm-core && npm ci
node tools/coop-file.mjs <folder with streams, blocks and barriers .geojson> <west,south,east,north> out.json "Name"
```

It keeps the largest streams that fit, draws the corridors with the engine at the stated widths, and marks every road crossing as assumed until someone has looked. The rules are CF1 to CF7 at the top of the file, tested in `packages/dfm-core/test/coop-file.test.mjs`. A box needs at least two forest blocks with a stream through them; many boxes on a valley floor come back with no joined blocks, because roads beside the river leave the corridor too narrow. That is a finding about the ground, not an error.
