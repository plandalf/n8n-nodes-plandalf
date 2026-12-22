import type { IDataObject, INodeProperties } from 'n8n-workflow';
import catalogJson from './catalog.generated.json';

export interface CatalogField {
	key: string;
	type: string;
}

export interface CatalogStep {
	key: string;
	label: string;
	noun: string;
	description: string;
	fields: CatalogField[];
	properties: INodeProperties[];
}

export interface CatalogResource {
	key: string;
	label: string;
	method: string;
}

export interface Catalog {
	triggers: CatalogStep[];
	actions: CatalogStep[];
	resources: CatalogResource[];
}

export const catalog = catalogJson as unknown as Catalog;

/** Shows a step's fields only while its trigger event or action operation is picked. */
export const showWhen = (parameter: string, value: string, properties: INodeProperties[]): INodeProperties[] =>
	properties.map((property) => ({
		...property,
		displayOptions: { show: { [parameter]: [value] } },
	}));

const truthy = (value: unknown): boolean => {
	if (typeof value === 'boolean') {
		return value;
	}
	if (typeof value === 'number') {
		return value !== 0;
	}
	return ['true', 'yes', '1', 'on'].includes(String(value).trim().toLowerCase());
};

/**
 * n8n's field values, typed the way the editor's trigger and action classes read them.
 * Fields left blank are dropped so the classes apply their own defaults.
 */
export const toEditorValues = (fields: CatalogField[], read: (key: string) => unknown): IDataObject => {
	const values: IDataObject = {};

	for (const field of fields) {
		const raw = read(field.key);
		if (raw === undefined || raw === null || raw === '' || (Array.isArray(raw) && raw.length === 0)) {
			continue;
		}

		if (field.type === 'boolean') {
			values[field.key] = truthy(raw);
		} else if (field.type === 'number') {
			values[field.key] = Number(raw);
		} else if (field.type === 'json' && typeof raw === 'string') {
			try {
				values[field.key] = JSON.parse(raw) as IDataObject;
			} catch {
				values[field.key] = raw;
			}
		} else {
			values[field.key] = raw as IDataObject[string];
		}
	}

	return values;
};
