// EXTRACT MODE — save any on-screen player/enemy/boss to the shared character
// library (shmupX/characters + shmupX/atlases in the evil-invaders RTDB).
//
// Two consumers share this file:
//   - The level editor (static/editor/index.html) uses the pure helpers
//     (collectFrameNames / packFrames / publishRecord) for its PUBLISH TO
//     LIBRARY button and its grid EXTRACT tool.
//   - The hosted game page (routes/games/2028-ai.tsx) also gets the in-game
//     runtime below: an EXTRACT MODE button rides the standalone PAUSE panel
//     (#cmg-pause-panel, hand-patched into game.bundle.js); while the game
//     loop sleeps, a DOM overlay hit-tests the frozen PhaserGameScene so any
//     sprite can be tapped, inspected and published. A pad (or keyboard)
//     drives the same overlay without a pointer: ◀ ▶ step through the
//     player, enemies and boss on screen, A saves the highlighted one under
//     its own name, B closes the card and then leaves (see padKeys).
//
// The library schema mirrors spriteX (see editor/index.html publish notes):
//   atlases/{name}    => { json: JSON.stringify(atlasJson), png: dataURL }
//   characters/{name} => the character record verbatim + { name, textureKey }
// The atlas JSON is stored as a STRING so RTDB never mangles frame-name keys.
// Both live under shmupX's own subtree of the database it shares with cmg
// (lib/rtdb-root.ts): the root-level characters/ and atlases/ are cmg's
// catalog. Callers hand this file the DATABASE URL (opts.db, the page's
// databaseURL) and it puts the root on itself (libraryURL), so no caller can
// publish to cmg's copy by passing the URL it always passed.
(function () {
    'use strict';

    var DEFAULT_DB = 'https://evil-invaders-default-rtdb.firebaseio.com';
    // The subtree the library lives under — window.__RTDB_ROOT__ where the
    // page's Firebase config set it, and the same "shmupX" where it did not
    // (an exported app with no leaderboard stages no config).
    var DEFAULT_ROOT = 'shmupX';

    // The database itself, as the page's Firebase config names it.
    function dbURL() {
        var cfg = window.__FIREBASE_CONFIG__ || window.firebaseConfig;
        return (cfg && cfg.databaseURL) || DEFAULT_DB;
    }

    // Where characters/ and atlases/ are: the database's shmupX/ subtree. A
    // base that already ends in the root is taken as it is, so a caller that
    // passes the scoped URL by mistake does not get shmupX/shmupX/.
    function libraryURL(db) {
        var root = (typeof window.__RTDB_ROOT__ === 'string' && window.__RTDB_ROOT__) || DEFAULT_ROOT;
        var base = String(db || dbURL()).replace(/\/+$/, '');
        var tail = '/' + root;
        return base.slice(-tail.length) === tail ? base : base + tail;
    }

    // A key the editor prefixes with '_' is a variant it set aside, not part
    // of the character: the art a re-skinned boss was made from (anim._idle),
    // the projectile list it replaced (projectileData._texture). The runtime,
    // the level loader and the editor's own walks all skip them, so the card
    // and the published atlas must too — flirty_revenge, re-skinned from
    // Barlog, previewed as Barlog's dive and carried his twelve frames into
    // the library.
    function disabledKey(k) {
        return k.charAt(0) === '_';
    }

    // An enemy that never fires leaves without a projectile. The Dezaemon
    // mapper starts every zako from the starter enemy, so each one carries
    // the stock purple fireball (normalProjectile0-2) in `bulletData` whether
    // it can fire or not, and most of a roster cannot: ryu_level_moon's
    // appearance may fire, but its byte 5 picks geometry 0, the engine's
    // empty routine. Published as-is, that dead projectile was packed into
    // the moon's atlas and kept in its record. The test is the runtime's own
    // (game.bundle.js): a behaviour-driven zako fires only when enabled with
    // a big shot or a geometry other than 0 (initEnemyBehavior, zakoGeometry),
    // and a web enemy's reload loop skips a negative interval (0 reads as
    // 300). A boss is armed by its fire points instead (bossTravelRecord).
    // An enemy without a projectile is what a non-firing one reads as anyway:
    // its projData is null.
    var PROJECTILE_KEYS = ['bulletData', 'projectileData'];

    function zakoGeometry(fire) {
        if (fire.geometry != null) return fire.geometry;
        if (fire.pattern != null) return 10 + fire.pattern;
        return (fire.direction || 0) & 15;
    }

    function neverFires(record) {
        if (!record || typeof record !== 'object') return false;
        var deza = record.dezaemon;
        if (deza && deza.boss) return false;
        var fire = deza && deza.behavior && deza.behavior.fire;
        if (fire) return !(fire.enabled && (fire.bigShot != null || zakoGeometry(fire) !== 0));
        return typeof record.interval === 'number' && record.interval < 0;
    }

    // The record without a projectile it can never fire; the record itself
    // when it has nothing to drop.
    function dropDeadProjectile(record) {
        if (!neverFires(record)) return record;
        var out = record;
        for (var i = 0; i < PROJECTILE_KEYS.length; i++) {
            if (!Object.prototype.hasOwnProperty.call(record, PROJECTILE_KEYS[i])) continue;
            if (out === record) out = Object.assign({}, record);
            delete out[PROJECTILE_KEYS[i]];
        }
        return out;
    }

    // Every frame name a character record references, in order, deduped —
    // the same depth<=2 walk the editor's publish flow uses, so player
    // (texture + shoot*/barrier frame lists), enemy (texture) and boss
    // (anim.*) records all collect correctly. A projectile the record can
    // never fire is not walked (dropDeadProjectile).
    function collectFrameNames(record) {
        record = dropDeadProjectile(record);
        var wanted = [];
        var seen = new Set();
        var collect = function (obj, depth) {
            if (!obj || typeof obj !== 'object' || depth > 2) return;
            for (var k in obj) {
                if (disabledKey(k)) continue;
                var v = obj[k];
                if (Array.isArray(v) && v.length && v.every(function (s) { return typeof s === 'string'; })) {
                    for (var i = 0; i < v.length; i++) {
                        if (!seen.has(v[i])) { seen.add(v[i]); wanted.push(v[i]); }
                    }
                } else if (v && typeof v === 'object') collect(v, depth + 1);
            }
        };
        collect(record, 0);
        return wanted;
    }

    // A cheap content hash of one cropped frame, used to spot the duplicate
    // frames Dezaemon art is full of (an enemy whose four animation slots
    // hold the same picture) so they share one rect in the packed atlas.
    function frameHash(sprite) {
        var d;
        try {
            d = sprite.canvas.getContext('2d').getImageData(0, 0, sprite.w, sprite.h).data;
        } catch (e) {
            return null; // tainted canvas — treat as unique
        }
        var h = 2166136261;
        for (var i = 0; i < d.length; i++) {
            h ^= d[i];
            h = (h + (h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24)) >>> 0;
        }
        return sprite.w + 'x' + sprite.h + ':' + h;
    }

    // How many of a record's frames are visually distinct. Frame lists that
    // collapse to one image do not animate however they are published — the
    // info cards surface this so a static character reads as source art
    // rather than a broken export.
    function uniqueFrameCount(sprites) {
        var seen = {};
        var n = 0;
        for (var i = 0; i < sprites.length; i++) {
            var h = frameHash(sprites[i]);
            if (h === null) { n++; continue; }
            if (!seen[h]) { seen[h] = 1; n++; }
        }
        return n;
    }

    // Shelf-pack cropped frames into one canvas + TexturePacker-style JSON
    // (the same 1024-wide / 2px-pad scheme as the editor's atlas builder).
    // sprites: [{ key, canvas, w, h }]; app tags meta.app for provenance.
    // Pixel-identical frames are packed once and shared by every name that
    // references them, so a four-slot static enemy costs one image.
    function packFrames(sprites, app) {
        var sorted = sprites.slice().sort(function (a, b) { return b.h - a.h; });
        var MW = 1024, P = 2;
        var cx = P, cy = P, rh = 0, fh = 0;
        var pos = {};
        var rectByHash = {};
        var drawList = [];
        sorted.forEach(function (s) {
            var h = frameHash(s);
            if (h !== null && rectByHash[h]) { pos[s.key] = rectByHash[h]; return; }
            if (cx + s.w + P > MW) { cy += rh + P; cx = P; rh = 0; }
            var rect = { x: cx, y: cy };
            pos[s.key] = rect;
            if (h !== null) rectByHash[h] = rect;
            drawList.push(s);
            cx += s.w + P;
            rh = Math.max(rh, s.h);
            fh = Math.max(fh, cy + s.h + P);
        });
        var canvas = document.createElement('canvas');
        canvas.width = MW;
        canvas.height = fh;
        var nc = canvas.getContext('2d');
        var outFrames = {};
        drawList.forEach(function (s) {
            var p = pos[s.key];
            nc.drawImage(s.canvas, p.x, p.y);
        });
        sorted.forEach(function (s) {
            var p = pos[s.key];
            outFrames[s.key] = {
                frame: { x: p.x, y: p.y, w: s.w, h: s.h }, rotated: false, trimmed: false,
                spriteSourceSize: { x: 0, y: 0, w: s.w, h: s.h }, sourceSize: { w: s.w, h: s.h },
            };
        });
        var atlasJson = {
            frames: outFrames,
            meta: { app: app || 'shmupX extract mode', version: '1.0', image: 'atlas.png', format: 'RGBA8888', scale: '1', size: { w: canvas.width, h: canvas.height } },
        };
        return { canvas: canvas, atlasJson: atlasJson };
    }

    // getFrame(name) with the .gif/.png extension-swap fallback the runtime's
    // resolveFrame applies.
    function lookupFrame(getFrame, fk) {
        var f = getFrame(fk);
        if (!f) {
            var alt = fk.endsWith('.gif') ? fk.slice(0, -4) + '.png'
                : fk.endsWith('.png') ? fk.slice(0, -4) + '.gif' : null;
            if (alt) f = getFrame(alt);
        }
        return f;
    }

    // Crop every frame the record references through getFrame(name) ->
    // { image, x, y, w, h } | null.
    function cropFrames(record, getFrame) {
        var wanted = collectFrameNames(record);
        var sprites = [];
        var missing = [];
        for (var i = 0; i < wanted.length; i++) {
            var fk = wanted[i];
            var f = lookupFrame(getFrame, fk);
            if (!f) { missing.push(fk); continue; }
            var c = document.createElement('canvas');
            c.width = f.w;
            c.height = f.h;
            c.getContext('2d').drawImage(f.image, f.x, f.y, f.w, f.h, 0, 0, f.w, f.h);
            sprites.push({ key: fk, canvas: c, w: f.w, h: f.h });
        }
        return { sprites: sprites, missing: missing };
    }

    // Drop frame names the atlas does not carry from every frame list in the
    // record (same depth<=2 walk as collectFrameNames). A published character
    // must be self-consistent: the library editor animates straight off these
    // lists, so a name with no frame behind it stalls the preview on whatever
    // was drawn last. A list left with nothing is removed outright rather than
    // emptied — an absent list falls back to the consumer's defaults, while a
    // present-but-empty one renders a frameless sprite.
    function pruneFrameNames(record, missing) {
        if (!missing || !missing.length) return record;
        var drop = {};
        for (var i = 0; i < missing.length; i++) drop[missing[i]] = 1;
        var walk = function (obj, depth) {
            if (!obj || typeof obj !== 'object' || depth > 2) return;
            for (var k in obj) {
                if (disabledKey(k)) continue;
                var v = obj[k];
                if (Array.isArray(v) && v.length && v.every(function (x) { return typeof x === 'string'; })) {
                    var kept = v.filter(function (x) { return !drop[x]; });
                    if (kept.length === v.length) continue;
                    if (kept.length) obj[k] = kept;
                    else delete obj[k];
                } else if (v && typeof v === 'object') walk(v, depth + 1);
            }
        };
        walk(record, 0);
        return record;
    }

    // PUT the packed atlas + the record. Resolves the published name, or null
    // when an existing character was kept (overwrite declined).
    // opts: { name, record, canvas, atlasJson, db?, missing?, confirmOverwrite? }
    async function publishRecord(opts) {
        var name = opts.name;
        var record = dropDeadProjectile(JSON.parse(JSON.stringify(opts.record)));
        delete record._enemyKey; // runtime-only tag createEnemy leaves on recipe entries
        if (!record.name) record.name = name;
        record.textureKey = name;
        pruneFrameNames(record, opts.missing);

        if (opts.atlasJson && opts.atlasJson.frames && opts.atlasJson.frames.__BASE) {
            throw new Error("'__BASE' is a reserved Phaser frame name");
        }

        var DB = libraryURL(opts.db);
        var existing = await fetch(DB + '/characters/' + encodeURIComponent(name) + '.json')
            .then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
        if (existing) {
            var ok = opts.confirmOverwrite
                ? opts.confirmOverwrite(name)
                : confirm("'" + name + "' already exists in the library. Overwrite it?");
            if (!ok) return null;
        }
        // One multi-path update so atlas + record land atomically — two
        // sequential PUTs could strand an old record on a new atlas. It is
        // made at the subtree (<db>/shmupX/.json), so its keys stay relative
        // and both land under shmupX/.
        var body = {};
        body['atlases/' + name] = { json: JSON.stringify(opts.atlasJson), png: opts.canvas.toDataURL('image/png') };
        body['characters/' + name] = record;
        var res = await fetch(DB + '/.json', {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
        });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return name;
    }

    // ECMAScript keywords would break the generated /characters module's
    // `export const <name>` line; the second set is names the characters
    // module reserves for its own exports (see routes/characters/index.ts) —
    // a character published under one could never be imported by name.
    var JS_KEYWORDS = ('await break case catch class const continue debugger delete do else enum export'
        + ' extends false finally for function if implements import in instanceof interface let new null'
        + ' package private protected public return static super switch this throw true try typeof var'
        + ' void while with yield').split(' ');
    var MODULE_RESERVED = ('default character Character Adopt CHARACTERS Game Scene Spawner Sprite Text'
        + ' TileSprite Rectangle Container ArcadePhysics ArcadeCollider').split(' ');

    function validName(name) {
        return /^[A-Za-z_][A-Za-z0-9_]*$/.test(name);
    }

    // The reserved word a name collides with, or null when it is fine.
    function reservedName(name) {
        if (JS_KEYWORDS.indexOf(name) !== -1) return name;
        if (MODULE_RESERVED.indexOf(name) !== -1) return name;
        return null;
    }

    function suggestName(raw) {
        var s = String(raw || 'character').replace(/[^A-Za-z0-9_]/g, '_');
        return /^[A-Za-z_]/.test(s) ? s : '_' + s;
    }

    // Where the level editor lives. '' means this same origin; null means
    // there is none to link to — a packaged export has no /editor/ route, so
    // the deep-link button is hidden unless a host origin was configured at
    // build time (tools/build-level --editor-origin).
    function editorOrigin() {
        var o = window.__SHMUP_EDITOR_ORIGIN__;
        if (typeof o === 'string' && o) return o.replace(/\/+$/, '');
        return window.__EXPORTED_LEVEL_APP__ ? null : '';
    }

    // Deep link into the level editor's CHARACTER LIBRARY EDITOR modal.
    function libraryEditorURL(gameId, characterName, origin) {
        return (origin || '') + '/editor/?game=' + encodeURIComponent(gameId || '2028-ai')
            + '&libraryEditor=1&character=' + encodeURIComponent(characterName);
    }

    // ---------------- a boss's projectiles ----------------
    // A Dezaemon-imported boss keeps none of its own weaponry. Its bullet art
    // and speed live in the save-wide `dezaemonBullets` bank, which the runtime
    // reads off the RECIPE (game.bundle.js `bossWeapon`); its destructible
    // parts, where the boss record names no art, are dressed from whichever
    // enemyData record was decoded out of the boss's own stage (`partFrames`).
    // Neither is reachable from the boss record, so a boss published as-is and
    // flown in another game arrives unarmed: the frame walk finds no bullet
    // names to pack, and both lookups then answer with the new game's own art
    // or with nothing at all.
    //
    // Resolving them here, the same way the runtime would, puts real frame
    // names on the record — which is all the frame walk, the packer and the
    // library atlas need. bulletDataA/B/C and dezaemon.partArt are slots the
    // runtime already reads (bossAdd, partFrames), so nothing downstream has to
    // learn a new shape.
    var BOSS_WEAPON_KEYS = ['bulletDataA', 'bulletDataB', 'bulletDataC'];
    var BOSS_WEAPON_ALIASES = ['projectileDataA', 'projectileDataB', 'projectileDataC'];

    // One weapon out of the save-wide bank, in the shape bossAdd stores and
    // spawnDezaBossBullet reads.
    function bankWeapon(recipe, weapon) {
        var bullets = recipe && recipe.dezaemonBullets;
        var art = bullets && bullets.art && bullets.art[weapon];
        if (!Array.isArray(art) || !art.length) return null;
        var cfg = bullets.configs && bullets.configs[weapon];
        // bossWeapon's own speed, evaluated at rank 0: the rank term is a live
        // difficulty reading that cannot travel, and it only ever adds.
        var speed = cfg && typeof cfg.speedAdd === 'number' ? cfg.speedAdd * 2 : 0;
        return {
            texture: art.slice(),
            speed: speed > 0 ? speed : 2.5,
            damage: 1, hp: 1, score: 0, spgage: 0,
        };
    }

    // Which weapons (A/B/C) a boss's fire points actually fire, and which part
    // records they spawn. Types 0-2 are bullets, 3/4 spawn a part.
    function bossFirePointUse(behavior) {
        var weapons = {};
        var parts = {};
        var patterns = (behavior && behavior.patterns) || [];
        for (var p = 0; p < patterns.length; p++) {
            var fps = (patterns[p] && patterns[p].firePoints) || [];
            for (var i = 0; i < fps.length; i++) {
                var fp = fps[i];
                if (!fp) continue;
                // fn 0 is the empty geometry routine: decodeBossTrailer emits
                // all 4x3 slots whether or not the editor filled them in, and
                // a blank one decodes to weapon 0 / fn 0. The runtime drops
                // those (game.bundle.js `fireDezaBullet`), so counting them
                // would arm bosses that never fire and pack bullet art they
                // do not use.
                if (fp.type <= 2 && fp.shot && fp.shot.fn !== 0) weapons[fp.shot.weapon || 0] = 1;
                else if (fp.spawn && fp.spawn.record != null) parts[fp.spawn.record] = 1;
            }
        }
        return {
            weapons: Object.keys(weapons).map(Number),
            parts: Object.keys(parts).map(Number),
        };
    }

    // partFrames' second rung, resolved once so it stops depending on the stage
    // slot the boss happens to be standing in.
    function bossPartArt(recipe, stageId, records, existing) {
        var out = {};
        var enemyData = (recipe && recipe.enemyData) || {};
        for (var i = 0; i < records.length; i++) {
            var record = records[i];
            if (existing && existing[record] && existing[record].length) continue;
            for (var k in enemyData) {
                var d = enemyData[k];
                if (d && d.dezaemon && d.dezaemon.stage === stageId
                    && d.dezaemon.record === record
                    && Array.isArray(d.texture) && d.texture.length) {
                    out[record] = d.texture.slice();
                    break;
                }
            }
        }
        return out;
    }

    // The boss record as it should LEAVE this game: its own weaponry and part
    // art written down rather than looked up. A record that already carries a
    // weapon keeps it — the stock 2028.Ai bosses arm themselves and must not be
    // rearmed out of an imported save's bank.
    function bossTravelRecord(recipe, record, stageId) {
        var deza = record && record.dezaemon;
        if (!deza || !deza.boss) return record;
        var use = bossFirePointUse(deza.boss);
        var out = JSON.parse(JSON.stringify(record));
        for (var i = 0; i < use.weapons.length; i++) {
            var w = use.weapons[i];
            var key = BOSS_WEAPON_KEYS[w];
            if (!key) continue;
            var have = out[key] || out[BOSS_WEAPON_ALIASES[w]];
            if (have && Array.isArray(have.texture) && have.texture.length) continue;
            var proj = bankWeapon(recipe, w);
            if (proj) out[key] = proj;
        }
        var partArt = bossPartArt(recipe, stageId, use.parts, deza.partArt);
        if (Object.keys(partArt).length) {
            out.dezaemon = out.dezaemon || {};
            // Merge onto the CLONE's own map: `deza` still points into the live
            // recipe, and assigning from it would put its frame arrays back
            // into the record we are about to hand out.
            out.dezaemon.partArt = Object.assign({}, out.dezaemon.partArt || {}, partArt);
        }
        return out;
    }

    // The boss record as it should LEAVE this game, behaviour included. A web
    // boss's routine is its SLOT's: bossShootStart picks the stock pattern from
    // the slot NUMBER a record lands in, never from the record — so pyramid,
    // published out of boss0 and imported into boss1, would run Barlog's
    // routine, and a boss published out of boss1 (Barlog's dive) and placed in
    // boss0 would lose it. Pin the slot it was authored for, so the behaviour
    // travels with the art; the editor's PUBLISH TO LIBRARY pins the same way,
    // and the two doors write to one library and must not disagree.
    //
    // Never for a Dezaemon-native boss: initDezaBoss reads any attackPattern
    // as an opt-out of its own state machine — parts, HP bands, movement
    // scripts — so pinning one there would disarm the very thing bossTravelRecord
    // preserves. A pattern already on the record wins: a mod's web overlay lays
    // one over a cart-decoded boss that was a web boss before the cart writer
    // gave it stand-in patterns, and that is the routine its author meant.
    function bossPublishRecord(recipe, record, stageId, bossKey) {
        var out = bossTravelRecord(recipe, record, stageId);
        if (!out || typeof out !== 'object') return out;
        var deza = out.dezaemon && out.dezaemon.boss;
        if (!out.attackPattern && !deza && /^boss\d+$/.test(String(bossKey || ''))) {
            // Copy rather than assign: for a web boss bossTravelRecord hands
            // back the LIVE recipe record, and publishing must not write a
            // pattern into the game being played.
            out = Object.assign({}, out, { attackPattern: String(bossKey) });
        }
        return out;
    }

    // ---------------- a zako's squad ----------------
    // A Dezaemon zako's death animation is ANOTHER record: the death word's
    // child mode spawns it out of the same stage's table (game.bundle.js
    // `spawnDeathChild`), and the mapper writes that link down as a roster KEY,
    // `dezaemon.deathChild: 'enemyAZ'`. A key means nothing outside the game
    // that issued it. The Ambition of Valkyrie's motorcycle, published as-is
    // and flown in rando, pointed at an enemyAZ rando does not have, so a shot
    // bike left no rider tumbling down the road behind it. Its turn went the
    // same way: the cart draws the bike leaning into a bend as records of
    // their own (33 and 34 beside the upright 32), which fly a diagonal entry
    // path the upright one never takes.
    //
    // So the record leaves with its SQUAD, under the keys the members had here:
    //  - its POSES: records of its stage identical to it in every byte but
    //    byte 0 (the appearance id, i.e. the entry path) and drawn in art of
    //    their own. Same hp, fire, channels and death word: the same enemy on
    //    another path, in another pose. A same-art twin is not a pose.
    //  - every record a death word of the record or of a pose can spawn,
    //    followed to the end of the chain.
    // `deathChild` keeps naming those keys; the editor's import re-keys the
    // squad into the new roster and rewrites the links (`adoptSquad`).
    function zakoTravelRecord(recipe, record, key) {
        var deza = record && record.dezaemon;
        if (!deza) return record;
        var enemyData = (recipe && recipe.enemyData) || {};
        var clone = function (v) { return JSON.parse(JSON.stringify(v)); };
        var squad = {};
        var attrs = typeof deza.attributes === 'string' ? deza.attributes : '';
        var art = JSON.stringify(record.texture || []);
        if (attrs.length > 2) {
            for (var k in enemyData) {
                var d = enemyData[k];
                if (k === key || d === record || !d || !d.dezaemon) continue;
                if (d.dezaemon.stage !== deza.stage) continue;
                var a = d.dezaemon.attributes;
                if (typeof a !== 'string' || a.slice(2) !== attrs.slice(2)) continue;
                if (JSON.stringify(d.texture || []) === art) continue;
                squad[k] = clone(d);
            }
        }
        var queue = [record];
        for (var p in squad) queue.push(squad[p]);
        while (queue.length) {
            var r = queue.shift();
            var child = r && r.dezaemon && r.dezaemon.deathChild;
            if (!child || child === key || squad[child] || !enemyData[child]) continue;
            squad[child] = clone(enemyData[child]);
            queue.push(squad[child]);
        }
        if (!Object.keys(squad).length) return record;
        var out = clone(record);
        out.squad = squad;
        return out;
    }

    window.ShmupExtract = {
        dbURL: dbURL,
        libraryURL: libraryURL,
        bossTravelRecord: bossTravelRecord,
        bossPublishRecord: bossPublishRecord,
        zakoTravelRecord: zakoTravelRecord,
        collectFrameNames: collectFrameNames,
        dropDeadProjectile: dropDeadProjectile,
        previewFrameName: previewFrameName,
        cropFrames: cropFrames,
        packFrames: packFrames,
        publishRecord: publishRecord,
        pruneFrameNames: pruneFrameNames,
        uniqueFrameCount: uniqueFrameCount,
        validName: validName,
        reservedName: reservedName,
        suggestName: suggestName,
        libraryEditorURL: libraryEditorURL,
        editorOrigin: editorOrigin,
    };

    // =====================================================================
    // In-game extract mode. Everything below only arms on a page that hosts
    // a Phaser game (the standalone PAUSE panel appears there); the editor
    // never creates #cmg-pause-panel, so it only gets the helpers above.
    // =====================================================================

    var ui = null;        // { overlay, hint, box, card }
    var pausePanel = null;
    var picked = null;    // current selection: { sprite, kind, key, record, textureKey }
    // Pad / keyboard stepping: the index of `picked` in the candidate walk
    // (extractables in reading order), -1 before the first step.
    var cycleIdx = -1;
    // When the overlay came up. The press that chose EXTRACT MODE in the
    // launcher's Guide can land here as a key a frame later; anything in the
    // first beat is that press, not a pick.
    var enteredAt = 0;
    // Embedded in the cmg launcher there is no PAUSE panel to ride, so extract
    // mode owns the pause itself. `launcherWantsPaused` mirrors the last
    // cmg-pause the launcher sent, so exiting restores ITS intent rather than
    // blindly resuming under an open Guide.
    var launcherWantsPaused = false;

    function embedded() {
        try { return window.parent !== window; } catch (e) { return true; }
    }

    // The bundle owns one `cmgPaused` boolean plus per-Sound bookkeeping, so
    // route through its closure when the hand patch exposed it; the fallback
    // keeps extract mode usable against an unpatched bundle.
    function setPaused(p) {
        if (typeof window.__cmgSetPaused === 'function') {
            try { window.__cmgSetPaused(p); return; } catch (e) { }
        }
        var game = phaserGame();
        if (!game) return;
        try { p ? game.loop.sleep() : game.loop.wake(); } catch (e) { }
        try {
            var ctx = game.sound && game.sound.context;
            if (ctx) p ? ctx.suspend() : ctx.resume();
        } catch (e2) { }
    }

    function phaserGame() {
        return window.__PHASER_4_GAME__ || window.__PHASER_GAME__ || null;
    }

    function activeGameScene() {
        var game = phaserGame();
        if (!game || !game.scene) return null;
        var sc = null;
        try { sc = game.scene.getScene('PhaserGameScene'); } catch (e) { }
        if (!sc || !sc.sys || !sc.sys.settings || !sc.sys.settings.active) return null;
        return sc;
    }

    function gameIdFromPath() {
        var m = location.pathname.match(/\/games\/([^/?#]+)/);
        return m ? m[1] : '2028-ai';
    }

    // Screen(local CSS px, post-rotation-remap) -> game viewport coords. The
    // FIT_PORTRAIT patch rewrites pointer events and the canvas rect into the
    // same rotated-local space, so this mapping holds in both orientations.
    function canvasMetrics() {
        var game = phaserGame();
        var canvas = game && game.canvas;
        if (!canvas) return null;
        var rect = canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return null;
        var gw = (game.scale && game.scale.gameSize && game.scale.gameSize.width) || canvas.width;
        var gh = (game.scale && game.scale.gameSize && game.scale.gameSize.height) || canvas.height;
        return { rect: rect, gw: gw, gh: gh };
    }

    function worldPointFromEvent(ev, scene) {
        var m = canvasMetrics();
        if (!m) return null;
        var gx = (ev.clientX - m.rect.left) * (m.gw / m.rect.width);
        var gy = (ev.clientY - m.rect.top) * (m.gh / m.rect.height);
        var cam = scene.cameras && scene.cameras.main;
        if (cam && typeof cam.getWorldPoint === 'function') {
            try { return cam.getWorldPoint(gx, gy); } catch (e) { }
        }
        return { x: gx, y: gy };
    }

    function screenRectFromBounds(b, scene) {
        var m = canvasMetrics();
        if (!m) return null;
        var cam = scene.cameras && scene.cameras.main;
        var vx = 0, vy = 0, vw = m.gw, vh = m.gh;
        if (cam && cam.worldView && cam.worldView.width > 0) {
            vx = cam.worldView.x; vy = cam.worldView.y;
            vw = cam.worldView.width; vh = cam.worldView.height;
        }
        return {
            left: m.rect.left + (b.x - vx) * (m.rect.width / vw),
            top: m.rect.top + (b.y - vy) * (m.rect.height / vh),
            width: b.width * (m.rect.width / vw),
            height: b.height * (m.rect.height / vh),
        };
    }

    // A record for a sprite the recipe doesn't describe (boss parts, bullets,
    // items, UI…) — enemy-shaped, so the library can still hold it. '__BASE'
    // (Phaser's whole-texture frame on tile sprites, text, plain images) is
    // reserved — remap it to a per-texture synthetic name that
    // textureFrameSource resolves back to the base frame.
    function baseFrameAlias(textureKey) {
        return String(textureKey).replace(/[^A-Za-z0-9_]/g, '_') + '.png';
    }

    function synthesizedRecord(sprite) {
        var frameName = sprite.frame && sprite.frame.name;
        if (frameName === '__BASE' && sprite.texture) frameName = baseFrameAlias(sprite.texture.key);
        var rec = { name: sprite.getData && sprite.getData('name') || frameName || sprite.texture.key };
        var d = function (k) { return sprite.getData ? sprite.getData(k) : undefined; };
        if (typeof d('maxHp') === 'number') rec.hp = d('maxHp');
        if (typeof d('score') === 'number') rec.score = d('score');
        if (typeof d('speed') === 'number') rec.speed = d('speed');
        if (typeof d('interval') === 'number') rec.interval = d('interval');
        var frames = d('frames');
        rec.texture = Array.isArray(frames) && frames.length ? frames.slice()
            : (frameName ? [frameName] : []);
        // Dezaemon boss parts are all stamped "dezaPart" — key the suggested
        // name by their art so two parts don't invite overwriting each other.
        if (rec.name === 'dezaPart' && rec.texture[0]) {
            rec.name = 'dezaPart_' + rec.texture[0].replace(/\.\w+$/, '');
        }
        return rec;
    }

    // All the objects a click may land on, most-prominent kinds first.
    function extractables(scene) {
        var out = [];
        var recipe = scene.recipe || {};
        // Both ships, when the game is in two-player. Player 2 is listed FIRST
        // so player 1 wins a dead heat: hitTest keeps the LAST match at equal
        // depth, and both ships sit at depth 50. Without an entry of its own,
        // tapping player 2 falls through to the display-list scan and publishes
        // a bogus enemy-shaped character named after its frame.
        if (scene.p2Sprite && scene.p2Sprite.active && scene.p2Sprite.visible) {
            out.push({
                sprite: scene.p2Sprite, kind: 'player', key: 'playerData2',
                // playerData2 is art only; the rest of the ship is playerData's.
                record: recipe.playerData2
                    ? Object.assign({}, recipe.playerData, recipe.playerData2)
                    : (recipe.playerData || synthesizedRecord(scene.p2Sprite)),
            });
        }
        if (scene.playerSprite && scene.playerSprite.active && scene.playerSprite.visible) {
            out.push({
                sprite: scene.playerSprite, kind: 'player', key: 'playerData',
                record: recipe.playerData || synthesizedRecord(scene.playerSprite),
            });
        }
        var list = scene.enemies || [];
        for (var i = 0; i < list.length; i++) {
            var e = list[i];
            if (!e || !e.active || !e.visible || !e.getBounds) continue;
            if (e.getData('type') === 'boss') {
                // The hand-patched Akuma swap keeps bossStageId but reads its
                // record from bossData.bossExtra — mirror that here.
                var bossKey = scene.bossIsGoki ? 'bossExtra' : 'boss' + String(scene.bossStageId);
                var bossRec = (recipe.bossData && recipe.bossData[bossKey]) || synthesizedRecord(e);
                out.push({
                    sprite: e, kind: 'boss', key: bossKey,
                    // Written down now, while the recipe that answers them is
                    // still on screen — its weaponry (bossTravelRecord) and the
                    // routine its slot gives it (bossPublishRecord).
                    record: bossPublishRecord(recipe, bossRec, scene.bossStageId, bossKey),
                });
            } else {
                var letter = e.getData('enemyKey');
                var rec = letter && recipe.enemyData && recipe.enemyData['enemy' + letter];
                out.push({
                    sprite: e, kind: 'enemy', key: letter ? 'enemy' + letter : (e.getData('name') || 'sprite'),
                    // Its poses and the rider it leaves behind, written down
                    // while this roster can still name them (zakoTravelRecord).
                    record: rec ? zakoTravelRecord(recipe, rec, 'enemy' + letter) : synthesizedRecord(e),
                });
            }
        }
        return out;
    }

    function hitTest(candidates, wp, pad) {
        var best = null;
        for (var i = 0; i < candidates.length; i++) {
            var c = candidates[i];
            var b;
            try { b = c.sprite.getBounds(); } catch (e) { continue; }
            if (wp.x < b.x - pad || wp.x > b.right + pad || wp.y < b.y - pad || wp.y > b.bottom + pad) continue;
            var depth = c.sprite.depth || 0;
            if (!best || depth >= best.depth) best = { c: c, depth: depth, bounds: b };
        }
        return best;
    }

    // Fallback sweep of the whole display list ("click ANY gameObject").
    function hitTestDisplayList(scene, wp, exclude) {
        var kids = (scene.children && scene.children.list) || [];
        for (var i = kids.length - 1; i >= 0; i--) {
            var s = kids[i];
            if (!s || !s.visible || !s.texture || !s.getBounds || exclude.indexOf(s) !== -1) continue;
            var b;
            try { b = s.getBounds(); } catch (e) { continue; }
            if (wp.x < b.x || wp.x > b.right || wp.y < b.y || wp.y > b.bottom) continue;
            return {
                c: { sprite: s, kind: 'sprite', key: s.texture.key + '/' + (s.frame ? s.frame.name : '?'), record: synthesizedRecord(s) },
                depth: s.depth || 0,
                bounds: b,
            };
        }
        return null;
    }

    // { image, x, y, w, h } lookup against a live Phaser texture.
    function textureFrameSource(scene, textureKey) {
        var tex = null;
        try { tex = scene.textures.get(textureKey); } catch (e) { }
        return function (frameName) {
            if (!tex || !tex.has) return null;
            // synthesizedRecord's alias for the reserved whole-texture frame
            if (frameName === baseFrameAlias(textureKey) && !tex.has(frameName) && tex.has('__BASE')) {
                frameName = '__BASE';
            }
            if (!tex.has(frameName)) return null;
            var fr = tex.get(frameName);
            if (!fr) return null;
            var img = (fr.source && (fr.source.image || fr.source.canvas)) || null;
            if (!img) return null;
            return {
                image: img,
                x: fr.cutX !== undefined ? fr.cutX : fr.x,
                y: fr.cutY !== undefined ? fr.cutY : fr.y,
                w: fr.cutWidth !== undefined ? fr.cutWidth : fr.width,
                h: fr.cutHeight !== undefined ? fr.cutHeight : fr.height,
            };
        };
    }

    // ---------------- DOM ----------------

    var BTN_CSS = 'padding:8px 18px;border-radius:6px;border:1px solid rgba(255,255,255,.45);'
        + 'background:rgba(255,255,255,.12);color:#fff;font-family:inherit;font-size:11px;'
        + 'letter-spacing:.18em;text-indent:.18em;cursor:pointer;';

    function makeButton(label, onClick) {
        var b = document.createElement('button');
        b.textContent = label;
        b.style.cssText = BTN_CSS;
        b.addEventListener('click', onClick);
        return b;
    }

    function ensureUI() {
        if (ui) return ui;
        var overlay = document.createElement('div');
        overlay.id = 'shmup-extract-overlay';
        overlay.style.cssText = 'position:fixed;inset:0;z-index:10001;display:none;cursor:crosshair;touch-action:none;'
            + "font-family:'Orbitron',system-ui,sans-serif;color:#fff;";

        // pointer-events:none so sprites at the top of the screen stay
        // clickable through the hint text; only EXIT itself takes clicks.
        var hint = document.createElement('div');
        hint.style.cssText = 'position:absolute;top:10px;left:50%;transform:translateX(-50%);'
            + 'display:flex;align-items:center;gap:10px;background:rgba(70,70,70,.92);border-radius:6px;'
            + 'padding:7px 12px;font-size:10px;letter-spacing:.2em;white-space:nowrap;'
            + 'box-shadow:0 6px 24px rgba(0,0,0,.5);pointer-events:none;';
        var hintText = document.createElement('span');
        hintText.textContent = 'EXTRACT MODE · TAP AN OBJECT · \u25C0 \u25B6 PICK · A SAVE · B EXIT';
        var exitBtn = makeButton('EXIT', function (ev) { ev.stopPropagation(); exitExtractMode(); });
        // A thumb-sized target: the bar is the only chrome a touch player has.
        exitBtn.style.padding = '10px 16px';
        exitBtn.style.minHeight = '40px';
        exitBtn.style.pointerEvents = 'auto';
        exitBtn.style.touchAction = 'manipulation';
        exitBtn.addEventListener('pointerdown', function (ev) { ev.stopPropagation(); });
        hint.appendChild(hintText);
        hint.appendChild(exitBtn);
        overlay.appendChild(hint);

        var box = document.createElement('div');
        box.style.cssText = 'position:absolute;display:none;border:2px solid #F6FF4A;border-radius:3px;'
            + 'box-shadow:0 0 14px rgba(246,255,74,.6);pointer-events:none;';
        overlay.appendChild(box);

        var card = document.createElement('div');
        card.style.cssText = 'position:absolute;left:50%;bottom:16px;transform:translateX(-50%);display:none;'
            + 'background:rgba(70,70,70,.94);border-radius:8px;padding:14px 18px 16px;'
            + 'width:min(300px,86vw);text-align:center;box-shadow:0 10px 44px rgba(0,0,0,.65);cursor:default;';
        card.addEventListener('pointerdown', function (ev) { ev.stopPropagation(); });
        overlay.appendChild(card);

        overlay.addEventListener('pointerdown', handlePick);

        document.body.appendChild(overlay);
        ui = { overlay: overlay, hint: hint, box: box, card: card };
        return ui;
    }

    function extractActive() {
        return !!(ui && ui.overlay.style.display !== 'none');
    }

    function enterExtractMode() {
        var u = ensureUI();
        picked = null;
        cycleIdx = -1;
        enteredAt = Date.now();
        u.card.style.display = 'none';
        u.box.style.display = 'none';
        u.overlay.style.display = 'block';
    }

    function exitExtractMode() {
        if (!ui) return;
        ui.overlay.style.display = 'none';
        picked = null;
        cycleIdx = -1;
        // Back to the PAUSE panel — the game is still cmg-paused. Embedded
        // there is no panel: hand the pause back to whatever the launcher
        // last asked for, so we never resume under an open Guide.
        var panel = document.getElementById('cmg-pause-panel');
        if (panel) panel.style.display = 'flex';
        else if (embedded()) setPaused(launcherWantsPaused);
    }

    function statRow(label, value) {
        if (value === undefined || value === null || value === '') return null;
        var row = document.createElement('div');
        row.style.cssText = 'display:flex;justify-content:space-between;gap:12px;font-size:10px;'
            + 'letter-spacing:.12em;margin:3px 0;';
        var l = document.createElement('span');
        l.textContent = label;
        l.style.opacity = '.7';
        var v = document.createElement('span');
        v.textContent = String(value);
        v.style.cssText = 'font-family:monospace;letter-spacing:0;max-width:180px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
        row.appendChild(l);
        row.appendChild(v);
        return row;
    }

    // The frame a card leads with — the pose the editor's library leads with
    // too (libraryFrames: idle, then the texture list, then whatever the walk
    // finds first), so the thumb shows the character as the shelf will.
    function previewFrameName(record) {
        var ok = function (v) { return Array.isArray(v) && v.length > 0 && typeof v[0] === 'string'; };
        if (record && record.anim && ok(record.anim.idle)) return record.anim.idle[0];
        if (record && ok(record.texture)) return record.texture[0];
        var all = collectFrameNames(record);
        return all.length ? all[0] : null;
    }

    function drawThumb(scene, sel) {
        var first = previewFrameName(sel.record) || (sel.sprite.frame && sel.sprite.frame.name);
        if (!first) return null;
        var src = lookupFrame(textureFrameSource(scene, sel.textureKey), first);
        if (!src) return null;
        var c = document.createElement('canvas');
        var scale = Math.max(1, Math.min(4, Math.floor(56 / Math.max(src.w, src.h))));
        c.width = src.w * scale;
        c.height = src.h * scale;
        var ctx = c.getContext('2d');
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(src.image, src.x, src.y, src.w, src.h, 0, 0, c.width, c.height);
        c.style.cssText = 'image-rendering:pixelated;max-width:64px;max-height:64px;margin-bottom:6px;';
        return c;
    }

    function showCard(scene, sel) {
        var u = ensureUI();
        var card = u.card;
        card.innerHTML = '';

        var thumb = drawThumb(scene, sel);
        if (thumb) card.appendChild(thumb);

        var title = document.createElement('div');
        title.textContent = String(sel.record.name || sel.key).toUpperCase();
        title.style.cssText = 'font-size:13px;font-weight:700;letter-spacing:.22em;text-indent:.22em;margin-bottom:2px;';
        card.appendChild(title);

        var kind = document.createElement('div');
        kind.textContent = sel.kind.toUpperCase() + ' · ' + sel.key;
        kind.style.cssText = 'font-size:9px;letter-spacing:.2em;opacity:.65;margin-bottom:8px;';
        card.appendChild(kind);

        var rows = document.createElement('div');
        rows.style.cssText = 'margin-bottom:10px;';
        var frames = collectFrameNames(sel.record);
        var crop = cropFrames(sel.record, textureFrameSource(scene, sel.textureKey));
        var uniq = uniqueFrameCount(crop.sprites);
        var frameLabel = String(frames.length);
        if (crop.missing.length) frameLabel += ' (' + crop.missing.length + ' missing)';
        else if (uniq < frames.length) frameLabel += ' (' + uniq + ' unique)';
        [
            statRow('HP', sel.record.hp !== undefined ? sel.record.hp : sel.record.maxHp),
            statRow('SCORE', sel.record.score),
            statRow('SPEED', sel.record.speed),
            statRow('FIRE INTERVAL', sel.record.interval),
            statRow('FRAMES', frameLabel),
            statRow('ATLAS', sel.textureKey),
        ].forEach(function (r) { if (r) rows.appendChild(r); });
        card.appendChild(rows);
        if (uniq === 1 && frames.length > 1 && !crop.missing.length) {
            var note = document.createElement('div');
            note.textContent = 'ALL FRAMES IDENTICAL — THIS ART DOES NOT ANIMATE';
            note.style.cssText = 'font-size:8px;letter-spacing:.14em;opacity:.6;margin:-6px 0 8px;';
            card.appendChild(note);
        }

        var btns = document.createElement('div');
        btns.style.cssText = 'display:flex;gap:8px;justify-content:center;flex-wrap:wrap;';
        btns.appendChild(makeButton('SAVE TO LIBRARY', function () { saveSelection(scene, sel); }));
        btns.appendChild(makeButton('CLOSE', function () {
            card.style.display = 'none';
            u.box.style.display = 'none';
            picked = null;
        }));
        card.appendChild(btns);
        card.style.display = 'block';
    }

    function showSaved(name) {
        var u = ensureUI();
        var card = u.card;
        card.innerHTML = '';
        var title = document.createElement('div');
        title.textContent = "SAVED '" + name.toUpperCase() + "'";
        title.style.cssText = 'font-size:12px;font-weight:700;letter-spacing:.2em;margin-bottom:4px;color:#B6FF6C;';
        card.appendChild(title);
        var note = document.createElement('div');
        note.textContent = 'ADDED TO THE SHARED CHARACTER LIBRARY';
        note.style.cssText = 'font-size:9px;letter-spacing:.18em;opacity:.7;margin-bottom:10px;';
        card.appendChild(note);
        var btns = document.createElement('div');
        btns.style.cssText = 'display:flex;gap:8px;justify-content:center;flex-wrap:wrap;';
        var eo = editorOrigin();
        if (eo !== null) {
            btns.appendChild(makeButton('OPEN LIBRARY EDITOR', function () {
                window.open(libraryEditorURL(gameIdFromPath(), name, eo), '_blank');
            }));
        }
        btns.appendChild(makeButton('DONE', function () {
            card.style.display = 'none';
            ui.box.style.display = 'none';
            picked = null;
        }));
        card.appendChild(btns);
        card.style.display = 'block';
    }

    function handlePick(ev) {
        var scene = activeGameScene();
        var u = ensureUI();
        if (!scene) { exitExtractMode(); return; }
        var wp = worldPointFromEvent(ev, scene);
        if (!wp) return;
        var hit = hitTest(extractables(scene), wp, 3);
        if (!hit) {
            var known = extractables(scene).map(function (c) { return c.sprite; });
            hit = hitTestDisplayList(scene, wp, known);
        }
        if (!hit) {
            u.card.style.display = 'none';
            u.box.style.display = 'none';
            picked = null;
            return;
        }
        cycleIdx = -1;
        selectHit(scene, hit);
    }

    // Make `hit` ({ c, bounds }) the selection: box it, show its card.
    function selectHit(scene, hit) {
        var u = ensureUI();
        picked = hit.c;
        picked.textureKey = (hit.c.sprite.texture && hit.c.sprite.texture.key) || 'game_asset';
        var sr = screenRectFromBounds(hit.bounds, scene);
        if (sr) {
            u.box.style.display = 'block';
            u.box.style.left = sr.left + 'px';
            u.box.style.top = sr.top + 'px';
            u.box.style.width = sr.width + 'px';
            u.box.style.height = sr.height + 'px';
        }
        showCard(scene, picked);
    }

    // The pad's walk: every extractable on screen, in reading order (top to
    // bottom, then left to right), so ◀ ▶ visit them predictably.
    function cycleList(scene) {
        var list = extractables(scene).filter(function (c) {
            try { return !!c.sprite.getBounds(); } catch (e) { return false; }
        });
        list.sort(function (a, b) {
            var ba = a.sprite.getBounds(), bb = b.sprite.getBounds();
            var dy = (ba.y + ba.height / 2) - (bb.y + bb.height / 2);
            if (Math.abs(dy) > 8) return dy;
            return (ba.x + ba.width / 2) - (bb.x + bb.width / 2);
        });
        return list;
    }

    // Step the selection by `dir` (+1 / -1) through cycleList. Picks the
    // first object when nothing is selected yet.
    function stepPick(dir) {
        var scene = activeGameScene();
        if (!scene) { exitExtractMode(); return; }
        var list = cycleList(scene);
        if (!list.length) { flashToast('EXTRACT MODE · NOTHING ON SCREEN TO PICK'); return; }
        var n = list.length;
        // Resume from the picked object if a tap chose it, else from the walk.
        var at = cycleIdx;
        if (picked) {
            for (var i = 0; i < n; i++) { if (list[i].sprite === picked.sprite) { at = i; break; } }
        }
        var next = at < 0 ? (dir < 0 ? n - 1 : 0) : ((at + dir) % n + n) % n;
        cycleIdx = next;
        var c = list[next];
        var b;
        try { b = c.sprite.getBounds(); } catch (e) { return; }
        selectHit(scene, { c: c, depth: c.sprite.depth || 0, bounds: b });
    }

    // Pad / keyboard control of the overlay. The launcher turns a pad into
    // keys for the frame (gamepad-support.js: D-pad → arrows, FBTN_BOTTOM →
    // Space, Start → Enter, FBTN_RIGHT / FBTN_LEFT → c, Select → Backspace,
    // L / R → q / e), so one handler covers both. Capture phase, and the
    // event stops here: the paused game must not see the arrows as steering.
    // Returns true when the key was taken.
    function padKeys(ev) {
        if (!extractActive()) return false;
        if (Date.now() - enteredAt < 350) return true;
        var k = ev.key;
        var cardUp = ui && ui.card.style.display !== 'none';
        if (k === 'ArrowLeft' || k === 'ArrowUp' || k === 'q' || k === 'Q') { stepPick(-1); return true; }
        if (k === 'ArrowRight' || k === 'ArrowDown' || k === 'e' || k === 'E') { stepPick(1); return true; }
        if (k === ' ' || k === 'Enter') {
            if (picked && cardUp) {
                var scene = activeGameScene();
                if (scene) saveSelection(scene, picked, { quick: true });
            } else stepPick(1);
            return true;
        }
        if (k === 'Backspace' || k === 'c' || k === 'C' || k === 'Escape') {
            if (cardUp) {
                ui.card.style.display = 'none';
                ui.box.style.display = 'none';
                picked = null;
            } else {
                exitExtractMode();
            }
            return true;
        }
        return false;
    }

    // The first of name, name_2, name_3… the library does not hold yet.
    async function freeName(name) {
        var DB = libraryURL();
        var taken = function (n) {
            return fetch(DB + '/characters/' + encodeURIComponent(n) + '.json')
                .then(function (r) { return r.ok ? r.json() : null; })
                .then(function (v) { return v !== null; })
                .catch(function () { return false; });
        };
        if (!(await taken(name))) return name;
        for (var i = 2; i < 100; i++) {
            if (!(await taken(name + '_' + i))) return name + '_' + i;
        }
        return name + '_' + Date.now();
    }

    // opts.quick: the pad's save. No prompt, confirm or alert — a pad has no
    // way to answer a native dialog, and one left open would wedge the frame
    // — so the name is the suggested one (made unique rather than
    // overwriting), missing frames are skipped, and every outcome is a
    // toast or the SAVED card.
    async function saveSelection(scene, sel, opts) {
        var quick = !!(opts && opts.quick);
        var name = suggestName(sel.record.name || sel.key);
        if (!quick) {
            name = prompt('Save to the shared library as:', name);
            if (!name) return;
            name = name.trim();
            if (!validName(name)) return alert('Use letters, digits and underscores only');
            if (reservedName(name)) return alert("'" + name + "' is reserved by the characters module — pick another name");
        } else if (reservedName(name)) {
            name = name + '_';
        }

        var crop = cropFrames(sel.record, textureFrameSource(scene, sel.textureKey));
        if (!crop.sprites.length) {
            if (quick) return flashToast('NONE OF THIS OBJECT\'S FRAMES ARE LOADED');
            return alert('None of the frames this object references are loaded');
        }
        if (crop.missing.length && !quick
            && !confirm(crop.missing.length + ' referenced frame(s) are missing and will be skipped. Save anyway?')) return;

        var packed = packFrames(crop.sprites);
        try {
            if (quick) {
                flashToast('SAVING \'' + name.toUpperCase() + '\'\u2026');
                name = await freeName(name);
            }
            var saved = await publishRecord({
                name: name, record: sel.record, missing: crop.missing,
                canvas: packed.canvas, atlasJson: packed.atlasJson,
                confirmOverwrite: quick ? function () { return false; } : null,
            });
            if (saved) showSaved(saved);
        } catch (e) {
            var msg = navigator.onLine === false
                ? 'You are offline — the shared library needs a connection.'
                : 'Save failed: ' + e.message;
            if (quick) flashToast(msg.toUpperCase()); else alert(msg);
        }
    }

    // The bundle's two-corner pause gesture (a window CAPTURE listener that
    // registered before this script) can toggle the pause panel up — or, if
    // it were left up, back down with a game resume — underneath the extract
    // overlay. This guard registers later, so within the same capture phase
    // it runs after the toggle and re-hides the panel on every pointerdown,
    // keeping cmgPanelVisible() false (and the resume branch unreachable)
    // for the whole extract session — card/EXIT stopPropagation included.
    window.addEventListener('pointerdown', function () {
        if (!extractActive()) return;
        var panel = document.getElementById('cmg-pause-panel');
        if (panel && panel.style.display !== 'none') panel.style.display = 'none';
    }, true);

    // Keys while extracting: the pad's walk (padKeys), and ESC to close the
    // card or leave extract mode back to the PAUSE panel. Capture-phase so
    // the bundle's own ESC toggle (and its steering) never fires.
    window.addEventListener('keydown', function (ev) {
        if (!extractActive()) return;
        if (!padKeys(ev)) return;
        ev.preventDefault();
        ev.stopImmediatePropagation();
    }, true);

    // Ride the standalone PAUSE panel: add EXTRACT MODE under RESUME the
    // moment game.bundle.js builds it.
    function injectPausePanelButton() {
        var panel = document.getElementById('cmg-pause-panel');
        if (!panel || panel.__extractArmed) return !!panel;
        var pcard = panel.firstElementChild;
        if (!pcard) return false;
        panel.__extractArmed = true;
        pausePanel = panel;
        var btn = document.createElement('button');
        btn.textContent = 'EXTRACT MODE';
        btn.style.cssText = 'display:block;margin:10px auto 0;' + BTN_CSS;
        // Extract mode reads the frozen PhaserGameScene, so it has nothing to
        // pick from on the title, a story scene (PhaserAdvScene) or the
        // ending. Say so up front each time the panel opens, instead of
        // offering a live-looking button that only answers NO STAGE RUNNING
        // after a tap (Daniel hit that pausing foo's online story intro).
        var hint = document.createElement('div');
        hint.textContent = 'WORKS DURING A STAGE';
        hint.style.cssText = 'margin:6px auto 0;font-size:9px;letter-spacing:.18em;'
            + 'text-indent:.18em;opacity:.7;text-align:center;';
        var refresh = function () {
            var live = !!activeGameScene();
            btn.disabled = !live;
            btn.setAttribute('aria-disabled', live ? 'false' : 'true');
            btn.style.opacity = live ? '' : '.4';
            btn.style.cursor = live ? 'pointer' : 'default';
            hint.style.display = live ? 'none' : 'block';
        };
        btn.addEventListener('click', function () {
            if (!activeGameScene()) { refresh(); return; }
            panel.style.display = 'none';
            enterExtractMode();
        });
        pcard.appendChild(btn);
        pcard.appendChild(hint);
        refresh();
        // The bundle opens and closes the panel by its inline display.
        new MutationObserver(function () {
            if (panel.style.display !== 'none') refresh();
        }).observe(panel, { attributes: true, attributeFilter: ['style'] });
        return true;
    }

    function armWhenPanelAppears() {
        if (injectPausePanelButton()) return;
        var mo = new MutationObserver(function () {
            if (injectPausePanelButton()) mo.disconnect();
        });
        mo.observe(document.body, { childList: true });
    }

    // Embedded in the cmg launcher the bundle never builds #cmg-pause-panel
    // (its whole standalone block is gated on window.parent === window), and
    // ESC / START / the corner gesture are all redirected to the launcher's
    // Guide. The way in is the launcher's own actions protocol: advertise
    // EXTRACT MODE, and the Guide renders it as a button that closes itself
    // and posts cmg-action back down.
    var EXTRACT_ACTION = 'extract';

    // Only a page that actually hosts the game may advertise — the level
    // editor loads this file too for the helpers above, and the launcher
    // swaps its own frame to /editor/, where a dead button must not appear.
    function hostsGame() {
        return !!document.getElementById('phaser-canvas');
    }

    function advertiseAction() {
        if (!embedded() || !hostsGame()) return;
        try {
            // The launcher replaces its action list wholesale per message, so
            // this must stay the only cmg-actions this game ever posts.
            window.parent.postMessage({
                type: 'cmg-actions',
                actions: [{ id: EXTRACT_ACTION, label: 'Extract Mode' }],
            }, '*');
        } catch (e) { }
    }

    window.addEventListener('message', function (ev) {
        var d = ev && ev.data;
        if (!d || typeof d !== 'object') return;
        if (d.type === 'cmg-pause') {
            launcherWantsPaused = !!d.paused;
            // Activating a Guide action closes the Guide, which un-pauses one
            // dispatch later. The bundle's handler already ran this tick, so
            // re-assert before the next frame — no frame advances under the
            // overlay.
            if (extractActive() && !launcherWantsPaused) setPaused(true);
            return;
        }
        if (d.type !== 'cmg-action') return;
        if ((d.id || d.action) !== EXTRACT_ACTION) return;
        if (!activeGameScene()) { flashToast('EXTRACT MODE · NO STAGE RUNNING'); return; }
        setPaused(true);
        enterExtractMode();
    });

    // Transient notice for the embedded case, where there is no pause-panel
    // button whose label can carry the message.
    function flashToast(text) {
        var t = document.createElement('div');
        t.textContent = text;
        t.style.cssText = 'position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:10002;'
            + 'background:rgba(70,70,70,.94);color:#fff;border-radius:6px;padding:8px 14px;'
            + "font-family:'Orbitron',system-ui,sans-serif;font-size:10px;letter-spacing:.2em;";
        document.body.appendChild(t);
        setTimeout(function () { t.remove(); }, 1800);
    }

    function arm() {
        armWhenPanelAppears();
        advertiseAction();
    }

    if (document.body) arm();
    else document.addEventListener('DOMContentLoaded', arm);
})();
