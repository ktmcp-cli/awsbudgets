import axios from 'axios';
import crypto from 'crypto';
import { getConfig } from './config.js';

const SERVICE = 'budgets';
const BASE_URL = 'https://budgets.amazonaws.com';
const HOST = 'budgets.amazonaws.com';

// ============================================================
// AWS SigV4 Request Signing
// ============================================================

function sign(key, msg) {
  return crypto.createHmac('sha256', key).update(msg).digest();
}

function getSignatureKey(key, dateStamp, region, service) {
  const kDate = sign('AWS4' + key, dateStamp);
  const kRegion = sign(kDate, region);
  const kService = sign(kRegion, service);
  return sign(kService, 'aws4_request');
}

function getAmzDate() {
  return new Date().toISOString().replace(/[:-]|\.\d{3}/g, '');
}

function buildSignedHeaders({ method, path, body, region, accessKeyId, secretAccessKey, sessionToken, target }) {
  const amzDate = getAmzDate();
  const dateStamp = amzDate.substring(0, 8);

  const bodyStr = body ? JSON.stringify(body) : '';
  const contentHash = crypto.createHash('sha256').update(bodyStr).digest('hex');

  const headers = {
    'content-type': 'application/x-amz-json-1.1',
    'host': HOST,
    'x-amz-date': amzDate,
    'x-amz-target': target,
    'x-amz-content-sha256': contentHash
  };
  if (sessionToken) headers['x-amz-security-token'] = sessionToken;

  const signedHeaderNames = Object.keys(headers).sort().join(';');
  const canonicalHeaders = Object.keys(headers).sort().map(k => `${k}:${headers[k]}\n`).join('');
  const canonicalRequest = [method, path, '', canonicalHeaders, signedHeaderNames, contentHash].join('\n');

  const credentialScope = `${dateStamp}/${region}/${SERVICE}/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope,
    crypto.createHash('sha256').update(canonicalRequest).digest('hex')].join('\n');

  const signingKey = getSignatureKey(secretAccessKey, dateStamp, region, SERVICE);
  const signature = crypto.createHmac('sha256', signingKey).update(stringToSign).digest('hex');
  const authorization = `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaderNames}, Signature=${signature}`;

  return { headers: { ...headers, authorization }, bodyStr };
}

// ============================================================
// API Client
// ============================================================

async function apiRequest(target, body = {}) {
  const region = getConfig('region') || 'us-east-1';
  const accessKeyId = getConfig('accessKeyId');
  const secretAccessKey = getConfig('secretAccessKey');
  const sessionToken = getConfig('sessionToken');

  if (!accessKeyId || !secretAccessKey) {
    throw new Error('AWS credentials not configured. Run: awsbudgets config set --access-key-id <id> --secret-access-key <secret>');
  }

  const { headers, bodyStr } = buildSignedHeaders({
    method: 'POST', path: '/', body, region, accessKeyId, secretAccessKey, sessionToken, target
  });

  try {
    const response = await axios.post(BASE_URL, bodyStr, { headers });
    return response.data;
  } catch (error) {
    handleApiError(error);
  }
}

function handleApiError(error) {
  if (error.response) {
    const status = error.response.status;
    const data = error.response.data;
    if (status === 401 || status === 403) throw new Error('Authentication failed. Check your AWS credentials.');
    if (status === 404) throw new Error('Resource not found.');
    if (status === 429) throw new Error('Rate limit exceeded. Please wait before retrying.');
    const message = data?.message || data?.Message || data?.__type || JSON.stringify(data);
    throw new Error(`API Error (${status}): ${message}`);
  } else if (error.request) {
    throw new Error('No response from AWS Budgets API. Check your internet connection.');
  } else {
    throw error;
  }
}

// ============================================================
// BUDGETS
// ============================================================

export async function listBudgets({ accountId, maxResults = 20 } = {}) {
  const id = accountId || getConfig('accountId');
  if (!id) throw new Error('AWS Account ID required. Run: awsbudgets config set --account-id <id>');
  const data = await apiRequest('AmazonWebServicesBudgetServiceGateway.DescribeBudgets', {
    AccountId: id,
    MaxResults: maxResults
  });
  return data.Budgets || [];
}

export async function getBudget({ accountId, budgetName }) {
  const id = accountId || getConfig('accountId');
  if (!id) throw new Error('AWS Account ID required.');
  return await apiRequest('AmazonWebServicesBudgetServiceGateway.DescribeBudget', {
    AccountId: id,
    BudgetName: budgetName
  });
}

export async function createBudget({ accountId, budget, notificationsWithSubscribers }) {
  const id = accountId || getConfig('accountId');
  if (!id) throw new Error('AWS Account ID required.');
  const body = { AccountId: id, Budget: budget };
  if (notificationsWithSubscribers) body.NotificationsWithSubscribers = notificationsWithSubscribers;
  return await apiRequest('AmazonWebServicesBudgetServiceGateway.CreateBudget', body);
}

export async function deleteBudget({ accountId, budgetName }) {
  const id = accountId || getConfig('accountId');
  return await apiRequest('AmazonWebServicesBudgetServiceGateway.DeleteBudget', {
    AccountId: id,
    BudgetName: budgetName
  });
}

export async function updateBudget({ accountId, budget }) {
  const id = accountId || getConfig('accountId');
  return await apiRequest('AmazonWebServicesBudgetServiceGateway.UpdateBudget', {
    AccountId: id,
    NewBudget: budget
  });
}

// ============================================================
// NOTIFICATIONS
// ============================================================

export async function listNotifications({ accountId, budgetName }) {
  const id = accountId || getConfig('accountId');
  const data = await apiRequest('AmazonWebServicesBudgetServiceGateway.DescribeNotificationsForBudget', {
    AccountId: id,
    BudgetName: budgetName
  });
  return data.Notifications || [];
}

export async function createNotification({ accountId, budgetName, notification, subscribers }) {
  const id = accountId || getConfig('accountId');
  return await apiRequest('AmazonWebServicesBudgetServiceGateway.CreateNotification', {
    AccountId: id,
    BudgetName: budgetName,
    Notification: notification,
    Subscribers: subscribers
  });
}

export async function deleteNotification({ accountId, budgetName, notification }) {
  const id = accountId || getConfig('accountId');
  return await apiRequest('AmazonWebServicesBudgetServiceGateway.DeleteNotification', {
    AccountId: id,
    BudgetName: budgetName,
    Notification: notification
  });
}

// ============================================================
// SUBSCRIBERS
// ============================================================

export async function listSubscribers({ accountId, budgetName, notification }) {
  const id = accountId || getConfig('accountId');
  const data = await apiRequest('AmazonWebServicesBudgetServiceGateway.DescribeSubscribersForNotification', {
    AccountId: id,
    BudgetName: budgetName,
    Notification: notification
  });
  return data.Subscribers || [];
}

export async function createSubscriber({ accountId, budgetName, notification, subscriber }) {
  const id = accountId || getConfig('accountId');
  return await apiRequest('AmazonWebServicesBudgetServiceGateway.CreateSubscriber', {
    AccountId: id,
    BudgetName: budgetName,
    Notification: notification,
    Subscriber: subscriber
  });
}

export async function deleteSubscriber({ accountId, budgetName, notification, subscriber }) {
  const id = accountId || getConfig('accountId');
  return await apiRequest('AmazonWebServicesBudgetServiceGateway.DeleteSubscriber', {
    AccountId: id,
    BudgetName: budgetName,
    Notification: notification,
    Subscriber: subscriber
  });
}
