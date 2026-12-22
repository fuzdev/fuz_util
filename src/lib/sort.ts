export interface Sortable {
	id: string;
	/** The ids of the items that must come before this one. */
	depends_on?: Array<string>;
}

/**
 * The sorted items, or what stopped the sort. `cycle` is set only when that was a cycle, and is
 * usually its path, with the first id repeated at the end. When the first item that couldn't be
 * sorted doesn't lead into the cycle, `cycle` and the message list every unsorted item instead.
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
 * The path of a cycle that the first of `unvisited` leads into, with the first id repeated at the
 * end. Returns `unvisited` itself when that item leads into none, as when the cycle depends on it.
 */
const find_cycle = <T extends Sortable>(
	item_map: Map<string, T>,
	unvisited: Array<string>
): Array<string> => {
	const unvisited_set = new Set(unvisited);

	// DFS to find cycle
	const path: Array<string> = [];
	const in_path: Set<string> = new Set();

	const dfs = (id: string): boolean => {
		if (in_path.has(id)) {
			path.push(id);
			return true;
		}
		if (!unvisited_set.has(id)) return false;

		in_path.add(id);
		path.push(id);

		const item = item_map.get(id);
		const deps = item?.depends_on ?? [];
		for (const dep of deps) {
			if (dfs(dep)) return true;
		}

		in_path.delete(id);
		path.pop();
		return false;
	};

	if (unvisited.length > 0) {
		dfs(unvisited[0]!);
	}

	// Extract just the cycle portion
	if (path.length > 0) {
		const last = path[path.length - 1]!;
		const cycle_start = path.indexOf(last);
		if (cycle_start < path.length - 1) {
			return path.slice(cycle_start);
		}
	}

	return unvisited;
};
