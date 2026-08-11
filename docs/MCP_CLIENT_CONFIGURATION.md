# MCP Client Configuration Guide

How to connect **this server** (`btp-sap-odata-to-mcp-server`) from an MCP client (VS Code, Claude Desktop, MCP Inspector).

> **Transport selection:** this repo does NOT use an `MCP_TRANSPORT` environment variable. The transport is chosen by which entrypoint you launch (see package.json scripts):
>
> - `dist/index.js` → **Streamable HTTP** (recommended for web apps)
> - `dist/mcp-server.js` → **stdio** (recommended for CLI clients like VS Code / Claude Desktop)

## 1. Run the server locally first

There is no `npm run dev` script. Build once, then start the desired entrypoint:

```bash
npm run build          # tsc -> dist/
npm run start:http     # npm run build && node dist/index.js     (HTTP on port 3000)
npm run start:stdio    # npm run build && node dist/mcp-server.js (stdio)
```

Set credentials before starting: copy `example-default-env.json` to `default-env.json` and fill in the destination/connectivity/XSUAA credentials (see [LOCAL_RUN.md](./LOCAL_RUN.md)).

## 2. Client configuration examples

### VS Code (`.vscode/mcp.json`)

Node-based launch (stdio). Run from the repo root so `dist/mcp-server.js` resolves:

```json
{
  "servers": {
    "btp-sap-odata": {
      "type": "stdio",
      "command": "node",
      "args": ["dist/mcp-server.js"],
      "env": {
        "SAP_DESTINATION_NAME": "SAP_SYSTEM",
        "LOG_LEVEL": "info"
      }
    }
  }
}
```

### Claude Desktop (`claude_desktop_config.json`)

Claude Desktop does not know the repo root, so use an absolute path to the compiled entrypoint:

```json
{
  "mcpServers": {
    "btp-sap-odata": {
      "command": "node",
      "args": ["/absolute/path/to/btp-sap-odata-to-mcp-server/dist/mcp-server.js"],
      "env": {
        "SAP_DESTINATION_NAME": "SAP_SYSTEM",
        "VCAP_SERVICES": "<your VCAP_SERVICES JSON>"
      }
    }
  }
}
```

### MCP Inspector

Stdio transport (this repo's official flow, from package.json `inspect:mcp`):

```bash
npm run inspect:mcp   # npm run build && npx @modelcontextprotocol/inspector node dist/mcp-server.js
```

HTTP transport: run `npm run start:http`, then in the Inspector choose **Streamable HTTP** and connect to `http://127.0.0.1:3000/mcp` (port overridable via `PORT`).

### About npx-based launches

`npx` is correct for **published packages with a `bin` entry** (e.g. `npx -y @modelcontextprotocol/server-filesystem`). This server has **no `bin` field** in package.json and is not published to npm, so it cannot be launched via `npx btp-sap-odata-to-mcp-server`. Use the node-based launches above from a local checkout.

## 3. Common environment variables

| Variable | Default | Purpose |
|---|---|---|
| `SAP_DESTINATION_NAME` | `SAP_SYSTEM` | BTP destination used for discovery + execution (src/utils/config.ts) |
| `SAP_DISCOVERY_DESTINATION_NAME` | – | Override destination for discovery only |
| `SAP_EXECUTION_DESTINATION_NAME` | – | Override destination for execution only |
| `VCAP_SERVICES` | from `default-env.json` | Destination/Connectivity/XSUAA credentials (via `@sap/xsenv`) |
| `PORT` | `3000` | HTTP port for `dist/index.js` |
| `REQUEST_TIMEOUT` / `REQUEST_RETRIES` | `30000` / `3` | HTTP request tuning |
| `LOG_LEVEL` | `info` | Logging verbosity |
| `DISABLE_READ_ENTITY_TOOL` | `false` | Set `true` to skip ReadEntity tool registration |

## 4. Troubleshooting

### `node -y <npm-package>` fails — the #12 problem

```bash
node -y @modelcontextprotocol/server-filesystem   # ❌ never works
```

This can **never** work:

- `-y` is an **npm** flag (auto-confirm downloads); **node** does not define it and errors with `bad option: -y`.
- Even without `-y`, `node` treats `@modelcontextprotocol/server-filesystem` as a **file path**, not a package name — there is no such JS file on disk, so node reports `Cannot find module`.

**Correct form** — npx resolves the package name, installs it on the fly, and runs its `bin`:

```bash
npx -y @modelcontextprotocol/server-filesystem   # ✅ one-off, no install needed
```

### "Cannot find module dist/mcp-server.js" in a client

The compiled output is missing. Run `npm run build` in the repo root first, then restart the client.

### Wrong port / connection refused (HTTP)

Ensure you started `npm run start:http` (`dist/index.js`), not the stdio entrypoint, and connect to `http://127.0.0.1:3000/mcp`.
