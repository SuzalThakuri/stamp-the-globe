# Country card research brief
Write one JSON file: an object keyed by ISO alpha-2 code, with exactly the countries assigned to you.
```json
{"JP":{
 "aliases":["nippon"],
 "animal":{"name":"Green pheasant","wiki":"Green pheasant","status":"official","note":"One sentence, max 110 chars."},
 "famous":["Cherry blossoms","Bullet trains","Anime and manga","Sushi"],
 "landmark":{"name":"Mount Fuji","wiki":"Mount Fuji"},
 "dish":{"name":"Ramen","wiki":"Ramen"},
 "fact":"One surprising, true, checkable fact, max 160 chars.",
 "hint":"Clue for a guessing game, max 90 chars; must not contain the country name, its demonym or its capital."
}}
```
Rules
- `status`: "official" (declared in law or by government), "traditional" (widely used national symbol, not legally declared), or "associated" (no national animal; an iconic native species instead). Never pass off "associated" as national. Check the animal for each country on the web; sources often disagree.
- `wiki`: exact English Wikipedia article title that exists, not a disambiguation page, and has a good lead photo. Verify in batches with the API: https://en.wikipedia.org/w/api.php?action=query&redirects=1&prop=pageimages|pageprops&piprop=thumbnail&pithumbsize=640&format=json&titles=A|B|C (max 50 titles; use User-Agent "GlobeGameBuilder/1.0", no personal details). `missing`, `disambiguation` or no thumbnail means choose another title. A flag, map or logo is not a good lead photo.
- `aliases`: lowercase alternative names a player might type (short forms, former names, common abbreviations). No ambiguous ones ("korea", "congo", "guinea" alone). [] if none.
- `famous`: exactly 4 short, positive, specific items, max 32 chars each. Keep everything respectful, neutral and family friendly; avoid politics and conflict.
- `dish` must be a real dish or drink of that country.
- Be fast: batch the requests, no per-country browsing where one list page covers many. Any script you write should finish within about a minute.
- Validate with JSON.parse, all assigned codes present, 4 famous items, length limits. Write only your output file; put scripts and temp files in the scratchpad.
- Reply with at most 8 lines: anything you were unsure of. Do not paste the JSON.
