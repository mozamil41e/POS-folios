/**
 * Which build is running (owner, 2026-12-04): stamped into server.js by
 * scripts/build-server.mjs, answered by GET /api/v1/health. Run from the
 * sources (npm run dev, the tests) there is no stamp: "dev", no time.
 */
declare const __BUILD_COMMIT__: string | undefined;
declare const __BUILD_TIME__: string | undefined;

export const BUILD_INFO: { readonly commit: string; readonly built_at: string | null } = {
  commit: typeof __BUILD_COMMIT__ === 'string' ? __BUILD_COMMIT__ : 'dev',
  built_at: typeof __BUILD_TIME__ === 'string' ? __BUILD_TIME__ : null,
};
