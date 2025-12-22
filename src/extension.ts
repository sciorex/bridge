import * as vscode from 'vscode';
import * as http from 'http';
import { BridgeServer } from './server';
import { BridgeRegistryManager } from './registry';

let bridgeServer: BridgeServer | undefined;
let outputChannel: vscode.OutputChannel;
let statusBarItem: vscode.StatusBarItem;
let restartAttempts = 0;
let restartTimeout: NodeJS.Timeout | undefined;
let registryManager: BridgeRegistryManager | undefined;
let portInheritanceInterval: NodeJS.Timeout | undefined;

const DEFAULT_BRIDGE_PORT = 31415;
const PORT_CHECK_INTERVAL_MS = 15000; // Check every 15 seconds

/**
 * Get app information for registry
 */
function getAppInfo(): { appName: string; appVersion: string; extensionVersion: string | undefined } {
  const ext = vscode.extensions.getExtension('sciorex.sciorex-bridge');
  return {
    appName: vscode.env.appName,
    appVersion: vscode.version,
    extensionVersion: ext?.packageJSON?.version,
  };
}

/**
 * Configuration interface for Sciorex Bridge settings
 */
interface BridgeConfig {
  port: number;
  host: string;
  autoRestart: boolean;
  maxRestartAttempts: number;
  restartDelay: number;
  showNotifications: boolean;
}

/**
 * Get current configuration from VS Code settings
 */
function getConfig(): BridgeConfig {
  const config = vscode.workspace.getConfiguration('sciorexBridge');
  return {
    port: config.get<number>('port') ?? 31415,
    host: config.get<string>('host') ?? '127.0.0.1',
    autoRestart: config.get<boolean>('autoRestart') ?? true,
    maxRestartAttempts: config.get<number>('maxRestartAttempts') ?? 3,
    restartDelay: config.get<number>('restartDelay') ?? 1000,
    showNotifications: config.get<boolean>('showNotifications') ?? true,
  };
}

/**
 * Show notification if enabled in settings
 */
function showNotification(
  message: string,
  type: 'info' | 'warning' | 'error' = 'info'
): void {
  const config = getConfig();
  if (!config.showNotifications) {
    return;
  }

  switch (type) {
    case 'info':
      vscode.window.showInformationMessage(message);
      break;
    case 'warning':
      vscode.window.showWarningMessage(message);
      break;
    case 'error':
      vscode.window.showErrorMessage(message);
      break;
  }
}

/**
 * Update status bar item
 */
function updateStatusBar(status: 'connected' | 'disconnected' | 'restarting'): void {
  if (!statusBarItem) {
    return;
  }

  const port = bridgeServer?.getPort();
  switch (status) {
    case 'connected':
      statusBarItem.text = `$(radio-tower) Sciorex: ${port}`;
      statusBarItem.tooltip = `Sciorex Bridge connected on port ${port}\nClick for options`;
      statusBarItem.backgroundColor = undefined;
      break;
    case 'restarting':
      statusBarItem.text = `$(sync~spin) Sciorex: Restarting...`;
      statusBarItem.tooltip = 'Sciorex Bridge is restarting';
      statusBarItem.backgroundColor = new vscode.ThemeColor(
        'statusBarItem.warningBackground'
      );
      break;
    case 'disconnected':
      statusBarItem.text = `$(debug-disconnect) Sciorex: Disconnected`;
      statusBarItem.tooltip = 'Sciorex Bridge disconnected\nClick to restart';
      statusBarItem.backgroundColor = new vscode.ThemeColor(
        'statusBarItem.errorBackground'
      );
      break;
  }
  statusBarItem.show();
}

/**
 * Start the bridge server with current configuration
 */
async function startServer(): Promise<void> {
  const config = getConfig();
  outputChannel.appendLine('[Sciorex Bridge] Starting server...');

  try {
    // Initialize registry manager if not already done
    if (!registryManager) {
      registryManager = new BridgeRegistryManager();
    }

    bridgeServer = new BridgeServer(config.port, config.host, outputChannel, registryManager);

    // Set up crash/error handler
    bridgeServer.on('error', (error) => {
      handleServerError(error);
    });

    const actualPort = await bridgeServer.start();
    restartAttempts = 0; // Reset restart counter on successful start

    // Register in the shared registry
    const workspaceFolders = vscode.workspace.workspaceFolders?.map((f) => f.uri.fsPath) || [];
    const appInfo = getAppInfo();
    registryManager.register(
      actualPort,
      config.host,
      vscode.workspace.name,
      workspaceFolders,
      appInfo.appName,
      appInfo.appVersion,
      appInfo.extensionVersion
    );

    outputChannel.appendLine(`[Sciorex Bridge] Server started on port ${actualPort} (${appInfo.appName})`);
    outputChannel.appendLine(`[Sciorex Bridge] Registered in shared registry`);
    updateStatusBar('connected');

    // Start port inheritance checker if not on default port
    if (actualPort !== DEFAULT_BRIDGE_PORT) {
      startPortInheritanceChecker();
    }

    showNotification(`Sciorex Bridge active on port ${actualPort}`);
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    outputChannel.appendLine(`[Sciorex Bridge] Failed to start server: ${errorMessage}`);
    updateStatusBar('disconnected');
    showNotification(`Sciorex Bridge failed to start: ${errorMessage}`, 'error');
  }
}

/**
 * Stop the bridge server
 */
function stopServer(): void {
  if (restartTimeout) {
    clearTimeout(restartTimeout);
    restartTimeout = undefined;
  }

  // Stop port inheritance checker
  stopPortInheritanceChecker();

  // Unregister from the shared registry first
  if (registryManager) {
    registryManager.unregister();
    outputChannel.appendLine('[Sciorex Bridge] Unregistered from shared registry');
  }

  if (bridgeServer) {
    bridgeServer.stop();
    bridgeServer = undefined;
    outputChannel.appendLine('[Sciorex Bridge] Server stopped');
    updateStatusBar('disconnected');
  }
}

/**
 * Handle server errors and attempt restart if configured
 */
function handleServerError(error: Error): void {
  outputChannel.appendLine(`[Sciorex Bridge] Server error: ${error.message}`);

  const config = getConfig();

  if (!config.autoRestart) {
    outputChannel.appendLine('[Sciorex Bridge] Auto-restart is disabled');
    updateStatusBar('disconnected');
    showNotification('Sciorex Bridge crashed. Auto-restart is disabled.', 'error');
    return;
  }

  if (restartAttempts >= config.maxRestartAttempts) {
    outputChannel.appendLine(
      `[Sciorex Bridge] Max restart attempts (${config.maxRestartAttempts}) reached`
    );
    updateStatusBar('disconnected');
    showNotification(
      `Sciorex Bridge crashed. Max restart attempts exceeded. Use "Restart Server" command to try again.`,
      'error'
    );
    return;
  }

  restartAttempts++;
  updateStatusBar('restarting');
  outputChannel.appendLine(
    `[Sciorex Bridge] Attempting restart ${restartAttempts}/${config.maxRestartAttempts} in ${config.restartDelay}ms...`
  );

  restartTimeout = setTimeout(async () => {
    try {
      stopServer();
      await startServer();
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      outputChannel.appendLine(`[Sciorex Bridge] Restart failed: ${errorMessage}`);
    }
  }, config.restartDelay);
}

/**
 * Restart the bridge server manually
 */
async function restartServer(): Promise<void> {
  outputChannel.appendLine('[Sciorex Bridge] Manual restart requested');
  restartAttempts = 0; // Reset counter for manual restart
  stopServer();
  await startServer();
}

/**
 * Check if the default port is available for inheritance
 * Uses http module since fetch may not be available in VS Code extension host
 */
async function isDefaultPortAvailable(): Promise<boolean> {
  const currentPort = bridgeServer?.getPort();
  if (!currentPort || currentPort === DEFAULT_BRIDGE_PORT) {
    // Already on default port or no server running
    return false;
  }

  return new Promise((resolve) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: DEFAULT_BRIDGE_PORT,
        path: '/health',
        method: 'GET',
        timeout: 500,
      },
      (res) => {
        // Got a response - port is in use by another bridge
        res.resume(); // Consume response to free up memory
        resolve(false);
      }
    );

    req.on('error', () => {
      // Connection failed - port is available
      resolve(true);
    });

    req.on('timeout', () => {
      req.destroy();
      // Timeout likely means port is available or unresponsive
      resolve(true);
    });

    req.end();
  });
}

/**
 * Attempt to migrate to the default port if available
 * This enables "port inheritance" - when the primary bridge dies,
 * a secondary bridge can claim the default port.
 */
async function attemptPortInheritance(): Promise<void> {
  if (!bridgeServer || bridgeServer.getPort() === DEFAULT_BRIDGE_PORT) {
    return;
  }

  try {
    outputChannel.appendLine(`[Sciorex Bridge] Checking if default port ${DEFAULT_BRIDGE_PORT} is available...`);
    const available = await isDefaultPortAvailable();
    outputChannel.appendLine(`[Sciorex Bridge] Default port available: ${available}`);

    if (!available) {
      return;
    }

    const oldPort = bridgeServer.getPort();
    outputChannel.appendLine(
      `[Sciorex Bridge] Default port ${DEFAULT_BRIDGE_PORT} is available, migrating from port ${oldPort}...`
    );

    // Stop current server and unregister
    if (registryManager) {
      registryManager.unregister();
    }
    bridgeServer.stop();
    bridgeServer = undefined;

    // Start on the default port
    const config = getConfig();
    registryManager = registryManager || new BridgeRegistryManager();
    bridgeServer = new BridgeServer(DEFAULT_BRIDGE_PORT, config.host, outputChannel, registryManager);

    bridgeServer.on('error', (error) => {
      handleServerError(error);
    });

    const actualPort = await bridgeServer.start();

    // Register in the shared registry
    const workspaceFolders = vscode.workspace.workspaceFolders?.map((f) => f.uri.fsPath) || [];
    const appInfo = getAppInfo();
    registryManager.register(
      actualPort,
      config.host,
      vscode.workspace.name,
      workspaceFolders,
      appInfo.appName,
      appInfo.appVersion,
      appInfo.extensionVersion
    );

    outputChannel.appendLine(
      `[Sciorex Bridge] Successfully migrated to port ${actualPort} (was ${oldPort}, ${appInfo.appName})`
    );
    updateStatusBar('connected');

    if (actualPort === DEFAULT_BRIDGE_PORT) {
      showNotification(`Sciorex Bridge claimed primary port ${DEFAULT_BRIDGE_PORT}`);
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    outputChannel.appendLine(
      `[Sciorex Bridge] Port inheritance failed: ${errorMessage}`
    );
    // If migration failed, restart on any available port
    await startServer();
  }
}

/**
 * Start the port inheritance checker
 */
function startPortInheritanceChecker(): void {
  if (portInheritanceInterval) {
    return; // Already running
  }

  portInheritanceInterval = setInterval(async () => {
    await attemptPortInheritance();
  }, PORT_CHECK_INTERVAL_MS);

  outputChannel.appendLine('[Sciorex Bridge] Port inheritance checker started');
}

/**
 * Stop the port inheritance checker
 */
function stopPortInheritanceChecker(): void {
  if (portInheritanceInterval) {
    clearInterval(portInheritanceInterval);
    portInheritanceInterval = undefined;
    outputChannel.appendLine('[Sciorex Bridge] Port inheritance checker stopped');
  }
}

/**
 * Show current server status and configuration
 */
function showStatus(): void {
  const config = getConfig();
  const isRunning = bridgeServer !== undefined;
  const port = bridgeServer?.getPort() ?? 'N/A';

  const statusMessage = `
Sciorex Bridge Status
═══════════════════════

Server: ${isRunning ? '✓ Running' : '✗ Stopped'}
Port: ${port}
Host: ${config.host}

Configuration:
• Auto-restart: ${config.autoRestart ? 'Enabled' : 'Disabled'}
• Max restart attempts: ${config.maxRestartAttempts}
• Restart delay: ${config.restartDelay}ms
• Show notifications: ${config.showNotifications ? 'Yes' : 'No'}

Restart attempts: ${restartAttempts}/${config.maxRestartAttempts}
  `.trim();

  vscode.window.showInformationMessage(
    statusMessage,
    { modal: true },
    'Copy Port',
    'Restart Server'
  ).then((action) => {
    if (action === 'Copy Port') {
      copyPortToClipboard();
    } else if (action === 'Restart Server') {
      restartServer();
    }
  });

  outputChannel.appendLine('[Sciorex Bridge] Status displayed');
}

/**
 * Copy current port to clipboard
 */
async function copyPortToClipboard(): Promise<void> {
  const port = bridgeServer?.getPort();
  if (port) {
    await vscode.env.clipboard.writeText(String(port));
    showNotification(`Port ${port} copied to clipboard`);
    outputChannel.appendLine(`[Sciorex Bridge] Port ${port} copied to clipboard`);
  } else {
    showNotification('Server is not running', 'warning');
  }
}

/**
 * Extension activation
 */
export async function activate(context: vscode.ExtensionContext): Promise<void> {
  // Create output channel for logging
  outputChannel = vscode.window.createOutputChannel('Sciorex Bridge');
  context.subscriptions.push(outputChannel);

  // Create status bar item
  statusBarItem = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Right,
    100
  );
  statusBarItem.command = 'sciorexBridge.showStatus';
  context.subscriptions.push(statusBarItem);

  outputChannel.appendLine('[Sciorex Bridge] Extension activating...');

  // Start the bridge server
  await startServer();

  // Register Sciorex commands (for API compatibility)
  context.subscriptions.push(
    vscode.commands.registerCommand(
      'sciorex.openFile',
      async (filePath: string, options?: { line?: number; column?: number }) => {
        try {
          const uri = vscode.Uri.file(filePath);
          const doc = await vscode.workspace.openTextDocument(uri);
          const editor = await vscode.window.showTextDocument(doc, { preview: false });

          if (options?.line !== undefined && options.line > 0) {
            const line = options.line - 1;
            const column = (options.column ?? 1) - 1;
            const position = new vscode.Position(line, column);
            editor.selection = new vscode.Selection(position, position);
            editor.revealRange(editor.selection, vscode.TextEditorRevealType.InCenter);
          }
        } catch (error) {
          const errorMessage = error instanceof Error ? error.message : String(error);
          vscode.window.showErrorMessage(`Failed to open file: ${errorMessage}`);
        }
      }
    )
  );

  context.subscriptions.push(
    vscode.commands.registerCommand(
      'sciorex.openFileAtLine',
      async (filePath: string, line: number, column?: number) => {
        await vscode.commands.executeCommand('sciorex.openFile', filePath, {
          line,
          column,
        });
      }
    )
  );

  context.subscriptions.push(
    vscode.commands.registerCommand(
      'sciorex.revealInExplorer',
      async (filePath: string) => {
        try {
          const uri = vscode.Uri.file(filePath);
          await vscode.commands.executeCommand('revealInExplorer', uri);
        } catch (error) {
          const errorMessage = error instanceof Error ? error.message : String(error);
          vscode.window.showErrorMessage(`Failed to reveal file: ${errorMessage}`);
        }
      }
    )
  );

  // Register command to get server status (for API compatibility)
  context.subscriptions.push(
    vscode.commands.registerCommand('sciorex.getServerPort', () => {
      return bridgeServer?.getPort() ?? null;
    })
  );

  // Register new bridge commands
  context.subscriptions.push(
    vscode.commands.registerCommand('sciorexBridge.restart', restartServer)
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('sciorexBridge.showStatus', showStatus)
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('sciorexBridge.copyPort', copyPortToClipboard)
  );

  // Watch for configuration changes
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('sciorexBridge')) {
        outputChannel.appendLine('[Sciorex Bridge] Configuration changed, restarting...');
        restartServer();
      }
    })
  );

  outputChannel.appendLine('[Sciorex Bridge] Extension activated');
}

/**
 * Extension deactivation
 */
export function deactivate(): void {
  outputChannel?.appendLine('[Sciorex Bridge] Extension deactivating...');

  stopServer();

  if (statusBarItem) {
    statusBarItem.dispose();
  }

  outputChannel?.appendLine('[Sciorex Bridge] Extension deactivated');
}
