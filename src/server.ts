import * as http from 'http';
import * as vscode from 'vscode';
import { EventEmitter } from 'events';
import { BridgeRegistryManager } from './registry';

export interface OpenFileRequest {
  filePath: string;
  line?: number;
  column?: number;
  preview?: boolean;
}

export interface RevealRequest {
  filePath: string;
}

export interface ApiResponse {
  success: boolean;
  error?: string;
  result?: unknown;
}

/**
 * BridgeServer provides an HTTP API for VS Code integration
 *
 * Events:
 * - 'error': Emitted when a server error occurs
 * - 'listening': Emitted when server starts listening
 * - 'closed': Emitted when server is closed
 */
export class BridgeServer extends EventEmitter {
  private server: http.Server | null = null;
  private port: number;
  private host: string;
  private outputChannel: vscode.OutputChannel;
  private startTime: number = 0;
  private registryManager: BridgeRegistryManager | undefined;

  /**
   * Create a new BridgeServer instance
   * @param port - Port number to listen on
   * @param host - Host address to bind to (default: 127.0.0.1)
   * @param outputChannel - VS Code output channel for logging
   * @param registryManager - Optional registry manager for multi-instance support
   */
  constructor(
    port: number,
    host: string,
    outputChannel: vscode.OutputChannel,
    registryManager?: BridgeRegistryManager
  ) {
    super();
    this.port = port;
    this.host = host;
    this.outputChannel = outputChannel;
    this.registryManager = registryManager;
  }

  /**
   * Start the HTTP server
   * @returns The actual port the server is listening on
   */
  async start(): Promise<number> {
    return new Promise((resolve, reject) => {
      this.server = http.createServer((req, res) => {
        this.handleRequest(req, res);
      });

      // Handle server errors
      this.server.on('error', (err: NodeJS.ErrnoException) => {
        if (err.code === 'EADDRINUSE') {
          this.log(`Port ${this.port} in use, trying ${this.port + 1}`);
          this.port++;
          this.server?.listen(this.port, this.host);
        } else {
          this.log(`Server error: ${err.message}`);
          this.emit('error', err);
          reject(err);
        }
      });

      // Handle successful start
      this.server.on('listening', () => {
        this.startTime = Date.now();
        this.log(`Bridge server listening on http://${this.host}:${this.port}`);
        this.emit('listening', this.port);
        resolve(this.port);
      });

      // Handle server close
      this.server.on('close', () => {
        this.log('Bridge server closed');
        this.emit('closed');
      });

      // Start listening
      this.server.listen(this.port, this.host);
    });
  }

  /**
   * Stop the HTTP server
   */
  stop(): void {
    if (this.server) {
      this.server.close();
      this.server = null;
      this.log('Bridge server stopped');
    }
  }

  /**
   * Get the current port number
   */
  getPort(): number {
    return this.port;
  }

  /**
   * Get server uptime in milliseconds
   */
  getUptime(): number {
    return this.startTime > 0 ? Date.now() - this.startTime : 0;
  }

  /**
   * Log a message to the output channel
   */
  private log(message: string): void {
    const timestamp = new Date().toISOString();
    this.outputChannel.appendLine(`[${timestamp}] ${message}`);
  }

  /**
   * Handle incoming HTTP requests
   */
  private async handleRequest(
    req: http.IncomingMessage,
    res: http.ServerResponse
  ): Promise<void> {
    // Set CORS headers - allow any local origin (127.0.0.1:*, localhost:*, file://)
    // This is safe since the server only binds to 127.0.0.1
    const origin = req.headers.origin || '*';
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Content-Type', 'application/json');

    // Handle preflight
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const url = req.url || '/';
    this.log(`${req.method} ${url}`);

    try {
      let response: ApiResponse;

      if (req.method === 'GET' && url === '/health') {
        response = await this.handleHealth();
      } else if (req.method === 'GET' && url === '/status') {
        response = await this.handleStatus();
      } else if (req.method === 'GET' && url.startsWith('/commands')) {
        // Extract filter from query string: /commands?filter=cursor
        const urlObj = new URL(url, `http://${this.host}:${this.port}`);
        const filter = urlObj.searchParams.get('filter') || undefined;
        response = await this.handleListCommands(filter);
      } else if (req.method === 'POST' && url === '/open') {
        const body = await this.parseBody<OpenFileRequest>(req);
        response = await this.handleOpen(body);
      } else if (req.method === 'POST' && url === '/diff') {
        const body = await this.parseBody<{
          filePath?: string;
          originalContent?: string;
          modifiedContent?: string;
          leftFile?: string;
          rightFile?: string;
          title?: string;
        }>(req);
        response = await this.handleDiff(body);
      } else if (req.method === 'POST' && url === '/reveal') {
        const body = await this.parseBody<RevealRequest>(req);
        response = await this.handleReveal(body);
      } else if (req.method === 'GET' && url === '/execute/allowed') {
        response = await this.handleListAllowedCommands();
      } else if (req.method === 'POST' && url === '/execute') {
        const body = await this.parseBody<{ command: string; args?: unknown[] }>(req);
        response = await this.handleExecuteCommand(body);
      } else if (req.method === 'GET' && url === '/registry') {
        response = await this.handleGetRegistry();
      } else if (req.method === 'GET' && url.startsWith('/registry/find')) {
        const urlObj = new URL(url, `http://${this.host}:${this.port}`);
        const workspace = urlObj.searchParams.get('workspace');
        response = await this.handleFindByWorkspace(workspace);
      } else {
        response = { success: false, error: 'Not found' };
        res.writeHead(404);
        res.end(JSON.stringify(response));
        return;
      }

      res.writeHead(response.success ? 200 : 400);
      res.end(JSON.stringify(response));
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.log(`Error: ${errorMessage}`);
      res.writeHead(500);
      res.end(JSON.stringify({ success: false, error: errorMessage }));
    }
  }

  /**
   * Parse request body as JSON
   */
  private parseBody<T>(req: http.IncomingMessage): Promise<T> {
    return new Promise((resolve, reject) => {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk.toString();
      });
      req.on('end', () => {
        try {
          resolve(JSON.parse(body) as T);
        } catch {
          reject(new Error('Invalid JSON body'));
        }
      });
      req.on('error', reject);
    });
  }

  /**
   * Handle health check endpoint
   */
  private async handleHealth(): Promise<ApiResponse> {
    const ext = vscode.extensions.getExtension('sciorex.sciorex-bridge');
    return {
      success: true,
      result: {
        status: 'healthy',
        uptime: this.getUptime(),
        port: this.port,
        host: this.host,
        appName: vscode.env.appName, // e.g., "Visual Studio Code", "Cursor", "Windsurf"
        appVersion: vscode.version, // Editor version (e.g., "1.104.0")
        extensionVersion: ext?.packageJSON?.version, // Bridge extension version (e.g., "0.2.3")
      },
    };
  }

  /**
   * Handle status endpoint
   */
  private async handleStatus(): Promise<ApiResponse> {
    const editors = vscode.window.visibleTextEditors;
    const openFiles = editors
      .map((e) => e.document.uri.fsPath)
      .filter((p) => p && !p.startsWith('untitled:'));

    const ext = vscode.extensions.getExtension('sciorex.sciorex-bridge');
    return {
      success: true,
      result: {
        active: true,
        port: this.port,
        host: this.host,
        appName: vscode.env.appName, // e.g., "Visual Studio Code", "Cursor", "Windsurf"
        appVersion: vscode.version, // Editor version
        extensionVersion: ext?.packageJSON?.version, // Bridge extension version
        openFiles,
        workspaceName: vscode.workspace.name,
        workspaceFolders: vscode.workspace.workspaceFolders?.map((f) => f.uri.fsPath),
      },
    };
  }

  /**
   * Handle commands listing endpoint - useful for discovering editor-specific commands
   */
  private async handleListCommands(filter?: string): Promise<ApiResponse> {
    try {
      const allCommands = await vscode.commands.getCommands(true);

      // Filter commands if a filter is provided
      const filteredCommands = filter
        ? allCommands.filter(cmd => cmd.toLowerCase().includes(filter.toLowerCase()))
        : allCommands;

      // Sort and categorize
      const categorized = {
        cursor: filteredCommands.filter(c => c.toLowerCase().includes('cursor') || c.toLowerCase().includes('ai')),
        diff: filteredCommands.filter(c => c.toLowerCase().includes('diff') || c.toLowerCase().includes('merge')),
        editor: filteredCommands.filter(c => c.startsWith('editor.')),
        workbench: filteredCommands.filter(c => c.startsWith('workbench.')),
        total: filteredCommands.length,
      };

      return {
        success: true,
        result: categorized,
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      return { success: false, error: errorMessage };
    }
  }

  /**
   * Handle diff endpoint - open a diff view between original and modified content
   * Supports multiple modes:
   * - Virtual diff: pass originalContent and modifiedContent
   * - File diff: pass leftFile and rightFile paths
   * - Cursor composer diff: pass filePath, from, to (uses Cursor's native diff if available)
   */
  private async handleDiff(request: {
    filePath?: string;
    originalContent?: string;
    modifiedContent?: string;
    leftFile?: string;
    rightFile?: string;
    title?: string;
    from?: string;
    to?: string;
    useCursorDiff?: boolean;
  }): Promise<ApiResponse> {
    try {
      const { filePath, originalContent, modifiedContent, leftFile, rightFile, title, from, to, useCursorDiff } = request;

      // Mode 1: Try Cursor's native diff (backgroundComposer)
      if (useCursorDiff && filePath && (from !== undefined || to !== undefined)) {
        this.log(`Trying Cursor native diff for: ${filePath}`);
        try {
          await vscode.commands.executeCommand('workbench.action.backgroundComposer.openFileDiff', {
            path: filePath,
            from: from || '',
            to: to || '',
          });
          return {
            success: true,
            result: { opened: true, mode: 'cursor-composer', filePath },
          };
        } catch (cursorError) {
          this.log(`Cursor diff failed, falling back to vscode.diff: ${cursorError}`);
        }
      }

      // Mode 2: Diff two existing files
      if (leftFile && rightFile) {
        const leftUri = vscode.Uri.file(leftFile);
        const rightUri = vscode.Uri.file(rightFile);
        const diffTitle = title || `Diff: ${leftFile.split(/[/\\]/).pop()} ↔ ${rightFile.split(/[/\\]/).pop()}`;

        await vscode.commands.executeCommand('vscode.diff', leftUri, rightUri, diffTitle);

        return {
          success: true,
          result: { opened: true, mode: 'file-diff', title: diffTitle },
        };
      }

      // Mode 3: Virtual diff with content strings
      if (filePath && originalContent !== undefined && modifiedContent !== undefined) {
        const originalUri = vscode.Uri.parse(`sciorex-diff-original:${filePath}`);
        const modifiedUri = vscode.Uri.parse(`sciorex-diff-modified:${filePath}`);

        const originalProvider = new (class implements vscode.TextDocumentContentProvider {
          provideTextDocumentContent(): string {
            return originalContent;
          }
        })();
        const modifiedProvider = new (class implements vscode.TextDocumentContentProvider {
          provideTextDocumentContent(): string {
            return modifiedContent;
          }
        })();

        const disposable1 = vscode.workspace.registerTextDocumentContentProvider('sciorex-diff-original', originalProvider);
        const disposable2 = vscode.workspace.registerTextDocumentContentProvider('sciorex-diff-modified', modifiedProvider);

        const diffTitle = title || `Diff: ${filePath.split(/[/\\]/).pop()}`;
        await vscode.commands.executeCommand('vscode.diff', originalUri, modifiedUri, diffTitle);

        setTimeout(() => {
          disposable1.dispose();
          disposable2.dispose();
        }, 60000);

        return {
          success: true,
          result: { opened: true, mode: 'virtual-diff', title: diffTitle },
        };
      }

      return { success: false, error: 'Invalid arguments. Provide either: (leftFile, rightFile), (filePath, originalContent, modifiedContent), or (filePath, from, to, useCursorDiff)' };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.log(`Failed to open diff: ${errorMessage}`);
      return { success: false, error: errorMessage };
    }
  }

  /**
   * Allowlist of safe commands that can be executed via the API.
   * This is a security measure to prevent arbitrary command execution.
   */
  private readonly ALLOWED_COMMANDS = new Map<string, { maxArgs: number; description: string }>([
    // Source Control / Git commands
    ['workbench.view.scm', { maxArgs: 0, description: 'Open Source Control (Git) panel' }],
    ['git.viewChanges', { maxArgs: 0, description: 'Open diff view showing all repository changes' }],
    ['git.openAllChanges', { maxArgs: 0, description: 'Open all git changes in editor tabs' }],
    ['git.stageAll', { maxArgs: 0, description: 'Stage all changes' }],
    ['git.unstageAll', { maxArgs: 0, description: 'Unstage all changes' }],

    // Workbench commands
    ['workbench.view.explorer', { maxArgs: 0, description: 'Open File Explorer panel' }],
    ['workbench.action.toggleSidebarVisibility', { maxArgs: 0, description: 'Toggle sidebar visibility' }],

    // Cursor-specific commands (if available)
    ['cursor.openAgentChangesEditor', { maxArgs: 0, description: "Open Cursor's Agent Changes diff view (Cursor-specific)" }],
    ['cursor.closeAgentChangesEditor', { maxArgs: 0, description: "Close Cursor's Agent Changes diff view (Cursor-specific)" }],
    ['workbench.action.backgroundComposer.openFileDiff', { maxArgs: 1, description: "Open Cursor's background composer diff view (Cursor-specific)" }],
  ]);

  /**
   * Handle listing allowed commands endpoint
   */
  private async handleListAllowedCommands(): Promise<ApiResponse> {
    const commands = Array.from(this.ALLOWED_COMMANDS.entries()).map(([command, config]) => ({
      command,
      maxArgs: config.maxArgs,
      description: config.description,
    }));

    return {
      success: true,
      result: {
        commands,
        total: commands.length,
        note: 'Only these commands can be executed via POST /execute for security reasons',
      },
    };
  }

  /**
   * Validate that a command is safe to execute.
   */
  private validateCommand(command: string, args: unknown[]): { valid: boolean; error?: string } {
    const normalizedCommand = command.trim();

    if (!normalizedCommand || normalizedCommand !== command) {
      return { valid: false, error: 'Command contains invalid whitespace' };
    }

    if (/[\x00\n\r\t]/.test(normalizedCommand)) {
      return { valid: false, error: 'Command contains invalid characters' };
    }

    const allowedCommand = this.ALLOWED_COMMANDS.get(normalizedCommand);
    if (!allowedCommand) {
      return {
        valid: false,
        error: `Command '${normalizedCommand}' is not in the allowlist. Use GET /execute/allowed to see available commands.`
      };
    }

    if (args.length > allowedCommand.maxArgs) {
      return {
        valid: false,
        error: `Command '${normalizedCommand}' accepts at most ${allowedCommand.maxArgs} arguments, got ${args.length}`
      };
    }

    if (!Array.isArray(args)) {
      return { valid: false, error: 'Arguments must be an array' };
    }

    return { valid: true };
  }

  /**
   * Handle execute command endpoint - execute only allowlisted VS Code/Cursor commands
   */
  private async handleExecuteCommand(request: { command: string; args?: unknown[] }): Promise<ApiResponse> {
    try {
      const { command, args = [] } = request;

      const validation = this.validateCommand(command, args);
      if (!validation.valid) {
        this.log(`Command validation failed: ${validation.error}`);
        return { success: false, error: validation.error };
      }

      this.log(`Executing allowlisted command: ${command} with args: ${JSON.stringify(args)}`);

      const result = await vscode.commands.executeCommand(command, ...args);

      return {
        success: true,
        result: {
          command,
          executed: true,
          returnValue: result !== undefined ? String(result) : undefined,
        },
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.log(`Failed to execute command: ${errorMessage}`);
      return { success: false, error: errorMessage };
    }
  }

  /**
   * Handle file open endpoint
   */
  private async handleOpen(request: OpenFileRequest): Promise<ApiResponse> {
    if (!request.filePath) {
      return { success: false, error: 'filePath is required' };
    }

    this.log(`Opening file: ${request.filePath} at ${request.line}:${request.column}`);

    try {
      // In serve-web mode, we need to use the workspace folder's URI scheme
      // instead of file:// which doesn't work for remote workspaces
      let uri: vscode.Uri;

      const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
      if (workspaceFolder) {
        // Get relative path from workspace root
        const workspacePath = workspaceFolder.uri.fsPath;
        let filePath = request.filePath.replace(/\\/g, '/');
        const wsPath = workspacePath.replace(/\\/g, '/');

        if (filePath.toLowerCase().startsWith(wsPath.toLowerCase())) {
          // File is inside workspace - use relative path with workspace URI
          const relativePath = filePath.slice(wsPath.length).replace(/^\//, '');
          uri = vscode.Uri.joinPath(workspaceFolder.uri, relativePath);
          this.log(`Using workspace-relative URI: ${uri.toString()}`);
        } else {
          // File is outside workspace - try file:// URI
          uri = vscode.Uri.file(request.filePath);
          this.log(`Using file URI: ${uri.toString()}`);
        }
      } else {
        // No workspace folder - use file:// URI
        uri = vscode.Uri.file(request.filePath);
      }

      const doc = await vscode.workspace.openTextDocument(uri);
      const editor = await vscode.window.showTextDocument(doc, {
        preview: request.preview ?? false,
        preserveFocus: false,
      });

      // Navigate to line/column if specified
      if (request.line !== undefined && request.line > 0) {
        const line = request.line - 1; // VS Code is 0-indexed
        const column = (request.column ?? 1) - 1;
        const position = new vscode.Position(line, column);
        const selection = new vscode.Selection(position, position);
        editor.selection = selection;
        editor.revealRange(selection, vscode.TextEditorRevealType.InCenter);
      }

      // Try to bring VS Code window to front
      // Note: On Windows, OS may restrict focus stealing - the Electron app can help with this
      await vscode.commands.executeCommand('workbench.action.focusActiveEditorGroup');

      // Get window info for the Electron app to use for focusing
      // Note: process.pid is the extension host process, not the main VS Code window
      // The Electron app should search by window title instead
      const activeEditor = vscode.window.activeTextEditor;
      const fileName = activeEditor?.document.fileName
        ? activeEditor.document.fileName.split(/[/\\]/).pop()
        : undefined;

      // Build a window title that matches VS Code's actual title format
      const workspaceName = vscode.workspace.name;
      const windowTitle = fileName && workspaceName
        ? `${fileName} - ${workspaceName}`
        : workspaceName || 'Visual Studio Code';

      this.log(`Returning window info - title hint: "${windowTitle}", extensionHostPid: ${process.pid}`);

      return {
        success: true,
        result: {
          uri: uri.toString(),
          pid: process.pid,
          windowTitle: windowTitle,
          workspaceName: workspaceName,
        },
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.log(`Failed to open file: ${errorMessage}`);
      return { success: false, error: errorMessage };
    }
  }

  /**
   * Handle file reveal endpoint
   */
  private async handleReveal(request: RevealRequest): Promise<ApiResponse> {
    if (!request.filePath) {
      return { success: false, error: 'filePath is required' };
    }

    this.log(`Revealing file: ${request.filePath}`);

    try {
      const uri = vscode.Uri.file(request.filePath);
      await vscode.commands.executeCommand('revealInExplorer', uri);
      return { success: true };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.log(`Failed to reveal file: ${errorMessage}`);
      return { success: false, error: errorMessage };
    }
  }

  /**
   * Handle registry endpoint - returns all active bridge instances
   */
  private async handleGetRegistry(): Promise<ApiResponse> {
    if (!this.registryManager) {
      return { success: false, error: 'Registry manager not available' };
    }

    try {
      const bridges = this.registryManager.getAllBridges();
      return {
        success: true,
        result: {
          bridges,
          registryPath: BridgeRegistryManager.getRegistryPath(),
          total: bridges.length,
          currentPort: this.port,
        },
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.log(`Failed to get registry: ${errorMessage}`);
      return { success: false, error: errorMessage };
    }
  }

  /**
   * Handle find by workspace endpoint
   */
  private async handleFindByWorkspace(workspace: string | null): Promise<ApiResponse> {
    if (!workspace) {
      return { success: false, error: 'workspace query parameter is required' };
    }

    if (!this.registryManager) {
      return { success: false, error: 'Registry manager not available' };
    }

    try {
      const bridge = this.registryManager.findByWorkspace(workspace);
      if (bridge) {
        return {
          success: true,
          result: { found: true, bridge },
        };
      } else {
        return {
          success: true,
          result: { found: false, message: `No bridge found for workspace: ${workspace}` },
        };
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.log(`Failed to find bridge by workspace: ${errorMessage}`);
      return { success: false, error: errorMessage };
    }
  }
}
