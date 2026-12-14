const express = require('express');
const { addonBuilder, getRouter } = require('stremio-addon-sdk');

const manifest = {
    id: 'org.strawhat.demo-stream',
    version: '1.0.0',
    name: 'Straw Hat Demo Stream',
    description: 'Provides direct sample HLS streams for testing.',
    resources: ['stream'],
    types: ['movie', 'series'],
    catalogs: [],
    idPrefixes: ['tt', 'anilist:'],
};

const builder = new addonBuilder(manifest);

builder.defineStreamHandler(async (args) => {
    console.log(`[STREAM] Request: type=${args.type}, id=${args.id}`);
    
    return {
        streams: [
            {
                title: '🎬 Big Buck Bunny (HLS Test Stream)',
                url: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8'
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