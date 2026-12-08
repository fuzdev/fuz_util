import { describe, test, assert, afterEach } from 'vitest';
import { DEV } from 'esm-env';

import { configure_log_level, Logger, type LogLevel } from '#lib/log.ts';
import { create_test_context } from './log_test_helpers.ts';

afterEach(() => {
	configure_log_level('off'); // the level `vitest_setup.ts` sets
});

describe('configure_log_level', () => {
	test('sets the default level of every logger without one', () => {
		const before = new Logger('a');
		for (const level of ['off', 'error', 'warn', 'info', 'debug'] as const) {
			configure_log_level(level);
			assert.strictEqual(before.level, level);
			assert.strictEqual(before.child('b').level, level);
			assert.strictEqual(new Logger('c').level, level);
		}
	});

	test("a logger's own level and a parent's win", () => {
		configure_log_level('debug');
		assert.strictEqual(new Logger('a', { level: 'warn' }).level, 'warn');
		assert.strictEqual(new Logger('a', { level: 'error' }).child('b').level, 'error');
		configure_log_level('off');
		const log = new Logger('a');
		log.level = 'info';
		assert.strictEqual(log.level, 'info');
	});

	test("null and undefined return to `DEV`'s level", () => {
		for (const reset of [null, undefined]) {
			configure_log_level(DEV ? 'error' : 'debug');
			configure_log_level(reset);
			assert.strictEqual(new Logger('a').level, DEV ? 'debug' : 'info', String(reset));
		}
	});

	test('filters output by the configured level, recomputing the cached level', () => {
		const ctx = create_test_context();
		const log = new Logger('test', { console: ctx.console });

		configure_log_level('off');
		log.info('dropped');
		assert.isUndefined(ctx.logged_args);

		configure_log_level('info');
		log.info('kept');
		assert.deepEqual(ctx.logged_args, ['[test]', 'kept']);
		log.debug('dropped');
		assert.deepEqual(ctx.logged_args, ['[test]', 'kept']);

		configure_log_level('error');
		log.info('dropped');
		assert.deepEqual(ctx.logged_args, ['[test]', 'kept']);
	});

	test('refuses a level outside `LogLevel`, keeping the last one', () => {
		configure_log_level('warn');
		for (const level of ['verbose', 'INFO', '', 'toString', '__proto__']) {
			assert.throws(() => configure_log_level(level as LogLevel), `Invalid log level: '${level}'`);
		}
		assert.strictEqual(new Logger('a').level, 'warn');
	});
});
