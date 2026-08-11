# Direct On-Premise Connection (Evaluation)

> **Status: evaluation.** This opt-in mode was added to evaluate connecting to an
> on-premise SAP system **without SAP BTP** (see issue #15). The recommended and
> default path remains **SAP BTP + Cloud Connector**, which provides secure tunneling,
> OAuth2/XSUAA authentication and per-user SSO (principal propagation via JWT
> forwarding).

## What differs from the Cloud Connector path

| Aspect | Default (BTP + Cloud Connector) | Direct mode (evaluation) |
|---|---|---|
| Network path | MCP server (BTP) → Connectivity/Destination service → Cloud Connector tunnel → on-premise SAP | MCP server → SAP host URL directly (server must be able to reach the SAP host) |
| SAP system auth | Managed in the BTP destination (Basic, OAuth, principal propagation) | Basic authentication with user/password from environment configuration |
| User SSO | XSUAA JWT of the calling user is forwarded to the destination, so operations run with the user's identity | **Not available** - there is no XSUAA, so no JWT exists to forward. All operations run with the single configured technical user |
| BTP service bindings required | destination, connectivity, xsuaa | None |
| Credential storage | SAP BTP destination service | Environment variables / `.env` file on the server host |

## How to enable

Direct mode is **off by default**. Enable it only by explicitly setting:

```env
SAP_DIRECT_MODE=true
SAP_DIRECT_URL=https://sap-host.example.com:44300/sap/opu/odata
SAP_DIRECT_USERNAME=<sap_user>
SAP_DIRECT_PASSWORD=<sap_password>
```

Alternatively, you can keep using the `destinations` environment variable (JSON
array with `name`, `url`, `username`, `password`) already supported for local
development - it is resolved before the direct-mode variables and also bypasses
BTP.

When `SAP_DIRECT_MODE` is unset or not `true`, the server behaves exactly as
before: destinations are resolved through the BTP destination service (with the
Cloud Connector for on-premise destinations) and XSUAA JWTs are forwarded for
execution operations.

## SSO implications

In BTP mode the flow is: user authenticates against XSUAA → the MCP server
receives the user's JWT → the JWT is passed when resolving the execution
destination → the Cloud Connector/destination executes the call with the user's
identity (principal propagation).

In direct mode there is no XSUAA instance, so:

- No user JWT exists; the server cannot forward a per-user identity to SAP.
- Every MCP operation runs with the same technical user from
  `SAP_DIRECT_USERNAME`, regardless of who is using the MCP client.
- Authorization in SAP is therefore only as granular as that one user's roles.

If per-user SSO is required, use the BTP + Cloud Connector path.

## Security caveats

- **TLS**: `SAP_DIRECT_URL` should use HTTPS. Basic auth credentials are sent on
  every request and must not travel unencrypted.
- **Network reachability**: the machine running the MCP server must be able to
  reach the SAP host directly. The Cloud Connector's allow-listing (only exposed
  resources/paths are reachable from BTP) no longer applies - expose the OData
  endpoint through your own network controls (firewall, reverse proxy, VPN).
- **Credential handling**: the SAP user/password live in environment variables.
  Keep them out of source control, restrict file permissions of `.env`, and use
  a dedicated technical user with minimal roles.
- **No token-based expiry**: unlike short-lived XSUAA JWTs, the basic auth
  credentials are long-lived until rotated manually.

## Can both options coexist?

Yes. Both modes live behind configuration and share the same discovery/execution
code path - only destination resolution differs. A deployment chooses one mode:

- **BTP deployment (recommended)**: leave `SAP_DIRECT_MODE` unset, bind
  destination/connectivity/xsuaa services, configure an on-premise destination
  with the Cloud Connector.
- **Direct deployment (evaluation)**: set the `SAP_DIRECT_*` variables, no BTP
  services needed. The OAuth/XSUAA endpoints of the HTTP server automatically
  report "OAuth not configured" since no XSUAA binding exists.
