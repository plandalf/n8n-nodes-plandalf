import type {
	IExecuteFunctions,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import { catalog, showWhen, toEditorValues } from '../shared/catalog';
import { loadResourceOptions, PlandalfClient } from '../shared/client';

const loadOptions: Record<string, (this: ILoadOptionsFunctions) => Promise<INodePropertyOptions[]>> = {};
for (const resource of catalog.resources) {
	loadOptions[resource.method] = async function (this: ILoadOptionsFunctions) {
		return await loadResourceOptions(this, resource.key);
	};
}

export class Plandalf implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Plandalf',
		name: 'plandalf',
		icon: { light: 'file:plandalf.svg', dark: 'file:plandalf.dark.svg' },
		group: ['output'],
		version: [1],
		subtitle: '={{$parameter["operation"]}}',
		description: 'Run Plandalf automation actions: send emails and receipts, start deadline timers, invite partners',
		defaults: { name: 'Plandalf' },
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		usableAsTool: true,
		credentials: [{ name: 'plandalfApi', required: true }],
		properties: [
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				options: catalog.actions.map((action) => ({
					name: action.label,
					value: action.key,
					description: action.description,
					action: action.label,
				})),
				default: 'send_email',
			},
			...catalog.actions.flatMap((action) => showWhen('operation', action.key, action.properties)),
		],
	};

	methods = { loadOptions };

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const client = new PlandalfClient(this);
		const results: INodeExecutionData[] = [];

		for (let itemIndex = 0; itemIndex < items.length; itemIndex++) {
			try {
				const operation = this.getNodeParameter('operation', itemIndex) as string;
				const action = catalog.actions.find((candidate) => candidate.key === operation);
				if (!action) {
					throw new NodeOperationError(this.getNode(), `Unknown operation: ${operation}`, { itemIndex });
				}

				const input = toEditorValues(action.fields, (key) => this.getNodeParameter(key, itemIndex, undefined));
				const response = await client.request('POST', `/automation/actions/${action.key}`, { body: { input } });

				results.push({ json: response, pairedItem: { item: itemIndex } });
			} catch (error) {
				if (this.continueOnFail()) {
					results.push({ json: { error: error.message }, pairedItem: { item: itemIndex } });
				} else {
					const failure =
						error instanceof NodeApiError || error instanceof NodeOperationError
							? error
							: new NodeOperationError(this.getNode(), error as Error, { itemIndex });
					failure.context.itemIndex = itemIndex;
					throw failure;
				}
			}
		}

		return [results];
	}
}
