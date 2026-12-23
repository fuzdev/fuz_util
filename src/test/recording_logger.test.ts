import { test, assert, describe, vi, afterEach } from 'vitest';

import { configure_log_level, Logger } from '#lib/log.ts';
import { RecordingLogger } from '#lib/recording_logger.ts';

describe('RecordingLogger', () => {
	afterEach(() => {
		configure_log_level('off'); // as the setup file has it
	});

	test('records each method in order', () => {
		const log = new RecordingLogger('app');
		const error = new Error('broke');
		log.error('failed', error);
		log.warn('careful');
		log.info('hi', 1);
		log.debug({ a: 1 });
		log.raw();
		assert.instanceOf(log, Logger);
		assert.deepStrictEqual(log.records, [
			{ method: 'error', label: 'app', args: ['failed', error] },
			{ method: 'warn', label: 'app', args: ['careful'] },
			{ method: 'info', label: 'app', args: ['hi', 1] },
			{ method: 'debug', label: 'app', args: [{ a: 1 }] },
			{ method: 'raw', label: 'app', args: [] }
		]);
	});

	test('writes to a `console` only when given one, and always calls the methods of `Logger`', () => {
		const global_error = vi.spyOn(console, 'error').mockImplementation(() => {});
		const logger_error = vi.spyOn(Logger.prototype, 'error');
		const given_error = vi.fn();
		try {
			const log = new RecordingLogger();
			log.error('a');
			log.child('b').error('b');
			new RecordingLogger('c', {
				console: { error: given_error, warn: given_error, log: given_error }
			}).error('c');
			assert.strictEqual(global_error.mock.calls.length, 0);
			assert.deepStrictEqual(logger_error.mock.calls, [['a'], ['b'], ['c']]);
			assert.strictEqual(given_error.mock.calls.length, 1);
		} finally {
			vi.restoreAllMocks();
		}
	});

	test('`texts` joins the arguments, of one method or all', () => {
		const log = new RecordingLogger();
		log.error('failed', new Error('broke'));
		log.info('hi', 1);
		assert.deepStrictEqual(log.texts(), ['failed Error: broke', 'hi 1']);
		assert.deepStrictEqual(log.texts('info'), ['hi 1']);
		assert.deepStrictEqual(log.texts('warn'), []);
	});

	const level_cases = [
		['off', ['raw']],
		['error', ['error', 'raw']],
		['warn', ['error', 'warn', 'raw']],
		['info', ['error', 'warn', 'info', 'raw']],
		['debug', ['error', 'warn', 'info', 'debug', 'raw']]
	] as const;
	test.each(level_cases)('records what a level of `%s` lets through', (level, methods) => {
		const log = new RecordingLogger(undefined, { level });
		for (const method of ['error', 'warn', 'info', 'debug', 'raw'] as const) log[method](method);
		assert.deepStrictEqual(log.texts(), [...methods]);
	});

	test('records everything whatever the default level is', () => {
		configure_log_level('off');
		const log = new RecordingLogger();
		log.debug('a');
		assert.deepStrictEqual(log.texts(), ['a']);
	});

	test('gives a text for an object that has no prototype', () => {
		const log = new RecordingLogger();
		log.info('a', Object.create(null));
		assert.deepStrictEqual(log.texts(), ['a [object Object]']);
	});

	test('a child records to the same place, by its own label and level', () => {
		const log = new RecordingLogger('app');
		const db = log.child('db');
		db.child('query').debug('a');
		log.child('quiet', { level: 'error' }).warn('b');
		log.level = 'warn'; // the child follows it
		db.info('c');
		db.warn('d');
		assert.strictEqual(db.parent, log);
		assert.deepStrictEqual(log.records, [
			{ method: 'debug', label: 'app:db:query', args: ['a'] },
			{ method: 'warn', label: 'app:db', args: ['d'] }
		]);
		assert.throws(() => log.child(''), 'cannot be empty');
	});
});
