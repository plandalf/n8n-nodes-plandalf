import type {
	IDataObject,
	IHookFunctions,
	ILoadOptionsFunctions,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
	IWebhookFunctions,
	IWebhookResponseData,
} from 'n8n-workflow';
import { NodeConnectionTypes } from 'n8n-workflow';
import { catalog, showWhen, toEditorValues } from '../shared/catalog';
import { loadResourceOptions, PlandalfClient } from '../shared/client';

const loadOptions: Record<string, (this: ILoadOptionsFunctions) => Promise<INodePropertyOptions[]>> = {};
for (const resource of catalog.resources) {
	loadOptions[resource.method] = async function (this: ILoadOptionsFunctions) {
		return await loadResourceOptions(this, resource.key);
	};
}

const clientFor = (context: IHookFunctions): PlandalfClient =>
	new PlandalfClient(context);

const removeSubscription = async (context: IHookFunctions, id: string): Promise<boolean> => {
	// 404 means the endpoint is already gone, which is what turning the workflow off wants.
	const response = await clientFor(context).raw('DELETE', `/webhook_endpoints/${id}`);
	return response.status < 400 || response.status === 404;
};

export class PlandalfTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Plandalf Trigger',
		name: 'plandalfTrigger',
		icon: { light: 'file:plandalf.svg', dark: 'file:plandalf.dark.svg' },
		group: ['trigger'],
		version: [1],
		subtitle: '={{$parameter["event"]}}',
		description: 'Starts a workflow when something happens in Plandalf, such as a paid invoice or an abandoned cart',
		defaults: { name: 'Plandalf Trigger' },
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'plandalfApi', required: true }],
		webhooks: [
			{
				name: 'default',
				httpMethod: 'POST',
				responseMode: 'onReceived',
				path: 'webhook',
			},
		],
		properties: [
			{
				displayName: 'Event',
				name: 'event',
				type: 'options',
				noDataExpression: true,
				options: catalog.triggers.map((trigger) => ({
					name: trigger.label,
					value: trigger.key,
					description: trigger.description,
				})),
				default: 'checkout.completed',
			},
			...catalog.triggers.flatMap((trigger) => showWhen('event', trigger.key, trigger.properties)),
		],
	};

	methods = { loadOptions };

	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				const data = this.getWorkflowStaticData('node');
				return Boolean(data.subscriptionId) && data.webhookUrl === this.getNodeWebhookUrl('default');
			},

			async create(this: IHookFunctions): Promise<boolean> {
				const data = this.getWorkflowStaticData('node');
				const webhookUrl = this.getNodeWebhookUrl('default') as string;

				if (data.subscriptionId) {
					// A leftover subscription for an older webhook URL (test and production URLs differ).
					await removeSubscription(this, String(data.subscriptionId));
					delete data.subscriptionId;
					delete data.webhookUrl;
				}

				const eventKey = this.getNodeParameter('event') as string;
				const trigger = catalog.triggers.find((candidate) => candidate.key === eventKey);
				if (!trigger) {
					return false;
				}

				const configuration = toEditorValues(trigger.fields, (key) => this.getNodeParameter(key, undefined));
				const response = await clientFor(this).request('POST', `/automation/triggers/${trigger.key}/subscriptions`, {
					body: {
						url: webhookUrl,
						configuration,
						description: `n8n: ${trigger.label}`,
					},
				});

				data.subscriptionId = String(response.id);
				data.webhookUrl = webhookUrl;
				return true;
			},

			async delete(this: IHookFunctions): Promise<boolean> {
				const data = this.getWorkflowStaticData('node');
				if (!data.subscriptionId) {
					return true;
				}

				if (!(await removeSubscription(this, String(data.subscriptionId)))) {
					return false;
				}

				delete data.subscriptionId;
				delete data.webhookUrl;
				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const event = this.getBodyData() as IDataObject;
		const eventKey = this.getNodeParameter('event') as string;

		if (event.trigger && event.trigger !== eventKey) {
			return { webhookResponse: 'ignored' };
		}

		const data = (event.data || {}) as IDataObject;
		const object = (data.object || {}) as IDataObject;

		return { workflowData: [this.helpers.returnJsonArray({ id: event.id, ...object } as IDataObject)] };
	}
}
