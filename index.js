const express = require('express');
const { addonBuilder, getRouter } = require('stremio-addon-sdk');
const {
    HttpClient,
    AllmangaProvider,
    AnilistMeta,
    MappingClient,
} = require('anime-sdk');

// ─── 1. تهيئة anime-sdk ──────────────────────────────────────────────
const http = new HttpClient({ timeoutMs: 25000 });
const mapping = new MappingClient(http);
const meta = new AnilistMeta(http, { mappingClient: mapping });
const contentProvider = new AllmangaProvider(http);

// ─── 2. Manifest ─────────────────────────────────────────────────────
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

// ─── 3. Catalog Handler ──────────────────────────────────────────────
builder.defineCatalogHandler(async (args) => {
    const { type, id } = args;
    console.log(`[CATALOG] type=${type}, id=${id}`);
    try {
        const browseType = id === 'popular' ? 'popular' : 'trending';
        const rawItems = await meta.browse(browseType, { catalogType: 'ANIME', perPage: 20 });
        console.log(`[CATALOG] Got ${rawItems?.length || 0} items`);

        const metas = (rawItems || []).map((item) => {
            let urn = item.id;
            if (!urn && item.idMal) urn = `mal:anime:${item.idMal}`;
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

        return { metas };
    } catch (err) {
        console.error(`[CATALOG] Error: ${err.message}`);
        return { metas: [] };
    }
});

// ─── 4. Stream Handler ───────────────────────────────────────────────
builder.defineStreamHandler(async (args) => {
    const { id } = args;
    console.log(`[STREAM] id=${id}`);
    try {
        const parts = id.split(':');
        if (parts.length < 3) {
            console.log(`[STREAM] Invalid ID: ${id}`);
            return { streams: [] };
        }
        const urn = `${parts[0]}:${parts[1]}`;
        const episodeNumber = parseInt(parts[2], 10);
        console.log(`[STREAM] urn=${urn}, ep=${episodeNumber}`);

        const resolved = await meta.resolveStream(urn, episodeNumber, contentProvider, 'sub');
        console.log(`[STREAM] resolved:`, JSON.stringify(resolved).substring(0, 200));

        if (!resolved || !resolved.url) {
            console.log(`[STREAM] No URL`);
            return { streams: [] };
        }

        const stream = {
            title: `${resolved.quality || 'Auto'}${resolved.subtitles?.length ? ' (Sub)' : ''}`,
            url: resolved.url,
            behaviorHints: resolved.url.includes('.m3u8') ? { notWebReady: true } : undefined,
        };

        if (resolved.subtitles?.length) {
            stream.subtitles = resolved.subtitles.map((s) => ({ url: s.url, lang: s.lang || 'en' }));
        }

        return { streams: [stream] };
    } catch (err) {
        console.error(`[STREAM] Error: ${err.message}`);
        return { streams: [] };
    }
});

// ─── 5. Meta Handler ────────────────────────────────────────────────
builder.defineMetaHandler(async (args) => {
    const { id } = args;
    console.log(`[META] id=${id}`);
    try {
        const info = await meta.fetchMediaInfo(id);
        if (!info) return { meta: null };
        return {
            meta: {
                id,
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
        console.error(`[META] Error: ${err.message}`);
        return { meta: null };
    }
});

// ─── 6. Express app + getRouter (الإصلاح الحاسم) ───────────────────
const app = express();
const addonInterface = builder.getInterface();

// Debug endpoint (يجب تسجيله قبل getRouter)
app.get('/debug', async (req, res) => {
    const results = { timestamp: new Date().toISOString(), tests: {} };

    try {
        const items = await meta.browse('trending', { catalogType: 'ANIME', perPage: 3 });
        results.tests.browse = {
            status: 'success',
            count: items?.length || 0,
            sample: items?.[0] ? { id: items[0].id, title: items[0].title } : null,
        };
    } catch (e) {
        results.tests.browse = { status: 'error', message: e.message };
    }

    try {
        const stream = await meta.resolveStream('anilist:16498', 1, contentProvider, 'sub');
        results.tests.resolveStream = {
            status: 'success',
            hasUrl: !!stream?.url,
            quality: stream?.quality,
            subtitles: stream?.subtitles?.length || 0,
        };
    } catch (e) {
        results.tests.resolveStream = { status: 'error', message: e.message };
    }

    res.json(results);
});

// ✅ الإصلاح: استخدام getRouter بدلاً من .middleware
app.use(getRouter(addonInterface));

const port = process.env.PORT || 7000;
app.listen(port, () => {
    console.log(`✅ Addon running on port ${port}`);
    console.log(`📋 Manifest: http://localhost:${port}/manifest.json`);
    console.log(`🔍 Debug:    http://localhost:${port}/debug`);
});