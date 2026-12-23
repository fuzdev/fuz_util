import { describe, test, assert } from 'vitest';
import { format } from 'node:util';

import { Logger, type LogConsole } from '#lib/log.ts';

// joins each call's arguments into the text Node's console writes
const create_logger = (label: string, colors: boolean): { log: Logger; lines: Array<string> } => {
	const lines: Array<string> = [];
	const write = (...args: Array<unknown>): void => {
		lines.push(format(...args));
	};
	const console: LogConsole = { error: write, warn: write, log: write };
	return { log: new Logger(label, { colors, console, level: 'debug' }), lines };
};

describe('Logger labels with a `%`', () => {
	const labels = ['50%d', '%s', '100%', '%%', '%c'];

	test.each(labels)('%j prints as written', (label) => {
		const { log, lines } = create_logger(label, false);
		log.error(7, 8);
		log.warn(7, 8);
		log.info(7, 8);
		log.debug(7, 8);
		log.child('a%d').info(7);
		assert.deepEqual(lines, [
			`🞩error🞩 [${label}] 7 8`,
			`⚑warn⚑ [${label}] 7 8`,
			`[${label}] 7 8`,
			`┆debug┆ [${label}] 7 8`,
			`[${label}:a%d] 7`
		]);
	});

	test.each(labels)('%j prints as written with nothing after it', (label) => {
		const { log, lines } = create_logger(label, false);
		log.error();
		log.info();
		assert.deepEqual(lines, [`🞩error🞩 [${label}]`, `[${label}]`]);
	});

	test('a colored label prints as written', () => {
		const { log, lines } = create_logger('50%d', true);
		log.info(7);
		assert.include(lines[0], '50%d');
		assert.ok(lines[0]!.endsWith(' 7'));
	});
});
