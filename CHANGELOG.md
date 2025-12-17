# Changelog

All notable changes to the Sciorex Bridge extension will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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

## [Unreleased]

### Planned Features
- VS Code Marketplace publication
- Workspace settings sync with Sciorex
- Multi-folder workspace support
- Enhanced error reporting and diagnostics
- Performance metrics and monitoring
- Configuration import/export
- Remote workspace support (SSH, WSL, Containers)
