// Writes the API v1 docs (R2.5d) from server/src/openapi:
//   docs/api/openapi.json  the OpenAPI 3.1 document
//   docs/api/README.md     the route table in Arabic
// Run `npm run api:docs` after changing a v1 route; tests/api/openapi.test.ts
// fails while these files are out of date.
import fs from 'node:fs';
import path from 'node:path';
import { buildReadme, openApiJson } from '../server/src/openapi/build.ts';

const dir = path.resolve('docs', 'api');
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'openapi.json'), openApiJson());
fs.writeFileSync(path.join(dir, 'README.md'), buildReadme());
console.log(`api:docs: wrote ${path.relative(process.cwd(), dir)}/openapi.json and README.md`);
