import { describe, test, assert, beforeEach, afterEach, vi } from 'vitest';

import { configure_log_colors, Logger, LOG_COLORS_ENV_NAMES } from '#lib/log.ts';
import { create_test_context } from './log_test_helpers.ts';

const has_ansi = (value: unknown): boolean => typeof value === 'string' && value.includes('\x1b[');

const stdout_is_tty = Object.getOwnPropertyDescriptor(process.stdout, 'isTTY');
const stderr_is_tty = Object.getOwnPropertyDescriptor(process.stderr, 'isTTY');

const set_tty = (stdout: boolean, stderr: boolean): void => {
	Object.defineProperty(process.stdout, 'isTTY', { value: stdout, configurable: true });
	Object.defineProperty(process.stderr, 'isTTY', { value: stderr, configurable: true });
};

const restore_property = (target: object, descriptor: PropertyDescriptor | undefined): void => {
	if (descriptor) {
		Object.defineProperty(target, 'isTTY', descriptor);
	} else {
		delete (target as { isTTY?: boolean }).isTTY;
	}
};

beforeEach(() => {
	for (const name of LOG_COLORS_ENV_NAMES) vi.stubEnv(name, undefined);
	set_tty(false, false);
});

afterEach(() => {
	configure_log_colors(null);
	vi.unstubAllEnvs();
	restore_property(process.stdout, stdout_is_tty);
	restore_property(process.stderr, stderr_is_tty);
});

describe('configure_log_colors', () => {
	test('true colors with no terminal, a custom console, and every variable that turns colors off', () => {
		for (const [name, value] of [
			['NO_COLOR', '1'],
			['NODE_DISABLE_COLORS', '1'],
			['CLAUDECODE', '1'],
			['TERM', 'dumb'],
			['FORCE_COLOR', '0']
		] as const) {
			vi.stubEnv(name, value);
			configure_log_colors(true);
			const ctx = create_test_context();
			const log = new Logger('test', { console: ctx.console, level: 'debug' });
			assert.strictEqual(log.colors, true, name);
			log.info('a');
			assert.ok(has_ansi(ctx.logged_args?.[0]), name);
			log.error('a');
			assert.ok(has_ansi(ctx.error_args?.[0]), name);
			vi.stubEnv(name, undefined);
		}
	});

	test('false keeps output plain on terminals and despite FORCE_COLOR', () => {
		set_tty(true, true);
		vi.stubEnv('FORCE_COLOR', '1');
		configure_log_colors(false);
		const ctx = create_test_context();
		const log = new Logger('test', { console: ctx.console, level: 'debug' });
		assert.strictEqual(log.colors, false);
		assert.strictEqual(new Logger('global').colors, false);
		log.info('a');
		assert.strictEqual(ctx.logged_args?.[0], '[test]');
		log.warn('a');
		assert.ok(!has_ansi(ctx.warn_args?.[0]));
	});

	test("a logger's own override wins in both directions", () => {
		configure_log_colors(true);
		assert.strictEqual(new Logger('a', { colors: false }).colors, false);
		configure_log_colors(false);
		assert.strictEqual(new Logger('a', { colors: true }).colors, true);
	});

	test("a parent's override wins over the configured value for its children", () => {
		configure_log_colors(false);
		const parent = new Logger('parent', { colors: true });
		assert.strictEqual(parent.child('child').colors, true);
		configure_log_colors(true);
		assert.strictEqual(new Logger('parent', { colors: false }).child('child').colors, false);
	});

	test('null and undefined return to plain output, on terminals too', () => {
		set_tty(true, true);
		for (const reset of [null, undefined]) {
			configure_log_colors(true);
			assert.strictEqual(new Logger('a').colors, true);
			configure_log_colors(reset);
			assert.strictEqual(new Logger('a').colors, false, String(reset));
		}
	});

	test('loggers and children made before the call follow it, recomputing cached prefixes', () => {
		const ctx = create_test_context();
		const parent = new Logger('parent', { console: ctx.console, level: 'debug' });
		const child = parent.child('child');

		child.info('a');
		assert.strictEqual(ctx.logged_args?.[0], '[parent:child]');
		child.debug('a');
		assert.ok(!has_ansi(ctx.logged_args?.[0]));

		configure_log_colors(true);
		child.info('a');
		assert.ok(has_ansi(ctx.logged_args?.[0]));
		child.debug('a');
		assert.ok(has_ansi(ctx.logged_args?.[0]));
		parent.error('a');
		assert.ok(has_ansi(ctx.error_args?.[0]));

		configure_log_colors(false);
		child.info('a');
		assert.strictEqual(ctx.logged_args?.[0], '[parent:child]');
		parent.error('a');
		assert.ok(!has_ansi(ctx.error_args?.[0]));
	});
});
