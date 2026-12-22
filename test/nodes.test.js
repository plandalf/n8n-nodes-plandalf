'use strict';

const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { NodeApiError } = require('n8n-workflow');

const root = path.join(__dirname, '..');
const { Plandalf } = require('../dist/nodes/Plandalf/Plandalf.node');
const { PlandalfTrigger } = require('../dist/nodes/PlandalfTrigger/PlandalfTrigger.node');
const { PlandalfApi } = require('../dist/credentials/PlandalfApi.credentials');
const { toEditorValues } = require('../dist/nodes/shared/catalog');
const catalog = require('../dist/nodes/shared/catalog.generated.json');
const editorCatalog = require('../catalog.json');

const action = new Plandalf();
const trigger = new PlandalfTrigger();
const hooks = trigger.webhookMethods.default;

/** Requests the fake Plandalf API received, newest last. */
let received = [];
/** Per-route responses: key "METHOD /path" -> { status, body }. */
let routes = {};
let server;
let host;

before(async () => {
	server = http.createServer((req, res) => {
		let raw = '';
		req.on('data', (chunk) => (raw += chunk));
		req.on('end', () => {
			received.push({ method: req.method, url: req.url, headers: req.headers, body: raw ? JSON.parse(raw) : null });
			const route = routes[`${req.method} ${req.url.split('?')[0]}`] || { status: 404, body: { error: 'Not found' } };
			res.writeHead(route.status, { 'Content-Type': 'application/json' });
			res.end(JSON.stringify(route.body));
		});
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	host = `http://127.0.0.1:${server.address().port}/`;
});

after(() => server.close());

beforeEach(() => {
	received = [];
	routes = {};
});

/**
 * Stands in for the function context n8n gives a node. Requests go to the fake server with
 * the token the credential would add, the way httpRequestWithAuthentication does.
 */
const makeContext = (parameters, { staticData = {}, items = [{ json: {} }], continueOnFail = false } = {}) => {
	const params = parameters;
	return {
		staticData,
		getNode: () => ({ id: '1', name: 'Plandalf', type: 'n8n-nodes-plandalf.plandalf', typeVersion: 1, position: [0, 0], parameters: {} }),
		getNodeParameter(name, a, b) {
			const fallback = typeof a === 'number' ? b : a;
			return name in params ? params[name] : fallback;
		},
		getCredentials: async () => ({ host }),
		getWorkflowStaticData() {
			return staticData;
		},
		getNodeWebhookUrl: () => 'https://n8n.example.com/webhook/abc/webhook',
		getInputData: () => items,
		continueOnFail: () => continueOnFail,
		getBodyData: () => params.body,
		helpers: {
			returnJsonArray: (json) => [{ json }],
			async httpRequestWithAuthentication(credentialName, options) {
				assert.equal(credentialName, 'plandalfApi');
				const response = await fetch(options.url, {
					method: options.method,
					headers: { ...options.headers, Authorization: `Bearer pk_live_key`, 'Content-Type': 'application/json' },
					body: options.body ? JSON.stringify(options.body) : undefined,
				});
				assert.equal(options.returnFullResponse, true);
				assert.equal(options.ignoreHttpStatusErrors, true);
				return { statusCode: response.status, body: await response.json() };
			},
		},
	};
};

const subscription = { id: 'wh_42', trigger: 'invoice.paid', mode: 'live', secret: 'whsec_1' };

test('turning a workflow on subscribes the webhook to the editor trigger with its settings', async () => {
	routes['POST /api/v1/automation/triggers/invoice.refunded/subscriptions'] = { status: 201, body: subscription };
	const context = makeContext({ event: 'invoice.refunded', offer: ['5', '9'], full_refunds_only: false });

	assert.equal(await hooks.checkExists.call(context), false);
	assert.equal(await hooks.create.call(context), true);

	assert.equal(received.length, 1);
	assert.equal(received[0].headers.authorization, 'Bearer pk_live_key');
	assert.equal(received[0].headers['plandalf-organization'], undefined);
	assert.deepEqual(received[0].body, {
		url: 'https://n8n.example.com/webhook/abc/webhook',
		configuration: { offer: ['5', '9'], full_refunds_only: false },
		description: 'n8n: Invoice Refunded',
	});
	assert.equal(context.staticData.subscriptionId, 'wh_42');
	assert.equal(await hooks.checkExists.call(context), true);
});

test('turning a workflow off deletes the webhook, and one that is already gone is fine', async () => {
	routes['DELETE /api/v1/webhook_endpoints/wh_42'] = { status: 200, body: { deleted: true } };
	const context = makeContext({ event: 'invoice.paid' }, { staticData: { subscriptionId: 'wh_42', webhookUrl: 'https://n8n.example.com/webhook/abc/webhook' } });

	assert.equal(await hooks.delete.call(context), true);
	assert.equal(received[0].method, 'DELETE');
	assert.deepEqual(context.staticData, {});

	routes['DELETE /api/v1/webhook_endpoints/wh_43'] = { status: 404, body: { error: 'Not found' } };
	const gone = makeContext({ event: 'invoice.paid' }, { staticData: { subscriptionId: 'wh_43' } });

	assert.equal(await hooks.delete.call(gone), true);
	assert.deepEqual(gone.staticData, {});
});

test('a failed delete keeps the subscription id so it can be tried again', async () => {
	routes['DELETE /api/v1/webhook_endpoints/wh_44'] = { status: 500, body: { message: 'Server error' } };
	const context = makeContext({ event: 'invoice.paid' }, { staticData: { subscriptionId: 'wh_44' } });

	assert.equal(await hooks.delete.call(context), false);
	assert.equal(context.staticData.subscriptionId, 'wh_44');
});

test('a subscription left over from another webhook URL is removed before a new one is made', async () => {
	routes['DELETE /api/v1/webhook_endpoints/old_1'] = { status: 200, body: {} };
	routes['POST /api/v1/automation/triggers/invoice.paid/subscriptions'] = { status: 201, body: subscription };
	const context = makeContext({ event: 'invoice.paid' }, { staticData: { subscriptionId: 'old_1', webhookUrl: 'https://n8n.example.com/webhook-test/abc/webhook' } });

	assert.equal(await hooks.checkExists.call(context), false);
	await hooks.create.call(context);

	assert.deepEqual(received.map((call) => `${call.method} ${call.url}`), [
		'DELETE /api/v1/webhook_endpoints/old_1',
		'POST /api/v1/automation/triggers/invoice.paid/subscriptions',
	]);
	assert.equal(context.staticData.subscriptionId, 'wh_42');
});

test('a delivery becomes one item holding the editor trigger payload', async () => {
	const body = { id: 'evt_9', trigger: 'invoice.paid', data: { object: { invoice_ulid: 'inv_1', amount_paid: 19700 } } };
	const result = await trigger.webhook.call(makeContext({ event: 'invoice.paid', body }));

	assert.deepEqual(result.workflowData, [[{ json: { id: 'evt_9', invoice_ulid: 'inv_1', amount_paid: 19700 } }]]);
});

test('a delivery for another trigger starts nothing', async () => {
	const body = { id: 'evt_9', trigger: 'invoice.voided', data: { object: {} } };
	const result = await trigger.webhook.call(makeContext({ event: 'invoice.paid', body }));

	assert.equal(result.workflowData, undefined);
	assert.equal(result.webhookResponse, 'ignored');
});

test('an action runs the editor action with typed fields and blanks dropped', async () => {
	routes['POST /api/v1/automation/actions/send_receipt'] = { status: 200, body: { sent: true, to: 'buyer@example.com' } };
	const context = makeContext({ operation: 'send_receipt', order_uuid: 'inv_1', to: '', test: true });

	const [items] = await action.execute.call(context);

	assert.deepEqual(received[0].body, { input: { order_uuid: 'inv_1', test: true } });
	assert.equal(received[0].headers.authorization, 'Bearer pk_live_key');
	assert.deepEqual(items, [{ json: { sent: true, to: 'buyer@example.com' }, pairedItem: { item: 0 } }]);
});

test('missing fields from Plandalf reach the n8n user as the error message', async () => {
	routes['POST /api/v1/automation/actions/enroll_in_promo'] = {
		status: 422,
		body: { message: 'Missing required fields: Deadline timer.', errors: { promo: ['Deadline timer is required.'] } },
	};
	const context = makeContext({ operation: 'enroll_in_promo', promo: '', ref: 'abc' });

	await assert.rejects(action.execute.call(context), (error) => {
		assert.ok(error instanceof NodeApiError);
		assert.match(error.message, /^Missing required fields: Deadline timer\./);
		assert.equal(error.httpCode, '422');
		return true;
	});
});

test('a failed item is returned as an error item when the node continues on fail', async () => {
	routes['POST /api/v1/automation/actions/send_email'] = { status: 422, body: { message: 'Missing required fields: Subject.' } };
	const context = makeContext({ operation: 'send_email', to: 'a@example.com', body: 'x' }, { continueOnFail: true });

	const [items] = await action.execute.call(context);

	assert.match(items[0].json.error, /Missing required fields: Subject\./);
});

test('401 asks to check the key', async () => {
	routes['POST /api/v1/automation/actions/send_email'] = { status: 401, body: { error: 'Unauthenticated' } };
	const params = { operation: 'send_email', to: 'a@example.com', subject: 's', body: 'b' };

	await assert.rejects(action.execute.call(makeContext(params)), /Check the key/);
});

test('dropdowns list the organization\'s offers, promos and campaigns', async () => {
	routes['GET /api/v1/automation/resources/promo'] = { status: 200, body: { data: [{ value: 3, label: 'Black Friday timer' }] } };
	routes['GET /api/v1/automation/resources/offer'] = { status: 200, body: { data: [{ value: 'o_1', label: 'Agency Program' }] } };
	routes['GET /api/v1/automation/resources/affiliate_campaign'] = { status: 200, body: { data: [] } };
	const context = makeContext({});

	assert.deepEqual(await action.methods.loadOptions.loadPromo.call(context), [{ name: 'Black Friday timer', value: '3' }]);
	assert.deepEqual(await trigger.methods.loadOptions.loadOffer.call(context), [{ name: 'Agency Program', value: 'o_1' }]);
	assert.deepEqual(await action.methods.loadOptions.loadAffiliateCampaign.call(context), []);
});

test('editor values are typed the way the editor reads them', () => {
	const fields = [
		{ key: 'a', type: 'boolean' },
		{ key: 'b', type: 'number' },
		{ key: 'c', type: 'json' },
		{ key: 'd', type: 'string' },
		{ key: 'e', type: 'string' },
		{ key: 'f', type: 'string' },
	];
	const input = { a: 'yes', b: '12', c: '{"x":1}', d: '', e: [], f: ['1'] };

	assert.deepEqual(toEditorValues(fields, (key) => input[key]), { a: true, b: 12, c: { x: 1 }, f: ['1'] });
});

const propertiesFor = (node, parameter, key) =>
	node.description.properties.filter((property) => property.displayOptions?.show?.[parameter]?.includes(key));

test('every editor trigger and action in the catalog is in the nodes with all its fields', () => {
	assert.deepEqual(catalog.triggers.map((step) => step.key), editorCatalog.triggers.map((step) => step.key));
	assert.deepEqual(catalog.actions.map((step) => step.key), editorCatalog.actions.map((step) => step.key));

	const event = trigger.description.properties.find((property) => property.name === 'event');
	const operation = action.description.properties.find((property) => property.name === 'operation');

	for (const [list, parameter, option, node] of [
		[editorCatalog.triggers, 'event', event, trigger],
		[editorCatalog.actions, 'operation', operation, action],
	]) {
		for (const step of list) {
			const entry = option.options.find((candidate) => candidate.value === step.key);
			assert.equal(entry.name, step.label);
			assert.equal(entry.description, step.description);

			const shown = propertiesFor(node, parameter, step.key);
			assert.deepEqual(shown.map((property) => property.name), step.props.map((prop) => prop.key));
			shown.forEach((property, index) => {
				const prop = step.props[index];
				assert.equal(property.displayName, prop.label);
				assert.equal(property.required, Boolean(prop.required));
			});
		}
	}

	assert.ok(event.options.some((entry) => entry.value === event.default));
	assert.ok(operation.options.some((entry) => entry.value === operation.default));
});

test('dynamic fields use a load method that both nodes provide', () => {
	assert.deepEqual(catalog.resources.map((resource) => resource.key), editorCatalog.resources.map((resource) => resource.key));

	for (const node of [action, trigger]) {
		const dynamic = node.description.properties.filter((property) => property.typeOptions?.loadOptionsMethod);
		assert.ok(dynamic.length > 0);
		for (const property of dynamic) {
			assert.equal(typeof node.methods.loadOptions[property.typeOptions.loadOptionsMethod], 'function');
		}
	}
	assert.equal(propertiesFor(trigger, 'event', 'checkout.completed')[0].type, 'multiOptions');
	assert.equal(propertiesFor(action, 'operation', 'enroll_in_promo')[0].type, 'options');
});

test('choices and defaults come through', () => {
	const wait = propertiesFor(trigger, 'event', 'checkout.email_captured').find((property) => property.name === 'wait');
	assert.equal(wait.default, '1800');
	assert.deepEqual(wait.options[0], { name: '5 minutes', value: '300' });

	const orderId = propertiesFor(action, 'operation', 'send_receipt').find((property) => property.name === 'order_uuid');
	assert.equal(orderId.default, '={{ $json.invoice_ulid }}');
});

test('credentials: an API key with a /me test', () => {
	const api = new PlandalfApi();
	assert.equal(api.authenticate.properties.headers.Authorization, '=Bearer {{$credentials.apiKey}}');
	assert.equal(api.test.request.url, '/api/v1/me');
	assert.equal(api.properties.find((property) => property.name === 'host').default, 'https://admin.plandalf.dev');
});

test('the package is a community node package with no runtime dependencies', () => {
	const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

	assert.match(pkg.name, /^n8n-nodes-/);
	assert.ok(pkg.keywords.includes('n8n-community-node-package'));
	assert.equal(pkg.dependencies, undefined);
	for (const file of [...pkg.n8n.nodes, ...pkg.n8n.credentials]) {
		assert.ok(fs.existsSync(path.join(root, file)), `${file} is built`);
	}
});
