import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../package.json', import.meta.url));
const { createJiti } = require('jiti');
const jiti = createJiti(import.meta.url, { interopDefault: true, extensions: ['.ts', '.js'] });

async function load() {
    const configMod = await jiti.import(new URL('../src/utils/config.ts', import.meta.url).pathname);
    const clientMod = await jiti.import(new URL('../src/services/sap-client.ts', import.meta.url).pathname);
    return { Config: configMod.Config, SAPClient: clientMod.SAPClient };
}

const silentLogger = { info() { }, debug() { }, warn() { }, error() { } };

function withEnv(vars, fn) {
    const saved = {};
    for (const [k, v] of Object.entries(vars)) {
        saved[k] = process.env[k];
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
    }
    try {
        return fn();
    } finally {
        for (const [k, v] of Object.entries(saved)) {
            if (v === undefined) delete process.env[k];
            else process.env[k] = v;
        }
    }
}

test('parses comma-separated method list, normalized to uppercase', async () => {
    const { Config } = await load();
    const cfg = withEnv({ ODATA_ALLOWED_HTTP_METHODS: 'get, POST ' }, () => new Config());
    assert.deepEqual(cfg.getAllowedHttpMethods(), ['GET', 'POST']);
});

test('parses JSON array method list', async () => {
    const { Config } = await load();
    const cfg = withEnv({ ODATA_ALLOWED_HTTP_METHODS: '["GET","PATCH"]' }, () => new Config());
    assert.deepEqual(cfg.getAllowedHttpMethods(), ['GET', 'PATCH']);
});

test('ignores invalid values: unknown names filtered, all-invalid means no restriction', async () => {
    const { Config } = await load();
    const partial = withEnv({ ODATA_ALLOWED_HTTP_METHODS: 'GET,TELEPORT' }, () => new Config());
    assert.deepEqual(partial.getAllowedHttpMethods(), ['GET']);
    const none = withEnv({ ODATA_ALLOWED_HTTP_METHODS: 'TELEPORT' }, () => new Config());
    assert.deepEqual(none.getAllowedHttpMethods(), []);
});

test('unset means no restriction without warning', async () => {
    const { Config } = await load();
    const warnings = captureWarns(() => withEnv({ ODATA_ALLOWED_HTTP_METHODS: undefined }, () => new Config()));
    assert.deepEqual(warnings.config.getAllowedHttpMethods(), []);
    assert.equal(warnings.count, 0);
});

test('set but empty or all-invalid warns and keeps all methods allowed', async () => {
    const { Config } = await load();
    const empty = captureWarns(() => withEnv({ ODATA_ALLOWED_HTTP_METHODS: '' }, () => new Config()));
    assert.deepEqual(empty.config.getAllowedHttpMethods(), []);
    assert.equal(empty.count, 1);
    const invalid = captureWarns(() => withEnv({ ODATA_ALLOWED_HTTP_METHODS: 'TELEPORT' }, () => new Config()));
    assert.deepEqual(invalid.config.getAllowedHttpMethods(), []);
    assert.equal(invalid.count, 1);
});

function captureWarns(fn) {
    const original = console.warn;
    let count = 0;
    console.warn = () => { count++; };
    try {
        return { config: fn(), count };
    } finally {
        console.warn = original;
    }
}

test('executeRequest rejects a non-whitelisted method before any request', async () => {
    const { SAPClient } = await load();
    const client = withEnv({ ODATA_ALLOWED_HTTP_METHODS: 'GET' }, () => new SAPClient({
        getDiscoveryDestination: () => { throw new Error('must not be called'); },
        getExecutionDestination: () => { throw new Error('must not be called'); }
    }, silentLogger));
    await assert.rejects(
        () => client.executeRequest({ url: '/x', method: 'DELETE' }),
        /DELETE is not allowed by the ODATA_ALLOWED_HTTP_METHODS whitelist \(allowed: GET\)/
    );
});

test('executeRequest does not apply the whitelist to discovery calls', async () => {
    const { SAPClient } = await load();
    let reachedDestination = false;
    const client = withEnv({ ODATA_ALLOWED_HTTP_METHODS: 'GET' }, () => new SAPClient({
        getDiscoveryDestination: () => { reachedDestination = true; throw new Error('stop-here'); },
        getExecutionDestination: () => { throw new Error('must not be called'); }
    }, silentLogger));
    await assert.rejects(
        () => client.executeRequest({ url: '/x', method: 'DELETE', isDiscovery: true }),
        /stop-here/
    );
    assert.equal(reachedDestination, true);
});
