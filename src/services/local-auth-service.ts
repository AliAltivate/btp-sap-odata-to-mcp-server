import { createHash, randomUUID } from 'node:crypto';
import { Logger } from '../utils/logger.js';

export interface LocalClient {
    clientId: string;
    redirectUris: string[];
    clientName?: string;
    createdAt: number;
}

export interface LocalTokenResponse {
    access_token: string;
    token_type: 'Bearer';
    expires_in: number;
    refresh_token: string;
}

interface PendingCode {
    clientId?: string;
    redirectUri: string;
    codeChallenge?: string;
    codeChallengeMethod?: string;
    createdAt: number;
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
const CODE_TTL_MS = 5 * 60 * 1000;
const TOKEN_TTL_MS = 60 * 60 * 1000;

/**
 * In-memory OAuth 2.0 authorization server for local development.
 *
 * Used only when no usable XSUAA credentials are configured, so that the
 * standard MCP OAuth flow (RFC 8414 discovery, RFC 7591 dynamic client
 * registration, authorization code grant with PKCE) still works with MCP
 * Inspector and Claude Desktop. Issues opaque tokens that are only
 * meaningful to this server instance.
 */
export class LocalAuthService {
    private logger: Logger;
    private clients = new Map<string, LocalClient>();
    private codes = new Map<string, PendingCode>();
    private accessTokens = new Map<string, { expiresAt: number }>();
    private refreshTokens = new Map<string, { clientId?: string; createdAt: number }>();
    private allowedRedirectUris = new Set<string>();

    constructor(logger?: Logger) {
        this.logger = logger || new Logger('LocalAuthService');
    }

    registerClient(redirectUris: string[], clientName?: unknown): LocalClient {
        const client: LocalClient = {
            clientId: `mcp-local-${randomUUID()}`,
            redirectUris,
            clientName: typeof clientName === 'string' ? clientName : undefined,
            createdAt: Date.now()
        };
        this.clients.set(client.clientId, client);
        this.logger.info(`Registered local OAuth client: ${client.clientId}`);
        return client;
    }

    getClient(clientId: string): LocalClient | undefined {
        return this.clients.get(clientId);
    }

    /**
     * Remember a redirect URI registered via dynamic client registration.
     * Used for the static XSUAA client, where many MCP clients share one
     * client_id.
     */
    allowRedirectUri(uri: string): void {
        this.allowedRedirectUris.add(uri);
    }

    /**
     * Accept a redirect URI when it is registered for the given client, was
     * registered via dynamic client registration, or is an http loopback URI
     * (any port) as used by MCP Inspector and Claude Desktop (RFC 8252).
     */
    isAcceptableRedirectUri(uri: string, clientId?: string): boolean {
        let parsed: URL;
        try {
            parsed = new URL(uri);
        } catch {
            return false;
        }

        if (clientId) {
            const client = this.clients.get(clientId);
            if (client && client.redirectUris.includes(uri)) {
                return true;
            }
        }
        if (this.allowedRedirectUris.has(uri)) {
            return true;
        }
        return parsed.protocol === 'http:' && LOOPBACK_HOSTS.has(parsed.hostname);
    }

    createAuthorizationCode(params: { clientId?: string; redirectUri: string; codeChallenge?: string; codeChallengeMethod?: string }): string {
        const code = randomUUID();
        this.codes.set(code, { ...params, createdAt: Date.now() });
        this.pruneExpired();
        return code;
    }

    exchangeAuthorizationCode(params: { code: string; redirectUri?: string; codeVerifier?: string }): LocalTokenResponse {
        const pending = this.codes.get(params.code);
        if (!pending) {
            throw new Error('Invalid or expired authorization code');
        }
        this.codes.delete(params.code);

        if (Date.now() - pending.createdAt > CODE_TTL_MS) {
            throw new Error('Authorization code expired');
        }
        if (params.redirectUri && params.redirectUri !== pending.redirectUri) {
            throw new Error('redirect_uri does not match the authorization request');
        }
        if (!this.verifyPkce(pending, params.codeVerifier)) {
            throw new Error('PKCE verification failed');
        }

        return this.issueTokens(pending.clientId);
    }

    refreshAccessToken(refreshToken: string): LocalTokenResponse | null {
        const stored = this.refreshTokens.get(refreshToken);
        if (!stored) {
            return null;
        }
        this.refreshTokens.delete(refreshToken);
        return this.issueTokens(stored.clientId);
    }

    isValidAccessToken(token: string): boolean {
        const stored = this.accessTokens.get(token);
        if (!stored) {
            return false;
        }
        if (Date.now() > stored.expiresAt) {
            this.accessTokens.delete(token);
            return false;
        }
        return true;
    }

    private issueTokens(clientId?: string): LocalTokenResponse {
        const accessToken = randomUUID();
        const refreshToken = randomUUID();
        this.accessTokens.set(accessToken, { expiresAt: Date.now() + TOKEN_TTL_MS });
        this.refreshTokens.set(refreshToken, { clientId, createdAt: Date.now() });
        return {
            access_token: accessToken,
            token_type: 'Bearer',
            expires_in: Math.floor(TOKEN_TTL_MS / 1000),
            refresh_token: refreshToken
        };
    }

    private verifyPkce(pending: PendingCode, codeVerifier?: string): boolean {
        if (!pending.codeChallenge) {
            return true;
        }
        if (!codeVerifier) {
            return false;
        }
        if (pending.codeChallengeMethod && pending.codeChallengeMethod !== 'S256') {
            return false;
        }
        const computed = createHash('sha256').update(codeVerifier).digest('base64url');
        return computed === pending.codeChallenge;
    }

    private pruneExpired(): void {
        const now = Date.now();
        for (const [code, pending] of this.codes.entries()) {
            if (now - pending.createdAt > CODE_TTL_MS) {
                this.codes.delete(code);
            }
        }
        for (const [token, entry] of this.accessTokens.entries()) {
            if (now > entry.expiresAt) {
                this.accessTokens.delete(token);
            }
        }
    }
}
