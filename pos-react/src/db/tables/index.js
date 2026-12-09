/**
 * Combines every table spec into T (keyed by JS name), TABLE_LIST and TABLE_BY_NAME.
 */
import * as catalog from "./catalog";
import * as customers from "./customers";
import * as sales from "./sales";
import * as staff from "./staff";
import * as inventory from "./inventory";
import * as business from "./business";
import * as industry from "./industry";
import * as detailing from "./detailing";
import * as purchasing from "./purchasing";

/** Every table spec, keyed by JS name. */
export const T = {
	...catalog,
	...customers,
	...sales,
	...staff,
	...inventory,
	...business,
	...industry,
	...detailing,
	...purchasing,
};

export const TABLE_LIST = Object.values(T);
export const TABLE_BY_NAME = Object.fromEntries(TABLE_LIST.map((t) => [t.name, t]));
