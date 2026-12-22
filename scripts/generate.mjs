// Builds nodes/shared/catalog.generated.json from the automation editor's catalog
// (catalog.json).
// Run `npm run generate` whenever the editor's triggers or actions change.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const catalog = JSON.parse(readFileSync(join(root, 'catalog.json'), 'utf8'));

const HELP_LIMIT = 1000;
const SUPPORTED_TYPES = ['string', 'email', 'text', 'number', 'boolean', 'select', 'json'];

/** `affiliate_campaign` becomes `loadAffiliateCampaign`, the loadOptions method name. */
const loadMethod = (resource) =>
	`load${resource
		.split(/[^a-zA-Z0-9]+/)
		.map((part) => part.charAt(0).toUpperCase() + part.slice(1))
		.join('')}`;

const description = (field) => {
	let text = field.help || field.description || '';
	if (field.hidden && field.binds_to) {
		text = `${text} Map this from your trigger.`.trim();
	}
	if (text.length > HELP_LIMIT) {
		text = `${text.slice(0, HELP_LIMIT - 1).trimEnd()}...`;
	}
	return text;
};

/** `{{trigger.invoice_ulid}}` becomes the n8n expression `={{ $json.invoice_ulid }}`. */
const boundDefault = (bindsTo) => {
	const match = /^\{\{\s*trigger\.([A-Za-z0-9_.]+)\s*\}\}$/.exec(bindsTo);
	return match ? `={{ $json.${match[1]} }}` : '';
};

const toProperty = (field) => {
	if (!SUPPORTED_TYPES.includes(field.type)) {
		throw new Error(`Field ${field.key} has type "${field.type}", which the n8n generator does not handle yet.`);
	}

	const property = {
		displayName: field.label,
		name: field.key,
		required: Boolean(field.required),
		description: description(field),
	};

	if (field.dynamicSource) {
		const [resource] = field.dynamicSource.split('.');
		property.type = field.multiple ? 'multiOptions' : 'options';
		property.typeOptions = { loadOptionsMethod: loadMethod(resource) };
		property.default = field.multiple ? [] : '';
		return property;
	}

	if (Array.isArray(field.options) && field.options.length > 0) {
		const options = field.options.map((option) =>
			typeof option === 'object'
				? { name: String(option.label ?? option.value), value: String(option.value) }
				: { name: String(option), value: String(option) },
		);
		property.type = field.multiple ? 'multiOptions' : 'options';
		property.options = options;
		property.default = field.default !== undefined && field.default !== null ? String(field.default) : options[0].value;
		if (field.multiple) {
			property.default = [];
		}
		return property;
	}

	if (field.type === 'boolean') {
		property.type = 'boolean';
		property.default = Boolean(field.default);
	} else if (field.type === 'number') {
		property.type = 'number';
		property.default = typeof field.default === 'number' ? field.default : 0;
	} else {
		property.type = 'string';
		property.default = field.hidden && field.binds_to ? boundDefault(field.binds_to) : String(field.default ?? '');
		if (field.type === 'text' || field.type === 'json') {
			property.typeOptions = { rows: 4 };
		}
		if (field.type === 'email') {
			property.placeholder = 'name@example.com';
		}
	}

	return property;
};

const toStep = (step) => ({
	key: step.key,
	label: step.label,
	noun: step.noun,
	description: step.description,
	fields: step.props.map((field) => ({ key: field.key, type: field.type })),
	properties: step.props.map(toProperty),
});

const output = {
	triggers: catalog.triggers.map(toStep),
	actions: catalog.actions.map(toStep),
	resources: catalog.resources.map((resource) => ({
		key: resource.key,
		label: resource.label,
		method: loadMethod(resource.key),
	})),
};

writeFileSync(join(root, 'nodes', 'shared', 'catalog.generated.json'), `${JSON.stringify(output, null, '\t')}\n`);
console.log(`${output.triggers.length} triggers, ${output.actions.length} actions, ${output.resources.length} resources`);
