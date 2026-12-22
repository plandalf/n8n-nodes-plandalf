import type {
	IDataObject,
	IExecuteFunctions,
	IHookFunctions,
	IHttpRequestMethods,
	ILoadOptionsFunctions,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';

export type PlandalfContext = IExecuteFunctions | ILoadOptionsFunctions | IHookFunctions;

export const DEFAULT_HOST = 'https://admin.plandalf.dev';

interface RawResponse {
	status: number;
	body: IDataObject;
}

/** Plandalf's own wording for a failed call, with the field details the API adds on a 422. */
export const errorMessage = (status: number, body: IDataObject): string => {
	const text = typeof body.message === 'string' ? body.message : typeof body.error === 'string' ? body.error : '';

	if (status === 401) {
		return 'Plandalf did not accept this API key. Check the key in your Plandalf credentials.';
	}

	let message = text || `Plandalf returned HTTP ${status}.`;
	if (body.errors && typeof body.errors === 'object') {
		const details = Object.values(body.errors as IDataObject)
			.flat()
			.join(' ');
		if (details) {
			message = `${message} ${details}`;
		}
	}
	return message;
};

/** Calls Plandalf's REST API with the node's API key, which belongs to one organization. */
export class PlandalfClient {
	constructor(private readonly context: PlandalfContext) {}

	/** Runs a request and returns the status and body without judging it. */
	async raw(
		method: IHttpRequestMethods,
		path: string,
		options: { body?: IDataObject; qs?: IDataObject } = {},
	): Promise<RawResponse> {
		const credentials = await this.context.getCredentials('plandalfApi');
		const host = String(credentials.host || DEFAULT_HOST)
			.trim()
			.replace(/\/+$/, '');
		return await this.send(method, `${host}/api/v1${path}`, options);
	}

	/** Runs a request and throws Plandalf's message when it fails. */
	async request(
		method: IHttpRequestMethods,
		path: string,
		options: { body?: IDataObject; qs?: IDataObject } = {},
	): Promise<IDataObject> {
		const response = await this.raw(method, path, options);
		if (response.status >= 400) {
			throw this.apiError(response);
		}
		return response.body;
	}

	apiError(response: RawResponse): NodeApiError {
		return new NodeApiError(this.context.getNode(), response.body as JsonObject, {
			message: errorMessage(response.status, response.body),
			httpCode: String(response.status),
		});
	}

	private async send(
		method: IHttpRequestMethods,
		url: string,
		options: { body?: IDataObject; qs?: IDataObject },
	): Promise<RawResponse> {
		const context = this.context as IExecuteFunctions;

		const response = await context.helpers.httpRequestWithAuthentication.call(context, 'plandalfApi', {
			method,
			url,
			headers: { Accept: 'application/json' },
			body: options.body,
			qs: options.qs,
			json: true,
			returnFullResponse: true,
			ignoreHttpStatusErrors: true,
		});
		return { status: Number(response.statusCode), body: (response.body || {}) as IDataObject };
	}
}

/** The dropdown behind an editor resource (offers, deadline timers, partner campaigns). */
export const loadResourceOptions = async (
	context: ILoadOptionsFunctions,
	resource: string,
): Promise<Array<{ name: string; value: string }>> => {
	const response = await new PlandalfClient(context).request('GET', `/automation/resources/${resource}`);
	const rows = (response.data || []) as Array<{ value: string | number; label: string }>;

	return rows.map((row) => ({ name: row.label, value: String(row.value) }));
};
