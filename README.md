<p align="center">
  <img src="resources/icon.png" alt="Sciorex Bridge Logo" width="120" />
</p>

<h1 align="center">Sciorex Bridge</h1>

<p align="center">
  VS Code extension for seamless integration with <a href="https://sciorex.com">Sciorex</a>
</p>

<p align="center">
  <a href="https://github.com/sciorex/bridge"><img src="https://img.shields.io/badge/version-0.1.0-blue.svg" alt="Version"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green.svg" alt="License"></a>
  <a href="https://code.visualstudio.com/"><img src="https://img.shields.io/badge/VS%20Code-1.85.0+-blue.svg" alt="VS Code"></a>
</p>

<p align="center">
  <a href="https://sciorex.com">Website</a> •
  <a href="https://docs.sciorex.com">Documentation</a> •
  <a href="https://github.com/sciorex/bridge/issues">Report Issue</a>
</p>

---

A Visual Studio Code extension that provides seamless integration between VS Code and the Sciorex desktop application. The extension creates a local HTTP bridge server that allows Sciorex to programmatically control VS Code, enabling features like file navigation, editor control, and workspace synchronization.

## Features

- **HTTP Bridge Server**: Lightweight local server that exposes VS Code functionality via REST API
- **File Navigation**: Open files from Sciorex with precise line and column positioning
- **Explorer Integration**: Reveal files in VS Code's file explorer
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

### Security

- The server **only** binds to `127.0.0.1` (localhost), making it inaccessible from the network
- CORS headers are configured to allow only local origins
- No authentication is required since the server is local-only
- All file operations respect VS Code's workspace permissions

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

## Changelog

See [CHANGELOG.md](CHANGELOG.md) for a list of changes.