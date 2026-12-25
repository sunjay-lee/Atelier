import { join } from 'node:path';
const root = process.env.ATELIER_TEST_DIR;
if (!root) throw new Error('Run npm test to build the isolated fixtures.');
export const fixture = (name) => join(root, name);
