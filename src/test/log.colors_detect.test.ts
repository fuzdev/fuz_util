import { describe, test, assert } from 'vitest';

import {
	log_colors_detect,
	LOG_COLORS_ENV_NAMES,
	type LogColorsEnv,
	type LogTerminals
} from '#lib/log.ts';

const BOTH: LogTerminals = { stdout: true, stderr: true };

const detect = (env: LogColorsEnv, terminals: LogTerminals = BOTH): boolean =>
	log_colors_detect(env, terminals);

// terminals whose reads are recorded, `stderr` always a terminal
const create_recorded_terminals = (stdout: boolean, read: Array<string>): LogTerminals => ({
	get stdout() {
		read.push('stdout');
		return stdout;
	},
	get stderr() {
		read.push('stderr');
		return true;
	}
});

describe('log_colors_detect', () => {
	test('terminals decide with no variables set', () => {
		assert.strictEqual(detect({}, { stdout: true, stderr: true }), true);
		assert.strictEqual(detect({}, { stdout: true, stderr: false }), false);
		assert.strictEqual(detect({}, { stdout: false, stderr: true }), false);
		assert.strictEqual(detect({}, { stdout: false, stderr: false }), false);
	});

	test('an undefined terminal flag, as `isTTY` off a terminal, is no terminal', () => {
		assert.strictEqual(detect({}, { stdout: undefined, stderr: true }), false);
		assert.strictEqual(detect({}, { stdout: true, stderr: undefined }), false);
	});

	test('FORCE_COLOR set turns colors on for its on values, even empty, with no terminal', () => {
		for (const value of ['', '1', '2', '3', 'true']) {
			for (const stdout of [false, true]) {
				for (const stderr of [false, true]) {
					assert.strictEqual(
						detect({ FORCE_COLOR: value }, { stdout, stderr }),
						true,
						`FORCE_COLOR=${JSON.stringify(value)} stdout=${stdout} stderr=${stderr}`
					);
				}
			}
		}
	});

	test('FORCE_COLOR set to any other value turns colors off on terminals', () => {
		for (const value of ['0', 'false', 'yes', ' 1', 'TRUE', '4']) {
			assert.strictEqual(detect({ FORCE_COLOR: value }), false, JSON.stringify(value));
		}
	});

	test('FORCE_COLOR wins over every variable that turns colors off', () => {
		const off = { NO_COLOR: '1', NODE_DISABLE_COLORS: '1', CLAUDECODE: '1', TERM: 'dumb' };
		assert.strictEqual(
			detect({ ...off, FORCE_COLOR: '1' }, { stdout: false, stderr: false }),
			true
		);
		assert.strictEqual(detect({ ...off, FORCE_COLOR: '' }, { stdout: false, stderr: false }), true);
	});

	test('NO_COLOR, NODE_DISABLE_COLORS, and CLAUDECODE turn colors off when non-empty', () => {
		for (const name of ['NO_COLOR', 'NODE_DISABLE_COLORS', 'CLAUDECODE'] as const) {
			assert.strictEqual(detect({ [name]: '1' }), false, name);
			assert.strictEqual(detect({ [name]: '0' }), false, `${name}=0`);
			assert.strictEqual(detect({ [name]: '' }), true, `${name} empty`);
		}
	});

	test('TERM turns colors off only when dumb', () => {
		assert.strictEqual(detect({ TERM: 'dumb' }), false);
		assert.strictEqual(detect({ TERM: 'xterm-256color' }), true);
		assert.strictEqual(detect({ TERM: '' }), true);
		assert.strictEqual(detect({ TERM: 'DUMB' }), true);
	});

	test('reads the variables of `LOG_COLORS_ENV_NAMES`, in order, and no other', () => {
		const read: Array<string | symbol> = [];
		const env = new Proxy<LogColorsEnv>(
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
		log_colors_detect(env, BOTH);
		assert.deepEqual(read, [...LOG_COLORS_ENV_NAMES]);
	});

	test('a deciding variable reads neither terminal flag', () => {
		for (const env of [
			{ FORCE_COLOR: '1' },
			{ FORCE_COLOR: '0' },
			{ NO_COLOR: '1' },
			{ NODE_DISABLE_COLORS: '1' },
			{ CLAUDECODE: '1' },
			{ TERM: 'dumb' }
		]) {
			const read: Array<string> = [];
			log_colors_detect(env, create_recorded_terminals(true, read));
			assert.deepEqual(read, [], JSON.stringify(env));
		}
	});

	test('reads stdout first, and stderr only when stdout is a terminal', () => {
		const read_off: Array<string> = [];
		assert.strictEqual(log_colors_detect({}, create_recorded_terminals(false, read_off)), false);
		assert.deepEqual(read_off, ['stdout']);
		const read_on: Array<string> = [];
		assert.strictEqual(log_colors_detect({}, create_recorded_terminals(true, read_on)), true);
		assert.deepEqual(read_on, ['stdout', 'stderr']);
	});
});
