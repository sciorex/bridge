# Contributing to Sciorex Bridge

Thank you for your interest in contributing to Sciorex Bridge! This document provides guidelines and instructions for contributing.

## Code of Conduct

This project follows a Code of Conduct. By participating, you are expected to uphold this code. Please be respectful and professional in all interactions.

## How to Contribute

### Reporting Bugs

Before creating bug reports, please check existing issues to avoid duplicates. When creating a bug report, include:

- **Clear title and description**
- **Steps to reproduce** the issue
- **Expected behavior** vs actual behavior
- **VS Code version** and OS information
- **Extension version**
- **Relevant logs** from the Output panel (Sciorex Bridge)

### Suggesting Enhancements

Enhancement suggestions are tracked as GitHub issues. When creating an enhancement suggestion, include:

- **Clear title and description**
- **Use case** - why this enhancement would be useful
- **Proposed solution** if you have one
- **Alternative solutions** you've considered

### Pull Requests

1. **Fork the repository** and create your branch from `main`
2. **Make your changes** following the coding standards below
3. **Add tests** if applicable
4. **Update documentation** (README, CHANGELOG, etc.)
5. **Ensure the build passes** (`npm run build`)
6. **Submit a pull request**

#### Pull Request Guidelines

- Use a clear and descriptive title
- Reference related issues in the description
- Include screenshots/GIFs for UI changes
- Follow the existing code style
- Add JSDoc comments for new functions
- Update CHANGELOG.md with your changes

## Development Setup

### Prerequisites

- Node.js 16+
- npm or yarn
- VS Code 1.85.0+

### Setup Steps

```bash
# Clone your fork
git clone https://github.com/YOUR_USERNAME/bridge.git
cd bridge

# Install dependencies
npm install

# Build the extension
npm run build

# Watch for changes during development
npm run watch
```

### Testing Your Changes

1. **Open in VS Code**
   ```bash
   code .
   ```

2. **Press F5** to launch Extension Development Host

3. **Test your changes** in the new VS Code window

4. **Check the Output panel** (View > Output > Sciorex Bridge) for logs

5. **Test the HTTP API** using curl or Postman:
   ```bash
   # Health check
   curl http://127.0.0.1:31415/health

   # Status
   curl http://127.0.0.1:31415/status

   # Open file
   curl -X POST http://127.0.0.1:31415/open \
     -H "Content-Type: application/json" \
     -d '{"filePath": "/path/to/file.ts", "line": 10}'
   ```

### Building the Extension

```bash
# Build
npm run build

# Package as VSIX
npm run package
```

## Coding Standards

### TypeScript

- Use **TypeScript** with strict mode enabled
- Follow existing code style (2 spaces, single quotes)
- Use **async/await** instead of callbacks
- Add **JSDoc comments** for public APIs
- Use **meaningful variable names**
- Keep functions **small and focused**

### Example

```typescript
/**
 * Open a file in VS Code at a specific line and column
 * @param filePath - Absolute path to the file
 * @param line - Line number (1-indexed)
 * @param column - Column number (1-indexed, optional)
 * @returns Promise that resolves when file is opened
 */
async function openFile(
  filePath: string,
  line?: number,
  column?: number
): Promise<void> {
  const uri = vscode.Uri.file(filePath);
  const doc = await vscode.workspace.openTextDocument(uri);
  const editor = await vscode.window.showTextDocument(doc);

  if (line !== undefined && line > 0) {
    const position = new vscode.Position(line - 1, (column ?? 1) - 1);
    editor.selection = new vscode.Selection(position, position);
    editor.revealRange(editor.selection, vscode.TextEditorRevealType.InCenter);
  }
}
```

### Commit Messages

Follow conventional commits format:

- `feat:` New feature
- `fix:` Bug fix
- `docs:` Documentation changes
- `style:` Code style changes (formatting, etc.)
- `refactor:` Code refactoring
- `test:` Adding or updating tests
- `chore:` Maintenance tasks

Examples:
- `feat: add health check endpoint`
- `fix: resolve port binding issue on Windows`
- `docs: update API documentation`

## Architecture

### Extension Lifecycle

1. **Activation** (`onStartupFinished`)
   - Create output channel
   - Create status bar item
   - Start bridge server
   - Register commands
   - Watch for config changes

2. **Runtime**
   - Server handles HTTP requests
   - Commands execute VS Code operations
   - Status bar shows connection status
   - Auto-restart on crashes (if enabled)

3. **Deactivation**
   - Stop server
   - Clean up resources

### HTTP Bridge Server

The server provides a REST API:

- `GET /health` - Health check
- `GET /status` - Current status and open files
- `POST /open` - Open file at line/column
- `POST /reveal` - Reveal file in explorer

Security:
- Binds to `127.0.0.1` only (localhost)
- CORS configured for local origins
- No authentication needed (local-only)

## Questions?

If you have questions:

1. Check existing issues and documentation
2. Create a new issue with the "question" label
3. Be specific and provide context

## License

By contributing, you agree that your contributions will be licensed under the MIT License.
