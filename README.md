<p align="center">
  <img src="resources/icon.png" alt="Sciorex Bridge Logo" width="120" />
</p>

<h1 align="center">Sciorex Bridge</h1>

<p align="center">
  VS Code extension for seamless integration with <a href="https://sciorex.com">Sciorex</a>
</p>

<p align="center">
  <a href="https://github.com/sciorex/bridge/releases"><img src="https://img.shields.io/github/v/release/sciorex/bridge?color=blue" alt="Version"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green.svg" alt="License"></a>
  <a href="https://code.visualstudio.com/"><img src="https://img.shields.io/badge/VS%20Code-1.85.0+-blue.svg" alt="VS Code"></a>
</p>

<p align="center">
  <a href="https://sciorex.com">Website</a> •
  <a href="https://docs.sciorex.com">Documentation</a> •
  <a href="https://github.com/sciorex/bridge/issues">Report Issue</a> •
  <a href="https://twitter.com/sciorex">Twitter</a> •
  <a href="https://discord.gg/zSjPjA5j">Discord</a>
</p>

---

A Visual Studio Code extension that provides seamless integration between VS Code and the Sciorex desktop application. The extension creates a local HTTP bridge server that allows Sciorex to programmatically control VS Code, enabling features like file navigation, editor control, and workspace synchronization.

## Features

- **HTTP Bridge Server**: Lightweight local server that exposes VS Code functionality via REST API
- **File Navigation**: Open files from Sciorex with precise line and column positioning
- **Explorer Integration**: Reveal files in VS Code's file explorer
- **Multi-Instance Support**: Run multiple VS Code/Cursor windows with automatic port assignment and instance discovery
- **Auto-Restart**: Automatic recovery from crashes with configurable retry logic
- **Status Monitoring**: Real-time connection status in the status bar
- **Configurable Settings**: Fine-tune server behavior, ports, and notifications
- **Security First**: Server only binds to localhost (127.0.0.1) for maximum security

## Installation

### From VSIX File

1. Download the latest `sciorex-bridge.vsix` file from the [releases page](https://github.com/sciorex/bridge/releases)
2. Open VS Code
3. Go to Extensions (Ctrl+Shift+X / Cmd+Shift+X)
4. Click the "..." menu at the top of the Extensions view
5. Select "Install from VSIX..."
6. Choose the downloaded `.vsix` file

### From VS Code Marketplace

```
ext install sciorex.sciorex-bridge
```

*(Coming soon)*

## Configuration

Configure the extension through VS Code settings (File > Preferences > Settings, or Ctrl+,).

### Available Settings

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `sciorexBridge.port` | number | `31415` | Port number for the bridge server. If unavailable, the extension will automatically try the next port. |
| `sciorexBridge.host` | string | `"127.0.0.1"` | Host address for the server. Should remain localhost for security. |
| `sciorexBridge.autoRestart` | boolean | `true` | Automatically restart the bridge server if it crashes. |
| `sciorexBridge.maxRestartAttempts` | number | `3` | Maximum number of restart attempts before giving up. |
| `sciorexBridge.restartDelay` | number | `1000` | Delay in milliseconds between restart attempts. |
| `sciorexBridge.showNotifications` | boolean | `true` | Show notification messages for server status changes. |

### Example Configuration

```json
{
  "sciorexBridge.port": 31415,
  "sciorexBridge.host": "127.0.0.1",
  "sciorexBridge.autoRestart": true,
  "sciorexBridge.maxRestartAttempts": 3,
  "sciorexBridge.restartDelay": 1000,
  "sciorexBridge.showNotifications": true
}
```

## Commands

Access these commands via the Command Palette (Ctrl+Shift+P / Cmd+Shift+P):

- **Sciorex Bridge: Restart Server** (`sciorexBridge.restart`) - Manually restart the bridge server
- **Sciorex Bridge: Show Status** (`sciorexBridge.showStatus`) - Display current server status and configuration
- **Sciorex Bridge: Copy Port** (`sciorexBridge.copyPort`) - Copy the active server port to clipboard

## How It Works

### Architecture

The Sciorex Bridge extension creates a minimal HTTP server that listens on `localhost` (default port: 31415). This server exposes a REST API that the Sciorex desktop application uses to control VS Code.

```
┌─────────────────┐         HTTP/REST API          ┌──────────────────┐
│                 │  ◄────────────────────────────► │                  │
│  Sciorex App    │     localhost:31415             │   VS Code        │
│  (Electron)     │                                 │   + Extension    │
│                 │                                 │                  │
└─────────────────┘                                 └──────────────────┘
```

### API Endpoints

#### GET `/health`
Health check endpoint.

**Response:**
```json
{
  "success": true,
  "result": {
    "status": "healthy",
    "uptime": 12345,
    "port": 31415
  }
}
```

#### GET `/status`
Get current VS Code status and open files.

**Response:**
```json
{
  "success": true,
  "result": {
    "active": true,
    "port": 31415,
    "openFiles": ["/path/to/file1.ts", "/path/to/file2.ts"]
  }
}
```

#### POST `/open`
Open a file in VS Code.

**Request:**
```json
{
  "filePath": "/absolute/path/to/file.ts",
  "line": 42,
  "column": 10,
  "preview": false
}
```

**Response:**
```json
{
  "success": true,
  "result": {
    "uri": "file:///absolute/path/to/file.ts",
    "pid": 12345,
    "windowTitle": "My Project"
  }
}
```

#### POST `/reveal`
Reveal a file in the VS Code Explorer.

**Request:**
```json
{
  "filePath": "/absolute/path/to/file.ts"
}
```

**Response:**
```json
{
  "success": true
}
```

#### GET `/registry`
List all active bridge instances. Useful for discovering which VS Code/Cursor windows are running and their workspace paths.

**Response:**
```json
{
  "success": true,
  "result": {
    "bridges": [
      {
        "port": 31415,
        "pid": 12345,
        "workspace": "my-project",
        "workspaceFolders": ["/path/to/my-project"],
        "startedAt": 1703070000000,
        "host": "127.0.0.1"
      }
    ],
    "total": 1,
    "currentPort": 31415,
    "registryPath": "~/.sciorex/bridges.json"
  }
}
```

#### GET `/registry/find?workspace=<path>`
Find a bridge instance by workspace path.

**Response:**
```json
{
  "success": true,
  "result": {
    "found": true,
    "bridge": {
      "port": 31415,
      "pid": 12345,
      "workspace": "my-project",
      "workspaceFolders": ["/path/to/my-project"]
    }
  }
}
```

#### GET `/execute/allowed`
List all commands that can be executed via the `/execute` endpoint.

**Response:**
```json
{
  "success": true,
  "result": {
    "commands": [
      {
        "command": "workbench.view.scm",
        "maxArgs": 0,
        "description": "Open Source Control (Git) panel"
      },
      {
        "command": "git.viewChanges",
        "maxArgs": 0,
        "description": "Open diff view showing all repository changes"
      }
    ],
    "total": 9,
    "note": "Only these commands can be executed via POST /execute for security reasons"
  }
}
```

#### POST `/execute`
Execute an allowlisted VS Code command.

**Security Note:** Only commands in the allowlist can be executed. Use `GET /execute/allowed` to see available commands.

**Request:**
```json
{
  "command": "workbench.view.scm",
  "args": []
}
```

**Response:**
```json
{
  "success": true,
  "result": {
    "command": "workbench.view.scm",
    "executed": true
  }
}
```

**Error Response (Blocked Command):**
```json
{
  "success": false,
  "error": "Command 'dangerous.command' is not in the allowlist. Use GET /commands to see available commands."
}
```

**Allowed Commands:**
| Command | Max Args | Description |
|---------|----------|-------------|
| `workbench.view.scm` | 0 | Open Source Control (Git) panel |
| `workbench.view.explorer` | 0 | Open File Explorer panel |
| `workbench.action.toggleSidebarVisibility` | 0 | Toggle sidebar visibility |
| `git.viewChanges` | 0 | Open diff view showing all repository changes |
| `git.openAllChanges` | 0 | Open all git changes in editor tabs |
| `git.stageAll` | 0 | Stage all changes |
| `git.unstageAll` | 0 | Unstage all changes |
| `cursor.openAgentChangesEditor` | 0 | Open Cursor's Agent Changes diff view (Cursor-specific) |
| `cursor.closeAgentChangesEditor` | 0 | Close Cursor's Agent Changes diff view (Cursor-specific) |

#### POST `/diff`
Open a diff view comparing two versions of content.

**Request:**
```json
{
  "filePath": "/absolute/path/to/file.ts",
  "originalContent": "original content here",
  "modifiedContent": "modified content here",
  "title": "Optional diff title"
}
```

**Response:**
```json
{
  "success": true
}
```

### Multi-Instance Support

When multiple VS Code/Cursor windows are open, each instance automatically gets assigned its own port (31415, 31416, etc.). All instances register themselves in a shared registry file at `~/.sciorex/bridges.json`.

External applications can:
1. Query any bridge's `/registry` endpoint to discover all active instances
2. Read the registry file directly at `~/.sciorex/bridges.json`
3. Use `/registry/find?workspace=<path>` to find the bridge for a specific workspace

The registry is automatically cleaned up when instances are closed, killed, or crash.

### Security

The Sciorex Bridge extension implements multiple security layers to protect your development environment:

#### Network Security
- The server **only** binds to `127.0.0.1` (localhost), making it inaccessible from the network
- CORS headers are configured to allow only local origins
- No authentication is required since the server is local-only

#### Command Execution Security
- **Allowlist-based filtering**: Only pre-approved commands can be executed via `/execute`
- **Exact matching**: Commands must match exactly - no pattern matching or wildcards
- **Argument validation**: Each command has a maximum argument count to prevent injection attacks
- **Input sanitization**: Commands are validated for null bytes, newlines, and other injection characters
- **No dynamic construction**: Commands are never constructed from user input

The allowlist prevents execution of dangerous commands that could:
- Execute arbitrary code
- Modify security settings
- Install malicious extensions
- Access sensitive data
- Perform destructive operations

To see which commands are allowed, use `GET /execute/allowed` or refer to the **Allowed Commands** table above.

#### File Operations
- All file operations respect VS Code's workspace permissions
- File paths are validated and sanitized
- Operations are limited to VS Code's authorized workspace

## Troubleshooting

### Server Won't Start

**Problem:** Extension shows "Failed to start server"

**Solutions:**
- Check if another application is using the configured port
- Try changing the port in settings: `sciorexBridge.port`
- Check the Output panel (View > Output > Sciorex Bridge) for detailed error messages
- Restart VS Code

### Port Already in Use

**Problem:** "Port 31415 in use"

**Solutions:**
- The extension will automatically try the next available port (31416, 31417, etc.)
- Check which application is using the port:
  - Windows: `netstat -ano | findstr :31415`
  - Mac/Linux: `lsof -i :31415`
- Configure a different port in settings

### Files Not Opening

**Problem:** Sciorex tries to open files but nothing happens

**Solutions:**
- Verify the server is running: Check the status bar item
- Check file paths are absolute (not relative)
- Ensure files exist and are accessible
- Check Output panel for error messages
- Try manually running the command: `Sciorex Bridge: Show Status`

### Auto-Restart Not Working

**Problem:** Server crashes and doesn't restart

**Solutions:**
- Verify `sciorexBridge.autoRestart` is enabled
- Check if max restart attempts was exceeded
- Review the Output panel for crash details
- Manually restart: `Sciorex Bridge: Restart Server`

### Extension Not Activating

**Problem:** Extension doesn't start automatically

**Solutions:**
- Check if the extension is enabled in Extensions view
- Look for errors in Developer Console (Help > Toggle Developer Tools)
- Try disabling other extensions that might conflict
- Reinstall the extension

## Contributing

Contributions are welcome! Please follow these guidelines:

1. **Fork the repository** and create a feature branch
2. **Follow TypeScript best practices** and existing code style
3. **Add JSDoc comments** for public APIs
4. **Test thoroughly** - ensure all existing functionality works
5. **Update documentation** - README, CHANGELOG, etc.
6. **Submit a pull request** with a clear description

### Development Setup

```bash
# Clone the repository
git clone https://github.com/sciorex/bridge.git
cd bridge

# Install dependencies
npm install

# Build the extension
npm run build

# Watch for changes during development
npm run watch

# Package the extension
npm run package
```
## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## Support

- **Issues**: [GitHub Issues](https://github.com/sciorex/bridge/issues)
- **Documentation**: [Sciorex Documentation](https://docs.sciorex.com)
- **Website**: [sciorex.com](https://sciorex.com)
- **Twitter**: [@sciorex](https://twitter.com/sciorex)
- **Discord**: [discord.gg/zSjPjA5j](https://discord.gg/zSjPjA5j)

## Changelog

See [CHANGELOG.md](CHANGELOG.md) for a list of changes.