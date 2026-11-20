"use strict";

// Minimal fetch-alike on top of utils/https.js, for old Node (Tizen 6 and earlier).
// Node's built-in HTTP parser there caps response headers at 8 KB, and youtube.com/tv
// answers with ~11 KB of headers, so node-fetch fails with a header overflow.

const zlib = require('zlib');
const URL = require('url');
const rawHttps = require('./https.js');

// utils/https.js joins repeated headers with ", ". Cookies must stay separate, and
// their Expires dates contain commas, so split only where a new "name=" starts.
function splitSetCookie(value) {
    return value.split(/,\s*(?=[^;,=\s]+=)/);
}

function rawFetch(targetUrl, options) {
    return new Promise((resolve, reject) => {
        const parsed = URL.parse(targetUrl);
        const headers = Object.assign({}, options.headers);
        delete headers['connection'];
        delete headers['Connection'];
        headers['connection'] = 'close';

        const request = rawHttps.request({
            hostname: parsed.hostname,
            port: parsed.port ? Number(parsed.port) : 443,
            path: parsed.path || '/',
            method: options.method || 'GET',
            headers: headers
        }, (response) => {
            const encoding = (response.headers['content-encoding'] || '').toLowerCase();
            let body = response;
            if (encoding === 'gzip' || encoding === 'x-gzip') {
                body = response.pipe(zlib.createGunzip());
            } else if (encoding === 'deflate') {
                body = response.pipe(zlib.createInflate());
            }

            const raw = {};
            Object.keys(response.headers).forEach((name) => {
                raw[name] = name === 'set-cookie'
                    ? splitSetCookie(response.headers[name])
                    : [response.headers[name]];
            });

            resolve({
                status: response.statusCode,
                headers: {
                    raw: () => raw,
                    get: (name) => {
                        const value = raw[String(name).toLowerCase()];
                        return value ? value.join(', ') : null;
                    }
                },
                body: body,
                text: () => new Promise((resolveText, rejectText) => {
                    const chunks = [];
                    body.on('data', (chunk) => chunks.push(chunk));
                    body.on('end', () => resolveText(Buffer.concat(chunks).toString('utf8')));
                    body.on('error', rejectText);
                })
            });
        });

        request.on('error', reject);

        if (options.body && typeof options.body.pipe === 'function') {
            options.body.pipe(request);
        } else {
            request.end(options.body || undefined);
        }
    });
}

module.exports = rawFetch;
