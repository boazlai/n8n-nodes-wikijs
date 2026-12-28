import {
	NodeConnectionTypes,
	NodeOperationError,
	type IDataObject,
	type IExecuteSingleFunctions,
	type IHttpRequestOptions,
	type ILoadOptionsFunctions,
	type IN8nHttpFullResponse,
	type INodeExecutionData,
	type INodePropertyOptions,
	type INodeType,
	type INodeTypeDescription,
} from 'n8n-workflow';

type WikiSite = {
	id: string;
	title: string;
	hostname?: string;
};

type WikiPage = {
	id: string;
	path: string;
	title: string;
};

type TreeEntry = {
	id: string;
	type: 'folder' | 'page' | 'asset';
	folderPath: string;
	fileName: string;
	title: string;
};

function generatePathHash(value: string, seed = 0): string {
	let first = 0xdeadbeef ^ seed;
	let second = 0x41c6ce57 ^ seed;
	for (let index = 0; index < value.length; index++) {
		const character = value.charCodeAt(index);
		first = Math.imul(first ^ character, 2654435761);
		second = Math.imul(second ^ character, 1597334677);
	}
	first = Math.imul(first ^ (first >>> 16), 2246822507);
	first ^= Math.imul(second ^ (second >>> 13), 3266489909);
	second = Math.imul(second ^ (second >>> 16), 2246822507);
	second ^= Math.imul(first ^ (first >>> 13), 3266489909);
	return (4294967296 * (2097151 & second) + (first >>> 0)).toString(16);
}

async function prepareGetRequest(
	this: IExecuteSingleFunctions,
	requestOptions: IHttpRequestOptions,
): Promise<IHttpRequestOptions> {
	const siteId = this.getNodeParameter('siteId') as string;
	const targetType = this.getNodeParameter('targetType') as string;
	const pageSegment =
		targetType === 'pageId'
			? (this.getNodeParameter('pageId') as string)
			: generatePathHash(this.getNodeParameter('targetPath') as string);
	return {
		...requestOptions,
		url: `/_api/sites/${encodeURIComponent(siteId)}/pages/${encodeURIComponent(pageSegment)}`,
		qs: { ...(requestOptions.qs ?? {}), withContent: true },
	};
}

async function resolvePageIdFromPath(
	this: IExecuteSingleFunctions,
	siteId: string,
	pagePath: string,
): Promise<string> {
	const credentials = await this.getCredentials('wikiJsApi');
	const baseUrl = String(credentials.url).replace(/\/$/, '');
	const pages = (await this.helpers.httpRequestWithAuthentication.call(this, 'wikiJsApi', {
		method: 'GET',
		url: `${baseUrl}/_api/sites/${encodeURIComponent(siteId)}/tree/pages`,
		qs: { limit: 1000, depth: 10 },
		json: true,
	})) as WikiPage[];
	const page = pages.find((entry) => entry.path === pagePath);
		if (!page) throw new NodeOperationError(this.getNode(), `No page found at path "${pagePath}"`);
	return page.id;
}

async function prepareTargetRequest(
	this: IExecuteSingleFunctions,
	requestOptions: IHttpRequestOptions,
): Promise<IHttpRequestOptions> {
	const siteId = this.getNodeParameter('siteId') as string;
	const targetType = this.getNodeParameter('targetType') as string;
	let pageId: string;
	if (targetType === 'pageId') {
		pageId = this.getNodeParameter('pageId') as string;
	} else {
		pageId = await resolvePageIdFromPath.call(this, siteId, this.getNodeParameter('targetPath') as string);
	}
	return {
		...requestOptions,
		url: `/_api/sites/${encodeURIComponent(siteId)}/pages/${encodeURIComponent(pageId)}`,
	};
}

function treeEntryPath(entry: TreeEntry): string {
	return entry.folderPath ? `${entry.folderPath}/${entry.fileName}` : entry.fileName;
}

async function resolveAssetIdFromPath(
	this: IExecuteSingleFunctions,
	siteId: string,
	assetPath: string,
): Promise<string> {
	const credentials = await this.getCredentials('wikiJsApi');
	const baseUrl = String(credentials.url).replace(/\/$/, '');
	const entries = (await this.helpers.httpRequestWithAuthentication.call(this, 'wikiJsApi', {
		method: 'GET',
		url: `${baseUrl}/_api/sites/${encodeURIComponent(siteId)}/tree`,
		qs: { types: 'asset', limit: 1000, depth: 10 },
		json: true,
	})) as TreeEntry[];
	const entry = entries.find((item) => treeEntryPath(item) === assetPath);
	if (!entry) throw new NodeOperationError(this.getNode(), `No asset found at path "${assetPath}"`);
	return entry.id;
}

async function resolveFolderIdFromPath(
	this: IExecuteSingleFunctions,
	siteId: string,
	folderPath: string,
): Promise<string> {
	const credentials = await this.getCredentials('wikiJsApi');
	const baseUrl = String(credentials.url).replace(/\/$/, '');
	const entries = (await this.helpers.httpRequestWithAuthentication.call(this, 'wikiJsApi', {
		method: 'GET',
		url: `${baseUrl}/_api/sites/${encodeURIComponent(siteId)}/tree`,
		qs: { types: 'folder', limit: 1000, depth: 10 },
		json: true,
	})) as TreeEntry[];
	const entry = entries.find((item) => treeEntryPath(item) === folderPath);
	if (!entry) throw new NodeOperationError(this.getNode(), `No folder found at path "${folderPath}"`);
	return entry.id;
}

async function resolveAssetTargetId(
	this: IExecuteSingleFunctions,
	siteId: string,
): Promise<string> {
	const targetType = this.getNodeParameter('assetTargetType') as string;
	if (targetType === 'id') return this.getNodeParameter('assetId') as string;
	return resolveAssetIdFromPath.call(this, siteId, this.getNodeParameter('assetPath') as string);
}

async function resolveFolderTargetId(
	this: IExecuteSingleFunctions,
	siteId: string,
): Promise<string> {
	const targetType = this.getNodeParameter('folderTargetType') as string;
	if (targetType === 'id') return this.getNodeParameter('folderId') as string;
	return resolveFolderIdFromPath.call(this, siteId, this.getNodeParameter('folderPath') as string);
}

async function prepareAssetGetRequest(
	this: IExecuteSingleFunctions,
	requestOptions: IHttpRequestOptions,
): Promise<IHttpRequestOptions> {
	const siteId = this.getNodeParameter('siteId') as string;
	const assetId = await resolveAssetTargetId.call(this, siteId);
	const download = this.getNodeParameter('assetDownload') as boolean;
	return {
		...requestOptions,
		url: `/_api/sites/${encodeURIComponent(siteId)}/assets/${encodeURIComponent(assetId)}${download ? '/content' : ''}`,
		encoding: download ? 'arraybuffer' : requestOptions.encoding,
	};
}

async function prepareAssetTargetRequest(
	this: IExecuteSingleFunctions,
	requestOptions: IHttpRequestOptions,
): Promise<IHttpRequestOptions> {
	const siteId = this.getNodeParameter('siteId') as string;
	const assetId = await resolveAssetTargetId.call(this, siteId);
	return {
		...requestOptions,
		url: `/_api/sites/${encodeURIComponent(siteId)}/assets/${encodeURIComponent(assetId)}`,
	};
}

async function prepareFolderTargetRequest(
	this: IExecuteSingleFunctions,
	requestOptions: IHttpRequestOptions,
): Promise<IHttpRequestOptions> {
	const siteId = this.getNodeParameter('siteId') as string;
	const folderId = await resolveFolderTargetId.call(this, siteId);
	return {
		...requestOptions,
		url: `/_api/sites/${encodeURIComponent(siteId)}/tree/folders/${encodeURIComponent(folderId)}`,
	};
}

async function prepareAssetUpload(
	this: IExecuteSingleFunctions,
	requestOptions: IHttpRequestOptions,
): Promise<IHttpRequestOptions> {
	const inputMethod = this.getNodeParameter('assetInputMethod') as string;
	let mimeType = (this.getNodeParameter('assetMimeType') as string) || 'application/octet-stream';
	let buffer: Buffer;
	if (inputMethod === 'binaryData') {
		const propertyName = this.getNodeParameter('assetBinaryProperty') as string;
		const binary = this.helpers.assertBinaryData(propertyName, 0);
		buffer = await this.helpers.getBinaryDataBuffer(propertyName, 0);
		if (binary.mimeType) mimeType = binary.mimeType;
	} else {
		const base64 = this.getNodeParameter('assetBase64') as string;
		buffer = Buffer.from(base64, 'base64');
	}
	return {
		...requestOptions,
		body: buffer,
		headers: { ...(requestOptions.headers as IDataObject), 'Content-Type': mimeType },
	};
}

export class WikiJs implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Wiki.js',
		name: 'wikiJs',
		icon: { light: 'file:../../icons/wikijs.svg', dark: 'file:../../icons/wikijs.svg' },
		group: ['output'],
		version: 1,
		subtitle: '={{$parameter["resource"] === "asset" ? $parameter["assetOperation"] : $parameter["resource"] === "folder" ? $parameter["folderOperation"] : $parameter["operation"]}}',
		description: 'Work with Wiki.js pages, assets, and folders',
		defaults: { name: 'Wiki.js' },
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'wikiJsApi', required: true }],
		requestDefaults: {
			baseURL: '={{$credentials.url.endsWith("/") ? $credentials.url.slice(0, -1) : $credentials.url}}',
			headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
		},
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Page', value: 'page' },
					{ name: 'Asset', value: 'asset' },
					{ name: 'Folder', value: 'folder' },
				],
				default: 'page',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['page'] } },
				options: [
					{
						name: 'Create',
						value: 'create',
						action: 'Create a page',
						description: 'Create a single page',
						routing: {
							request: {
								method: 'POST',
								url: '=/_api/sites/{{ toPathSegment($parameter.siteId) }}/pages',
							},
						},
					},
					{
						name: 'Get',
						value: 'get',
						action: 'Get a page',
						description: 'Get a single page',
						routing: {
							request: {
								method: 'GET',
								url: '=/_api/sites/{{ toPathSegment($parameter.siteId) }}/pages',
							},
							send: { preSend: [prepareGetRequest] },
								output: {
									postReceive: [
										async function (
											this: IExecuteSingleFunctions,
											data: INodeExecutionData[],
										): Promise<INodeExecutionData[]> {
											if (this.getNodeParameter('returnProperties')) return data;
											return data.map((item) => {
												const page = item.json as IDataObject;
												return {
													...item,
													json: {
														id: page.id ?? null,
														path: page.path ?? null,
														title: page.title ?? null,
														description: page.description ?? null,
														tags: page.tags ?? [],
														render: page.render ?? null,
														content: page.content ?? null,
													},
												};
												});
											},
									],
								},
						},
					},
					{
						name: 'Get Many',
						value: 'getAll',
						action: 'Get many pages',
						description: 'Get many pages under a path',
						routing: {
							request: {
								method: 'GET',
								url: '=/_api/sites/{{ toPathSegment($parameter.siteId) }}/tree/pages',
							},
						},
					},
					{
						name: 'Update',
						value: 'update',
						action: 'Update a page',
						description: 'Update fields of a single page',
						routing: {
							request: {
								method: 'PATCH',
								url: '=/_api/sites/{{ toPathSegment($parameter.siteId) }}/pages',
							},
							send: { preSend: [prepareTargetRequest] },
						},
					},
					{
						name: 'Delete',
						value: 'delete',
						action: 'Delete a page',
						description: 'Delete a single page by ID',
						routing: {
							request: {
								method: 'DELETE',
								url: '=/_api/sites/{{ toPathSegment($parameter.siteId) }}/pages',
							},
							send: { preSend: [prepareTargetRequest] },
							output: {
								postReceive: [
									async function (): Promise<INodeExecutionData[]> {
										return [{ json: { success: true } }];
									},
								],
							},
						},
					},
				],
				default: 'get',
			},
			{
				displayName: 'Operation',
				name: 'assetOperation',
				type: 'options',
				noDataExpression: true,
				required: true,
				displayOptions: { show: { resource: ['asset'] } },
				options: [
					{
						name: 'Create',
						value: 'assetCreate',
						action: 'Upload an asset',
						description: 'Upload a new asset',
						routing: {
							request: {
								method: 'POST',
								url: '=/_api/sites/{{ toPathSegment($parameter.siteId) }}/assets',
							},
							send: { preSend: [prepareAssetUpload] },
						},
					},
					{
						name: 'Get Many',
						value: 'assetGetAll',
						action: 'Get many assets',
						description: 'Get many assets in the wiki',
						routing: {
							request: {
								method: 'GET',
								url: '=/_api/sites/{{ toPathSegment($parameter.siteId) }}/tree',
								qs: { types: 'asset' },
							},
						},
					},
					{
						name: 'Get',
						value: 'assetGet',
						action: 'Get an asset',
						description: 'Get a single asset',
						routing: {
							request: {
								method: 'GET',
								url: '=/_api/sites/{{ toPathSegment($parameter.siteId) }}/assets',
							},
							send: { preSend: [prepareAssetGetRequest] },
							output: {
								postReceive: [
									async function (
										this: IExecuteSingleFunctions,
										data: INodeExecutionData[],
										response: IN8nHttpFullResponse,
									): Promise<INodeExecutionData[]> {
										if (!(this.getNodeParameter('assetDownload') as boolean)) return data;
										const buffer = response.body as Buffer;
										const mimeType = String(response.headers?.['content-type'] ?? 'application/octet-stream');
										const disposition = String(response.headers?.['content-disposition'] ?? '');
										const match = /filename="?([^";]+)"?/.exec(disposition);
										const fileName = match ? match[1] : 'asset';
										const binary = await this.helpers.prepareBinaryData(buffer, fileName, mimeType);
										return [{ json: { fileName, mimeType, size: buffer.length }, binary: { data: binary } }];
									},
								],
							},
						},
					},
					{
						name: 'Update',
						value: 'assetUpdate',
						action: 'Rename or move an asset',
						description: 'Rename an asset or move it to another folder',
						routing: {
							request: {
								method: 'PATCH',
								url: '=/_api/sites/{{ toPathSegment($parameter.siteId) }}/assets',
							},
							send: { preSend: [prepareAssetTargetRequest] },
						},
					},
					{
						name: 'Delete',
						value: 'assetDelete',
						action: 'Delete an asset',
						description: 'Delete a single asset',
						routing: {
							request: {
								method: 'DELETE',
								url: '=/_api/sites/{{ toPathSegment($parameter.siteId) }}/assets',
							},
							send: { preSend: [prepareAssetTargetRequest] },
							output: {
								postReceive: [
									async function (): Promise<INodeExecutionData[]> {
										return [{ json: { success: true } }];
									},
								],
							},
						},
					},
				],
				default: 'assetGetAll',
			},
			{
				displayName: 'Operation',
				name: 'folderOperation',
				type: 'options',
				noDataExpression: true,
				required: true,
				displayOptions: { show: { resource: ['folder'] } },
				options: [
					{
						name: 'Create',
						value: 'folderCreate',
						action: 'Create a folder',
						description: 'Create a new folder',
						routing: {
							request: {
								method: 'POST',
								url: '=/_api/sites/{{ toPathSegment($parameter.siteId) }}/tree/folders',
							},
						},
					},
					{
						name: 'Get Many',
						value: 'folderGetAll',
						action: 'Get many folders',
						description: 'Get many folders in the wiki',
						routing: {
							request: {
								method: 'GET',
								url: '=/_api/sites/{{ toPathSegment($parameter.siteId) }}/tree',
								qs: { types: 'folder' },
							},
						},
					},
					{
						name: 'Get',
						value: 'folderGet',
						action: 'Get a folder',
						description: 'Get a single folder',
						routing: {
							request: {
								method: 'GET',
								url: '=/_api/sites/{{ toPathSegment($parameter.siteId) }}/tree/folders',
							},
							send: { preSend: [prepareFolderTargetRequest] },
						},
					},
					{
						name: 'Update',
						value: 'folderUpdate',
						action: 'Rename a folder',
						description: 'Rename a folder',
						routing: {
							request: {
								method: 'PATCH',
								url: '=/_api/sites/{{ toPathSegment($parameter.siteId) }}/tree/folders',
							},
							send: { preSend: [prepareFolderTargetRequest] },
						},
					},
					{
						name: 'Delete',
						value: 'folderDelete',
						action: 'Delete a folder',
						description: 'Delete a folder',
						routing: {
							request: {
								method: 'DELETE',
								url: '=/_api/sites/{{ toPathSegment($parameter.siteId) }}/tree/folders',
							},
							send: { preSend: [prepareFolderTargetRequest] },
							output: {
								postReceive: [
									async function (): Promise<INodeExecutionData[]> {
										return [{ json: { success: true } }];
									},
								],
							},
						},
					},
				],
				default: 'folderGetAll',
			},
			{
				displayName: 'Site Name or ID',
				name: 'siteId',
				type: 'options',
				typeOptions: { loadOptionsMethod: 'getSites' },
				default: '',
				required: true,
				description: 'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
			},
			{
				displayName: 'Select By',
				name: 'targetType',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Page ID', value: 'pageId' },
					{ name: 'Page Path', value: 'path' },
				],
				default: 'pageId',
				required: true,
				displayOptions: { show: { operation: ['get', 'update', 'delete'] } },
				description: 'Whether to select the page by ID or by path',
			},
			{
				displayName: 'Page ID',
				name: 'pageId',
				type: 'string',
				default: '',
				required: true,
				displayOptions: { show: { operation: ['get', 'update', 'delete'], targetType: ['pageId'] } },
				description: 'UUID of the page',
			},
			{
				displayName: 'Page Path Name or ID',
				name: 'targetPath',
				type: 'options',
				typeOptions: {
					loadOptionsMethod: 'getPages',
					loadOptionsDependsOn: ['siteId'],
				},
				default: '',
				required: true,
				displayOptions: { show: { operation: ['get', 'update', 'delete'], targetType: ['path'] } },
				description: 'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
			},
			{
				displayName: 'Path',
				name: 'listPath',
				type: 'string',
				default: '/',
				required: true,
				displayOptions: { show: { operation: ['getAll'] } },
				description: 'Folder path to list pages under. Use / for the site root.',
				routing: { send: { type: 'query', property: 'path' } },
			},
			{
				displayName: 'Depth',
				name: 'depth',
				type: 'number',
				typeOptions: { numberPrecision: 0, minValue: 0 },
				default: 10,
				required: true,
				displayOptions: { show: { operation: ['getAll'] } },
				description: 'How many folder levels below the path to include',
				routing: { send: { type: 'query', property: 'depth' } },
			},
			{
				displayName: 'Limit',
				name: 'pageLimit',
				type: 'number',
				typeOptions: { numberPrecision: 0, minValue: 1, maxValue: 1000 },
				default: 1000,
				required: true,
				displayOptions: { show: { operation: ['getAll'] } },
				description: 'Max number of results to return',
				routing: { send: { type: 'query', property: 'limit' } },
			},
			{
				displayName: 'Path',
				name: 'path',
				type: 'string',
				default: '',
				required: true,
				displayOptions: { show: { operation: ['create'] } },
				description: 'Page path without a leading slash',
				routing: { send: { type: 'body', property: 'path' } },
			},
			{
				displayName: 'Title',
				name: 'title',
				type: 'string',
				default: '',
				required: true,
				displayOptions: { show: { operation: ['create'] } },
				routing: { send: { type: 'body', property: 'title' } },
			},
			{
				displayName: 'Editor',
				name: 'editor',
				type: 'hidden',
				default: 'markdown',
				routing: { send: { type: 'body', property: 'editor' } },
			},
			{
				displayName: 'Content',
				name: 'content',
				type: 'string',
				typeOptions: { rows: 6 },
				default: '',
				required: true,
				displayOptions: { show: { operation: ['create'] } },
				description: 'Page source in the selected editor format',
				routing: { send: { type: 'body', property: 'content' } },
			},
			{
				displayName: 'Return Page Properties',
				name: 'returnProperties',
				type: 'boolean',
				default: false,
				required: true,
				displayOptions: { show: { operation: ['get'] } },
				description: 'Whether to return all page properties in addition to the standard fields',
			},
			{
				displayName: 'Additional Fields',
				name: 'additionalFields',
				type: 'collection',
				placeholder: 'Add Field',
				default: {},
				displayOptions: { show: { operation: ['create'] } },
				options: [
					{ displayName: 'Description', name: 'description', type: 'string', default: '', routing: { send: { type: 'body', property: 'description' } } },
					{ displayName: 'Locale', name: 'locale', type: 'string', default: '', description: 'Uses the site primary locale when omitted', routing: { send: { type: 'body', property: 'locale' } } },
					{ displayName: 'Publish State', name: 'publishState', type: 'options', options: [{ name: 'Draft', value: 'draft' }, { name: 'Published', value: 'published' }, { name: 'Scheduled', value: 'scheduled' }], default: 'draft', routing: { send: { type: 'body', property: 'publishState' } } },
					{ displayName: 'Tags', name: 'tags', type: 'collection', typeOptions: { multipleValues: true, multipleValueButtonText: 'Add Tag' }, default: { tag: '' }, description: 'Tags to add to the page', routing: { send: { type: 'body', property: 'tags', value: '={{$value.map((data) => data.tag)}}' } }, options: [{ displayName: 'Tag', name: 'tag', type: 'string', default: '' }] },
				],
			},
			{
				displayName: 'Update Fields',
				name: 'updateFields',
				type: 'collection',
				placeholder: 'Add Field',
				default: {},
				displayOptions: { show: { operation: ['update'] } },
				options: [
					{ displayName: 'Content', name: 'content', type: 'string', typeOptions: { rows: 6 }, default: '', routing: { send: { type: 'body', property: 'content' } } },
					{ displayName: 'Description', name: 'description', type: 'string', default: '', routing: { send: { type: 'body', property: 'description' } } },
					{ displayName: 'Editor', name: 'editor', type: 'string', default: 'markdown', routing: { send: { type: 'body', property: 'editor' } } },
					{ displayName: 'Locale', name: 'locale', type: 'string', default: '', routing: { send: { type: 'body', property: 'locale' } } },
					{ displayName: 'Path', name: 'path', type: 'string', default: '', routing: { send: { type: 'body', property: 'path' } } },
					{ displayName: 'Publish State', name: 'publishState', type: 'options', options: [{ name: 'Draft', value: 'draft' }, { name: 'Published', value: 'published' }, { name: 'Scheduled', value: 'scheduled' }], default: 'draft', routing: { send: { type: 'body', property: 'publishState' } } },
					{ displayName: 'Rendered HTML', name: 'render', type: 'string', typeOptions: { rows: 6 }, default: '', routing: { send: { type: 'body', property: 'render' } } },
					{ displayName: 'Tags', name: 'tags', type: 'collection', typeOptions: { multipleValues: true, multipleValueButtonText: 'Add Tag' }, default: { tag: '' }, description: 'Tags to set on the page', routing: { send: { type: 'body', property: 'tags', value: '={{$value.map((data) => data.tag)}}' } }, options: [{ displayName: 'Tag', name: 'tag', type: 'string', default: '' }] },
					{ displayName: 'Title', name: 'title', type: 'string', default: '', routing: { send: { type: 'body', property: 'title' } } },
				],
			},
			{
				displayName: 'Select By',
				name: 'assetTargetType',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Asset ID', value: 'id' },
					{ name: 'Asset Path', value: 'path' },
				],
				default: 'id',
				required: true,
				displayOptions: { show: { resource: ['asset'], assetOperation: ['assetGet', 'assetUpdate', 'assetDelete'] } },
				description: 'Whether to select the asset by ID or by path',
			},
			{
				displayName: 'Asset ID',
				name: 'assetId',
				type: 'string',
				default: '',
				required: true,
				displayOptions: { show: { resource: ['asset'], assetOperation: ['assetGet', 'assetUpdate', 'assetDelete'], assetTargetType: ['id'] } },
				description: 'UUID of the asset',
			},
			{
				displayName: 'Asset Path Name or ID',
				name: 'assetPath',
				type: 'options',
				typeOptions: {
					loadOptionsMethod: 'getAssetPaths',
					loadOptionsDependsOn: ['siteId'],
				},
				default: '',
				required: true,
				displayOptions: { show: { resource: ['asset'], assetOperation: ['assetGet', 'assetUpdate', 'assetDelete'], assetTargetType: ['path'] } },
				description: 'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
			},
			{
				displayName: 'Download Binary',
				name: 'assetDownload',
				type: 'boolean',
				default: false,
				required: true,
				displayOptions: { show: { resource: ['asset'], assetOperation: ['assetGet'] } },
				description: 'Whether to download the asset content as binary data',
			},
			{
				displayName: 'Input Method',
				name: 'assetInputMethod',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Binary Data', value: 'binaryData' },
					{ name: 'Base64', value: 'base64' },
				],
				default: 'binaryData',
				required: true,
				displayOptions: { show: { resource: ['asset'], assetOperation: ['assetCreate'] } },
				description: 'How the asset content is provided',
			},
			{
				displayName: 'Binary Property',
				name: 'assetBinaryProperty',
				type: 'string',
				default: 'data',
				required: true,
				displayOptions: { show: { resource: ['asset'], assetOperation: ['assetCreate'], assetInputMethod: ['binaryData'] } },
				description: 'Name of the binary property containing the file',
			},
			{
				displayName: 'Base64 Data',
				name: 'assetBase64',
				type: 'string',
				typeOptions: { rows: 4 },
				default: '',
				required: true,
				displayOptions: { show: { resource: ['asset'], assetOperation: ['assetCreate'], assetInputMethod: ['base64'] } },
				description: 'Base64-encoded file content',
			},
			{
				displayName: 'File Name',
				name: 'assetFileName',
				type: 'string',
				default: '',
				required: true,
				displayOptions: { show: { resource: ['asset'], assetOperation: ['assetCreate'] } },
				description: 'Name of the file to create, including extension',
				routing: { send: { type: 'query', property: 'fileName' } },
			},
			{
				displayName: 'MIME Type',
				name: 'assetMimeType',
				type: 'string',
				default: 'application/octet-stream',
				required: true,
				displayOptions: { show: { resource: ['asset'], assetOperation: ['assetCreate'], assetInputMethod: ['base64'] } },
				description: 'MIME type of the content',
			},
			{
				displayName: 'Additional Fields',
				name: 'assetUploadOptions',
				type: 'collection',
				placeholder: 'Add Field',
				default: {},
				displayOptions: { show: { resource: ['asset'], assetOperation: ['assetCreate'] } },
				options: [
					{ displayName: 'Folder Path', name: 'assetFolderPath', type: 'string', default: '', description: 'Path of the folder to upload into, empty for the site root', routing: { send: { type: 'query', property: 'folderPath' } } },
					{ displayName: 'Locale', name: 'assetLocale', type: 'string', default: '', description: 'Locale of the asset, uses the site primary locale when omitted', routing: { send: { type: 'query', property: 'locale' } } },
				],
			},
			{
				displayName: 'Path',
				name: 'assetListPath',
				type: 'string',
				default: '/',
				required: true,
				displayOptions: { show: { resource: ['asset'], assetOperation: ['assetGetAll'] } },
				description: 'Folder path to list assets under. Use / for the site root.',
				routing: { send: { type: 'query', property: 'parentPath' } },
			},
			{
				displayName: 'Depth',
				name: 'assetDepth',
				type: 'number',
				typeOptions: { numberPrecision: 0, minValue: 0 },
				default: 10,
				required: true,
				displayOptions: { show: { resource: ['asset'], assetOperation: ['assetGetAll'] } },
				description: 'How many folder levels below the path to include',
				routing: { send: { type: 'query', property: 'depth' } },
			},
			{
				displayName: 'Limit',
				name: 'assetLimit',
				type: 'number',
				typeOptions: { numberPrecision: 0, minValue: 1, maxValue: 1000 },
				default: 1000,
				required: true,
				displayOptions: { show: { resource: ['asset'], assetOperation: ['assetGetAll'] } },
				description: 'Max number of results to return',
				routing: { send: { type: 'query', property: 'limit' } },
			},
			{
				displayName: 'Rename or Move Fields',
				name: 'assetFields',
				type: 'collection',
				placeholder: 'Add Field',
				default: {},
				displayOptions: { show: { resource: ['asset'], assetOperation: ['assetUpdate'] } },
				options: [
					{ displayName: 'File Name', name: 'fileName', type: 'string', default: '', routing: { send: { type: 'body', property: 'fileName' } } },
					{ displayName: 'Folder Path', name: 'folderPath', type: 'string', default: '', routing: { send: { type: 'body', property: 'folderPath' } } },
					{ displayName: 'Locale', name: 'locale', type: 'string', default: '', routing: { send: { type: 'body', property: 'locale' } } },
				],
			},
			{
				displayName: 'Select By',
				name: 'folderTargetType',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Folder ID', value: 'id' },
					{ name: 'Folder Path', value: 'path' },
				],
				default: 'id',
				required: true,
				displayOptions: { show: { resource: ['folder'], folderOperation: ['folderGet', 'folderUpdate', 'folderDelete'] } },
				description: 'Whether to select the folder by ID or by path',
			},
			{
				displayName: 'Folder ID',
				name: 'folderId',
				type: 'string',
				default: '',
				required: true,
				displayOptions: { show: { resource: ['folder'], folderOperation: ['folderGet', 'folderUpdate', 'folderDelete'], folderTargetType: ['id'] } },
				description: 'UUID of the folder',
			},
			{
				displayName: 'Folder Path Name or ID',
				name: 'folderPath',
				type: 'options',
				typeOptions: {
					loadOptionsMethod: 'getFolderPaths',
					loadOptionsDependsOn: ['siteId'],
				},
				default: '',
				required: true,
				displayOptions: { show: { resource: ['folder'], folderOperation: ['folderGet', 'folderUpdate', 'folderDelete'], folderTargetType: ['path'] } },
				description: 'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
			},
			{
				displayName: 'Path',
				name: 'folderListPath',
				type: 'string',
				default: '/',
				required: true,
				displayOptions: { show: { resource: ['folder'], folderOperation: ['folderGetAll'] } },
				description: 'Folder path to list folders under. Use / for the site root.',
				routing: { send: { type: 'query', property: 'parentPath' } },
			},
			{
				displayName: 'Depth',
				name: 'folderDepth',
				type: 'number',
				typeOptions: { numberPrecision: 0, minValue: 0 },
				default: 10,
				required: true,
				displayOptions: { show: { resource: ['folder'], folderOperation: ['folderGetAll'] } },
				description: 'How many folder levels below the path to include',
				routing: { send: { type: 'query', property: 'depth' } },
			},
			{
				displayName: 'Limit',
				name: 'folderLimit',
				type: 'number',
				typeOptions: { numberPrecision: 0, minValue: 1, maxValue: 1000 },
				default: 1000,
				required: true,
				displayOptions: { show: { resource: ['folder'], folderOperation: ['folderGetAll'] } },
				description: 'Max number of results to return',
				routing: { send: { type: 'query', property: 'limit' } },
			},
			{
				displayName: 'Path Name',
				name: 'pathName',
				type: 'string',
				default: '',
				required: true,
				displayOptions: { show: { resource: ['folder'], folderOperation: ['folderCreate', 'folderUpdate'] } },
				description: 'Name of the folder',
				routing: { send: { type: 'body', property: 'pathName' } },
			},
			{
				displayName: 'Title',
				name: 'folderTitle',
				type: 'string',
				default: '',
				required: true,
				displayOptions: { show: { resource: ['folder'], folderOperation: ['folderCreate', 'folderUpdate'] } },
				description: 'Display title of the folder',
				routing: { send: { type: 'body', property: 'title' } },
			},
			{
				displayName: 'Additional Fields',
				name: 'folderOptions',
				type: 'collection',
				placeholder: 'Add Field',
				default: {},
				displayOptions: { show: { resource: ['folder'], folderOperation: ['folderCreate'] } },
				options: [
					{ displayName: 'Parent Folder Path', name: 'parentPath', type: 'string', default: '', description: 'Path of the folder to create this one in, empty for the site root', routing: { send: { type: 'body', property: 'parentPath' } } },
					{ displayName: 'Locale', name: 'folderLocale', type: 'string', default: '', description: 'Locale of the folder, uses the site primary locale when omitted', routing: { send: { type: 'body', property: 'locale' } } },
				],
			},
		],
	};

	methods = {
		loadOptions: {
			async getSites(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const credentials = await this.getCredentials('wikiJsApi');
				const baseUrl = String(credentials.url).replace(/\/$/, '');
				const hostname = new URL(baseUrl).hostname;
				const site = (await this.helpers.httpRequestWithAuthentication.call(this, 'wikiJsApi', {
					method: 'GET',
					url: `${baseUrl}/_api/sites/${encodeURIComponent(hostname)}`,
					qs: { strict: false },
					json: true,
				})) as WikiSite;

				return [{
					name: site.hostname ? `${site.title} (${site.hostname})` : site.title,
					value: site.id,
				}];
			},
			async getPages(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const siteId = this.getCurrentNodeParameter('siteId') as string;
				if (!siteId) return [];

				const credentials = await this.getCredentials('wikiJsApi');
				const baseUrl = String(credentials.url).replace(/\/$/, '');
				const pages = (await this.helpers.httpRequestWithAuthentication.call(this, 'wikiJsApi', {
					method: 'GET',
					url: `${baseUrl}/_api/sites/${encodeURIComponent(siteId)}/tree/pages`,
					qs: { limit: 1000, depth: 10 },
					json: true,
				})) as WikiPage[];

				return pages.map((page) => ({
					name: `${page.path} - ${page.title}`,
					value: page.path,
				}));
			},
			async getAssetPaths(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const siteId = this.getCurrentNodeParameter('siteId') as string;
				if (!siteId) return [];

				const credentials = await this.getCredentials('wikiJsApi');
				const baseUrl = String(credentials.url).replace(/\/$/, '');
				const entries = (await this.helpers.httpRequestWithAuthentication.call(this, 'wikiJsApi', {
					method: 'GET',
					url: `${baseUrl}/_api/sites/${encodeURIComponent(siteId)}/tree`,
					qs: { types: 'asset', limit: 1000, depth: 10 },
					json: true,
				})) as TreeEntry[];

				return entries.map((entry) => {
					const path = treeEntryPath(entry);
					return { name: path, value: path };
				});
			},
			async getFolderPaths(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const siteId = this.getCurrentNodeParameter('siteId') as string;
				if (!siteId) return [];

				const credentials = await this.getCredentials('wikiJsApi');
				const baseUrl = String(credentials.url).replace(/\/$/, '');
				const entries = (await this.helpers.httpRequestWithAuthentication.call(this, 'wikiJsApi', {
					method: 'GET',
					url: `${baseUrl}/_api/sites/${encodeURIComponent(siteId)}/tree`,
					qs: { types: 'folder', limit: 1000, depth: 10 },
					json: true,
				})) as TreeEntry[];

				return entries.map((entry) => {
					const path = treeEntryPath(entry);
					return { name: path, value: path };
				});
			},
		},
	};
}