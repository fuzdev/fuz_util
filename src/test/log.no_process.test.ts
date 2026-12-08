import { describe, test, assert } from 'vitest';
import { spawnSync } from 'node:child_process';

const LOG_URL = new URL('../lib/log.ts', import.meta.url).href;

// `esm-env`'s `DEV` by export condition: each reads nothing of the process, where its fallback
// with neither condition reads `NODE_ENV` from it
const CONDITIONS = [
	{ condition: 'development', level: 'debug' },
	{ condition: 'production', level: 'info' }
] as const;

// runs in a child, since the test runner itself needs `process`; `prelude` runs before `log.ts`
// is imported, `body` after, with its exports in scope
const run_child = (
	condition: string,
	prelude: string,
	body: string
): { status: number | null; stdout: string; stderr: string } => {
	const script = `${prelude}\nconst {Logger, configure_log_colors, configure_log_level} = await import(${JSON.stringify(LOG_URL)});\n${body}`;
	return spawnSync(
		process.execPath,
		[`--conditions=${condition}`, '--input-type=module', '--eval', script],
		{ encoding: 'utf8' }
	);
};

// a logger body that exercises every default and setter, writing through a custom console
const EXERCISE = `
	const out = [];
	const record = (...a) => out.push(a);
	const log = new Logger('x', {console: {log: record, error: record, warn: record}});
	const child = log.child('y');
	const defaults = {level: log.level, colors: log.colors, child_level: child.level, child_colors: child.colors};
	log.debug('d');
	log.info('i');
	log.error('e');
	new Logger('global').colors;
	configure_log_colors(true);
	configure_log_level('warn');
	log.info('dropped');
	log.warn('kept');
	const configured = {colors: child.colors, level: child.level};
	configure_log_colors(null);
	configure_log_level(null);
	const reset = {colors: log.colors, level: log.level};
`;

describe('log.ts reads no `process`', () => {
	for (const { condition, level } of CONDITIONS) {
		test(`loads and logs without a \`process\` global, plain at '${level}' (${condition})`, () => {
			const { status, stdout, stderr } = run_child(
				condition,
				'const real_console = console;\ndelete globalThis.process;',
				`${EXERCISE}\nreal_console.log(JSON.stringify({defaults, configured, reset, out}));`
			);
			assert.strictEqual(status, 0, stderr);
			const parsed = JSON.parse(stdout);
			assert.deepEqual(parsed.defaults, {
				level,
				colors: false,
				child_level: level,
				child_colors: false
			});
			assert.deepEqual(parsed.configured, { colors: true, level: 'warn' });
			assert.deepEqual(parsed.reset, { colors: false, level });
			const unconfigured =
				level === 'debug'
					? [
							['┆debug┆ [x]', 'd'],
							['[x]', 'i'],
							['🞩error🞩 [x]', 'e']
						]
					: [
							['[x]', 'i'],
							['🞩error🞩 [x]', 'e']
						];
			assert.deepEqual(parsed.out, [
				...unconfigured,
				[
					'\u001b[33m⚑warn⚑\u001b[39m \u001b[90m[\u001b[39m\u001b[35mx\u001b[39m\u001b[90m]\u001b[39m',
					'kept'
				]
			]);
		});

		test(`reads no \`process\` at load or on any call (${condition})`, () => {
			// a getter in place of the global counts every read, `typeof process` included
			const { status, stdout, stderr } = run_child(
				condition,
				`const real_process = globalThis.process;
				let reads = 0;
				Object.defineProperty(globalThis, 'process', {
					configurable: true,
					get() {
						reads++;
						return real_process;
					}
				});`,
				`const load_reads = reads;
				${EXERCISE}
				const call_reads = reads - load_reads;
				Object.defineProperty(globalThis, 'process', {configurable: true, writable: true, value: real_process});
				console.log(JSON.stringify({load_reads, call_reads, out: out.length}));`
			);
			assert.strictEqual(status, 0, stderr);
			const parsed = JSON.parse(stdout);
			assert.deepEqual(parsed, {
				load_reads: 0,
				call_reads: 0,
				out: level === 'debug' ? 4 : 3
			});
		});
	}
});
