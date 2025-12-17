const esbuild = require('esbuild');

const isWatch = process.argv.includes('--watch');

const buildOptions = {
  entryPoints: ['src/extension.ts'],
  bundle: true,
  outfile: 'dist/extension.js',
  external: ['vscode'],
  format: 'cjs',
  platform: 'node',
  target: 'node18',
  sourcemap: false,
  minify: true,
};

async function build() {
  try {
    if (isWatch) {
      const ctx = await esbuild.context(buildOptions);
      await ctx.watch();
      console.log('[sciorex-bridge] Watching for changes...');
    } else {
      await esbuild.build(buildOptions);
      console.log('[sciorex-bridge] Build complete');
    }
  } catch (error) {
    console.error('[sciorex-bridge] Build failed:', error);
    process.exit(1);
  }
}

build();
