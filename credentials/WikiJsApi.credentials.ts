import type { IAuthenticateGeneric, Icon, ICredentialTestRequest, ICredentialType, INodeProperties } from 'n8n-workflow';

export class WikiJsApi implements ICredentialType {
	name = 'wikiJsApi';
	displayName = 'Wiki.js API';
	icon: Icon = { light: 'file:../icons/wikijs.svg', dark: 'file:../icons/wikijs.svg' };
	documentationUrl = 'https://docs.requarks.io/dev/api';

	properties: INodeProperties[] = [
		{
			displayName: 'Base URL',
			name: 'url',
			type: 'string',
			default: '',
			placeholder: 'https://wiki.example.com',
			required: true,
			description: 'Wiki.js instance URL, without a trailing slash',
		},
		{
			displayName: 'API Token',
			name: 'apiToken',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '={{"Bearer " + $credentials.apiToken}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			url: '={{$credentials.url.endsWith("/") ? $credentials.url.slice(0, -1) : $credentials.url}}/_api/users/profile',
			method: 'GET',
		},
	};
}