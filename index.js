const express = require('express');
const { addonBuilder, getRouter } = require('stremio-addon-sdk');

const manifest = {
    id: 'org.strawhat.demo-stream',
    version: '1.0.0',
    name: 'Straw Hat Demo Stream',
    description: 'Provides direct sample video streams for testing.',
    resources: ['stream'],
    types: ['movie', 'series'],
    idPrefixes: ['tt', 'anilist:'], // يقبل معرفات Cinemeta (tt) و AniList
};

const builder = new addonBuilder(manifest);

builder.defineStreamHandler(async (args) => {
    console.log(`[STREAM] Request: type=${args.type}, id=${args.id}`);
    
    // إرجاع فيديو MP4 تجريبي مباشر لأي طلب
    return {
        streams: [
            {
                title: '🎬 تجربة البث المباشر (Big Buck Bunny 1080p)',
                url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4'
            }
        ]
    };
});

const app = express();
app.use(getRouter(builder.getInterface()));

const port = process.env.PORT || 7000;
app.listen(port, () => {
    console.log(`✅ Demo Stream Addon running on port ${port}`);
});