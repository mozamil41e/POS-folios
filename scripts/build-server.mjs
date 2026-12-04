// Bundles the server into server.js, Hostinger's entry file (the same esbuild
// options as the former command line), and stamps the build into it: the
// commit and the time, which GET /api/v1/health answers, so a deploy that
// changes only the server can be confirmed from outside (owner, 2026-12-04).
// No git on the build machine: the commit is "unknown", the time still tells
// a new build from the old one.
import { execFileSync } from 'node:child_process';
import { build } from 'esbuild';

function commit() {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || 'unknown';
  } catch {
    return 'unknown';
  }
}

const stamp = { commit: commit(), builtAt: new Date().toISOString() };

await build({
  entryPoints: ['server/src/main.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  packages: 'external',
  outfile: 'server.js',
  define: {
    __BUILD_COMMIT__: JSON.stringify(stamp.commit),
    __BUILD_TIME__: JSON.stringify(stamp.builtAt),
  },
  logLevel: 'info',
});

console.log(`build-server: server.js, commit ${stamp.commit}, built ${stamp.builtAt}`);
