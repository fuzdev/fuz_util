export interface Sortable {
	id: string;
	/** The ids of the items that must come before this one. */
	depends_on?: Array<string>;
}

/**
 * The sorted items, or what stopped the sort. `cycle` is set only when that was a cycle, and is
 * its path, with the first id repeated at the end.
 */
export type TopologicalSortResult<T extends Sortable> =
	{ ok: true; sorted: Array<T> } | { ok: false; error: string; cycle?: Array<string> };

/**
 * Sorts items so that each comes after its dependencies, by Kahn's algorithm. It fails on a duplicate
 * id, a dependency that isn't in `items`, or a cycle.
 *
 * The same input always gives the same order, but items with no dependency between them don't keep
 * the order of `items`: independent `a`, `b` and `c` come out as `c`, `b`, `a`.
 *
 * @param label - what the error messages call an item, such as `'package'`
 */
export const topological_sort = <T extends Sortable>(
	items: Array<T>,
	label: string = 'item'
): TopologicalSortResult<T> => {
	// Build id -> item map
	const item_map: Map<string, T> = new Map();
	for (const item of items) {
		if (item_map.has(item.id)) {
			return { ok: false, error: `duplicate ${label} id: ${item.id}` };
		}
		item_map.set(item.id, item);
	}

	// Validate all dependencies exist and count dependents per item
	// dependents_count[X] = how many items list X in their depends_on
	const dependents_count: Map<string, number> = new Map();
	for (const item of items) {
		dependents_count.set(item.id, 0);
	}
	for (const item of items) {
		const deps = item.depends_on ?? [];
		for (const dep of deps) {
			if (!item_map.has(dep)) {
				return { ok: false, error: `${label} "${item.id}" depends on unknown ${label} "${dep}"` };
			}
			dependents_count.set(dep, dependents_count.get(dep)! + 1);
		}
	}

	// Start from leaf items (nothing depends on them), work toward roots
	const queue: Array<string> = [];
	for (const [id, count] of dependents_count) {
		if (count === 0) {
			queue.push(id);
		}
	}

	// Process leaves first, then items whose dependents are all processed
	const sorted: Array<T> = [];
	const visited: Set<string> = new Set();

	while (queue.length > 0) {
		const id = queue.shift()!;
		if (visited.has(id)) continue;
		visited.add(id);

		sorted.push(item_map.get(id)!);

		// This item is processed — decrement its dependencies' dependent counts
		const deps = item_map.get(id)!.depends_on ?? [];
		for (const dep of deps) {
			const new_count = dependents_count.get(dep)! - 1;
			dependents_count.set(dep, new_count);
			if (new_count === 0) {
				queue.push(dep);
			}
		}
	}

	// Check for cycle
	if (sorted.length !== items.length) {
		const unvisited = items.filter((item) => !visited.has(item.id)).map((item) => item.id);
		const cycle = find_cycle(item_map, unvisited);
		return {
			ok: false,
			error: `dependency cycle detected: ${cycle.join(' -> ')}`,
			cycle
		};
	}

	// Reverse: leaves were processed first, but dependencies must come first in output
	sorted.reverse();

	return { ok: true, sorted };
};

/**
 * The path of the first cycle that any of `unvisited` leads into, with its first id repeated at the
 * end. `unvisited` must hold a whole cycle, as the ids that `topological_sort` couldn't place do.
 */
const find_cycle = <T extends Sortable>(
	item_map: Map<string, T>,
	unvisited: Array<string>
): Array<string> => {
	const path: Array<string> = [];
	const in_path: Set<string> = new Set();
	/** Every path from these is known to end, so each item is walked once. */
	const finished: Set<string> = new Set();

	const dfs = (id: string): Array<string> | null => {
		if (in_path.has(id)) return [...path.slice(path.indexOf(id)), id];
		if (finished.has(id)) return null;

		in_path.add(id);
		path.push(id);
		for (const dep of item_map.get(id)!.depends_on ?? []) {
			const cycle = dfs(dep);
			if (cycle) return cycle;
		}
		in_path.delete(id);
		path.pop();
		finished.add(id);
		return null;
	};

	for (const id of unvisited) {
		const cycle = dfs(id);
		if (cycle) return cycle;
	}
	return unvisited; // unreachable when `unvisited` holds a cycle
};
