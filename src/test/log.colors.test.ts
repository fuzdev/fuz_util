import { describe, test, assert, beforeEach, afterEach, vi } from 'vitest';

import { Logger, LOG_COLORS_ENV_NAMES } from '#lib/log.ts';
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
	vi.unstubAllEnvs();
	restore_property(process.stdout, stdout_is_tty);
	restore_property(process.stderr, stderr_is_tty);
});

describe('Logger > colors override', () => {
	test('true styles output when no stream is a terminal', () => {
		const ctx = create_test_context();
		const log = new Logger('test', { colors: true, console: ctx.console, level: 'debug' });

		log.info('a');
		assert.ok(has_ansi(ctx.logged_args?.[0]));
		log.debug('a');
		assert.ok(has_ansi(ctx.logged_args?.[0]));
		log.error('a');
		assert.ok(has_ansi(ctx.error_args?.[0]));
		log.warn('a');
		assert.ok(has_ansi(ctx.warn_args?.[0]));
	});

	test('false strips styling despite FORCE_COLOR and a terminal', () => {
		vi.stubEnv('FORCE_COLOR', '1');
		set_tty(true, true);
		const ctx = create_test_context();
		const log = new Logger('test', { colors: false, console: ctx.console, level: 'info' });

		log.info('a');
		assert.equal(ctx.logged_args?.[0], '[test]');
		log.error('a');
		assert.ok(!has_ansi(ctx.error_args?.[0]));
	});

	test('the setter forces colors on with a custom console', () => {
		const ctx = create_test_context();
		const log = new Logger('test', { console: ctx.console, level: 'info' });
		assert.equal(log.colors, false);

		log.colors = true;
		log.info('a');
		assert.ok(has_ansi(ctx.logged_args?.[0]));
	});
});

describe('Logger > colors default', () => {
	test('off, whatever the terminals and the color variables say', () => {
		set_tty(true, true);
		assert.equal(new Logger('test').colors, false);
		for (const value of ['', '1', 'true']) {
			vi.stubEnv('FORCE_COLOR', value);
			assert.equal(new Logger('test').colors, false, `FORCE_COLOR=${JSON.stringify(value)}`);
		}
	});

	test('off writes plain prefixes through the global console and a custom one', () => {
		set_tty(true, true);
		vi.stubEnv('FORCE_COLOR', '1');
		const ctx = create_test_context();
		const log = new Logger('test', { console: ctx.console, level: 'debug' });
		log.info('a');
		assert.equal(ctx.logged_args?.[0], '[test]');
		log.error('a');
		assert.ok(!has_ansi(ctx.error_args?.[0]));
		log.debug('a');
		assert.ok(!has_ansi(ctx.logged_args?.[0]));
	});
});

describe('Logger > colors inheritance', () => {
	test('a child inherits the parent override with a custom console', () => {
		const ctx = create_test_context();
		const parent = new Logger('parent', { colors: true });
		const child = parent.child('child', { console: ctx.console, level: 'info' });

		child.info('a');
		assert.ok(has_ansi(ctx.logged_args?.[0]));
	});

	test('a child inherits the default', () => {
		const parent = new Logger('parent');
		const child = parent.child('child');
		assert.equal(child.colors, false);
		parent.colors = true;
		assert.equal(child.colors, true);
	});

	test('clearing an override restores the default', () => {
		const ctx = create_test_context();
		const log = new Logger('test', { colors: true, console: ctx.console, level: 'info' });
		log.info('a');
		assert.ok(has_ansi(ctx.logged_args?.[0]));

		log.clear_colors_override();
		assert.equal(log.colors, false);
		log.info('a');
		assert.equal(ctx.logged_args?.[0], '[test]');
	});
});
