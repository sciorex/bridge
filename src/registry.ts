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
  private static readonly LOCK_FILE = path.join(
    BridgeRegistryManager.REGISTRY_DIR,
    'bridges.lock'
  );

  private registeredPort: number | null = null;
  private cleanupHandlersInstalled = false;
  private isCleaningUp = false;

  /**
   * Ensure the registry directory exists
   */
  private ensureRegistryDir(): void {
    if (!fs.existsSync(BridgeRegistryManager.REGISTRY_DIR)) {
      fs.mkdirSync(BridgeRegistryManager.REGISTRY_DIR, { recursive: true });
    }
  }

  /**
   * Simple file locking to prevent race conditions between instances
   */
  private async acquireLock(timeout = 5000): Promise<boolean> {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      try {
        // Use exclusive flag - fails if file exists
        fs.writeFileSync(BridgeRegistryManager.LOCK_FILE, String(process.pid), {
          flag: 'wx',
        });
        return true;
      } catch {
        // Lock exists, check if it's stale (older than 10 seconds)
        try {
          const stat = fs.statSync(BridgeRegistryManager.LOCK_FILE);
          if (Date.now() - stat.mtimeMs > 10000) {
            // Stale lock, remove it
            fs.unlinkSync(BridgeRegistryManager.LOCK_FILE);
            continue;
          }
        } catch {
          // Lock file disappeared, retry
          continue;
        }
        // Wait a bit before retrying
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    }
    return false;
  }

  /**
   * Release the file lock
   */
  private releaseLock(): void {
    try {
      fs.unlinkSync(BridgeRegistryManager.LOCK_FILE);
    } catch {
      // Ignore - lock may already be released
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
    fs.writeFileSync(
      BridgeRegistryManager.REGISTRY_FILE,
      JSON.stringify(registry, null, 2),
      'utf-8'
    );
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
  async cleanupStaleEntries(): Promise<number> {
    const locked = await this.acquireLock();
    if (!locked) {
      return 0;
    }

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
    } finally {
      this.releaseLock();
    }
  }

  /**
   * Register this bridge instance in the registry
   */
  async register(
    port: number,
    host: string,
    workspace: string | undefined,
    workspaceFolders: string[]
  ): Promise<void> {
    // Clean up stale entries first
    await this.cleanupStaleEntries();

    const locked = await this.acquireLock();
    if (!locked) {
      throw new Error('Failed to acquire registry lock');
    }

    try {
      const registry = this.readRegistry();

      registry[String(port)] = {
        port,
        pid: process.pid,
        workspace,
        workspaceFolders,
        startedAt: Date.now(),
        host,
      };

      this.writeRegistry(registry);
      this.registeredPort = port;

      // Install cleanup handlers on first registration
      if (!this.cleanupHandlersInstalled) {
        this.installCleanupHandlers();
      }
    } finally {
      this.releaseLock();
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
      // Use sync operations for cleanup - async might not complete during exit
      this.ensureRegistryDir();

      // Simple sync lock for cleanup
      let lockAcquired = false;
      for (let i = 0; i < 50; i++) {
        try {
          fs.writeFileSync(BridgeRegistryManager.LOCK_FILE, String(process.pid), {
            flag: 'wx',
          });
          lockAcquired = true;
          break;
        } catch {
          // Try to remove stale lock
          try {
            const stat = fs.statSync(BridgeRegistryManager.LOCK_FILE);
            if (Date.now() - stat.mtimeMs > 10000) {
              fs.unlinkSync(BridgeRegistryManager.LOCK_FILE);
            }
          } catch {
            // Ignore
          }
          // Busy wait (we're in cleanup, can't use setTimeout)
          const start = Date.now();
          while (Date.now() - start < 10) {
            // Spin
          }
        }
      }

      if (lockAcquired) {
        try {
          const registry = this.readRegistry();
          delete registry[String(this.registeredPort)];
          this.writeRegistry(registry);
        } finally {
          this.releaseLock();
        }
      }
    } catch {
      // Best effort cleanup - don't throw during exit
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
  async getAllBridges(): Promise<BridgeEntry[]> {
    // Clean stale entries first
    await this.cleanupStaleEntries();
    const registry = this.readRegistry();
    return Object.values(registry);
  }

  /**
   * Find a bridge by workspace path
   */
  async findByWorkspace(workspacePath: string): Promise<BridgeEntry | null> {
    const bridges = await this.getAllBridges();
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
