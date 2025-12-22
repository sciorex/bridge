import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

export interface BridgeEntry {
  port: number;
  pid: number;
  workspace: string | undefined;
  workspaceFolders: string[];
  startedAt: number;
  host: string;
  appName?: string; // e.g., "Visual Studio Code", "Cursor", "Windsurf", "Antigravity"
  appVersion?: string; // Editor version (e.g., "1.104.0")
  extensionVersion?: string; // Bridge extension version (e.g., "0.2.3")
}

export interface BridgeRegistry {
  [port: string]: BridgeEntry;
}

/**
 * Registry manager for tracking multiple bridge instances.
 * Uses a shared JSON file that all instances read/write to.
 * Handles cleanup on normal exit, signals, and crashes.
 */
export class BridgeRegistryManager {
  private static readonly REGISTRY_DIR = path.join(os.homedir(), '.sciorex');
  private static readonly REGISTRY_FILE = path.join(
    BridgeRegistryManager.REGISTRY_DIR,
    'bridges.json'
  );

  private registeredPort: number | null = null;
  private cleanupHandlersInstalled = false;
  private isCleaningUp = false;

  /**
   * Ensure the registry directory exists
   */
  private ensureRegistryDir(): void {
    try {
      if (!fs.existsSync(BridgeRegistryManager.REGISTRY_DIR)) {
        fs.mkdirSync(BridgeRegistryManager.REGISTRY_DIR, { recursive: true });
      }
    } catch {
      // Directory might already exist from another instance
    }
  }

  /**
   * Read the current registry file
   */
  readRegistry(): BridgeRegistry {
    this.ensureRegistryDir();
    try {
      if (fs.existsSync(BridgeRegistryManager.REGISTRY_FILE)) {
        const content = fs.readFileSync(
          BridgeRegistryManager.REGISTRY_FILE,
          'utf-8'
        );
        return JSON.parse(content) as BridgeRegistry;
      }
    } catch {
      // Corrupted or unreadable, return empty
    }
    return {};
  }

  /**
   * Write the registry file
   */
  private writeRegistry(registry: BridgeRegistry): void {
    this.ensureRegistryDir();
    try {
      fs.writeFileSync(
        BridgeRegistryManager.REGISTRY_FILE,
        JSON.stringify(registry, null, 2),
        'utf-8'
      );
    } catch {
      // Best effort - another instance might be writing
    }
  }

  /**
   * Check if a process is still running
   */
  private isProcessRunning(pid: number): boolean {
    try {
      // Sending signal 0 doesn't kill the process, just checks if it exists
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Clean up stale entries (processes that no longer exist)
   */
  cleanupStaleEntries(): number {
    try {
      const registry = this.readRegistry();
      let cleanedCount = 0;

      for (const [port, entry] of Object.entries(registry)) {
        if (!this.isProcessRunning(entry.pid)) {
          delete registry[port];
          cleanedCount++;
        }
      }

      if (cleanedCount > 0) {
        this.writeRegistry(registry);
      }

      return cleanedCount;
    } catch {
      return 0;
    }
  }

  /**
   * Register this bridge instance in the registry
   */
  register(
    port: number,
    host: string,
    workspace: string | undefined,
    workspaceFolders: string[],
    appName?: string,
    appVersion?: string,
    extensionVersion?: string
  ): void {
    // Clean up stale entries first
    this.cleanupStaleEntries();

    try {
      const registry = this.readRegistry();

      registry[String(port)] = {
        port,
        pid: process.pid,
        workspace,
        workspaceFolders,
        startedAt: Date.now(),
        host,
        appName,
        appVersion,
        extensionVersion,
      };

      this.writeRegistry(registry);
      this.registeredPort = port;

      // Install cleanup handlers on first registration
      if (!this.cleanupHandlersInstalled) {
        this.installCleanupHandlers();
      }
    } catch {
      // Best effort registration
    }
  }

  /**
   * Unregister this bridge instance from the registry
   */
  unregister(): void {
    if (this.registeredPort === null || this.isCleaningUp) {
      return;
    }

    this.isCleaningUp = true;

    try {
      const registry = this.readRegistry();
      delete registry[String(this.registeredPort)];
      this.writeRegistry(registry);
    } catch {
      // Best effort cleanup
    } finally {
      this.registeredPort = null;
      this.isCleaningUp = false;
    }
  }

  /**
   * Install handlers for all possible exit scenarios
   */
  private installCleanupHandlers(): void {
    if (this.cleanupHandlersInstalled) {
      return;
    }

    const cleanup = () => {
      this.unregister();
    };

    // Normal process exit
    process.on('exit', cleanup);

    // Ctrl+C
    process.on('SIGINT', () => {
      cleanup();
      process.exit(0);
    });

    // Kill command
    process.on('SIGTERM', () => {
      cleanup();
      process.exit(0);
    });

    // Windows-specific: Ctrl+Break
    process.on('SIGBREAK', () => {
      cleanup();
      process.exit(0);
    });

    // Uncaught exceptions
    process.on('uncaughtException', (err) => {
      console.error('Uncaught exception:', err);
      cleanup();
      process.exit(1);
    });

    // Unhandled promise rejections
    process.on('unhandledRejection', (reason) => {
      console.error('Unhandled rejection:', reason);
      cleanup();
      process.exit(1);
    });

    // VS Code extension host may send SIGHUP
    process.on('SIGHUP', () => {
      cleanup();
      process.exit(0);
    });

    this.cleanupHandlersInstalled = true;
  }

  /**
   * Get all active bridge instances
   */
  getAllBridges(): BridgeEntry[] {
    this.cleanupStaleEntries();
    return Object.values(this.readRegistry());
  }

  /**
   * Find a bridge by workspace path
   */
  findByWorkspace(workspacePath: string): BridgeEntry | null {
    const bridges = this.getAllBridges();
    const normalizedPath = workspacePath.replace(/\\/g, '/').toLowerCase();

    for (const bridge of bridges) {
      // Check workspace name
      if (bridge.workspace?.replace(/\\/g, '/').toLowerCase() === normalizedPath) {
        return bridge;
      }
      // Check workspace folders
      for (const folder of bridge.workspaceFolders) {
        if (folder.replace(/\\/g, '/').toLowerCase() === normalizedPath) {
          return bridge;
        }
      }
    }
    return null;
  }

  /**
   * Get the registry file path (for external apps to read directly)
   */
  static getRegistryPath(): string {
    return BridgeRegistryManager.REGISTRY_FILE;
  }
}
