/**
 * A concurrent executor for a dependency graph: `run_dag` runs each node once the nodes it depends
 * on are done.
 *
 * @module
 */

import { AsyncSemaphore } from './async.ts';
import { topological_sort, type Sortable } from './sort.ts';

export interface DagNode extends Sortable {
	id: string;
	depends_on?: Array<string>;
}

export interface DagOptions<T extends DagNode> {
	nodes: Array<T>;
	/** Runs a node, which fails if this throws or rejects. */
	execute: (node: T) => Promise<void>;
	/** Called after a node fails, for observability: the failure is already recorded. */
	on_error?: (node: T, error: Error) => Promise<void>;
	/**
	 * Called when a node is skipped, with the `reason` `'pre-skipped'` (by `should_skip`),
	 * `'dependency failed'`, or `'stopped'` (by `stop_on_failure`).
	 */
	on_skip?: (node: T, reason: string) => Promise<void>;
	/**
	 * Whether to skip a node, asked once the nodes it depends on are done, even if one of them
	 * failed. The nodes that depend on it treat it as succeeded.
	 */
	should_skip?: (node: T) => boolean;
	/**
	 * How many nodes may execute at once, at least 1.
	 * @default Infinity
	 */
	max_concurrency?: number;
	/**
	 * Whether the first failure stops new nodes from starting. Those already running finish.
	 * When `false`, a failure skips only the nodes that depend on it.
	 * @default true
	 */
	stop_on_failure?: boolean;
	/**
	 * Skips the check for duplicate ids, missing dependencies, and cycles, for nodes that
	 * `topological_sort` has already accepted. On a cycle the run then never settles.
	 * @default false
	 */
	skip_validation?: boolean;
}

export interface DagNodeResult {
	id: string;
	status: 'completed' | 'failed' | 'skipped';
	/** The message of what `execute` threw. */
	error?: string;
	/** How long `execute` took, without the wait to start. `0` for a skipped node. */
	duration_ms: number;
}

export interface DagResult {
	/** Whether the graph was valid and no node failed. Skipped nodes don't count against it. */
	success: boolean;
	/** The results by node id, empty for an invalid graph. */
	results: Map<string, DagNodeResult>;
	completed: number;
	failed: number;
	skipped: number;
	duration_ms: number;
	/**
	 * What makes the graph invalid, or how many nodes failed. Each node's own error is in `results`.
	 */
	error?: string;
}

/**
 * Runs `execute` on each node of a dependency graph, concurrently, once the nodes it depends on
 * are done. A failure skips the nodes that depend on it, and by default every node not yet started.
 *
 * A failed node and an invalid graph are reported in the result, not thrown, and an invalid graph
 * runs nothing. The callbacks other than `execute` must not throw: `run_dag` then rejects while
 * other nodes go on running, and more may start.
 *
 * @throws Error if `max_concurrency` isn't at least 1
 */
export const run_dag = async <T extends DagNode>(options: DagOptions<T>): Promise<DagResult> => {
	const {
		nodes,
		execute,
		on_error,
		on_skip,
		should_skip,
		max_concurrency = Infinity,
		stop_on_failure = true,
		skip_validation = false
	} = options;

	if (!(max_concurrency >= 1)) {
		throw new Error('max_concurrency must be at least 1');
	}

	const start_time = Date.now();

	// Empty graph
	if (nodes.length === 0) {
		return {
			success: true,
			results: new Map(),
			completed: 0,
			failed: 0,
			skipped: 0,
			duration_ms: 0
		};
	}

	// Validate graph (cycle detection, duplicate IDs, missing deps)
	if (!skip_validation) {
		const sort_result = topological_sort(nodes, 'node');
		if (!sort_result.ok) {
			return {
				success: false,
				results: new Map(),
				completed: 0,
				failed: 0,
				skipped: 0,
				duration_ms: Date.now() - start_time,
				error: sort_result.error
			};
		}
	}

	// Build deferreds and tracking maps
	const deferreds: Map<string, PromiseWithResolvers<void>> = new Map();
	const outcomes: Map<string, 'ok' | 'fail'> = new Map();
	const results: Map<string, DagNodeResult> = new Map();

	for (const node of nodes) {
		deferreds.set(node.id, Promise.withResolvers());
	}

	let stopping = false;
	const semaphore = new AsyncSemaphore(max_concurrency);

	// Skip a node, record outcome, notify dependents
	const skip_node = async (node: T, outcome: 'ok' | 'fail', reason: string): Promise<void> => {
		outcomes.set(node.id, outcome);
		results.set(node.id, { id: node.id, status: 'skipped', duration_ms: 0 });
		if (on_skip) await on_skip(node, reason);
		deferreds.get(node.id)!.resolve();
	};

	// Per-node async task
	const run_node = async (node: T): Promise<void> => {
		const deps = node.depends_on ?? [];

		// Wait for all dependencies to resolve
		if (deps.length > 0) {
			await Promise.all(deps.map((d) => deferreds.get(d)!.promise));
		}

		// Pre-skip check
		if (should_skip?.(node)) {
			return skip_node(node, 'ok', 'pre-skipped');
		}

		// Check if any dependency failed — skip this node too
		if (deps.some((d) => outcomes.get(d) === 'fail')) {
			return skip_node(node, 'fail', 'dependency failed');
		}

		// Check if we're stopping (some other node failed with stop_on_failure)
		if (stopping) {
			return skip_node(node, 'fail', 'stopped');
		}

		// Acquire concurrency slot
		await semaphore.acquire();

		// Double-check stopping after acquiring slot

		if (stopping) {
			semaphore.release();
			return skip_node(node, 'fail', 'stopped');
		}

		// Execute
		const exec_start = Date.now();
		try {
			await execute(node);
			outcomes.set(node.id, 'ok');
			results.set(node.id, {
				id: node.id,
				status: 'completed',
				duration_ms: Date.now() - exec_start
			});
		} catch (err) {
			const error = err instanceof Error ? err : new Error(String(err));
			outcomes.set(node.id, 'fail');
			results.set(node.id, {
				id: node.id,
				status: 'failed',
				error: error.message,
				duration_ms: Date.now() - exec_start
			});
			if (stop_on_failure) stopping = true;
			if (on_error) await on_error(node, error);
		} finally {
			semaphore.release();
			deferreds.get(node.id)!.resolve();
		}
	};

	// Launch all nodes — they naturally wait for their deps via deferreds
	await Promise.all(nodes.map(run_node));

	// Aggregate results
	let completed = 0;
	let failed = 0;
	let skipped = 0;
	for (const result of results.values()) {
		switch (result.status) {
			case 'completed':
				completed++;
				break;
			case 'failed':
				failed++;
				break;
			case 'skipped':
				skipped++;
				break;
		}
	}

	const success = failed === 0;
	return {
		success,
		results,
		completed,
		failed,
		skipped,
		duration_ms: Date.now() - start_time,
		error: success ? undefined : `${failed} node(s) failed`
	};
};
