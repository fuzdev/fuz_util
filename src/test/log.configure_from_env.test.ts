import { describe, test, assert, afterEach, vi } from 'vitest';
import { DEV } from 'esm-env';
import type { Env } from '@fuzdev/gro/env.ts';

import {
	configure_log_colors,
	configure_log_from_env,
	configure_log_level,
	Logger,
	LOG_ENV_NAMES,
	type LogEnv,
	type LogTerminals
} from '#lib/log.ts';
import { create_test_context } from './log_test_helpers.ts';

const BOTH: LogTerminals = { stdout: true, stderr: true };
const NONE: LogTerminals = { stdout: false, stderr: false };

afterEach(() => {
	configure_log_colors(null);
	configure_log_level('off'); // the level `vitest_setup.ts` sets
	vi.unstubAllEnvs();
});

describe('configure_log_from_env', () => {
	test('sets the level from PUBLIC_LOG_LEVEL', () => {
		for (const level of ['off', 'error', 'warn', 'info', 'debug'] as const) {
			configure_log_from_env({ PUBLIC_LOG_LEVEL: level }, NONE);
			assert.strictEqual(new Logger('a').level, level);
		}
	});

	test("an unset or empty PUBLIC_LOG_LEVEL returns to `DEV`'s level", () => {
		for (const env of [{}, { PUBLIC_LOG_LEVEL: '' }, { PUBLIC_LOG_LEVEL: undefined }]) {
			configure_log_level(DEV ? 'error' : 'debug');
			configure_log_from_env(env, NONE);
			assert.strictEqual(new Logger('a').level, DEV ? 'debug' : 'info', JSON.stringify(env));
		}
	});

	test('sets colors by the rule of `log_colors_detect`', () => {
		configure_log_from_env({}, BOTH);
		assert.strictEqual(new Logger('a').colors, true);
		configure_log_from_env({}, { stdout: true, stderr: false });
		assert.strictEqual(new Logger('a').colors, false);
		configure_log_from_env({ FORCE_COLOR: '1' }, NONE);
		assert.strictEqual(new Logger('a').colors, true);
		configure_log_from_env({ NO_COLOR: '1' }, BOTH);
		assert.strictEqual(new Logger('a').colors, false);
		configure_log_from_env({ CLAUDECODE: '1' }, BOTH);
		assert.strictEqual(new Logger('a').colors, false);
	});

	test('loggers made before the call follow it, a custom console included', () => {
		const ctx = create_test_context();
		const log = new Logger('test', { console: ctx.console });
		log.info('dropped');
		assert.isUndefined(ctx.logged_args);

		configure_log_from_env({ PUBLIC_LOG_LEVEL: 'info', FORCE_COLOR: '1' }, NONE);
		log.info('kept');
		assert.ok(String(ctx.logged_args?.[0]).includes('\x1b['));
		assert.strictEqual(ctx.logged_args?.[1], 'kept');
	});

	test('an invalid PUBLIC_LOG_LEVEL throws and sets neither the level nor colors', () => {
		configure_log_level('warn');
		configure_log_colors(false);
		for (const value of ['verbose', 'INFO', 'toString', '__proto__']) {
			assert.throws(
				() => configure_log_from_env({ PUBLIC_LOG_LEVEL: value, FORCE_COLOR: '1' }, BOTH),
				`Invalid log level: '${value}'`
			);
			const log = new Logger('a');
			assert.strictEqual(log.level, 'warn', value);
			assert.strictEqual(log.colors, false, value);
		}
	});

	test('reads each variable of `LOG_ENV_NAMES` once and no other', () => {
		const read: Array<string | symbol> = [];
		const env = new Proxy<LogEnv>(
			{},
			{
				get: (_, name) => {
					read.push(name);
					return undefined;
				},
				has: (_, name) => {
					read.push(name);
					return false;
				}
			}
		);
		configure_log_from_env(env, NONE);
		assert.sameMembers(read, [...LOG_ENV_NAMES]);
		assert.strictEqual(read.length, LOG_ENV_NAMES.length);
	});

	test('reads no terminal flag when a variable decides colors', () => {
		let reads = 0;
		const terminals: LogTerminals = {
			get stdout() {
				reads++;
				return true;
			},
			get stderr() {
				reads++;
				return true;
			}
		};
		configure_log_from_env({ NO_COLOR: '1', PUBLIC_LOG_LEVEL: 'info' }, terminals);
		assert.strictEqual(reads, 0);
		configure_log_from_env({}, terminals);
		assert.strictEqual(reads, 2);
	});

	test('takes `process.env` as it is', () => {
		vi.stubEnv('PUBLIC_LOG_LEVEL', 'warn');
		vi.stubEnv('FORCE_COLOR', '1');
		configure_log_from_env(process.env, NONE);
		const log = new Logger('a');
		assert.strictEqual(log.level, 'warn');
		assert.strictEqual(log.colors, true);
	});

	test("takes a gro env handle's records as they are", () => {
		// type-checked, not run: what a root on gro's host modules passes
		const configure_from_gro = (env: Env): void => {
			configure_log_from_env(env.get_all(), NONE);
			configure_log_from_env(env.narrow(LOG_ENV_NAMES).get_all(), NONE);
		};
		assert.isFunction(configure_from_gro);
	});
});
