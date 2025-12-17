import * as http from 'http';
import * as vscode from 'vscode';
import { EventEmitter } from 'events';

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

  /**
   * Create a new BridgeServer instance
   * @param port - Port number to listen on
   * @param host - Host address to bind to (default: 127.0.0.1)
   * @param outputChannel - VS Code output channel for logging
   */
  constructor(port: number, host: string, outputChannel: vscode.OutputChannel) {
    super();
    this.port = port;
    this.host = host;
    this.outputChannel = outputChannel;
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
      } else if (req.method === 'POST' && url === '/open') {
        const body = await this.parseBody<OpenFileRequest>(req);
        response = await this.handleOpen(body);
      } else if (req.method === 'POST' && url === '/reveal') {
        const body = await this.parseBody<RevealRequest>(req);
        response = await this.handleReveal(body);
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
    return {
      success: true,
      result: {
        status: 'healthy',
        uptime: this.getUptime(),
        port: this.port,
        host: this.host,
        version: vscode.version,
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

    return {
      success: true,
      result: {
        active: true,
        port: this.port,
        host: this.host,
        openFiles,
        workspaceName: vscode.workspace.name,
        workspaceFolders: vscode.workspace.workspaceFolders?.map((f) => f.uri.fsPath),
      },
    };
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

      return {
        success: true,
        result: {
          uri: uri.toString(),
          pid: process.pid,
          windowTitle: vscode.workspace.name || 'Visual Studio Code',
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
}
