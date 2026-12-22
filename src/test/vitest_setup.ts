/**
 * Sets the default `Logger` level to `'off'` for fuz_util's tests, as a root would, since
 * unconfigured loggers log at `'debug'` in dev. A test that resets the level with `configure_log_level(null)`
 * sets `'off'` back after.
 *
 * Wired as a `setupFiles` entry in `vite.config.ts`, which Vitest imports before each test file.
 *
 * @module
 */

import { configure_log_level } from '#lib/log.ts';

configure_log_level('off');
