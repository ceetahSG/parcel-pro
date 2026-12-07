import 'dotenv/config';
import { parseEnv } from './env.schema.js';

/**
 * Single source of truth for configuration. Every module imports `env`
 * from here; nothing else reads process.env directly.
 */
const env = parseEnv(process.env);

export default env;
export type { EnvConfig, NodeEnv } from './env.schema.js';
