const { addonBuilder, serveHTTP } = require('stremio-addon-sdk');
const {
    HttpClient,
    AllmangaProvider,
    AnilistMeta,
    MappingClient,
} = require('anime-sdk');

// ─── التهيئة ──────────────────────────────────────────────────────────
const http = new HttpClient({ timeoutMs: 25000 });
const mapping = new MappingClient(http);
const meta = new AnilistMeta(http, { mappingClient: mapping });
const contentProvider = new AllmangaProvider(http);

const manifest = {
    id: 'org.strawhat.anime-sdk-bridge',
    version: '1.0.0',
    name: 'Straw Hat Anime (via anime-sdk)',
    description: 'Anime streams powered by anime-sdk (AllManga).',
    resources: ['catalog', 'stream', 'meta'],
    types: ['series', 'movie'],
    catalogs: [
        { type: 'series', id: 'trending', name: 'Trending Anime' },
        { type: 'series', id: 'popular', name: 'Popular Anime' },
    ],
    idPrefixes: ['anilist:'],
    background: 'https://placehold.co/1920x1080/0a0a0a/e53935/png?text=Straw+Hat',
    logo: 'https://placehold.co/256x256/151515/e53935/png?text=SH',
};

const builder = new addonBuilder(manifest);

// ─── معالج الكتالوج (مع سجلات) ──────────────────────────────────────
builder.defineCatalogHandler(async (args) => {
    const { type, id } = args;
    console.log(`[CATALOG] Request: type=${type}, id=${id}`);
    try {
        const browseType = id === 'popular' ? 'popular' : 'trending';
        const rawItems = await meta.browse(browseType, { catalogType: 'ANIME', perPage: 20 });
        console.log(`[CATALOG] Raw items count: ${rawItems?.length || 0}`);
        if (rawItems?.[0]) {
            console.log(`[CATALOG] First item sample:`, JSON.stringify(rawItems[0], null, 2));
        }

        const metas = (rawItems || []).map((item) => {
            // محاولة استخراج URN بشكل صحيح
            let urn = item.id;
            if (!urn && item.idMal) urn = `mal:${item.idMal}`;
            if (!urn && item.anilistId) urn = `anilist:${item.anilistId}`;
            if (!urn) urn = `anilist:${item.id || 0}`;

            return {
                id: urn,
                type: 'series',
                name: item.title?.english || item.title?.romaji || item.title?.native || 'Unknown',
                poster: item.coverImage?.extraLarge || item.coverImage?.large,
                description: item.description,
                releaseInfo: item.seasonYear ? String(item.seasonYear) : undefined,
            };
        });

        console.log(`[CATALOG] Returning ${metas.length} metas`);
        return { metas };
    } catch (err) {
        console.error(`[CATALOG] Error: ${err.message}`, err.stack);
        return { metas: [] };
    }
});

// ─── معالج البث (مع سجلات) ───────────────────────────────────────────
builder.defineStreamHandler(async (args) => {
    const { id, type } = args;
    console.log(`[STREAM] Request: id=${id}, type=${type}`);

    try {
        const parts = id.split(':');
        if (parts.length < 3) {
            console.log(`[STREAM] Invalid ID format (need prefix:animeId:episode): ${id}`);
            return { streams: [] };
        }

        const urn = `${parts[0]}:${parts[1]}`;
        const episodeNumber = parseInt(parts[2], 10);
        console.log(`[STREAM] Parsed: urn=${urn}, episode=${episodeNumber}`);

        // محاولة resolveStream
        console.log(`[STREAM] Calling meta.resolveStream(${urn}, ${episodeNumber}, allmanga, 'sub')...`);
        const resolved = await meta.resolveStream(urn, episodeNumber, contentProvider, 'sub');

        console.log(`[STREAM] resolveStream returned:`, JSON.stringify(resolved, null, 2));

        if (!resolved || !resolved.url) {
            console.log(`[STREAM] No valid URL in resolved object`);
            return { streams: [] };
        }

        const stream = {
            title: `${resolved.quality || 'Auto'}${resolved.subtitles?.length ? ' (Sub)' : ''}`,
            url: resolved.url,
            behaviorHints: resolved.url.includes('.m3u8') ? { notWebReady: true } : undefined,
        };

        if (resolved.subtitles?.length) {
            stream.subtitles = resolved.subtitles.map((sub) => ({
                url: sub.url,
                lang: sub.lang || 'en',
            }));
        }

        console.log(`[STREAM] Returning stream:`, JSON.stringify(stream, null, 2));
        return { streams: [stream] };
    } catch (err) {
        console.error(`[STREAM] Error: ${err.message}`, err.stack);
        return { streams: [] };
    }
});

// ─── معالج الميتا (مع سجلات) ────────────────────────────────────────
builder.defineMetaHandler(async (args) => {
    const { id } = args;
    console.log(`[META] Request: id=${id}`);
    try {
        const info = await meta.fetchMediaInfo(id);
        if (!info) {
            console.log(`[META] fetchMediaInfo returned null`);
            return { meta: null };
        }
        console.log(`[META] Found: ${info.title?.english || info.title?.romaji}`);
        return {
            meta: {
                id: id,
                type: 'series',
                name: info.title?.english || info.title?.romaji || info.title?.native,
                poster: info.coverImage?.extraLarge || info.coverImage?.large,
                description: info.description,
                releaseInfo: info.seasonYear ? String(info.seasonYear) : undefined,
                genres: info.genres,
                imdbRating: info.averageScore ? (info.averageScore / 10).toFixed(1) : undefined,
            },
        };
    } catch (err) {
        console.error(`[META] Error: ${err.message}`, err.stack);
        return { meta: null };
    }
});

// ─── نقطة نهاية تشخيصية جديدة ──────────────────────────────────────
const express = require('express');
const app = express();

app.get('/debug', async (req, res) => {
    const results = { timestamp: new Date().toISOString(), tests: {} };

    // Test 1: browse
    try {
        results.tests.browse = { status: 'running' };
        const items = await meta.browse('trending', { catalogType: 'ANIME', perPage: 3 });
        results.tests.browse = {
            status: 'success',
            count: items?.length || 0,
            sample: items?.[0] ? {
                id: items[0].id,
                idMal: items[0].idMal,
                title: items[0].title,
            } : null,
        };
    } catch (e) {
        results.tests.browse = { status: 'error', message: e.message };
    }

    // Test 2: resolveStream for Attack on Titan ep 1
    try {
        results.tests.resolveStream = { status: 'running' };
        const stream = await meta.resolveStream('anilist:16498', 1, contentProvider, 'sub');
        results.tests.resolveStream = {
            status: 'success',
            hasUrl: !!stream?.url,
            url: stream?.url ? stream.url.substring(0, 100) + '...' : null,
            quality: stream?.quality,
            subtitles: stream?.subtitles?.length || 0,
        };
    } catch (e) {
        results.tests.resolveStream = { status: 'error', message: e.message };
    }

    res.json(results);
});

// دمج express مع Stremio SDK
app.use(builder.getInterface().middleware);
app.listen(process.env.PORT || 7000, () => {
    console.log(`✅ Addon running at http://127.0.0.1:${process.env.PORT || 7000}/manifest.json`);
    console.log(`🔍 Debug endpoint: http://127.0.0.1:${process.env.PORT || 7000}/debug`);
});