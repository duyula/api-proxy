import Fastify from 'fastify';
import FormBody from '@fastify/formbody';
import Multipart from '@fastify/multipart';
import axios from 'axios';
import * as tough from 'tough-cookie';
import { wrapper } from 'axios-cookiejar-support';
import { decryptData } from './helpers.js';

const app = Fastify({ maxParamLength: 2000 });
app.register(FormBody);
app.register(Multipart);

// Cookie jar để giữ session từ Cloudflare
const jar = new tough.CookieJar();
const client = wrapper(axios.create({ jar }));

function getBrowserHeaders(referer) {
    return {
        'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'Accept':
            'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9,vi;q=0.8',
        'Accept-Encoding': 'gzip, deflate, br',
        'Referer': referer || 'https://nettruyenar.com/',
        'Sec-Fetch-Site': 'cross-site',
        'Sec-Fetch-Mode': 'no-cors',
        'Sec-Fetch-Dest': 'image',
        'Upgrade-Insecure-Requests': '1',
    };
}

// ===============================
// GET PROXY
// ===============================

app.get('/api/v2/proxy', async (request, reply) => {
    try {
        const { url, referer } = request.query;
        if (!url) return reply.code(400).send({ error: 'Missing url' });

        const headers = getBrowserHeaders(referer);

        // Request như trình duyệt thật
        const response = await client.get(url, {
            headers,
            responseType: 'arraybuffer',
            validateStatus: () => true
        });

        if (response.status >= 400) {
            return reply.code(response.status).send({
                error: 'Cloudflare blocked',
                status: response.status
            });
        }

        const contentType = response.headers['content-type'] || 'application/octet-stream';
        reply.header('content-type', contentType);
        reply.header('cache-control', 'public, max-age=3600');

        return reply.send(response.data);

    } catch (err) {
        console.error('Proxy error:', err.message);
        return reply.code(500).send({ error: err.message });
    }
});

// ===============================
// POST PROXY
// ===============================

app.post('/api/v2/proxy', async (request, reply) => {
    try {
        const { url } = request.query;
        if (!url) return reply.code(400).send({ error: 'Missing url' });

        const response = await client.post(url, request.body, {
            headers: {
                ...getBrowserHeaders(),
                'Content-Type': request.headers['content-type']
            }
        });

        reply.header('content-type', response.headers['content-type']);
        reply.send(response.data);

    } catch (err) {
        return reply.code(500).send({ error: err.message });
    }
});

app.get('/storage/files/:hash.jpg', async (request, reply) => {
    const hash = decryptData(request.params.hash);
    const referer = decryptData(request.query.referer);
    if (!hash) {
        reply.status(404).send('Not found');
        return;
    }
    const options = {
        responseType: 'stream',
        headers: {
            'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36'
        }
    };
    if (referer) {
        options.headers = {
            Referer: referer
        };
    }
    const response = await axios.get(hash, options);
    const contentType = response.headers['content-type'] || 'application/octet-stream';
    reply.header('content-type', contentType);
    if (contentType.startsWith('image/')) {
        reply.header('cache-control', 'public, max-age=3600');
    }
    return reply.send(response.data);
});

app.setErrorHandler((err, request, reply) => {
    console.log(err);
    reply.status(500).send(err.message);
});

app.listen({ port: 80, host: '0.0.0.0' }, (err, address) => {
    console.log(`Server is running on ${address}`);
});
