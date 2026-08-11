import { getDestination, HttpDestination } from '@sap-cloud-sdk/connectivity';
import xsenv from '@sap/xsenv';
import { Logger } from '../utils/logger.js';
import { Config } from '../utils/config.js';

export class DestinationService {
    private config: Config;
    private vcapServices!: Record<string, unknown>;

    constructor(
        private logger: Logger,
        config?: Config
    ) {
        this.config = config || new Config();
    }

    async initialize(): Promise<void> {
        // Opt-in direct mode: no BTP service bindings (destination/connectivity/xsuaa)
        // are required, so skip VCAP loading entirely. See docs/DIRECT_ONPREMISE_CONNECTION.md.
        if (this.isDirectMode()) {
            if (!this.config.get<string>('sap.directUrl')) {
                throw new Error('Direct connection mode is enabled (SAP_DIRECT_MODE=true) but SAP_DIRECT_URL is not set');
            }
            this.logger.warn('Direct on-premise connection mode enabled (evaluation): calling SAP system URL directly with basic auth. No Cloud Connector, no XSUAA/JWT forwarding.');
            this.logger.info('Destination service initialized successfully (direct mode)');
            return;
        }

        try {
            // Load VCAP services
            xsenv.loadEnv();
            this.vcapServices = xsenv.getServices({
                destination: { label: 'destination' },
                connectivity: { label: 'connectivity' },
                xsuaa: { label: 'xsuaa' }
            });

            this.logger.info('Destination service initialized successfully');

        } catch (error) {
            this.logger.error('Failed to initialize destination service:', error);
            throw error;
        }
    }

    /**
     * Whether opt-in direct on-premise connection mode is enabled (SAP_DIRECT_MODE=true)
     */
    isDirectMode(): boolean {
        return this.config.get<boolean>('sap.directMode', false);
    }

    /**
     * Get destination for API discovery (uses technical user)
     */
    async getDiscoveryDestination(): Promise<HttpDestination> {
        const destinationName = this.config.get('sap.discoveryDestinationName',
            this.config.get('sap.destinationName', 'SAP_SYSTEM'));

        this.logger.debug(`Fetching discovery destination: ${destinationName}`);
        return this.getDestination(destinationName, undefined);
    }

    /**
     * Get destination for API execution (uses JWT token if provided)
     */
    async getExecutionDestination(jwtToken?: string): Promise<HttpDestination> {
        const destinationName = this.config.get('sap.executionDestinationName',
            this.config.get('sap.destinationName', 'SAP_SYSTEM'));

        this.logger.debug(`Fetching execution destination: ${destinationName}`);
        return this.getDestination(destinationName, jwtToken);
    }

    /**
     * Legacy method for backward compatibility
     */
    async getSAPDestination(): Promise<HttpDestination> {
        return this.getDiscoveryDestination();
    }

    /**
     * Internal method to get destination with optional JWT
     */
    private async getDestination(destinationName: string, jwtToken?: string): Promise<HttpDestination> {
        this.logger.debug(`Fetching destination: ${destinationName} ${jwtToken ? 'with JWT' : 'without JWT'}`);

        try {
            // First try environment variables (for local development)
            const envDestinations = process.env.destinations;
            if (envDestinations) {
                const destinations = JSON.parse(envDestinations);
                const envDest = destinations.find((d: Record<string, unknown>) => d.name === destinationName);
                if (envDest) {
                    this.logger.info(`Successfully retrieved destination '${destinationName}' from environment variable.`);
                    return {
                        url: envDest.url,
                        username: envDest.username,
                        password: envDest.password,
                        authentication: 'BasicAuthentication'
                    } as HttpDestination;
                }
            }
        } catch (envError) {
            this.logger.debug('Failed to load from environment destinations:', envError);
        }

        // Opt-in direct mode: bypass the BTP destination service and Cloud Connector
        // entirely and call the SAP host URL directly with basic auth. There is no
        // XSUAA JWT to forward, so per-user SSO is not available in this mode.
        if (this.isDirectMode()) {
            return this.getDirectDestination(jwtToken);
        }

        try {
            // Use SAP Cloud SDK getDestination with optional JWT
            const destination = await getDestination({
                destinationName,
                jwt: jwtToken || this.getJWT()
            });
            if (!destination) {
                throw new Error(`Destination '${destinationName}' not found in environment variables or BTP destination service`);
            }
            this.logger.info(`Successfully retrieved destination: ${destinationName}`);
            return destination as HttpDestination;
        } catch (error) {
            this.logger.error('Failed to get SAP destination:', error);
            throw error;
        }
    }

    /**
     * Build a destination that points straight at the SAP host (direct mode).
     * Credentials come from SAP_DIRECT_URL / SAP_DIRECT_USERNAME / SAP_DIRECT_PASSWORD.
     */
    private getDirectDestination(jwtToken?: string): HttpDestination {
        if (jwtToken) {
            this.logger.warn('Direct mode: ignoring user JWT - without BTP there is no XSUAA token forwarding (no SSO)');
        }

        const url = this.config.get<string>('sap.directUrl');
        const username = this.config.get<string>('sap.directUsername');
        const password = this.config.get<string>('sap.directPassword');

        if (!username || !password) {
            this.logger.warn('Direct mode: SAP_DIRECT_USERNAME / SAP_DIRECT_PASSWORD not set - connecting without basic auth credentials');
        }

        this.logger.info(`Direct mode: using direct connection to ${url}`);
        return {
            url,
            username,
            password,
            authentication: 'BasicAuthentication'
        } as HttpDestination;
    }

    private getJWT(): string | undefined {
        // In a real application, this would extract JWT from the current request
        // For technical user scenario, this might not be needed
        return process.env.USER_JWT || undefined;
    }

    getDestinationCredentials() {
        return (this.vcapServices?.destination as { credentials?: unknown })?.credentials;
    }

    getConnectivityCredentials() {
        return (this.vcapServices?.connectivity as { credentials?: unknown })?.credentials;
    }

    getXSUAACredentials() {
        return (this.vcapServices?.xsuaa as { credentials?: unknown })?.credentials;
    }
}