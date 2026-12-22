import type {
	Icon,
	IAuthenticateGeneric,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class PlandalfApi implements ICredentialType {
	name = 'plandalfApi';

	icon: Icon = { light: 'file:plandalf.svg', dark: 'file:plandalf.dark.svg' };

	displayName = 'Plandalf API';

	documentationUrl = 'https://github.com/plandalf/n8n-nodes-plandalf#credentials';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			description: 'Create one in Plandalf under Settings, then API keys',
		},
		{
			displayName: 'Host',
			name: 'host',
			type: 'string',
			default: 'https://admin.plandalf.dev',
			description: 'Leave as is, unless you are testing against another Plandalf server',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
				Accept: 'application/json',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: '={{String($credentials.host).replace(/\\/+$/, "")}}',
			url: '/api/v1/me',
		},
	};
}
