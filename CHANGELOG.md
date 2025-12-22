# Changelog

All notable changes to the Sciorex Bridge extension will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Planned Features
- VS Code Marketplace publication
- Workspace settings sync with Sciorex
- Enhanced error reporting and diagnostics
- Performance metrics and monitoring
- Configuration import/export
- Remote workspace support (SSH, WSL, Containers)

## [0.2.3] - 2025-12-22

### Added
- **App Info in Registry**: Bridge entries now include app metadata
  - `appName`: Name of the editor (VS Code, Cursor, etc.)
  - `appVersion`: Version of the editor
  - `extensionVersion`: Version of the Sciorex Bridge extension
- App info exposed in `/health` and `/status` endpoints
- Enables detection of which editor is running each bridge instance

## [0.2.2] - 2025-12-20

### Added
- **Port Inheritance**: Secondary bridges automatically claim the default port (31415) when it becomes available
  - Periodic health checks every 15 seconds detect when primary bridge dies
  - Seamless migration with automatic registry update
  - Notification when a bridge claims the primary port
- Build step now included in `npm run package` script

## [0.2.1] - 2025-12-20

### Fixed
- Minor stability improvements for multi-instance support

## [0.2.0] - 2025-12-20

### Added
- **Multi-Instance Support**: Run multiple VS Code/Cursor windows with automatic port assignment
  - Shared registry file at `~/.sciorex/bridges.json` tracks all active instances
  - `GET /registry` endpoint lists all active bridge instances
  - `GET /registry/find?workspace=path` finds bridge by workspace path
  - Automatic cleanup on extension deactivate, process signals, and crashes
  - Stale entry detection removes dead PIDs on startup
- **Command Discovery**: `GET /commands` endpoint to list available VS Code commands
  - Optional filtering via query parameter: `/commands?filter=cursor`
  - Returns categorized commands (cursor, diff, editor, workbench)
- **Secure Command Execution**: Execute allowlisted VS Code commands via API
  - `GET /execute/allowed` lists commands that can be executed
  - `POST /execute` executes allowlisted commands with validation
  - Strict allowlist with argument validation and input sanitization
- **Diff View Endpoint**: `POST /diff` with multiple modes
  - Virtual diff: compare content strings
  - File diff: compare two files
  - Cursor composer diff: use Cursor's native diff view
- **Improved Window Focusing**: Enhanced `/open` response with accurate window title
  - Returns filename and workspace name for better window identification

### Changed
- Updated `.vscodeignore` to sync with `.gitignore` patterns

## [0.1.0] - 2025-12-17

### Added
- Initial release of Sciorex Bridge extension
- HTTP bridge server for VS Code integration with Sciorex desktop app
- File navigation API - open files with line/column positioning
- Explorer integration - reveal files in VS Code's file explorer
- Status API - query VS Code state and open files
- Health check endpoint for server monitoring
- Auto-restart functionality with configurable retry logic
- Status bar item showing connection status
- Comprehensive configuration settings:
  - Configurable server port and host
  - Auto-restart settings (enable/disable, max attempts, delay)
  - Notification preferences
- Commands:
  - Restart bridge server
  - Show server status and configuration
  - Copy server port to clipboard
- Output channel for detailed logging
- Automatic port fallback when configured port is unavailable
- CORS support for local origins
- Workspace-aware file URI resolution
- Security: localhost-only binding for maximum security

### Security
- Server only binds to 127.0.0.1 (localhost) to prevent network access
- CORS headers configured for local origins only
- All file operations respect VS Code workspace permissions
