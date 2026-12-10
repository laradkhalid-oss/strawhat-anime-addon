const { addonBuilder, serveHTTP } = require('stremio-addon-sdk');
const {
    HttpClient,
    AllmangaProvider,
    AnilistMeta,
    MappingClient,
} = require('anime-sdk');

// ─── 1. تهيئة مكونات anime-sdk ──────────────────────────────────────
const http = new HttpClient({ timeoutMs: 25000 });
const mapping = new MappingClient(http);
const meta = new AnilistMeta(http, { mappingClient: mapping });
const contentProvider = new AllmangaProvider(http);

// ─── 2. تعريف manifest ──────────────────────────────────────────────
const manifest = {
    id: 'org.strawhat.anime-sdk-bridge',
    version: '1.0.0',
    name: 'Straw Hat Anime (via anime-sdk)',
    description: 'Anime streams powered by anime-sdk (AllManga provider).',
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

// ─── 3. معالج الكتالوج ──────────────────────────────────────────────
builder.defineCatalogHandler(async (args) => {
    const { type, id } = args;
    console.log('Catalog request:', { type, id });
    try {
        // meta.browse('trending' | 'popular' | 'seasonal' | 'top', { catalogType: 'ANIME', perPage })
        const browseType = id === 'popular' ? 'popular' : 'trending';
        const rawItems = await meta.browse(browseType, { catalogType: 'ANIME', perPage: 20 });

        const metas = (rawItems || []).map((item) => ({
            id: item.id, // يجب أن يكون URN مثل "anilist:21"
            type: 'series',
            name: item.title?.english || item.title?.romaji || item.title?.native || 'Unknown',
            poster: item.coverImage?.extraLarge || item.coverImage?.large,
            description: item.description,
            releaseInfo: item.seasonYear ? String(item.seasonYear) : undefined,
        }));

        return { metas };
    } catch (err) {
        console.error('Catalog error:', err.message);
        return { metas: [] };
    }
});

// ─── 4. معالج البث ──────────────────────────────────────────────────
builder.defineStreamHandler(async (args) => {
    // args.id يأتي بصيغة "anilist:21:1" (URN + رقم الحلقة) أو "anilist:21"
    console.log('Stream request:', args);
    const { id } = args;

    try {
        // استخراج URN ورقم الحلقة
        // مثال: "anilist:21:1" → urn = "anilist:21", episode = 1
        const parts = id.split(':');
        if (parts.length < 3) {
            return { streams: [] };
        }
        const urn = `${parts[0]}:${parts[1]}`; // "anilist:21"
        const episodeNumber = parseInt(parts[2], 10);

        // meta.resolveStream(urn, episodeNumber, contentProvider, language)
        // اللغة: 'sub' أو 'dub'
        const resolved = await meta.resolveStream(urn, episodeNumber, contentProvider, 'sub');

        if (!resolved || !resolved.url) {
            return { streams: [] };
        }

        // resolved قد يحتوي على { url, quality, headers, subtitles }
        const stream = {
            title: `${resolved.quality || 'Auto'}${resolved.subtitles?.length ? ' (Sub)' : ''}`,
            url: resolved.url,
            behaviorHints: resolved.url.includes('.m3u8')
                ? { notWebReady: true }
                : undefined,
        };

        // إذا كانت هناك ترجمات منفصلة، يمكن إضافتها
        if (resolved.subtitles && resolved.subtitles.length > 0) {
            stream.subtitles = resolved.subtitles.map((sub) => ({
                url: sub.url,
                lang: sub.lang || 'en',
            }));
        }

        return { streams: [stream] };
    } catch (err) {
        console.error('Stream error:', err.message);
        return { streams: [] };
    }
});

// ─── 5. معالج الميتا ────────────────────────────────────────────────
builder.defineMetaHandler(async (args) => {
    console.log('Meta request:', args);
    const { id } = args; // URN مثل "anilist:21"

    try {
        const info = await meta.fetchMediaInfo(id);
        if (!info) return { meta: null };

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
        console.error('Meta error:', err.message);
        return { meta: null };
    }
});

// ─── 6. تشغيل الخادم ─────────────────────────────────────────────────
const port = process.env.PORT || 7000;
serveHTTP(builder.getInterface(), { port });
console.log(`✅ Addon running at http://127.0.0.1:${port}/manifest.json`);
console.log(`📋 Paste this URL into Straw Hat → Profile → Extensions → Catalog URL`);